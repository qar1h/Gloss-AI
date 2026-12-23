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
// The 2026-12 layout (seen from about 2026-12-16; captures gemini-app-2026-12-*.html, v12 Task G). The
// layout is picked PER PAGE, by which root exists, never per turn; the old one is kept working.
//   - The scroll area is `[data-chat-scrollport]`; the conversation is the `article` inside it (its
//     aria-label is English text, so never selected by). A chat switch changes the address FIRST, keeps
//     the old chat's article for about 186 ms, then replaces the whole article (its parent stays).
//   - The messages are `section[data-test-id="user-query"]` and `section[data-test-id="model-response"]`,
//     in chat order. A turn is a question section and the answer section after it. Its identity is
//     the answer id, `r_<hex>` on the answer body `[data-model-response-turn-id]`, durable across
//     reloads and only present once the answer is partly written.
//   - Finished (decision 10 in this layout) = the answer section's `data-turn-status` is `settled` AND
//     the answer has its id. `pending` and `streaming` come before; any other value, or none, is
//     "still being written" (never read on a guess).
//   - Each answer section's own `jslog` names its chat (the same base64 format). That is the guard,
//     judged per article: during a switch the old article names the old chat, so the page waits.
//   - Turns are never unmounted, but each has `content-visibility: auto`: off screen it has no
//     rendered text. Everything here reads the DOM (text nodes, walks), never rendered text or layout.
//   - Classes are generated: no rule for this layout uses one.
//
// The glue below (snapshot, tracker, generation, order status) is COPIED from chatgpt.ts, not shared
// (decision 5): extracting it is its own small version later, with both sites' tests passing.

import type { QuestionLookup, RecentLookup, SiteAdapter, SiteMessage, SiteTextMessage } from './types';
import type { Block } from '../rag/types';
import type { OrderStatus } from '../context/types';
import { elementShape } from './structure';
import { blocksToText } from '../rag/chunker'; // relative on purpose: loadable under vitest
import { NAMESPACE_SEPARATOR } from '../rag/namespace';
import {
  ANSWER_BODY,
  ANSWER_SECTION,
  OUTSIDE_ANSWER_BODY,
  QUESTION_SECTION,
  accountAnswer,
  accountUser,
  adjustSelectionAroundChips,
  answerBlocks,
  exclusionAt,
  formulaRootAt,
  formulaSource,
  paragraphElementFor,
  paragraphText,
  questionSelection,
  selectionLines,
  selectionWithoutExcluded,
  stepOf,
  userBlocks,
  type ExclusionReason,
  type TextAccount,
} from './geminiAppBlocks';
import { formulaSelected, highlightAfterMove, skippedText, trimToReadable } from './formulaSelection';
import { chipRects } from './selectionChips';
import { TurnSequence, isLocalPosition, positionOf, type Role } from './turnSequence';

// The old layout (v11).
const OLD_ROOT = 'infinite-scroller[data-test-id="chat-history-container"]';
const OLD_TURN = 'div.conversation-container';
const OLD_USER = 'user-query';
const OLD_ASSISTANT = 'model-response';
const FINISHED_FOOTER = '.response-footer.complete';
const PENDING = '.pending';
const INFO_LINE = 'response-info-line';
// The 2026-12 layout.
const SCROLLPORT = '[data-chat-scrollport]';
const CONVERSATION = `${SCROLLPORT} article`;
const TURN_STATUS = 'data-turn-status';
const ANSWER_ID = 'data-model-response-turn-id';
/** The status line inside an answer body ("You stopped this response"); drives a note only. */
const STATUS_NOTICE = '[data-suppress-highlight-to-ask][role="status"]';
const KNOWN_STATUSES: ReadonlySet<string> = new Set(['pending', 'streaming', 'settled']);
/** Attribute changes that can finish a turn: the old layout's classes, the 2026-12 layout's status and id. */
const OBSERVED_ATTRIBUTES = ['class', TURN_STATUS, ANSWER_ID];
/**
 * The site's own "Ask Gemini" chip on a selection, in either layout (a page shows one). Only ever moves
 * our Explain button (getSelectionChipRects); its `data-side` decides nothing else.
 * - The old layout (fixture gemini-app-chip.html, P2 2026-12-13): the button in `highlight-to-ask-menu`.
 * - The 2026-12 layout (fixture gemini-app-chip-2026-12.html, the toolbar; where it lives from the Task G
 *   probe, 2026-12-19): a portal at the end of <body>, `div[data-base-ui-portal] >
 *   div[role="presentation"][data-side] > div[role="toolbar"]`. Such portals also hold tooltips and
 *   source popovers, so the whole path is required: a positioned presentation layer whose child is a
 *   toolbar. Its classes are generated and its label is English, so neither is used.
 */
