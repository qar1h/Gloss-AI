// Open settings from the tab (v12 Task 7): the background opens the options page and answers
// (handleOpenOptions.ts). Resolves once it is open; rejects when the background could not open it,
// or when the message cannot be sent at all (the extension was reloaded under this tab). The
// sender is injected for tests; `browser` is auto-imported project-wide by WXT.

import type { OpenOptionsRequest, OpenOptionsResult } from '@/messaging/types';

export async function openSettingsPage(
  send: (message: OpenOptionsRequest) => Promise<unknown> = (message) => browser.runtime.sendMessage(message),
): Promise<void> {
  const result = (await send({ type: 'gloss-open-options' })) as OpenOptionsResult | undefined;
  if (result && result.ok === false) throw new Error(result.error);
}
