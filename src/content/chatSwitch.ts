// v12 Task 11 (D4 A): has the page moved to another chat since the click? Pure, so the rule is
// tested without a page. A switch is only "the id now is a different, non-null value".
//   - null now is never a switch: the Gemini app has no chat for a moment mid-switch, and a brand-new
//     chat page has no id yet.
//   - a null id AT THE CLICK is never one either (ruling): that click was explained without a chat
//     id, and closing the popup when the first id appears would be a surprise.
//   - a brand-new ChatGPT chat keeps its `local-<uuid>~<load>` id until a reload, so it does not
//     look like a switch while the reader stays in it.

export function isChatSwitch(clickId: string | null, currentId: string | null): boolean {
  if (clickId === null || currentId === null) return false;
  return currentId !== clickId;
}

/** How often an open popup asks the page which chat it shows (the poll the indexer already uses). */
export const CHAT_SWITCH_POLL_MS = 500;