const SELECTION_CHIP = 'highlight-to-ask-menu button, [data-base-ui-portal] > [role="presentation"][data-side] > [role="toolbar"]';
// Either layout.
const USER = `${OLD_USER}, ${QUESTION_SECTION}`;
const ASSISTANT = `${OLD_ASSISTANT}, ${ANSWER_SECTION}`;
const MESSAGE = `${USER}, ${ASSISTANT}`;

/** Per page load: positions only mean something within it (see the generation). */
const LOADED = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const sequences = new Map<string, TurnSequence>();
/** The sticky note after a TurnSequence conflict: about the whole page load, so OrderStatus.pageWideNote too. */
export const CHANGED_EARLIER_NOTE =
  'this chat changed earlier on this page in an unexpected way, so the index was rebuilt from what is on the page';

/** A turn as the page shows it, in either layout. */
interface PageTurn {
  /** Its identity: the old layout's turn id, the 2026-12 layout's answer id. '' while it has none. */
  key: string;
  /** The element that stands for it in debug descriptions (its structure only). */
  element: HTMLElement;
  user: HTMLElement | null;
  assistant: HTMLElement | null;
  /** False when it has more than one question or answer (or answer body): we cannot say which is which. */
  recognized: boolean;
  /** Decision 10, per layout. */
  finished: boolean;
  /** The chat its own carrier names, or null. */
  chatId: string | null;
  /** For the debug log only: how many questions and answers (answer bodies) it holds. */
  questions: number;
  answers: number;
}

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

/**
 * The chat id in the URL: `/app/<hex>` anywhere in the path (a second account adds `/u/N/` before
 * it), the query string ignored. A brand-new chat (`/app`) has none, and then the adapter does nothing.
 */
function conversationIdFromUrl(): string | null {
  return location.pathname.match(/(?:^|\/)app\/([0-9a-f]{8,})(?:\/|$)/i)?.[1]?.toLowerCase() ?? null;
}

/** The chat a `jslog` names: base64 after `BardVeMetadataKey:`, decoding to `[["r_<turn>","c_<chat>",…`. */
function chatIdFromJslog(jslog: string | null | undefined): string | null {
  const encoded = jslog?.match(/BardVeMetadataKey:([A-Za-z0-9+/=_-]+)/)?.[1];
  if (!encoded) return null;
  try {
    const head = (JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))) as unknown[][])[0]?.[1];
    return typeof head === 'string' && /^c_[0-9a-f]+$/i.test(head) ? head.slice(2).toLowerCase() : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// The old layout (v11): `infinite-scroller` > `div.conversation-container` turns.

/** Decision 10: an id, an answer whose footer says complete, and nothing still arriving. */
function isOldTurnFinished(turn: Element): boolean {
  if (!turn.id) return false;
  const answer = turn.querySelector(OLD_ASSISTANT);
  return !!answer && answer.querySelector(FINISHED_FOOTER) !== null && turn.querySelector(PENDING) === null;
}

/**
 * The chat a turn belongs to, from ONE carrier: its own answer's `response-container`, whose `jslog`
 * decodes to `[["r_<turn>","c_<chat>",…` (every turn of all 12 fixtures has exactly one). Scoped to
 * that element on purpose (v11 review, Important 3, the B4 lesson): another chat named by something
 * inside an answer must not decide which chat the page is. Null for a turn with no such carrier yet.
 */
function chatIdOfOldTurn(turn: Element): string | null {
  return chatIdFromJslog(turn.querySelector(`${OLD_ASSISTANT} response-container[jslog]`)?.getAttribute('jslog'));
}

