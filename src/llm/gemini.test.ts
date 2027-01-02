// The Gemini API provider with `fetch` stubbed (v12 section 5, D10): which statuses are retried and
// how often, and that every failure leaves as a GeminiApiError of the right kind, with the raw body
// kept as its detail (for the console) and never as its kind.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGeminiProvider, emptyStreamStats, streamEndLine, streamVerdict } from './gemini';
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
/** The last chunk of a finished answer: its text, STOP and the usage, on one payload (as Gemini sends it). */
const last = (t: string, finishReason = 'STOP', usage: Record<string, number> = {}) => ({
  candidates: [{ content: { parts: [{ text: t }] }, finishReason }],
  usageMetadata: usage,
});
/** A body made of these raw strings, one per read, then the end. */
const rawBody = (...parts: string[]): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
        controller.close();
      },
    }),
    { status: 200 },
  );
const quota429 = (quotaId: string | null): Response =>
  new Response(
    JSON.stringify({
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        details: quotaId ? [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId }] }] : [],
      },
    }),
    { status: 429 },
  );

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
    stubFetch(sse(text('Hello '), last('world')));
    expect(await collect()).toEqual({ chunks: ['Hello ', 'world'], error: null });
  });

  it('retries 503 twice, then server', async () => {
    const fetch = stubFetch(new Response('{"error":{"code":503,"status":"UNAVAILABLE"}}', { status: 503 }));
    const { error } = await collect();
    expectKind(error, 'server');
    expect(fetch.calls()).toBe(3); // one attempt and 2 retries (D10)
  });

  it('retries 500 the same way, and a retry that succeeds streams', async () => {
    const fetch = stubFetch(new Response('', { status: 500 }), sse(last('ok')));
    expect(await collect()).toEqual({ chunks: ['ok'], error: null });
    expect(fetch.calls()).toBe(2);
  });

  it('does not retry other 5xx (502 is server at once)', async () => {
    const fetch = stubFetch(new Response('<html>Bad Gateway</html>', { status: 502 }));
    expectKind((await collect()).error, 'server');
    expect(fetch.calls()).toBe(1);
  });

  it('a per-minute 429 is still retried 4 times, then quota with its scope', async () => {
    const fetch = stubFetch(quota429('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'));
    const error = expectKind((await collect()).error, 'quota');
    expect(error.quotaScope).toBe('minute');
    expect(fetch.calls()).toBe(5);
  });

  it('a per-day 429 is not retried: exactly one fetch, quota with scope day (batch A fix, item 5)', async () => {
    const fetch = stubFetch(quota429('GenerateRequestsPerDayPerProjectPerModel-FreeTier'));
    const error = expectKind((await collect()).error, 'quota');
    expect(error.quotaScope).toBe('day');
    expect(fetch.calls()).toBe(1);
  });

  it('a 429 that names no quota keeps the retries (it may be per-minute)', async () => {
    const fetch = stubFetch(quota429(null));
    const error = expectKind((await collect()).error, 'quota');
    expect(error.quotaScope).toBeNull();
    expect(fetch.calls()).toBe(5);
  });

  it('a per-day 429 after a per-minute one stops at once', async () => {
    const fetch = stubFetch(quota429('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'), quota429('GenerateRequestsPerDayPerProjectPerModel-FreeTier'));
    expect(expectKind((await collect()).error, 'quota').quotaScope).toBe('day');
    expect(fetch.calls()).toBe(2);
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

  it('a stop for another reason with no text is cut-short, its reason in the detail', async () => {
    stubFetch(sse({ candidates: [{ finishReason: 'OTHER' }] }));
    expect(expectKind((await collect()).error, 'cut-short').detail).toContain('OTHER');
  });

  it('an abort (the popup closed) is not turned into an error kind', async () => {
    const controller = new AbortController();
    controller.abort();
    stubFetch(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
    const { error } = await collect({ signal: controller.signal });
    expect(error).not.toBeInstanceOf(GeminiApiError);
  });
});

// Batch A fix, item 1 (seen live twice: an answer cut mid-sentence shown as finished). A stream is
// complete ONLY when the provider saw finishReason STOP; every other ending is `cut-short`, after the
// text that did arrive. Safety reasons stay `blocked` and an empty stream with no reason `no-text`.
describe('createGeminiProvider — a stream is complete only on STOP (batch A fix, item 1)', () => {
  it('MAX_TOKENS on the last text chunk is cut-short, after the text was yielded', async () => {
    stubFetch(sse(text('Here is how that plays out '), last('in a few different scenarios', 'MAX_TOKENS')));
    const { chunks, error } = await collect();
    expect(chunks).toEqual(['Here is how that plays out ', 'in a few different scenarios']);
    expect(expectKind(error, 'cut-short').detail).toContain('MAX_TOKENS');
  });

  it('text, then the body ends with no finishReason: stream-dropped (round S)', async () => {
    stubFetch(sse(text('The highlighted fragment—')));
    const { chunks, error } = await collect();
    expect(chunks).toEqual(['The highlighted fragment—']);
    expect(expectKind(error, 'stream-dropped').detail).toMatch(/no finishReason/i);
  });

  it('the stream cut mid-chunk (the last event is half a JSON line, then the end): cut-short', async () => {
    const whole = `data: ${JSON.stringify(text('First part. '))}\n\n`;
    const half = `data: ${JSON.stringify(last('Second part.')).slice(0, 25)}`;
    stubFetch(() => rawBody(whole, half));
    const { chunks, error } = await collect();
    expect(chunks).toEqual(['First part. ']);
    expectKind(error, 'stream-dropped');
  });

  it('an unparsable event in the middle is cut-short even when STOP came later (text may be missing)', async () => {
    stubFetch(() => rawBody(`data: ${JSON.stringify(text('A '))}\n\n`, 'data: {"candidates": [\n\n', `data: ${JSON.stringify(last('B'))}\n\n`));
    expectKind((await collect()).error, 'cut-short'); // a reason (STOP) was seen, so not a drop
  });

  it('STOP on the same payload as the last text: complete', async () => {
    stubFetch(sse(text('Hello '), last('world.')));
    expect(await collect()).toEqual({ chunks: ['Hello ', 'world.'], error: null });
  });

  it('STOP on a payload of its own after the text: complete', async () => {
    stubFetch(sse(text('Hello.'), { candidates: [{ finishReason: 'STOP' }], usageMetadata: { totalTokenCount: 3 } }));
    expect(await collect()).toEqual({ chunks: ['Hello.'], error: null });
  });

  it('SAFETY after some text is blocked (not dropped, not finished)', async () => {
    stubFetch(sse(text('Part of an answer '), last('and more', 'SAFETY')));
    const { chunks, error } = await collect();
    expect(chunks).toEqual(['Part of an answer ', 'and more']);
    expectKind(error, 'blocked');
    stubFetch(sse(text('Part '), { candidates: [{ finishReason: 'RECITATION' }] }));
    expectKind((await collect()).error, 'blocked');
  });

  it('OTHER, FINISH_REASON_UNSPECIFIED and an unknown reason after text are cut-short', async () => {
    for (const reason of ['OTHER', 'FINISH_REASON_UNSPECIFIED', 'SOMETHING_NEW']) {
      stubFetch(sse(text('Some '), last('text', reason)));
      expect(expectKind((await collect()).error, 'cut-short').detail, reason).toContain(reason);
    }
  });

  it('no text and no reason at all stays no-text', async () => {
    stubFetch(sse({ usageMetadata: { promptTokenCount: 5 } }));
    expectKind((await collect()).error, 'no-text');
  });

  it('the newer delta shape has no end marker: a delta stream without STOP is stream-dropped (no invented end)', async () => {
    stubFetch(sse({ delta: { type: 'text', text: 'Hi' } }));
    const { chunks, error } = await collect();
    expect(chunks).toEqual(['Hi']);
    expectKind(error, 'stream-dropped');
  });

  it('SSE events separated by \\r\\n\\r\\n are parsed, and each streams as it arrives', async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
    stubFetch(() => new Response(body, { status: 200 }));
    const provider = createGeminiProvider('key', 'model', { sleep: async () => undefined, online: () => true });
    const iterator = provider.streamExplain('prompt', new AbortController().signal);
    const encode = (s: string) => new TextEncoder().encode(s);
    // The separator split across two reads (\r\n | \r\n) must still end the event.
    controller.enqueue(encode(`data: ${JSON.stringify(text('Hello '))}\r\n`));
    controller.enqueue(encode(`\r\ndata: ${JSON.stringify(last('world'))}\r`));
    const first = await Promise.race([
      iterator.next(),
      new Promise<'still waiting'>((resolve) => setTimeout(() => resolve('still waiting'), 200)),
    ]);
    expect(first).toEqual({ done: false, value: 'Hello ' }); // before the body ended
    controller.enqueue(encode('\n\r\n'));
    controller.close();
    expect(await iterator.next()).toEqual({ done: false, value: 'world' });
    expect(await iterator.next()).toEqual({ done: true, value: undefined });
  });
});

