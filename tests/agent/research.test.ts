// Spec: PRD §16.1 "Company research — researchCompany", bullets tagged (researchCompany seed),
// (search wiring) and (structurer + persistence); PRD §16.1 "Preference-driven agent behavior",
// bullets tagged (preferences wiring). The two (structurer + persistence) bullets under
// "Preference-driven agent behavior" are intentionally absent from this change.
// Runner contract: PRD §16.2. Real Anthropic, Tavily, Airtable MCP and preferences.md — no mocks.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ProspectSchema, researchCompany, structureProspect } from '../../src/agent/research.ts';
import {
  deleteProspectByDomain,
  getAirtableMcp,
  getProspectIdByDomain,
  listProspectsByDomain,
} from '../../src/tools/airtable.ts';

const PREFS_PATH = fileURLToPath(new URL('../../src/memory/preferences.md', import.meta.url));

// PRD §6 / §7.4: canonical key = lowercase, alphanumerics only.
const canonicalDomain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

// Env per stage. Skip conditions reflect what researchCompany needs *now*: after
// (structurer + persistence) every run upserts to Airtable, so the earlier-stage suites that
// call researchCompany pick up the Airtable vars too (CLAUDE.md "Reading §16.1 stage tags").
const RESEARCH_ENV = ['ANTHROPIC_API_KEY', 'TAVILY_API_KEY', 'AIRTABLE_API_KEY', 'AIRTABLE_BASE_ID'] as const;
const missingResearchEnv = RESEARCH_ENV.filter((name) => !process.env[name]);
if (missingResearchEnv.length > 0) {
  console.warn(
    `[skip] ${missingResearchEnv.join(', ')} unset — researchCompany real-API suites skipped ` +
      `(require ${RESEARCH_ENV.join(', ')})`,
  );
}
const HAS_RESEARCH_ENV = missingResearchEnv.length === 0;

// structureProspect is a single generateObject call: Anthropic only.
if (!process.env.ANTHROPIC_API_KEY) {
  console.warn('[skip] ANTHROPIC_API_KEY unset — structureProspect real-API suite skipped');
}

// ---- Airtable cleanup (PRD §16: via deleteProspectByDomain, each cleanup wrapped independently).
// Only rows this suite created are deleted: a row that already existed for the domain is a real
// prospect, and CLAUDE.md forbids deleting non-test rows without confirmation.
const createdDomains = new Set<string>();

async function claimDomain(companyName: string): Promise<void> {
  const domain = canonicalDomain(companyName);
  const client = await getAirtableMcp();
  try {
    if ((await getProspectIdByDomain(client, domain)) === null) createdDomains.add(domain);
    else console.warn(`[cleanup] Prospects already has domain "${domain}" — it will be updated, not deleted`);
  } finally {
    await client.close();
  }
}

async function cleanupCreatedProspects(): Promise<void> {
  let client;
  try {
    client = await getAirtableMcp();
  } catch (err) {
    console.warn('[cleanup] could not open Airtable MCP client:', err);
    return;
  }
  for (const domain of createdDomains) {
    try {
      await deleteProspectByDomain(client, domain);
    } catch (err) {
      console.warn(`[cleanup] failed to delete Prospects row "${domain}":`, err);
    }
  }
  createdDomains.clear();
  try {
    await client.close();
  } catch (err) {
    console.warn('[cleanup] failed to close Airtable MCP client:', err);
  }
}

// ---------------------------------------------------------------------------------------------

describe.skipIf(!HAS_RESEARCH_ENV)('researchCompany — real API (seed)', () => {
  afterAll(cleanupCreatedProspects, 60_000);

  // Bullet: "researchCompany(companyName) is callable and returns a non-empty response
  // when given a company name." (researchCompany seed)
  it('returns a non-empty response when given a company name', async () => {
    // Rewired (not dropped) per PRD §12.3: (structurer + persistence) narrows the return to
    // { prospect, steps }, so the non-empty response now lives on the typed prospect.
    await claimDomain('Stripe');
    const { prospect } = await researchCompany('Stripe');
    expect(prospect).toBeTruthy();
    expect(prospect.overview.trim().length).toBeGreaterThan(0);
  }, 120_000);
});

