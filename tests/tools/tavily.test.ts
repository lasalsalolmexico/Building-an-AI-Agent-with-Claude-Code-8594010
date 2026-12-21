// Spec: PRD §16.1 "Tavily web search — searchWeb", bullets tagged (searchWeb build).
// Runner contract: PRD §16.2. Tool call shape: PRD §4.2 (ai@5 execute(input, options)).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToolCallOptions } from 'ai';
import { searchWeb } from '../../src/tools/tavily.ts';

type SearchResult = { title: string; url: string; snippet: string; publishedDate: string };

const CALL_OPTS = { toolCallId: 'test', messages: [] } satisfies ToolCallOptions;
const DAY_MS = 24 * 60 * 60 * 1000;
// Date-only published dates (e.g. "2026-09-22") parse to midnight UTC, so allow one
// day of slack at the window edge to avoid timezone flakiness.
const EDGE_SLACK_MS = DAY_MS;

// PRD §16.1: the blocklist "must include at minimum" these four domains.
const REQUIRED_BLOCKED_DOMAINS = ['tipranks.com', 'seekingalpha.com', 'fool.com', 'benzinga.com'];

async function search(input: { query: string; recencyDays?: number }): Promise<SearchResult[]> {
  return (await searchWeb.execute!(input, CALL_OPTS)) as SearchResult[];
}

function expectAllWithinWindow(results: SearchResult[], days: number) {
  const now = Date.now();
  for (const r of results) {
    const ts = Date.parse(r.publishedDate);
    expect(Number.isNaN(ts), `unparseable publishedDate "${r.publishedDate}" (${r.url})`).toBe(false);
    expect(now - ts, `${r.publishedDate} is older than ${days} days (${r.url})`).toBeLessThanOrEqual(
      days * DAY_MS + EDGE_SLACK_MS,
    );
  }
}

function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase();
}

describe('Tavily — missing env (always runs)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('throws a clear, actionable error naming TAVILY_API_KEY when it is missing', async () => {
    vi.stubEnv('TAVILY_API_KEY', '');
    await expect(search({ query: 'Stripe funding' })).rejects.toThrow(/TAVILY_API_KEY/);
  });
});

if (!process.env.TAVILY_API_KEY) {
  console.warn('[skip] TAVILY_API_KEY unset — Tavily real-API suite skipped');
}

describe.skipIf(!process.env.TAVILY_API_KEY)('Tavily — real API', () => {
  it('returns a non-empty result list for a normal string query', async () => {
    const results = await search({ query: 'Stripe funding announcement' });
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
  });

  it('returns results with exactly { title, url, snippet, publishedDate } — no leaked Tavily fields', async () => {
    const results = await search({ query: 'Shopify hiring customer support' });
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(Object.keys(r).sort()).toEqual(['publishedDate', 'snippet', 'title', 'url']);
      expect(typeof r.title).toBe('string');
      expect(typeof r.url).toBe('string');
      expect(typeof r.snippet).toBe('string');
      expect(typeof r.publishedDate).toBe('string');
    }
  });

  it('defaults recencyDays to 90 when the caller does not specify it', async () => {
    const results = await search({ query: 'Microsoft product launch' });
    expect(results.length).toBeGreaterThan(0);
    expectAllWithinWindow(results, 90);
  });

  it('only returns results with a parseable publishedDate inside the requested recencyDays window', async () => {
    const recencyDays = 7;
    const results = await search({ query: 'Apple news', recencyDays });
    expectAllWithinWindow(results, recencyDays);
  });

  it('excludes results from blocklisted SEO-spam finance domains', async () => {
    // Stock-ticker queries are where these finance listicle sites surface most.
    const results = await search({ query: 'Nvidia stock analysis NVDA' });
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      const host = hostOf(r.url);
      for (const blocked of REQUIRED_BLOCKED_DOMAINS) {
        const isBlocked = host === blocked || host.endsWith(`.${blocked}`);
        expect(isBlocked, `blocklisted domain leaked: ${r.url}`).toBe(false);
      }
    }
  });
});
