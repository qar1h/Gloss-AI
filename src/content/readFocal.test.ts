// whyNotExplainable decides what the user is told when an Explain click finds nothing it can read.
// Silently doing nothing is the wrong behaviour: the click must always end in either an explanation
// or a plain sentence saying why not.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  message: null as unknown,
  reason: undefined as undefined | (() => string | null),
  formula: undefined as undefined | ((r?: unknown) => string | null),
  adjust: undefined as undefined | ((r: unknown) => unknown),
  selectionText: undefined as undefined | ((r: unknown) => string | null),
  seen: [] as unknown[],
}));

vi.mock('@/sites', () => ({
  requireAdapter: () => ({
    getMessageForNode: (node: unknown) => {
      state.seen.push(node);
      return state.message;
    },
    ...(state.adjust ? { adjustSelection: state.adjust } : {}),
    ...(state.reason ? { explainBlockedReason: state.reason } : {}),
    ...(state.formula ? { getFormulaHighlight: state.formula } : {}),
    ...(state.selectionText ? { getSelectionText: state.selectionText } : {}),
    getUserQuestionFor: () => ({ message: null, status: 'none' }),
    getRecentMessages: () => ({ messages: [], endsAtGap: false }),
    getMessageContent: () => 'message text',
    getParagraphAround: () => 'paragraph text',
  }),
}));

import { quoteForReason, readFocalAtClick, readRawFocal, whyNotExplainable } from './readFocal';

const range = { startContainer: {} } as unknown as Range;

beforeEach(() => {
  state.message = null;
  state.reason = undefined;
  state.formula = undefined;
  state.adjust = undefined;
  state.selectionText = undefined;
  state.seen = [];
});

describe('whyNotExplainable', () => {
  it('uses the site\'s own reason when the selection is not in a message it can read', () => {
    state.reason = () => 'I can\'t read this part of the chat (an unfamiliar message layout).';
    expect(whyNotExplainable(range)).toBe('I can\'t read this part of the chat (an unfamiliar message layout).');
  });

  it('says nothing for a site that gives no reason (claude.ai keeps its behaviour)', () => {
    expect(whyNotExplainable(range)).toBeNull();
    state.reason = () => null;
    expect(whyNotExplainable(range)).toBeNull();
  });

  it('says so when the message was found but refused (its position looks wrong), instead of the site\'s reason', () => {
    state.message = { id: 'x', role: 'assistant', element: {} };
    state.reason = () => 'should not be used';
    expect(whyNotExplainable(range)).toMatch(/position on the page looks wrong/);
  });
});

// A selection that is all one formula is sent as that formula's source, not the browser's text of
// its glyphs ("x= 2a −b± …", seen live 2026-12-12). The site decides; readRawFocal only applies it.
describe('readRawFocal: the highlight of a selection that is all one formula', () => {
  const message = { id: '3', role: 'assistant', element: {} };

  it('uses the site\'s formula source when it gives one', () => {
    state.message = message;
    state.formula = () => '$x^2$';
    expect(readRawFocal(range, 'x \n2')?.highlight).toBe('$x^2$');
  });

  it('keeps the selection\'s own text when the site gives none, or has no such hook', () => {
    state.message = message;
    expect(readRawFocal(range, 'plain words')?.highlight).toBe('plain words');
    state.formula = () => null;
    expect(readRawFocal(range, 'plain words')?.highlight).toBe('plain words');
  });
});

// v12 Task 8: the popup opens beside the answer when its margin has room, so the click also hands
// over the message's element, from the same adapter call (no second lookup, no new selector).
describe('readFocalAtClick: the message element for placement', () => {
  it('returns the element of the message the focal was read from, with the same focal', () => {
    const element = { tag: 'the answer' };
    state.message = { id: '3', role: 'assistant', element };
    const read = readFocalAtClick(range, 'words');
    expect(read?.messageElement).toBe(element);
    expect(read?.message).toBe(state.message); // Task 10: its id, to find the highlight again
    expect(read?.raw).toEqual(readRawFocal(range, 'words'));
    expect(state.seen).toHaveLength(2); // one lookup per call
  });

  it('null where readRawFocal is null', () => {
    expect(readFocalAtClick(range, 'words')).toBeNull();
  });
});

