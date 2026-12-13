// The popup's context line (v12, plan section 12, spec pick b): a short line, and the full text the
// ⓘ shows, which is exactly the v5/v10 note.

import { describe, expect, it } from 'vitest';
import { CHANGED_EARLIER_NOTE as CHATGPT_CHANGED } from '@/sites/chatgpt';
import { CHANGED_EARLIER_NOTE as GEMINI_APP_CHANGED } from '@/sites/geminiApp';
import type { Coverage, PromptReport, ThreadReport } from '@/context/types';
import { footerLine } from './footerLine';

function makeReport(overrides: Partial<PromptReport> = {}): PromptReport {
  return {
    mode: 'retrieval',
    modeReason: 'over the threshold',
    budgetTokens: 6000,
    thresholdTokens: 6000,
    maxChunks: 8,
    totalEstTokens: 4200,
    fixedEstTokens: 1500,
    excerptCount: 8,
    excerptBlockCount: 8,
    includedChunkIds: [],
    candidates: [],
    sections: [],
    trimmed: [],
    warnings: [],
    retrievalNote: null,
    excludedMessageIds: ['12', '11'],
    excludedChunkCount: 4,
    demotedRecent: [],
    questionState: 'found',
    recentShortfall: null,
    orderNote: null,
    simplicityLevel: 0,
    levelExtraTokens: 0,
    thread: null,
    ...overrides,
  };
}

function makeThread(dropped: number): ThreadReport {
  return {
    followUpNumber: dropped + 2,
    budgetTokens: 3000,
    explanationEstTokens: 200,
    includedExchanges: [dropped + 1],
    droppedExchanges: Array.from({ length: dropped }, (_, i) => ({ number: i + 1, estTokens: 900 })),
    usedEstTokens: 2900,
    questionEstTokens: 20,
  };
}

const unknownLength: Coverage = { indexedMessages: 62, totalMessages: null };
const keywordOnly = { queryEmbedded: false, keywordTerms: ['ratio'], chunkCount: 40, embeddedCount: 10, embeddingHits: 0, keywordHits: 0 };
const CATCHING_UP =
  'the chat index is still catching up (20 messages on the page are not searchable yet; 2 are indexed in an older version)';
// As the ChatGPT and Gemini app adapters write them (sites/chatgpt.ts, sites/geminiApp.ts).
const DETACHED = "this part of the chat isn't connected to the part indexed so far (you jumped here), so only nearby messages were used";
const PARTIAL_CODE = 'code in this message is only partly on the page (or not drawn yet), so only the part you can see was read';
const STOPPED = 'this answer was stopped before it finished';

/**
 * A ChatGPT click after an edit earlier on this page, in a window not connected to the index: the
 * adapter's note is both, the page-wide one first; retrieval is switched off, so gather's
 * retrievalNote is that same note and nothing was retrieved (gather.ts).
 */
function chatgptDetachedAfterEdit(): PromptReport {
  const note = `${CHATGPT_CHANGED}; ${DETACHED}`;
  return makeReport({
    mode: 'full',
    excerptCount: 0,
    excerptBlockCount: 0,
    retrievalNote: note,
    orderNote: note,
    orderNotePageWide: CHATGPT_CHANGED,
  });
}

