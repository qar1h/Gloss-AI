// Turns a PromptReport into the lines and tables the console and popup show. Pure.

import { MAX_SIMPLICITY_LEVEL, SIMPLICITY_LEVELS } from './levels';
import type { Coverage, PromptReport, SearchSummary, ThreadReport } from './types';

function levelLine(report: PromptReport): string {
  const level = report.simplicityLevel;
  const head = `simplicity level: ${level} of ${MAX_SIMPLICITY_LEVEL} (${SIMPLICITY_LEVELS[level]?.label ?? 'unknown'})`;
  if (level === 0) return head;
  const extra = report.levelExtraTokens;
  return `${head} — instruction ≈${extra >= 0 ? '+' : ''}${extra} est. tokens vs level 0; excerpts are the level-0 selection, the budget is not re-applied`;
}

/** What a follow-up carried of the thread (v10); nothing for Explain or Simpler on the explanation. */
function threadLines(report: PromptReport): string[] {
  const t = report.thread;
  if (!t) return [];
  const earlier = t.includedExchanges.length > 0 ? `earlier follow-ups ${t.includedExchanges.join(', ')}` : 'no earlier follow-ups';
  const lines = [
    `thread: follow-up ${t.followUpNumber}; ≈${t.usedEstTokens} of ${t.budgetTokens} thread-budget est. tokens used (explanation ≈${t.explanationEstTokens}; ${earlier}); new question ≈${t.questionEstTokens}`,
  ];
  if (t.droppedExchanges.length > 0) {
    const list = t.droppedExchanges.map((d) => `follow-up ${d.number} (≈${d.estTokens})`).join(', ');
    lines.push(`left out of the thread to fit its budget (oldest first): ${list}`);
  }
  return lines;
}

export function summaryLines(report: PromptReport): string[] {
  const lines: string[] = [
    `mode: ${report.mode} — ${report.modeReason}`,
    `prompt: ≈${report.totalEstTokens} est. tokens of ${report.budgetTokens} budget (always-include ≈${report.fixedEstTokens}); ${
      report.mode === 'full'
        ? `excerpts ${report.excerptCount} (full-chat mode sends all of them; the max of ${report.maxChunks} applies to retrieval only)`
        : `excerpts ${report.excerptCount} of max ${report.maxChunks}`
    }${
      report.excerptBlockCount !== report.excerptCount
        ? ` (sent as ${report.excerptBlockCount} <excerpt> block${report.excerptBlockCount === 1 ? '' : 's'}: chunks next to each other in one message are merged)`
        : ''
    }${report.thread ? `; the thread is on top of this budget (it has its own: ${report.thread.budgetTokens})` : ''}`,
    levelLine(report),
    ...threadLines(report),
  ];
  if (report.excludedMessageIds.length > 0) {
    lines.push(
      `excluded before ranking (already sent in full): ${report.excludedChunkCount} chunks from messages ${report.excludedMessageIds.join(', ')}`,
    );
  }
  if (report.nearby?.questionTookSlot && report.questionId) {
    // Live check: "why was only one recent message sent?" The question is one of the nearby messages.
    const recent = report.recentIds ?? [];
    lines.push(
      `nearby messages: ${report.nearby.asked} asked for; the question (${report.questionId}) is one of them and has its own section, so ${recent.length} sent as recent${recent.length > 0 ? ` (${recent.join(', ')})` : ''}`,
    );
  }
  if (report.demotedRecent.length > 0) {
    const list = report.demotedRecent.map((m) => `${m.id} (≈${m.estTokens} est. tokens)`).join(', ');
    lines.push(`recent messages too big to always include, left to retrieval instead: ${list}`);
  }
  if (report.retrievalNote) lines.push(`retrieval note: ${report.retrievalNote}`);
  if (report.search) lines.push(searchLine(report.search));
  for (const warning of report.warnings) lines.push(`WARNING: ${warning}`);
  return lines;
}

/** What each half of the search did, from the ranking itself. */
function searchLine(s: SearchSummary): string {
  const meaning = s.queryEmbedded
    ? `${s.embeddingHits} match${s.embeddingHits === 1 ? '' : 'es'}`
    : 'not run (no query embedding)';
  const keyword =
    s.keywordTerms.length === 0
      ? 'by keyword: not run (the highlight has no searchable words)'
      : `by keyword (${s.keywordTerms.join(', ')}): ${s.keywordHits} match${s.keywordHits === 1 ? '' : 'es'}`;
  return `search: ${s.chunkCount} chunks searched (${s.embeddedCount} embedded); by meaning: ${meaning}; ${keyword}`;
}

export function candidateTable(report: PromptReport): Record<string, string | number>[] {
  return report.candidates.map((row) => ({
    '#': row.fusedRank ?? '–',
    chunk: row.chunk,
    role: row.role,
    'est. tokens': row.estTokens,
    emb: row.embeddingRank ?? '–',
    bm25: row.bm25Rank ?? '–',
    decision: row.decision,
    detail: row.detail,
    // Priced chunk by chunk for the budget check, so it can sit a little above the final
    // total (merging adjacent chunks into one excerpt saves their headers).
    'running (upper bound)': row.runningTokens,
    preview: row.preview,
  }));
}