function oldTurn(el: HTMLElement): PageTurn {
  const users = el.querySelectorAll<HTMLElement>(OLD_USER);
  const assistants = el.querySelectorAll<HTMLElement>(OLD_ASSISTANT);
  return {
    key: el.id,
    element: el,
    user: users[0] ?? null,
    assistant: assistants[0] ?? null,
    recognized: users.length <= 1 && assistants.length <= 1,
    finished: isOldTurnFinished(el),
    chatId: chatIdOfOldTurn(el),
    questions: users.length,
    answers: assistants.length,
  };
}

function oldTurnsIn(root: Element): PageTurn[] {
  return Array.from(root.querySelectorAll<HTMLElement>(OLD_TURN))
    .filter((t) => !t.parentElement?.closest(OLD_TURN))
    .map(oldTurn);
}

// ---------------------------------------------------------------------------------------------
// The 2026-12 layout: question and answer sections in an `article`.

const statusLogged = new Set<string>(); // diagnostic only, never read back to decide anything

/** An answer status as a log may show it: a short site keyword as is, anything else never (it could be text). */
function shownStatus(status: string | null): string {
  return status === null ? '(none)' : /^[\w-]{1,32}$/.test(status) ? status : '(an unexpected format)';
}

/** Logs an answer status nobody has seen, once per value: the value only (a site keyword), never text. */
function noteStatus(status: string | null): void {
  if (status !== null && KNOWN_STATUSES.has(status)) return;
  const shown = shownStatus(status);
  if (statusLogged.has(shown)) return;
  statusLogged.add(shown);
  console.info(`[gloss-ai] Gemini app: an answer has the status ${shown}, which I don't know, so it is treated as still being written.`);
}

/**
 * A question section and the answer section after it (either may be missing). The identity is the
 * answer id; finished = `settled` AND that id (decision 10 for this layout). The chat comes from ONE
 * carrier, the answer section's own `jslog` (the B4 lesson: a chat named by something inside the
 * answer, such as a code block's jslog, never decides which chat the page is).
 */
function newTurn(user: HTMLElement | null, answer: HTMLElement | null): PageTurn {
  const bodies = answer ? answer.querySelectorAll(ANSWER_BODY) : [];
  const key = (bodies[0]?.getAttribute(ANSWER_ID) ?? '').replace(/^r_/, '');
  const status = answer ? answer.getAttribute(TURN_STATUS) : null;
  if (answer) noteStatus(status);
  return {
    key,
    element: (answer ?? user)!,
    user,
    assistant: answer,
    recognized: bodies.length <= 1,
    finished: !!answer && status === 'settled' && key !== '',
    chatId: answer ? chatIdFromJslog(answer.getAttribute('jslog')) : null,
    questions: user ? 1 : 0,
    answers: bodies.length,
  };
}

/**
 * The turns of a conversation, paired in chat order: each question with the answer section right
 * after it. A question with no answer after it (the newest, being sent; or one in the middle, never
 * seen) is a turn of its own with no answer, so it is unfinished and the window stops there. An answer
 * with no question before it (never seen) is a turn with no question.
 */
function newTurnsIn(article: Element): PageTurn[] {
  const sections = Array.from(article.querySelectorAll<HTMLElement>(`${QUESTION_SECTION}, ${ANSWER_SECTION}`)).filter(
    (s) => !s.parentElement?.closest(`${QUESTION_SECTION}, ${ANSWER_SECTION}`),
  );
  const turns: PageTurn[] = [];
  let question: HTMLElement | null = null;
  for (const section of sections) {
    if (section.matches(QUESTION_SECTION)) {
      if (question) turns.push(newTurn(question, null));
      question = section;
    } else {
      turns.push(newTurn(question, section));
      question = null;
    }
  }
  if (question) turns.push(newTurn(question, null));
  return turns;
}

// ---------------------------------------------------------------------------------------------
// The layout of this page.

