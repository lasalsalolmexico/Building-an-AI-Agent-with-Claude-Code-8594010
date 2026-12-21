// Spec: PRD §16.1 "Airtable MCP integration", bullets tagged (Airtable connector).
// Runner contract: PRD §16.2. Helper name: PRD §1.2 (getAirtableMcp). Pinned tool names: PRD §12.3.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAirtableMcp } from '../../src/tools/airtable.ts';

// PRD §12.3: exact names, looked up by exact key. Do not loosen to a fuzzy/"any write tool" check —
// if this goes red, update §12.3 + §13.4 together.
const PINNED_TOOL_NAMES = [
  'list_tables_for_base',
  'list_records_for_table',
  'create_records_for_table',
  'update_records_for_table',
  'delete_records_for_table',
] as const;

const REQUIRED_ENV = ['AIRTABLE_API_KEY', 'AIRTABLE_BASE_ID'] as const;

describe('Airtable MCP — missing env (always runs)', () => {
  afterEach(() => vi.unstubAllEnvs());

  for (const name of REQUIRED_ENV) {
    it(`throws a clear, actionable error naming ${name} when it is missing`, async () => {
      vi.stubEnv(name, '');
      await expect(getAirtableMcp()).rejects.toThrow(new RegExp(name));
    });
  }
});

const missingEnv = REQUIRED_ENV.filter((name) => !process.env[name]);
if (missingEnv.length > 0) {
  console.warn(`[skip] ${missingEnv.join(', ')} unset — Airtable MCP real-API suite skipped`);
}

describe.skipIf(missingEnv.length > 0)('Airtable MCP — real API', () => {
  it('connects to the hosted Airtable MCP server using AIRTABLE_API_KEY', async () => {
    const client = await getAirtableMcp();
    try {
      const tools = await client.tools();
      expect(Object.keys(tools).length).toBeGreaterThan(0);
    } finally {
      await client.close();
    }
  });

  it('discovers the exact tool names pinned in §12.3', async () => {
    const client = await getAirtableMcp();
    try {
      const names = Object.keys(await client.tools());
      for (const pinned of PINNED_TOOL_NAMES) {
        expect(names, `pinned MCP primitive "${pinned}" missing from discovered tools`).toContain(pinned);
      }
    } finally {
      await client.close();
    }
  });

  it('closes the connection cleanly via close()', async () => {
    const client = await getAirtableMcp();
    await expect(client.close()).resolves.toBeUndefined();
  });
});
