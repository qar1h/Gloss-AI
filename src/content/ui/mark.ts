// The Gloss mark (v12, plan section 13): the logo's speech bubble with its highlighted line, without
// the tile behind it. Path data is copied from public/icon/gloss.svg (a test checks it still is).
// It paints only with `currentColor`, so it takes the colour of whatever it sits in and the theme
// needs no second set of colours for it. Built with DOM calls, never innerHTML.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The logo's content spans x 13.5 to 114.5 and y 21.5 to 110.5 (bubble plus stroke); this square is centred on it. */
const VIEW_BOX = '10 12 108 108';

function shape(tag: string, attributes: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag) as SVGElement;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

/** The mark as an `<svg>` of `size` by `size` pixels. The caller marks it decorative where it is. */
export function glossMark(size: number): SVGElement {
  const svg = shape('svg', { viewBox: VIEW_BOX, width: String(size), height: String(size) });
  svg.append(
    // The bubble.
    shape('path', {
      d: 'M30 26 H98 A12 12 0 0 1 110 38 V78 A12 12 0 0 1 98 90 H58 L38 106 V90 H30 A12 12 0 0 1 18 78 V38 A12 12 0 0 1 30 26Z',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '9',
      'stroke-linejoin': 'round',
    }),
    // The highlight bar, then the highlighted line, then a second, fainter line.
    shape('rect', { x: '34', y: '44', width: '60', height: '18', rx: '5', fill: 'currentColor', opacity: '0.32' }),
    shape('rect', { x: '38', y: '48', width: '44', height: '10', rx: '5', fill: 'currentColor' }),
    shape('rect', { x: '38', y: '68', width: '34', height: '8', rx: '4', fill: 'currentColor', opacity: '0.55' }),
  );
  return svg;
}