interface Layout {
  /** Every tree that could be the chat; each is judged on its own by the chat guard. */
  roots(): Element[];
  turns(root: Element): PageTurn[];
  /** What the indexer and the tracker watch for a chosen tree (or for none yet). */
  watchTarget(root: Element | null): HTMLElement | null;
  /** The turn holding `el`, from the page as it is now, or null. */
  turnAt(el: Element): PageTurn | null;
  /** Whether `el` (in no message) lies inside a turn, beside its question and answer. */
  inTurn(el: Element): boolean;
}

const OLD_LAYOUT: Layout = {
  roots: () => Array.from(document.querySelectorAll(OLD_ROOT)),
  turns: oldTurnsIn,
  watchTarget: (root) => (root as HTMLElement | null) ?? document.querySelector<HTMLElement>(OLD_ROOT),
  turnAt: (el) => {
    const turn = el.closest<HTMLElement>(OLD_TURN);
    return turn ? oldTurn(turn) : null;
  },
  // The turn element holds the question and the answer, and beside them (gemini-app-three-turns.html) an
  // empty placeholder and an empty disclaimers element after the answer.
  inTurn: (el) => el.closest(OLD_TURN) != null,
};

const NEW_LAYOUT: Layout = {
  roots: () => Array.from(document.querySelectorAll(CONVERSATION)).filter((a) => !a.parentElement?.closest('article')),
  turns: newTurnsIn,
  // The scroll area, not the article: a chat switch replaces the article and keeps the scroll area,
  // so what watches it sees the new chat arrive (and never holds on to a removed article).
  watchTarget: (root) => (root?.closest<HTMLElement>(SCROLLPORT) ?? document.querySelector<HTMLElement>(SCROLLPORT)) || null,
  turnAt: (el) => {
    const section = el.closest(`${QUESTION_SECTION}, ${ANSWER_SECTION}`);
    const article = section?.closest(CONVERSATION);
    if (!section || !article) return null;
    return newTurnsIn(article).find((t) => t.user === section || t.assistant === section) ?? null;
  },
  // No element stands for a turn here: inside the smallest element that holds both of a turn's sections
  // (gemini-app-2026-12-content.html: `div[id] > div > section, section`, nothing else beside them).
  inTurn: (el) => {
    const article = el.closest(CONVERSATION);
    if (!article) return false;
    return newTurnsIn(article).some((t) => {
      if (!t.user || !t.assistant) return false;
      let around: Element | null = t.user.parentElement;
      while (around && !around.contains(t.assistant)) around = around.parentElement;
      return around !== null && around !== article && around.contains(el);
    });
  },
};

/** Picked per page, by which root exists, never per turn. */
function layout(): Layout {
  return document.querySelector(SCROLLPORT) ? NEW_LAYOUT : OLD_LAYOUT;
}

/**
 * Which tree on the page is the URL's chat. Judged PER TREE (the ChatGPT B4 lesson: a guard must be
 * scoped to the tree it protects, and must recover the moment nothing disagrees):
 *   'yes'     its turns name chats, and all of them are this chat;
 *   'no'      one of its turns names another chat;
 *   'unknown' no turn names a chat (a first turn still arriving).
 * Empty trees (the old layout always has an empty scroller) are never candidates. Pure: nothing is
 * remembered between calls.
 */
interface RootChoice {
  root: Element | null;
  /** The chosen tree's turns, as read for the choice. */
  turns: PageTurn[];
  /** The distinct chat ids per non-empty tree, for the diagnostic log only. */
  seen: string[][];
}

function chooseRoot(conversationId: string, page: Layout): RootChoice {
  const named = page
    .roots()
    .map((root) => ({ root, turns: page.turns(root) }))
    .filter((n) => n.turns.length > 0)
    .map((n) => ({ ...n, ids: new Set(n.turns.map((t) => t.chatId).filter((id): id is string => id !== null)) }));
  const seen = named.map((n) => [...n.ids].map(short));
  const yes = named.find((n) => n.ids.size > 0 && [...n.ids].every((id) => id === conversationId));
  if (yes) return { root: yes.root, turns: yes.turns, seen };
  const unknown = named.filter((n) => n.ids.size === 0);
  if (unknown.length === 1 && named.length === 1) {
    // Accepted unchecked. Normal for a first turn still arriving; if finished turns name no chat, the
    // jslog format has probably changed and the guard is off, so say so once (never silently).
    const only = unknown[0]!;
    if (!uncheckedLogged.has(conversationId) && only.turns.some((t) => t.finished)) {
      uncheckedLogged.add(conversationId);
      console.warn('[gloss-ai] Gemini app: finished turns on this page name no chat, so the check that the page shows chat ' + short(conversationId) + ' is off. The page layout may have changed.');
    }
    return { root: only.root, turns: only.turns, seen };
  }
  return { root: null, turns: [], seen };
}

