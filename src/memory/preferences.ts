import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tool } from 'ai';
import { z } from 'zod';

// PRD §10.2: the store lives next to the code that owns it.
const PREFS_PATH = fileURLToPath(new URL('./preferences.md', import.meta.url));
const HEADER = '# Preferences';

function read(): string {
  return existsSync(PREFS_PATH) ? readFileSync(PREFS_PATH, 'utf8') : '';
}

function bulletText(line: string): string | null {
  return line.startsWith('- ') ? line.slice(2).trim() : null;
}

export const listPreferences = tool({
  description:
    "Read the user's saved preferences (the lens for analysis and outreach). " +
    'Call this first on every run, then apply any preference that matches the prospect and cite it. ' +
    'Returns the preferences Markdown as a string, or an empty string if none are saved.',
  inputSchema: z.object({}),
  execute: async (): Promise<string> => read(),
});

export const addPreference = tool({
  description:
    'Save a preference the user explicitly stated in their message (e.g. "for shipping companies, always lead with X", ' +
    '"prefer subject lines under 50 characters"). Only call this for preferences the user stated — never invent or infer one. ' +
    'Saving the same text twice is a no-op.',
  inputSchema: z.object({
    text: z.string().min(1).describe('The preference, in the user\'s words, as a single sentence.'),
  }),
  execute: async ({ text }): Promise<string> => {
    const pref = text.trim();
    const content = read();
    const lines = content === '' ? [HEADER, ''] : content.replace(/\n+$/, '').split('\n');
    if (lines.some((l) => bulletText(l) === pref)) {
      return `Preference already saved: ${pref}`;
    }
    lines.push(`- ${pref}`);
    writeFileSync(PREFS_PATH, `${lines.join('\n')}\n`);
    return `Saved preference: ${pref}`;
  },
});

export const removePreference = tool({
  description:
    'Remove a saved preference when the user asks to forget or remove one (e.g. "forget that multilingual rule"). ' +
    'Pass a distinctive fragment of the preference; matching is case-insensitive substring and only the first match is removed.',
  inputSchema: z.object({
    text: z.string().min(1).describe('A fragment of the preference to remove.'),
  }),
  execute: async ({ text }): Promise<string> => {
    const needle = text.trim().toLowerCase();
    const content = read();
    if (content === '') return `No saved preference matches: ${text}`;
    const lines = content.split('\n');
    const idx = lines.findIndex((l) => bulletText(l)?.toLowerCase().includes(needle));
    if (idx === -1) return `No saved preference matches: ${text}`;
    const [removed] = lines.splice(idx, 1);
    writeFileSync(PREFS_PATH, lines.join('\n'));
    return `Removed preference: ${bulletText(removed!)}`;
  },
});
