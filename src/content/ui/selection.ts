// Detects the current text selection and exposes its Range + bounding rect.
// Generic Web Platform API usage — no claude.ai-specific knowledge.
//
// A selection that touches our own UI (the popup, the Explain button) is ignored (v10). Probed in
// Chrome 155: a selection made inside our shadow root is reported collapsed at the host's parent,
// so it is ignored anyway; but a drag that starts in the page and ends in the popup is a real
// selection whose focus node is the host element, and its text runs from the drag start to the end
// of <body>. Without this, that brought up Explain, and a click replaced the popup (and its thread).

export interface SelectionInfo {
  text: string;
  range: Range;
  rect: DOMRect;
}

/** True when `node` is one of `hosts`, inside one, or inside a shadow root hosted (at any depth) by one. */
export function isInsideHosts(node: Node | null, hosts: readonly Node[]): boolean {
  let current: Node | null = node;
  while (current) {
    const here = current;
    if (hosts.some((host) => host === here || host.contains(here))) return true;
    const root = here.getRootNode();
    const shadowHost = (root as Partial<ShadowRoot>).host;
    current = root !== here && shadowHost ? shadowHost : null;
  }
  return false;
}

export function getCurrentSelectionInfo(ignoreHosts: readonly Node[] = []): SelectionInfo | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  if (isInsideHosts(selection.anchorNode, ignoreHosts) || isInsideHosts(selection.focusNode, ignoreHosts)) return null;

  const text = selection.toString().trim();
  if (!text) return null;

  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  return { text, range, rect };
}

/**
 * Calls `callback` with the current selection (or null) whenever it changes. Selections touching
 * any node `ignoreHosts()` returns are reported as null. Returns an unsubscribe function.
 */
export function onSelectionChange(
  callback: (info: SelectionInfo | null) => void,
  ignoreHosts: () => readonly Node[] = () => [],
): () => void {
  const handler = () => callback(getCurrentSelectionInfo(ignoreHosts()));
  document.addEventListener('selectionchange', handler);
  return () => document.removeEventListener('selectionchange', handler);
}

/** Events after which a selection that did not change may need the Explain button again. */
const RESHOW_EVENTS = ['mouseup', 'keyup', 'dragend'] as const;

/**
 * v12 Task 5 (decided 2026-12-14): Escape hides the Explain button but leaves the text selected, and
 * the button only comes back on a selectionchange. A press-drag inside an existing selection starts
 * the browser's drag of that text, so the selection never changes (inferred from the code, not
 * reproduced). So after every mouse-up, key-up (not Escape's own) and drag end, with no popup open
 * (`canShow`), a selection that is still there is reported to `show` again; Escape keeps it hidden
 * until that next click or key. `canShow` is given the selection (null when there is none), so a rule
 * can block just the words an open popup explains and let other words through (batch B step 0, item 1).
 * The check waits one task, so a click that collapses the selection (the browser does that after
 * mouseup) shows nothing. Selections touching `ignoreHosts()` never
 * count. Listened for on `target` (window) in the capture phase, so a page that stops these events
 * on their way down can't hide them from us. Returns an unsubscribe function.
 */
export function onSelectionReshow(
  show: (info: SelectionInfo) => void,
  canShow: (info: SelectionInfo | null) => boolean,
  ignoreHosts: () => readonly Node[] = () => [],
  target: EventTarget = window,
): () => void {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const handler = (event: Event): void => {
    if (event.type === 'keyup' && (event as KeyboardEvent).key === 'Escape') return;
    if (!canShow(getCurrentSelectionInfo(ignoreHosts()))) return; // e.g. the mouse-up of a click on the popup's ×
    const timer = setTimeout(() => {
      timers.delete(timer);
      const info = getCurrentSelectionInfo(ignoreHosts());
      if (info && canShow(info)) show(info);
    }, 0);
    timers.add(timer);
  };
  const options = { capture: true };
  for (const type of RESHOW_EVENTS) target.addEventListener(type, handler, options);
  return () => {
    for (const type of RESHOW_EVENTS) target.removeEventListener(type, handler, options);
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };
}
