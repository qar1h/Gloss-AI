// "Open settings" in the popup (v12, plan section 5): the content script cannot open the options
// page itself, so it asks the background, which calls chrome.runtime.openOptionsPage() (no
// permission needed). The options page opens in its own tab (`open_in_tab`, D11). `browser` is
// auto-imported project-wide by WXT.
//
// The request is answered (`{ ok }`), the way the embed relay answers its own: without an answer the
// content script's promise-based sendMessage can reject with "The message port closed before a
// response was received", which would read as a failure on every press (fix 1).

import type { OpenOptionsRequest, OpenOptionsResult } from '@/messaging/types';

function isOpenOptionsRequest(message: unknown): message is OpenOptionsRequest {
  return !!message && typeof message === 'object' && (message as Partial<OpenOptionsRequest>).type === 'gloss-open-options';
}

export function registerOpenOptionsListener(): void {
  browser.runtime.onMessage.addListener(
    (message: unknown, _sender: unknown, sendResponse: (response: OpenOptionsResult) => void) => {
      // Nothing for every other message: other listeners (the embed relay) answer their own.
      if (!isOpenOptionsRequest(message)) return undefined;
      browser.runtime
        .openOptionsPage()
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) => {
          console.warn('[gloss-ai] could not open the options page:', error);
          sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
        });
      return true; // keep the message channel open for the async answer above
    },
  );
}
