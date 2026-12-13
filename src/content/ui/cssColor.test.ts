// Reading the page's background layers (v12, plan section 9). The canvas parser itself needs a real
// browser (the Playwright check in the task report); here it is injected, so this tests only the
// walk: from the highlight's element up to <html>, in that order, unparseable colours left out.

import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { readBackgroundLayers } from './cssColor';
import type { Rgba } from './theme';

describe('readBackgroundLayers', () => {
  it('walks from the start node’s element up to <html>, parsing each background', () => {
    const { document } = parseHTML(
      '<!doctype html><html id="h"><body id="b"><main id="m"><p id="p">some <em id="e">text</em></p></main></body></html>',
    );
    const text = document.getElementById('e')!.firstChild!;
    const seen: string[] = [];
    const layers = readBackgroundLayers(
      text as unknown as Node,
      (css) => (css === 'bad' ? null : ({ r: Number(css.slice(1)), g: 0, b: 0, a: 1 } as Rgba)),
      (el) => {
        seen.push(el.id);
        return el.id === 'p' ? 'bad' : `#${seen.length}`;
      },
    );
    expect(seen).toEqual(['e', 'p', 'm', 'b', 'h']);
    expect(layers.map((l) => l.r)).toEqual([1, 3, 4, 5]); // 'p' could not be parsed: left out
  });

  it('starts at the element itself when given one', () => {
    const { document } = parseHTML('<!doctype html><html><body><div id="d"></div></body></html>');
    const seen: string[] = [];
    readBackgroundLayers(
      document.getElementById('d') as unknown as Node,
      () => null,
      (el) => {
        seen.push(el.tagName.toLowerCase());
        return '';
      },
    );
    expect(seen).toEqual(['div', 'body', 'html']);
  });
});
