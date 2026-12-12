// The indexing pass is the I/O loop that turns the page into stored chunks and vectors. Its storage,
// embedder, settings and site are replaced here by an in-memory store and a controllable adapter, so
// the ORDER of events (a navigation during an await, another tab wiping the rows, the page reusing
// an element) can be set up exactly. Each test uses its own conversation id because the indexer
// keeps some state per conversation for the life of the module.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chunk, EmbeddingRecord, MessageRecord } from './types';

interface FakeMessage {
  id: string;
  role: 'user' | 'assistant';
  element: { text: string };
}

const h = vi.hoisted(() => {
  const db = {
    records: new Map<string, unknown>(),
    chunks: new Map<string, unknown>(),
    embeddings: new Map<string, unknown>(),
    vectorCache: new Map<string, number[]>(),
  };
  const hooks = {
    onSettings: null as null | (() => void),
    onGetRecord: null as null | (() => void),
    onEmbed: null as null | ((texts: string[]) => void),
  };
  const adapterState = {
    conversationId: 'A~1' as string | null,
    messages: [] as unknown[],
    generation: null as string | null,
    isMessageCurrent: undefined as undefined | ((m: unknown) => boolean),
    pageLoadToken: undefined as string | undefined,
  };
  const embedCalls: string[][] = [];
  return { db, hooks, adapterState, embedCalls };
});

vi.mock('@/sites', () => ({
  requireAdapter: () => ({
    getConversationId: () => h.adapterState.conversationId,
    getAllMessages: () => h.adapterState.messages,
    getIndexGeneration: () => h.adapterState.generation,
    isStreaming: () => false,
    getMessageText: (el: { text: string }) => el.text,
    // One paragraph per blank-line-separated part, so a long message can make several chunks.
    getMessageBlocks: (el: { text: string }) => el.text.split('\n\n').map((text) => ({ type: 'paragraph', text })),
    getLastMessagePosition: () => null,
    getUnrecognizedRowIds: () => [],
    getTranscriptRoot: () => null,
    observedAttributes: [],
    ...(h.adapterState.isMessageCurrent ? { isMessageCurrent: h.adapterState.isMessageCurrent } : {}),
    ...(h.adapterState.pageLoadToken ? { pageLoadToken: h.adapterState.pageLoadToken } : {}),
  }),
}));
vi.mock('@/options/storage', () => ({
  getSettings: async () => {
    h.hooks.onSettings?.();
    return { debugEnabled: false, retrievalK: 8 };
  },
}));
vi.mock('./embedder', () => ({
  EMBEDDING_VERSION: 1,
  EMBEDDING_MODEL_ID: 'test-model',
  embedTexts: async (texts: string[]) => {
    h.hooks.onEmbed?.(texts);
    h.embedCalls.push(texts);
    return texts.map(() => [1, 0]);
  },
}));
vi.mock('./store', () => {
  const { db, hooks } = h;
  const byConversation = <T extends { conversationId: string }>(map: Map<string, unknown>, id: string) =>
    [...map.values()].filter((v) => (v as T).conversationId === id) as T[];
  return {
    getMessageRecord: async (key: string) => {
      hooks.onGetRecord?.();
      return db.records.get(key);
    },
    getAllMessageRecords: async (id: string) => byConversation(db.records, id),
    getMessageRecordsByPrefix: async (prefix: string) =>
      [...db.records.values()].filter((v) => (v as { conversationId: string }).conversationId.startsWith(prefix)),
    getAllChunks: async (id: string) => byConversation(db.chunks, id),
    getAllEmbeddings: async (id: string) => byConversation(db.embeddings, id),
    putEmbedding: async (e: { chunkId: string }) => void db.embeddings.set(e.chunkId, e),
    deleteEmbedding: async (id: string) => void db.embeddings.delete(id),
    replaceMessage: async (record: { key: string; chunkIds: string[] }, chunks: { id: string }[], previous: string[]) => {
      const keep = new Set(chunks.map((c) => c.id));
      for (const id of previous) {
        db.chunks.delete(id);
        if (!keep.has(id)) db.embeddings.delete(id);
      }
      db.records.set(record.key, record);
      for (const c of chunks) db.chunks.set(c.id, c);
    },
    deleteMessage: async (record: { key: string; chunkIds: string[] }) => {
      for (const id of record.chunkIds) {
        db.chunks.delete(id);
        db.embeddings.delete(id);
      }
      db.records.delete(record.key);
    },
    getCachedVectors: async (keys: string[]) =>
      new Map(keys.filter((k) => db.vectorCache.has(k)).map((k) => [k, db.vectorCache.get(k)!] as const)),
    putCachedVectors: async (entries: { key: string; vector: number[] }[]) => {
      for (const e of entries) db.vectorCache.set(e.key, e.vector);
    },
    pruneVectorCache: async () => 0,
  };
});

