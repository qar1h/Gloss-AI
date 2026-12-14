// "Open settings" in the popup (v12, plan section 5): the content script cannot open the options
// page itself, so it asks the background, which calls chrome.runtime.openOptionsPage() (no
// permission needed). The options page opens in its own tab (`open_in_tab`, D11). `browser` is
// auto-imported project-wide by WXT.

import type { OpenOptionsRequest } from '@/messaging/types';

function isOpenOptionsRequest(message: unknown): message is OpenOptionsRequest {
  return !!message && typeof message === 'object' && (message as Partial<OpenOptionsRequest>).type === 'gloss-open-options';
}

export function registerOpenOptionsListener(): void {
  browser.runtime.onMessage.addListener((message: unknown) => {
    // Returns nothing for every message: other listeners (the embed relay) answer their own.
    if (!isOpenOptionsRequest(message)) return;
    browser.runtime.openOptionsPage().catch((error: unknown) => {
      console.warn('[gloss-ai] could not open the options page:', error);
    });
  });
}
