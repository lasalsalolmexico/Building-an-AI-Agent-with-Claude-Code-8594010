// Stage: (researchCompany seed) — PRD §16.1. Plain generateText call, no tools,
// no system prompt, no structurer. Tools, brain.md, and structureProspect layer on later.
import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';

export async function researchCompany(companyName: string): Promise<string> {
  const result = await generateText({
    model: anthropic('claude-haiku-4-5'),
    prompt: `Research ${companyName} as a sales prospect. Summarize what the company does and any signals that it might need better customer support tooling.`,
  });
  return result.text;
}