const uncheckedLogged = new Set<string>(); // diagnostic only, never read back to decide anything

/**
 * The text pieces of a turn that a layout nobody has captured would show (the live counterpart of the
 * accounting test): read from an unfamiliar part, unread, or (2026-12) beside the answer body, which a
 * named rule leaves out though no fixture needed it, so whatever it is, it is new.
 */
function oddParts(turn: TurnView): TextAccount[] {
  const account = [...(turn.user ? accountUser(turn.user) : []), ...(turn.assistant ? accountAnswer(turn.assistant) : [])];
  const beside = `excluded ${OUTSIDE_ANSWER_BODY.name}`;
  return account.filter((a) => a.mark === 'unread' || a.mark.startsWith('unfamiliar') || a.mark === beside);
}

// Diagnostic only, never read back to decide anything: chats already reported this page load, and the
// turns of each chat already looked at (each finished turn is accounted once, not on every read).
const oddReported = new Set<string>();
const oddChecked = new Map<string, Set<string>>();

/**
 * Says once per chat per page load, debug toggle or not, that the chat holds parts no capture shows
 * (the review's M4: with the toggle off a new layout would otherwise pass in silence). Structure only:
 * the kinds of part (tag or attribute names) and counts, never text. Where each piece sits stays in the
 * debug log (`getUnrecognizedRowIds`).
 */
function reportOddParts(chat: string, turns: TurnView[]): void {
  if (oddReported.has(chat)) return;
  let checked = oddChecked.get(chat);
  if (!checked) {
    checked = new Set();
    oddChecked.set(chat, checked);
  }
  const kinds = new Map<string, number>();
  let odd = 0;
  for (const turn of turns) {
    if (!turn.recognized || checked.has(turn.key)) continue;
    checked.add(turn.key);
    const parts = oddParts(turn);
    if (parts.length === 0) continue;
    odd += 1;
    for (const part of parts) kinds.set(part.mark, (kinds.get(part.mark) ?? 0) + 1);
  }
  if (odd === 0) return;
  oddReported.add(chat);
  const summary = [...kinds].map(([kind, count]) => `${kind} (${count} piece${count === 1 ? '' : 's'} of text)`).join(', ');
  // Info, not a warning: nothing failed, it is a heads-up to capture a layout (asked for 2026-12-20).
  console.info(
    `[gloss-ai] Gemini app: ${odd} turn${odd === 1 ? '' : 's'} of chat ${short(chat)} hold${odd === 1 ? 's' : ''} parts no captured layout shows: ${summary}. ` +
      'Unfamiliar parts are still read; unread text and text beside the answer body are left out. ' +
      'Turn on debug logging in the options to see where they sit, and capture this chat. (Said once per chat.)',
  );
}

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
  trackerObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [TURN_STATUS, ANSWER_ID] });
  trackedRoot = root;
}

