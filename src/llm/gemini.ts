// LLMProvider implementation for the Gemini streamGenerateContent REST endpoint (SSE),
// per CLAUDE.md's tech stack choice. Retries on HTTP 429 with exponential backoff + jitter,
// per Gemini's own troubleshooting guidance (retry only transient errors), and (v12, D10) on 500
// and 503 at most twice. Every failure leaves as a GeminiApiError of one kind (geminiErrors.ts),
// its raw status and body kept as the error's detail, for the console only.
//
// The SSE `data:` payload shape has changed over time; this parser accepts either the
// classic `{ candidates: [{ content: { parts: [{ text }] } }] }` shape or the newer
// content-event shape `{ delta: { type: 'text', text } }` (skipping non-text deltas like
// `thought_summary`), so it keeps working across that change.

import type { LLMProvider } from './provider';
import { browserOnline, classifyHttpError, classifyThrown, GeminiApiError, thrownMessage } from './geminiErrors';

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

function extractTextFromSseData(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  const delta = obj.delta as Record<string, unknown> | undefined;
  if (delta && delta.type === 'text' && typeof delta.text === 'string') {
    return delta.text;
  }

  const candidates = obj.candidates as Array<Record<string, unknown>> | undefined;
  const content = candidates?.[0]?.content as Record<string, unknown> | undefined;
  const parts = content?.parts as Array<Record<string, unknown>> | undefined;
  if (parts && parts.length > 0) {
    const text = parts.map((part) => (typeof part.text === 'string' ? part.text : '')).join('');
    return text || null;
  }

  return null;
}

const BENIGN_FINISH_REASONS = new Set(['STOP', 'MAX_TOKENS']);
/** finishReasons that are the API's content filters declining (the `blocked` kind); any other is `unknown`. */
const SAFETY_FINISH_REASONS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_SAFETY']);

interface BlockReason {
  /** For the console. */
  detail: string;
  /** The API's content filters declined (`blocked`), rather than stopping for another reason. */
  safety: boolean;
}

/** If the Gemini API blocked or cut off generation, say why — so a failure is diagnosable instead of silent. */
function extractBlockReason(payload: unknown): BlockReason | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  const promptFeedback = obj.promptFeedback as Record<string, unknown> | undefined;
  if (typeof promptFeedback?.blockReason === 'string') {
    return { detail: `The Gemini API blocked the request before answering (${promptFeedback.blockReason}).`, safety: true };
  }

  const candidates = obj.candidates as Array<Record<string, unknown>> | undefined;
  const finishReason = candidates?.[0]?.finishReason;
  if (typeof finishReason === 'string' && !BENIGN_FINISH_REASONS.has(finishReason)) {
    return {
      detail: `The Gemini API stopped without a full answer (${finishReason}).`,
      safety: SAFETY_FINISH_REASONS.has(finishReason),
    };
  }

  return null;
}

function splitCompleteSseEvents(buffer: string): { events: string[]; rest: string } {
  const events = buffer.split('\n\n');
  const rest = events.pop() ?? '';
  return { events, rest };
}

function dataLinesFrom(event: string): string[] {
  return event
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).trim());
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

    if (response.ok) return response;

    const retries = response.status === 429 ? MAX_RETRIES : RETRIED_SERVER_STATUSES.has(response.status) ? MAX_SERVER_RETRIES : 0;
    if (attempt < retries) {
      await wait(backoffDelay(attempt));
      continue;
    }

    const errorBody = await response.text().catch(() => '');
    const { kind, quotaScope } = classifyHttpError(response.status, errorBody);
    throw new GeminiApiError(kind, `HTTP ${response.status}: ${errorBody || response.statusText}`, quotaScope);
  }
}

export function createGeminiProvider(apiKey: string, modelId: string, deps: GeminiProviderDeps = {}): LLMProvider {
  const wait = deps.sleep ?? sleep;
  const online = deps.online ?? browserOnline;
  return {
    async *streamExplain(prompt: string, signal: AbortSignal): AsyncGenerator<string> {
      try {
        yield* streamText(prompt, signal);
      } catch (error) {
        // An abort is the popup closing: nothing to report. A GeminiApiError already has its kind.
        if (signal.aborted || error instanceof GeminiApiError) throw error;
        // The network call itself (fetch, the stream read): here offline means the Gemini API is out of reach.
        throw new GeminiApiError(classifyThrown(error, online(), { network: true }), thrownMessage(error));
      }
    },
  };

  async function* streamText(prompt: string, signal: AbortSignal): AsyncGenerator<string> {
    const response = await openStream(prompt, apiKey, modelId, signal, wait);
    const body = response.body;
    if (!body) throw new GeminiApiError('unknown', 'The Gemini API response had no readable body.');

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let yieldedAny = false;
    let blockReason: BlockReason | null = null;

    function* processEvents(events: string[]): Generator<string> {
      for (const event of events) {
        for (const dataLine of dataLinesFrom(event)) {
          if (!dataLine || dataLine === '[DONE]') continue;

          let payload: unknown;
          try {
            payload = JSON.parse(dataLine);
          } catch {
            console.warn('[gloss-ai] could not parse a Gemini API SSE data line:', dataLine);
            continue;
          }

          const text = extractTextFromSseData(payload);
          if (text) {
            yieldedAny = true;
            yield text;
            continue;
          }

          const reason = extractBlockReason(payload);
          if (reason) {
            blockReason = reason;
          } else {
            console.warn('[gloss-ai] Gemini API SSE payload had no recognized text or block reason:', payload);
          }
        }
      }
    }

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          // Flush whatever's left in the buffer — the final event isn't guaranteed
          // to be followed by a trailing blank line before the connection closes.
          if (buffer.trim()) yield* processEvents([buffer]);
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = splitCompleteSseEvents(buffer);
        buffer = rest;
        yield* processEvents(events);
      }
    } finally {
      reader.releaseLock();
    }

    if (!yieldedAny) {
      // Set inside processEvents, which TypeScript's narrowing does not follow.
      const reason = blockReason as BlockReason | null;
      if (reason) throw new GeminiApiError(reason.safety ? 'blocked' : 'unknown', reason.detail);
      throw new GeminiApiError('no-text', 'The Gemini API returned no text. Turn on debug mode and check the background console for details.');
    }
  }
}
