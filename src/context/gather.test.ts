// prepareExplainPrompt is the I/O layer between the chat index and the pure assembler. Its storage,
// embedder and site dependencies are mocked here so the ORDER of events can be controlled: what
// matters is what the prompt contains when the chat's numbering changes while it is being built.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeChunk, makeFocal } from './test-helpers';
import type { OrderStatus } from './types';

const state = vi.hoisted(() => ({
  currentGeneration: 'g1' as string | null,
  chunks: [] as unknown[],
  fused: [] as unknown[],
  ensureCalls: [] as (string | null | undefined)[],
  readCalls: 0,
  onEmbed: null as null | (() => void),
  onRead: null as null | (() => void),
  onSearch: null as null | (() => void),
  /** Message records; null = one per message that has chunks (the index agrees with itself). */
  records: null as null | { messageId: string; position: number; chunkIds: string[]; textHash?: string }[],
  /** The page's messages: what the user sees. `text` defaults to `text-<id>`. */
  page: [] as { id: string; streaming?: boolean; text?: string }[],
  searched: { chunkCount: 0, embeddedCount: 0, queryTerms: [] as string[], embeddingList: [] as unknown[], bm25List: [] as unknown[] },
  passRequests: 0,
  embedPriorities: [] as (string | undefined)[],
  /** The adapter's fixed reader markers (readerMarkers), and what the search was given. */
  markers: [] as string[],
  embedded: [] as string[][],
  searchQueries: [] as string[],
}));

function recordsOf(chunks: { messageId: string; id: string }[]) {
  const byMessage = new Map<string, string[]>();
  for (const c of chunks) byMessage.set(c.messageId, [...(byMessage.get(c.messageId) ?? []), c.id]);
  return [...byMessage].map(([messageId, chunkIds]) => ({
    messageId,
    position: Number(messageId),
    chunkIds,
    textHash: `hash:text-${messageId}`, // indexed from the text the page still shows
  }));
}

vi.mock('@/sites', () => ({
  getAdapter: () => ({
    getIndexGeneration: () => state.currentGeneration,
    getAllMessages: () => state.page.map((m) => ({ id: m.id, role: 'assistant', element: m })),
    isStreaming: (el: { streaming?: boolean }) => el.streaming === true,
    getMessageText: (el: { id: string; text?: string }) => el.text ?? `text-${el.id}`,
    getChatLength: () => null,
    readerMarkers: state.markers,
  }),
}));
vi.mock('@/rag/hash', () => ({ hashText: async (text: string) => `hash:${text}` }));
vi.mock('@/rag/store', () => ({
  getIndexSnapshot: async () => {
    state.readCalls++;
    state.onRead?.();
    return { records: state.records ?? recordsOf(state.chunks as never), chunks: state.chunks };
  },
  getAllEmbeddings: async () => [],
}));
vi.mock('@/rag/indexRequests', () => ({ requestIndexPass: () => void state.passRequests++ }));
vi.mock('@/rag/generation', () => ({
  ensureIndexGeneration: async (_conversationId: string, generation: string | null | undefined) => {
    state.ensureCalls.push(generation);
  },
}));
vi.mock('@/rag/embedder', () => ({
  embedTexts: async (texts: string[], priority?: string) => {
    state.embedPriorities.push(priority);
    state.embedded.push(texts);
    state.onEmbed?.();
    return [[1, 0]];
  },
}));
vi.mock('@/rag/hybrid', async () => {
  const actual = await vi.importActual<typeof import('@/rag/hybrid')>('@/rag/hybrid');
  return {
    ...actual,
    hybridSearch: async (_conversationId: string, _vector: unknown, query: string) => {
      state.searchQueries.push(query);
      state.onSearch?.();
      return { fused: state.fused, ...state.searched };
    },
  };
});

import { prepareExplainPrompt } from './gather';

const settings = { promptBudgetTokens: 6000, fullChatThresholdTokens: 6000, retrievalK: 8 } as never;
const EXCERPT = 'EXCERPT-FROM-THE-INDEX-xyz';

