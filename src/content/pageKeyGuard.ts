/**
 * Task 16b: an early key guard in ChatGPT's own page world (the MAIN world), loaded at document_start by
 * `entrypoints/chatgpt-key-guard.content.ts`, so its window capture-phase keydown listener is registered
 * before any of ChatGPT's code runs and so runs before all of ChatGPT's listeners.
 *
 * Why it exists (live check V12-U7b, 2026-12-23): with focus on a control of our popup (Simplify, the
 * header grip), pressing "a" typed "a" into ChatGPT's composer. A ChatGPT window capture keydown listener,
 * registered before our content script (document_idle), moves focus to its composer and inserts the
 * character itself, before any listener of ours can stop it. The main chat changed (v1 rule).
 *
 * What it does: a printable typing key or "/" (no Ctrl, Meta or Alt; not Space; not during IME composition)
 * whose target is inside one of our hosts (the popup, or since Task 16c the Explain button) and is not
 * editable (our text box is the only editable element in either) is prevented and stopped there, so no
 * page listener of any world sees it and nothing is typed. Because the stop also stops our own content
 * script's listeners (they are on the same event), a key taken in the popup is handed back to the content
 * script as a CustomEvent with a fixed name on the popup host, its `detail` the key string (a string
 * crosses worlds; an object might not). The popup runs its "/" behaviour from it (`popup.ts`). A key taken
 * on the Explain button is not handed back: the button does nothing with a typing key or "/".
 * Everything else, focus on the page or in our box, is untouched.
 *
 * Task 16c (live check V12-U7c, 2026-12-24): with the Explain button focused, "a" was typed into ChatGPT's
 * composer (the same window capture listener), and the button hid, because moving focus to the composer
 * moved the page's selection and our selection handling hid the button for it.
 *
 * The page can see and tamper with this code. So it holds no data and no settings, calls no `chrome.*`
 * API, logs nothing, and touches no DOM beyond reading the event's composed path and dispatching that one
 * event. Keep it that way: this module must import nothing (it is bundled into a page-world script).
 */

/** The popup's custom element tag (WXT's `name` in `popup.ts`). Never renamed (CLAUDE.md). */
export const POPUP_HOST_TAG = 'highlight-explainer-popup';

/** The Explain button's custom element tag (WXT's `name` in `explainButton.ts`). Never renamed (CLAUDE.md). */
export const BUTTON_HOST_TAG = 'highlight-explainer-button';

/** The event the guard dispatches on our popup host, with the taken key as its string `detail`. */
export const GUARD_HANDBACK_EVENT = 'gloss-ai:popup-key';

/** The parts of a keydown the guard reads (a real KeyboardEvent fits). */
export interface GuardKey {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  keyCode: number;
  getModifierState?(key: string): boolean;
}

/**
 * A key that types one printable character: one code point, not whitespace (Space activates buttons),
 * with no Ctrl, Meta or Alt (a shortcut, left alone), except AltGr (on Windows Chrome reports it as Ctrl
 * and Alt, with the AltGraph state), which types text. Never during IME composition.
 */
export function isTypingKey(event: GuardKey): boolean {
  if (event.isComposing || event.keyCode === 229) return false;
  const { key } = event;
  if (typeof key !== 'string' || Array.from(key).length !== 1 || /\s/.test(key)) return false;
  if (event.metaKey) return false;
  if (event.ctrlKey || event.altKey) return event.getModifierState?.('AltGraph') === true;
  return true;
}

function localNameOf(node: unknown): string {
  const name = (node as { localName?: unknown } | null)?.localName;
  return typeof name === 'string' ? name.toLowerCase() : '';
}

function isEditable(node: unknown): boolean {
  const name = localNameOf(node);
  if (name === 'textarea' || name === 'input' || name === 'select') return true;
  return (node as { isContentEditable?: unknown } | null)?.isContentEditable === true;
}

/** Where one of our hosts (the popup or the Explain button) sits in a composed path, or -1. */
function hostIndex(path: readonly unknown[]): number {
  return path.findIndex((node) => {
    const name = localNameOf(node);
    return name === POPUP_HOST_TAG || name === BUTTON_HOST_TAG;
  });
}

/**
 * Take this keydown: a typing key (including "/") whose target, the first node of its composed path, is
 * inside one of our hosts and is not editable. The shadow root is open (WXT's default), so the page world's
 * composed path shows the real target; if the target is the host itself (a closed root, nothing to tell
 * the box from a control by), the key is left alone, so typing in the box can never be blocked.
 */
export function guardTakes(event: GuardKey, path: readonly unknown[]): boolean {
  if (!isTypingKey(event)) return false;
  const at = hostIndex(path);
  if (at <= 0) return false;
  return !isEditable(path[0]);
}

/** The popup host a taken key goes back to, or null (a key taken on the Explain button goes back to nothing). */
export function handBackHost(path: readonly unknown[]): EventTarget | null {
  const at = hostIndex(path);
  return at >= 0 && localNameOf(path[at]) === POPUP_HOST_TAG ? (path[at] as EventTarget) : null;
}

/**
 * Registers the guard: one window capture-phase keydown listener. Called once, at document_start in the
 * page world, before the page's own scripts. `win` is a parameter for tests.
 */
export function installPageKeyGuard(win: Window & typeof globalThis): void {
  const CustomEventCtor = win.CustomEvent;
  win.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      const path = event.composedPath();
      if (!guardTakes(event, path)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      handBackHost(path)?.dispatchEvent(new CustomEventCtor(GUARD_HANDBACK_EVENT, { detail: event.key }));
    },
    true,
  );
}
