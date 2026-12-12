// Which chat site a hostname belongs to. Pure (no DOM), so it is unit-tested; src/sites/index.ts
// turns the answer into an adapter.

/** 'gemini-app' is the gemini.google.com chat site, never our LLM (that is the Gemini API, src/llm/). */
export type SiteId = 'claude' | 'chatgpt' | 'gemini-app';

const HOSTS = new Map<string, SiteId>([
  ['claude.ai', 'claude'],
  ['chatgpt.com', 'chatgpt'],
  ['gemini.google.com', 'gemini-app'],
]);

/** Exact match only: a look-alike host must never select an adapter. */
export function siteForHostname(hostname: string): SiteId | null {
  return HOSTS.get(hostname) ?? null;
}
