// The Gemini app (gemini.google.com) SiteAdapter (v11). "Gemini app" is the chat site; our LLM is
// the Gemini API (src/llm/), a different thing. All Gemini app selectors live in this file and in
// geminiAppBlocks.ts (message content), each read off the captured fixtures
// (fixtures/gemini-app-*.html) and checked against live probes, never guessed.
//
// Known shape of the page (probes 0-3 and the fixtures, see the v11 plan):
//   - The transcript is `infinite-scroller[data-test-id="chat-history-container"]`, whose children are
//     the turns. Two such scrollers always exist, one empty, so the root is chosen by its turns and
//     their chat id, never by position.
//   - A turn is `div.conversation-container`; its 16-hex `id` is its only identity, durable across
//     reloads. A new turn exists briefly with NO id. It holds `user-query` (the question) and
//     `model-response` (the answer). There is no absolute index in the DOM.
//   - The page keeps every turn it loads (history loads above; nothing is unmounted), so positions
//     come from TurnSequence with `keepsEverything` (decision 9): a regenerate (a new turn id) takes
//     the replaced turn's number quietly; an edit of the first message restarts the numbering.
//   - An answer is finished when its footer has `complete` AND nothing in the turn is `.pending`
//     (decision 10; the finish passes through "pending cleared, footer not complete yet"). The window
//     handed to TurnSequence stops at the first turn that is unfinished or has no id.
//   - Each turn names its chat in Google's `jslog` attribute (base64 after `BardVeMetadataKey:`,
//     holding "c_<chat id>"). That is the right-chat guard, judged per scroller.
//
// The glue below (snapshot, tracker, generation, order status) is COPIED from chatgpt.ts, not shared
// (decision 5): extracting it is its own small version later, with both sites' tests passing.

import type { QuestionLookup, RecentLookup, SiteAdapter, SiteMessage, SiteTextMessage } from './types';
import type { Block } from '../rag/types';
import type { OrderStatus } from '../context/types';
import { elementShape, firstClass } from './structure';
import { blocksToText } from '../rag/chunker'; // relative on purpose: loadable under vitest
import { NAMESPACE_SEPARATOR } from '../rag/namespace';
import {
  accountAnswer,
  accountUser,
  answerBlocks,
  exclusionAt,
  formulaRootAt,
  formulaSource,
  paragraphElementFor,
  paragraphText,
  userBlocks,
  type ExclusionReason,
} from './geminiAppBlocks';
import { formulaSelected } from './formulaSelection';
import { TurnSequence, isLocalPosition, positionOf, type Role } from './turnSequence';

const ROOT = 'infinite-scroller[data-test-id="chat-history-container"]';
const TURN = 'div.conversation-container';
const USER = 'user-query';
const ASSISTANT = 'model-response';
const FINISHED_FOOTER = '.response-footer.complete';
const PENDING = '.pending';
const INFO_LINE = 'response-info-line';

/** Per page load: positions only mean something within it (see the generation). */
const LOADED = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const sequences = new Map<string, TurnSequence>();
/** The sticky note after a TurnSequence conflict: about the whole page load, so OrderStatus.pageWideNote too. */
export const CHANGED_EARLIER_NOTE =
  'this chat changed earlier on this page in an unexpected way, so the index was rebuilt from what is on the page';

interface TurnView {
  key: string;
  /** The turn's own element (for debug descriptions of its structure). */
  element: HTMLElement;
  slot: number;
  user: HTMLElement | null;
  assistant: HTMLElement | null;
  /** False when the turn has more than one question or answer: we cannot say which is which. */
  recognized: boolean;
}

interface Entry {
  turn: TurnView;
  role: Role;
  element: HTMLElement;
}

