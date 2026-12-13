// The popup's context line (v12, plan section 12, spec pick b): one short grey line, and the full
// text behind its ⓘ. `full` is exactly the v5/v10 note (describeCoveragePopup + describeThreadPopup),
// so nothing it said is lost. `short` is the first warning when there is one, else a summary, and
// `more` counts the further warnings behind ⓘ (the popup shows "+N more"). Pure.
//
// The warnings, in the order today's note names them, with one exception (fix round 1):
//   - this click's page notes (`orderNote`, joined there with "; "): the site's caveats (a window not
//     connected to the index, code only partly on the page, a stopped answer) and gather's (the index
//     catching up, search warming up, the chat changed while preparing);
//   - a search that failed and added nothing (the short line must never say "Whole chat" or count
//     excerpts that were not sent: the v5 review finding), unless its reason is already one of the
//     page notes above (retrieval switched off by the site's note, or a change while preparing):
//     then it says the same thing twice;
//   - the question that produced the message: not loaded, or no readable text;
//   - earlier follow-ups left out to fit the thread budget;
//   - LAST, the page-wide note (`orderNotePageWide`, from the adapter's OrderStatus.pageWideNote: the
//     sticky "this chat changed earlier on this page"). It holds for the whole page load, so first it
//     would hide every later click's own warnings.
// Not warnings, behind ⓘ only: fewer nearby messages found, the keyword-only and limited-search
// qualifiers, the chat's length and older messages not loaded.

import {
  describeCoveragePopup,
  describeThreadPopup,
  droppedFollowUpsPart,
  questionPart,
  searchFailurePart,
} from '@/context/report';
import type { Coverage, PromptReport, ThreadReport } from '@/context/types';

export interface FooterLine {
  short: string;
  full: string;
  /** Further warnings behind ⓘ, beyond the one `short` shows; 0 when `short` is a summary. */
  more: number;
}

/** The "; "-joined notes, one each, never cut inside brackets (a note can hold "; " itself). */
function splitNotes(joined: string): string[] {
  const notes: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= joined.length; i++) {
    const ch = joined[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (i === joined.length || (ch === ';' && depth === 0)) {
      const note = joined.slice(from, i).trim();
      if (note) notes.push(note);
      from = i + 1;
    }
  }
  return notes;
}

/** Every warning for this answer, the one to show first first (see the top of this file). */
function warnings(report: PromptReport, thread: ThreadReport | null): string[] {
  const pageWide = report.orderNotePageWide ?? null;
  const orderNote = report.orderNote ?? '';
  // The page-wide note is a known part of orderNote (its exact text, from the adapter): taken out
  // whole, whatever it contains, and put back last.
  const own = splitNotes(pageWide && orderNote.includes(pageWide) ? orderNote.replace(pageWide, '') : orderNote);
  const pageWideLast = pageWide && orderNote.includes(pageWide) ? [pageWide] : [];
  const failure = searchFailurePart(report);
  // gather sets retrievalNote to the page note that switched retrieval off (or that the chat changed
  // while preparing), which is already in orderNote: then the failure says nothing new.
  const failureIsNew = failure !== null && !(report.retrievalNote && orderNote.includes(report.retrievalNote));
  return [
    ...own,
    ...(failureIsNew ? [failure] : []),
    ...[questionPart(report), droppedFollowUpsPart(thread)].filter((w): w is string => w !== null),
    ...pageWideLast,
  ];
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function footerLine(report: PromptReport, coverage: Coverage, thread: ThreadReport | null): FooterLine {
  const full = describeThreadPopup(describeCoveragePopup(report, coverage), thread);
  const [first, ...rest] = warnings(report, thread);
  if (first) return { short: capitalise(first), full, more: rest.length };

  const indexed = plural(coverage.indexedMessages, 'message', 'messages');
  // The <excerpt> blocks the model sees, as the full text counts them.
  const blocks = report.excerptBlockCount;
  const sent = report.mode === 'full' ? 'Whole chat' : blocks === 0 ? 'No excerpts' : plural(blocks, 'excerpt', 'excerpts');
  return { short: `${sent} · ${indexed} indexed`, full, more: 0 };
}
