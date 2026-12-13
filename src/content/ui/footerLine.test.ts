// The popup's context line (v12, plan section 12, spec pick b): a short line, and the full text the
// ⓘ shows, which is exactly the v5/v10 note.

import { describe, expect, it } from 'vitest';
import { describeCoveragePopup, describeThreadPopup } from '@/context/report';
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

/** Every kind of note today's popup line can carry, alone and together. */
const CASES: { name: string; report: PromptReport; coverage: Coverage; thread: ThreadReport | null }[] = [
  { name: 'retrieval', report: makeReport(), coverage: unknownLength, thread: null },
  { name: 'one block', report: makeReport({ excerptCount: 2, excerptBlockCount: 1 }), coverage: unknownLength, thread: null },
  { name: 'no excerpts', report: makeReport({ excerptCount: 0, excerptBlockCount: 0 }), coverage: unknownLength, thread: null },
  { name: 'whole chat', report: makeReport({ mode: 'full', excerptCount: 5, excerptBlockCount: 4 }), coverage: { indexedMessages: 6, totalMessages: null }, thread: null },
  { name: 'whole chat, length known', report: makeReport({ mode: 'full' }), coverage: { indexedMessages: 6, totalMessages: 40 }, thread: null },
  { name: 'index unreadable in full mode', report: makeReport({ mode: 'full', excerptCount: 0, excerptBlockCount: 0, retrievalNote: 'could not read the chat index (boom)' }), coverage: { indexedMessages: 0, totalMessages: null }, thread: null },
  { name: 'keyword only, nothing found', report: makeReport({ search: keywordOnly, excerptCount: 0, excerptBlockCount: 0, retrievalNote: 'x' }), coverage: unknownLength, thread: null },
  { name: 'keyword only, excerpts', report: makeReport({ search: { ...keywordOnly, keywordHits: 5 }, excerptCount: 3, excerptBlockCount: 3, retrievalNote: 'x' }), coverage: unknownLength, thread: null },
  { name: 'question not loaded', report: makeReport({ questionState: 'not-loaded' }), coverage: unknownLength, thread: null },
  { name: 'shortfall', report: makeReport({ recentShortfall: { wanted: 2, found: 1 } }), coverage: { indexedMessages: 20, totalMessages: 20 }, thread: null },
  { name: 'order note', report: makeReport({ orderNote: 'code in this message is only partly on the page' }), coverage: unknownLength, thread: null },
  { name: 'two notes', report: makeReport({ orderNote: `the chat changed earlier on this page, so the index was rebuilt; ${CATCHING_UP}` }), coverage: unknownLength, thread: null },
  { name: 'catching up', report: makeReport({ orderNote: CATCHING_UP }), coverage: unknownLength, thread: null },
  { name: 'follow-ups left out', report: makeReport(), coverage: unknownLength, thread: makeThread(2) },
  { name: 'follow-up, none left out', report: makeReport(), coverage: unknownLength, thread: makeThread(0) },
  { name: 'note and follow-ups left out', report: makeReport({ orderNote: CATCHING_UP }), coverage: unknownLength, thread: makeThread(1) },
];

describe('footerLine', () => {
  it("the full text equals today's note exactly", () => {
    for (const c of CASES) {
      const today = describeThreadPopup(describeCoveragePopup(c.report, c.coverage), c.thread);
      expect(footerLine(c.report, c.coverage, c.thread).full, c.name).toBe(today);
    }
  });

  it('with no note, the short line is "N excerpts · M messages indexed" (counting <excerpt> blocks)', () => {
    expect(footerLine(makeReport(), unknownLength, null).short).toBe('8 excerpts · 62 messages indexed');
    expect(footerLine(makeReport({ excerptCount: 2, excerptBlockCount: 1 }), { indexedMessages: 1, totalMessages: 30 }, null).short).toBe(
      '1 excerpt · 1 message indexed',
    );
    expect(footerLine(makeReport({ excerptCount: 0, excerptBlockCount: 0 }), unknownLength, null).short).toBe('No excerpts · 62 messages indexed');
    // A follow-up whose prompt left nothing out has no note either.
    expect(footerLine(makeReport(), unknownLength, makeThread(0)).short).toBe('8 excerpts · 62 messages indexed');
  });

  it('with no note in full mode, the short line is "Whole chat · N messages indexed"', () => {
    expect(footerLine(makeReport({ mode: 'full' }), { indexedMessages: 6, totalMessages: null }, null).short).toBe(
      'Whole chat · 6 messages indexed',
    );
  });

  it('a note is the short line: the first one, cut at its own end, never inside its brackets', () => {
    expect(footerLine(makeReport({ orderNote: CATCHING_UP }), unknownLength, null).short).toBe(
      'The chat index is still catching up (20 messages on the page are not searchable yet; 2 are indexed in an older version)',
    );
    expect(
      footerLine(makeReport({ orderNote: `the chat changed earlier on this page, so the index was rebuilt; ${CATCHING_UP}` }), unknownLength, null).short,
    ).toBe('The chat changed earlier on this page, so the index was rebuilt');
    expect(
      footerLine(makeReport({ orderNote: 'search is still warming up (30 of 40 chunks not embedded yet), some matches may be missed' }), unknownLength, null)
        .short,
    ).toBe('Search is still warming up (30 of 40 chunks not embedded yet), some matches may be missed');
  });

  it('follow-ups left out are a note, after any page note', () => {
    expect(footerLine(makeReport(), unknownLength, makeThread(2)).short).toBe('2 earlier follow-ups left out to fit the thread budget');
    expect(footerLine(makeReport({ orderNote: CATCHING_UP }), unknownLength, makeThread(1)).short).toMatch(/^The chat index is still catching up/);
  });

  it('a failed search is a note: the short line never claims the whole chat or excerpts it did not send', () => {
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
