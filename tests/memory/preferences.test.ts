// Spec: PRD §16.1 "Preferences memory", bullets tagged (preferences memory). Behavior: PRD §10.3.
// (preferences wiring) bullets — researchCompany calling these tools — are intentionally absent.
// Runner contract: PRD §16.2. Real src/memory/preferences.md, no mocks, no env dependency.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ToolCallOptions } from 'ai';
import { addPreference, listPreferences, removePreference } from '../../src/memory/preferences.ts';

const PREFS_PATH = fileURLToPath(new URL('../../src/memory/preferences.md', import.meta.url));
const CALL_OPTS = { toolCallId: 'test', messages: [] } satisfies ToolCallOptions;
const HEADER = '# Preferences';

async function list(): Promise<string> {
  return (await listPreferences.execute!({}, CALL_OPTS)) as string;
}
async function add(text: string): Promise<unknown> {
  return addPreference.execute!({ text }, CALL_OPTS);
}
async function remove(text: string): Promise<unknown> {
  return removePreference.execute!({ text }, CALL_OPTS);
}

function bullets(content: string): string[] {
  return content
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2).trim());
}

function seed(items: string[]): void {
  writeFileSync(PREFS_PATH, `${HEADER}\n\n${items.map((t) => `- ${t}`).join('\n')}\n`);
}

describe('Preferences memory — real preferences.md', () => {
  // Bullet: "Tests restore the file (or delete the test-created one) after running."
  // Snapshot whatever the user had, start each test from a missing file, then put it back.
  let original: string | null = null;

  beforeEach(() => {
    original = existsSync(PREFS_PATH) ? readFileSync(PREFS_PATH, 'utf8') : null;
    rmSync(PREFS_PATH, { force: true });
  });

  afterEach(() => {
    try {
      if (original === null) rmSync(PREFS_PATH, { force: true });
      else writeFileSync(PREFS_PATH, original);
    } catch (err) {
      console.warn(`[cleanup] failed to restore ${PREFS_PATH}:`, err);
    }
  });

  // Bullet: "listPreferences() returns the file contents as a string, or "" when the file
  // does not yet exist."
  it('listPreferences returns "" when the file does not exist', async () => {
    expect(await list()).toBe('');
  });

  it('listPreferences returns the file contents as a string', async () => {
    seed(['Prefer subject lines under 50 characters.']);
    expect(await list()).toBe(readFileSync(PREFS_PATH, 'utf8'));
  });

  // Bullet: "addPreference(text) appends a new bullet to the file. Creates the file with a
  // # Preferences header on first write. Round-trips through listPreferences."
  it('addPreference creates the file with a "# Preferences" header on first write', async () => {
    const text = 'Always include the prospect\'s recent hiring trajectory in the overview section.';
    await add(text);
    expect(existsSync(PREFS_PATH)).toBe(true);
    const content = readFileSync(PREFS_PATH, 'utf8');
    expect(content.split('\n')[0]).toBe(HEADER);
    expect(bullets(content)).toEqual([text]);
  });

  it('addPreference appends a new bullet after existing ones', async () => {
    const existing = 'Prefer subject lines under 50 characters.';
    const added = 'For shipping companies, lead with deflection across Cantonese and Bahasa.';
    seed([existing]);
    await add(added);
    const content = readFileSync(PREFS_PATH, 'utf8');
    expect(content.split('\n')[0]).toBe(HEADER);
    expect(bullets(content)).toEqual([existing, added]);
  });

  it('addPreference round-trips through listPreferences', async () => {
    const text = 'For fintech prospects, cite PCI-DSS 4.0 readiness.';
    await add(text);
    expect(bullets(await list())).toContain(text);
  });

  // Bullet: "addPreference(text) is idempotent on exact-match — adding the same preference
  // twice does not duplicate."
  it('addPreference is idempotent on exact match', async () => {
    const text = 'Prefer subject lines under 50 characters.';
    await add(text);
    await add(text);
    expect(bullets(await list()).filter((b) => b === text)).toHaveLength(1);
  });

  // Bullet: "removePreference(text) removes a matching bullet from the file. Match is
  // case-insensitive substring; only the first match is removed."
  it('removePreference removes a bullet by case-insensitive substring match', async () => {
    const keepA = 'Prefer subject lines under 50 characters.';
    const target = 'For shipping companies, lead with deflection across Cantonese and Bahasa.';
    const keepB = 'Always include the prospect\'s recent hiring trajectory in the overview section.';
    seed([keepA, target, keepB]);
    await remove('CANTONESE AND bahasa');
    const content = await list();
    expect(content.split('\n')[0]).toBe(HEADER);
    expect(bullets(content)).toEqual([keepA, keepB]);
  });

  it('removePreference removes only the first of multiple matches', async () => {
    const first = 'Prefer subject lines under 50 characters.';
    const second = 'Never put the company name in subject lines.';
    const other = 'Always include the prospect\'s recent hiring trajectory in the overview section.';
    seed([first, other, second]);
    await remove('Subject Lines');
    expect(bullets(await list())).toEqual([other, second]);
  });
});