import { initIndexer, runIndexPass } from './indexer';
import { hybridRank } from './hybrid';
import { requestIndexPass } from './indexRequests';
import { PAGE_LOAD_LOCK_PREFIX } from './pageLoadLock';

const msg = (id: string, text: string, role: 'user' | 'assistant' = 'assistant'): FakeMessage => ({ id, role, element: { text } });
const records = (conversationId: string) =>
  [...h.db.records.values()].filter((r) => (r as MessageRecord).conversationId === conversationId) as MessageRecord[];
const embeddings = (conversationId: string) =>
  [...h.db.embeddings.values()].filter((e) => (e as EmbeddingRecord).conversationId === conversationId) as EmbeddingRecord[];
void ({} as Chunk);

beforeEach(() => {
  h.db.records.clear();
  h.db.chunks.clear();
  h.db.embeddings.clear();
  h.db.vectorCache.clear();
  h.embedCalls.length = 0;
  h.hooks.onSettings = null;
  h.hooks.onGetRecord = null;
  h.hooks.onEmbed = null;
  h.adapterState.conversationId = 'A~1';
  h.adapterState.messages = [];
  h.adapterState.generation = null;
  h.adapterState.isMessageCurrent = undefined;
  h.adapterState.pageLoadToken = undefined;
});

// Live re-test of B8: two tabs of one chat each embedded their own copy, and a reload re-embedded
// everything. A vector depends only on the exact text sent to the model, so it is reused, across page
// loads and tabs, by a hash of that text. Each load still writes its OWN rows (per-load namespaces),
// each carrying its own chunk's text hash (the F4 check in rankChunks).
describe('runIndexPass: embeddings are reused across page loads and tabs', () => {
  const longText = 'This answer explains connection pooling in enough words to be embedded on its own without neighbours. '.repeat(2);

  it('a second load of the same chat embeds nothing already embedded, and writes rows of its own', async () => {
    h.adapterState.conversationId = 'reuse~load1';
    h.adapterState.messages = [msg('10', longText), msg('11', 'A second message, also long enough to stand alone as its own input text here.')];
    await runIndexPass();
    const firstCalls = h.embedCalls.flat().length;
    expect(firstCalls).toBe(2);

    h.adapterState.conversationId = 'reuse~load2'; // another tab, or a reload
    await runIndexPass();
    expect(h.embedCalls.flat().length).toBe(firstCalls); // nothing new sent to the model
    const rows = embeddings('reuse~load2');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.status).toBe('done');
      const chunk = h.db.chunks.get(row.chunkId) as Chunk;
      expect(row.chunkTextHash).toBe(chunk.textHash); // F4: the vector belongs to this chunk's text
      expect(row.conversationId).toBe('reuse~load2');
    }
    // The same vectors as load 1's.
    const byText = (id: string) => [...embeddings(id)].map((e) => JSON.stringify(e.vector)).sort();
    expect(byText('reuse~load2')).toEqual(byText('reuse~load1'));
  });

  it('a different input text is embedded, even when the chunk text is the same (tiny chunks embed with neighbours)', async () => {
    h.adapterState.conversationId = 'reuse2~load1';
    h.adapterState.messages = [msg('10', 'Short.\n\nNeighbour one, long enough to matter for the tiny chunk before it here.')];
    await runIndexPass();
    const before = h.embedCalls.flat().length;
    h.adapterState.conversationId = 'reuse2~load2';
    h.adapterState.messages = [msg('10', 'Short.\n\nA different neighbour, so the tiny chunk is embedded with other words.')];
    await runIndexPass();
    const sent = h.embedCalls.flat().slice(before);
    expect(sent.some((t) => t.includes('Short.') && t.includes('different neighbour'))).toBe(true);
  });

  it('a cache hit is written even when the model fails for the rest of the batch', async () => {
    h.adapterState.conversationId = 'reuse3~load1';
    h.adapterState.messages = [msg('10', longText)];
    await runIndexPass();
    h.adapterState.conversationId = 'reuse3~load2';
    h.adapterState.messages = [msg('10', longText), msg('11', 'A new message the model will fail on, long enough to be its own input.')];
    h.hooks.onEmbed = () => {
      throw new Error('model down');
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await runIndexPass();
    warn.mockRestore();
    const rows = embeddings('reuse3~load2');
    expect(rows.find((r) => r.chunkId.includes(':10:'))?.status).toBe('done');
    expect(rows.find((r) => r.chunkId.includes(':11:'))?.status).toBe('failed');
  });
});

