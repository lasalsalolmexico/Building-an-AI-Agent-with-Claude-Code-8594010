// Spec: PRD §16.1 "Company research — researchCompany", bullets tagged (researchCompany seed) only.
// Later-stage bullets — (search wiring), (structurer + persistence) — are intentionally absent.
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
    const response = await researchCompany('Stripe');
    expect(typeof response).toBe('string');
    expect(response.trim().length).toBeGreaterThan(0);
  });
});