interface Snapshot {
  conversationId: string;
  sequence: TurnSequence;
  turns: TurnView[];
  /** True when the window touches nothing that was indexed (not expected on this site). */
  detached: boolean;
  /** True when every turn on the page was placed (none unfinished or without an id). */
  whole: boolean;
  /** True when the window is cut and no turn from the cut on was ever placed: a new tail being written. */
  tailIsNew: boolean;
  byId: Map<string, Entry>;
  byElement: Map<Element, string>;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Decision 10: an id, an answer whose footer says complete, and nothing still arriving. */
function isFinished(turn: Element): boolean {
  if (!turn.id) return false;
  const answer = turn.querySelector(ASSISTANT);
  return !!answer && answer.querySelector(FINISHED_FOOTER) !== null && turn.querySelector(PENDING) === null;
}

/**
 * The chat id in the URL: `/app/<hex>` anywhere in the path (a second account adds `/u/N/` before
 * it), the query string ignored. A brand-new chat (`/app`) has none, and then the adapter does nothing.
 */
function conversationIdFromUrl(): string | null {
  return location.pathname.match(/(?:^|\/)app\/([0-9a-f]{8,})(?:\/|$)/i)?.[1]?.toLowerCase() ?? null;
}

/**
 * The chat a turn belongs to, from ONE carrier: its own answer's `response-container`, whose `jslog`
 * decodes to `[["r_<turn>","c_<chat>",…` (every turn of all 12 fixtures has exactly one). Scoped to
 * that element on purpose (v11 review, Important 3, the B4 lesson): another chat named by something
 * inside an answer must not decide which chat the page is. Null for a turn with no such carrier yet.
 */
function chatIdOfTurn(turn: Element): string | null {
  const encoded = turn
    .querySelector(`${ASSISTANT} response-container[jslog]`)
    ?.getAttribute('jslog')
    ?.match(/BardVeMetadataKey:([A-Za-z0-9+/=_-]+)/)?.[1];
  if (!encoded) return null;
  try {
    const head = (JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))) as unknown[][])[0]?.[1];
    return typeof head === 'string' && /^c_[0-9a-f]+$/i.test(head) ? head.slice(2).toLowerCase() : null;
  } catch {
    return null;
  }
}

function turnsIn(root: Element): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TURN)).filter((t) => !t.parentElement?.closest(TURN));
}

