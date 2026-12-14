// The Gemini API provider with `fetch` stubbed (v12 section 5, D10): which statuses are retried and
// how often, and that every failure leaves as a GeminiApiError of the right kind, with the raw body
// kept as its detail (for the console) and never as its kind.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGeminiProvider } from './gemini';
import { GeminiApiError } from './geminiErrors';

const BODY_400_KEY = readFileSync(
  fileURLToPath(new URL('../../fixtures/gemini-api-errors/400-api-key-invalid.json', import.meta.url)),
  'utf8',
);

const sse = (...payloads: unknown[]): Response =>
  new Response(payloads.map((p) => `data: ${JSON.stringify(p)}\n\n`).join(''), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
const text = (t: string) => ({ candidates: [{ content: { parts: [{ text: t }] } }] });

/** fetch answers with these responses in turn (the last one repeats); returns the call count. */
function stubFetch(...responses: (Response | Error | (() => Response))[]): { calls: () => number } {
  let calls = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      const next = responses[Math.min(calls, responses.length - 1)]!;
      calls++;
      if (next instanceof Error) throw next;
      return typeof next === 'function' ? next() : next.clone();
    }),
  );
  return { calls: () => calls };
}

async function collect(options: { online?: boolean; signal?: AbortSignal } = {}): Promise<{ chunks: string[]; error: unknown }> {
  const sleeps: number[] = [];
  const provider = createGeminiProvider('key', 'model', {
    sleep: async (ms) => void sleeps.push(ms),
    online: () => options.online ?? true,
  });
  const chunks: string[] = [];
  try {
    for await (const chunk of provider.streamExplain('prompt', options.signal ?? new AbortController().signal)) chunks.push(chunk);
    return { chunks, error: null };
  } catch (error) {
    return { chunks, error };
  }
}

function expectKind(error: unknown, kind: string): GeminiApiError {
  expect(error).toBeInstanceOf(GeminiApiError);
  expect((error as GeminiApiError).kind).toBe(kind);
  return error as GeminiApiError;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createGeminiProvider — errors (v12)', () => {
  it('streams text as before', async () => {
    stubFetch(sse(text('Hello '), text('world')));
    expect(await collect()).toEqual({ chunks: ['Hello ', 'world'], error: null });
  });

  it('retries 503 twice, then server', async () => {
    const fetch = stubFetch(new Response('{"error":{"code":503,"status":"UNAVAILABLE"}}', { status: 503 }));
    const { error } = await collect();
    expectKind(error, 'server');
    expect(fetch.calls()).toBe(3); // one attempt and 2 retries (D10)
  });

  it('retries 500 the same way, and a retry that succeeds streams', async () => {
    const fetch = stubFetch(new Response('', { status: 500 }), sse(text('ok')));
    expect(await collect()).toEqual({ chunks: ['ok'], error: null });
    expect(fetch.calls()).toBe(2);
  });

  it('does not retry other 5xx (502 is server at once)', async () => {
    const fetch = stubFetch(new Response('<html>Bad Gateway</html>', { status: 502 }));
    expectKind((await collect()).error, 'server');
    expect(fetch.calls()).toBe(1);
  });

  it('429 is still retried 4 times, then quota with the scope its body names', async () => {
    const body = JSON.stringify({
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
          },
        ],
      },
    });
    const fetch = stubFetch(new Response(body, { status: 429 }));
    const error = expectKind((await collect()).error, 'quota');
    expect(error.quotaScope).toBe('day');
    expect(fetch.calls()).toBe(5);
  });

  it('a 400 API_KEY_INVALID is bad-key at once, with the raw body as its detail only', async () => {
    const fetch = stubFetch(new Response(BODY_400_KEY, { status: 400 }));
    const error = expectKind((await collect()).error, 'bad-key');
    expect(fetch.calls()).toBe(1);
    expect(error.detail).toContain('API_KEY_INVALID');
    expect(error.detail).toContain('400');
  });

  it('a TypeError while offline is offline', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    expectKind((await collect({ online: false })).error, 'offline');
  });

  it('a stream that breaks mid-answer is classified too', async () => {
    stubFetch(
      () =>
        new Response(
          new ReadableStream({
            pulls: 0,
            pull(this: { pulls: number }, controller: ReadableStreamDefaultController<Uint8Array>) {
              if (this.pulls++ === 0) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(text('Half'))}\n\n`));
              else controller.error(new TypeError('network error'));
            },
          } as UnderlyingDefaultSource<Uint8Array> & { pulls: number }),
          { status: 200 },
        ),
    );
    const { chunks, error } = await collect({ online: false });
    expect(chunks).toEqual(['Half']);
    expectKind(error, 'offline');
  });

  it('a safety stop is blocked', async () => {
    stubFetch(sse({ candidates: [{ finishReason: 'SAFETY' }] }));
    expectKind((await collect()).error, 'blocked');
    stubFetch(sse({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }));
    expectKind((await collect()).error, 'blocked');
  });

  it('a stream with no text is no-text', async () => {
    stubFetch(sse({ candidates: [{ finishReason: 'STOP' }] }));
    expectKind((await collect()).error, 'no-text');
  });

  it('a stop for another reason with no text is unknown, its reason in the detail', async () => {
    stubFetch(sse({ candidates: [{ finishReason: 'OTHER' }] }));
    expect(expectKind((await collect()).error, 'unknown').detail).toContain('OTHER');
  });

  it('an abort (the popup closed) is not turned into an error kind', async () => {
    const controller = new AbortController();
    controller.abort();
    stubFetch(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
    const { error } = await collect({ signal: controller.signal });
    expect(error).not.toBeInstanceOf(GeminiApiError);
  });
});
