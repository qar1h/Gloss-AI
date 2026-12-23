// "Open settings" (v12): the popup asks the background, which opens the options page. With WXT's
// auto-imported `browser` replaced by a fake runtime, tabs and windows.
//
// Batch A fix, item 3 (live check E2: no tab and nothing logged): every step logs, a rejected
// openOptionsPage falls back to tabs.create, and an options tab in a window that is not the focused one
// has its window brought to the front.

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

type Listener = (message: unknown, sender: unknown, sendResponse: (r: unknown) => void) => unknown;

const OPTIONS_URL = 'chrome-extension://abc/options.html';

function fakeBrowser(options: { contexts?: { tabId: number; windowId: number }[] | null; focusedWindow?: number } = {}) {
  const listeners: Listener[] = [];
  const clicks: Array<() => void> = [];
  const openOptionsPage = vi.fn(async () => undefined);
  const create = vi.fn(async (_props: { url: string }) => ({ id: 9 }));
  const tabsUpdate = vi.fn(async () => ({}));
  const windowsUpdate = vi.fn(async () => ({}));
  const getContexts = vi.fn(async (_filter: unknown) => options.contexts ?? []);
  (globalThis as unknown as Record<string, unknown>).browser = {
    runtime: {
      onMessage: { addListener: (l: Listener) => void listeners.push(l) },
      openOptionsPage,
      getURL: (path: string) => `chrome-extension://abc${path}`,
      ...(options.contexts === null ? {} : { getContexts }),
    },
    action: { onClicked: { addListener: (l: () => void) => void clicks.push(l) } },
    tabs: { create, update: tabsUpdate },
    windows: { getLastFocused: async () => ({ id: options.focusedWindow ?? 1 }), update: windowsUpdate },
  };
  return { listeners, clicks, openOptionsPage, create, tabsUpdate, windowsUpdate, getContexts };
}

let info: MockInstance;
let warn: MockInstance;
const lines = (spy: MockInstance) => spy.mock.calls.map((call) => call.map(String).join(' '));

beforeEach(() => {
  info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  info.mockRestore();
  warn.mockRestore();
  delete (globalThis as unknown as Record<string, unknown>).browser;
});

async function press(fake: ReturnType<typeof fakeBrowser>): Promise<ReturnType<typeof vi.fn>> {
  const { registerOpenOptionsListener } = await import('./handleOpenOptions');
  registerOpenOptionsListener();
  const sendResponse = vi.fn();
  // Acknowledged, as the embed relay does: true keeps the channel open for the async answer, so the
  // content script's sendMessage resolves instead of rejecting "the message port closed" (fix 1).
  expect(fake.listeners.at(-1)!({ type: 'gloss-open-options' }, {}, sendResponse)).toBe(true);
  await vi.waitFor(() => expect(sendResponse).toHaveBeenCalled());
  return sendResponse;
}