describe('runIndexPass: the normal case', () => {
  it('indexes what the page shows under the page\'s conversation id and embeds the chunks', async () => {
    h.adapterState.conversationId = 'normal~1';
    h.adapterState.messages = [msg('10', 'First message about pools.'), msg('11', 'Second message about engines.')];
    await runIndexPass();
    expect(records('normal~1').map((r) => r.messageId).sort()).toEqual(['10', '11']);
    expect(embeddings('normal~1')).toHaveLength(2);
  });

  it('does not touch the index on a site with no generations', async () => {
    h.adapterState.conversationId = 'claudelike';
    h.adapterState.messages = [msg('0', 'hello there friend')];
    await runIndexPass();
    expect(records('claudelike')).toHaveLength(1);
  });
});

describe('runIndexPass: F7 - the chat is read in the same tick as its messages', () => {
  it('does not file chat B\'s messages under chat A when the page navigates during the settings await', async () => {
    h.adapterState.conversationId = 'chatA~1';
    h.adapterState.messages = [msg('10', 'a message that belongs to chat A')];
    h.hooks.onSettings = () => {
      // The user switches chats while the pass is waiting for its settings.
      h.adapterState.conversationId = 'chatB~1';
      h.adapterState.messages = [msg('10', 'a message that belongs to chat B')];
    };
    await runIndexPass();
    expect(records('chatA~1')).toEqual([]); // nothing of B under A
    expect(records('chatB~1').map((r) => r.messageId)).toEqual(['10']);
  });
});

describe('runIndexPass: F2 - rows purged by another tab', () => {
  it('re-embeds chunks whose rows were deleted behind this tab\'s back', async () => {
    h.adapterState.conversationId = 'purged~1';
    h.adapterState.messages = [msg('10', 'A message that gets embedded once.')];
    await runIndexPass();
    expect(embeddings('purged~1')).toHaveLength(1);
    expect(h.embedCalls).toHaveLength(1);

    // Another tab of the same chat starts and removes this tab's rows (generation.ts purges earlier loads).
    h.db.records.clear();
    h.db.chunks.clear();
    h.db.embeddings.clear();
    // The shared vector cache would supply the vector without a model call; empty it so the model
    // call count proves this tab's in-memory status cache did not skip the chunk as "already done".
    h.db.vectorCache.clear();

    await runIndexPass(); // the page still shows the message: it is chunked again
    expect(records('purged~1')).toHaveLength(1);
    // Without a vector the chunk could never be found by meaning again, and nothing would say so.
    expect(embeddings('purged~1')).toHaveLength(1);
    expect(h.embedCalls).toHaveLength(2);
  });
});