// A site may move a selection boundary that only touches a part that is not the answer (claude.ai: a
// source chip). Both the click and the dry run go through these two functions, so both see it.
describe('the site\'s adjustSelection hook', () => {
  const original = { startContainer: { name: 'in the chip' } } as unknown as Range;
  const adjusted = { startContainer: { name: 'after the chip' } } as unknown as Range;

  it('readRawFocal reads the message from the adjusted range, and leaves the given range alone', () => {
    state.message = { id: '3', role: 'assistant', element: {} };
    state.adjust = () => adjusted;
    expect(readRawFocal(original, 'words')).not.toBeNull();
    expect(state.seen).toEqual([adjusted.startContainer]);
    expect((original.startContainer as unknown as { name: string }).name).toBe('in the chip');
  });

  it('the highlight is cleaned from the range the user made, not the adjusted one (a moved boundary left invisible excluded text in it)', () => {
    state.message = { id: '3', role: 'assistant', element: {} };
    state.adjust = () => adjusted;
    const asked: unknown[] = [];
    state.formula = (r) => {
      asked.push(r);
      return 'cleaned';
    };
    expect(readRawFocal(original, 'glyph + words')!.highlight).toBe('cleaned');
    expect(asked).toEqual([original]);
  });

  it('whyNotExplainable asks the site about the adjusted range too', () => {
    state.adjust = () => adjusted;
    state.reason = () => 'a reason';
    whyNotExplainable(original);
    expect(state.seen).toEqual([adjusted.startContainer]);
  });

  it('a site without the hook is read as before', () => {
    state.message = { id: '3', role: 'assistant', element: {} };
    readRawFocal(original, 'words');
    expect(state.seen).toEqual([original.startContainer]);
  });
});

// v12 Task G3 (live check G6): the popup quotes the highlight, so a source's name must not be in the quote
// either. Only a site with the hook changes it; a formula is quoted as the page draws it.
describe('readFocalAtClick: what the popup quotes', () => {
  beforeEach(() => {
    state.message = { id: '3', role: 'assistant', element: {} };
  });

  it('a site without the hook: the selection text, whatever the highlight sent is', () => {
    state.formula = () => '$x$';
    expect(readFocalAtClick(range, 'x x')).toMatchObject({ quote: 'x x', raw: { highlight: '$x$' } });
  });

  it('a site with it: its text, read from the range the user made; null keeps the selection text', () => {
    const asked: unknown[] = [];
    state.adjust = () => ({ startContainer: {} });
    state.selectionText = (r) => {
      asked.push(r);
      return 'words only';
    };
    expect(readFocalAtClick(range, 'wordsSITE only')!.quote).toBe('words only');
    expect(asked).toEqual([range]);
    state.selectionText = () => null;
    expect(readFocalAtClick(range, 'words')!.quote).toBe('words');
  });
});

describe('quoteForReason (the quote of a reason popup)', () => {
  it('is the site\'s cleaned selection text, without what its reader leaves out', () => {
    state.selectionText = () => 'Some words';
    expect(quoteForReason(range, 'Some words Reuters +1')).toBe('Some words');
  });
  it('is the raw text when the site has no cleaning, or it says nothing to clean', () => {
    expect(quoteForReason(range, 'raw')).toBe('raw');
    state.selectionText = () => null;
    expect(quoteForReason(range, 'raw')).toBe('raw');
  });
  it('falls back to the raw text when the cleaning throws: the reason popup must always open', () => {
    state.selectionText = () => {
      throw new Error('boom');
    };
    expect(quoteForReason(range, 'raw')).toBe('raw');
  });
});
