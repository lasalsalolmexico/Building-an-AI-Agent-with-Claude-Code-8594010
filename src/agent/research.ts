// Stage: (search wiring). searchWeb runs inside the loop; the structurer and persistence
// layer on in a later stage (PRD §16.1), narrowing the return to { prospect, steps } (§12.3).
import fs from 'node:fs';
import { anthropic } from '@ai-sdk/anthropic';
import { generateText, stepCountIs } from 'ai';
import { searchWeb } from '../tools/tavily.ts';

export async function researchCompany(companyName: string) {
  const result = await generateText({
    model: anthropic('claude-haiku-4-5'),
    system: fs.readFileSync('src/agent/prompts/brain.md', 'utf8'),
    prompt: `Research ${companyName}.`,
    tools: { searchWeb },
    // Room for a few searches plus a synthesis turn. Not `maxSteps` — that's v4 and
    // silently ignored on ai@5 (PRD §4.2).
    stopWhen: stepCountIs(5),
  });
  return { text: result.text, steps: result.steps };
}