// Item 1, logging: one [gloss-ai] line in the service worker console at EVERY stream end, success or
// not, never gated by the debug toggle, and never with any answer or prompt text in it.
describe('createGeminiProvider — the stream-end line (batch A fix, item 1)', () => {
  const PROMPT_TEXT = 'SECRET-PROMPT-WORDS';
  const ANSWER_TEXT = 'SECRET-ANSWER-WORDS';

  async function run(response: Response | (() => Response)): Promise<{ lines: string[]; error: unknown }> {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    stubFetch(response);
    const provider = createGeminiProvider('key', 'gemini-test-model', { sleep: async () => undefined, online: () => true });
    let error: unknown = null;
    try {
      for await (const chunk of provider.streamExplain(PROMPT_TEXT, new AbortController().signal)) void chunk;
    } catch (e) {
      error = e;
    }
    const lines = [...info.mock.calls, ...warn.mock.calls, ...log.mock.calls].map((call) => call.map(String).join(' '));
    info.mockRestore();
    warn.mockRestore();
    log.mockRestore();
    return { lines, error };
  }

  it('a complete stream: one info line with the model, STOP, a clean end, the counts and the usage', async () => {
    const usage = { promptTokenCount: 120, candidatesTokenCount: 40, thoughtsTokenCount: 7, totalTokenCount: 167 };
    const { lines } = await run(sse(text(`${ANSWER_TEXT} `), last(ANSWER_TEXT, 'STOP', usage)));
    const ends = lines.filter((line) => line.includes('stream ended'));
    expect(ends).toHaveLength(1);
    const line = ends[0]!;
    expect(line).toMatch(/^\[gloss-ai\] /);
    expect(line).toContain('gemini-test-model');
    expect(line).toContain('complete');
    expect(line).toContain('finishReason STOP');
    expect(line).toContain('body ended cleanly');
    expect(line).toContain('2 text chunks');
    expect(line).toContain(`${ANSWER_TEXT.length * 2 + 1} characters`);
    expect(line).toContain('prompt 120');
    expect(line).toContain('candidates 40');
    expect(line).toContain('thoughts 7');
    expect(line).toContain('total 167');
  });

  it('a CRLF body says so in the line (how the live run tells which separator Google sends)', async () => {
    const { lines } = await run(() => rawBody(`data: ${JSON.stringify(last(ANSWER_TEXT))}\r\n\r\n`));
    const line = lines.find((l) => l.includes('stream ended'))!;
    expect(line).toContain('complete');
    expect(line).toContain('body ended cleanly (CRLF line ends)');
  });

  it('a cut stream: the line says cut-short and finishReason none', async () => {
    const { lines } = await run(sse(text(ANSWER_TEXT)));
    const line = lines.find((l) => l.includes('stream ended'))!;
    expect(line).toContain('stream-dropped');
    expect(line).toContain('finishReason none');
    expect(line).toContain('usage none');
  });

  it('a partial last event: the line says the body did not end cleanly', async () => {
    const { lines } = await run(() => rawBody(`data: ${JSON.stringify(text(ANSWER_TEXT))}\n\n`, `data: {"candidates":[{"content":{"parts":[{"text":"${ANSWER_TEXT}`));
    const line = lines.find((l) => l.includes('stream ended'))!;
    expect(line).toContain('stream-dropped');
    expect(line).toMatch(/body ended with 1 unparsed event/);
  });

  it('a read error mid-stream is logged too', async () => {
    const { lines, error } = await run(
      () =>
        new Response(
          new ReadableStream({
            pulls: 0,
            pull(this: { pulls: number }, controller: ReadableStreamDefaultController<Uint8Array>) {
              if (this.pulls++ === 0) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(text(ANSWER_TEXT))}\n\n`));
              else controller.error(new TypeError('network error'));
            },
          } as UnderlyingDefaultSource<Uint8Array> & { pulls: number }),
          { status: 200 },
        ),
    );
    expectKind(error, 'stream-dropped'); // online, the read failed: a dropped connection, not "offline" (round S)
    const line = lines.find((l) => l.includes('stream ended'))!;
    expect(line).toContain('stream-dropped');
    expect(line).toMatch(/body read failed/);
  });

  it('never logs the prompt or any answer text, in any line, whatever happens', async () => {
    const bodies: (Response | (() => Response))[] = [
      sse(text(ANSWER_TEXT), last(ANSWER_TEXT)),
      sse(text(ANSWER_TEXT)),
      () => rawBody(`data: ${JSON.stringify(text(ANSWER_TEXT))}\n\n`, `data: {"candidates":[{"content":{"parts":[{"text":"${ANSWER_TEXT}`),
      sse(text(ANSWER_TEXT), last(ANSWER_TEXT, 'SAFETY')),
      sse({ candidates: [{ content: { parts: [{ thought: true }] } }], note: ANSWER_TEXT }),
    ];
    for (const body of bodies) {
      const { lines } = await run(body);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).not.toContain(ANSWER_TEXT);
        expect(line).not.toContain(PROMPT_TEXT);
      }
    }
  });
});

// Fix round 2, M5: the stream-end line is written also when the stream never opened (an HTTP failure,
// the per-day 429 included, a missing body, a fetch that threw): a short form with the model and the
// status or kind, never any text. An abort (the popup closed) is logged at info, not warn.
describe('createGeminiProvider — the stream-end line when the stream never opened (fix round 2, M5)', () => {
  const PROMPT_TEXT = 'SECRET-PROMPT-WORDS';

  async function run(
    responses: (Response | Error | (() => Response))[],
    signal: AbortSignal = new AbortController().signal,
  ): Promise<{ info: string[]; warn: string[]; error: unknown }> {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFetch(...responses);
    const provider = createGeminiProvider('key', 'gemini-test-model', { sleep: async () => undefined, online: () => true });
    let error: unknown = null;
    try {
      for await (const chunk of provider.streamExplain(PROMPT_TEXT, signal)) void chunk;
    } catch (e) {
      error = e;
    }
    const lines = (spy: typeof info) => spy.mock.calls.map((call) => call.map(String).join(' '));
    const result = { info: lines(info), warn: lines(warn), error };
    info.mockRestore();
    warn.mockRestore();
    return result;
  }
  const ended = (lines: string[]) => lines.filter((line) => line.includes('stream ended'));

  it('a per-day 429: one warn line with the model, the kind and the status; the body is not in it', async () => {
    const { warn, info, error } = await run([quota429('GenerateRequestsPerDayPerProjectPerModel-FreeTier')]);
    expectKind(error, 'quota');
    expect(ended(info)).toHaveLength(0);
    const lines = ended(warn);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\[gloss-ai\] Gemini API stream ended \(model gemini-test-model\): quota/);
    expect(lines[0]).toContain('HTTP 429');
    expect(lines[0]).toContain('never opened');
    expect(lines[0]).not.toContain('GenerateRequestsPerDay');
    expect(lines[0]).not.toContain('RESOURCE_EXHAUSTED');
  });

  it('a 500 after its retries: one line (not one per attempt), with server and HTTP 500', async () => {
    const { warn } = await run([new Response('oops', { status: 500 })]);
    const lines = ended(warn);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('server');
    expect(lines[0]).toContain('HTTP 500');
  });

  it('an OK response with no body: the line says so', async () => {
    const { warn, error } = await run([() => new Response(null, { status: 200 })]);
    expectKind(error, 'unknown');
    const lines = ended(warn);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('HTTP 200');
    expect(lines[0]).toContain('no readable body');
  });

  it('a fetch that threw: the line says no HTTP response came', async () => {
    const { warn, error } = await run([new TypeError('Failed to fetch')]);
    expect(error).toBeInstanceOf(GeminiApiError);
    const lines = ended(warn);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain((error as GeminiApiError).kind);
    expect(lines[0]).toContain('no HTTP response');
  });

  it('an abort before the stream opened is logged at info, not warn', async () => {
    const controller = new AbortController();
    controller.abort();
    const { info, warn } = await run([Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })], controller.signal);
    expect(ended(warn)).toHaveLength(0);
    expect(ended(info)).toHaveLength(1);
    expect(ended(info)[0]).toContain('cancelled by the reader');
    expect(ended(info)[0]).not.toContain('aborted');
    expect(ended(info)[0]).toContain('the stream never opened');
  });

  it('an abort mid-stream is logged at info, not warn', async () => {
    const controller = new AbortController();
    const body = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pulls: 0,
          pull(this: { pulls: number }, stream: ReadableStreamDefaultController<Uint8Array>) {
            if (this.pulls++ === 0) {
              stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(text('part'))}\n\n`));
            } else {
              controller.abort();
              stream.error(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
            }
          },
        } as UnderlyingDefaultSource<Uint8Array> & { pulls: number }),
        { status: 200 },
      );
    const { info, warn } = await run([body], controller.signal);
    expect(ended(warn)).toHaveLength(0);
    expect(ended(info)).toHaveLength(1);
    // Batch B step 0, item 3 (V12-Z3): the reader's cancel is not a failed body read.
    expect(ended(info)[0]).toMatch(/: cancelled by the reader; finishReason none; body read stopped by the cancel; 1 text chunks, 4 characters/);
    expect(ended(info)[0]).not.toMatch(/aborted|body read failed|CRLF/);
  });

  it('a read that fails with the signal NOT aborted still says the body read failed (a real failure)', async () => {
    const { warn } = await run([
      () =>
        new Response(
          new ReadableStream({
            pulls: 0,
            pull(this: { pulls: number }, stream: ReadableStreamDefaultController<Uint8Array>) {
              if (this.pulls++ === 0) stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(text('part'))}\n\n`));
              else stream.error(new TypeError('network error'));
            },
          } as UnderlyingDefaultSource<Uint8Array> & { pulls: number }),
          { status: 200 },
        ),
    ]);
    expect(ended(warn)[0]).toMatch(/body read failed/);
    expect(ended(warn)[0]).not.toContain('cancelled by the reader');
  });

  it('never logs the prompt, whatever happens before the stream opens', async () => {
    for (const responses of [[quota429(null)], [new Response(PROMPT_TEXT, { status: 400 })], [new TypeError('Failed to fetch')]]) {
      const { info, warn } = await run(responses);
      for (const line of [...info, ...warn]) expect(line).not.toContain(PROMPT_TEXT);
    }
  });
});

