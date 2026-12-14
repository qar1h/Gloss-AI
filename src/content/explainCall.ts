// One Gemini call over one Port (v10). The background replies with chunks, then a done or an
// error, but nothing guarantees it will: the service worker can be stopped, the extension
// reloaded, or the request can hang. So a call settles exactly once, whichever comes first:
// done (with the whole text), an error from the background, the connection closing from the
// background's end, or a long silence. After that, and after cancel(), everything is ignored,
// so a late message from this call can never reach a later one. The port is injected, so this
// is tested without Chrome.
//
// v12: a failure arrives as a kind (geminiErrors.ts), from which the popup picks its sentence; the
// detail is for the console. An answer of nothing but whitespace is no answer (`no-text`, M4).

import type { ExplainToBackground, ExplainToContent } from '@/messaging/types';
import type { ExplainFailure, GeminiErrorKind } from '@/llm/geminiErrors';

export interface CallPort {
  postMessage(message: ExplainToBackground): void;
  disconnect(): void;
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

export interface CallHandlers {
  onChunk(text: string): void;
  /** The whole answer (all chunks joined). Never empty or only whitespace: that is an error. */
  onDone(text: string): void;
  onError(failure: ExplainFailure): void;
}

export interface ExplainCall {
  cancel(): void;
}

/** Above the worst case of the background's 429 retries (about 20 s of sleeps in total). */
export const CALL_IDLE_TIMEOUT_MS = 60_000;

/** The console details of the failures this file detects itself. */
const CONNECTION_LOST_DETAIL = 'The connection to the background worker closed before the answer finished.';
const NO_TEXT_DETAIL = 'The answer was empty or only whitespace.';
const TIMEOUT_DETAIL = `No reply from the Gemini API for ${CALL_IDLE_TIMEOUT_MS / 1000} seconds, so the call was stopped.`;

export function startExplainCall(
  connect: () => CallPort,
  prompt: string,
  handlers: CallHandlers,
  idleTimeoutMs: number = CALL_IDLE_TIMEOUT_MS,
): ExplainCall {
  const port = connect();
  const requestId = crypto.randomUUID();
  let settled = false;
  let text = '';
  let timer: ReturnType<typeof setTimeout> | null = null;

  function stopTimer(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function settle(): boolean {
    if (settled) return false;
    settled = true;
    stopTimer();
    return true;
  }

  function fail(kind: GeminiErrorKind, detail: string, quotaScope: ExplainFailure['quotaScope'] = null): void {
    if (settle()) handlers.onError({ kind, quotaScope, detail });
  }

  function armTimer(): void {
    stopTimer();
    timer = setTimeout(() => {
      if (settled) return;
      port.disconnect(); // aborts the background's fetch
      fail('timeout', TIMEOUT_DETAIL);
    }, idleTimeoutMs);
  }

  port.onMessage.addListener((raw: unknown) => {
    const message = raw as ExplainToContent;
    if (settled || message.requestId !== requestId) return;
    armTimer();

    if (message.type === 'explain-chunk') {
      text += message.text;
      handlers.onChunk(message.text);
    } else if (message.type === 'explain-done') {
      if (text.trim() === '') fail('no-text', NO_TEXT_DETAIL);
      else if (settle()) handlers.onDone(text);
    } else if (message.type === 'explain-error') {
      fail(message.kind, message.detail, message.quotaScope ?? null);
    }
  });

  // Chrome fires this only when the OTHER end closes, so our own cancel() can't trigger it.
  port.onDisconnect.addListener(() => fail('connection-lost', CONNECTION_LOST_DETAIL));

  port.postMessage({ type: 'explain-request', requestId, prompt });
  armTimer();

  return {
    /** Also closes a settled call's port, so a finished call leaves nothing open behind it. */
    cancel() {
      settled = true;
      stopTimer();
      try {
        port.disconnect();
      } catch {
        // already closed from the other end
      }
    },
  };
}
