// Stage: (structurer + persistence). searchWeb and the three preference tools run inside the loop
// (PRD §12.1); the structurer and the Airtable upsert run in code after the loop (§12.3).
import fs from 'node:fs';
import { anthropic } from '@ai-sdk/anthropic';
import { generateObject, generateText, stepCountIs } from 'ai';
import { z } from 'zod';
import { searchWeb } from '../tools/tavily.ts';
import { getAirtableMcp, upsertProspect } from '../tools/airtable.ts';
import { addPreference, listPreferences, removePreference } from '../memory/preferences.ts';

// PRD §7.1. domain and lastResearched are required here and never optional (§7.4, §13.4b).
export const ProspectSchema = z.object({
  companyName: z.string(),
  domain: z.string(), // canonical key — set by caller, not the model. See §7.4.
  overview: z.string(), // 1–2 paragraphs
  signals: z
    .array(
      z.object({
        name: z.string(), // e.g. "Hiring activity"
        description: z.string(), // e.g. "47 open roles in enterprise sales"
        strength: z.enum(['strong', 'moderate', 'weak']),
      }),
    )
    .min(1),
  leadScore: z.number().int().min(1).max(100),
  scoreReasoning: z.string(), // why this number
  suggestedAngle: z.string(), // how to open the conversation
  lastResearched: z.string().datetime(), // ISO 8601, auto-set
});

export type Prospect = z.infer<typeof ProspectSchema>;

// The model has no slot for the caller-owned fields (§7.4).
const StructuredProspectSchema = ProspectSchema.omit({ domain: true, lastResearched: true });

/**
 * Turn the Brain's free-text analysis into a typed prospect (PRD §12.3). Returns the partial:
 * `domain` and `lastResearched` are attached by the caller — no fallbacks or derivations here (§7.4).
 */
export async function structureProspect(text: string, companyName: string) {
  const analysisText = text;
  const { object } = await generateObject({
    model: anthropic('claude-haiku-4-5'),
    schema: StructuredProspectSchema,
    // Pinned verbatim — PRD §12.3.
    prompt: `Extract a structured prospect for ${companyName} from the analysis below. Every field must come from the analysis text — do not invent values. Each signal's \`strength\` must be one of: strong, moderate, weak.

Analysis:
${analysisText}`,
  });
  return object;
}

// PRD §6: lowercase, no whitespace, TLD stripped from domain-shaped input; §7.4: alphanumerics only.
function canonicalDomain(companyName: string): string {
  let name = companyName.trim().toLowerCase();
  const asDomain = name.match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+)(?:\.[a-z0-9-]+)+\/?$/);
  if (asDomain) name = asDomain[1];
  return name.replace(/[^a-z0-9]/g, '');
}

// PRD §15: schema validation failure → retry up to 2 times, then error with diagnostics.
const STRUCTURE_RETRIES = 2;

export async function researchCompany(companyName: string) {
  const domain = canonicalDomain(companyName);
  if (!domain) throw new Error(`Cannot derive a canonical domain from "${companyName}".`);

  // MCP client opened at the top of researchCompany, closed in finally (PRD §12.3).
  const client = await getAirtableMcp();
  try {
    const result = await generateText({
      model: anthropic('claude-haiku-4-5'),
      system: fs.readFileSync('src/agent/prompts/brain.md', 'utf8'),
      prompt: `Research ${companyName}.`,
      tools: { searchWeb, listPreferences, addPreference, removePreference },
      // Room for listPreferences, a few searches, an occasional add/removePreference, plus a
      // synthesis turn. Not `maxSteps` — that's v4 and silently ignored on ai@5 (PRD §4.2).
      stopWhen: stepCountIs(8),
    });

    let prospect: Prospect | undefined;
    let lastError: unknown;
    for (let attempt = 0; attempt <= STRUCTURE_RETRIES && !prospect; attempt++) {
      try {
        const partial = await structureProspect(result.text, companyName);
        // Caller attaches the canonical fields, then validates the full schema (§7.4).
        prospect = ProspectSchema.parse({ ...partial, domain, lastResearched: new Date().toISOString() });
      } catch (err) {
        lastError = err;
      }
    }
    if (!prospect) {
      throw new Error(
        `Could not structure a valid prospect for ${companyName} after ${STRUCTURE_RETRIES + 1} attempts: ` +
          (lastError instanceof Error ? lastError.message : String(lastError)),
      );
    }

    try {
      await upsertProspect(client, prospect);
    } catch (err) {
      // PRD §15: surface the error; print the prospect so the work isn't lost.
      console.error(`Airtable write failed for ${prospect.domain}. Prospect:\n${JSON.stringify(prospect, null, 2)}`);
      throw err;
    }

    return { prospect, steps: result.steps };
  } finally {
    await client.close();
  }
}
