// Moving and resizing the popup (v12 Task 9, plan section 10; spec "Header and dragging"). Pure: boxes
// and the window's client size go in, boxes come out. popup.ts owns the pointer events and the state.
//
// - A press becomes a drag only after DRAG_THRESHOLD px of movement, so a click is never a drag.
// - The popup stays whole inside the window, EDGE_MARGIN px from every edge, while it is dragged, moved
//   by keys or resized, and after any window resize (clampToViewport). A box bigger than the window
//   minus the margins shrinks to it.
// - Arrow keys on the grip move it KEY_STEP px.
// - The bottom-right corner resizes it: its top left stays; at least MIN_SIZE, at most the window minus
//   the margins.
// - A sheet (below 480 px, placement.ts) never drags or resizes.

import { VIEWPORT_MARGIN, type PlacementMode, type Rect } from './placement';

export const DRAG_THRESHOLD = 4;
export const KEY_STEP = 16;
/** The same margin placement.ts keeps from the window's edges (8 px). */
export const EDGE_MARGIN = VIEWPORT_MARGIN;
export const MIN_SIZE = { width: 280, height: 200 } as const;

export interface Viewport {
  width: number;
  height: number;
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));

/** The pointer moved far enough from where it was pressed for the press to be a drag. */
export function isDrag(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= DRAG_THRESHOLD;
}

/** `box`, moved (and if it must, shrunk) so it is whole inside the window, EDGE_MARGIN px from every edge. */
export function clampToViewport(box: Rect, viewport: Viewport): Rect {
  const m = EDGE_MARGIN;
  const width = Math.min(Math.max(0, box.right - box.left), Math.max(0, viewport.width - 2 * m));
  const height = Math.min(Math.max(0, box.bottom - box.top), Math.max(0, viewport.height - 2 * m));
  const left = clamp(box.left, m, viewport.width - m - width);
  const top = clamp(box.top, m, viewport.height - m - height);
  return { left, top, right: left + width, bottom: top + height };
}

/** `box` moved by (dx, dy), kept inside the window. */
export function moveBox(box: Rect, dx: number, dy: number, viewport: Viewport): Rect {
  return clampToViewport({ left: box.left + dx, top: box.top + dy, right: box.right + dx, bottom: box.bottom + dy }, viewport);
}

/** How far an arrow key moves the popup; null for any other key. */
export function keyStep(key: string): { dx: number; dy: number } | null {
  switch (key) {
    case 'ArrowLeft':
      return { dx: -KEY_STEP, dy: 0 };
    case 'ArrowRight':
      return { dx: KEY_STEP, dy: 0 };
    case 'ArrowUp':
      return { dx: 0, dy: -KEY_STEP };
    case 'ArrowDown':
      return { dx: 0, dy: KEY_STEP };
    default:
      return null;
  }
}

/** Whether a popup shown this way can be dragged, moved by keys or resized: anything but the sheet. */
export function canDrag(mode: PlacementMode | 'moved' | 'docked'): boolean {
  return mode !== 'sheet';
}

/** A popup size the reader set with the corner, in CSS px: remembered in `local:popupSize` (storage.ts). */
export interface PopupSize {
  width: number;
  height: number;
}

/**
 * A stored size, or null (the default size) for anything else: missing, not an object, a number that is
 * not finite, or under MIN_SIZE after rounding to whole pixels.
 */
export function resolvePopupSize(value: unknown): PopupSize | null {
  if (typeof value !== 'object' || value === null) return null;
  const { width, height } = value as Record<string, unknown>;
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  const size = { width: Math.round(width), height: Math.round(height) };
  return size.width >= MIN_SIZE.width && size.height >= MIN_SIZE.height ? size : null;
}

/**
 * `box` resized by its bottom-right corner to `width` × `height`: its top left stays; at least
 * MIN_SIZE (or `minHeight`, when the popup's own chrome needs more), at most up to the window's edges
 * minus the margins. Where the minimum does not fit beside an edge, the box moves in to stay whole.
 */
export function resizeBox(box: Rect, width: number, height: number, viewport: Viewport, minHeight: number = MIN_SIZE.height): Rect {
  const m = EDGE_MARGIN;
  const w = Math.max(MIN_SIZE.width, Math.min(width, viewport.width - m - box.left));
  const h = Math.max(Math.max(MIN_SIZE.height, minHeight), Math.min(height, viewport.height - m - box.top));
  return clampToViewport({ left: box.left, top: box.top, right: box.left + w, bottom: box.top + h }, viewport);
}
