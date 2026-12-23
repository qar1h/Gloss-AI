// "Open settings" in the popup (v12, plan section 5): the content script cannot open the options
// page itself, so it asks the background, which calls chrome.runtime.openOptionsPage() (no
// permission needed). The options page opens in its own tab (`open_in_tab`, D11). `browser` is
// auto-imported project-wide by WXT.
//
// The request is answered (`{ ok }`), the way the embed relay answers its own: without an answer the
// content script's promise-based sendMessage can reject with "The message port closed before a
// response was received", which would read as a failure on every press (fix 1).
//
// Batch A fix, item 3 (live check E2 failed: no tab, and nothing logged in either console). Every step
// now logs a [gloss-ai] line here in the service worker: "open-options received", then how it was
// opened, or why not ("could not open the settings"). If openOptionsPage() rejects, the page is
// opened with tabs.create (no `tabs` permission is needed to create a tab). If it resolves, the
// options tab is looked up (runtime.getContexts, no permission for our own pages): where it is, and
// which window is focused, are logged, and if its window is not the focused one (openOptionsPage
// focuses an open options tab, but in another window that may not come to the front) that window is
// focused and the tab made active (windows.update / tabs.update need no permission). No manifest
// permission is added.

import type { OpenOptionsRequest, OpenOptionsResult } from '@/messaging/types';

const OPTIONS_PATH = '/options.html';

function isOpenOptionsRequest(message: unknown): message is OpenOptionsRequest {
  return !!message && typeof message === 'object' && (message as Partial<OpenOptionsRequest>).type === 'gloss-open-options';
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

interface OptionsTab {
  tabId: number;
  windowId: number;
}

/** Every open options tab, where Chrome says it is; empty when it can't tell (an older Chrome, or none open). */
async function findOptionsTabs(): Promise<OptionsTab[]> {
  const getContexts = browser.runtime.getContexts as typeof browser.runtime.getContexts | undefined;
  if (typeof getContexts !== 'function') return [];
  const contexts = await getContexts({
    contextTypes: ['TAB' as Browser.runtime.ContextType],
    documentUrls: [browser.runtime.getURL(OPTIONS_PATH)],
  });
  return contexts
    .filter((context) => context.tabId >= 0 && context.windowId >= 0)
    .map((context) => ({ tabId: context.tabId, windowId: context.windowId }));
}

/**
 * After openOptionsPage resolved: say where the page is, and bring its window to the front if no
 * options tab is in the focused one (fix round 2, M3: with options tabs in two windows, one of them
 * in the focused window, nothing is moved). Only warns on failure: the page is open either way.
 */
async function bringToFront(): Promise<void> {
  try {
    const tabs = await findOptionsTabs();
    if (tabs.length === 0) {
      // Seen in Chromium for a tab openOptionsPage has just created: it is not listed yet (it opens in front).
      console.info('[gloss-ai] the settings page: its tab is not listed yet (a new tab opens in front), so its window was not checked.');
      return;
    }
    const focused = await browser.windows.getLastFocused();
    const inFocused = tabs.find((candidate) => candidate.windowId === focused.id);
    if (inFocused) {
      console.info(`[gloss-ai] the settings page is in tab ${inFocused.tabId}, window ${inFocused.windowId}, the focused window.`);
      return;
    }
    const tab = tabs[0]!;
    console.info(`[gloss-ai] the settings page is in tab ${tab.tabId}, window ${tab.windowId}; the focused window is ${focused.id ?? 'unknown'}.`);
    await browser.windows.update(tab.windowId, { focused: true });
    await browser.tabs.update(tab.tabId, { active: true });
    console.info(`[gloss-ai] the settings page: brought window ${tab.windowId} to the front.`);
  } catch (error) {
    console.warn('[gloss-ai] the settings page opened, but could not check or bring its window to the front:', messageOf(error));
  }
}

/** Opens the options page: openOptionsPage, else a new tab. Never rejects; every outcome is logged. */
export async function openOptions(): Promise<OpenOptionsResult> {
  try {
    await browser.runtime.openOptionsPage();
    console.info('[gloss-ai] the settings page: opened via openOptionsPage.');
    await bringToFront();
    return { ok: true, via: 'openOptionsPage' };
  } catch (error) {
    console.warn('[gloss-ai] could not open the settings via openOptionsPage; trying tabs.create:', messageOf(error));
  }
  try {
    await browser.tabs.create({ url: browser.runtime.getURL(OPTIONS_PATH) });
    console.info('[gloss-ai] the settings page: fell back to tabs.create.');
    return { ok: true, via: 'tabs.create' };
  } catch (error) {
    const message = messageOf(error);
    console.warn('[gloss-ai] could not open the settings (openOptionsPage and tabs.create both failed):', message);
    return { ok: false, error: message };
  }
}

export function registerOpenOptionsListener(): void {
  browser.runtime.onMessage.addListener(
    (message: unknown, _sender: unknown, sendResponse: (response: OpenOptionsResult) => void) => {
      // Nothing for every other message: other listeners (the embed relay) answer their own.
      if (!isOpenOptionsRequest(message)) return undefined;
      console.info('[gloss-ai] open-options received.');
      void openOptions().then((result) => {
        try {
          sendResponse(result);
        } catch (error) {
          console.warn('[gloss-ai] could not answer the open-settings request:', messageOf(error));
        }
      });
      return true; // keep the message channel open for the async answer above
    },
  );
}

/** A click on the toolbar icon opens the settings, by the same path as the popup's "Open settings" (the action has no popup page). */
export function registerActionClickListener(): void {
  browser.action.onClicked.addListener(() => {
    console.info('[gloss-ai] toolbar icon clicked.');
    void openOptions();
  });
}