/** Reads the turns and places them in this chat's frame. Cheap, and idempotent for an unchanged page. */
function readSnapshot(): Snapshot | null {
  const conversationId = conversationIdFromUrl();
  if (!conversationId) return null;

  const page = layout();
  const choice = chooseRoot(conversationId, page);
  track(page.watchTarget(choice.root));
  if (!choice.root) {
    // Includes the moment during a chat switch when no turn is mounted: "not ready", never "empty".
    const signature = JSON.stringify([conversationId, choice.seen]);
    if (signature !== waitingLogged) {
      waitingLogged = signature; // diagnostic only, never read back to decide anything
      console.info(
        '[gloss-ai] waiting for the page to show chat ' + short(conversationId) + '; chats on the page, per ' + (page === NEW_LAYOUT ? 'conversation' : 'scroller') + ':',
        choice.seen,
      );
    }
    return null;
  }
  waitingLogged = '';

  // The window stops at the first turn that is unfinished or has no id: such a turn is the tail
  // (one answer is written at a time) and is not numbered until it is finished.
  const all = choice.turns;
  const cut = all.findIndex((t) => !t.finished || !t.key);
  const placed = cut === -1 ? all : all.slice(0, cut);
  // Every turn on the page, '' for one with no id yet: what is forgotten, what anchors the window and
  // whether the chat was replaced are judged on the page, not on the cut window (review, Important 2).
  const pageIds = all.map((t) => t.key);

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
    placed.map((t) => t.key),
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
  placed.forEach((t, i) => {
    const view: TurnView = {
      key: t.key,
      element: t.element,
      slot: observation.slots[i]!,
      user: t.user,
      assistant: t.assistant,
      recognized: t.recognized,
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
  try {
    reportOddParts(conversationId, turns); // a log only: if it ever throws, the read must still go on
  } catch {
    // nothing: the report is a diagnostic, never part of what is read
  }

  return { conversationId, sequence, turns, detached: observation.detached, whole: cut === -1, tailIsNew, byId, byElement };
}

function roleOf(el: Element): Role | null {
  if (el.matches(USER)) return 'user';
  if (el.matches(ASSISTANT)) return 'assistant';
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
 * Decision 11: a stopped answer is read like any other; the popup says so. The signal (the old layout's
 * info line under the answer; the 2026-12 layout's status notice inside the answer body) only ever
 * drives this note, never what is read: a site signal that might misfire may only drive a note. The
 * line can carry other messages, and its wording is translated, so an English "stopped" is a best
 * effort and any other such line gets the general note.
 */
function infoLineNote(answer: Element): string | null {
  const line = answer.querySelector(`${INFO_LINE}, ${STATUS_NOTICE}`);
  if (!line) return null;
  return /\bstopped\b/i.test(line.textContent ?? '')
    ? 'this answer was stopped before it finished'
    : 'there is a status line under this answer, so it may not be complete';
}

/**
 * The one refusal getMessageForNode makes for a part of a message: `node` is inside an excluded part of it
 * (code the model ran, a card, an image, the thinking panel, a label, a list marker, …). Shared with
 * adjustSelection, which moves an end out of exactly these parts (Task 15c fix 1), so the two cannot drift
 * apart (a refused start that is never moved would bring live check 16 back).
 */
function inExcludedPart(node: Node): boolean {
  const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
  const element = start?.closest(MESSAGE);
  return !!element && exclusionAt(node, element) !== null;
}

/**
 * A point in a turn beside its messages: in neither its question nor its answer, but inside the turn (the
 * gap between the two, the empty placeholder under an old-layout answer). Nothing there is read. Structure
 * only (the v12 spacer fix, 2026-12-24, first seen on ChatGPT).
 */
function besideMessages(node: Node): boolean {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return !!el && el.closest(MESSAGE) == null && layout().inTurn(el);
}

/**
 * The one refusal getMessageForNode makes: a point beside the messages of a turn, or inside an excluded
 * part of a message. Shared with adjustSelection, which moves an end out of exactly these places (Task 15c
 * fix 1; the spacer fix), so the two cannot drift apart.
 */
function notRead(node: Node): boolean {
  return besideMessages(node) || inExcludedPart(node);
}

const REASONS: Record<ExclusionReason, string> = {
  thinking: "This is the model's thinking, not its answer, so I don't explain it. Highlight text in the answer instead.",
  card: "This is an interactive card, which I don't read. Highlight the text around it instead.",
  image: "Images and their captions are out of scope, so I can't explain this. Highlight text in the answer instead.",
  'ran-code': "This is code the model ran to work out its answer (with its output), which I don't read. Highlight the answer's text instead.",
};

/** Steps (stepOf: tags, given class names, data-* attribute names) from a selection up to its message, innermost first. Never text. */
function pathFrom(start: Element | null, turn: Element): string[] {
  const path: string[] = [];
  for (let el: Element | null = start; el && path.length < 16; el = el.parentElement) {
    path.push(stepOf(el));
    if (el === turn) break;
  }
  return path;
}

function short(key: string): string {
  return key.length > 12 ? `${key.slice(0, 8)}…` : key;
}

/** The highlight for a selection read as it is. */
function highlightOf(range: Range): string | null {
  const formula = formulaSelected(range, formulaRootAt);
  if (formula) return formulaSource(formula);
  // In a 2026-12 question: the selected lines with their breaks and indentation (code in a question).
  const typed = questionSelection(range);
  if (typed) return typed.text;
  // Not one formula: the selection's own text, unless it covers a part the reader leaves out (a
  // source chip, a code label), whose text is then dropped (null when it covers none).
  return selectionWithoutExcluded(range);
}

/** The quote for a selection read as it is: what the prompt sends (a selection that is all one formula is its source too). */
function quoteOf(range: Range): string | null {
  const formula = formulaSelected(range, formulaRootAt);
  return formula ? formulaSource(formula) : selectionWithoutExcluded(range);
}

/** A selection with an end beside the messages of a turn (adjustSelection moves it). */
function endsBesideMessages(range: Range): boolean {
  return !!range.startContainer && !!range.endContainer && (besideMessages(range.startContainer) || besideMessages(range.endContainer));
}

/**
 * The words of a moved selection, for when they need no cleaning but the move skipped text (a named
 * exclusion beside the messages; highlightAfterMove): a 2026-12 question's lines as typed, else the
 * reader's lines (one block, nothing dropped). Never the range's own text, which has no line break between
 * a question's or an answer's line elements.
 */
function wordsAsTheBrowserShowsThem(words: Range): string | null {
  return questionSelection(words)?.text ?? selectionLines(words);
}

export const geminiAppAdapter: SiteAdapter = {
  getMessageForNode(node: Node): SiteMessage | null {
    // Beside the messages of a turn, or inside an excluded part (thinking, a card, a source title, a
    // suggested question, …): not the message's content, so not explainable. explainBlockedReason says why.
    if (notRead(node)) return null;
    const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const element = start?.closest<HTMLElement>(MESSAGE);
    if (!element) return null;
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
      // A selection across blocks: the same cleaned, line-keeping text as ChatGPT's and claude.ai's (Task 15 P).
      const lines = selectionLines(range);
      if (lines) return lines;
    }
    const query = start?.closest(USER);
    if (query) {
      const typed = questionSelection(range); // 2026-12: line by line, so no line is glued to the next
      if (typed) return typed.paragraph;
      const selected = collapse(range.toString());
      const hit = userBlocks(query).find((b) => collapse(b.text).includes(selected));
      if (hit) return hit.text;
    }
    // A selection over several blocks: its own text, without the parts the reader leaves out.
    return collapse(selectionWithoutExcluded(range) ?? range.toString());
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
    // The old layout: the turn. The 2026-12 layout: the conversation (a question's answer is a sibling
    // section, and the status and id are on the answer).
    const observer = new MutationObserver(() => onUpdate());
    observer.observe(el.closest(OLD_TURN) ?? el.closest(CONVERSATION) ?? el, {
      attributes: true,
      attributeFilter: OBSERVED_ATTRIBUTES,
      childList: true,
      subtree: true,
      characterData: true,
    });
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
    // The old layout: the chosen scroller. The 2026-12 layout: the scroll area around the chosen
    // conversation, which a chat switch keeps while it replaces the conversation, so the indexer's
    // observer stays on the live page.
    const conversationId = conversationIdFromUrl();
    const page = layout();
    const target = page.watchTarget(conversationId ? chooseRoot(conversationId, page).root : null);
    track(target);
    return target;
  },

  // The finish: the old layout's footer gains `complete` and `.pending` goes away (classes); the
  // 2026-12 layout's answer gets its id and its status turns `settled`.
  observedAttributes: OBSERVED_ATTRIBUTES,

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
    const turn = layout().turnAt(el);
    return !turn || !turn.finished;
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
    const page = layout();
    const turn = start ? page.turnAt(start) : null;
    if (!turn || !start) return 'This text is not part of a chat message, so there is nothing to explain.';

    // Up to (not past) the tree around the turn: the old layout's turn element (its disclaimer sits
    // beside the answer, in the turn), the 2026-12 layout's conversation.
    const within = page === NEW_LAYOUT ? start.closest(CONVERSATION) : turn.element.parentElement;
    const excluded = exclusionAt(node, within);
    if (excluded) {
      if (excluded.reason) return REASONS[excluded.reason];
      // A part of a question's own section (its copy and edit buttons, the Expand arrow, an attachment's
      // name) is not "around the answer" (Task 15b fix 4).
      if (start.closest(USER)) return 'This is part of the page around your question (a button or an attached file), not the question itself, so there is nothing to explain.';
      return 'This is part of the page around the answer (a label, a source, a suggestion or a notice), not the answer itself, so there is nothing to explain.';
    }

    const messageEl = start.closest(MESSAGE);
    if (messageEl && snapshot.byElement.has(messageEl)) return null; // readable: nothing to explain away

    const view = snapshot.turns.find((t) => t.key === turn.key && turn.key !== '');
    let why: string;
    if (!turn.finished || !turn.key) why = 'This message is still being written. Try again when it has finished.';
    else if (!view) why = "A message above this one is still being written, so it can't be placed yet. Try again when it has finished.";
    else if (!view.recognized) why = "I can't read this message: it has more than one question or answer, a layout I don't understand yet.";
    else why = "I can't read this part of the chat (an unfamiliar message layout). It may be a part of the answer I haven't seen yet.";

    // Structure only, never text: enough to capture the layout as a fixture and teach the adapter.
    console.info('[gloss-ai] cannot explain the selected part of the chat:', {
      why,
      turn: short(turn.key),
      finished: turn.finished,
      ...(page === NEW_LAYOUT ? { status: shownStatus(turn.assistant?.getAttribute(TURN_STATUS) ?? null) } : {}),
      questions: turn.questions,
      answers: turn.answers,
      selectedPath: pathFrom(start, messageEl ?? turn.element),
    });
    return why;
  },

  getFormulaHighlight(range: Range): string | null {
    // An end beside the messages of a turn (the spacer fix): the words the selection reaches, exactly as if
    // it had started (ended) on them (highlightAfterMove).
    const words = endsBesideMessages(range) ? geminiAppAdapter.adjustSelection!(range) : range;
    return highlightAfterMove(range, words, highlightOf, wordsAsTheBrowserShowsThem);
  },

  getSelectionText(range: Range): string | null {
    const words = endsBesideMessages(range) ? geminiAppAdapter.adjustSelection!(range) : range;
    return highlightAfterMove(range, words, quoteOf, wordsAsTheBrowserShowsThem);
  },

  adjustSelection(range: Range): Range {
    // A chip edge moves outside the chip; an end still inside an excluded part moves onto the readable
    // text the selection holds, so only a selection wholly inside a part gets its reason (Task 15c fix 1).
    // An end beside the messages of a turn moves onto them the same way (the spacer fix), unless it would
    // skip text that no exclusion names: that may be a part of the chat we have not seen, so it keeps the
    // unfamiliar-layout reason and its log.
    const chipsMoved = adjustSelectionAroundChips(range);
    const moved = trimToReadable(
      chipsMoved,
      notRead, // the very refusal getMessageForNode makes
      (node) => node.parentElement?.closest(MESSAGE) != null,
    );
    return moved === chipsMoved || skippedText(chipsMoved, moved).every((t) => t.parentElement?.closest(MESSAGE) != null || exclusionAt(t, null) !== null)
      ? moved
      : chipsMoved;
  },

  getSelectionChipRects(): DOMRect[] {
    return chipRects(SELECTION_CHIP);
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
      // Where each odd piece sits, by tags and first classes (the accounting path), never its text.
      const odd = [...new Set(oddParts(turn).map((a) => `${a.mark} at ${a.path}`))];
      if (odd.length > 0) {
        rows.push(
          `turn ${short(turn.key)} ${elementShape(turn.element)}: ${odd.join('; ')} (unfamiliar parts are still read; unread text and text beside the answer body are left out; capture this layout)`,
        );
      }
    }
    return rows;
  },
};
