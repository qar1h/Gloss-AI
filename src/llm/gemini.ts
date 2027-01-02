// LLMProvider implementation for the Gemini streamGenerateContent REST endpoint (SSE),
// per CLAUDE.md's tech stack choice. Retries on HTTP 429 with exponential backoff + jitter,
// per Gemini's own troubleshooting guidance (retry only transient errors), and (v12, D10) on 500
// and 503 at most twice. Every failure leaves as a GeminiApiError of one kind (geminiErrors.ts),
// its raw status and body kept as the error's detail, for the console only.
//
// The SSE `data:` payload shape has changed over time; this parser accepts either the
// classic `{ candidates: [{ content: { parts: [{ text }] } }] }` shape or the newer
// content-event shape `{ delta: { type: 'text', text } }` (skipping non-text deltas like
// `thought_summary`), so it keeps working across that change. In the classic shape, parts marked
// `thought: true` (a thinking model's working) are skipped the same way.
//
// Batch A fix (item 1, seen live twice: an answer cut mid-sentence shown as finished): a stream is
// complete ONLY when a payload said `finishReason: "STOP"`. Every other ending is `cut-short`, after
// whatever text arrived: MAX_TOKENS, OTHER, an unknown reason, or an event that could not be parsed
// while a reason was seen. Round S: no reason at all (the body simply ended, or its read failed while
// online) is `stream-dropped`, a connection or temporary problem; an `error` payload INSIDE the stream
// is classified like an HTTP error (server / timeout / quota ...) and wins over everything. The safety reasons and
// `promptFeedback.blockReason` stay `blocked`, also after some text; a stream with no text and no
// reason stays `no-text`. The finishReason is read from EVERY payload, also the ones carrying text
// (Gemini puts it on the last text chunk). At every stream end, one [gloss-ai] line goes to the
// service worker console (streamEndLine): the model, the finishReason, how the body ended, the
// counts and the usage, never any prompt or answer text.

import type { LLMProvider } from './provider';
import {
  browserOnline,
  classifyHttpError,
  classifyStreamError,
  streamErrorHttpStatus,
  classifyThrown,
  GeminiApiError,
  thrownMessage,
  type GeminiErrorKind,
  type QuotaScope,
} from './geminiErrors';

/** Single place to change the model id. Verify current free-tier Flash model ids in Google AI Studio. */
export const DEFAULT_MODEL_ID = 'gemini-3.5-flash-lite';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_RETRIES = 4;
/** D10: a 500 or 503 is retried at most this many times (3 attempts in all), then it is `server`. */
const MAX_SERVER_RETRIES = 2;
const RETRIED_SERVER_STATUSES = new Set([500, 503]);
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffDelay(attempt: number): number {
  const exponential = Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
  const jitter = Math.random() * BASE_DELAY_MS;
  return exponential + jitter;
}

/** A payload's answer text; '' for a payload of thought parts only; null when it holds no text at all. */
function extractTextFromSseData(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  // The newer shape has no known finishReason equivalent, and none is invented here (ruling, item 1):
  // a delta-shape stream never sees STOP, so it ends `cut-short`. That fails in the visible direction
  // if Google ever switches to it; teach streamVerdict its real end marker then.
  const delta = obj.delta as Record<string, unknown> | undefined;
  if (delta && delta.type === 'text' && typeof delta.text === 'string') {
    return delta.text;
  }

  const candidates = obj.candidates as Array<Record<string, unknown>> | undefined;
  const content = candidates?.[0]?.content as Record<string, unknown> | undefined;
  const parts = content?.parts as Array<Record<string, unknown>> | undefined;
  if (parts && parts.length > 0) {
    // A part marked `thought: true` is a thinking model's working, not its answer: never yielded.
    // A payload of thought parts only is recognised (''), so it is not logged as a payload with no text.
    const answerParts = parts.filter((part) => part.thought !== true);
    const text = answerParts.map((part) => (typeof part.text === 'string' ? part.text : '')).join('');
    if (text) return text;
    return answerParts.length === 0 ? '' : null;
  }

  return null;
}

/** finishReasons that are the API's content filters declining (the `blocked` kind). */
const SAFETY_FINISH_REASONS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_SAFETY']);

/** The token counts of `usageMetadata`, as far as the payload gave them. */
export interface StreamUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
}