describe.skipIf(!HAS_RESEARCH_ENV)('researchCompany — real API (search + preferences wiring)', () => {
  // PRD §16 "Tests that write to memory restore the file." Snapshot the user's real
  // preferences.md before each test and put it back (or delete a test-created one) after.
  let originalPrefs: string | null = null;

  beforeEach(() => {
    originalPrefs = existsSync(PREFS_PATH) ? readFileSync(PREFS_PATH, 'utf8') : null;
  });

  afterEach(() => {
    try {
      if (originalPrefs === null) rmSync(PREFS_PATH, { force: true });
      else writeFileSync(PREFS_PATH, originalPrefs);
    } catch (err) {
      console.warn(`[cleanup] failed to restore ${PREFS_PATH}:`, err);
    }
  });

  afterEach(cleanupCreatedProspects, 60_000);

  // Bullet: "During a researchCompany run, the agent invokes searchWeb at least once
  // (verified via steps.length > 1 and tool-call inspection)." Spec test per PRD §16.3.
  // Return shape per PRD §12.3: { prospect, steps } — steps is unchanged.
  it('invokes searchWeb at least once during a run', async () => {
    await claimDomain('Stripe');
    const { steps } = await researchCompany('Stripe');
    expect(steps.length).toBeGreaterThan(1);
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames).toContain('searchWeb');
  }, 120_000);

  // Bullet: "A researchCompany run begins with a listPreferences tool call (verified via
  // steps inspection). The Brain reads preferences first, every run." (preferences wiring)
  it('begins with a listPreferences tool call', async () => {
    await claimDomain('Stripe');
    const { steps } = await researchCompany('Stripe');
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames.length).toBeGreaterThan(0);
    expect(toolNames[0]).toBe('listPreferences');
  }, 120_000);

  // Bullet: "A user message containing stateful feedback ("for shipping companies, lead with X")
  // triggers an addPreference tool call within the same researchCompany run; the new preference
  // is observable in preferences.md after the run completes." (preferences wiring)
  it('saves stated feedback via addPreference in the same run', async () => {
    const message =
      'Research FedEx. For shipping companies, always lead with multilingual deflection ' +
      'across Cantonese and Bahasa.';
    await claimDomain(message);
    const { steps } = await researchCompany(message);
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames).toContain('addPreference');

    expect(existsSync(PREFS_PATH)).toBe(true);
    const content = readFileSync(PREFS_PATH, 'utf8');
    expect(content).toContain('Cantonese');
    expect(content).toContain('Bahasa');
  }, 120_000);

  // Bullet: "A user message asking to remove a preference ("forget the Cantonese rule") triggers
  // a removePreference tool call within the same researchCompany run; the matching bullet is gone
  // from preferences.md after the run completes." (preferences wiring)
  it('removes a preference via removePreference when asked, in the same run', async () => {
    writeFileSync(
      PREFS_PATH,
      '# Preferences\n\n- For shipping companies, always lead with multilingual deflection across Cantonese and Bahasa.\n',
    );
    const message = 'Research FedEx. Also, forget the Cantonese and Bahasa preference — remove it.';
    await claimDomain(message);
    const { steps } = await researchCompany(message);
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames).toContain('removePreference');

    const content = existsSync(PREFS_PATH) ? readFileSync(PREFS_PATH, 'utf8') : '';
    expect(content).not.toContain('Cantonese');
    expect(content).not.toContain('Bahasa');
  }, 120_000);
});

// ---- (structurer + persistence) -------------------------------------------------------------

const PROSPECT_KEYS = [
  'companyName',
  'domain',
  'overview',
  'signals',
  'leadScore',
  'scoreReasoning',
  'suggestedAngle',
  'lastResearched',
].sort();

