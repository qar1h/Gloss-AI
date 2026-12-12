// A minimal, hand-rolled promise wrapper around the native IndexedDB API — no
// dependency added. A fourth store (v11), "vectorCache", holds vectors by the text sent to the
// model, shared across conversations, page loads and tabs. The first three object stores: "messages" (one bookkeeping row per
// indexed message, keyed by "<conversationId>:<messageId>"), "chunks" (the
// chunk records, keyed by "<conversationId>:<messageId>:<chunkIndex>"), and
// "embeddings" (one vector per chunk, keyed by that same chunk id). All three
// carry a conversationId field with a matching index, since every read in this
// file is scoped to one conversation. Conversation-sized result sets (at most a
// few thousand rows for a very long personal chat) are small enough to sort and
// filter in memory rather than building compound-key range queries.

import type { Chunk, EmbeddingRecord, MessageRecord } from './types';
import { prefixRangeEnd } from './namespace';

const DB_NAME = 'highlight-explainer';
const DB_VERSION = 3;
const MESSAGES_STORE = 'messages';
const CHUNKS_STORE = 'chunks';
const EMBEDDINGS_STORE = 'embeddings';
// v11: vectors by the exact text sent to the model, shared by every page load and tab of the site,
// so a reload or a second tab never embeds a text twice (see vectorCache.ts).
const VECTOR_CACHE_STORE = 'vectorCache';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = request.result;
        const oldVersion = event.oldVersion;

        if (oldVersion < 1) {
          db.createObjectStore(MESSAGES_STORE, { keyPath: 'key' }).createIndex(
            'by_conversation',
            'conversationId',
          );
          db.createObjectStore(CHUNKS_STORE, { keyPath: 'id' }).createIndex(
            'by_conversation',
            'conversationId',
          );
        }

        if (oldVersion < 2) {
          db.createObjectStore(EMBEDDINGS_STORE, { keyPath: 'chunkId' }).createIndex(
            'by_conversation',
            'conversationId',
          );
        }

        if (oldVersion < 3) {
          db.createObjectStore(VECTOR_CACHE_STORE, { keyPath: 'key' }).createIndex('by_usedAt', 'usedAt');
        }
      };
      // Another tab holding an open connection at the old version blocks this upgrade.
      // Without this handler the open request would simply never settle, hanging this
      // tab's indexer forever with no error anywhere.
      request.onblocked = () => {
        dbPromise = null; // let a later call try again once the other tab is gone
        reject(
          new Error(
            'IndexedDB upgrade blocked by another open tab — close other tabs of this chat site and reload.',
          ),
        );
      };
      request.onsuccess = () => {
        const db = request.result;
        // If a newer version of this extension wants to upgrade the database while this
        // tab is still open, yield instead of blocking it (the mirror image of the
        // onblocked case above).
        db.onversionchange = () => {
          db.close();
          dbPromise = null; // force the next openDb() in this tab to reopen fresh
        };
        resolve(db);
      };
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
  }
  return dbPromise;
}

function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function promisifyTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getMessageRecord(key: string): Promise<MessageRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(MESSAGES_STORE, 'readonly');
  return promisifyRequest(tx.objectStore(MESSAGES_STORE).get(key));
}

export async function getAllMessageRecords(conversationId: string): Promise<MessageRecord[]> {
  const db = await openDb();
  const tx = db.transaction(MESSAGES_STORE, 'readonly');
  return promisifyRequest(tx.objectStore(MESSAGES_STORE).index('by_conversation').getAll(conversationId));
}

/** Message records of every conversation whose id starts with `prefix` (see namespace.ts). */
export async function getMessageRecordsByPrefix(prefix: string): Promise<MessageRecord[]> {
  const db = await openDb();
  const tx = db.transaction(MESSAGES_STORE, 'readonly');
  const range = IDBKeyRange.bound(prefix, prefixRangeEnd(prefix), false, true);
  return promisifyRequest(tx.objectStore(MESSAGES_STORE).index('by_conversation').getAll(range));
}

export async function getAllChunks(conversationId: string): Promise<Chunk[]> {
  const db = await openDb();
  const tx = db.transaction(CHUNKS_STORE, 'readonly');
  const chunks = await promisifyRequest<Chunk[]>(
    tx.objectStore(CHUNKS_STORE).index('by_conversation').getAll(conversationId),
  );
  return chunks.sort((a, b) => a.order - b.order);
}

/**
 * A chat's message records and chunks from ONE read-only transaction, so they describe the same
 * moment: a write by the indexer (or a wipe) can't land between the two reads. The Explain path
 * counts its footer from this, compares it with the page, and sends it whole in full-chat mode (live
 * check B8: the footer was read seconds after the chunks, after a rebuild had caught up, and claimed
 * more than had been searched). Retrieval mode's search reads the index again, later.
 */
export async function getIndexSnapshot(conversationId: string): Promise<{ records: MessageRecord[]; chunks: Chunk[] }> {
  const db = await openDb();
  const tx = db.transaction([MESSAGES_STORE, CHUNKS_STORE], 'readonly');
  const [records, chunks] = await Promise.all([
    promisifyRequest<MessageRecord[]>(tx.objectStore(MESSAGES_STORE).index('by_conversation').getAll(conversationId)),
    promisifyRequest<Chunk[]>(tx.objectStore(CHUNKS_STORE).index('by_conversation').getAll(conversationId)),
  ]);
  return { records, chunks: chunks.sort((a, b) => a.order - b.order) };
}

