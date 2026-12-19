import { describe, expect, it } from 'vitest';
import {
  DRAG_THRESHOLD,
  EDGE_MARGIN,
  KEY_STEP,
  MIN_SIZE,
  canDrag,
  clampToViewport,
  isDrag,
  keyStep,
  moveBox,
  resizeBox,
  resolvePopupSize,
} from './drag';
import { VIEWPORT_MARGIN, type Rect } from './placement';

const VIEWPORT = { width: 1200, height: 800 };
const box = (left: number, top: number, width: number, height: number): Rect => ({ left, top, right: left + width, bottom: top + height });

function expectInside(b: Rect, viewport: { width: number; height: number }): void {
  expect(b.left).toBeGreaterThanOrEqual(EDGE_MARGIN);
  expect(b.top).toBeGreaterThanOrEqual(EDGE_MARGIN);
  expect(b.right).toBeLessThanOrEqual(viewport.width - EDGE_MARGIN);
  expect(b.bottom).toBeLessThanOrEqual(viewport.height - EDGE_MARGIN);
}

describe('drag (Task 9, plan section 10)', () => {
  it('the values the plan fixes', () => {
    expect(DRAG_THRESHOLD).toBe(4);
    expect(KEY_STEP).toBe(16);
    expect(EDGE_MARGIN).toBe(8);
    expect(EDGE_MARGIN).toBe(VIEWPORT_MARGIN); // one margin for placing and for moving
    expect(MIN_SIZE).toEqual({ width: 280, height: 200 });
  });

  it('under 4 px is a click', () => {
    expect(isDrag(0, 0)).toBe(false);
    expect(isDrag(3, 0)).toBe(false);
    expect(isDrag(0, -3)).toBe(false);
    expect(isDrag(2, 2)).toBe(false); // 2.83 px
    expect(isDrag(3.9, 0)).toBe(false);
    expect(isDrag(4, 0)).toBe(true);
    expect(isDrag(0, -4)).toBe(true);
    expect(isDrag(3, 3)).toBe(true); // 4.24 px
  });

  it('clamped 8 px inside', () => {
    expect(clampToViewport(box(-100, -50, 420, 300), VIEWPORT)).toEqual(box(8, 8, 420, 300));
    expect(clampToViewport(box(1000, 700, 420, 300), VIEWPORT)).toEqual(box(1200 - 8 - 420, 800 - 8 - 300, 420, 300));
    // Already inside: unchanged.
    expect(clampToViewport(box(100, 100, 420, 300), VIEWPORT)).toEqual(box(100, 100, 420, 300));
    // Bigger than the window: it shrinks to the window minus the margins, never off screen.
    expect(clampToViewport(box(-20, -20, 2000, 2000), VIEWPORT)).toEqual(box(8, 8, 1184, 784));
  });

  it('a drag moves the box by the pointer and never past the margins', () => {
    const from = box(100, 100, 420, 300);
    expect(moveBox(from, 50, -20, VIEWPORT)).toEqual(box(150, 80, 420, 300));
    const far = moveBox(from, 5000, 5000, VIEWPORT);
    expectInside(far, VIEWPORT);
    expect(far).toEqual(box(1200 - 8 - 420, 800 - 8 - 300, 420, 300));
    expect(moveBox(from, -5000, -5000, VIEWPORT)).toEqual(box(8, 8, 420, 300));
  });

  it('a window resize pulls it back', () => {
    // Moved near the bottom right, then the window shrinks under it (Review Focus 5).
    const moved = box(760, 480, 420, 300);
    const small = { width: 600, height: 500 };
    const pulled = clampToViewport(moved, small);
    expectInside(pulled, small);
    expect(pulled).toEqual(box(600 - 8 - 420, 500 - 8 - 300, 420, 300));
    // A very small window (360 × 400): the whole box still fits, at the window minus the margins.
    const tiny = { width: 360, height: 400 };
    const fitted = clampToViewport(moved, tiny);
    expectInside(fitted, tiny);
    expect(fitted).toEqual(box(8, 400 - 8 - 300, 344, 300)); // narrowed to fit; its height already fits
  });

  it('arrow keys move 16 px', () => {
    expect(keyStep('ArrowLeft')).toEqual({ dx: -16, dy: 0 });
    expect(keyStep('ArrowRight')).toEqual({ dx: 16, dy: 0 });
    expect(keyStep('ArrowUp')).toEqual({ dx: 0, dy: -16 });
    expect(keyStep('ArrowDown')).toEqual({ dx: 0, dy: 16 });
    expect(keyStep('Enter')).toBeNull();
    expect(keyStep('a')).toBeNull();
    const from = box(100, 100, 420, 300);
    const step = keyStep('ArrowRight')!;
    expect(moveBox(from, step.dx, step.dy, VIEWPORT)).toEqual(box(116, 100, 420, 300));
    // At the margin a key moves it no further.
    const atEdge = box(8, 8, 420, 300);
    const up = keyStep('ArrowUp')!;
    expect(moveBox(atEdge, up.dx, up.dy, VIEWPORT)).toEqual(atEdge);
  });

  it('a sheet never drags', () => {
    expect(canDrag('sheet')).toBe(false);
    for (const mode of ['side', 'below', 'above', 'overlay', 'moved'] as const) expect(canDrag(mode)).toBe(true);
  });

  it('resize: top-left stays; at least 280 × 200, at most the window minus the margins', () => {
    const from = box(100, 100, 420, 300);
    expect(resizeBox(from, 500, 400, VIEWPORT)).toEqual(box(100, 100, 500, 400));
    expect(resizeBox(from, 10, 10, VIEWPORT)).toEqual(box(100, 100, 280, 200));
    expect(resizeBox(from, 5000, 5000, VIEWPORT)).toEqual(box(100, 100, 1200 - 8 - 100, 800 - 8 - 100));
    // A larger minimum height (the measured chrome) wins over 200.
    expect(resizeBox(from, 10, 10, VIEWPORT, 240)).toEqual(box(100, 100, 280, 240));
    // Too close to the edge for the minimum: the box moves in, so it stays whole on screen.
    const nearEdge = box(1000, 700, 192, 92);
    const grown = resizeBox(nearEdge, 0, 0, VIEWPORT);
    expectInside(grown, VIEWPORT);
    expect(grown).toEqual(box(1200 - 8 - 280, 800 - 8 - 200, 280, 200));
  });
});

describe('resolvePopupSize (the remembered size, local:popupSize)', () => {
  it('a stored size, rounded', () => {
    expect(resolvePopupSize({ width: 320.4, height: 250.6 })).toEqual({ width: 320, height: 251 });
    expect(resolvePopupSize({ width: 280, height: 200 })).toEqual({ width: 280, height: 200 });
  });

  it('a bad or missing value is no size (the default)', () => {
    for (const bad of [
      undefined,
      null,
      'big',
      42,
      [],
      {},
      { width: 320 },
      { width: '320', height: '250' },
      { width: Number.NaN, height: 250 },
      { width: 320, height: Number.POSITIVE_INFINITY },
      { width: 279.4, height: 250 }, // 279 after rounding
      { width: 320, height: 199 },
      { width: -320, height: 250 },
    ]) {
      expect(resolvePopupSize(bad), JSON.stringify(bad) ?? String(bad)).toBeNull();
    }
  });
});