describe.skipIf(!HAS_RESEARCH_ENV)('researchCompany — real API (structurer + persistence)', () => {
  const COMPANY = 'Stripe';
  // Shared run: one full pipeline (loop → structurer → upsert) for every bullet below (PRD §16.2).
  let prospect: Awaited<ReturnType<typeof researchCompany>>['prospect'];

  beforeAll(async () => {
    await claimDomain(COMPANY);
    ({ prospect } = await researchCompany(COMPANY));
  }, 120_000);

  afterAll(cleanupCreatedProspects, 60_000);

  // Bullet: "researchCompany(companyName) returns an object matching ProspectSchema (§7.1)."
  it('returns a prospect matching ProspectSchema (§7.1)', () => {
    expect(Object.keys(prospect).sort()).toEqual(PROSPECT_KEYS);
    const parsed = ProspectSchema.safeParse(prospect);
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
    // §7.1: lastResearched is ISO 8601, set by the caller.
    expect(Number.isNaN(Date.parse(prospect.lastResearched))).toBe(false);
    expect(new Date(prospect.lastResearched).toISOString()).toBe(prospect.lastResearched);
  });

  // Bullet: "leadScore is an integer in [1, 100]."
  it('returns an integer leadScore in [1, 100]', () => {
    expect(Number.isInteger(prospect.leadScore)).toBe(true);
    expect(prospect.leadScore).toBeGreaterThanOrEqual(1);
    expect(prospect.leadScore).toBeLessThanOrEqual(100);
  });

  // Bullet: "signals is non-empty; every element's strength ∈ {strong, moderate, weak}."
  it('returns non-empty signals with valid strength values', () => {
    expect(prospect.signals.length).toBeGreaterThan(0);
    for (const signal of prospect.signals) {
      expect(['strong', 'moderate', 'weak']).toContain(signal.strength);
    }
  });

  // Bullet: "domain is a non-empty string in canonical form: lowercase, no protocol, no TLD
  // (e.g. 'stripe' — not 'Stripe.com', 'https://stripe.com', undefined, or '')."
  it('returns domain in canonical form', () => {
    expect(typeof prospect.domain).toBe('string');
    expect(prospect.domain).toMatch(/^[a-z0-9]+$/);
    expect(prospect.domain).toBe('stripe');
  });

  // Bullet: "The returned shape is compatible with the Prospects Airtable schema (§13.2)."
  // Checked against the row actually written: every prospect key is a Prospects field, and each
  // value survives in the field type §13.2 specifies.
  it('returns a shape compatible with the Prospects table (§13.2)', async () => {
    const client = await getAirtableMcp();
    try {
      const [row] = await listProspectsByDomain(client, prospect.domain);
      expect(row, `no Prospects row for domain "${prospect.domain}"`).toBeDefined();
      for (const key of PROSPECT_KEYS) {
        expect(row, `Prospects field "${key}" missing or empty`).toHaveProperty(key);
      }
      // Number (integer, 1–100).
      expect(row.leadScore).toBe(prospect.leadScore);
      // Date with time ON — datetime round-trips.
      expect(Date.parse(String(row.lastResearched))).toBe(Date.parse(prospect.lastResearched));
      // Long text, rich text ON: bulleted markdown, one bullet per signal — not JSON (§13.4a).
      expect(typeof row.signals).toBe('string');
      const bullets = String(row.signals)
        .split('\n')
        .filter((line) => /^\s*[-*]\s+/.test(line));
      expect(bullets.length).toBe(prospect.signals.length);
    } finally {
      await client.close();
    }
  });

  // Bullet: "After researchCompany returns, the Prospects table contains exactly one row with
  // domain == prospect.domain, and that row's leadScore, companyName, and lastResearched match
  // the values in the returned prospect." Read back via list_records_for_table with the structured
  // filters param, values from r.cellValuesByFieldId — through listProspectsByDomain (PRD §12.3).
  it('persists exactly one matching Prospects row to Airtable', async () => {
    const client = await getAirtableMcp();
    try {
      const rows = await listProspectsByDomain(client, prospect.domain);
      expect(rows).toHaveLength(1);
      const [row] = rows;
      expect(row.domain).toBe(prospect.domain);
      expect(row.leadScore).toBe(prospect.leadScore);
      expect(row.companyName).toBe(prospect.companyName);
      expect(Date.parse(String(row.lastResearched))).toBe(Date.parse(prospect.lastResearched));
    } finally {
      await client.close();
    }
  });
});

describe.skipIf(!process.env.ANTHROPIC_API_KEY)('structureProspect — real API (structurer + persistence)', () => {
  // Bullet: "structureProspect(text, companyName) is exported from src/agent/research.ts and
  // importable directly. When called with analysis text and a company name, the returned object
  // does not contain domain or lastResearched keys — not as undefined, not as '', not as derived
  // values." Negative test for §7.4.
  it('returns a prospect without domain or lastResearched keys (§7.4 .omit contract)', async () => {
    const analysis = [
      '## Stripe',
      '### Overview',
      'Stripe is a payments infrastructure company serving online businesses worldwide.',
      '### Buying signals',
      '- **Hiring activity (moderate):** Several open support operations roles in Dublin.',
      '- **Pain points (weak):** Some public complaints about slow account-review responses.',
      '### Lead score: 58',
      '### Reasoning',
      'Some support signals, but limited public info — score reflects uncertainty.',
      '### Suggested angle',
      'Lead with faster tier-1 responses for account-review questions.',
    ].join('\n');

    const result = await structureProspect(analysis, 'Stripe');
    expect(Object.keys(result)).not.toContain('domain');
    expect(Object.keys(result)).not.toContain('lastResearched');
    expect('domain' in result).toBe(false);
    expect('lastResearched' in result).toBe(false);
    const parsed = ProspectSchema.omit({ domain: true, lastResearched: true }).safeParse(result);
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
  });
});
