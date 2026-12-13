// The popup's context line (v12, plan section 12, spec pick b): one short grey line, and the full
// text behind its ⓘ. `full` is exactly the v5/v10 note (describeCoveragePopup + describeThreadPopup),
// so nothing it said is lost. `short` is the first note when there is one, else a summary. Pure.
//
// What counts as a note, in the order the full text names them:
//   - a page note (`orderNote`: the site's caveat, the index catching up, search warming up, the chat
//     changed while preparing), joined there with "; ": only its first one;
//   - a search that failed and added nothing (the short line must never say "Whole chat" or count
//     excerpts that were not sent: the v5 review finding);
//   - earlier follow-ups left out to fit the thread budget.
// Everything else (the question not loaded, fewer nearby messages, keyword-only excerpts, the chat's
// length) is behind the ⓘ only.

import { describeCoveragePopup, describeThreadPopup, droppedFollowUpsPart, searchFailurePart } from '@/context/report';
import type { Coverage, PromptReport, ThreadReport } from '@/context/types';

export interface FooterLine {
  short: string;
  full: string;
}

/** The first of the "; "-joined notes, never cut inside brackets (a note can hold "; " itself). */
function firstNote(joined: string): string {
  let depth = 0;
  for (let i = 0; i < joined.length; i++) {
    const ch = joined[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ';' && depth === 0) return joined.slice(0, i).trim();
  }
  return joined.trim();
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function footerLine(report: PromptReport, coverage: Coverage, thread: ThreadReport | null): FooterLine {
  const full = describeThreadPopup(describeCoveragePopup(report, coverage), thread);
  const note =
    (report.orderNote ? firstNote(report.orderNote) : '') || searchFailurePart(report) || droppedFollowUpsPart(thread);
  if (note) return { short: capitalise(note), full };

  const indexed = plural(coverage.indexedMessages, 'message', 'messages');
  // The <excerpt> blocks the model sees, as the full text counts them.
  const blocks = report.excerptBlockCount;
  const sent = report.mode === 'full' ? 'Whole chat' : blocks === 0 ? 'No excerpts' : plural(blocks, 'excerpt', 'excerpts');
  return { short: `${sent} · ${indexed} indexed`, full };
}
