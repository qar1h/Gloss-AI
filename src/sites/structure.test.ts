import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { elementShape, unreadRowsLog } from './structure';

const el = (html: string): Element => parseHTML(`<!doctype html><html><body>${html}</body></html>`).document.body.firstElementChild as unknown as Element;

describe('elementShape: what an element is, by structure only', () => {
  it('gives the tag and the attribute NAMES, sorted, never their values or the text', () => {
    const shape = elementShape(el('<div id="secret-id" data-index="7" class="row x">Secret text</div>'));
    expect(shape).toBe('div[class data-index id]');
    expect(shape).not.toMatch(/secret|row|7/i);
  });

  it('an element with no attributes is just its tag', () => {
    expect(elementShape(el('<elicitations></elicitations>'))).toBe('elicitations');
  });
});

describe('unreadRowsLog: the debug line is readable without expanding anything', () => {
  it('one entry per line under the label (live: Chrome showed only "Array(1)")', () => {
    expect(unreadRowsLog(['turn ab: unfamiliar x', 'turn cd (more than one answer)'])).toBe(
      '[highlight-explainer] rows or parts not fully read (structure only, never text):\n  turn ab: unfamiliar x\n  turn cd (more than one answer)',
    );
  });
});
