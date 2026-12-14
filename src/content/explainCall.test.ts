// One Gemini call over one port, with the port faked: every way a call can end must end it
// exactly once, including the background dropping the connection without a done or an error.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExplainToBackground, ExplainToContent } from '@/messaging/types';
import type { ExplainFailure } from '@/llm/geminiErrors';
import { CALL_IDLE_TIMEOUT_MS, startExplainCall, type CallHandlers, type CallPort } from './explainCall';

/** An ExplainToContent message whose requestId is optional (defaults to this call's). */
type Incoming = ExplainToContent extends infer M ? (M extends { requestId: string } ? Omit<M, 'requestId'> & { requestId?: string } : never) : never;

class FakePort implements CallPort {
  posted: ExplainToBackground[] = [];
  disconnected = false;
  private messageListeners: ((message: unknown) => void)[] = [];
  private disconnectListeners: (() => void)[] = [];

  postMessage(message: ExplainToBackground): void {
    this.posted.push(message);
  }
  disconnect(): void {
    this.disconnected = true;
  }
  onMessage = { addListener: (listener: (message: unknown) => void) => void this.messageListeners.push(listener) };
  onDisconnect = { addListener: (listener: () => void) => void this.disconnectListeners.push(listener) };

  /** A message from the background, for this call's request unless another id is given. */
  emit(message: Incoming): void {
    const full = { requestId: this.posted[0]!.requestId, ...message };
    for (const listener of this.messageListeners) listener(full);
  }
  /** The background end closing (worker stopped, extension reloaded). */
  drop(): void {
    for (const listener of this.disconnectListeners) listener();
  }
}

function recorder() {
  const calls: string[] = [];
  const failures: ExplainFailure[] = [];
  const handlers: CallHandlers = {
    onChunk: (text) => calls.push(`chunk:${text}`),
    onDone: (text) => calls.push(`done:${text}`),
    onError: (failure) => {
      failures.push(failure);
      calls.push(`error:${failure.kind}`);
    },
  };
  return { calls, failures, handlers };
}

function start(): { port: FakePort; calls: string[]; failures: ExplainFailure[]; call: ReturnType<typeof startExplainCall> } {
  const port = new FakePort();
  const { calls, failures, handlers } = recorder();
  const call = startExplainCall(() => port, 'the prompt', handlers);
  return { port, calls, failures, call };
}

/** A background error, as handleExplain.ts sends it. */
const apiError = (kind: ExplainFailure['kind'], detail = 'raw detail', quotaScope: ExplainFailure['quotaScope'] = null): Incoming => ({
  type: 'explain-error',
  kind,
  quotaScope,
  detail,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('startExplainCall', () => {
  it('posts one explain-request with the prompt', () => {
    const { port } = start();
    expect(port.posted).toHaveLength(1);
    expect(port.posted[0]!.type).toBe('explain-request');
    expect(port.posted[0]!.prompt).toBe('the prompt');
    expect(port.posted[0]!.requestId).not.toBe('');
  });

  it('forwards chunks and finishes with the whole text', () => {
    const { port, calls } = start();
    port.emit({ type: 'explain-chunk', text: 'a' });
    port.emit({ type: 'explain-chunk', text: 'b' });
    port.emit({ type: 'explain-done' });
    expect(calls).toEqual(['chunk:a', 'chunk:b', 'done:ab']);
  });

  it('a dropped connection before done is an error, once', () => {
    const { port, calls } = start();
    port.emit({ type: 'explain-chunk', text: 'a' });
    port.drop();
    port.emit({ type: 'explain-done' });
    port.drop();
    expect(calls).toEqual(['chunk:a', 'error:connection-lost']);
  });

  it('a drop after done is ignored', () => {
    const { port, calls } = start();
    port.emit({ type: 'explain-chunk', text: 'a' });
    port.emit({ type: 'explain-done' });
    port.drop();
    expect(calls).toEqual(['chunk:a', 'done:a']);
  });

  it('ignores messages for another request', () => {
    const { port, calls } = start();
    port.emit({ type: 'explain-chunk', text: 'x', requestId: 'other' });
    port.emit({ type: 'explain-done', requestId: 'other' });
    expect(calls).toEqual([]);
  });

  it('done with no text is an error', () => {
    const { port, calls } = start();
    port.emit({ type: 'explain-done' });
    expect(calls).toEqual(['error:no-text']);
  });

  it('whitespace-only is no text (M4)', () => {
    const { port, calls } = start();
    port.emit({ type: 'explain-chunk', text: '  \n' });
    port.emit({ type: 'explain-chunk', text: '\t ' });
    port.emit({ type: 'explain-done' });
    expect(calls).toEqual(['chunk:  \n', 'chunk:\t ', 'error:no-text']);
  });

  it('timeout, lost connection and no text arrive as kinds, with a detail for the console', () => {
    const timedOut = start();
    vi.advanceTimersByTime(CALL_IDLE_TIMEOUT_MS);
    const lost = start();
    lost.port.drop();
    const empty = start();
    empty.port.emit({ type: 'explain-done' });
    const failures = [...timedOut.failures, ...lost.failures, ...empty.failures];
    expect(failures.map((f) => [f.kind, f.quotaScope])).toEqual([
      ['timeout', null],
      ['connection-lost', null],
      ['no-text', null],
    ]);
    for (const failure of failures) expect(failure.detail).not.toBe('');
  });

  it('an error from the background arrives as its kind, scope and detail, and nothing after it', () => {
    const { port, calls, failures } = start();
    port.emit(apiError('quota', 'HTTP 429: {"error":…}', 'minute'));
    port.drop();
    port.emit({ type: 'explain-chunk', text: 'late' });
    expect(calls).toEqual(['error:quota']);
    expect(failures).toEqual([{ kind: 'quota', quotaScope: 'minute', detail: 'HTTP 429: {"error":…}' }]);
  });

  it('silence for the idle timeout is an error and disconnects', () => {
    const { port, calls } = start();
    vi.advanceTimersByTime(CALL_IDLE_TIMEOUT_MS);
    expect(calls).toEqual(['error:timeout']);
    expect(port.disconnected).toBe(true);
    port.drop();
    expect(calls).toHaveLength(1);
  });

  it('each message resets the idle timer', () => {
    const { port, calls } = start();
    vi.advanceTimersByTime(59_000);
    port.emit({ type: 'explain-chunk', text: 'a' });
    vi.advanceTimersByTime(1_000);
    expect(calls).toEqual(['chunk:a']);
    vi.advanceTimersByTime(59_000);
    expect(calls).toEqual(['chunk:a', 'error:timeout']);
  });

  it('cancel disconnects and silences everything', () => {
    const { port, calls, call } = start();
    call.cancel();
    expect(port.disconnected).toBe(true);
    port.drop();
    port.emit({ type: 'explain-chunk', text: 'a' });
    port.emit({ type: 'explain-done' });
    vi.advanceTimersByTime(120_000);
    expect(calls).toEqual([]);
  });

  it('cancel after done still closes the port and calls nothing', () => {
    const { port, calls, call } = start();
    port.emit({ type: 'explain-chunk', text: 'a' });
    port.emit({ type: 'explain-done' });
    call.cancel();
    expect(port.disconnected).toBe(true);
    expect(calls).toEqual(['chunk:a', 'done:a']);
  });

  it('a throwing connect throws', () => {
    const { handlers } = recorder();
    expect(() =>
      startExplainCall(
        () => {
          throw new Error('Extension context invalidated.');
        },
        'p',
        handlers,
      ),
    ).toThrow('Extension context invalidated.');
  });
});
