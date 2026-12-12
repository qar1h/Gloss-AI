// List item markers, the same on every site. A browser draws an <ol>'s numbers with CSS
// (::marker), so they are not in the DOM text a reader reads: "1. Saturn 2. Jupiter" was read as
// "Saturn", "Jupiter" (seen live on ChatGPT, 2026-12-12).

import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { listMarker, withListMarker } from './listMarkers';

function items(html: string): Element[] {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  return Array.from(document.querySelectorAll('li')) as unknown as Element[];
}

describe('listMarker', () => {
  it('numbers an <ol> from 1, and marks a <ul> item with "-"', () => {
    expect(items('<ol><li>a</li><li>b</li><li>c</li></ol>').map(listMarker)).toEqual(['1.', '2.', '3.']);
    expect(items('<ul><li>a</li><li>b</li></ul>').map(listMarker)).toEqual(['-', '-']);
  });

  it('respects the start attribute, an item\'s own value, and reversed, as the browser does', () => {
    expect(items('<ol start="3"><li>a</li><li>b</li></ol>').map(listMarker)).toEqual(['3.', '4.']);
    expect(items('<ol><li>a</li><li value="7">b</li><li>c</li></ol>').map(listMarker)).toEqual(['1.', '7.', '8.']);
    expect(items('<ol reversed><li>a</li><li>b</li><li>c</li></ol>').map(listMarker)).toEqual(['3.', '2.', '1.']);
    expect(items('<ol start="0"><li>a</li></ol>').map(listMarker)).toEqual(['0.']);
  });

  it('counts only <li> children (a stray element between items does not take a number)', () => {
    expect(items('<ol><li>a</li><div></div><li>b</li></ol>').map(listMarker)).toEqual(['1.', '2.']);
  });

  it('gives no marker to an <li> outside a list', () => {
    expect(items('<menu><li>a</li></menu>').map(listMarker)).toEqual([null]);
  });
});

describe('withListMarker', () => {
  it('puts the marker before the text, indented two spaces per enclosing list item', () => {
    const [outer, inner, innerOl] = items('<ul><li>Fruit<ul><li>Apple</li></ul><ol start="2"><li>Pear</li></ol></li></ul>');
    expect(withListMarker(outer!, 'Fruit')).toBe('- Fruit');
    expect(withListMarker(inner!, 'Apple')).toBe('  - Apple');
    expect(withListMarker(innerOl!, 'Pear')).toBe('  2. Pear');
  });

  it('leaves empty text empty (an item with nothing readable is not pushed as a bare marker)', () => {
    expect(withListMarker(items('<ol><li></li></ol>')[0]!, '')).toBe('');
  });
});
