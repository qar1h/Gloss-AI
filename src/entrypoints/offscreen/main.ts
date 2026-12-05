// Runs inside the chrome.offscreen document — the only place transformers.js runs. This
// page has its own extension-origin storage, separate from the content script's
// page-origin IndexedDB, so it never touches storage directly: text in, vectors out.

import { EMBEDDING_MODEL_ID } from '@/rag/embedder';
import { createEmbedQueue, EMBED_INDEX_SLICE, type EmbedPriority } from '@/rag/embedQueue';
import type {
  EmbedResult,
  EmbedStatsResult,
  OffscreenEmbedRequest,
  OffscreenEmbedStatsRequest,
  OffscreenReadyAnnouncement,
} from '@/messaging/types';

// @huggingface/transformers is loaded dynamically (not a static top-level import) so that a
// failure inside IT (an environment-detection assumption the library makes that doesn't hold
// in an offscreen document, say) can't prevent this file's own listener from registering and
// announcing readiness below. A crash here still surfaces — it just surfaces as a real embed
// request failing with a specific error, not as "the document silently never existed." This
// type-only import is erased at compile time — it causes no runtime import of its own.
type FeatureExtractionPipeline = import('@huggingface/transformers').FeatureExtractionPipeline;

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;
let wasmPathsConfigured = false;

async function loadExtractor(): Promise<FeatureExtractionPipeline> {
  const { env, pipeline } = await import('@huggingface/transformers');

  // transformers.js defaults onnxruntime-web's WASM loader to a jsDelivr CDN URL the moment
  // it's imported (see its `ONNX_ENV.wasm.wasmPaths` block). An MV3 extension page can only
  // load scripts from its own origin (`script-src 'self' 'wasm-unsafe-eval'`), so that
  // default is blocked outright. Point it at our own copies instead, shipped verbatim from
  // `public/` (copied there from node_modules/onnxruntime-web/dist). This has to happen once
  // per module load, right after the import resolves and before the first pipeline() call —
  // it's guarded so a second embed request doesn't redo it.
  //
  // numThreads is deliberately left alone: this page is not cross-origin isolated (no
  // COOP/COEP), and onnxruntime-web already detects that itself — when numThreads is unset
  // it checks `self.crossOriginIsolated` and pins the count to 1, so there's nothing to fix.
  if (!wasmPathsConfigured) {
    const onnxWasm = env.backends.onnx.wasm;
    if (onnxWasm) {
      onnxWasm.wasmPaths = {
        mjs: browser.runtime.getURL('/ort-wasm-simd-threaded.asyncify.mjs'),
        wasm: browser.runtime.getURL('/ort-wasm-simd-threaded.asyncify.wasm'),
      };
    }
    wasmPathsConfigured = true;
  }

  return pipeline('feature-extraction', EMBEDDING_MODEL_ID, { dtype: 'q8' }) as Promise<FeatureExtractionPipeline>;
}

function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (!extractorPromise) {
    console.log('[highlight-explainer] downloading embedding model (first run)…');
    extractorPromise = loadExtractor().catch((error: unknown) => {
      // A failed load (e.g. a dropped connection mid-download) would otherwise be cached
      // forever — every later embed call would just re-await this same rejected promise.
      // Clear it so the next call starts a fresh download attempt instead of being stuck.
      extractorPromise = null;
      throw error;
    });
  }
  return extractorPromise;
}

function isOffscreenEmbedRequest(message: unknown): message is OffscreenEmbedRequest {
  const m = message as Partial<OffscreenEmbedRequest>;
  return m.target === 'gloss-offscreen' && m.type === 'gloss-embed-request' && Array.isArray(m.texts);
}

function isOffscreenEmbedStatsRequest(message: unknown): message is OffscreenEmbedStatsRequest {
  const m = message as Partial<OffscreenEmbedStatsRequest>;
  return m.target === 'gloss-offscreen' && m.type === 'gloss-embed-stats';
}

async function runModel(texts: string[]): Promise<number[][]> {
  const extractor = await getExtractor();
  const output = await extractor(texts, { pooling: 'mean', normalize: true });
  return output.tolist() as number[][];
}

// Every tab's embedding work meets here. One model call at a time; an Explain's query goes ahead of
// indexing work, which runs in small slices so a query waits for one slice at most (embedQueue.ts).
const queue = createEmbedQueue(runModel, { indexSlice: EMBED_INDEX_SLICE });
const startedAt = Date.now();

async function embed(texts: string[], priority: EmbedPriority): Promise<EmbedResult> {
  try {
    return { ok: true, vectors: await queue.submit(texts, priority) };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown embedding error.';
    return { ok: false, error: message };
  }
}

// Chrome ignores a Promise returned from an onMessage listener — the sender would just get
// `undefined` back. The documented pattern is sendResponse + a synchronous `return true`,
// which keeps the message channel open until the async work below calls sendResponse.
browser.runtime.onMessage.addListener(
  (raw: unknown, _sender: unknown, sendResponse: (response?: EmbedResult | EmbedStatsResult) => void) => {
    if (isOffscreenEmbedStatsRequest(raw)) {
      sendResponse({ ok: true, stats: queue.stats(), startedAt });
      return undefined;
    }
    if (!isOffscreenEmbedRequest(raw)) return undefined;
    void embed(raw.texts, raw.priority === 'query' ? 'query' : 'index').then(sendResponse);
    return true; // keep the message channel open for the async sendResponse above
  },
);

// A throughput benchmark on SYNTHETIC text (never chat content), run by hand in this document's
// console (chrome://extensions → Inspect views → offscreen.html): `await __glossEmbedBench()`.
// It calls the model directly, outside the queue, so run it when no tab is indexing.
(globalThis as unknown as { __glossEmbedBench?: unknown }).__glossEmbedBench = async (
  count = 32,
  batchSizes = [1, 2, 4, 8],
  words = 150,
) => {
  const vocabulary = 'the model reads each chunk of text and turns it into a vector of numbers that places similar meanings close together while unrelated ones end up far apart in that space'.split(' ');
  const texts = Array.from({ length: count }, (_, i) =>
    Array.from({ length: words }, (_, w) => vocabulary[(i * 7 + w * 3) % vocabulary.length]).join(' '),
  );
  await runModel([texts[0]!]); // warm up: load the model and compile
  const rows = [];
  for (const size of batchSizes) {
    const start = performance.now();
    for (let i = 0; i < texts.length; i += size) await runModel(texts.slice(i, i + size));
    const ms = performance.now() - start;
    rows.push({ batch: size, texts: count, words, ms: Math.round(ms), 'texts/s': Number(((count * 1000) / ms).toFixed(2)), 'ms/text': Math.round(ms / count) });
  }
  console.log(`[highlight-explainer] embedding benchmark: crossOriginIsolated=${String(globalThis.crossOriginIsolated)}, hardwareConcurrency=${navigator.hardwareConcurrency}`);
  console.table(rows);
  return rows;
};

// Announce readiness the instant the listener above is registered — before the dynamic
// import of transformers.js even starts. If background/handleEmbed.ts's wait for this times
// out, the problem is in this file's own bare setup (manifest/CSP/bundling), not in the
// model library. No one may be listening yet if this fires before handleEmbed.ts starts
// waiting — that race is closed on the background side by registering its listener before
// calling createDocument(), not by retrying here.
const ready: OffscreenReadyAnnouncement = { target: 'gloss-offscreen-ready' };
void browser.runtime.sendMessage(ready).catch(() => {
  // No one was listening for this broadcast — harmless (e.g. a second, already-alive
  // document being queried some other way in the future).
});
