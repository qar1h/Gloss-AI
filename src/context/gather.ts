// The I/O half of v5: reads the chat index, decides full-chat vs retrieval, runs the query
// embedding and hybrid search only when needed, then hands plain data to the pure assembler.
// Never throws for a retrieval problem — every failure degrades to a smaller prompt and is
// named in the report. Verified live, like the other IndexedDB/embedder code.

import { embedTexts } from '@/rag/embedder';
import { RRF_DEPTH } from '@/rag/fusion';
import { excludeMessages, hybridSearch } from '@/rag/hybrid';
import { buildSearchQueryText, withoutMarkers } from '@/rag/query';
import { getIndexSnapshot } from '@/rag/store';
import { hashText } from '@/rag/hash';
import { coverageOf } from '@/rag/coverage';
import { requestIndexPass } from '@/rag/indexRequests';
import type { MessageRecord } from '@/rag/types';
import { ensureIndexGeneration } from '@/rag/generation';
import { generationIsCurrent } from '@/rag/generationGate';
import { getAdapter } from '@/sites';
import type { Chunk } from '@/rag/types';
import type { Settings } from '@/options/storage';
import { assemblePrompt, chooseMode } from './assemble';
import { EMBED_QUERY_TIMEOUT_MS, resolveAssemblyOptions } from './limits';
import type { AssembledPrompt, Candidate, Coverage, FocalInput, Mode, SearchSummary } from './types';

export interface DebugOverride {
  mode?: Mode;
  budgetTokens?: number;
  thresholdTokens?: number;
  maxChunks?: number;
}

