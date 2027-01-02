// The chatgpt.com SiteAdapter. All ChatGPT-specific selectors live in this file and in
// chatgptBlocks.ts (message content) — each read off the captured fixtures in fixtures/chatgpt-*.html
// and checked against live probes, never guessed.
//
// Known shape of the page:
//   - The conversation is a virtualized list: a box with the whole chat's height, and inside it
//     only the turns near the viewport (3-12 of them, a contiguous run). `[data-turn-key]` is one
//     turn; its UUID is its only stable identity. The one exception to the contiguous run: a turn stays
//     mounted while a selection or a caret is in it, however far away it is (heldTurns.ts, cutIntoParts).
//   - A turn holds `[data-user-message-bubble]` (the question) and `[data-markdown-text-style="assistant-message"]` (the
//     answer body); `[data-talvt-turn-state]` is "complete" or "in_progress".
//   - There is NO absolute index in the DOM. `fallback-turn-N` renumbers as the window moves and
//     is deliberately not used. Positions come from sites/turnSequence.ts, and ids stay positional
//     numbers (user = even, the turn's answer = the next odd) so everything downstream is unchanged.
//
// Because positions are session-scoped here, the adapter reports a `generation` (the index is
// wiped when it changes) and an `OrderStatus` (so the popup can say when a window is not
// connected to what was indexed, or when the chat's order changed unexpectedly).

import type { QuestionLookup, RecentLookup, SiteAdapter, SiteMessage, SiteTextMessage } from './types';
import type { Block } from '../rag/types';
import type { OrderStatus } from '../context/types';
import { cutAtHeldTurns } from './heldTurns';
import { elementShape } from './structure';
import { blocksToText } from '../rag/chunker'; // relative on purpose: loadable under vitest, which has no `@/` alias
import { LOCAL_CHAT_PREFIX, NAMESPACE_SEPARATOR } from '../rag/namespace';
import {
  assistantBlocks,
  CODE_ABOVE_NOT_ON_PAGE,
  CODE_AREAS,
  CODE_BELOW_NOT_ON_PAGE,
  CODE_BETWEEN_NOT_ON_PAGE,
  PARTIAL_CODE_PLACEHOLDER,
  blockElementFor,
  tableRowFor,
  tableRowText,
  blockElementText,
  formulaRootAt,
  inCitation,
  inExcludedChrome,
  formulaSource,
  hasUnreadCode,
  userBlocks,
  widgetPartAt,
} from './chatgptBlocks';
import { acrossCellsOfOneRow, formulaSelected, highlightAfterMove, highlightWithFormulas, skippedText, trimToReadable } from './formulaSelection';
import { chipRects } from './selectionChips';
import { TurnSequence, isLocalPosition, positionOf, type Role } from './turnSequence';

/** What the mixed-selection rule needs from this site: KaTeX's drawn part, and the pills its reader drops. */
const MIXED = {
  glyphs: '.katex-html',
  // A citation pill, and a code block's header (language label, Run, Copy): the reader leaves both out.
  // The learning widget's live parts (captions, sliders, buttons) are left out as the reader leaves them
  // out; its own formula is read. No widget marker is written: it is the reader's note for a message, not
  // words the user selected.
  // And a turn's hidden role heading ("You said:", "ChatGPT said:"), which a drag across turns takes along (Task 15c fix round 2).
  leaveOut: (node: Text) => inCitation(node) || inExcludedChrome(node) || widgetPartAt(node) === 'unread' || inRoleHeading(node),
  // Code blocks only, as the reader decides them: an inline `code` in a sentence stays in its line (Task 15, I1).
  verbatim: CODE_AREAS,
  blankLines: '.cm-content .cm-line',
  gaps: { selector: '.cm-content .cm-gap', marker: CODE_BETWEEN_NOT_ON_PAGE },
};

const TURN = '[data-turn-key]';
const USER = '[data-user-message-bubble]';
// The answer element. It wraps the [data-dil-message-id] renderer in one layout and holds the blocks
// directly in another (fixtures/chatgpt-other-answer.html), so the renderer is not the anchor.
const ASSISTANT = '[data-markdown-text-style="assistant-message"]';
const TURN_STATE = '[data-talvt-turn-state]';

/**
 * A turn's hidden role heading for screen readers: an `h4` in the turn outside both its question and its answer,
 * "You said:" / "ChatGPT said:" (an `h4.sr-only` in every fixture with turns; newer captures add
 * `data-conversation-role`, chatgpt-conversation.html's question heading has only the class, so neither is
 * anchored on). The reader reads only the bubble and the answer, so it never read these (Task 15c fix round 2).
 */