function ordered(generation: string | null, note: string | null = null): OrderStatus {
  return { retrieval: 'ok', note, indexGeneration: generation };
}

function indexOneChunk() {
  const chunk = makeChunk('3', 0, EXCERPT);
  state.chunks = [chunk];
  state.fused = [{ chunk, embeddingRank: 1, bm25Rank: 1 }];
}

beforeEach(() => {
  state.currentGeneration = 'g1';
  state.chunks = [];
  state.fused = [];
  state.ensureCalls = [];
  state.readCalls = 0;
  state.onEmbed = null;
  state.onRead = null;
  state.onSearch = null;
  state.records = null;
  state.page = [];
  state.searched = { chunkCount: 1, embeddedCount: 1, queryTerms: [], embeddingList: [{}], bm25List: [{}] };
  state.passRequests = 0;
  state.embedPriorities = [];
  state.markers = [];
  state.embedded = [];
  state.searchQueries = [];
  indexOneChunk();
});

// Live check B8: tab 1 explained while its index was being rebuilt (another tab had deleted it). The
// footer said "62 messages indexed" (read at the END of the click, after the rebuild caught up) while
// the search had run on far fewer chunks, and nothing said so. A mismatch must be visible.
describe('prepareExplainPrompt: the footer and the search agree, and a gap is visible', () => {
  it('counts the footer from the snapshot read at the start, not a later read', async () => {
    state.onSearch = () => {
      state.records = [...recordsOf(state.chunks as never), { messageId: '9', position: 9, chunkIds: ['x'] }];
    };
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.coverage.indexedMessages).toBe(1);
  });

  it('warns, notes and asks for an index pass when messages on the page are not indexed', async () => {
    state.page = [{ id: '3' }, { id: '5' }, { id: '7' }, { id: '12' }];
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    const report = prepared.assembled.report;
    expect(report.warnings.join('\n')).toContain('the index is behind the page: 2 of 3 messages on the page are not indexed yet (5, 7)');
    expect(report.orderNote).toMatch(/the chat index is still catching up \(2 messages on the page are not searchable yet\)/);
    expect(state.passRequests).toBe(1);
  });

  it('says nothing when the page and the index agree, and ignores a message still being written', async () => {
    state.page = [{ id: '3' }, { id: '12' }, { id: '14', streaming: true }];
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.report.warnings.join('\n')).not.toContain('behind the page');
    expect(prepared.assembled.report.orderNote).toBeNull();
    expect(state.passRequests).toBe(0);
  });

  it('does not compare the page with the index when reading the page renumbered the chat', async () => {
    state.page = [{ id: '5' }];
    const focal = makeFocal({ orderStatus: ordered('g1') });
    const adapterRead = state.page;
    state.page = new Proxy(adapterRead, {
      get(target, prop, receiver) {
        if (prop === 'map') state.currentGeneration = 'g2'; // getAllMessages() placed the turns anew
        return Reflect.get(target, prop, receiver);
      },
    });
    const prepared = await prepareExplainPrompt('chat', focal, settings);
    expect(prepared.assembled.report.warnings.join('\n')).not.toContain('behind the page');
    expect(prepared.assembled.report.orderNote).toMatch(/changed while this explanation was being prepared/);
    expect(state.passRequests).toBe(0);
  });

  it('warns when searched chunks have no embedding yet (keyword search only for them)', async () => {
    state.searched = { ...state.searched, chunkCount: 10, embeddedCount: 4 };
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.report.warnings.join('\n')).toContain(
      '6 of 10 searchable chunks have no embedding yet, so they could only be found by keyword',
    );
  });

  // Review I1: the WARNING above prints only with the debug toggle on, so a click during the first
  // seconds of a new tab (every record written, most chunks not embedded yet) said "8 excerpts from
  // elsewhere in the chat" with nothing to qualify it. The popup must say it too.
  it('says in the popup when searched chunks have no embedding yet', async () => {
    state.searched = { ...state.searched, chunkCount: 10, embeddedCount: 4 };
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.report.orderNote).toMatch(
      /search is still warming up \(6 of 10 chunks not embedded yet\), some matches may be missed/,
    );
  });

  // Live re-test of B8: the popup note is for a large gap (a new tab, a reload). One fresh answer not
  // embedded yet is normal after every message, and stays a console WARNING only.
  it('keeps a small embedding gap out of the popup (console only)', async () => {
    state.searched = { ...state.searched, chunkCount: 10, embeddedCount: 8 };
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.report.warnings.join(' | ')).toContain('2 of 10 searchable chunks have no embedding yet');
    expect(prepared.assembled.report.orderNote ?? '').not.toMatch(/warming up|not embedded/);
  });

  // Review M4: the check asked only whether a record EXISTS. After an edit on claude.ai (same
  // position, new text) the record holds the old text until the next pass, and search could return it.
  it('treats a message whose text changed since it was indexed as behind', async () => {
    state.page = [{ id: '3', text: 'the edited text' }];
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    const report = prepared.assembled.report;
    expect(report.warnings.join('\n')).toContain('1 of 1 messages on the page changed since they were indexed (3)');
    expect(report.orderNote).toMatch(/the chat index is still catching up \(1 message on the page is indexed in an older version\)/);
    expect(state.passRequests).toBe(1);
  });

  it('names both kinds in one note when messages are missing and changed', async () => {
    state.page = [{ id: '3', text: 'the edited text' }, { id: '5' }];
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.report.orderNote).toMatch(
      /catching up \(1 message on the page is not searchable yet; 1 is indexed in an older version\)/,
    );
    expect(state.passRequests).toBe(1);
  });
});

