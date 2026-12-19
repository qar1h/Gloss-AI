// The popup that only says why a click could not be explained (index.ts, no explain session). v12
// Task 11 (D4 A, "whatever its state"): it closes on an in-app chat switch like every other popup,
// through the same poll (chatSwitch.ts), which stops when the popup closes.

import { watchChatSwitch } from './chatSwitch';
import type { PopupAnchorSource, PopupHandle } from './ui/popup';
import type { ThemeName } from './ui/theme';

export function openReasonPopup(
  popup: PopupHandle,
  options: {
    anchor: PopupAnchorSource;
    theme: ThemeName;
    quote: string;
    reason: string;
    /** The chat id read at the click, and how to read it again. */
    clickId: string | null;
    readId: () => string | null;
  },
): void {
  let stop = (): void => undefined;
  popup.open(options.anchor, { onClose: () => stop() }, { theme: options.theme, quote: options.quote });
  stop = watchChatSwitch({ clickId: options.clickId, readId: options.readId, onSwitch: () => popup.close() });
  popup.showInfo(options.reason); // information, not a failure (batch A fix, item 7)
}
