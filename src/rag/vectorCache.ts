// Embeddings shared across page loads and tabs (v11, live re-test of B8). Two tabs of one chat each
// embedded their own copy, and a reload on ChatGPT or the Gemini app (one index per page load)
// re-embedded the whole chat. A vector depends only on the exact text sent to the model, the model
// and how it is called, so it is cached under exactly those. Rows stay per page load (namespace.ts):
// the cache only supplies vectors, and each load writes its own embedding row for its own chunk,
// carrying that chunk's text hash (the F4 check in search.ts still applies).

import { sha256Hex } from './hash';
import { EMBEDDING_MODEL_ID, EMBEDDING_VERSION } from './embedder';

/** Entries unused for this long are removed (checked once per page load). */
export const VECTOR_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The cache key for one model input: the model, the embedding version and the input's full hash. */
export async function vectorCacheKey(input: string): Promise<string> {
  return `${EMBEDDING_MODEL_ID}@${EMBEDDING_VERSION}:${await sha256Hex(input)}`;
}
