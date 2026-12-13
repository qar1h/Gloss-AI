// Reading the page's background colours for the theme (v12, plan section 9). A computed
// background-color can be in any CSS syntax (`rgb(…)`, `hsl(none 0% 100% / 0.05)`, `oklch(…)`,
// `color(srgb …)`, …), so the browser parses it: the colour is painted on a 1 × 1 canvas and read
// back as RGBA. Only ever used to pick light or dark, never for content.
//
// Precision: a canvas stores premultiplied 8-bit pixels, so for a nearly transparent colour the
// r, g, b read back can be several units off (a 5 % layer keeps only about 13 levels per channel).
// Composited, as pickTheme uses it, the error stays within one unit. Opaque colours are exact
// (±1 for colours converted from another space).

import type { Rgba } from './theme';

let context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;

function canvasContext(): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  try {
    const canvas =
      typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
    context = (canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null) ?? null;
  } catch {
    context = null;
  }
  return context;
}

/** `css` as the browser reads it, or null when it is not a colour (or there is no canvas). */
export function parseCssColor(css: string): Rgba | null {
  const ctx = canvasContext();
  if (!ctx) return null;
  // An invalid colour leaves fillStyle unchanged, so try it over two different sentinels: a valid
  // colour equal to one of them still changes the other.
  ctx.fillStyle = '#000000';
  ctx.fillStyle = css;
  const overBlack = ctx.fillStyle;
  ctx.fillStyle = '#ffffff';
  ctx.fillStyle = css;
  if (overBlack === '#000000' && ctx.fillStyle === '#ffffff') return null;

  ctx.globalCompositeOperation = 'copy';
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return { r: r!, g: g!, b: b!, a: a! / 255 };
}

/**
 * The background colour of every element from `node` (or its parent element, for a text node) up
 * to `<html>`, in that order, each parsed; colours that do not parse are left out.
 */
export function readBackgroundLayers(
  node: Node,
  parse: (css: string) => Rgba | null = parseCssColor,
  background: (el: Element) => string = (el) => getComputedStyle(el).backgroundColor,
): Rgba[] {
  const layers: Rgba[] = [];
  let el: Element | null = node.nodeType === 1 ? (node as Element) : node.parentElement;
  while (el) {
    const layer = parse(background(el));
    if (layer) layers.push(layer);
    el = el.parentElement;
  }
  return layers;
}