describe('registerOpenOptionsListener', () => {
  it('openOptionsPage succeeds: { ok: true }, once per message, each step logged', async () => {
    const fake = fakeBrowser();
    const sendResponse = await press(fake);
    expect(fake.openOptionsPage).toHaveBeenCalledTimes(1);
    expect(fake.create).not.toHaveBeenCalled();
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, via: 'openOptionsPage' });
    expect(lines(info)).toContain('[gloss-ai] open-options received.');
    expect(lines(info)).toContain('[gloss-ai] the settings page: opened via openOptionsPage.');
    expect(warn).not.toHaveBeenCalled();
  });

  it('openOptionsPage rejects: tabs.create with the options URL, then { ok: true }', async () => {
    const fake = fakeBrowser();
    fake.openOptionsPage.mockRejectedValueOnce(new Error('no options page'));
    const sendResponse = await press(fake);
    expect(fake.create).toHaveBeenCalledWith({ url: OPTIONS_URL });
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, via: 'tabs.create' });
    expect(lines(info)).toContain('[gloss-ai] the settings page: fell back to tabs.create.');
    expect(lines(warn).some((line) => line.includes('could not open the settings via openOptionsPage') && line.includes('no options page'))).toBe(true);
  });

  it('both fail: { ok: false } with the message, and a "could not open the settings" warning', async () => {
    const fake = fakeBrowser();
    fake.openOptionsPage.mockRejectedValueOnce(new Error('no options page'));
    fake.create.mockRejectedValueOnce(new Error('no window'));
    const sendResponse = await press(fake);
    expect(sendResponse).toHaveBeenCalledWith({ ok: false, error: 'no window' });
    expect(lines(warn).some((line) => line.startsWith('[gloss-ai] could not open the settings (openOptionsPage and tabs.create both failed)'))).toBe(true);
  });

  it('the options tab in a window that is not the focused one: that window is focused and the tab made active', async () => {
    const fake = fakeBrowser({ contexts: [{ tabId: 5, windowId: 2 }], focusedWindow: 1 });
    await press(fake);
    expect(fake.getContexts).toHaveBeenCalledWith({ contextTypes: ['TAB'], documentUrls: [OPTIONS_URL] });
    expect(fake.windowsUpdate).toHaveBeenCalledWith(2, { focused: true });
    expect(fake.tabsUpdate).toHaveBeenCalledWith(5, { active: true });
    expect(lines(info)).toContain('[gloss-ai] the settings page is in tab 5, window 2; the focused window is 1.');
  });

  it('the options tab already in the focused window: nothing more is done', async () => {
    const fake = fakeBrowser({ contexts: [{ tabId: 5, windowId: 1 }], focusedWindow: 1 });
    await press(fake);
    expect(fake.windowsUpdate).not.toHaveBeenCalled();
    expect(fake.tabsUpdate).not.toHaveBeenCalled();
  });

  it('two options tabs, one of them in the focused window: nothing is moved (fix round 2, M3)', async () => {
    const fake = fakeBrowser({
      contexts: [
        { tabId: 5, windowId: 2 },
        { tabId: 7, windowId: 1 },
      ],
      focusedWindow: 1,
    });
    await press(fake);
    expect(fake.windowsUpdate).not.toHaveBeenCalled();
    expect(fake.tabsUpdate).not.toHaveBeenCalled();
    expect(lines(info)).toContain('[gloss-ai] the settings page is in tab 7, window 1, the focused window.');
  });

  it('two options tabs, neither in the focused window: the first one listed is brought to the front (fix round 2, M3)', async () => {
    const fake = fakeBrowser({
      contexts: [
        { tabId: 5, windowId: 2 },
        { tabId: 7, windowId: 3 },
      ],
      focusedWindow: 1,
    });
    await press(fake);
    expect(fake.windowsUpdate).toHaveBeenCalledTimes(1);
    expect(fake.windowsUpdate).toHaveBeenCalledWith(2, { focused: true });
    expect(fake.tabsUpdate).toHaveBeenCalledWith(5, { active: true });
  });

  it('no getContexts (an older Chrome): still { ok: true }, and it says it could not check', async () => {
    const fake = fakeBrowser({ contexts: null });
    const sendResponse = await press(fake);
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, via: 'openOptionsPage' });
    expect(lines(info).some((line) => line.includes('its tab is not listed yet'))).toBe(true);
  });

  it('a failure while bringing it to the front is logged, and the answer is still ok', async () => {
    const fake = fakeBrowser({ contexts: [{ tabId: 5, windowId: 2 }], focusedWindow: 1 });
    fake.windowsUpdate.mockRejectedValueOnce(new Error('no such window'));
    const sendResponse = await press(fake);
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, via: 'openOptionsPage' });
    expect(lines(warn).some((line) => line.includes('could not check or bring its window to the front'))).toBe(true);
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
    expect(info).not.toHaveBeenCalled();
  });
});

describe('registerActionClickListener (final review Minor 8)', () => {
  it('a click on the toolbar icon opens the settings through the same path', async () => {
    const fake = fakeBrowser();
    const { registerActionClickListener } = await import('./handleOpenOptions');
    registerActionClickListener();
    expect(fake.clicks).toHaveLength(1);
    fake.clicks[0]!();
    await vi.waitFor(() => expect(fake.openOptionsPage).toHaveBeenCalledTimes(1));
  });
});
