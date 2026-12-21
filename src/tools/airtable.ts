// Airtable MCP client lifecycle helper (PRD §1.2, §12.3). Called from code, never exposed to the Brain.
import { experimental_createMCPClient, type experimental_MCPClient } from '@ai-sdk/mcp';
// Type-only: research.ts imports this module at runtime, so a value import would form an ESM cycle.
import type { Prospect } from '../agent/research.ts';

// Hosted endpoint over Streamable HTTP. 'sse' returns 405 since Airtable's migration (PRD §4.2).
const AIRTABLE_MCP_URL = 'https://mcp.airtable.com/mcp/';

export type AirtableMcp = experimental_MCPClient;

function requireEnv(name: 'AIRTABLE_API_KEY' | 'AIRTABLE_BASE_ID'): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Add it to .env (local) or your Codespaces secrets — see PRD §14.1.`,
    );
  }
  return value;
}

export async function getAirtableMcp(): Promise<AirtableMcp> {
  // Fail on config before touching the network, so a missing var never surfaces as a transport error.
  const apiKey = requireEnv('AIRTABLE_API_KEY');
  requireEnv('AIRTABLE_BASE_ID');

  return experimental_createMCPClient({
    transport: {
      type: 'http',
      url: AIRTABLE_MCP_URL,
      headers: { Authorization: `Bearer ${apiKey}` },
    },
  });
}

// ---- Prospects helpers (PRD §12.3). Local wrappers over the pinned MCP primitives. ----

// Exact names only (PRD §12.3, §13.4c) — fuzzy matching routes writes to create_record_comment.
const PINNED_TOOLS = [
  'list_tables_for_base',
  'list_records_for_table',
  'create_records_for_table',
  'update_records_for_table',
  'delete_records_for_table',
] as const;
type PinnedTool = (typeof PINNED_TOOLS)[number];

type McpTool = { execute: (args: unknown, options: unknown) => Promise<unknown> };
type McpEnvelope = { isError?: boolean; content?: { text?: string }[]; structuredContent?: unknown };

type ProspectsContext = {
  baseId: string;
  tools: Record<PinnedTool, McpTool>;
  tableId: string;
  fieldIds: Record<string, string>; // field name → fldXXX
};

// Resolved once per open client, then reused (PRD §12.3).
const contexts = new WeakMap<AirtableMcp, Promise<ProspectsContext>>();

async function call(tool: McpTool, name: string, args: unknown): Promise<any> {
  const result = (await tool.execute(args, { toolCallId: name, messages: [] })) as McpEnvelope;
  // Envelope unwrap (PRD §12.3, §13.4d): failures arrive success-shaped.
  if (result.isError) throw new Error(`Airtable ${name} failed: ${result.content?.[0]?.text ?? 'unknown error'}`);
  return result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? 'null');
}

function prospectsContext(client: AirtableMcp): Promise<ProspectsContext> {
  let ctx = contexts.get(client);
  if (!ctx) {
    ctx = (async () => {
      const baseId = requireEnv('AIRTABLE_BASE_ID');
      const discovered = (await client.tools()) as unknown as Record<string, McpTool>;
      const missing = PINNED_TOOLS.filter((name) => !discovered[name]);
      if (missing.length > 0) {
        throw new Error(`Airtable MCP is missing required capability: ${missing.join(', ')} (PRD §12.3).`);
      }
      const tools = Object.fromEntries(PINNED_TOOLS.map((n) => [n, discovered[n]])) as ProspectsContext['tools'];
      const { tables } = await call(tools.list_tables_for_base, 'list_tables_for_base', { baseId });
      const table = tables.find((t: { name: string }) => t.name === 'Prospects');
      if (!table) throw new Error('Airtable base has no "Prospects" table (PRD §13.2).');
      const fieldIds = Object.fromEntries(table.fields.map((f: { name: string; id: string }) => [f.name, f.id]));
      if (!fieldIds.domain) throw new Error('Prospects table has no "domain" field (PRD §13.2).');
      return { baseId, tools, tableId: table.id, fieldIds };
    })();
    contexts.set(client, ctx);
    ctx.catch(() => contexts.delete(client));
  }
  return ctx;
}

export type ProspectRow = { id: string } & Record<string, unknown>;

/**
 * Every Prospects row whose `domain` equals `domain`, decoded by field name from
 * `cellValuesByFieldId`. Verification read for §16.1 persistence assertions (row count + values).
 */
export async function listProspectsByDomain(client: AirtableMcp, domain: string): Promise<ProspectRow[]> {
  const { baseId, tools, tableId, fieldIds } = await prospectsContext(client);
  // Structured filter, never filterByFormula — that is silently dropped (PRD §13.4d).
  const { records } = await call(tools.list_records_for_table, 'list_records_for_table', {
    baseId,
    tableId,
    filters: { operands: [{ operator: '=', operands: [fieldIds.domain, domain] }] },
  });
  const nameById = Object.fromEntries(Object.entries(fieldIds).map(([name, id]) => [id, name]));
  return (records as { id: string; cellValuesByFieldId?: Record<string, unknown> }[]).map((r) => {
    const row: ProspectRow = { id: r.id };
    for (const [fid, value] of Object.entries(r.cellValuesByFieldId ?? {})) row[nameById[fid] ?? fid] = value;
    return row;
  });
}

/** Record ID (`rec…`) of the Prospects row with this domain, or null. Idempotent on no-match. */
export async function getProspectIdByDomain(client: AirtableMcp, domain: string): Promise<string | null> {
  const rows = await listProspectsByDomain(client, domain);
  return rows[0]?.id ?? null;
}

// §13.2: `signals` is Long text with rich text ON — bulleted markdown, one bullet per signal (not JSON, §13.4a).
function signalsMarkdown(signals: Prospect['signals']): string {
  const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim();
  return signals.map((s) => `- **${oneLine(s.name)}** (${s.strength}): ${oneLine(s.description)}`).join('\n');
}

/**
 * Persist a typed prospect to `Prospects`, keyed on `domain` (PRD §12.3): update the matching row,
 * or create one (with `status: researched`, §13.2). Returns the record ID.
 */
export async function upsertProspect(client: AirtableMcp, prospect: Prospect): Promise<string> {
  const { baseId, tools, tableId, fieldIds } = await prospectsContext(client);

  const values: Record<string, unknown> = {
    domain: prospect.domain,
    companyName: prospect.companyName,
    overview: prospect.overview,
    signals: signalsMarkdown(prospect.signals),
    leadScore: prospect.leadScore,
    scoreReasoning: prospect.scoreReasoning,
    suggestedAngle: prospect.suggestedAngle,
    lastResearched: prospect.lastResearched,
  };
  const missing = Object.keys(values).filter((name) => !fieldIds[name]);
  if (missing.length > 0) throw new Error(`Prospects table is missing field(s): ${missing.join(', ')} (PRD §13.2).`);
  const fields = Object.fromEntries(Object.entries(values).map(([name, v]) => [fieldIds[name], v]));

  const existing = await listProspectsByDomain(client, prospect.domain);
  // >1 means the filter was dropped or duplicate domains exist — never write off records[0] (PRD §12.3).
  if (existing.length > 1) {
    throw new Error(`Expected at most one Prospects row for domain "${prospect.domain}", found ${existing.length}.`);
  }

  if (existing.length === 1) {
    const id = existing[0].id;
    await call(tools.update_records_for_table, 'update_records_for_table', {
      baseId,
      tableId,
      records: [{ id, fields }],
    });
    return id;
  }

  if (!fieldIds.status) throw new Error('Prospects table is missing field(s): status (PRD §13.2).');
  const created = await call(tools.create_records_for_table, 'create_records_for_table', {
    baseId,
    tableId,
    records: [{ fields: { ...fields, [fieldIds.status]: 'researched' } }],
  });
  const id = created?.records?.[0]?.id;
  if (typeof id !== 'string') throw new Error('Airtable create_records_for_table returned no record id.');
  return id;
}

/** Test cleanup (PRD §12.3/§16). Deletes the Prospects row for `domain`; returns 0 or 1. */
export async function deleteProspectByDomain(client: AirtableMcp, domain: string): Promise<number> {
  const id = await getProspectIdByDomain(client, domain);
  if (!id) return 0;
  const { baseId, tools, tableId } = await prospectsContext(client);
  await call(tools.delete_records_for_table, 'delete_records_for_table', { baseId, tableId, recordIds: [id] });
  return 1;
}
