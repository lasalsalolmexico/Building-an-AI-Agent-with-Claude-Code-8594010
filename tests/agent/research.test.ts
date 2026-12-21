// Spec: PRD §16.1 "Company research — researchCompany", bullets tagged (researchCompany seed)
// and (search wiring); PRD §16.1 "Preference-driven agent behavior", bullets tagged
// (preferences wiring). (structurer + persistence) bullets are intentionally absent.
// Runner contract: PRD §16.2. Real Anthropic API, real Tavily, real preferences.md, no mocks.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { researchCompany } from '../../src/agent/research.ts';

const PREFS_PATH = fileURLToPath(new URL('../../src/memory/preferences.md', import.meta.url));

// Bullet: "The (researchCompany seed) suite skips cleanly when ANTHROPIC_API_KEY is unset."
// "Skips cleanly" = warns-and-skips per §16.2, never silently.
if (!process.env.ANTHROPIC_API_KEY) {
  console.warn('[skip] ANTHROPIC_API_KEY unset — researchCompany real-API suite skipped');
}

describe.skipIf(!process.env.ANTHROPIC_API_KEY)('researchCompany — real API (seed)', () => {
  // Bullet: "researchCompany(companyName) is callable and returns a non-empty response
  // when given a company name."
  it('returns a non-empty response when given a company name', async () => {
    // Rewired (not dropped) per PRD §12.3: (search wiring) widens the return to expose `.steps`,
    // so the non-empty response now lives on `.text`.
    const { text } = await researchCompany('Stripe');
    expect(typeof text).toBe('string');
    expect(text.trim().length).toBeGreaterThan(0);
  });
});

// Bullet: "The (search wiring) suite additionally skips when TAVILY_API_KEY is unset
// (the agent now invokes searchWeb, which hits Tavily)." The (preferences wiring) tests share
// this block: preferences.md is a local file, so they add no env var of their own.
const SEARCH_AND_PREFS_ENV = ['ANTHROPIC_API_KEY', 'TAVILY_API_KEY'] as const;
const HAS_SEARCH_WIRING_ENV = SEARCH_AND_PREFS_ENV.every((name) => !!process.env[name]);
for (const name of SEARCH_AND_PREFS_ENV) {
  if (!process.env[name]) {
    console.warn(
      `[skip] ${name} unset — researchCompany (search wiring + preferences wiring) suite skipped ` +
        `(requires ${SEARCH_AND_PREFS_ENV.join(', ')})`,
    );
  }
}

describe.skipIf(!HAS_SEARCH_WIRING_ENV)('researchCompany — real API (search + preferences wiring)', () => {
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

  // Bullet: "During a researchCompany run, the agent invokes searchWeb at least once
  // (verified via steps.length > 1 and tool-call inspection)." Spec test per PRD §16.3.
  // Return shape per PRD §12.3: (search wiring) widens researchCompany to expose `.steps`.
  it('invokes searchWeb at least once during a run', async () => {
    const { steps } = await researchCompany('Stripe');
    expect(steps.length).toBeGreaterThan(1);
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames).toContain('searchWeb');
  });

  // Bullet: "A researchCompany run begins with a listPreferences tool call (verified via
  // steps inspection). The Brain reads preferences first, every run." (preferences wiring)
  // Acceptance/spec test for this stage per PRD §16.3: keeps the wiring from silently
  // regressing when the tools map is edited.
  it('begins with a listPreferences tool call', async () => {
    const { steps } = await researchCompany('Stripe');
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames.length).toBeGreaterThan(0);
    expect(toolNames[0]).toBe('listPreferences');
  });

  // Bullet: "A user message containing stateful feedback ("for shipping companies, lead with X")
  // triggers an addPreference tool call within the same researchCompany run; the new preference
  // is observable in preferences.md after the run completes." (preferences wiring)
  // Per PRD §10.4 the agent receives the user's full natural-language message.
  // Tokens are paraphrase-resistant proper nouns, not generic value-prop words.
  it('saves stated feedback via addPreference in the same run', async () => {
    const message =
      'Research FedEx. For shipping companies, always lead with multilingual deflection ' +
      'across Cantonese and Bahasa.';
    const { steps } = await researchCompany(message);
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames).toContain('addPreference');

    expect(existsSync(PREFS_PATH)).toBe(true);
    const content = readFileSync(PREFS_PATH, 'utf8');
    expect(content).toContain('Cantonese');
    expect(content).toContain('Bahasa');
  });

  // Bullet: "A user message asking to remove a preference ("forget the Cantonese rule") triggers
  // a removePreference tool call within the same researchCompany run; the matching bullet is gone
  // from preferences.md after the run completes." (preferences wiring)
  // Seeds the real preferences.md directly; afterEach restores the user's original file.
  it('removes a preference via removePreference when asked, in the same run', async () => {
    writeFileSync(
      PREFS_PATH,
      '# Preferences\n\n- For shipping companies, always lead with multilingual deflection across Cantonese and Bahasa.\n',
    );
    const message = 'Research FedEx. Also, forget the Cantonese and Bahasa preference — remove it.';
    const { steps } = await researchCompany(message);
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames).toContain('removePreference');

    const content = existsSync(PREFS_PATH) ? readFileSync(PREFS_PATH, 'utf8') : '';
    expect(content).not.toContain('Cantonese');
    expect(content).not.toContain('Bahasa');
  });
});