/** What one stream did, for the verdict and the stream-end line. Counts and reasons only: never any text. */
export interface StreamStats {
  /** The last finishReason any payload carried (null: none did). */
  finishReason: string | null;
  /** `promptFeedback.blockReason`, if a payload carried one. */
  blockReason: string | null;
  /** The number of text pieces yielded, and their characters in all. */
  chunks: number;
  chars: number;
  /** `data:` lines that were not JSON (a cut mid-line, or garbage): text may be missing. */
  unparsedEvents: number;
  /** The body: read to its end, the read failed, or it was never finished (an abort, a stop by the caller). */
  body: 'ended' | 'read-failed' | 'open';
  /** The last usageMetadata seen. */
  usage: StreamUsage | null;
  /** An `error` payload inside the stream (HTTP 200, then an error): its code and status word only, never its message. */
  streamError: { code: number | null; status: string | null; details?: unknown } | null;
  /** The body used CR line ends (CRLF): before the fix these events were only split at the body's end. */
  crlf: boolean;
}

export function emptyStreamStats(): StreamStats {
  return { finishReason: null, blockReason: null, chunks: 0, chars: 0, unparsedEvents: 0, body: 'open', usage: null, streamError: null, crlf: false };
}

/**
 * How a stream that was read to its end came out: null when it is complete (STOP, every event parsed,
 * and some text), else the failure. Pure.
 */
export function streamVerdict(stats: StreamStats): { kind: GeminiErrorKind; detail: string; quotaScope?: QuotaScope } | null {
  // Round S: an error inside the stream wins over everything else, whatever text came before it.
  if (stats.streamError) {
    const { kind, quotaScope } = classifyStreamError(stats.streamError); // code, status and details only: never the message
    return {
      kind,
      quotaScope,
      detail: `The Gemini API sent an error inside the stream (code ${stats.streamError.code ?? 'none'}, status ${stats.streamError.status ?? 'none'}), after ${stats.chunks} text chunks.`,
    };
  }
  if (stats.blockReason) {
    return { kind: 'blocked', detail: `The Gemini API blocked the request before answering (${stats.blockReason}).` };
  }
  const reason = stats.finishReason;
  if (reason && SAFETY_FINISH_REASONS.has(reason)) {
    return { kind: 'blocked', detail: `The Gemini API stopped the answer with its safety filter (${reason}), after ${stats.chunks} text chunks.` };
  }
  if (reason === 'STOP' && stats.unparsedEvents === 0) {
    if (stats.chunks === 0) {
      return { kind: 'no-text', detail: 'The Gemini API returned no text. Turn on debug mode and check the background console for details.' };
    }
    return null;
  }
  if (reason === null && stats.chunks === 0 && stats.unparsedEvents === 0) {
    return { kind: 'no-text', detail: 'The Gemini API returned no text and no finishReason.' };
  }
  if (reason === null) {
    // Round S decision: no finishReason and no error payload. A model that really stops early always
    // sends its reason (MAX_TOKENS, OTHER, ...), so a body that just ends is a connection that dropped
    // or a temporary problem, not the answer being short.
    return {
      kind: 'stream-dropped',
      detail: `The Gemini API stream ended with no finishReason${stats.unparsedEvents > 0 ? `, and ${stats.unparsedEvents} event(s) could not be parsed` : ''}, after ${stats.chunks} text chunks (${stats.chars} characters).`,
    };
  }
  const why =
    stats.unparsedEvents > 0
      ? `${stats.unparsedEvents} event(s) could not be parsed (finishReason ${reason ?? 'none'})`
      : `finishReason ${reason}`;
  return { kind: 'cut-short', detail: `The Gemini API answer was cut short: ${why}, after ${stats.chunks} text chunks (${stats.chars} characters).` };
}

/** The usage counts the line reports, in this order. */
const USAGE_FIELDS: [keyof StreamUsage, string][] = [
  ['promptTokenCount', 'prompt'],
  ['candidatesTokenCount', 'candidates'],
  ['thoughtsTokenCount', 'thoughts'],
  ['totalTokenCount', 'total'],
];

/**
 * The outcome word when the signal was aborted: the reader closed the popup, or a new request replaced
 * this one (batch B step 0, item 3: it used to say "aborted" with "body read failed", which read like
 * a fault). It is not a failure, so it is logged at info.
 */
export const CANCELLED_OUTCOME = 'cancelled by the reader';

