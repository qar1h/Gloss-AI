// What went wrong with an explanation, as one of a few kinds (v12, plan section 5). Pure: no fetch,
// no DOM, no chrome.*. The kind travels from the background worker to the content script, which
// picks the popup's sentence and button for it (content/errorCopy.ts); the raw detail (a status and
// Google's response body, or a thrown message) only ever goes to the console, never into the popup.
//
// A Gemini API error is classified by its HTTP status AND Google's own `error.details[].reason`,
// never by the status alone: the probe P4 (2026-12-13) saw one problem, a key Google refuses, come
// back as 400 `API_KEY_INVALID`, as 403 `ACCESS_DENIED` (an empty key), and in v11's live check B13
// as 401. The three bodies are saved verbatim in fixtures/gemini-api-errors/.
//
// `no-key` never comes from a response: a missing or blank key is caught before anything is sent
// (the first-run card). `extension-updated` is a content script that outlived an extension reload
// ("Extension context invalidated."), wherever that surfaces.
//
// Batch A fix: `cut-short` is a stream that ended without `finishReason: "STOP"` (gemini.ts,
// streamVerdict), after whatever text it sent; it is never shown as a finished answer.
// Round S: `stream-dropped` is a stream that ended with no finishReason and no error payload, or whose
// body read failed while the browser was online: most likely a connection or temporary problem, so the
// sentence says so and offers Try again. An error INSIDE an open stream (HTTP 200, then an `error`
// payload) is classified like an HTTP error (classifyStreamError).
// `prepare-failed` is a local failure before the Gemini API was called (the settings read, the
// prompt's preparation, the chat index); the content session sets it, never the background.

export type GeminiErrorKind =
  | 'no-key'
  | 'bad-key'
  | 'quota'
  | 'bad-model'
  | 'bad-request'
  | 'server'
  | 'blocked'
  | 'offline'
  | 'timeout'
  | 'connection-lost'
  | 'extension-updated'
  | 'no-text'
  | 'cut-short'
  | 'stream-dropped'
  | 'prepare-failed'
  | 'unknown';

/** Which quota a 429 names, when its body says: the per-day free quota or a per-minute limit. */
export type QuotaScope = 'day' | 'minute' | null;

/** A failed explanation as it travels to the content script: the kind, and the detail for the console. */
export interface ExplainFailure {
  kind: GeminiErrorKind;
  quotaScope: QuotaScope;
  /** For the console only (a status and Google's body, or a thrown message). Never shown in the popup. */
  detail: string;
}

export class GeminiApiError extends Error {
  readonly kind: GeminiErrorKind;
  readonly detail: string;
  readonly quotaScope: QuotaScope;

  constructor(kind: GeminiErrorKind, detail: string, quotaScope: QuotaScope = null) {
    super(`the Gemini API call failed (${kind}): ${detail}`);
    this.name = 'GeminiApiError';
    this.kind = kind;
    this.detail = detail;
    this.quotaScope = quotaScope;
  }
}

interface GoogleError {
  status?: unknown;
  message?: unknown;
  details?: unknown;
}

/** Google's `{ error: { … } }`, or null when the body is not that JSON. */
function parseGoogleError(body: string): GoogleError | null {
  try {
    const parsed: unknown = JSON.parse(body);
    const error = (parsed as { error?: unknown } | null)?.error;
    return error && typeof error === 'object' ? (error as GoogleError) : null;
  } catch {
    return null;
  }
}

function detailsOf(error: GoogleError): Record<string, unknown>[] {
  return Array.isArray(error.details)
    ? error.details.filter((d): d is Record<string, unknown> => !!d && typeof d === 'object')
    : [];
}

function reasonsOf(error: GoogleError): string[] {
  return detailsOf(error)
    .map((d) => d.reason)
    .filter((r): r is string => typeof r === 'string');
}

/**
 * The quota a 429 names: Google's documented 429 carries a `QuotaFailure` detail whose violations
 * have a `quotaId` like `GenerateRequestsPerDayPerProjectPerModel-FreeTier` or
 * `GenerateRequestsPerMinutePerProjectPerModel-FreeTier`. A per-day one wins (waiting a minute won't
 * help). Nothing named: null.
 */
function quotaScopeOf(error: GoogleError | null): QuotaScope {
  if (!error) return null;
  const ids = detailsOf(error)
    .flatMap((d) => (Array.isArray(d.violations) ? d.violations : []))
    .flatMap((v) => {
      const violation = (v ?? {}) as Record<string, unknown>;
      return [violation.quotaId, violation.quotaMetric].filter((s): s is string => typeof s === 'string');
    });
  if (ids.some((id) => /per ?day/i.test(id))) return 'day';
  if (ids.some((id) => /per ?minute/i.test(id))) return 'minute';
  return null;
}

/**
 * A failed HTTP response from the Gemini API, by status and Google's reason. The rows that need the
 * body (400, 403, 404) are `unknown` when it is not Google's JSON; 401, 429 and 5xx go by status.
 */
