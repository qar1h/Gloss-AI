import { describe, expect, it } from 'vitest';
import { besideElement, readAnchor } from './anchorRects';

const r = (top: number, bottom: number, left: number, right: number) => ({ top, bottom, left, right, width: right - left, height: bottom - top });

function fakeRange(options: { rect: ReturnType<typeof r>; lines?: ReturnType<typeof r>[]; collapsed?: boolean; connected?: boolean }): Range {
  return {
    collapsed: options.collapsed ?? false,
    startContainer: { isConnected: options.connected ?? true },
    getBoundingClientRect: () => options.rect,
    getClientRects: () => options.lines ?? [options.rect],
  } as unknown as Range;
}

const element = (rect: ReturnType<typeof r>, connected = true): Element =>
  ({ isConnected: connected, getBoundingClientRect: () => rect }) as unknown as Element;

describe('readAnchor', () => {
  it('reads the selection, its last line and its message, as they are now', () => {
    const range = fakeRange({ rect: r(100, 160, 40, 600), lines: [r(100, 120, 300, 600), r(120, 140, 40, 600), r(140, 160, 40, 200)] });
    expect(readAnchor(range, element(r(0, 2000, 20, 700)))).toEqual({
      rect: { top: 100, bottom: 160, left: 40, right: 600 },
      lastLine: { top: 140, bottom: 160, left: 40, right: 200 },
      message: { top: 0, bottom: 2000, left: 20, right: 700 },
    });
  });

  it('the last line is the last one with a size (an empty line box at the end is skipped)', () => {
    const range = fakeRange({ rect: r(100, 140, 40, 600), lines: [r(100, 120, 40, 600), r(120, 140, 40, 90), r(140, 140, 40, 40)] });
    expect(readAnchor(range, null)!.lastLine).toEqual({ top: 120, bottom: 140, left: 40, right: 90 });
  });

  it('no message rect without a message, or once its element is gone', () => {
    const range = fakeRange({ rect: r(100, 120, 40, 90) });
    expect(readAnchor(range, null)!.message).toBeNull();
    expect(readAnchor(range, element(r(0, 10, 0, 10), false))!.message).toBeNull();
  });

  it('null for a collapsed range, a disconnected one, or one with no size', () => {
    expect(readAnchor(fakeRange({ rect: r(100, 120, 40, 90), collapsed: true }), null)).toBeNull();
    expect(readAnchor(fakeRange({ rect: r(100, 120, 40, 90), connected: false }), null)).toBeNull();
    expect(readAnchor(fakeRange({ rect: r(0, 0, 0, 0) }), null)).toBeNull();
  });
});

describe('besideElement (G2)', () => {
  const el = element(r(0, 10, 0, 10));
  it('an answer\'s element only: a question or no message gives null', () => {
    expect(besideElement({ role: 'assistant', element: el })).toBe(el);
    expect(besideElement({ role: 'user', element: el })).toBeNull();
    expect(besideElement(null)).toBeNull();
  });
});