/** The distinct chats a scroller's turns name, one per turn. */
function chatIdsIn(root: Element): Set<string> {
  const ids = new Set<string>();
  for (const turn of turnsIn(root)) {
    const id = chatIdOfTurn(turn);
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * Which scroller on the page is the URL's chat. Judged PER SCROLLER (the ChatGPT B4 lesson: a guard
 * must be scoped to the tree it protects, and must recover the moment nothing disagrees):
 *   'yes'     its turns name chats, and all of them are this chat;
 *   'no'      one of its turns names another chat;
 *   'unknown' no turn names a chat (a first turn still arriving).
 * Empty scrollers (one always exists) are never candidates. Pure: nothing is remembered between calls.
 */
interface RootChoice {
  root: Element | null;
  /** The distinct chat ids per non-empty scroller, for the diagnostic log only. */
  seen: string[][];
}

function chooseRoot(conversationId: string): RootChoice {
  const candidates = Array.from(document.querySelectorAll(ROOT)).filter((s) => turnsIn(s).length > 0);
  const named = candidates.map((root) => ({ root, ids: chatIdsIn(root) }));
  const seen = named.map((n) => [...n.ids].map(short));
  const yes = named.find((n) => n.ids.size > 0 && [...n.ids].every((id) => id === conversationId));
  if (yes) return { root: yes.root, seen };
  const unknown = named.filter((n) => n.ids.size === 0);
  if (unknown.length === 1 && named.length === 1) {
    // Accepted unchecked. Normal for a first turn still arriving; if finished turns name no chat, the
    // jslog format has probably changed and the guard is off, so say so once (never silently).
    const root = unknown[0]!.root;
    if (!uncheckedLogged.has(conversationId) && turnsIn(root).some(isFinished)) {
      uncheckedLogged.add(conversationId);
      console.warn('[gloss-ai] Gemini app: finished turns on this page name no chat, so the check that the page shows chat ' + short(conversationId) + ' is off. The page layout may have changed.');
    }
    return { root, seen };
  }
  return { root: null, seen };
}

const uncheckedLogged = new Set<string>(); // diagnostic only, never read back to decide anything

let waitingLogged = '';
let trackedRoot: Element | null = null;
let trackerObserver: MutationObserver | null = null;
let trackerTimer: ReturnType<typeof setTimeout> | null = null;

/** Re-reads the window whenever the list changes (throttled), so no window is skipped. Never touches the page. */
function track(root: Element | null): void {
  if (typeof MutationObserver !== 'function') return;
  if (!root || root === trackedRoot) return;
  trackerObserver?.disconnect();
  trackerObserver = new MutationObserver(() => {
    if (trackerTimer) return;
    trackerTimer = setTimeout(() => {
      trackerTimer = null;
      readSnapshot();
    }, 100);
  });
  trackerObserver.observe(root, { childList: true, subtree: true });
  trackedRoot = root;
}

/** Reads the turns and places them in this chat's frame. Cheap, and idempotent for an unchanged page. */
function readSnapshot(): Snapshot | null {
  const conversationId = conversationIdFromUrl();
  if (!conversationId) return null;

  const choice = chooseRoot(conversationId);
  track(choice.root);
  if (!choice.root) {
    // Includes the moment during a chat switch when no turn is mounted: "not ready", never "empty".
    const signature = JSON.stringify([conversationId, choice.seen]);
    if (signature !== waitingLogged) {
      waitingLogged = signature; // diagnostic only, never read back to decide anything
      console.info('[gloss-ai] waiting for the page to show chat ' + short(conversationId) + '; chats on the page, per scroller:', choice.seen);
    }
    return null;
  }
  waitingLogged = '';

  // The window stops at the first turn that is unfinished or has no id: such a turn is the tail
  // (one answer is written at a time) and is not numbered until it is finished.
  const all = turnsIn(choice.root);
  const cut = all.findIndex((t) => !isFinished(t));
  const placed = cut === -1 ? all : all.slice(0, cut);
  // Every turn on the page, '' for one with no id yet: what is forgotten, what anchors the window and
  // whether the chat was replaced are judged on the page, not on the cut window (review, Important 2).
  const pageIds = all.map((t) => t.id || '');

  let sequence = sequences.get(conversationId);
  if (!sequence) {
    sequence = new TurnSequence({ keepsEverything: true });
    sequences.set(conversationId, sequence);
  }
  // Read before observing. When nothing after the cut was ever placed, the cut turns are a new tail
  // being written (a new message, a regenerate, an edit), which can only follow the last placed turn,
  // so that turn is the chat's end and stored rows after it belong to turns that are gone (review,
  // Important 1: kept until the new tail finished, they were retrievable with no note).
  const tailIsNew = cut !== -1 && pageIds.slice(cut).every((id) => id === '' || sequence.slotOf(id) === null);
  const observation = sequence.observe(
    placed.map((t) => t.id),
    pageIds,
  );
  if (observation.reset) {
    console.warn(
      `[gloss-ai] the order of this Gemini app chat changed (${observation.conflict}). The index of this chat was rebuilt from the messages on the page.`,
    );
  } else if (observation.restarted) {
    console.info('[gloss-ai] this Gemini app chat was replaced from its first message (an edit); its index was rebuilt from the page.');
  }

  const turns: TurnView[] = [];
  const byId = new Map<string, Entry>();
  const byElement = new Map<Element, string>();
  placed.forEach((el, i) => {
    const users = el.querySelectorAll<HTMLElement>(USER);
    const assistants = el.querySelectorAll<HTMLElement>(ASSISTANT);
    const view: TurnView = {
      key: el.id,
      element: el,
      slot: observation.slots[i]!,
      user: users[0] ?? null,
      assistant: assistants[0] ?? null,
      recognized: users.length <= 1 && assistants.length <= 1,
    };
    turns.push(view);
    if (!view.recognized) return;
    for (const [role, element] of [['user', view.user], ['assistant', view.assistant]] as const) {
      if (!element) continue;
      const id = String(positionOf(view.slot, role));
      byId.set(id, { turn: view, role, element });
      byElement.set(element, id);
    }
  });

  return { conversationId, sequence, turns, detached: observation.detached, whole: cut === -1, tailIsNew, byId, byElement };
}

function roleOf(el: Element): Role | null {
  const tag = el.tagName.toLowerCase();
  if (tag === USER) return 'user';
  if (tag === ASSISTANT) return 'assistant';
  return null;
}

function blocksOf(el: Element): Block[] {
  const role = roleOf(el);
  if (role === 'user') return userBlocks(el);
  if (role === 'assistant') return answerBlocks(el);
  return [];
}

function contentOf(el: Element): string {
  return blocksToText(blocksOf(el));
}

function generationOf(snapshot: Snapshot): string {
  return `${LOADED}:${snapshot.conversationId}:${snapshot.sequence.generation}`;
}

/**
 * Decision 11: a stopped answer is read like any other; the popup says so. The signal (the info line
 * under the answer) only ever drives this note, never what is read: a site signal that might misfire
 * may only drive a note. The info line can carry other messages, and its wording is translated, so
 * an English "stopped" is a best effort and any other info line gets the general note.
 */
function infoLineNote(answer: Element): string | null {
  const line = answer.querySelector(INFO_LINE);
  if (!line) return null;
  return /\bstopped\b/i.test(line.textContent ?? '')
    ? 'this answer was stopped before it finished'
    : 'there is a status line under this answer, so it may not be complete';
}

const REASONS: Record<ExclusionReason, string> = {
  thinking: "This is the model's thinking, not its answer, so I don't explain it. Highlight text in the answer instead.",
  card: "This is an interactive card, which I don't read. Highlight the text around it instead.",
  image: "Images and their captions are out of scope, so I can't explain this. Highlight text in the answer instead.",
  'ran-code': "This is code the model ran to work out its answer (with its output), which I don't read. Highlight the answer's text instead.",
};

/** Tags and first classes from where a selection starts up to its turn, innermost first. Never text. */
function pathFrom(start: Element | null, turn: Element): string[] {
  const path: string[] = [];
  for (let el: Element | null = start; el && path.length < 16; el = el.parentElement) {
    const cls = firstClass(el);
    path.push(`${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`);
    if (el === turn) break;
  }
  return path;
}

function short(key: string): string {
  return key.length > 12 ? `${key.slice(0, 8)}…` : key;
}

export const geminiAppAdapter: SiteAdapter = {
  getMessageForNode(node: Node): SiteMessage | null {
    const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const element = start?.closest<HTMLElement>(`${USER}, ${ASSISTANT}`);
    if (!element) return null;
    // Inside an excluded part (thinking, a card, a source title, a suggested question, …): not the
    // message's content, so not explainable. explainBlockedReason says why.
    if (exclusionAt(node, element)) return null;
    const snapshot = readSnapshot();
    const id = snapshot?.byElement.get(element);
    const role = roleOf(element);
    if (!snapshot || id === undefined || !role) return null; // not placed: unfinished, or ambiguous
    return { id, role, element };
  },

  isMessageCurrent(message: SiteMessage): boolean {
    // Not expected to fire here (no recycling seen), kept as a cheap check.
    return readSnapshot()?.byId.get(message.id)?.element === message.element;
  },

  getMessageText(el: HTMLElement): string {
    return collapse(contentOf(el));
  },

  getMessageContent(el: HTMLElement): string {
    return contentOf(el);
  },

  getParagraphAround(range: Range): string {
    const anchor = range.commonAncestorContainer;
    const start = anchor.nodeType === 1 ? (anchor as Element) : anchor.parentElement;
    const answer = start?.closest(ASSISTANT);
    if (answer) {
      const block = paragraphElementFor(anchor);
      if (block && answer.contains(block) && !exclusionAt(block, answer)) return paragraphText(block);
    }
    const query = start?.closest(USER);
    if (query) {
      const selected = collapse(range.toString());
      const hit = userBlocks(query).find((b) => collapse(b.text).includes(selected));
      if (hit) return hit.text;
    }
    return collapse(range.toString());
  },

  getUserQuestionFor(assistantMessageId: string): QuestionLookup {
    const entry = readSnapshot()?.byId.get(assistantMessageId);
    if (!entry || entry.role !== 'assistant') return { message: null, status: 'not-loaded' };
    // The question of an answer is the user message of its own turn: no walking, no gap to cross.
    if (!entry.turn.user) return { message: null, status: 'none' };
    return {
      message: { id: String(positionOf(entry.turn.slot, 'user')), role: 'user', text: contentOf(entry.turn.user) },
      status: 'found',
    };
  },

  getRecentMessages(beforeId: string, count: number): RecentLookup {
    const snapshot = readSnapshot();
    if (!snapshot || !snapshot.byId.has(beforeId)) return { messages: [], endsAtGap: true };
    const before = Number(beforeId);
    // The placed turns are consecutive in the chat (one chain), so what is above `before` precedes it.
    const nearestFirst = [...snapshot.byId.entries()]
      .map(([id, entry]) => ({ id, position: Number(id), entry }))
      .filter((m) => m.position < before)
      .sort((a, b) => b.position - a.position)
      .slice(0, count);
    const messages: SiteTextMessage[] = nearestFirst
      .map((m) => ({ id: m.id, role: m.entry.role, text: contentOf(m.entry.element) }))
      .reverse();
    // Older history may simply not be loaded yet (a reload shows the newest turns), and nothing marks
    // the top of the chat, so a short list is reported as possibly cut (the safe direction), as on
    // ChatGPT. The report and popup word it "earlier messages may not be loaded", never "a gap".
    return { messages, endsAtGap: nearestFirst.length < count };
  },

  watchForStreamingUpdate(el: HTMLElement, onUpdate: () => void): () => void {
    const observer = new MutationObserver(() => onUpdate());
    observer.observe(el.closest(TURN) ?? el, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  },

  pageLoadToken: LOADED,

  getConversationId(): string | null {
    // Namespaced by page load, as on ChatGPT: positions are valid for one load, and IndexedDB is shared
    // by every tab of the site. (Durable turn ids would allow persisting across reloads: a later version.)
    const chat = conversationIdFromUrl();
    return chat ? `${chat}${NAMESPACE_SEPARATOR}${LOADED}` : null;
  },

  getTranscriptRoot(): HTMLElement | null {
    const conversationId = conversationIdFromUrl();
    const root = conversationId ? chooseRoot(conversationId).root : null;
    track(root);
    return (root as HTMLElement | null) ?? document.querySelector<HTMLElement>(ROOT);
  },

  // The finish is a class change (the footer gains `complete`, `.pending` goes away).
  observedAttributes: ['class'],

  getAllMessages(): SiteMessage[] {
    const snapshot = readSnapshot();
    if (!snapshot || snapshot.detached) return [];
    const messages: SiteMessage[] = [];
    for (const turn of snapshot.turns) {
      if (!turn.recognized) continue;
      for (const [role, element] of [['user', turn.user], ['assistant', turn.assistant]] as const) {
        if (element) messages.push({ id: String(positionOf(turn.slot, role)), role, element });
      }
    }
    return messages;
  },

  isStreaming(el: HTMLElement): boolean {
    const turn = el.closest(TURN);
    return !turn || !isFinished(turn);
  },

  getLastMessagePosition(): number | null {
    // The page keeps every turn and always has the newest one, so the last placed turn is the chat's
    // last message when nothing after it was cut, or when everything cut is a new tail being written
    // (`tailIsNew`). A known turn below the cut (history loading above an unfinished turn) means the
    // end is not known: no position, so nothing is deleted.
    const snapshot = readSnapshot();
    if (!snapshot || snapshot.detached || !(snapshot.whole || snapshot.tailIsNew)) return null;
    const last = snapshot.turns[snapshot.turns.length - 1];
    if (!last || !last.recognized) return null;
    if (last.assistant) return positionOf(last.slot, 'assistant');
    return last.user ? positionOf(last.slot, 'user') : null;
  },

  getChatLength(): number | null {
    // Positions start at 10000 (TurnSequence's base) and nothing seen so far marks the top of the
    // chat (history loads above as you scroll), so the length is not known.
    return null;
  },

  getMessageBlocks(el: HTMLElement): Block[] {
    return blocksOf(el);
  },

  getIndexGeneration(): string | null {
    const snapshot = readSnapshot();
    return snapshot ? generationOf(snapshot) : null;
  },

  getOrderStatus(messageId: string): OrderStatus {
    const snapshot = readSnapshot();
    if (!snapshot) return { retrieval: 'disabled', note: "couldn't read the order of this chat on the page", indexGeneration: null };
    const notes: string[] = [];
    const pageWide = snapshot.sequence.conflictCount > 0 ? CHANGED_EARLIER_NOTE : null;
    if (pageWide) notes.push(pageWide);
    const detached = isLocalPosition(Number(messageId));
    if (detached) notes.push("this part of the chat isn't connected to the part indexed so far, so only nearby messages were used");
    const entry = snapshot.byId.get(messageId);
    if (entry?.role === 'assistant') {
      const info = infoLineNote(entry.element);
      if (info) notes.push(info);
    }
    return {
      retrieval: detached ? 'disabled' : 'ok',
      note: notes.length > 0 ? notes.join('; ') : null,
      indexGeneration: generationOf(snapshot),
      ...(pageWide ? { pageWideNote: pageWide } : {}),
    };
  },

  explainBlockedReason(node: Node): string | null {
    if (!conversationIdFromUrl()) return 'Open a saved chat to use Explain: this page has no chat yet.';
    const snapshot = readSnapshot();
    if (!snapshot) return "I can't tell which chat this page is showing yet (the page may be changing). Try again in a moment.";

    const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const turnEl = start?.closest<HTMLElement>(TURN) ?? null;
    if (!turnEl) return 'This text is not part of a chat message, so there is nothing to explain.';

    const excluded = exclusionAt(node, turnEl.parentElement);
    if (excluded) {
      return excluded.reason
        ? REASONS[excluded.reason]
        : 'This is part of the page around the answer (a label, a source, a suggestion or a notice), not the answer itself, so there is nothing to explain.';
    }

    const messageEl = start?.closest(`${USER}, ${ASSISTANT}`);
    if (messageEl && snapshot.byElement.has(messageEl)) return null; // readable: nothing to explain away

    const view = snapshot.turns.find((t) => t.key === turnEl.id && turnEl.id !== '');
    let why: string;
    if (!isFinished(turnEl)) why = 'This message is still being written. Try again when it has finished.';
    else if (!view) why = "A message above this one is still being written, so it can't be placed yet. Try again when it has finished.";
    else if (!view.recognized) why = "I can't read this message: it has more than one question or answer, a layout I don't understand yet.";
    else why = "I can't read this part of the chat (an unfamiliar message layout). It may be a part of the answer I haven't seen yet.";

    // Structure only, never text: enough to capture the layout as a fixture and teach the adapter.
    console.info('[gloss-ai] cannot explain the selected part of the chat:', {
      why,
      turn: short(turnEl.id),
      finished: isFinished(turnEl),
      questions: turnEl.querySelectorAll(USER).length,
      answers: turnEl.querySelectorAll(ASSISTANT).length,
      selectedPath: pathFrom(start, turnEl),
    });
    return why;
  },

  getFormulaHighlight(range: Range): string | null {
    const formula = formulaSelected(range, formulaRootAt);
    return formula ? formulaSource(formula) : null;
  },

  getUnrecognizedRowIds(): string[] {
    // Debug only (the indexer logs it with the debug toggle on). Structure only, never text.
    const snapshot = readSnapshot();
    if (!snapshot) return [];
    const rows = snapshot.turns
      .filter((t) => !t.recognized)
      .map((t) => `turn ${short(t.key)} ${elementShape(t.element)} (more than one question or answer)`);
    if (snapshot.detached) rows.push(`${snapshot.turns.length} turns not connected to the indexed part of the chat`);
    // The live counterpart of the accounting test: text read from a component nobody has looked at,
    // or text the reader could not place. Either means a layout to capture and teach.
    for (const turn of snapshot.turns) {
      if (!turn.recognized) continue;
      const account = [...(turn.user ? accountUser(turn.user) : []), ...(turn.assistant ? accountAnswer(turn.assistant) : [])];
      // Where each odd piece sits, by tags and first classes (the accounting path), never its text.
      const odd = [
        ...new Set(account.filter((a) => a.mark === 'unread' || a.mark.startsWith('unfamiliar')).map((a) => `${a.mark} at ${a.path}`)),
      ];
      if (odd.length > 0) {
        rows.push(
          `turn ${short(turn.key)} ${elementShape(turn.element)}: ${odd.join('; ')} (unfamiliar parts are still read, unread text is left out; capture this layout)`,
        );
      }
    }
    return rows;
  },
};