// v11 decision 9: on the Gemini app a regenerated answer is a NEW turn that quietly takes the number
// of the turn it replaced (TurnSequence keepsEverything). Nothing of the old turn may stay findable
// under that number: not its chunks, and not its vectors, including in the moment between the rows
// being replaced and the new text being embedded (when the old vector still sits under the reused id).
describe('runIndexPass: a number reused by a different turn (v11 decision 9)', () => {
  const OLD_WORD = 'zebracorn';
  const para = (topic: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${topic} sentence ${i} says something long enough.`).join(' ');
  const oldAnswer = [para(`The ${OLD_WORD} story`, 20), para(`More ${OLD_WORD} detail`, 20), para(`A ${OLD_WORD} ending`, 20)].join('\n\n');
  const newAnswer = 'A short regenerated answer about lighthouses.';
  const reusedId = '10005'; // positionOf(5002, 'assistant'): the slot the regenerated turn takes over

  type Rows = { chunks: Chunk[]; vectors: EmbeddingRecord[] };
  const rowsOf = (conversationId: string): Rows => ({
    chunks: [...h.db.chunks.values()].filter((c) => (c as Chunk).conversationId === conversationId) as Chunk[],
    vectors: embeddings(conversationId),
  });
  const expectNothingOldFindable = ({ chunks, vectors }: Rows) => {
    expect(chunks.filter((c) => c.text.includes(OLD_WORD))).toEqual([]);
    const ranking = hybridRank(chunks, vectors, [1, 0], OLD_WORD);
    expect(ranking.bm25List).toEqual([]);
    expect(ranking.fused.filter((f) => f.chunk.text.includes(OLD_WORD))).toEqual([]);
    // A vector is only ever ranked with the text it was computed from.
    const hashById = new Map(chunks.map((c) => [c.id, c.textHash]));
    for (const e of ranking.embeddingList) expect(vectors.find((v) => v.chunkId === e.chunk.id)?.chunkTextHash).toBe(hashById.get(e.chunk.id));
  };

  it('leaves no chunk and no vector of the replaced answer, during the re-embed or after it', async () => {
    const conv = 'regen~1';
    h.adapterState.conversationId = conv;
    h.adapterState.messages = [msg('10004', 'Tell me a story.', 'user'), msg(reusedId, oldAnswer)];
    await runIndexPass();
    const before = rowsOf(conv);
    expect(before.chunks.filter((c) => c.messageId === reusedId).length).toBeGreaterThan(1); // several old chunks
    expect(before.vectors.filter((v) => v.chunkId.startsWith(`${conv}:${reusedId}:`)).length).toBeGreaterThan(1);

    // Regenerate: a different turn now holds the same number, with different (and shorter) text.
    h.adapterState.messages = [msg('10004', 'Tell me a story.', 'user'), msg(reusedId, newAnswer)];
    let during: Rows | null = null;
    h.hooks.onEmbed = () => {
      during = rowsOf(conv); // rows replaced, new text not embedded yet
    };
    await runIndexPass();

    expect(during).not.toBeNull();
    // In that moment the old vector is still stored under the reused chunk id ...
    const stale = during!.vectors.find((v) => v.chunkId.endsWith(`:${reusedId}:0`));
    const fresh = during!.chunks.find((c) => c.id === stale?.chunkId);
    expect(stale && fresh && stale.chunkTextHash !== fresh.textHash).toBe(true);
    // ... and it is not used.
    expectNothingOldFindable(during!);

    const after = rowsOf(conv);
    expectNothingOldFindable(after);
    expect(after.chunks.filter((c) => c.messageId === reusedId).map((c) => c.text)).toEqual([newAnswer]);
    expect(after.vectors.filter((v) => v.chunkId.startsWith(`${conv}:${reusedId}:`)).map((v) => v.chunkId)).toEqual([`${conv}:${reusedId}:0`]);
  });
});

describe('the console helpers (F6)', () => {
  it('wipe rows written under an older numbering before they read, like every other reader', async () => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.window = globalThis;
    g.MutationObserver = class {
      observe() {}
      disconnect() {}
    };
    h.adapterState.conversationId = 'debug~1';
    h.adapterState.generation = 'g1';
    h.adapterState.messages = [msg('10', 'Written while the page was numbered g1.')];
    await runIndexPass();
    expect(records('debug~1')).toHaveLength(1);

    h.adapterState.generation = 'g2'; // the chat was renumbered; the g1 rows no longer mean anything
    h.adapterState.messages = [];
    const stop = initIndexer();
    try {
      await (g.__glossDumpChunks as () => Promise<void>)();
    } finally {
      stop();
    }
    expect(records('debug~1')).toEqual([]);
  });
});

// Live re-test of B8: the lock appeared about 2 s after the chat rendered, at the first index pass.
// Nothing was written before it, but other tabs could not see this load as open until then.
describe('initIndexer: the page-load lock', () => {
  it('asks for the lock at once, before any pass has run', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.window = globalThis;
    g.MutationObserver = class {
      observe() {}
      disconnect() {}
    };
    const requested: string[] = [];
    vi.stubGlobal('navigator', {
      locks: {
        request: (name: string) => {
          requested.push(name);
          return new Promise(() => undefined);
        },
        query: async () => ({ held: [], pending: [] }),
      },
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    h.adapterState.conversationId = null; // a brand-new chat: no id yet, so no pass can take it
    h.adapterState.pageLoadToken = 'tok123';
    const stop = initIndexer();
    try {
      expect(requested).toEqual([`${PAGE_LOAD_LOCK_PREFIX}tok123`]);
    } finally {
      stop();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

// Review M3: the Explain path asks for a pass when the index is behind the page. It used to only
// (re)start the 800 ms debounce, which a streaming answer resets on every mutation, so "an index pass
// was requested" could mean nothing happened until the answer finished.
describe('requestIndexPass', () => {
  it('starts a pass now, without waiting for the page to go quiet', async () => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.window = globalThis;
    g.MutationObserver = class {
      observe() {}
      disconnect() {}
    };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    h.adapterState.conversationId = 'requested~1';
    const stop = initIndexer();
    try {
      h.adapterState.messages = [msg('10', 'A message the Explain path found unindexed.')];
      requestIndexPass(); // the debounce timer is frozen: only a direct start can index this
      await vi.waitFor(() => expect(records('requested~1')).toHaveLength(1), { timeout: 1000, interval: 10 });
    } finally {
      stop();
      vi.useRealTimers();
    }
  });
});

describe('runIndexPass: F5 - the element is not the message any more', () => {
  const current = (value: boolean) => () => value;

  it('writes nothing for a message whose element the page has handed to another turn', async () => {
    h.adapterState.conversationId = 'reused~1';
    h.adapterState.messages = [msg('10', 'Text that now belongs to some other turn.')];
    h.adapterState.isMessageCurrent = current(false);
    await runIndexPass();
    expect(records('reused~1')).toEqual([]);
    expect(embeddings('reused~1')).toEqual([]);
  });

  it('notices it during the pass: the element is fine at first and reused while the pass awaits', async () => {
    h.adapterState.conversationId = 'reused~2';
    h.adapterState.messages = [msg('10', 'Text that is read, then the element is reused.')];
    let ok = true;
    h.adapterState.isMessageCurrent = () => ok;
    h.hooks.onGetRecord = () => {
      ok = false; // the virtualizer reuses the element while the pass is awaiting IndexedDB
    };
    await runIndexPass();
    expect(records('reused~2')).toEqual([]);
  });

  it('indexes normally while the element is still the message', async () => {
    h.adapterState.conversationId = 'reused~3';
    h.adapterState.messages = [msg('10', 'Text that stays put in its element.')];
    h.adapterState.isMessageCurrent = current(true);
    await runIndexPass();
    expect(records('reused~3')).toHaveLength(1);
  });
});