describe('prepareExplainPrompt: no query embedding (live re-test of B8)', () => {
  it('still runs the keyword search, sends what it found, and reports it as keyword-only', async () => {
    state.onEmbed = () => {
      throw new Error('timed out after 8 s');
    };
    state.fused = [{ chunk: state.chunks[0], embeddingRank: null, bm25Rank: 1 }];
    state.searched = { chunkCount: 5, embeddedCount: 2, queryTerms: ['ratio'], embeddingList: [], bm25List: [{}] } as never;
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.prompt).toContain(EXCERPT);
    expect(prepared.assembled.report.retrievalNote).toMatch(/keyword search only/);
    expect(prepared.assembled.report.search).toEqual({
      queryEmbedded: false,
      keywordTerms: ['ratio'],
      chunkCount: 5,
      embeddedCount: 2,
      embeddingHits: 0,
      keywordHits: 1,
    });
  });
});

describe('prepareExplainPrompt: the normal case', () => {
  it('uses the index when the numbering is the one the focal was read under', async () => {
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.prompt).toContain(EXCERPT);
    expect(prepared.assembled.report.orderNote).toBeNull();
    expect(state.ensureCalls).toEqual(['g1']);
    expect(state.embedPriorities).toEqual(['query']); // ahead of every tab's indexing work
  });

  it('is unchanged for a site with no generations (claude.ai): the index is used and never wiped', async () => {
    state.currentGeneration = 'something-else-entirely';
    const prepared = await prepareExplainPrompt('chat', makeFocal(), settings, { mode: 'retrieval' });
    expect(prepared.assembled.prompt).toContain(EXCERPT);
    expect(state.ensureCalls).toEqual([null]);
  });

  it('does not read the index at all when retrieval is disabled for this window', async () => {
    const focal = makeFocal({ orderStatus: { retrieval: 'disabled', note: 'not connected', indexGeneration: 'g1' } });
    const prepared = await prepareExplainPrompt('chat', focal, settings, { mode: 'retrieval' });
    expect(state.readCalls).toBe(0);
    expect(prepared.assembled.prompt).not.toContain(EXCERPT);
  });
});

