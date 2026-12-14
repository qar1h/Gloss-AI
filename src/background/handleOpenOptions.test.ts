// "Open settings" (v12): the popup asks the background, which opens the options page. With WXT's
// auto-imported `browser` replaced by a fake runtime.

import { afterEach, describe, expect, it, vi } from 'vitest';

type Listener = (message: unknown, sender: unknown, sendResponse: (r: unknown) => void) => unknown;

function fakeBrowser() {
  const listeners: Listener[] = [];
  const openOptionsPage = vi.fn(async () => undefined);
  (globalThis as unknown as Record<string, unknown>).browser = {
    runtime: { onMessage: { addListener: (l: Listener) => void listeners.push(l) }, openOptionsPage },
  };
  return { listeners, openOptionsPage };
}

afterEach(() => {
  delete (globalThis as unknown as Record<string, unknown>).browser;
});

describe('registerOpenOptionsListener', () => {
  it('opens the options page for gloss-open-options, once per message', async () => {
    const fake = fakeBrowser();
    const { registerOpenOptionsListener } = await import('./handleOpenOptions');
    registerOpenOptionsListener();
    expect(fake.listeners).toHaveLength(1);
    const sendResponse = vi.fn();
    // Acknowledged, as the embed relay does: true keeps the channel open for the async answer, so the
    // content script's sendMessage resolves instead of rejecting "the message port closed" (fix 1).
    expect(fake.listeners[0]!({ type: 'gloss-open-options' }, {}, sendResponse)).toBe(true);
    expect(fake.openOptionsPage).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(sendResponse).toHaveBeenCalledWith({ ok: true });
  });

  it('a failure to open is answered too, with its message', async () => {
    const fake = fakeBrowser();
    fake.openOptionsPage.mockRejectedValueOnce(new Error('no options page'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { registerOpenOptionsListener } = await import('./handleOpenOptions');
    registerOpenOptionsListener();
    const sendResponse = vi.fn();
    fake.listeners[0]!({ type: 'gloss-open-options' }, {}, sendResponse);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(sendResponse).toHaveBeenCalledWith({ ok: false, error: 'no options page' });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('ignores every other message and claims no response (the embed relay answers its own)', async () => {
    const fake = fakeBrowser();
    const { registerOpenOptionsListener } = await import('./handleOpenOptions');
    registerOpenOptionsListener();
    const sendResponse = vi.fn();
    for (const message of [{ type: 'gloss-embed-request', texts: [] }, null, 'gloss-open-options', { target: 'gloss-offscreen' }]) {
      expect(fake.listeners[0]!(message, {}, sendResponse)).toBeUndefined();
    }
    expect(fake.openOptionsPage).not.toHaveBeenCalled();
    expect(sendResponse).not.toHaveBeenCalled();
  });
});
