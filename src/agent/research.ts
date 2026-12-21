// Stage: (preferences wiring). searchWeb and the three preference tools run inside the loop
// (PRD §12.1); the structurer and persistence
// layer on in a later stage (PRD §16.1), narrowing the return to { prospect, steps } (§12.3).
import fs from 'node:fs';
import { anthropic } from '@ai-sdk/anthropic';
import { generateText, stepCountIs } from 'ai';
import { searchWeb } from '../tools/tavily.ts';
import { addPreference, listPreferences, removePreference } from '../memory/preferences.ts';

export async function researchCompany(companyName: string) {
  const result = await generateText({
    model: anthropic('claude-haiku-4-5'),
    system: fs.readFileSync('src/agent/prompts/brain.md', 'utf8'),
    prompt: `Research ${companyName}.`,
    tools: { searchWeb, listPreferences, addPreference, removePreference },
    // Room for listPreferences, a few searches, an occasional add/removePreference, plus a
    // synthesis turn. Not `maxSteps` — that's v4 and
    // silently ignored on ai@5 (PRD §4.2).
    stopWhen: stepCountIs(8),
  });
  return { text: result.text, steps: result.steps };
}
