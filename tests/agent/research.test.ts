// Spec: PRD §16.1 "Company research — researchCompany", bullets tagged (researchCompany seed)
// and (search wiring). (structurer + persistence) bullets are intentionally absent.
// Runner contract: PRD §16.2. Real Anthropic API, no mocks.
import { describe, expect, it } from 'vitest';
import { researchCompany } from '../../src/agent/research.ts';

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
// (the agent now invokes searchWeb, which hits Tavily)."
const HAS_SEARCH_WIRING_ENV = !!process.env.ANTHROPIC_API_KEY && !!process.env.TAVILY_API_KEY;
for (const name of ['ANTHROPIC_API_KEY', 'TAVILY_API_KEY'] as const) {
  if (!process.env[name]) {
    console.warn(`[skip] ${name} unset — researchCompany (search wiring) suite skipped`);
  }
}

describe.skipIf(!HAS_SEARCH_WIRING_ENV)('researchCompany — real API (search wiring)', () => {
  // Bullet: "During a researchCompany run, the agent invokes searchWeb at least once
  // (verified via steps.length > 1 and tool-call inspection)." Spec test per PRD §16.3.
  // Return shape per PRD §12.3: (search wiring) widens researchCompany to expose `.steps`.
  it('invokes searchWeb at least once during a run', async () => {
    const { steps } = await researchCompany('Stripe');
    expect(steps.length).toBeGreaterThan(1);
    const toolNames = steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
    expect(toolNames).toContain('searchWeb');
  });
});
