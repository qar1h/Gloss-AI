// Open settings from the tab (v12 Task 7): the background opens the options page and answers
// (handleOpenOptions.ts). Resolves once it is open; rejects when the background could not open it,
// when it did not answer, or when the message cannot be sent at all (the extension was reloaded under
// this tab). A rejection is logged by the session ("could not open the settings"). The sender is
// injected for tests; `browser` is auto-imported project-wide by WXT.
//
// Batch A fix, item 3 (live check E2: nothing logged anywhere): the press and its result are logged in
// the tab console, so a press that never got here, or one that went nowhere, can be told apart.

import type { OpenOptionsRequest, OpenOptionsResult } from '@/messaging/types';

export async function openSettingsPage(
  send: (message: OpenOptionsRequest) => Promise<unknown> = (message) => browser.runtime.sendMessage(message),
): Promise<void> {
  console.info('[gloss-ai] Open settings pressed.');
  const result = (await send({ type: 'gloss-open-options' })) as OpenOptionsResult | undefined;
  // Something answered, but not our background's listener: never a silent "done" (item 3, case iii).
  if (!result || typeof result !== 'object') throw new Error('The background did not answer the open-settings request.');
  if (result.ok === false) throw new Error(result.error);
  console.info(`[gloss-ai] the settings page was opened (via ${result.via ?? 'the background'}).`);
}