function inRoleHeading(node: Node): boolean {
  const heading = node.parentElement?.closest('h4');
  return heading != null && heading.closest(TURN) != null && heading.closest(`${USER}, ${ASSISTANT}`) == null;
}
const CONVERSATION_ROOT = '[data-thread-find-target="conversation"]';
const DOM_CONVERSATION_ID = '[data-chatgpt-selection-conversation-id]';
/**
 * The site's own chip on a selection ("Ask ChatGPT", "Comment"; fixture chatgpt-chip.html, P2
 * 2026-12-13): `div[role="presentation"]` inside a fixed `div.z-floating-chat-annotation`. The weakest
 * anchor here, a named styling class (the chip has no data attribute); if it stops matching, our button
 * only goes back to its usual spot. Only ever moves our Explain button (getSelectionChipRects).
 */
const SELECTION_CHIP = '.z-floating-chat-annotation [role="presentation"]';
/**
 * Where that chip shows up. All three numbers were measured live on 2026-12-23 (1536x695): its left edge is
 * exactly the selection's start x; by default it sits ABOVE, 8 px above the first selected line (38 px for
 * its top, 30 tall, about 170 wide); it flips BELOW only when there is no room above, 9 px under the last
 * line. It arrives 1-2 s after the selection. Only a prediction, so the Explain button can be placed where
 * the chip will not come; a wrong guess only moves the button.
 */
const CHIP_PREDICTION = { width: 170, height: 30, above: 38, below: 9 };
/** Each predicted area is this much wider on BOTH sides, kept on purpose as slack for sub-pixel and font differences. */
const CHIP_X_MARGIN = 24;
// A brand-new chat, until the page is reloaded (fixtures/chatgpt-new-chat.html, 2026-12-08): every id
// in its tree is `local-chatgpt:<uuid>`, made up by the page, while the URL already shows the real
// id. Nothing on the page links the two (probed live: the tree, the composer and its wrapper all carry
// the temporary one; only the sidebar has the real one). See chooseRoot for how it is read.
const TEMPORARY_ID = /^local-chatgpt:([0-9a-z-]+)$/i;

/** Per page load: positions only mean something within it (see the generation). */
const LOADED = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const sequences = new Map<string, TurnSequence>();
/** The sticky note after a TurnSequence conflict: about the whole page load, so OrderStatus.pageWideNote too. */
export const CHANGED_EARLIER_NOTE =
  'this chat changed earlier on this page (for example an edit, or the page reordered it), so the index was rebuilt from what is on screen';

