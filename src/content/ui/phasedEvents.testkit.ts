// Test helper (not a test file): gives linkedom the DOM's three event phases. linkedom has no capture
// phase (its dispatch calls every listener on the way up), so key tests that care about WHO sees a key
// first (a page capture listener, our window capture listener) swap in this dispatch: capture from window
// down, the target, bubble back up, with stopPropagation and stopImmediatePropagation. Call
// `installPhasedDispatch()` before `parseHTML`: linkedom binds the window's methods from the prototype
// when first used. What it cannot model: shadow DOM retargeting and the browser's default actions (no
// keypress or text input follows a keydown, prevented or not). Moved here from popupPageKeys.test.ts
// (Task 16b) so popupPageGuard.test.ts uses the same dispatch.

import { EventTarget as LinkedomEventTarget } from 'linkedom';

type Listener = EventListenerOrEventListenerObject;
type Entry = { listener: Listener; capture: boolean };
const registry = new WeakMap<object, Map<string, Entry[]>>();

function captureOf(options: boolean | AddEventListenerOptions | undefined): boolean {
  return typeof options === 'boolean' ? options : !!options?.capture;
}

function parentOf(node: object): object | null {
  const getParent = (node as { _getParent?: () => object | null })._getParent;
  return getParent ? (getParent.call(node) ?? null) : null;
}

/** The DOM's dispatch: capture (window → parent of the target), the target, bubble (parent → window). */
function phasedDispatch(this: object, event: Event): boolean {
  const path: object[] = [];
  for (let node: object | null = this; node; node = parentOf(node)) path.push(node);
  const e = event as Event & { _stopImmediatePropagationFlag?: boolean; cancelBubble: boolean };
  const mutable = e as unknown as Record<string, unknown>;
  mutable.target = this;
  mutable.composedPath = () => path.slice();
  const run = (node: object, phase: 'capture' | 'target' | 'bubble'): boolean => {
    const entries = [...(registry.get(node)?.get(event.type) ?? [])];
    mutable.currentTarget = node;
    mutable.eventPhase = phase === 'capture' ? 1 : phase === 'target' ? 2 : 3;
    for (const entry of entries) {
      if (phase === 'capture' && !entry.capture) continue;
      if (phase === 'bubble' && entry.capture) continue;
      const { listener } = entry;
      if (typeof listener === 'function') listener.call(node, event);
      else listener.handleEvent(event);
      if (e._stopImmediatePropagationFlag) break;
    }
    return e.cancelBubble;
  };
  let stopped = false;
  for (let i = path.length - 1; i > 0 && !stopped; i--) stopped = run(path[i]!, 'capture');
  if (!stopped) stopped = run(path[0]!, 'target');
  for (let i = 1; i < path.length && !stopped && event.bubbles; i++) stopped = run(path[i]!, 'bubble');
  mutable.currentTarget = null;
  return !event.defaultPrevented;
}

/** Patches linkedom's EventTarget prototype with the phased dispatch and its listener registry. */
export function installPhasedDispatch(): void {
  const proto = (LinkedomEventTarget as unknown as { prototype: Record<string, unknown> }).prototype;
  proto.addEventListener = function (this: object, type: string, listener: Listener | null, options?: boolean | AddEventListenerOptions) {
    if (!listener) return;
    let byType = registry.get(this);
    if (!byType) registry.set(this, (byType = new Map()));
    const list = byType.get(type) ?? [];
    const capture = captureOf(options);
    if (!list.some((entry) => entry.listener === listener && entry.capture === capture)) list.push({ listener, capture });
    byType.set(type, list);
  };
  proto.removeEventListener = function (this: object, type: string, listener: Listener | null, options?: boolean | EventListenerOptions) {
    const list = registry.get(this)?.get(type);
    if (!list || !listener) return;
    const capture = captureOf(options);
    const at = list.findIndex((entry) => entry.listener === listener && entry.capture === capture);
    if (at >= 0) list.splice(at, 1);
  };
  proto.dispatchEvent = phasedDispatch;
}