export interface PreparedExplain {
  assembled: AssembledPrompt;
  coverage: Coverage;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms / 1000} s`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

const CHANGED_WHILE_PREPARING =
  'the chat changed while this explanation was being prepared, so only nearby messages were used';

/**
 * Above this share of searched chunks without an embedding, the popup says search is still warming
 * up (live re-test of B8). A guess, not measured: below it the gap is usually just the newest answer.
 */
const WARMING_UP_SHARE = 0.3;

export async function prepareExplainPrompt(
  conversationId: string | null,
  focal: FocalInput,
  settings: Settings,
  override: DebugOverride = {},
): Promise<PreparedExplain> {
  const opts = resolveAssemblyOptions({
    budgetTokens: override.budgetTokens ?? settings.promptBudgetTokens,
    thresholdTokens: override.thresholdTokens ?? settings.fullChatThresholdTokens,
    maxChunks: override.maxChunks ?? settings.retrievalK,
  });

  // Messages already sent in full are never retrieved a second time.
  const excluded = new Set<string>([
    focal.source.id,
    ...(focal.question ? [focal.question.id] : []),
    ...focal.recent.map((m) => m.id),
  ]);

  // A site can say the ids on this page are not comparable with the indexed ones (a window that is
  // not connected to what was indexed). Then the index is not read at all: ranking it against ids
  // from another numbering would give a well-formed prompt with chunks in the wrong place.
  const retrievalDisabled = focal.orderStatus.retrieval === 'disabled';

  // The ids in `focal` were read under one numbering. The page can be renumbered at any moment (a
  // conflict, an edit) and the indexer then rewrites the rows under the new one, so after every
  // await that touches the index we ask again whether that numbering is still the current one. If it
  // is not, nothing read from the index is used: it would be placed beside ids that mean something else.
  const numberingIsCurrent = () =>
    generationIsCurrent(focal.orderStatus.indexGeneration, getAdapter()?.getIndexGeneration?.() ?? null);
  let numberingChanged = false;

  let retrievalNote: string | undefined;
  let allChunks: Chunk[] = [];
  // The footer is counted from this snapshot (live check B8: read at the end of the click instead,
  // after a rebuild had caught up, it claimed more than was searched). Full-chat mode sends these
  // chunks and the page is compared with these records. In retrieval mode the search reads the index
  // again after the query embedding, so it sees at least what the footer counts, never less (a wipe
  // in between comes from a renumbering, which the numbering checks catch).
  let records: Pick<MessageRecord, 'messageId' | 'position' | 'textHash'>[] = [];
  let indexRead = false;
  if (retrievalDisabled) {
    retrievalNote = focal.orderStatus.note ?? 'message order is not trusted here, so the chat index was not searched';
  } else if (conversationId) {
    try {
      if (!numberingIsCurrent()) {
        // Applying an out-of-date numbering would wipe the rows of the current one.
        numberingChanged = true;
      } else {
        // Rows written under another numbering are wiped first (see rag/generationGate.ts).
        await ensureIndexGeneration(conversationId, focal.orderStatus.indexGeneration);
        const snapshot = await getIndexSnapshot(conversationId);
        allChunks = snapshot.chunks;
        records = snapshot.records;
        indexRead = true;
        if (!numberingIsCurrent()) {
          numberingChanged = true;
          allChunks = [];
          records = [];
        }
      }
    } catch (error) {
      retrievalNote = `could not read the chat index (${describeError(error)})`;
    }
  } else {
    retrievalNote = 'no conversation id on this page';
  }

  // The index against the page: a message on the page (finished, not sent in full) with no record
  // can't be found by search, and one whose record was made from other text (an edit on claude.ai
  // keeps the position) can only be found in its old version. Normal for a second after a message
  // lands or changes; after another tab or a wipe emptied the index, it is the whole chat. Never
  // silent: a WARNING, a popup note, and an index pass so the tab catches up without waiting for the
  // page to change. The text compared is the indexer's own change-detection key.
  const indexWarnings: string[] = [];
  const notes: string[] = [];
  if (indexRead && !numberingChanged) {
    const adapter = getAdapter();
    const recordHash = new Map(records.map((r) => [r.messageId, r.textHash]));
    // Everything about the page is read in this one tick; the hashing below awaits.
    const onPage = (adapter?.getAllMessages() ?? [])
      .filter((m) => !adapter!.isStreaming(m.element) && !excluded.has(m.id))
      .map((m) => ({ id: m.id, text: adapter!.getMessageText(m.element) }));
    const missing = onPage.filter((m) => !recordHash.has(m.id)).map((m) => m.id);
    const indexedOnPage = onPage.filter((m) => recordHash.has(m.id));
    const pageHashes = await Promise.all(indexedOnPage.map((m) => hashText(m.text)));
    const stale = indexedOnPage.filter((m, i) => recordHash.get(m.id) !== pageHashes[i]).map((m) => m.id);
    // Reading the page places its turns (ChatGPT, the Gemini app), which can renumber the chat; ids
    // from a new numbering can't be compared with the records read under the old one.
    if (!numberingIsCurrent()) {
      numberingChanged = true;
    } else if (missing.length > 0 || stale.length > 0) {
      const list = (ids: string[]) => (ids.length > 12 ? `${ids.slice(0, 12).join(', ')}, …` : ids.join(', '));
      if (missing.length > 0) {
        indexWarnings.push(
          `the index is behind the page: ${missing.length} of ${onPage.length} messages on the page are not indexed yet (${list(missing)}), so search could not find them; an index pass was started`,
        );
      }
      if (stale.length > 0) {
        indexWarnings.push(
          `the index is behind the page: ${stale.length} of ${onPage.length} messages on the page changed since they were indexed (${list(stale)}), so search could only find their old text; an index pass was started`,
        );
      }
      const parts: string[] = [];
      if (missing.length > 0) {
        parts.push(`${missing.length} message${missing.length === 1 ? ' on the page is' : 's on the page are'} not searchable yet`);
      }
      if (stale.length > 0) {
        const subject = parts.length > 0 ? `${stale.length}` : `${stale.length} message${stale.length === 1 ? '' : 's'} on the page`;
        parts.push(`${subject} ${stale.length === 1 ? 'is' : 'are'} indexed in an older version`);
      }
      notes.push(`the chat index is still catching up (${parts.join('; ')})`);
      requestIndexPass();
    }
  }

  let others = excludeMessages(allChunks, excluded).sort((a, b) => a.order - b.order);
  let excludedChunkCount = allChunks.length - others.length;
  const decision = chooseMode(focal, others, opts, override.mode);

  let ranked: Candidate[] | null = null;
  let search: SearchSummary | null = null;
  if (decision.mode === 'retrieval' && conversationId && !retrievalDisabled && !numberingChanged) {
    try {
      // The reader's own markers (a code gap, a placeholder) are not searched for; the prompt keeps them.
      const markers = getAdapter()?.readerMarkers ?? [];
      const queryHighlight = withoutMarkers(focal.highlight, markers);
      let queryVector: number[] | null = null;
      try {
        const [vector] = await withTimeout(
          embedTexts([buildSearchQueryText(queryHighlight, withoutMarkers(focal.paragraph, markers))], 'query'),
          EMBED_QUERY_TIMEOUT_MS,
        );
        queryVector = vector ?? null;
      } catch (error) {
        retrievalNote = `query embedding unavailable (${describeError(error)}) — keyword search only`;
      }
      const ranking = await hybridSearch(conversationId, queryVector, queryHighlight, RRF_DEPTH, excluded);
      ranked = ranking.fused.map((f, index) => ({
        chunk: f.chunk,
        fusedRank: index + 1,
        embeddingRank: f.embeddingRank,
        bm25Rank: f.bm25Rank,
      }));
      // What the search did, read from the ranking (the live re-test of B8 showed a note saying
      // "keyword search only" next to a popup saying retrieval was unavailable).
      search = {
        queryEmbedded: queryVector !== null,
        keywordTerms: ranking.queryTerms,
        chunkCount: ranking.chunkCount,
        embeddedCount: ranking.embeddedCount,
        embeddingHits: ranking.embeddingList.length,
        keywordHits: ranking.bm25List.length,
      };
      if (queryVector && ranking.embeddedCount < ranking.chunkCount) {
        const unembedded = ranking.chunkCount - ranking.embeddedCount;
        indexWarnings.push(
          `${unembedded} of ${ranking.chunkCount} searchable chunks have no embedding yet, so they could only be found by keyword`,
        );
        // In the popup too when the gap is large (a new tab, a reload): the WARNING prints only with
        // debug on (review I1). A small gap (the newest answer) is normal and stays in the console.
        if (unembedded / ranking.chunkCount > WARMING_UP_SHARE) {
          notes.push(
            `search is still warming up (${unembedded} of ${ranking.chunkCount} chunks not embedded yet), some matches may be missed`,
          );
        }
      }
      if (!numberingIsCurrent()) numberingChanged = true; // the query embedding can take seconds
    } catch (error) {
      retrievalNote = `retrieval failed (${describeError(error)})`;
    }
  }

  let reported = focal;
  if (notes.length > 0 && !numberingChanged) {
    reported = {
      ...focal,
      orderStatus: { ...focal.orderStatus, note: [focal.orderStatus.note, ...notes].filter(Boolean).join('; ') },
    };
  }
  if (numberingChanged) {
    // Nothing from the index is used; the always-include part (read in one go at click time, so
    // consistent with itself) is still sent. The user is told, in the popup.
    ranked = null;
    search = null;
    others = [];
    excludedChunkCount = 0;
    retrievalNote = CHANGED_WHILE_PREPARING;
    reported = {
      ...focal,
      orderStatus: {
        ...focal.orderStatus,
        note: [focal.orderStatus.note, CHANGED_WHILE_PREPARING].filter(Boolean).join('; '),
      },
    };
  }

  const assembled = assemblePrompt(
    {
      focal: reported,
      mode: decision.mode,
      modeReason: decision.reason,
      others,
      ranked,
      retrievalNote,
      excludedMessageIds: [...excluded],
      excludedChunkCount,
      indexWarnings: numberingChanged ? [] : indexWarnings,
      search,
    },
    opts,
  );

  const coverage: Coverage = coverageOf(records, getAdapter()?.getChatLength() ?? null);
  return { assembled, coverage };
}
