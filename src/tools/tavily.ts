import { tool } from 'ai';
import { z } from 'zod';

// SEO-spam finance listicles that surface for any company-name query and carry
// zero support-fit signal (PRD §16.1). Inline by design — one consumer.
const BLOCKLIST = [
  'tipranks.com',
  'seekingalpha.com',
  'fool.com',
  'benzinga.com',
  'zacks.com',
  'investorplace.com',
] as const;

const MAX_RESULTS = 5;
const FETCH_POOL = 20;
const DEFAULT_RECENCY_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const TAVILY_URL = 'https://api.tavily.com/search';

type SearchResult = { title: string; url: string; snippet: string; publishedDate: string };

type TavilyRawResult = {
  title?: string;
  url?: string;
  content?: string;
  published_date?: string | null;
};

function isBlocked(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return true;
  }
  return BLOCKLIST.some((d) => host === d || host.endsWith(`.${d}`));
}

export const searchWeb = tool({
  description:
    'Search recent news on the web (press releases, funding announcements, hiring news, product launches). ' +
    'Use this to research a company as a sales prospect. Returns up to 5 recent results with title, url, snippet, and publishedDate. ' +
    'Optionally pass recencyDays to narrow the window (default 90 days).',
  inputSchema: z.object({
    query: z.string().describe('The search query, e.g. "Stripe hiring customer support".'),
    recencyDays: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Only return results published within this many days. Defaults to 90.'),
  }),
  execute: async ({ query, recencyDays }): Promise<SearchResult[]> => {
    const apiKey = process.env.TAVILY_API_KEY;
    if (!apiKey) {
      throw new Error(
        'TAVILY_API_KEY is not set. Add it to your Codespaces secrets or to .env (see .env.example), then retry.',
      );
    }

    const days = recencyDays ?? DEFAULT_RECENCY_DAYS;
    const cutoff = Date.now() - days * DAY_MS;

    // Tavily's news date filters are unreliable: each of start_date / days / no filter
    // misses recent items for some queries. Try start_date first, then fall back only
    // when nothing usable survives the local filter (keeps the common case at 1 call).
    const windowStrategies: Record<string, unknown>[] = [
      { start_date: new Date(cutoff).toISOString().slice(0, 10) },
      { days },
      {},
    ];

    for (const windowParams of windowStrategies) {
      const raw = await fetchTavily(apiKey, query, windowParams);
      const results = shapeResults(raw, cutoff);
      if (results.length > 0) return results;
    }
    return [];
  },
});

async function fetchTavily(
  apiKey: string,
  query: string,
  windowParams: Record<string, unknown>,
): Promise<TavilyRawResult[]> {
  const res = await fetch(TAVILY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      query,
      // news topic is required: general-topic results lack published_date (PRD §16.1).
      topic: 'news',
      // basic depth returns empty-after-filter for many company queries; advanced (2 credits)
      // reliably surfaces dated, in-window news.
      search_depth: 'advanced',
      // Over-fetch so the date/blocklist filters still leave enough; output is capped at MAX_RESULTS.
      max_results: FETCH_POOL,
      exclude_domains: [...BLOCKLIST],
      ...windowParams,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(
      `Tavily search failed (HTTP ${res.status}). Check your Tavily dashboard for quota/rate limits or key validity. ${detail}`.trim(),
    );
  }

  const data = (await res.json()) as { results?: TavilyRawResult[] };
  return data.results ?? [];
}

function shapeResults(raw: TavilyRawResult[], cutoff: number): SearchResult[] {
  const results: SearchResult[] = [];
  for (const r of raw) {
    if (results.length >= MAX_RESULTS) break;
    if (!r.url || isBlocked(r.url)) continue;
    if (!r.published_date) continue;
    const ts = Date.parse(r.published_date);
    if (Number.isNaN(ts) || ts < cutoff) continue;
    results.push({
      title: r.title ?? '',
      url: r.url,
      snippet: r.content ?? '',
      publishedDate: new Date(ts).toISOString(),
    });
  }
  return results;
}
