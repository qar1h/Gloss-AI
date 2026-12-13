// The Gloss mark (v12, plan section 13): the logo's bubble and highlighted line without its tile.

import { beforeAll, describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { glossMark } from './mark';

beforeAll(() => {
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  (globalThis as unknown as Record<string, unknown>).document = document;
});

const all = (svg: Element) => [...svg.querySelectorAll('*')];

describe('glossMark', () => {
  it('the mark has no tile', () => {
    const svg = glossMark(16);
    expect(svg.tagName.toLowerCase()).toBe('svg');
    // The logo's tile is the one rect that covers the whole 128 x 128 viewBox.
    for (const rect of svg.querySelectorAll('rect')) {
      expect(Number(rect.getAttribute('width'))).toBeLessThan(128);
      expect(rect.getAttribute('rx')).not.toBe('28');
    }
    expect(svg.querySelectorAll('path')).toHaveLength(1); // the bubble
    expect(svg.querySelectorAll('rect')).toHaveLength(3); // bar, line, second line
  });

  it('draws the logo with the bar at 0.32 and the second line at 0.55', () => {
    const svg = glossMark(16);
    const opacities = [...svg.querySelectorAll('rect')].map((r) => r.getAttribute('opacity'));
    expect(opacities).toEqual(['0.32', null, '0.55']);
  });

  it('its path and rects are the logo shapes from public/icon/gloss.svg', () => {
    const logo = readFileSync(fileURLToPath(new URL('../../../public/icon/gloss.svg', import.meta.url)), 'utf8');
    const svg = glossMark(16);
    expect(logo).toContain(`d="${svg.querySelector('path')!.getAttribute('d')}"`);
    for (const rect of svg.querySelectorAll('rect')) {
      for (const name of ['x', 'y', 'width', 'height', 'rx']) {
        expect(logo, `${name}="${rect.getAttribute(name)}"`).toContain(`${name}="${rect.getAttribute(name)}"`);
      }
    }
  });

  it('fills and strokes are currentColor or none', () => {
    const svg = glossMark(16);
    const paints = all(svg).flatMap((e) => ['fill', 'stroke'].map((a) => [e.tagName, a, e.getAttribute(a)] as const));
    for (const [tag, attr, value] of paints) {
      if (value !== null) expect(['currentColor', 'none'], `${tag} ${attr}`).toContain(value);
    }
    // Every shape paints with something: the path strokes, the rects fill.
    expect(svg.querySelector('path')!.getAttribute('stroke')).toBe('currentColor');
    expect(svg.querySelector('path')!.getAttribute('fill')).toBe('none');
    for (const rect of svg.querySelectorAll('rect')) expect(rect.getAttribute('fill')).toBe('currentColor');
  });

  it('it takes the colour of its parent: no colour of its own anywhere', () => {
    const svg = glossMark(16);
    for (const e of [svg, ...all(svg)]) {
      expect(e.getAttribute('style')).toBeNull();
      expect(e.getAttribute('color')).toBeNull();
      for (const { name, value } of [...e.attributes]) expect(value, name).not.toMatch(/#|rgb|hsl/i);
    }
  });

  it('is sized by the argument and scales from one viewBox', () => {
    const small = glossMark(16);
    const big = glossMark(32);
    expect(small.getAttribute('width')).toBe('16');
    expect(small.getAttribute('height')).toBe('16');
    expect(big.getAttribute('width')).toBe('32');
    expect(big.getAttribute('height')).toBe('32');
    expect(small.getAttribute('viewBox')).toBe(big.getAttribute('viewBox'));
    expect(small.namespaceURI).toBe('http://www.w3.org/2000/svg');
  });
});