export function classifyHttpError(status: number, body: string): { kind: GeminiErrorKind; quotaScope: QuotaScope } {
  const error = parseGoogleError(body);
  const reasons = error ? reasonsOf(error) : [];
  const kind = (k: GeminiErrorKind) => ({ kind: k, quotaScope: null });

  if (status === 401) return kind('bad-key'); // any body (v11 B13)
  if (status === 429) return { kind: 'quota', quotaScope: quotaScopeOf(error) };
  if (status === 504) return kind('timeout'); // DEADLINE_EXCEEDED: the request took too long
  if (status >= 500 && status <= 599) return kind('server');
  if (!error) return kind('unknown'); // not Google's JSON: nothing to go by
  if (status === 400) return kind(reasons.includes('API_KEY_INVALID') ? 'bad-key' : 'bad-request');
  if (status === 403) return kind(reasons.includes('ACCESS_DENIED') ? 'bad-key' : 'unknown');
  if (status === 404) return kind(typeof error.message === 'string' && error.message.includes('models/') ? 'bad-model' : 'unknown');
  return kind('unknown');
}

const STATUS_TO_HTTP: Record<string, number> = {
  INVALID_ARGUMENT: 400,
  UNAUTHENTICATED: 401,
  PERMISSION_DENIED: 403,
  NOT_FOUND: 404,
  RESOURCE_EXHAUSTED: 429,
  INTERNAL: 500,
  UNAVAILABLE: 503,
  DEADLINE_EXCEEDED: 504,
};

/** The HTTP status an in-stream error stands for (Google's status word first, else its code); 0 if neither. */
export function streamErrorHttpStatus(error: unknown): number {
  const e = (error && typeof error === 'object' ? error : {}) as { code?: unknown; status?: unknown };
  const fromStatus = typeof e.status === 'string' ? STATUS_TO_HTTP[e.status] : undefined;
  return fromStatus ?? (typeof e.code === 'number' && Number.isInteger(e.code) ? e.code : 0);
}

/**
 * An error payload that came INSIDE an open stream (HTTP 200, then `{"error":{"code":503,"status":
 * "UNAVAILABLE",...}}`), classified by the same rules as an HTTP error: Google's status word decides
 * when it is a known one, else the numeric code. Pure.
 */
export function classifyStreamError(error: unknown): { kind: GeminiErrorKind; quotaScope: QuotaScope } {
  const http = streamErrorHttpStatus(error);
  if (http === 0) return { kind: 'unknown', quotaScope: null };
  // NEVER LOG `body`: it is rebuilt from the API's error object and so holds its message text.
  let body = '';
  try {
    body = JSON.stringify({ error });
  } catch {
    // not serialisable: classify by the status alone
  }
  return classifyHttpError(http, body);
}

/** The message of anything thrown, for matching and for the console. */
export function thrownMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
}

/** A failed fetch or stream read: Chrome says "Failed to fetch" or "network error", Firefox "NetworkError". */
const NETWORK_MESSAGE = /failed to fetch|network ?error|load failed|ERR_(INTERNET_DISCONNECTED|NETWORK|NAME_NOT_RESOLVED|CONNECTION)/i;

/**
 * Something thrown rather than an HTTP error. An extension reload under this tab is
 * `extension-updated`, wherever it surfaces; a GeminiApiError keeps its kind; a network failure is
 * `offline`; a timeout is `timeout`. `online` (the browser's word) counts only for the network call
 * itself (`network`: the provider's fetch and stream read): anything that fails there while the
 * browser is offline is `offline`. A local failure (prepare, IndexedDB, settings) while offline is
 * not the Gemini API being out of reach, so it is not (fix 1).
 */
export function classifyThrown(error: unknown, online: boolean, options: { network?: boolean } = {}): GeminiErrorKind {
  const message = thrownMessage(error);
  if (/Extension context invalidated/i.test(message)) return 'extension-updated';
  if (error instanceof GeminiApiError) return error.kind;
  if (options.network && !online) return 'offline';
  if (error instanceof TypeError && NETWORK_MESSAGE.test(message)) return 'offline';
  if ((error as { name?: unknown } | null)?.name === 'TimeoutError') return 'timeout';
  return 'unknown';
}

/** Anything thrown while explaining, outside the network call, as it travels to the content script. */
export function describeFailure(error: unknown, online: boolean): ExplainFailure {
  if (error instanceof GeminiApiError) {
    const kind = classifyThrown(error, online);
    return { kind, quotaScope: kind === 'quota' ? error.quotaScope : null, detail: error.detail };
  }
  return { kind: classifyThrown(error, online), quotaScope: null, detail: thrownMessage(error) };
}

/** `navigator.onLine`, where there is one; true where there is none (so nothing is called offline by guess). */
export function browserOnline(): boolean {
  return typeof navigator === 'undefined' || (navigator as { onLine?: boolean }).onLine !== false;
}