interface CachedVector {
  key: string;
  vector: number[];
  usedAt: number;
}

/** A day: a cache hit refreshes its entry's usedAt at most this often (it re-writes the vector). */
const TOUCH_AFTER_MS = 24 * 60 * 60 * 1000;

/** The cached vectors for these keys (see vectorCache.ts), from one read; entries used again are kept fresh. */
export async function getCachedVectors(keys: string[]): Promise<Map<string, number[]>> {
  const db = await openDb();
  const tx = db.transaction(VECTOR_CACHE_STORE, 'readonly');
  const store = tx.objectStore(VECTOR_CACHE_STORE);
  const found = await Promise.all(keys.map((key) => promisifyRequest<CachedVector | undefined>(store.get(key))));
  const hits = new Map<string, number[]>();
  const stale: CachedVector[] = [];
  const now = Date.now();
  for (const entry of found) {
    if (!entry) continue;
    hits.set(entry.key, entry.vector);
    if (now - entry.usedAt > TOUCH_AFTER_MS) stale.push({ ...entry, usedAt: now });
  }
  if (stale.length > 0) {
    const write = db.transaction(VECTOR_CACHE_STORE, 'readwrite');
    for (const entry of stale) write.objectStore(VECTOR_CACHE_STORE).put(entry);
    await promisifyTx(write);
  }
  return hits;
}

export async function putCachedVectors(entries: { key: string; vector: number[] }[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(VECTOR_CACHE_STORE, 'readwrite');
  const usedAt = Date.now();
  for (const { key, vector } of entries) tx.objectStore(VECTOR_CACHE_STORE).put({ key, vector, usedAt });
  await promisifyTx(tx);
}

/** Deletes cache entries not used since `before` (ms since epoch); returns how many. */
export async function pruneVectorCache(before: number): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(VECTOR_CACHE_STORE, 'readwrite');
  const range = IDBKeyRange.upperBound(before, true);
  let removed = 0;
  await new Promise<void>((resolve, reject) => {
    const request = tx.objectStore(VECTOR_CACHE_STORE).index('by_usedAt').openCursor(range);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve();
      cursor.delete();
      removed++;
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
  await promisifyTx(tx);
  return removed;
}

export async function getEmbeddingRecord(chunkId: string): Promise<EmbeddingRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction(EMBEDDINGS_STORE, 'readonly');
  return promisifyRequest(tx.objectStore(EMBEDDINGS_STORE).get(chunkId));
}

export async function getAllEmbeddings(conversationId: string): Promise<EmbeddingRecord[]> {
  const db = await openDb();
  const tx = db.transaction(EMBEDDINGS_STORE, 'readonly');
  return promisifyRequest(
    tx.objectStore(EMBEDDINGS_STORE).index('by_conversation').getAll(conversationId),
  );
}

export async function putEmbedding(record: EmbeddingRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(EMBEDDINGS_STORE, 'readwrite');
  tx.objectStore(EMBEDDINGS_STORE).put(record);
  await promisifyTx(tx);
}

/** Delete a single chunk's embedding row (used by the __glossResetFailedEmbeddings debug command). */
export async function deleteEmbedding(chunkId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(EMBEDDINGS_STORE, 'readwrite');
  tx.objectStore(EMBEDDINGS_STORE).delete(chunkId);
  await promisifyTx(tx);
}

/**
 * Replace everything derived from one message: delete its previous chunks (if any),
 * write the new ones, and write its bookkeeping row — all in one readwrite transaction
 * spanning all three stores, so a mid-write failure can't leave chunks, embeddings, and
 * bookkeeping out of sync. Any previous chunk id that isn't in the new chunk set (the
 * message got shorter, or its blocks were regrouped differently) also has its embedding
 * row deleted, so vectors for chunks that no longer exist don't silently pile up.
 */
export async function replaceMessage(
  record: MessageRecord,
  chunks: Chunk[],
  previousChunkIds: string[],
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([MESSAGES_STORE, CHUNKS_STORE, EMBEDDINGS_STORE], 'readwrite');
  const chunkStore = tx.objectStore(CHUNKS_STORE);
  const embeddingStore = tx.objectStore(EMBEDDINGS_STORE);
  const newChunkIds = new Set(chunks.map((c) => c.id));

  for (const id of previousChunkIds) {
    chunkStore.delete(id);
    if (!newChunkIds.has(id)) embeddingStore.delete(id);
  }
  for (const chunk of chunks) chunkStore.put(chunk);
  tx.objectStore(MESSAGES_STORE).put(record);
  await promisifyTx(tx);
}

/** Delete a message's bookkeeping row and all of its chunks and their embeddings (used for stale-tail cleanup). */
export async function deleteMessage(record: MessageRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([MESSAGES_STORE, CHUNKS_STORE, EMBEDDINGS_STORE], 'readwrite');
  const chunkStore = tx.objectStore(CHUNKS_STORE);
  const embeddingStore = tx.objectStore(EMBEDDINGS_STORE);
  for (const id of record.chunkIds) {
    chunkStore.delete(id);
    embeddingStore.delete(id);
  }
  tx.objectStore(MESSAGES_STORE).delete(record.key);
  await promisifyTx(tx);
}
