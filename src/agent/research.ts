// Stage: (researchCompany seed) + system prompt. No tools, no structurer yet —
// searchWeb wiring and structureProspect layer on in later stages (PRD §16.1).
import fs from 'node:fs';
import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';

export async function researchCompany(companyName: string): Promise<string> {
  const result = await generateText({
    model: anthropic('claude-haiku-4-5'),
    system: fs.readFileSync('src/agent/prompts/brain.md', 'utf8'),
    prompt: `Research ${companyName}.`,
  });
  return result.text;
}