/**
 * The service worker's line at every stream end (item 1): built only from counts, reasons and the
 * model id, so no prompt or answer text can reach it. Pure.
 */
export function streamEndLine(modelId: string, stats: StreamStats, outcome: string): string {
  const cancelled = outcome === CANCELLED_OUTCOME && stats.body !== 'ended';
  const body = cancelled
    ? 'body read stopped by the cancel' // the cancel is what ended the read: not a failed body
    : stats.body === 'read-failed'
      ? 'body read failed'
      : stats.body === 'open'
        ? 'body not read to its end'
        : stats.unparsedEvents > 0
          ? `body ended with ${stats.unparsedEvents} unparsed event${stats.unparsedEvents === 1 ? '' : 's'}`
          : 'body ended cleanly';
  const usage = stats.usage
    ? USAGE_FIELDS.filter(([field]) => typeof stats.usage![field] === 'number')
        .map(([field, label]) => `${label} ${stats.usage![field]}`)
        .join(', ') || 'none'
    : 'none';
  return (
    `[gloss-ai] Gemini API stream ended (model ${modelId}): ${outcome}; ` +
    `finishReason ${stats.finishReason ?? 'none'}${stats.blockReason ? `, blockReason ${stats.blockReason}` : ''}` +
    `${stats.streamError ? `, error code ${stats.streamError.code ?? 'none'} status ${stats.streamError.status ?? 'none'}` : ''}; ` +
    `${body}${stats.crlf ? ' (CRLF line ends)' : ''}; ${stats.chunks} text chunks, ${stats.chars} characters; usage ${usage}`
  );
}

/**
 * The short line for a stream that never opened (fix round 2, M5): an HTTP failure (the per-day 429
 * included), an OK response with no body, or a fetch that threw. The model, the outcome and the
 * status only: no body text, no prompt. Pure.
 */
export function streamNotOpenedLine(modelId: string, outcome: string, status: number | null, noBody = false): string {
  const why = status === null ? 'no HTTP response' : noBody ? `HTTP ${status}, no readable body` : `HTTP ${status}`;
  return `[gloss-ai] Gemini API stream ended (model ${modelId}): ${outcome}; the stream never opened (${why}).`;
}

/** The outcomes that are not a failure: the popup closed (cancelled by the reader), or the caller stopped reading. Logged at info. */
const QUIET_OUTCOMES = new Set(['complete', CANCELLED_OUTCOME, 'stopped by the caller']);

function logStreamEnd(line: string, outcome: string): void {
  if (QUIET_OUTCOMES.has(outcome)) console.info(line);
  else console.warn(line);
}

/** Reads one payload's finishReason, blockReason and usage into `stats`. True when it carried any of them. */
function recordEndSignals(payload: unknown, stats: StreamStats): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const obj = payload as Record<string, unknown>;
  let any = false;

  const promptFeedback = obj.promptFeedback as Record<string, unknown> | undefined;
  if (typeof promptFeedback?.blockReason === 'string') {
    stats.blockReason = promptFeedback.blockReason;
    any = true;
  }
  const candidates = obj.candidates as Array<Record<string, unknown>> | undefined;
  const finishReason = candidates?.[0]?.finishReason;
  if (typeof finishReason === 'string') {
    stats.finishReason = finishReason;
    any = true;
  }
  // An error INSIDE the stream: the code and the status word only (the status must look like an enum
  // name, so no free text reaches a log); the message is never kept.
  const streamError = obj.error as Record<string, unknown> | undefined;
  if (streamError && typeof streamError === 'object') {
    const status = typeof streamError.status === 'string' && /^[A-Z_]{1,40}$/.test(streamError.status) ? streamError.status : null;
    const code = typeof streamError.code === 'number' && Number.isInteger(streamError.code) ? streamError.code : null;
    // `details` is kept only to read the quota scope of a 429; it is never logged.
    stats.streamError = { code, status, details: streamError.details };
    any = true;
  }
  const usage = obj.usageMetadata as Record<string, unknown> | undefined;
  if (usage && typeof usage === 'object') {
    const counts: StreamUsage = {};
    for (const [field] of USAGE_FIELDS) if (typeof usage[field] === 'number') counts[field] = usage[field] as number;
    stats.usage = counts;
    any = true;
  }
  return any;
}

