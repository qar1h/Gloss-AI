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

/**
 * The poll itself, shared by an explain session and the "reason" popup (a refused click, no session).
 * Started when a popup opens; returns the function that stops it, which the popup's close must run.
 * A throwing read counts as null for that tick (no switch) and is warned about once per watch. On a
 * switch the poll stops itself first (so a close that turns out to be a no-op can never leave it
 * repeating the line), logs one info line (no ids, no text), and calls `onSwitch`.
 */
export function watchChatSwitch(options: {
  clickId: string | null;
  readId: () => string | null;
  onSwitch: () => void;
}): () => void {
  let warned = false;
  let timer: ReturnType<typeof setInterval> | null = setInterval(() => {
    let current: string | null = null;
    try {
      current = options.readId();
    } catch (error) {
      if (!warned) {
        warned = true;
        console.warn('[gloss-ai] could not read the chat id to watch for a chat switch:', error);
      }
    }
    if (!isChatSwitch(options.clickId, current)) return;
    stop();
    console.info('[gloss-ai] the chat changed: the popup was closed.');
    options.onSwitch();
  }, CHAT_SWITCH_POLL_MS);
  function stop(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }
  return stop;
}