interface TurnView {
  key: string;
  /** The turn's own element (for debug descriptions of its structure). */
  element: HTMLElement;
  slot: number;
  user: HTMLElement | null;
  assistant: HTMLElement | null;
  /** False when the turn has more than one question or answer body: we cannot say which is which. */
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
  /** In page order. A turn with a local slot (isLocalPosition) is not connected to what was indexed. */
  turns: TurnView[];
  byId: Map<string, Entry>;
  byElement: Map<Element, string>;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isWriting(turn: Element): boolean {
  return turn.querySelector<HTMLElement>(TURN_STATE)?.dataset.talvtTurnState === 'in_progress';
}

function conversationIdFromUrl(): string | null {
  return location.pathname.match(/\/c\/([^/?#]+)/)?.[1] ?? null;
}

/**
 * Which conversation tree on the page is the one the URL is showing.
 *
 * After a sidebar switch the previous chat's tree can stay mounted (hidden) next to the new one, and
 * stale markers can sit elsewhere in the page. So the chat marker is judged PER TREE, and only the
 * tree that belongs to the URL's chat is read; whatever else the page still holds is ignored. (A
 * version that required every marker in the whole document to agree refused to read for as long as
 * one leftover element existed, which was until the page was reloaded.) A tree is:
 *   'yes'     it has markers and all of them are this chat's;
 *   'no'      one of its markers is another chat's, or it mixes chats (a half-finished render);
 *   'unknown' it has no markers (a chat with no answer yet).
 * Nothing here is remembered between calls: it is a pure function of the page as it is now.
 *
 * A brand-new chat's tree carries only a temporary id (TEMPORARY_ID) until a reload, so it is never
 * 'yes'. Such a tree NAMES ITSELF: when no tree is the URL's chat, a tree whose markers are all one
 * and the same temporary id is read as the chat `local-<uuid>`, whatever the URL says. Why this can't
 * put one chat's text into another chat's index or prompt:
 *  - its rows and its numbering are filed under its own temporary id, never under the URL's, so the
 *    one case the URL is wrong about (a sidebar click to chat Y while the new chat is still on
 *    screen) reads the new chat as itself, and Y's tree as Y once it arrives: two namespaces;
 *  - a temporary id is made by the page for one new chat and never names another;
 *  - a tree that mixes ids (a temporary one and any other) is never read: that is what a tree being
 *    replaced by another chat's looks like. Two trees with temporary ids are not read either;
 *  - every prompt is built from the one chosen tree plus the rows filed under that same id.
 * No link from the temporary id to the real one is guessed (that needed sidebar timing, which
 * cannot rule out a lazily loaded or hidden sidebar). After a reload the tree carries the real id
 * and the chat is read under it, as any other; the temporary rows are removed later (rag/namespace.ts,
 * purgePrefix).
 */
interface RootChoice {
  root: Element | null;
  /** The chat the chosen tree belongs to: the URL's, or `local-<uuid>` for a brand-new chat. */
  chat: string | null;
  /** True when a tree with a temporary id is on the page but could not be read (mixed, or two). */
  temporaryRefused: boolean;
  /** The distinct chat ids found on the page, per tree, for the diagnostic log only. */
  seen: string[][];
}

function idsIn(root: Element): string[] {
  return Array.from(root.querySelectorAll<HTMLElement>(DOM_CONVERSATION_ID))
    .map((el) => el.dataset.chatgptSelectionConversationId)
    .filter((id): id is string => !!id);
}

function chooseRoot(urlChat: string | null): RootChoice {
  const found = Array.from(document.querySelectorAll(CONVERSATION_ROOT));
  const candidates: Element[] = found.length > 0 ? found : document.body ? [document.body] : [];
  const trees = candidates.map((root) => ({ root, ids: new Set(idsIn(root)) }));
  const seen = trees.map((t) => Array.from(t.ids).map(short));
  const choose = (root: Element | null, chat: string | null, temporaryRefused = false) => ({ root, chat, temporaryRefused, seen });

  if (urlChat) {
    const yes = trees.find((t) => t.ids.size > 0 && Array.from(t.ids).every((id) => id === urlChat));
    if (yes) return choose(yes.root, urlChat);
  }
  const withTemporary = trees.filter((t) => Array.from(t.ids).some((id) => TEMPORARY_ID.test(id)));
  const selfNamed = withTemporary.filter((t) => t.ids.size === 1);
  if (urlChat) {
    const unknown = trees.filter((t) => t.ids.size === 0);
    if (unknown.length === 1) return choose(unknown[0]!.root, urlChat);
  }
  if (withTemporary.length === 1 && selfNamed.length === 1) {
    const uuid = TEMPORARY_ID.exec(Array.from(selfNamed[0]!.ids)[0]!)![1]!;
    return choose(selfNamed[0]!.root, `${LOCAL_CHAT_PREFIX}${uuid}`);
  }
  return choose(null, null, withTemporary.length > 0);
}

let waitingLogged = '';

let trackedRoot: Element | null = null;
let trackerObserver: MutationObserver | null = null;
let trackerTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Looks at the window every time the list changes, not only when the indexer or a click happens
 * to ask. The frame is built from windows that overlap; the indexer is debounced by 800 ms, so
 * fast scrolling would skip windows and lose overlaps that the live probes (sampling every
 * 150 ms) did see. Throttled, and it never touches the page.
 */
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

/**
 * The turns that hold, or have held, the selection since they were mounted (their keys). Earlier ones
 * count because ChatGPT drops a turn a moment after the selection leaves it (still there at some point
 * within 54 ms, probed live), and in that moment nothing on the page says why it is there. Harmless to
 * remember: a held turn only matters beside a large gap (heldTurns.ts).
 */
const heldKeys = new Set<string>();
let selectionWatched: Document | null = null;

/** Adds the turns of `turns` that the selection touches now: every one in its range, or a caret's own turn. */
function noteHeldTurns(turns: Iterable<HTMLElement>): void {
  const selection = document.getSelection?.();
  if (!selection || selection.rangeCount === 0) return;
  const ranges = Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i));
  for (const turn of turns) {
    if (turn.dataset.turnKey && ranges.some((range) => range.intersectsNode(turn))) heldKeys.add(turn.dataset.turnKey);
  }
}

/** Notes the held turns on every selection change too, so one that is gone before the next read is not missed. */
function watchSelection(): void {
  if (selectionWatched === document) return;
  selectionWatched = document;
  document.addEventListener('selectionchange', () => noteHeldTurns(document.querySelectorAll<HTMLElement>(TURN)));
}

/** The distance from the bottom of one turn to the top of the next; null when either is not laid out. */
function gapBetween(upper: HTMLElement, lower: HTMLElement): number | null {
  const a = upper.getBoundingClientRect();
  const b = lower.getBoundingClientRect();
  return a.height > 0 && b.height > 0 ? b.top - a.bottom : null;
}

/** `mounted` cut where turns are missing because a held turn is far from the rest (see heldTurns.ts). */
function cutIntoParts(mounted: HTMLElement[]): { parts: string[][]; main: number } {
  const keys = mounted.map((t) => t.dataset.turnKey ?? '');
  const { starts, main } = cutAtHeldTurns(
    keys.map((key) => heldKeys.has(key)),
    (i) => gapBetween(mounted[i - 1]!, mounted[i]!),
  );
  return { parts: starts.map((start, p) => keys.slice(start, starts[p + 1])), main };
}

/** Reads the mounted turns and places them in this chat's frame. Cheap, and idempotent for an unchanged window. */
function readSnapshot(): Snapshot | null {
  const urlChat = conversationIdFromUrl();

  // Mid-navigation the URL and the page can briefly disagree about which chat this is. Feeding
  // one chat's turns into another's frame would be a well-formed but wrong index, so wait: read
  // only the tree that belongs to the URL's chat, or a brand-new chat's tree under its own temporary
  // id (see chooseRoot), and nothing if there is none yet.
  const choice = chooseRoot(urlChat);
  track(choice.root);
  const conversationId = choice.chat;
  if (!choice.root || !conversationId) {
    if (!urlChat && !choice.temporaryRefused) return null; // no chat on this page yet
    const signature = JSON.stringify([urlChat, choice.seen]);
    if (signature !== waitingLogged) {
      // Diagnostic only (never read back to decide anything): which chats the page still shows.
      waitingLogged = signature;
      console.info('[gloss-ai] waiting for the page to show chat ' + short(urlChat ?? '(none in the URL)') + '; chats still on the page, per tree:', choice.seen);
    }
    return null;
  }
  waitingLogged = '';

  // The window handed to the frame stops at the first turn still being written: its key may change
  // when it finishes, and what follows it is not consecutive with anything we trust.
  const all = Array.from(choice.root.querySelectorAll<HTMLElement>(TURN));
  const writing = all.findIndex(isWriting);
  const mounted = writing === -1 ? all : all.slice(0, writing);

  // Held turns are noted over ALL mounted turns: a caret can be placed in an answer still being written.
  watchSelection();
  noteHeldTurns(all);
  const keysOnPage = new Set(all.map((t) => t.dataset.turnKey));
  for (const key of heldKeys) if (!keysOnPage.has(key)) heldKeys.delete(key);

  let sequence = sequences.get(conversationId);
  if (!sequence) {
    sequence = new TurnSequence();
    sequences.set(conversationId, sequence);
  }
  const { parts, main } = cutIntoParts(mounted);
  const observation = sequence.observeParts(parts, main);
  if (observation.reset) {
    console.warn(
      `[gloss-ai] the order of this ChatGPT chat changed (${observation.conflict}). The index of this chat was rebuilt from the messages on screen.`,
    );
  }

  const turns: TurnView[] = [];
  const byId = new Map<string, Entry>();
  const byElement = new Map<Element, string>();
  mounted.forEach((el, i) => {
    const users = el.querySelectorAll<HTMLElement>(USER);
    const assistants = el.querySelectorAll<HTMLElement>(ASSISTANT);
    const view: TurnView = {
      key: el.dataset.turnKey ?? '',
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

  return { conversationId, sequence, turns, byId, byElement };
}

/** True for a turn that could not be placed: it is not connected to the part of the chat indexed so far. */
function isDetached(turn: TurnView): boolean {
  return isLocalPosition(positionOf(turn.slot, 'user'));
}

function roleOf(el: Element): Role | null {
  if (el.matches(USER)) return 'user';
  if (el.matches(ASSISTANT)) return 'assistant';
  return null;
}

function blocksOf(el: Element): Block[] {
  const role = roleOf(el);
  if (role === 'user') return userBlocks(el);
  if (role === 'assistant') return assistantBlocks(el);
  return [];
}

/** A message's text for the prompt: the blocks the chunker indexes, rendered by the same function. */
function contentOf(el: Element): string {
  return blocksToText(blocksOf(el));
}

function generationOf(snapshot: Snapshot): string {
  return `${LOADED}:${snapshot.conversationId}:${snapshot.sequence.generation}`;
}

/** Attributes whose VALUE is an identifier, not chat text, so it may be logged. */
const SAFE_VALUES = new Set([
  'role',
  'data-testid',
  'data-message-author-role',
  'data-d-component',
  'data-conversation-role',
  'data-markdown-text-style',
  'data-talvt-turn-state',
]);

/**
 * The chain of elements from where a selection starts up to its turn, innermost first, as tags and
 * attribute names (with the value only for identifier-like attributes). Never text. It is what a new
 * layout needs to be taught from a single click.
 */
function pathFrom(start: Element | null, turn: Element): string[] {
  const path: string[] = [];
  for (let el: Element | null = start; el && path.length < 16; el = el.parentElement) {
    const attrs = Array.from(el.attributes)
      .filter((a) => a.name.startsWith('data-') || a.name === 'role')
      .map((a) => (SAFE_VALUES.has(a.name) && a.value.length <= 40 ? `${a.name}=${a.value}` : a.name))
      .sort();
    path.push(el.tagName.toLowerCase() + (attrs.length > 0 ? `[${attrs.join(' ')}]` : ''));
    if (el === turn) break;
  }
  return path;
}

function short(key: string): string {
  return key.length > 12 ? `${key.slice(0, 8)}…` : key;
}

/** The one answer block a selection lies in, or null. (A partial stand-in range with no boundaries counts as one block: the old path.) */
function answerBlockOf(range: Range): Element | null {
  const block = blockElementFor(range.commonAncestorContainer);
  const oneBlock = block && (!range.startContainer || !range.endContainer || (block.contains(range.startContainer) && block.contains(range.endContainer)));
  return block?.closest(ASSISTANT) && oneBlock ? block : null;
}

/**
 * The one table row of an answer a selection lies in (in one of its cells or across them), or null. A row
 * is one block of the reader's, though not in blockElementFor's list (Task 15b fix 5).
 */
function answerRowOf(range: Range): Element | null {
  const anchor = range.commonAncestorContainer;
  const row = anchor ? tableRowFor(anchor) : null;
  return row?.closest(ASSISTANT) ? row : null;
}

/**
 * Text blocks inside a table cell that the reader reads only as part of their row (visitTable, rowText).
 * Not a list item: a list in a cell is also indexed as blocks of its own (visitNested -> visitList), so an
 * item's <paragraph> is the item, as indexed (Task 15c fix round 1). No capture has a list in a cell.
 */
const ROW_TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, blockquote';

/**
 * A point in a turn beside its messages: inside the turn (`[data-turn-key]`) but in neither the question
 * bubble nor the answer. Nothing there is read: an empty spacer at the top of the answer's half of the turn
 * (seen live 2026-12-24, no capture has it), the gap between the question and the answer, the hidden role
 * heading, the timestamp, the empty action bars. Keyed on structure only, never on a spacer's classes.
 */
function besideMessages(node: Node): boolean {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return el?.closest(TURN) != null && el.closest(`${USER}, ${ASSISTANT}`) == null;
}

/**
 * The one refusal getMessageForNode makes: a point beside the messages of a turn, or in the learning
 * widget's live part. Shared with adjustSelection, which moves an end out of exactly these places (Task 15c
 * fix 1; the spacer fix, 2026-12-24), so the two cannot drift apart (a refused start that is never moved
 * would bring live check 16 back).
 */
function notRead(node: Node): boolean {
  return besideMessages(node) || widgetPartAt(node) === 'unread';
}

/** Readable text: in a question or an answer, and not text the reader leaves out. */
function isReadable(node: Text): boolean {
  return !MIXED.leaveOut(node) && node.parentElement?.closest(`${USER}, ${ASSISTANT}`) != null;
}

/**
 * The words of a moved selection as the browser shows them, for when they need no cleaning but the move
 * skipped text (highlightAfterMove). In the question bubble, the range's own text: the question is one
 * pre-wrap text element, so it holds the typed line breaks exactly (fix round 1: the cleaned text made them
 * spaces). In an answer, the cleaned text (one block, so nothing is dropped): a range's own text has no
 * line break between CodeMirror's line elements or at a <br>, where the browser's selection text has one.
 */
function wordsAsTheBrowserShowsThem(words: Range): string | null {
  const common = words.commonAncestorContainer;
  const el = common.nodeType === 1 ? (common as Element) : common.parentElement;
  if (el?.closest(USER)) return words.toString().trim() || null;
  return highlightWithFormulas(words, formulaRootAt, formulaSource, { ...MIXED, force: true });
}

/** A selection with an end beside the messages of a turn (adjustSelection moves it). */
function endsBesideMessages(range: Range): boolean {
  return !!range.startContainer && !!range.endContainer && (besideMessages(range.startContainer) || besideMessages(range.endContainer));
}

/**
 * A selection across cells of one table row of an answer: written as the cleaned row (Task 15c fix 2),
 * never the browser's text, whose cells are separated by tabs.
 */
function acrossAnswerCells(range: Range): boolean {
  return answerRowOf(range) !== null && acrossCellsOfOneRow(range);
}

/**
 * A selection inside an answer that lies in no one block: it crosses blocks (getParagraphAround's
 * multi-block case). Inside one table row (in a cell or across cells) is inside one block (the row).
 */
function acrossAnswerBlocks(range: Range): boolean {
  const anchor = range.commonAncestorContainer;
  if (!anchor) return false;
  const el = anchor.nodeType === 1 ? (anchor as Element) : anchor.parentElement;
  return el?.closest(ASSISTANT) != null && answerBlockOf(range) === null && answerRowOf(range) === null;
}

/**
 * The highlight for a selection read as it is (both ends on read text, or a part's own reason): a whole
 * formula as its TeX; else words with whole formulas (each as its TeX) and without a citation pill's text,
 * or null. Across blocks of an answer, always the reader's lines, as on claude.ai and the Gemini app (Task
 * 15b fix 1): the browser's own text puts an empty line after a block with a margin. Counted by BLOCK, never
 * by line: a code block's CodeMirror lines are lines of one block. Across cells of one table row, always the
 * cleaned row, with or without a formula (Task 15c fix 2): the browser's text has tabs there.
 */
function highlightOf(range: Range): string | null {
  const formula = formulaSelected(range, formulaRootAt);
  if (formula) return formulaSource(formula);
  return (
    highlightWithFormulas(range, formulaRootAt, formulaSource, MIXED) ??
    (acrossAnswerBlocks(range) || acrossAnswerCells(range) ? highlightWithFormulas(range, formulaRootAt, formulaSource, { ...MIXED, force: true }) : null)
  );
}

export const chatgptAdapter: SiteAdapter = {
  getMessageForNode(node: Node): SiteMessage | null {
    // Beside the messages of a turn, or in the widget's live part: not read, so not explained
    // (explainBlockedReason says why). adjustSelection moves a selection's end out of exactly these.
    if (notRead(node)) return null;
    const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const element = start?.closest<HTMLElement>(`${USER}, ${ASSISTANT}`);
    if (!element) return null;
    const snapshot = readSnapshot();
    const id = snapshot?.byElement.get(element);
    const role = roleOf(element);
    // Not placed: a turn still being written, or one we cannot read unambiguously.
    if (!snapshot || id === undefined || !role) return null;
    return { id, role, element };
  },

  isMessageCurrent(message: SiteMessage): boolean {
    // A virtualized list can recycle a row for another turn. The message is current only if the page
    // still maps its id to this very element.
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
    const block = answerBlockOf(range);
    // Inside one table row, in a cell's text or across cells: the whole row, as it is indexed (as on
    // claude.ai and the Gemini app). A cell's `p` (heading, quote) is part of the row's block, not a block
    // of its own; a list or code in a cell is read as blocks of their own and keeps its own <paragraph>.
    const row = answerRowOf(range);
    if (row && (!block || (row.contains(block) && block.matches(ROW_TEXT_BLOCKS)))) return tableRowText(row);
    if (block) return blockElementText(block, range.startContainer);
    // A selection across blocks has no block of its own: its paragraph is the same cleaned, line-keeping
    // text as the highlight (pills and code chrome left out, whole formulas as TeX), never raw textContent.
    if (acrossAnswerBlocks(range)) {
      const cleaned = highlightWithFormulas(range, formulaRootAt, formulaSource, { ...MIXED, force: true });
      if (cleaned) return cleaned;
    }
    const start = anchor.nodeType === 1 ? (anchor as Element) : anchor.parentElement;
    // A selection across messages (from an answer into the next question, Task 15c fix round 2) lies in no
    // message: cleaned the same way, so a turn's hidden role heading and chrome stay out of its paragraph.
    if (start && !start.closest(`${USER}, ${ASSISTANT}`)) {
      const cleaned = highlightWithFormulas(range, formulaRootAt, formulaSource, { ...MIXED, force: true });
      if (cleaned) return cleaned;
    }
    const bubble = start?.closest(USER);
    if (bubble) {
      const selected = collapse(range.toString());
      const hit = userBlocks(bubble).find((b) => collapse(b.text).includes(selected));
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
    const entry = snapshot?.byId.get(beforeId);
    if (!snapshot || !entry) return { messages: [], endsAtGap: true };
    const before = Number(beforeId);
    // Only an unbroken run of slots up to this turn really precedes it: a missing slot is a turn that is
    // not on the page (a held turn far above, heldTurns.ts), and nothing beyond it is a neighbour.
    // A turn we cannot read has its slot, so it is skipped, as Claude's unrecognised rows are.
    const slots = new Set(snapshot.turns.map((t) => t.slot));
    let top = entry.turn.slot;
    while (slots.has(top - 1)) top--;
    const nearestFirst = [...snapshot.byId.entries()]
      .map(([id, e]) => ({ id, position: Number(id), entry: e }))
      .filter((m) => m.position < before && m.entry.turn.slot >= top)
      .sort((a, b) => b.position - a.position)
      .slice(0, count);
    const messages: SiteTextMessage[] = nearestFirst
      .map((m) => ({ id: m.id, role: m.entry.role, text: contentOf(m.entry.element) }))
      .reverse();
    // Whether the chat starts at the top of the window is not knowable here, so a short list is
    // always reported as "the page has a gap" (the safe direction).
    return { messages, endsAtGap: nearestFirst.length < count };
  },

  watchForStreamingUpdate(el: HTMLElement, onUpdate: () => void): () => void {
    const observer = new MutationObserver(() => onUpdate());
    observer.observe(el.closest(TURN) ?? el, {
      attributes: true,
      attributeFilter: ['data-talvt-turn-state'],
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  },

  pageLoadToken: LOADED,

  getConversationId(): string | null {
    // Namespaced by page load: positions are only valid for one load, and IndexedDB is shared by
    // every tab of the site, so two tabs of the same chat must not write the same rows (see
    // rag/namespace.ts). Earlier loads' rows of CLOSED tabs are purged when this load first uses
    // the index (open tabs hold a page-load lock, rag/pageLoadLock.ts).
    // The chat is the one chooseRoot reads (a brand-new chat's own temporary id, not the URL's), so
    // this and getAllMessages, called in the same tick, always name the same tree.
    const urlChat = conversationIdFromUrl();
    const chat = chooseRoot(urlChat).chat ?? urlChat;
    return chat ? `${chat}${NAMESPACE_SEPARATOR}${LOADED}` : null;
  },

  getTranscriptRoot(): HTMLElement | null {
    // The tree the URL is showing, not simply the first one: after a sidebar switch a stale tree can
    // come first, and an observer on it would miss every change in the live chat. The indexer asks
    // this every second, which also re-points the adapter's own tracker.
    const root = chooseRoot(conversationIdFromUrl()).root;
    track(root);
    return (root as HTMLElement | null) ?? document.querySelector<HTMLElement>(CONVERSATION_ROOT);
  },

  observedAttributes: ['data-talvt-turn-state'],

  getAllMessages(): SiteMessage[] {
    const snapshot = readSnapshot();
    if (!snapshot) return [];
    const messages: SiteMessage[] = [];
    for (const turn of snapshot.turns) {
      // A detached turn is not indexed: we cannot say where it sits relative to what is.
      if (!turn.recognized || isDetached(turn)) continue;
      for (const [role, element] of [['user', turn.user], ['assistant', turn.assistant]] as const) {
        if (element) messages.push({ id: String(positionOf(turn.slot, role)), role, element });
      }
    }
    return messages;
  },

  isStreaming(el: HTMLElement): boolean {
    const state = el.closest<HTMLElement>(TURN_STATE)?.dataset.talvtTurnState;
    return state === 'in_progress';
  },

  getLastMessagePosition(): number | null {
    return null; // ChatGPT's page has no marker for the last message (accepted, see CLAUDE.md)
  },

  getChatLength(): number | null {
    return null; // positions start at 10000, and neither end of the chat is marked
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
    if (!snapshot) {
      return { retrieval: 'disabled', note: "couldn't read the order of this chat on the page", indexGeneration: null };
    }
    const notes: string[] = [];
    const pageWide = snapshot.sequence.conflictCount > 0 ? CHANGED_EARLIER_NOTE : null;
    if (pageWide) notes.push(pageWide);
    const detached = isLocalPosition(Number(messageId));
    if (detached) {
      notes.push("this part of the chat isn't connected to the part indexed so far (you jumped here), so only nearby messages were used");
    }
    // CodeMirror renders only the lines near the viewport; the rest of a long block is a gap. Such code
    // is not read (see chatgptBlocks.ts), and the user is told, because the answer will not have seen it.
    const entry = snapshot.byId.get(messageId);
    if (entry && hasUnreadCode(entry.element)) {
      notes.push('code in this message is only partly on the page (or not drawn yet), so only the part you can see was read');
    }
    return {
      retrieval: detached ? 'disabled' : 'ok',
      note: notes.length > 0 ? notes.join('; ') : null,
      indexGeneration: generationOf(snapshot),
      ...(pageWide ? { pageWideNote: pageWide } : {}),
    };
  },

  explainBlockedReason(node: Node): string | null {
    const snapshot = readSnapshot();
    if (!snapshot) {
      const urlChat = conversationIdFromUrl();
      // A brand-new chat ChatGPT has not finished setting up on this page. Waiting does not help (its
      // ids stay temporary until a reload), so say what does.
      if (chooseRoot(urlChat).temporaryRefused) {
        return "This is a brand-new chat that ChatGPT hasn't finished setting up on this page. Reload the page once to explain it.";
      }
      if (!urlChat) return 'Open a saved chat to use Explain: this page has no chat yet.';
      return "I can't tell which chat this page is showing yet (the page may be changing). Try again in a moment.";
    }

    const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const turnEl = start?.closest<HTMLElement>(TURN) ?? null;
    if (!turnEl) return 'This text is not part of a chat message, so there is nothing to explain.';

    if (widgetPartAt(node) === 'unread') {
      return "This is part of an interactive widget (its controls and live values change as you use it), which isn't read, so there is nothing to explain. A formula the widget shows can be explained.";
    }

    const messageEl = start?.closest(`${USER}, ${ASSISTANT}`);
    if (messageEl && snapshot.byElement.has(messageEl)) return null; // readable: nothing to explain away

    const view = snapshot.turns.find((t) => t.key === turnEl.dataset.turnKey);
    let why: string;
    if (isWriting(turnEl)) why = 'This message is still being written. Try again when it has finished.';
    else if (!view) why = "The messages above this one are still being written, so it can't be placed yet. Try again when they have finished.";
    else if (!view.recognized) why = 'This turn shows more than one ChatGPT answer to choose from. Pick one first, then try again.';
    else why = "I can't read this part of the chat (an unfamiliar message layout). It may be an answer in a layout I haven't seen yet.";

    // Structure only, never text: enough to capture the layout as a fixture and teach the adapter.
    const bubble = turnEl.querySelector(USER);
    const outside = Array.from(turnEl.querySelectorAll('*')).filter((e) => !bubble || (!bubble.contains(e) && !e.contains(bubble)));
    const names = new Set<string>();
    for (const e of outside) for (const a of Array.from(e.attributes)) if (a.name.startsWith('data-') || a.name === 'role') names.add(a.name);
    console.info('[gloss-ai] cannot explain the selected part of the chat:', {
      why,
      turn: short(turnEl.dataset.turnKey ?? ''),
      state: turnEl.querySelector<HTMLElement>(TURN_STATE)?.dataset.talvtTurnState,
      questions: turnEl.querySelectorAll(USER).length,
      answers: turnEl.querySelectorAll(ASSISTANT).length,
      attributesOutsideTheQuestion: Array.from(names).sort(),
      selectedPath: pathFrom(start, turnEl),
    });
    return why;
  },

  getFormulaHighlight(range: Range): string | null {
    // An end beside the messages of a turn (a spacer, the role heading; the spacer fix): the words the
    // selection reaches, exactly as if it had started (ended) on them (highlightAfterMove). What the moved
    // end skipped is whitespace or text the cleaning leaves out (adjustSelection skips nothing else).
    const words = endsBesideMessages(range) ? chatgptAdapter.adjustSelection!(range) : range;
    return highlightAfterMove(range, words, highlightOf, wordsAsTheBrowserShowsThem);
  },

  getSelectionText(range: Range): string | null {
    return chatgptAdapter.getFormulaHighlight!(range);
  },

  adjustSelection(range: Range): Range {
    // An end beside the messages of a turn (the spacer fix) or inside the learning widget's live part
    // (Task 15c fix 1), both refused by getMessageForNode, moves onto the readable text the selection also
    // holds; only a selection with nothing readable keeps its reason.
    const moved = trimToReadable(range, notRead /* the very refusal getMessageForNode makes */, isReadable);
    // Text beside the messages that no rule leaves out is never skipped: it may be an answer in a layout
    // we have not seen (v8, B5), so such a selection keeps the unfamiliar-layout reason and its log.
    return moved === range || skippedText(range, moved).every((t) => MIXED.leaveOut(t)) ? moved : range;
  },

  // The reader's notes about code it could not read: left out of the search query (Task 15, M-b).
  readerMarkers: [CODE_ABOVE_NOT_ON_PAGE, CODE_BELOW_NOT_ON_PAGE, CODE_BETWEEN_NOT_ON_PAGE, PARTIAL_CODE_PLACEHOLDER],

  getSelectionChipRects(): DOMRect[] {
    return chipRects(SELECTION_CHIP);
  },

  predictSelectionChipRects({ firstLine, lastLine }) {
    const { width, height, above, below } = CHIP_PREDICTION;
    const left = firstLine.left - CHIP_X_MARGIN;
    const right = firstLine.left + width + CHIP_X_MARGIN;
    return [
      { left, top: firstLine.top - above, right, bottom: firstLine.top - above + height },
      { left, top: lastLine.bottom + below, right, bottom: lastLine.bottom + below + height },
    ];
  },

  getUnrecognizedRowIds(): string[] {
    const snapshot = readSnapshot();
    if (!snapshot) return [];
    const rows = snapshot.turns
      .filter((t) => !t.recognized)
      .map((t) => `turn ${short(t.key)} ${elementShape(t.element)} (more than one question or answer body)`);
    const detached = snapshot.turns.filter(isDetached).length;
    if (detached > 0) rows.push(`${detached} mounted turns not connected to the indexed part of the chat`);
    return rows;
  },
};