/**
 * Complete events in `buffer`, and what is left. Line ends are CRLF, CR or LF (the SSE spec allows all
 * three), so an event ends at a blank line in any of them; a CR at the very end is kept, as it may be
 * the first half of a CRLF split across two reads.
 */
function splitCompleteSseEvents(buffer: string): { events: string[]; rest: string } {
  const normalised = buffer.replace(/\r\n/g, '\n').replace(/\r(?!$)/g, '\n');
  const events = normalised.split('\n\n');
  const rest = events.pop() ?? '';
  return { events, rest };
}

/**
 * The payload of one event: its `data:` lines joined with "\n", as the SSE spec says (fix round 2, M6),
 * so a JSON object split over two data lines is parsed whole. Null when the event has no data line.
 */
function dataFrom(event: string): string | null {
  const values = event
    .replace(/\r/g, '')
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => {
      const value = line.slice('data:'.length);
      return value.startsWith(' ') ? value.slice(1) : value;
    });
  return values.length > 0 ? values.join('\n').trim() : null;
}

/** Injected in tests: the backoff's sleep, and whether the browser says it is online. */
export interface GeminiProviderDeps {
  sleep?: (ms: number) => Promise<void>;
  online?: () => boolean;
}

async function openStream(
  prompt: string,
  apiKey: string,
  modelId: string,
  signal: AbortSignal,
  wait: (ms: number) => Promise<void>,
  /** Set to the last HTTP status seen, for the stream-end line (M5). */
  seen: { status: number | null },
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${API_BASE}/${modelId}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal,
    });
    seen.status = response.status;

    if (response.ok) return response;

    // The body is read and classified BEFORE deciding to retry (batch A fix, item 5): a 429 that names
    // the per-day quota is not retried (waiting will not help until tomorrow), so its banner shows at once.
    const errorBody = await response.text().catch(() => '');
    const { kind, quotaScope } = classifyHttpError(response.status, errorBody);
    const perDay = kind === 'quota' && quotaScope === 'day';
    const retries = perDay ? 0 : response.status === 429 ? MAX_RETRIES : RETRIED_SERVER_STATUSES.has(response.status) ? MAX_SERVER_RETRIES : 0;
    if (attempt < retries) {
      await wait(backoffDelay(attempt));
      continue;
    }

    throw new GeminiApiError(kind, `HTTP ${response.status}: ${errorBody || response.statusText}`, quotaScope);
  }
}

/** What one attempt did, for the retry decision: text pieces yielded, and the in-stream error seen. */
interface AttemptInfo {
  yielded: number;
  streamError: StreamStats['streamError'];
}

/** How many times an in-stream error (before any text) is retried: the HTTP rules for the same status. */
function inStreamRetries(streamError: StreamStats['streamError'], error: unknown): number {
  if (!streamError || !(error instanceof GeminiApiError)) return 0;
  const status = streamErrorHttpStatus(streamError);
  if (status === 429) return error.kind === 'quota' && error.quotaScope === 'day' ? 0 : MAX_RETRIES;
  return RETRIED_SERVER_STATUSES.has(status) ? MAX_SERVER_RETRIES : 0;
}