// Fix round 2, M6: the SSE spec joins the `data:` lines of one event with "\n" into one payload.
describe('createGeminiProvider — a multi-line data field (fix round 2, M6)', () => {
  it('two data lines of one event are one JSON payload', async () => {
    const payload = JSON.stringify(last('joined text'));
    const cut = payload.indexOf('"parts"');
    stubFetch(() => rawBody(`data: ${payload.slice(0, cut)}\ndata: ${payload.slice(cut)}\n\n`));
    const { chunks, error } = await collect();
    expect(error).toBeNull();
    expect(chunks).toEqual(['joined text']);
  });

  it('the same with CRLF line ends', async () => {
    const payload = JSON.stringify(last('joined text'));
    const cut = payload.indexOf('"parts"');
    stubFetch(() => rawBody(`data: ${payload.slice(0, cut)}\r\ndata: ${payload.slice(cut)}\r\n\r\n`));
    const { chunks, error } = await collect();
    expect(error).toBeNull();
    expect(chunks).toEqual(['joined text']);
  });

  it('one-line events are unchanged, with or without the space after the colon', async () => {
    stubFetch(() => rawBody(`data: ${JSON.stringify(text('one '))}\n\ndata:${JSON.stringify(last('two'))}\n\n`));
    const { chunks, error } = await collect();
    expect(error).toBeNull();
    expect(chunks).toEqual(['one ', 'two']);
  });
});