describe('prepareExplainPrompt: the chat is renumbered while the prompt is being built (F1)', () => {
  const NOTE = /changed while this explanation was being prepared/;

  it('does not mix numberings when it happens during the query embedding', async () => {
    // The ids in the focal belong to g1. Between the click and the search, a conflict made the
    // adapter renumber the chat (g2) and the indexer rewrote the rows. Whatever the search
    // returns now is numbered under g2 and must not be placed beside g1 ids.
    state.onEmbed = () => {
      state.currentGeneration = 'g2';
    };
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.prompt).not.toContain(EXCERPT);
    expect(prepared.assembled.report.orderNote).toMatch(NOTE);
    expect(prepared.assembled.report.includedChunkIds).toEqual([]);
  });

  it('does not use chunks read just before the renumbering (full-chat mode)', async () => {
    state.onRead = () => {
      state.currentGeneration = 'g2';
    };
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings);
    expect(prepared.assembled.prompt).not.toContain(EXCERPT);
    expect(prepared.assembled.report.orderNote).toMatch(NOTE);
  });

  it('does not use results that arrive after the renumbering, even if the embedding was fine', async () => {
    state.onSearch = () => {
      state.currentGeneration = 'g2';
    };
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(prepared.assembled.prompt).not.toContain(EXCERPT);
    expect(prepared.assembled.report.orderNote).toMatch(NOTE);
  });

  it('never asks the gate to apply a numbering that is already out of date', async () => {
    state.currentGeneration = 'g2'; // the chat was renumbered between reading the page and getting here
    const prepared = await prepareExplainPrompt('chat', makeFocal({ orderStatus: ordered('g1') }), settings, { mode: 'retrieval' });
    expect(state.ensureCalls).toEqual([]); // applying g1 now would wipe the g2 rows the indexer is writing
    expect(state.readCalls).toBe(0);
    expect(prepared.assembled.prompt).not.toContain(EXCERPT);
    expect(prepared.assembled.report.orderNote).toMatch(NOTE);
  });

  it('keeps a note the adapter already supplied, and adds to it', async () => {
    state.onEmbed = () => {
      state.currentGeneration = 'g2';
    };
    const focal = makeFocal({ orderStatus: ordered('g1', 'this chat changed earlier on this page') });
    const prepared = await prepareExplainPrompt('chat', focal, settings, { mode: 'retrieval' });
    expect(prepared.assembled.report.orderNote).toMatch(/changed earlier on this page/);
    expect(prepared.assembled.report.orderNote).toMatch(NOTE);
  });
});

// v12 Task 15 (M-b): a code-gap marker the reader writes into a highlight ("[… code not on the page …]")
// made "code" and "page" query terms, so every chunk holding the partial-code placeholder matched. The
// markers are the reader's notes, not words the user selected: they are left out of the search query
// (keyword and embedding), and the prompt still has them.
describe('prepareExplainPrompt: reader markers stay out of the search query', () => {
  const GAP = '[… code not on the page …]';
  const ABOVE = '[… more code above is not on the page …]';

  it('neither the keyword query nor the embedded query holds a marker; the prompt keeps them', async () => {
    state.markers = [GAP, ABOVE];
    const focal = makeFocal({
      highlight: `def connect():\n${GAP}\n    pool_pre_ping = True`,
      paragraph: `${ABOVE}\ndef connect():\n${GAP}\n    pool_pre_ping = True`,
      orderStatus: ordered('g1'),
    });
    const prepared = await prepareExplainPrompt('chat', focal, settings, { mode: 'retrieval' });
    expect(state.searchQueries).toHaveLength(1);
    expect(state.embedded).toHaveLength(1);
    for (const q of [state.searchQueries[0]!, ...state.embedded[0]!]) {
      expect(q).not.toContain('not on the page');
      expect(q).toContain('def connect():');
      expect(q).toContain('pool_pre_ping = True');
    }
    expect(prepared.assembled.prompt).toContain(GAP);
  });

  it('a site with no markers searches with the highlight as it is', async () => {
    const focal = makeFocal({ highlight: 'plain words', paragraph: 'Some plain words here.', orderStatus: ordered('g1') });
    await prepareExplainPrompt('chat', focal, settings, { mode: 'retrieval' });
    expect(state.searchQueries).toEqual(['plain words']);
  });
});
