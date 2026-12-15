// Batch B step 0, item 4: the call path uses the cleaned key. A key saved before the options page
// cleaned it (a line break inside, wrapping quotes, a NAME= prefix) must reach the provider cleaned,
// and a key that cleans to nothing is "no key" (the first-run card's backstop).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'AIzaSyA-1234567890abcdefghijklmnopqrstu';

const created: { apiKey: string }[] = [];
let storedKey = '';

vi.mock('@/llm/gemini', () => ({
  DEFAULT_MODEL_ID: 'test-model',
  createGeminiProvider: (apiKey: string) => {
    created.push({ apiKey });
    return {
      async *streamExplain(): AsyncGenerator<string> {
        yield 'answer';
      },
    };
  },
}));
vi.mock('@/options/storage', () => ({
  getSettings: async () => ({ apiKey: storedKey, modelId: '' }),
}));

type MessageListener = (raw: unknown) => void;

/** Registers the listener against a fake runtime and connects one port; resolves with what it posted. */
async function explainWith(stored: string): Promise<{ posted: { type: string }[] }> {
  storedKey = stored;
  const posted: { type: string }[] = [];
  let onMessage: MessageListener = () => undefined;
  const port = {
    name: 'explain',
    postMessage: (m: { type: string }) => void posted.push(m),
    onDisconnect: { addListener: () => undefined },
    onMessage: { addListener: (l: MessageListener) => void (onMessage = l) },
  };
  (globalThis as unknown as Record<string, unknown>).browser = {
    runtime: { onConnect: { addListener: (l: (p: typeof port) => void) => l(port) } },
  };
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { registerExplainPortListener } = await import('./handleExplain');
  const { EXPLAIN_PORT_NAME } = await import('@/messaging/types');
  port.name = EXPLAIN_PORT_NAME;
  registerExplainPortListener();
  onMessage({ type: 'explain-request', requestId: 'r1', prompt: 'p' });
  for (let i = 0; i < 20; i++) await Promise.resolve();
  return { posted };
}

beforeEach(() => {
  created.length = 0;
});
afterEach(() => vi.restoreAllMocks());

describe('handleExplain uses the cleaned API key (batch B step 0, item 4)', () => {
  it('a key with a line break inside, wrapping quotes and a NAME= prefix reaches the provider clean', async () => {
    for (const stored of [`${KEY.slice(0, 9)}\n${KEY.slice(9)}`, `"${KEY}"`, `GEMINI_API_KEY=${KEY}`, ` ${KEY}\u200B\n`]) {
      created.length = 0;
      const { posted } = await explainWith(stored);
      expect(created, JSON.stringify(stored)).toEqual([{ apiKey: KEY }]);
      expect(posted.map((m) => m.type)).toEqual(['explain-chunk', 'explain-done']);
    }
  });

  it('a key that is only stray characters is no key: the call is refused before any provider is made', async () => {
    const { posted } = await explainWith(' \u200B\n"" ');
    expect(created).toEqual([]);
    expect(posted.map((m) => m.type)).toEqual(['explain-error']);
  });
});