describe('footerLine', () => {
  it("the full text equals today's note exactly", () => {
    // Written out, not recomputed (review M2): these are the v5/v10 popup notes, word for word.
    expect(footerLine(makeReport(), unknownLength, null).full).toBe('8 excerpts from elsewhere in the chat · 62 messages indexed');
    expect(footerLine(makeReport({ mode: 'full' }), { indexedMessages: 6, totalMessages: 40 }, null).full).toBe(
      'Whole indexed chat included · 6 of ~40 messages indexed · older messages not loaded',
    );
    expect(footerLine(makeReport({ orderNote: CATCHING_UP }), unknownLength, null).full).toBe(
      'The chat index is still catching up (20 messages on the page are not searchable yet; 2 are indexed in an older version) · 8 excerpts from elsewhere in the chat · 62 messages indexed',
    );
    expect(footerLine(chatgptDetachedAfterEdit(), unknownLength, null).full).toBe(
      "This chat changed earlier on this page (for example an edit, or the page reordered it), so the index was rebuilt from what is on screen; this part of the chat isn't connected to the part indexed so far (you jumped here), so only nearby messages were used · retrieval unavailable, nearby messages only · 62 messages indexed",
    );
    expect(footerLine(makeReport(), unknownLength, makeThread(2)).full).toBe(
      '8 excerpts from elsewhere in the chat · 62 messages indexed · 2 earlier follow-ups left out to fit the thread budget',
    );
    expect(footerLine(makeReport(), unknownLength, makeThread(0)).full).toBe('8 excerpts from elsewhere in the chat · 62 messages indexed');
    expect(
      footerLine(makeReport({ questionState: 'not-loaded', recentShortfall: { wanted: 2, found: 1 } }), { indexedMessages: 20, totalMessages: 20 }, null)
        .full,
    ).toBe(
      "8 excerpts from elsewhere in the chat · the question that produced this message isn't loaded · only 1 of 2 nearby messages found, earlier ones may not be loaded · 20 of ~20 messages indexed",
    );
  });

  it('with no warning, the short line is "N excerpts · M messages indexed" (counting <excerpt> blocks), and nothing more', () => {
    expect(footerLine(makeReport(), unknownLength, null)).toMatchObject({ short: '8 excerpts · 62 messages indexed', more: 0 });
    expect(footerLine(makeReport({ excerptCount: 2, excerptBlockCount: 1 }), { indexedMessages: 1, totalMessages: 30 }, null).short).toBe(
      '1 excerpt · 1 message indexed',
    );
    expect(footerLine(makeReport({ excerptCount: 0, excerptBlockCount: 0 }), unknownLength, null).short).toBe('No excerpts · 62 messages indexed');
    // A follow-up whose prompt left nothing out has no warning either.
    expect(footerLine(makeReport(), unknownLength, makeThread(0))).toMatchObject({ short: '8 excerpts · 62 messages indexed', more: 0 });
  });

  it('with no warning in full mode, the short line is "Whole chat · N messages indexed"', () => {
    expect(footerLine(makeReport({ mode: 'full' }), { indexedMessages: 6, totalMessages: null }, null)).toMatchObject({
      short: 'Whole chat · 6 messages indexed',
      more: 0,
    });
  });

  it('ChatGPT: after an edit, a detached window shows "only nearby messages were used" first, then +1 more', () => {
    const report = chatgptDetachedAfterEdit();
    const line = footerLine(report, unknownLength, null);
    expect(line.short).toBe(`${DETACHED.charAt(0).toUpperCase()}${DETACHED.slice(1)}`);
    // The page-wide note is the one more; "retrieval unavailable" says the same as the detached note
    // (retrieval was switched off by that very note), so it is not counted twice.
    expect(line.more).toBe(1);
    expect(line.full).toBe(describeTodayChatgpt());
  });

  it('ChatGPT: after an edit, the code-partly-on-page note and gather notes come before the page-wide note', () => {
    const report = makeReport({
      orderNote: `${CHATGPT_CHANGED}; ${PARTIAL_CODE}; ${CATCHING_UP}`,
      orderNotePageWide: CHATGPT_CHANGED,
    });
    const line = footerLine(report, unknownLength, null);
    expect(line.short).toMatch(/^Code in this message is only partly on the page/);
    expect(line.more).toBe(2);
    // Alone, the page-wide note is still shown: it is a warning, just the last one.
    expect(footerLine(makeReport({ orderNote: CHATGPT_CHANGED, orderNotePageWide: CHATGPT_CHANGED }), unknownLength, null)).toMatchObject({
      short: `${CHATGPT_CHANGED.charAt(0).toUpperCase()}${CHATGPT_CHANGED.slice(1)}`,
      more: 0,
    });
  });

  it('the Gemini app: a conflict note and a stopped answer show the stopped note, then +1 more', () => {
    const report = makeReport({ orderNote: `${GEMINI_APP_CHANGED}; ${STOPPED}`, orderNotePageWide: GEMINI_APP_CHANGED });
    expect(footerLine(report, unknownLength, null)).toMatchObject({ short: 'This answer was stopped before it finished', more: 1 });
  });

  it('a page-wide note also goes after a failed search and follow-ups left out', () => {
    const failed = makeReport({
      excerptCount: 0,
      excerptBlockCount: 0,
      retrievalNote: 'could not read the chat index (boom)',
      orderNote: CHATGPT_CHANGED,
      orderNotePageWide: CHATGPT_CHANGED,
    });
    expect(footerLine(failed, unknownLength, null)).toMatchObject({ short: 'Retrieval unavailable, nearby messages only', more: 1 });
    const dropped = makeReport({ orderNote: CHATGPT_CHANGED, orderNotePageWide: CHATGPT_CHANGED });
    expect(footerLine(dropped, unknownLength, makeThread(2))).toMatchObject({
      short: '2 earlier follow-ups left out to fit the thread budget',
      more: 1,
    });
  });

  it("a question that isn't loaded, or has no readable text, is a warning on the short line", () => {
    expect(footerLine(makeReport({ questionState: 'not-loaded' }), unknownLength, null)).toMatchObject({
      short: "The question that produced this message isn't loaded",
      more: 0,
    });
    expect(footerLine(makeReport({ questionState: 'empty' }), unknownLength, null)).toMatchObject({
      short: 'The question message has no readable text',
      more: 0,
    });
  });

  it('the shortfall, keyword-only, limited-search and chat-length caveats are behind ⓘ only, never warnings', () => {
    const cases: [PromptReport, Coverage][] = [
      [makeReport({ recentShortfall: { wanted: 2, found: 1 } }), unknownLength],
      [makeReport({ search: { ...keywordOnly, keywordHits: 5 }, excerptCount: 3, excerptBlockCount: 3, retrievalNote: 'query embedding unavailable (timed out) — keyword search only' }), unknownLength],
      [makeReport({ excerptCount: 3, excerptBlockCount: 3, retrievalNote: 'retrieval failed (x)' }), unknownLength],
      [makeReport(), { indexedMessages: 20, totalMessages: 400 }],
    ];
    const [shortfall, keyword, limited, length] = cases.map(([report, coverage]) => footerLine(report, coverage, null));
    expect(shortfall).toMatchObject({ short: '8 excerpts · 62 messages indexed', more: 0 });
    expect(keyword).toMatchObject({ short: '3 excerpts · 62 messages indexed', more: 0 });
    expect(limited).toMatchObject({ short: '3 excerpts · 62 messages indexed', more: 0 });
    expect(length).toMatchObject({ short: '8 excerpts · 20 messages indexed', more: 0 });
    // ... and each is still in the full text.
    expect(shortfall!.full).toContain('only 1 of 2 nearby messages found');
    expect(keyword!.full).toContain('(keyword search only)');
    expect(limited!.full).toContain('(limited search)');
    expect(length!.full).toContain('20 of ~400 messages indexed · older messages not loaded');
  });

  it('+N more counts every further warning: +2 with three, none with one', () => {
    const three = makeReport({ orderNote: CATCHING_UP, questionState: 'empty' });
    expect(footerLine(three, unknownLength, makeThread(1))).toMatchObject({
      short: 'The chat index is still catching up (20 messages on the page are not searchable yet; 2 are indexed in an older version)',
      more: 2,
    });
    expect(footerLine(makeReport({ orderNote: CATCHING_UP }), unknownLength, null).more).toBe(0);
  });

  it('a note is never cut inside its brackets; "; "-joined notes count one each', () => {
    const line = footerLine(makeReport({ orderNote: `the chat changed while this explanation was being prepared, so only nearby messages were used; ${CATCHING_UP}` }), unknownLength, null);
    expect(line.short).toBe('The chat changed while this explanation was being prepared, so only nearby messages were used');
    expect(line.more).toBe(1);
  });

  it('a failed search is a warning: the short line never claims the whole chat or excerpts it did not send', () => {
    // v5 review: an unreadable index must not read as a healthy "whole chat".
    expect(
      footerLine(makeReport({ mode: 'full', excerptCount: 0, excerptBlockCount: 0, retrievalNote: 'could not read the chat index (boom)' }), unknownLength, null)
        .short,
    ).toBe('Retrieval unavailable, nearby messages only');
    expect(footerLine(makeReport({ search: keywordOnly, excerptCount: 0, excerptBlockCount: 0, retrievalNote: 'x' }), unknownLength, null).short).toBe(
      'Search by meaning unavailable; keyword search found no matches elsewhere in the chat',
    );
  });
});

/** Today's note for chatgptDetachedAfterEdit(), written out. */
function describeTodayChatgpt(): string {
  return "This chat changed earlier on this page (for example an edit, or the page reordered it), so the index was rebuilt from what is on screen; this part of the chat isn't connected to the part indexed so far (you jumped here), so only nearby messages were used · retrieval unavailable, nearby messages only · 62 messages indexed";
}