export function sectionTable(report: PromptReport): Record<string, string | number>[] {
  return report.sections.map((s) => ({ section: s.name, 'est. tokens': s.estTokens }));
}

/**
 * The popup's words for a search that failed and added nothing, or null. Named first in the popup's
 * line, in either mode: an unreadable index leaves nothing to retrieve, which would otherwise look
 * like a healthy "whole chat included". Also the v12 footer's short line (footerLine.ts).
 */
export function searchFailurePart(report: PromptReport): string | null {
  // When the search ran, say what it did (from the ranking itself, never from the note alone).
  const keywordOnly = report.search != null && !report.search.queryEmbedded;
  if (keywordOnly && report.excerptCount === 0) {
    return report.search!.keywordTerms.length === 0
      ? 'search by meaning unavailable; the highlight has no words keyword search can use'
      : report.search!.keywordHits === 0
        ? 'search by meaning unavailable; keyword search found no matches elsewhere in the chat'
        : 'search by meaning unavailable; no keyword matches fit';
  }
  if (report.retrievalNote && report.excerptCount === 0) return 'retrieval unavailable, nearby messages only';
  return null;
}

/** Why the question that produced the message is missing, or null. Also a warning on the v12 footer's short line. */
export function questionPart(report: PromptReport): string | null {
  // Two different reasons a question can be missing, worded differently on purpose.
  if (report.questionState === 'not-loaded') return "the question that produced this message isn't loaded";
  if (report.questionState === 'empty') return 'the question message has no readable text';
  return null;
}

/** The single muted line under the answer in the popup. */
export function describeCoveragePopup(report: PromptReport, coverage: Coverage): string {
  const parts: string[] = [];

  const keywordOnly = report.search != null && !report.search.queryEmbedded;
  const failure = searchFailurePart(report);
  if (failure) {
    parts.push(failure);
  } else if (report.mode === 'full') {
    parts.push('whole indexed chat included');
  } else if (report.excerptCount === 0) {
    parts.push('no extra excerpts');
  } else {
    // The <excerpt> blocks the model sees (adjacent chunks of one message are merged into one).
    const blocks = report.excerptBlockCount;
    const noun = blocks === 1 ? 'excerpt' : 'excerpts';
    const qualifier = keywordOnly ? ' (keyword search only)' : report.retrievalNote ? ' (limited search)' : '';
    parts.push(`${blocks} ${noun} from elsewhere in the chat${qualifier}`);
  }

  const question = questionPart(report);
  if (question) parts.push(question);
  if (report.recentShortfall) {
    // "may": on the Gemini app and ChatGPT the start of the chat looks the same as older messages not loaded.
    parts.push(`only ${report.recentShortfall.found} of ${report.recentShortfall.wanted} nearby messages found, earlier ones may not be loaded`);
  }

  if (coverage.totalMessages !== null) {
    parts.push(`${coverage.indexedMessages} of ~${coverage.totalMessages} messages indexed`);
    // The messages sent in full (source, question, recent) may simply not be indexed yet, e.g.
    // in a brand-new chat; only a bigger gap than that means older messages aren't loaded.
    const missing = coverage.totalMessages - coverage.indexedMessages;
    if (missing > report.excludedMessageIds.length) parts.push('older messages not loaded');
  } else {
    parts.push(`${coverage.indexedMessages} messages indexed`);
  }

  // A site's caveat about what the page gave us (message order, code only partly on the page) goes first: it is the one thing the user must not miss.
  if (report.orderNote) parts.unshift(report.orderNote);

  const text = parts.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The popup's note for the answer at the bottom of the thread (v10): the click-time note, plus how
 * many earlier follow-ups that answer's prompt left out to fit the thread budget (the same count as
 * the report's `left out of the thread` line). Unchanged when nothing was left out, so Explain and
 * Simpler on the explanation keep the click-time note exactly.
 */
export function describeThreadPopup(clickNote: string, thread: ThreadReport | null): string {
  const part = droppedFollowUpsPart(thread);
  if (part === null) return clickNote;
  return clickNote ? `${clickNote} · ${part}` : part.charAt(0).toUpperCase() + part.slice(1);
}

/** "N earlier follow-ups left out to fit the thread budget", or null when none were. */
export function droppedFollowUpsPart(thread: ThreadReport | null): string | null {
  const dropped = thread?.droppedExchanges.length ?? 0;
  if (dropped === 0) return null;
  return `${dropped} earlier follow-up${dropped === 1 ? '' : 's'} left out to fit the thread budget`;
}

/** The v3/v4 console wording; the unknown-length reason is general, since it differs by site. */
export function describeCoverageForConsole(coverage: Coverage): string {
  if (coverage.totalMessages !== null && coverage.indexedMessages >= coverage.totalMessages) {
    return `indexed ${coverage.indexedMessages} of ~${coverage.totalMessages} messages in this chat.`;
  }
  if (coverage.totalMessages !== null) {
    return `indexed ${coverage.indexedMessages} of ~${coverage.totalMessages} messages in this chat — scroll through more of it to include it in search.`;
  }
  return `indexed ${coverage.indexedMessages} messages in this chat (true chat length unknown: the end of the chat isn't on the page, or this site doesn't show it).`;
}
