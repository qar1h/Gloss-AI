// `__glossLoads()`: the index rows of the current chat, per page load, so the two-tab rules (live
// check B8c) can be checked from the page. Counts only, never chat text. Pure, unit-tested; the
// I/O is in indexer.ts.

import type { EmbeddingRecord, MessageRecord } from './types';

export interface LoadRow {
  load: string;
  'this tab': 'yes' | '';
  /** 'open' = its tab holds the page-load lock; 'closed' = it does not (its rows are purged at the next load). */
  lock: 'open' | 'closed' | 'unknown';
  messages: number;
  chunks: number;
  embedded: number;
}

/**
 * One row per page load of a chat (`<chat>~<token>` conversation ids sharing `prefix`), this tab's
 * first, then by token. `openTokens` null = the locks could not be read.
 */
export function describeLoads(
  prefix: string,
  records: Pick<MessageRecord, 'conversationId' | 'chunkIds'>[],
  embeddings: Pick<EmbeddingRecord, 'conversationId' | 'status'>[],
  openTokens: ReadonlySet<string> | null,
  thisToken: string,
): LoadRow[] {
  const rows = new Map<string, LoadRow>();
  const row = (conversationId: string): LoadRow | null => {
    if (!conversationId.startsWith(prefix)) return null;
    const token = conversationId.slice(prefix.length);
    let r = rows.get(token);
    if (!r) {
      r = {
        load: token,
        'this tab': token === thisToken ? 'yes' : '',
        lock: openTokens === null ? 'unknown' : openTokens.has(token) ? 'open' : 'closed',
        messages: 0,
        chunks: 0,
        embedded: 0,
      };
      rows.set(token, r);
    }
    return r;
  };
  for (const record of records) {
    const r = row(record.conversationId);
    if (!r) continue;
    r.messages++;
    r.chunks += record.chunkIds.length;
  }
  for (const embedding of embeddings) {
    const r = row(embedding.conversationId);
    if (r && embedding.status === 'done') r.embedded++;
  }
  return [...rows.values()].sort((a, b) =>
    a['this tab'] !== b['this tab'] ? (a['this tab'] ? -1 : 1) : a.load.localeCompare(b.load),
  );
}