export function createGeminiProvider(apiKey: string, modelId: string, deps: GeminiProviderDeps = {}): LLMProvider {
  const wait = deps.sleep ?? sleep;
  const online = deps.online ?? browserOnline;
  return {
    async *streamExplain(prompt: string, signal: AbortSignal): AsyncGenerator<string> {
      try {
        // Round S fix 1: an error payload inside the stream BEFORE any text is retried exactly as the
        // same HTTP status would be (nothing has been shown yet). After text, never.
        for (let attempt = 0; ; attempt++) {
          const info: AttemptInfo = { yielded: 0, streamError: null };
          try {
            yield* streamText(prompt, signal, info);
            return;
          } catch (error) {
            const retries = info.yielded === 0 && !signal.aborted ? inStreamRetries(info.streamError, error) : 0;
            if (attempt >= retries) throw error;
            await wait(backoffDelay(attempt));
          }
        }
      } catch (error) {
        // An abort is the popup closing: nothing to report. A GeminiApiError already has its kind.
        if (signal.aborted || error instanceof GeminiApiError) throw error;
        // The network call itself (fetch, the stream read): here offline means the Gemini API is out of reach.
        throw new GeminiApiError(classifyThrown(error, online(), { network: true }), thrownMessage(error));
      }
    },
  };

  async function* streamText(prompt: string, signal: AbortSignal, info: AttemptInfo): AsyncGenerator<string> {
    const seen: { status: number | null } = { status: null };
    let response: Response;
    try {
      response = await openStream(prompt, apiKey, modelId, signal, wait, seen);
    } catch (error) {
      const outcome = signal.aborted
        ? CANCELLED_OUTCOME
        : error instanceof GeminiApiError
          ? error.kind
          : classifyThrown(error, online(), { network: true });
      logStreamEnd(streamNotOpenedLine(modelId, outcome, seen.status), outcome);
      throw error;
    }
    const body = response.body;
    if (!body) {
      logStreamEnd(streamNotOpenedLine(modelId, 'unknown', response.status, true), 'unknown');
      throw new GeminiApiError('unknown', 'The Gemini API response had no readable body.');
    }

    const stats = emptyStreamStats();
    let outcome: string | null = null;
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    function* processEvents(events: string[]): Generator<string> {
      for (const event of events) {
        const data = dataFrom(event);
        if (!data || data === '[DONE]') continue;

        let payload: unknown;
        try {
          payload = JSON.parse(data);
        } catch {
          // Its length only: the line holds answer text, which never goes to a log.
          stats.unparsedEvents++;
          console.warn(`[gloss-ai] could not parse a Gemini API SSE data field (${data.length} characters).`);
          continue;
        }

        // The end signals first, from EVERY payload: Gemini puts finishReason on the last text chunk.
        const signals = recordEndSignals(payload, stats);
        const text = extractTextFromSseData(payload);
        if (text) {
          stats.chunks++;
          stats.chars += text.length;
          info.yielded++;
          yield text;
        } else if (!signals && text === null) {
          // Its keys only, never its values.
          const keys = payload && typeof payload === 'object' ? Object.keys(payload).join(', ') : typeof payload;
          console.warn(`[gloss-ai] a Gemini API SSE payload had no text, finishReason or usage (keys: ${keys}).`);
        }
      }
    }

    try {
      while (true) {
        let read: ReadableStreamReadResult<Uint8Array>;
        try {
          read = await reader.read();
        } catch (error) {
          stats.body = 'read-failed';
          throw error;
        }
        if (read.done) {
          stats.body = 'ended';
          // Flush whatever's left in the buffer — the final event isn't guaranteed
          // to be followed by a trailing blank line before the connection closes.
          buffer += decoder.decode();
          if (buffer.trim()) yield* processEvents([buffer]);
          break;
        }

        const decoded = decoder.decode(read.value, { stream: true });
        if (decoded.includes('\r')) stats.crlf = true;
        buffer += decoded;
        const { events, rest } = splitCompleteSseEvents(buffer);
        buffer = rest;
        yield* processEvents(events);
      }

      const verdict = streamVerdict(stats);
      if (verdict) {
        outcome = verdict.kind;
        throw new GeminiApiError(verdict.kind, verdict.detail, verdict.quotaScope ?? null);
      }
      outcome = 'complete';
    } catch (error) {
      info.streamError = stats.streamError;
      // Round S: a body read that failed. Offline if the browser says so, else a dropped stream (a
      // temporary problem), never a bare "unknown". An extension reload keeps its own kind.
      if (stats.body === 'read-failed' && !signal.aborted && !(error instanceof GeminiApiError) && !/Extension context invalidated/i.test(thrownMessage(error))) {
        const kind: GeminiErrorKind = online() ? 'stream-dropped' : 'offline';
        outcome = kind;
        throw new GeminiApiError(kind, `The Gemini API stream could not be read: ${thrownMessage(error)}`);
      }
      if (outcome === null) {
        outcome = signal.aborted
          ? CANCELLED_OUTCOME
          : error instanceof GeminiApiError
            ? error.kind
            : classifyThrown(error, online(), { network: true });
      }
      throw error;
    } finally {
      reader.releaseLock();
      // Every end, success or not, whatever the debug toggle says (item 1). A stop by the caller
      // (the generator returned early) leaves `outcome` null.
      // An abort (the popup closed) or a stop by the caller is not a failure: info, not warn (M5).
      const ended = outcome ?? (signal.aborted ? CANCELLED_OUTCOME : 'stopped by the caller');
      logStreamEnd(streamEndLine(modelId, stats, ended), ended);
    }
  }
}
