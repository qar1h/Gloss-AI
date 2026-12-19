// The "reason" popup (a refused click, no explain session) also closes on a chat switch (Task 11, M1).

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { openReasonPopup } from './reasonPopup';
import type { PopupAnchorSource, PopupHandle, PopupHandlers } from './ui/popup';

const RECT = { top: 10, bottom: 20, left: 10, right: 50 };
const ANCHOR: PopupAnchorSource = { anchor: { rect: RECT, lastLine: RECT, message: null }, reread: () => null };

function fakePopup() {
  let handlers: PopupHandlers | null = null;
  const log: string[] = [];
  const popup = {
    open: (_anchor: PopupAnchorSource, next: PopupHandlers) => {
      handlers = next;
      log.push('open');
    },
    showInfo: (sentence: string) => void log.push(`info:${sentence}`),
    close: () => {
      log.push('close');
      const callback = handlers?.onClose;
      handlers = null;
      callback?.();
    },
  } as unknown as PopupHandle;
  return { popup, log };
}

let info: MockInstance;
beforeEach(() => {
  vi.useFakeTimers();
  info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  info.mockRestore();
  vi.useRealTimers();
});

describe('openReasonPopup', () => {
  it('shows the reason, closes on a chat switch, and its poll stops with the close', () => {
    const { popup, log } = fakePopup();
    let current: string | null = 'chat-1';
    openReasonPopup(popup, {
      anchor: ANCHOR,
      theme: 'light',
      quote: 'x',
      reason: 'I can not read this part.',
      clickId: 'chat-1',
      readId: () => current,
    });
    expect(log).toEqual(['open', 'info:I can not read this part.']);
    current = null;
    vi.advanceTimersByTime(2000);
    expect(log).not.toContain('close');
    current = 'chat-2';
    vi.advanceTimersByTime(500);
    expect(log).toContain('close');
    expect(info).toHaveBeenCalledWith('[gloss-ai] the chat changed: the popup was closed.');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the poll stops when the reader closes the popup', () => {
    const { popup } = fakePopup();
    let reads = 0;
    openReasonPopup(popup, {
      anchor: ANCHOR,
      theme: 'light',
      quote: 'x',
      reason: 'r',
      clickId: 'chat-1',
      readId: () => (reads++, 'chat-1'),
    });
    vi.advanceTimersByTime(1000);
    expect(reads).toBe(2);
    popup.close();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(3000);
    expect(reads).toBe(2);
  });
});
