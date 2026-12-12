// whyNotExplainable decides what the user is told when an Explain click finds nothing it can read.
// Silently doing nothing is the wrong behaviour: the click must always end in either an explanation
// or a plain sentence saying why not.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  message: null as unknown,
  reason: undefined as undefined | (() => string | null),
  formula: undefined as undefined | (() => string | null),
}));

vi.mock('@/sites', () => ({
  requireAdapter: () => ({
    getMessageForNode: () => state.message,
    ...(state.reason ? { explainBlockedReason: state.reason } : {}),
    ...(state.formula ? { getFormulaHighlight: state.formula } : {}),
    getUserQuestionFor: () => ({ message: null, status: 'none' }),
    getRecentMessages: () => ({ messages: [], endsAtGap: false }),
    getMessageContent: () => 'message text',
    getParagraphAround: () => 'paragraph text',
  }),
}));

import { readRawFocal, whyNotExplainable } from './readFocal';

const range = { startContainer: {} } as unknown as Range;

beforeEach(() => {
  state.message = null;
  state.reason = undefined;
  state.formula = undefined;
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