// Round S (the live "answer was cut short" x4): every early end names its finishReason (or none) in one
// service-worker line, an error INSIDE an open stream is classified like an HTTP error, and a dropped
// stream is its own temporary kind.
const bodyThenError = (error: unknown) => () =>
  new Response(
    new ReadableStream({
      pulls: 0,
      pull(this: { pulls: number }, controller: ReadableStreamDefaultController<Uint8Array>) {
        if (this.pulls++ === 0) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(text('Some text. '))}\n\n`));
        else controller.error(error);
      },
    } as UnderlyingDefaultSource<Uint8Array> & { pulls: number }),
    { status: 200 },
  );

describe('streamVerdict — an error payload inside the stream (round S)', () => {
  const withError = (code: number | null, status: string | null, chunks = 0) => ({
    ...emptyStreamStats(),
    body: 'ended' as const,
    chunks,
    chars: chunks * 10,
    streamError: { code, status },
  });
  it('503 UNAVAILABLE is server; 500 INTERNAL is server', () => {
    expect(streamVerdict(withError(503, 'UNAVAILABLE'))?.kind).toBe('server');
    expect(streamVerdict(withError(500, 'INTERNAL'))?.kind).toBe('server');
    expect(streamVerdict(withError(503, null))?.kind).toBe('server');
    expect(streamVerdict(withError(null, 'UNAVAILABLE'))?.kind).toBe('server');
  });
  it('504 DEADLINE_EXCEEDED is timeout', () => {
    expect(streamVerdict(withError(504, 'DEADLINE_EXCEEDED'))?.kind).toBe('timeout');
    expect(streamVerdict(withError(null, 'DEADLINE_EXCEEDED'))?.kind).toBe('timeout');
  });
  it('429 RESOURCE_EXHAUSTED is quota', () => {
    expect(streamVerdict(withError(429, 'RESOURCE_EXHAUSTED'))?.kind).toBe('quota');
  });
  it('400 / 404 / 401 go as the HTTP mapping does; an unknown error is unknown', () => {
    expect(streamVerdict(withError(401, 'UNAUTHENTICATED'))?.kind).toBe('bad-key');
    expect(streamVerdict(withError(400, 'INVALID_ARGUMENT'))?.kind).toBe('bad-request');
    expect(streamVerdict(withError(null, null))?.kind).toBe('unknown');
  });
  it('text before the error still gives the error kind, never cut-short, even with STOP seen', () => {
    const stats = { ...withError(503, 'UNAVAILABLE', 4), finishReason: 'STOP' };
    expect(streamVerdict(stats)?.kind).toBe('server');
  });
});

describe('createGeminiProvider — an error payload inside an open stream (round S)', () => {
  const errorPayload = (code: number, status: string, extra: Record<string, unknown> = {}) => ({
    error: { code, status, message: 'SECRET-API-MESSAGE', ...extra },
  });
  it('HTTP 200 then {"error":{"code":503}} is server, after the text was yielded', async () => {
    stubFetch(sse(text('Part one. '), errorPayload(503, 'UNAVAILABLE')));
    const { chunks, error } = await collect();
    expect(chunks).toEqual(['Part one. ']);
    expectKind(error, 'server');
  });
  it('504 DEADLINE_EXCEEDED is timeout; 429 is quota with its scope from the payload', async () => {
    stubFetch(sse(errorPayload(504, 'DEADLINE_EXCEEDED')));
    expectKind((await collect()).error, 'timeout');
    stubFetch(
      sse(
        errorPayload(429, 'RESOURCE_EXHAUSTED', {
          details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }],
        }),
      ),
    );
    const quota = expectKind((await collect()).error, 'quota');
    expect(quota.quotaScope).toBe('day');
    stubFetch(sse(errorPayload(429, 'RESOURCE_EXHAUSTED')));
    expect(expectKind((await collect()).error, 'quota').quotaScope).toBeNull();
  });
  it('a body read that fails while online is stream-dropped; while offline it is offline', async () => {
    stubFetch(bodyThenError(new TypeError('terminated')));
    expectKind((await collect()).error, 'stream-dropped');
    stubFetch(bodyThenError(new TypeError('terminated')));
    expectKind((await collect({ online: false })).error, 'offline');
  });
});

describe('streamEndLine — every early end names its finishReason and, for an error, its code and status (round S)', () => {
  const base = { ...emptyStreamStats(), body: 'ended' as const, chunks: 3, chars: 90 };
  const cases: { name: string; stats: ReturnType<typeof emptyStreamStats>; outcome: string; expect: string[] }[] = [
    { name: 'complete', stats: { ...base, finishReason: 'STOP' }, outcome: 'complete', expect: ['finishReason STOP'] },
    { name: 'MAX_TOKENS', stats: { ...base, finishReason: 'MAX_TOKENS' }, outcome: 'cut-short', expect: ['cut-short', 'finishReason MAX_TOKENS'] },
    { name: 'OTHER', stats: { ...base, finishReason: 'OTHER' }, outcome: 'cut-short', expect: ['finishReason OTHER'] },
    { name: 'a safety reason', stats: { ...base, finishReason: 'SAFETY' }, outcome: 'blocked', expect: ['blocked', 'finishReason SAFETY'] },
    { name: 'RECITATION', stats: { ...base, finishReason: 'RECITATION' }, outcome: 'blocked', expect: ['finishReason RECITATION'] },
    { name: 'no finishReason', stats: base, outcome: 'stream-dropped', expect: ['stream-dropped', 'finishReason none'] },
    {
      name: 'an in-stream error',
      stats: { ...base, streamError: { code: 503, status: 'UNAVAILABLE' } },
      outcome: 'server',
      expect: ['server', 'finishReason none', 'error code 503 status UNAVAILABLE'],
    },
    {
      name: 'an in-stream error with a finishReason',
      stats: { ...base, finishReason: 'STOP', streamError: { code: 504, status: 'DEADLINE_EXCEEDED' } },
      outcome: 'timeout',
      expect: ['timeout', 'finishReason STOP', 'error code 504 status DEADLINE_EXCEEDED'],
    },
    { name: 'an error with no code or status', stats: { ...base, streamError: { code: null, status: null } }, outcome: 'unknown', expect: ['error code none status none'] },
    { name: 'a body read failure', stats: { ...base, body: 'read-failed' as const }, outcome: 'stream-dropped', expect: ['body read failed', 'finishReason none'] },
    { name: 'unparsed events', stats: { ...base, unparsedEvents: 2 }, outcome: 'stream-dropped', expect: ['2 unparsed events', 'finishReason none'] },
    { name: 'a cancel', stats: { ...base, body: 'open' as const }, outcome: 'cancelled by the reader', expect: ['cancelled by the reader', 'finishReason none'] },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const line = streamEndLine('m', c.stats, c.outcome);
      for (const part of c.expect) expect(line, part).toContain(part);
      expect(line).toMatch(/^\[gloss-ai\] Gemini API stream ended \(model m\): /);
    });
  }
  it('an in-stream error line holds no message text, through the provider', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFetch(sse(text('Some text. '), { error: { code: 503, status: 'UNAVAILABLE', message: 'SECRET-API-MESSAGE overloaded' } }));
    await collect();
    const lines = [...info.mock.calls, ...warn.mock.calls].map((call) => call.map(String).join(' '));
    info.mockRestore();
    warn.mockRestore();
    const ends = lines.filter((l) => l.includes('stream ended'));
    expect(ends).toHaveLength(1);
    expect(ends[0]).toContain('server');
    expect(ends[0]).toContain('error code 503 status UNAVAILABLE');
    for (const l of lines) expect(l).not.toContain('SECRET-API-MESSAGE');
  });
});


// Round S, fix round 1: an in-stream error before any text is retried like its HTTP status.
describe('createGeminiProvider — in-stream errors before any text are retried (round S fix 1)', () => {
  const err = (code: number, status: string, extra: Record<string, unknown> = {}) => ({ error: { code, status, ...extra } });
  it('a pre-text in-stream 503, then a good stream, gives the answer', async () => {
    const fetch = stubFetch(sse(err(503, 'UNAVAILABLE')), sse(last('ok')));
    expect(await collect()).toEqual({ chunks: ['ok'], error: null });
    expect(fetch.calls()).toBe(2);
  });
  it('a pre-text 503 on every attempt is server after the same 3 tries as HTTP', async () => {
    const fetch = stubFetch(sse(err(503, 'UNAVAILABLE')));
    expectKind((await collect()).error, 'server');
    expect(fetch.calls()).toBe(3);
  });
  it('INTERNAL / 500 is retried too; 504 is not (as over HTTP)', async () => {
    const a = stubFetch(sse(err(500, 'INTERNAL')));
    expectKind((await collect()).error, 'server');
    expect(a.calls()).toBe(3);
    const b = stubFetch(sse(err(504, 'DEADLINE_EXCEEDED')));
    expectKind((await collect()).error, 'timeout');
    expect(b.calls()).toBe(1);
  });
  it('a per-minute 429 is retried 4 times; a per-day one never', async () => {
    const day = [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }];
    const min = [{ violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }];
    const m = stubFetch(sse(err(429, 'RESOURCE_EXHAUSTED', { details: min })));
    expectKind((await collect()).error, 'quota');
    expect(m.calls()).toBe(5);
    const d = stubFetch(sse(err(429, 'RESOURCE_EXHAUSTED', { details: day })));
    expectKind((await collect()).error, 'quota');
    expect(d.calls()).toBe(1);
  });
  it('text and then a 503: no retry', async () => {
    const fetch = stubFetch(sse(text('Some text. '), err(503, 'UNAVAILABLE')));
    const { chunks, error } = await collect();
    expect(chunks).toEqual(['Some text. ']);
    expectKind(error, 'server');
    expect(fetch.calls()).toBe(1);
  });
});

describe('createGeminiProvider: thought parts are not the answer', () => {
  const thought = (t: string) => ({ text: t, thought: true });

  it('a payload of thoughts, then the answer: only the answer is yielded, and nothing is logged as unrecognised', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      stubFetch(sse({ candidates: [{ content: { parts: [thought('Let me think.')] } }] }, text('An '), last('answer.')));
      const { chunks, error } = await collect();
      expect(chunks).toEqual(['An ', 'answer.']);
      expect(error).toBeNull();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('a thought part and an answer part in one payload: only the answer part', async () => {
    stubFetch(
      sse({ candidates: [{ content: { parts: [thought('Hmm. '), { text: 'Yes.', thought: false }] }, finishReason: 'STOP' }] }),
    );
    expect(await collect()).toEqual({ chunks: ['Yes.'], error: null });
  });

  it('thoughts only, then STOP: no-text, not an answer', async () => {
    stubFetch(sse({ candidates: [{ content: { parts: [thought('Only thinking.')] }, finishReason: 'STOP' }] }));
    const { chunks, error } = await collect();
    expect(chunks).toEqual([]);
    expectKind(error, 'no-text');
  });
});
