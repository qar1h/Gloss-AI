// v11 T4: an Explain click on the Gemini app, end to end, with only storage, the embedder and the
// settings replaced (in memory). Everything else is the real code: the page is read by the real
// Gemini app adapter and reader, indexed by the real indexer, read back by the real
// prepareExplainPrompt and assembled by the real assembler.
//
// The recurring failure in this project is a well-formed prompt with the wrong content (CLAUDE.md,
// "Development gotchas"). So what is checked is the prompt itself: every message number, the
// before/after labels, the order of the sections and excerpts, and that nothing from an excluded
// part or an unfinished turn got in.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  db: {
    records: new Map<string, unknown>(),
    chunks: new Map<string, unknown>(),
    embeddings: new Map<string, unknown>(),
  },
}));

vi.mock('@/rag/store', () => {
  const { db } = h;
  const byConversation = <T extends { conversationId: string }>(map: Map<string, unknown>, id: string) =>
    [...map.values()].filter((v) => (v as T).conversationId === id) as T[];
  return {
    getMessageRecord: async (key: string) => db.records.get(key),
    getAllMessageRecords: async (id: string) => byConversation(db.records, id),
    getMessageRecordsByPrefix: async (prefix: string) =>
      [...db.records.values()].filter((v) => (v as { conversationId: string }).conversationId.startsWith(prefix)),
    getAllChunks: async (id: string) => byConversation(db.chunks, id),
    getIndexSnapshot: async (id: string) => ({
      records: byConversation(db.records, id),
      chunks: byConversation<{ conversationId: string; order: number }>(db.chunks, id).sort((a, b) => a.order - b.order),
    }),
    getAllEmbeddings: async (id: string) => byConversation(db.embeddings, id),
    putEmbedding: async (e: { chunkId: string }) => void db.embeddings.set(e.chunkId, e),
    deleteEmbedding: async (id: string) => void db.embeddings.delete(id),
    getCachedVectors: async () => new Map<string, number[]>(),
    putCachedVectors: async () => {},
    pruneVectorCache: async () => 0,
    replaceMessage: async (record: { key: string }, chunks: { id: string }[], previous: string[]) => {
      const keep = new Set(chunks.map((c) => c.id));
      for (const id of previous) {
        db.chunks.delete(id);
        if (!keep.has(id)) db.embeddings.delete(id);
      }
      db.records.set(record.key, record);
      for (const c of chunks) db.chunks.set(c.id, c);
    },
    deleteMessage: async (record: { key: string; chunkIds: string[] }) => {
      for (const id of record.chunkIds) {
        db.chunks.delete(id);
        db.embeddings.delete(id);
      }
      db.records.delete(record.key);
    },
  };
});
const embedState = vi.hoisted(() => ({ fail: null as null | Error, queries: [] as string[] }));
vi.mock('@/rag/embedder', () => ({
  EMBEDDING_VERSION: 1,
  EMBEDDING_MODEL_ID: 'test-model',
  embedTexts: async (texts: string[], kind?: string) => {
    if (embedState.fail) throw embedState.fail;
    if (kind === 'query') embedState.queries.push(...texts);
    return texts.map(() => [1, 0]);
  },
}));
const SETTINGS = {
  debugEnabled: false,
  retrievalK: 8,
  promptBudgetTokens: 6000,
  fullChatThresholdTokens: 6000,
  recentMessageCount: 3,
};
vi.mock('@/options/storage', () => ({ getSettings: async () => SETTINGS }));

import { runIndexPass } from '@/rag/indexer';
import { readRawFocal } from '@/content/readFocal';
import { finalizeFocal } from './focal';
import { prepareExplainPrompt } from './gather';
import { requireAdapter } from '@/sites';
import { testRange, textsUnder } from '../sites/testRange';

function loadPage(bodyHtml: string, pathname: string): Document {
  const { document } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.location = { hostname: 'gemini.google.com', pathname };
  return document as unknown as Document;
}

const SCROLLER = (inner: string) => `<infinite-scroller data-test-id="chat-history-container">${inner}</infinite-scroller>`;
const jslog = (turnId: string, chat: string) =>
  `188576;track:impression;BardVeMetadataKey:${btoa(JSON.stringify([[`r_${turnId}`, `c_${chat}`, null]]))}`;

interface TurnOptions {
  answerHtml?: string;
  unfinished?: boolean;
}
function turn(id: string, chat: string, question: string, o: TurnOptions = {}): string {
  return (
    `<div class="conversation-container" id="${id}">` +
    `<user-query><div class="query-text"><h5 class="cdk-visually-hidden">You said ${question}</h5><p class="query-text-line">${question}</p></div></user-query>` +
    `<model-response><response-container jslog="${jslog(id, chat)}"><div class="response-content">` +
    `<h6 class="cdk-visually-hidden">MODELSAIDLABEL</h6>` +
    `<message-content><div class="markdown markdown-main-panel">${o.answerHtml ?? `<p>Answer to ${question}.</p>`}</div></message-content>` +
    `<div class="response-footer gap${o.unfinished ? '' : ' complete'}"></div>` +
    `</div></response-container>` +
    `<response-element><follow-up>SUGGESTEDQUESTION</follow-up></response-element>` +
    `</model-response></div>`
  );
}

/** A fake selection: the text node it starts in, and the selected text. */
function selection(node: Node, text: string): Range {
  return { startContainer: node, commonAncestorContainer: node, toString: () => text } as unknown as Range;
}

function textNodeContaining(root: Element, needle: string): Node {
  const walk = (n: Node): Node | null => {
    if (n.nodeType === 3 && (n.textContent ?? '').includes(needle)) return n;
    for (const c of Array.from(n.childNodes)) {
      const hit = walk(c);
      if (hit) return hit;
    }
    return null;
  };
  const hit = walk(root);
  if (!hit) throw new Error(`no text node with ${needle}`);
  return hit;
}

async function explain(range: Range, highlight: string) {
  const raw = readRawFocal(range, highlight);
  expect(raw, 'the selection was not readable').not.toBeNull();
  const focal = finalizeFocal(raw!, SETTINGS.recentMessageCount);
  return prepareExplainPrompt(requireAdapter().getConversationId(), focal, SETTINGS as never);
}

/** Every message_number in the prompt, in the order it appears, with the tag it is on. */
function numbered(prompt: string): { tag: string; number: string; relation: string | null }[] {
  return [...prompt.matchAll(/<(\w+) [^>]*message_number="(\d+)"([^>]*)>/g)].map((m) => ({
    tag: m[1]!,
    number: m[2]!,
    relation: m[3]!.match(/relation="([^"]+)"/)?.[1] ?? null,
  }));
}

beforeEach(() => {
  h.db.records.clear();
  h.db.chunks.clear();
  h.db.embeddings.clear();
});

describe('a longer Gemini app chat: retrieval reaches past the nearby messages', () => {
  const chat = 'aa00000000000001';
  const TERM = 'zanzibarite';
  const questions = ['first topic', 'where the term is defined', 'third topic', 'fourth topic', 'fifth topic', 'the term again'];
  const answers: Record<number, string> = {
    1: `<p>A ${TERM} is a made-up mineral used in this test.<sources-carousel-inline><source-inline-chip>CHIPTITLE</source-inline-chip></sources-carousel-inline> It is defined here.</p>`,
    5: `<p>Here the ${TERM} comes up again, in the answer being explained.</p>`,
  };
  const page = () =>
    SCROLLER('') +
    SCROLLER(
      questions.map((q, i) => turn(`ab${String(i).padStart(14, '0')}`, chat, q, answers[i] ? { answerHtml: answers[i] } : {})).join('') +
        turn('ab99999999999999', chat, 'UNFINISHEDQUESTION', { answerHtml: '<p class="pending">UNFINISHEDANSWER</p>', unfinished: true }),
    );

  it('numbers, labels and orders everything in the prompt by the chat', async () => {
    SETTINGS.fullChatThresholdTokens = 50; // force retrieval: the whole chat no longer fits
    try {
      const doc = loadPage(page(), `/app/${chat}`);
      await runIndexPass();
      const source = doc.getElementById('ab00000000000005')!.querySelector('message-content p')!;
      const prepared = await explain(selection(textNodeContaining(source, TERM), TERM), TERM);
      const prompt = prepared.assembled.prompt;

      expect(prepared.assembled.report.mode).toBe('retrieval');
      // Sections in their fixed order.
      expect(prepared.assembled.sections.map((s) => s.name)).toEqual([
        'instructions',
        'excerpts',
        'recent',
        'message',
        'question',
        'highlight',
        'paragraph',
        'task',
      ]);
      // The explained answer is turn 6's (slot 5005), its question is the same turn's user message,
      // the nearby messages are the two before that, in chat order.
      const n = numbered(prompt);
      expect(n.find((x) => x.tag === 'message_being_explained')).toEqual({ tag: 'message_being_explained', number: '10011', relation: null });
      expect(n.find((x) => x.tag === 'user_question')?.number).toBe('10010');
      expect(n.filter((x) => x.tag === 'message').map((x) => x.number)).toEqual(['10008', '10009']);
      // Excerpts: in chat order, all before the explained message and labelled so, and including
      // the answer where the term is defined (turn 2's answer, 10003), far from the nearby messages.
      const excerpts = n.filter((x) => x.tag === 'excerpt');
      expect(excerpts.map((x) => x.number)).toContain('10003');
      expect(excerpts.map((x) => Number(x.number))).toEqual([...excerpts.map((x) => Number(x.number))].sort((a, b) => a - b));
      for (const x of excerpts) expect(x.relation, x.number).toBe('before_explained_message');
      // Nothing sent twice: no excerpt from a message already sent whole.
      for (const x of excerpts) expect(['10008', '10009', '10010', '10011']).not.toContain(x.number);
      // The defining sentence arrives whole, without the source title that sat inside it.
      expect(prompt).toContain(`A ${TERM} is a made-up mineral used in this test. It is defined here.`);
      // Nothing from an excluded part, and nothing from the unfinished turn.
      for (const marker of ['CHIPTITLE', 'SUGGESTEDQUESTION', 'MODELSAIDLABEL', 'You said', 'UNFINISHEDQUESTION', 'UNFINISHEDANSWER']) {
        expect(prompt, marker).not.toContain(marker);
      }
      expect(prepared.assembled.report.orderNote).toBeNull();
    } finally {
      SETTINGS.fullChatThresholdTokens = 6000;
    }
  });

  // Live re-test of B8 (2026-12-05): the query embedding timed out and the report said "keyword
  // search only", but 0 excerpts were sent and the popup said "Retrieval unavailable". With no query
  // embedding, keyword search must still find the answer where the term is defined.
  it('without a query embedding, keyword search still finds the defining answer, and says so', async () => {
    SETTINGS.fullChatThresholdTokens = 50;
    try {
      const doc = loadPage(page(), `/app/${chat}`);
      await runIndexPass();
      embedState.fail = new Error('timed out after 8 s');
      const source = doc.getElementById('ab00000000000005')!.querySelector('message-content p')!;
      const prepared = await explain(selection(textNodeContaining(source, TERM), TERM), TERM);
      const report = prepared.assembled.report;
      expect(report.retrievalNote).toMatch(/keyword search only/);
      expect(numbered(prepared.assembled.prompt).filter((x) => x.tag === 'excerpt').map((x) => x.number)).toContain('10003');
      expect(report.excerptCount).toBeGreaterThan(0);
      expect(report.search).toMatchObject({ queryEmbedded: false, embeddingHits: 0, keywordTerms: [TERM] });
      expect(report.search!.keywordHits).toBeGreaterThan(0);
      for (const row of report.candidates.filter((r) => r.decision === 'included')) expect(row.embeddingRank).toBeNull();
    } finally {
      embedState.fail = null;
      SETTINGS.fullChatThresholdTokens = 6000;
    }
  });
});

describe('the real three-turn fixture: the whole chat fits', () => {
  it('sends every message in chat order under its own number', async () => {
    const html = readFileSync(resolve(__dirname, '../../fixtures/gemini-app-three-turns.html'), 'utf8');
    const doc = loadPage(SCROLLER('') + html, '/app/98a367e48f8c978e');
    await runIndexPass();
    const answer = doc.getElementById('092f2a6ae2998aab')!.querySelector('message-content')!;
    const prepared = await explain(selection(textNodeContaining(answer, 'Thursday'), 'Thursday'), 'Thursday');
    const prompt = prepared.assembled.prompt;

    const n = numbered(prompt);
    expect(n.find((x) => x.tag === 'message_being_explained')?.number).toBe('10005');
    expect(n.find((x) => x.tag === 'user_question')?.number).toBe('10004');
    // Everything other than the explained turn, wherever it is sent, is before it and in order.
    const others = n.filter((x) => x.tag === 'excerpt' || x.tag === 'message').map((x) => Number(x.number));
    expect(others).toEqual([10000, 10001, 10002, 10003]);
    expect(prompt).toContain('what day is it');
    expect(prompt).not.toContain('You said');
    expect(prompt).not.toContain('can make mistakes');
  });
});

describe('a regenerate, then a click: the new answer under the old number, nothing of the old one', () => {
  it('sends the regenerated text and none of the replaced text', async () => {
    const chat = 'aa00000000000002';
    const turns = (last: string, lastId: string) =>
      SCROLLER('') +
      SCROLLER(
        turn('ac00000000000000', chat, 'first question') +
          turn('ac00000000000001', chat, 'second question') +
          turn(lastId, chat, 'third question', { answerHtml: `<p>${last}</p>` }),
      );
    loadPage(turns('OLDANSWER about lighthouses.', 'ac00000000000002'), `/app/${chat}`);
    await runIndexPass();
    expect(requireAdapter().getAllMessages().map((m) => m.id)).toEqual(['10000', '10001', '10002', '10003', '10004', '10005']);

    const doc = loadPage(turns('NEWANSWER about lighthouses.', 'ad00000000000009'), `/app/${chat}`);
    await runIndexPass();
    const first = doc.getElementById('ac00000000000000')!.querySelector('message-content p')!;
    const prepared = await explain(selection(textNodeContaining(first, 'Answer'), 'Answer'), 'Answer');
    const prompt = prepared.assembled.prompt;

    expect(prompt).toContain('NEWANSWER');
    expect(prompt).not.toContain('OLDANSWER');
    const n = numbered(prompt);
    expect(n.find((x) => x.tag === 'message_being_explained')?.number).toBe('10001');
    const later = n.filter((x) => x.relation === 'after_explained_message').map((x) => x.number);
    expect(later).toContain('10005'); // the regenerated answer, under the number the old one had
    expect(prepared.assembled.report.orderNote).toBeNull();
  });
});

// v11 review, Important 1 (the reviewer's probe, kept as a test): while the replacement is still
// being written, the replaced turns were still in the index and came back as excerpts "after" the
// highlight, with no note: a well-formed prompt with text the chat no longer has.
describe('a click while a regenerate or an edit is still being written: nothing of the replaced turns', () => {
  const chat = 'aa00000000000003';
  const ids = ['ae00000000000000', 'ae00000000000001', 'ae00000000000002', 'ae00000000000003'];
  const full = () =>
    SCROLLER('') +
    SCROLLER(ids.map((id, i) => turn(id, chat, `question ${i}`, { answerHtml: `<p>OLDANSWER${i} about lighthouses.</p>` })).join(''));

  async function clickInFirstAnswer(doc: Document) {
    const first = doc.getElementById(ids[0]!)!.querySelector('message-content p')!;
    return explain(selection(textNodeContaining(first, 'lighthouses'), 'lighthouses'), 'lighthouses');
  }

  it.each([
    ['a regenerate, the new turn without an id yet', 3, true],
    ['a regenerate, the new turn with its id, still writing', 3, false],
    ['an edit of the second message, still writing', 1, false],
  ] as const)('%s', async (_name, keep, noId) => {
    loadPage(full(), `/app/${chat}`);
    await runIndexPass();
    expect(requireAdapter().getAllMessages()).toHaveLength(8);

    let writing = turn('af00000000000009', chat, 'NEWQUESTION', { answerHtml: '<p class="pending">NEWANSWER</p>', unfinished: true });
    if (noId) writing = writing.replace(' id="af00000000000009"', '');
    const kept = ids.slice(0, keep).map((id, i) => turn(id, chat, `question ${i}`, { answerHtml: `<p>OLDANSWER${i} about lighthouses.</p>` }));
    const doc = loadPage(SCROLLER('') + SCROLLER(kept.join('') + writing), `/app/${chat}`);
    await runIndexPass();

    const prepared = await clickInFirstAnswer(doc);
    const prompt = prepared.assembled.prompt;
    for (let i = keep; i < ids.length; i++) expect(prompt, `OLDANSWER${i}`).not.toContain(`OLDANSWER${i}`);
    expect(prompt).not.toContain('NEWANSWER');
    const lastKept = 10000 + keep * 2 - 1;
    for (const x of numbered(prompt)) expect(Number(x.number), x.tag).toBeLessThanOrEqual(lastKept);
    expect(prepared.assembled.report.orderNote).toBeNull();
  });
});

// v12 Task G: the Gemini app's 2026-12 layout, end to end, the same way: the real adapter, reader,
// indexer, prepareExplainPrompt and assembler, on the real content capture and on a hand-built chat
// copying the capture's structure (sections, the answer body, the status, the parts around an answer).
describe('the 2026-12 layout: the real content capture, the whole chat fits', () => {
  it('every message under its own number, in chat order; math once, code indented, nothing from the parts around the answers', async () => {
    const html = readFileSync(resolve(__dirname, '../../fixtures/gemini-app-2026-12-content.html'), 'utf8');
    const doc = loadPage(html, '/app/094cb6d8f56722b5');
    await runIndexPass();
    const answer = doc.querySelectorAll('section[data-test-id="model-response"]')[2]!;
    const prepared = await explain(selection(textNodeContaining(answer, 'coefficients'), 'coefficients'), 'coefficients');
    const prompt = prepared.assembled.prompt;

    expect(prepared.assembled.report.mode).toBe('full');
    const n = numbered(prompt);
    expect(n.find((x) => x.tag === 'message_being_explained')?.number).toBe('10005');
    expect(n.find((x) => x.tag === 'user_question')?.number).toBe('10004');
    const others = n.filter((x) => x.tag === 'excerpt' || x.tag === 'message');
    expect(others.map((x) => Number(x.number))).toEqual([10000, 10001, 10002, 10003]);
    for (const x of others.filter((o) => o.tag === 'excerpt')) expect(x.relation, x.number).toBe('before_explained_message');
    // Math once, from its source; code with its indentation; lists with one marker each.
    expect(prompt.split('\\frac{-b').length - 1).toBe(1);
    expect(prompt).toContain('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
    expect(prompt).toContain('Here, $a$, $b$, and $c$ are the coefficients');
    expect(prompt).toMatch(/\n {8}for i in range\(len\(row\)\):\n {12}for j in range/);
    expect(prompt).toContain('1. Push the shifter lever');
    expect(prompt).not.toMatch(/1\. 1\./);
    // Nothing from the action bars, the question buttons, the code labels, the table's button or the page heading.
    for (const marker of ['thumb_up', 'thumb_down', 'content_copy', 'arrow_circle_down', 'more_horiz', 'Conversation with Gemini', 'refresh']) {
      expect(prompt, marker).not.toContain(marker);
    }
    expect(prompt).not.toMatch(/Python\s*def find_target_pairs/);
  });
});

const NEW_ANSWER = 'section[data-test-id="model-response"]';
interface NewTurnOptions {
  answerHtml?: string;
  status?: string;
  stopped?: boolean;
}
function newTurn(id: string, chat: string, question: string, o: NewTurnOptions = {}): string {
  const writing = o.status && o.status !== 'settled';
  return (
    `<div id="${id}"><div>` +
    `<section aria-label="You" data-test-id="user-query"><div><div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p>${question}</p></div></div>` +
    `<div data-testid="user-turn-actions"><button><span>QUESTIONBUTTON</span></button></div></div></section>` +
    `<section aria-label="Gemini" data-test-id="model-response" data-turn-status="${o.status ?? 'settled'}" jslog="${jslog(id, chat)}">` +
    `<div data-inline-copy-host=""${writing ? '' : ` data-model-response-turn-id="r_${id}"`}><div><div data-inline-copy-host="">${o.answerHtml ?? `<div><p><span>Answer to ${question}.</span></p></div>`}</div></div>` +
    (o.stopped ? '<div data-suppress-highlight-to-ask="" role="status"><span>STOPNOTICE: You stopped this response</span></div>' : '') +
    `</div>` +
    `<div data-testid="chat-response-action-bar" role="toolbar"><div><button><span>ACTIONBARTEXT</span></button></div></div>` +
    `</section></div></div>`
  );
}
const NEW_PAGE = (turns: string) =>
  `<div data-chat-scrollport=""><div role="presentation"><article aria-label="Conversation"><h1>PAGEHEADING</h1><div>${turns}</div></article></div></div>`;

describe('the 2026-12 layout: a longer chat, retrieval reaches past the nearby messages', () => {
  const chat = 'aa00000000000004';
  const TERM = 'zanzibarite';
  const questions = ['first topic', 'where the term is defined', 'third topic', 'fourth topic', 'fifth topic', 'the term again'];
  const chip = '<span data-stream-block="inline_citations"><span data-hide-from-message-actions=""><button><span><span>CHIPTITLE</span></span></button></span></span>';
  const chunked = (words: string[]) => words.map((w, i) => `<span data-stream-chunk="${i}">${w}</span>`).join('');
  const answers: Record<number, NewTurnOptions> = {
    1: {
      answerHtml:
        `<div><p><span>${chunked(['A ', 'zanzi', 'barite', ' is a made-up', ' mineral used in this test.'])}</span>${chip}<span> It is defined here.</span></p></div>` +
        '<div><div><ol start="1"><li><div data-hide-from-message-actions=""><span>MARKERNUMBER</span></div><div><div><p><span>A numbered point.</span></p></div></div></li></ol></div></div>',
    },
    3: { stopped: true },
    5: { answerHtml: `<div><p><span>Here the ${TERM} comes up again, in the answer being explained.</span></p></div>` },
  };
  const page = () =>
    NEW_PAGE(
      questions.map((q, i) => newTurn(`ab${String(i).padStart(14, '0')}`, chat, q, answers[i] ?? {})).join('') +
        newTurn('ab99999999999999', chat, 'UNFINISHEDQUESTION', { answerHtml: '<div><p><span>UNFINISHEDANSWER</span></p></div>', status: 'streaming' }),
    );

  it('numbers, labels and orders everything in the prompt by the chat; nothing from the parts around the answers', async () => {
    SETTINGS.fullChatThresholdTokens = 50; // force retrieval: the whole chat no longer fits
    try {
      const doc = loadPage(page(), `/app/${chat}`);
      await runIndexPass();
      const source = doc.getElementById('ab00000000000005')!.querySelector(`${NEW_ANSWER} p`)!;
      const prepared = await explain(selection(textNodeContaining(source, TERM), TERM), TERM);
      const prompt = prepared.assembled.prompt;

      expect(prepared.assembled.report.mode).toBe('retrieval');
      expect(prepared.assembled.sections.map((s) => s.name)).toEqual(['instructions', 'excerpts', 'recent', 'message', 'question', 'highlight', 'paragraph', 'task']);
      const n = numbered(prompt);
      expect(n.find((x) => x.tag === 'message_being_explained')).toEqual({ tag: 'message_being_explained', number: '10011', relation: null });
      expect(n.find((x) => x.tag === 'user_question')?.number).toBe('10010');
      expect(n.filter((x) => x.tag === 'message').map((x) => x.number)).toEqual(['10008', '10009']);
      const excerpts = n.filter((x) => x.tag === 'excerpt');
      expect(excerpts.map((x) => x.number)).toContain('10003');
      expect(excerpts.map((x) => Number(x.number))).toEqual([...excerpts.map((x) => Number(x.number))].sort((a, b) => a - b));
      for (const x of excerpts) expect(x.relation, x.number).toBe('before_explained_message');
      for (const x of excerpts) expect(['10008', '10009', '10010', '10011']).not.toContain(x.number);
      // The defining sentence arrives whole: chunk edges inside a word joined, the chip's name left out.
      expect(prompt).toContain(`A ${TERM} is a made-up mineral used in this test. It is defined here.`);
      for (const marker of ['CHIPTITLE', 'ACTIONBARTEXT', 'QUESTIONBUTTON', 'STOPNOTICE', 'MARKERNUMBER', 'PAGEHEADING', 'UNFINISHEDQUESTION', 'UNFINISHEDANSWER']) {
        expect(prompt, marker).not.toContain(marker);
      }
      expect(prepared.assembled.report.orderNote).toBeNull();
    } finally {
      SETTINGS.fullChatThresholdTokens = 6000;
    }
  });

  it('a click in the stopped answer: read like any other, the notice is not in the prompt, the note is', async () => {
    const doc = loadPage(page(), `/app/${chat}`);
    await runIndexPass();
    const stopped = doc.getElementById('ab00000000000003')!.querySelector(`${NEW_ANSWER} p`)!;
    const prepared = await explain(selection(textNodeContaining(stopped, 'fourth'), 'fourth'), 'fourth');
    expect(numbered(prepared.assembled.prompt).find((x) => x.tag === 'message_being_explained')?.number).toBe('10007');
    expect(prepared.assembled.prompt).not.toContain('STOPNOTICE');
    expect(prepared.assembled.report.orderNote).toBe('this answer was stopped before it finished');
  });
});

// Live check G6 (2026-12-20): a citation chip's site name reached the prompt. Right after streaming the
// message was clean and the highlight was not; after a reload (no data-stream-* attributes) the message,
// the paragraph and the excerpts leaked too. So: both captures, and both shapes in a longer chat.
describe('the 2026-12 layout: no citation chip name anywhere in the prompt', () => {
  const collapse = (t: string) => t.replace(/\s+/g, ' ').trim();
  const count = (text: string, needle: string) => text.split(needle).length - 1;
  const section = (prompt: string, tag: string) => prompt.match(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`))?.[0] ?? '';

  it.each(['sources', 'sources-reloaded'])('the real %s capture, a highlight across every chip of the answer', async (name) => {
    const html = readFileSync(resolve(__dirname, `../../fixtures/gemini-app-2026-12-${name}.html`), 'utf8');
    const doc = loadPage(html, '/app/c39cfc4f2ee3e372');
    await runIndexPass();
    const answer = doc.querySelector('section[data-test-id="model-response"]')!;
    const chips = Array.from(answer.querySelectorAll('span[data-hide-from-message-actions]')).filter((c) => c.firstElementChild?.tagName === 'BUTTON');
    expect(chips).toHaveLength(9);
    const texts = textsUnder(answer);
    // What the answer says without its chips: some of their names are also links or words in it.
    const own = collapse(texts.filter((t) => !t.parentElement!.closest('button')).map((t) => t.data).join(''));
    const firstBefore = texts[texts.indexOf(textsUnder(chips[0]!)[0]!) - 1]!;
    const last = textsUnder(chips[8]!);
    const range = testRange(firstBefore, 0, last[last.length - 1]!, 3);
    const raw = range.toString().trim();
    expect(raw).toContain('2027:CarDekho'); // the browser's selection text, as seen live

    embedState.queries.length = 0;
    const prepared = await explain(range, raw);
    const prompt = prepared.assembled.prompt;
    const message = section(prompt, 'message_being_explained');
    expect(message).toContain('ahead of 2027:');
    for (const chip of chips) {
      const site = collapse(chip.textContent!);
      const cited = collapse(chip.closest('p')!.textContent!).slice(0, -site.length).trim();
      for (const glue of ['', ' ', '\n', '\n\n']) expect(prompt, site).not.toContain(`${cited}${glue}${site}`);
      expect(count(message, site), site).toBe(count(own, site));
      expect(count(section(prompt, 'highlight'), site), site).toBeLessThanOrEqual(count(own, site));
    }
    expect(prompt).not.toContain('EVINDIA+'); // "EVINDIA+ 1", a chip for two sources
    // The links are the answer's own words, and stay.
    for (const link of Array.from(answer.querySelectorAll('a[data-test-id="inline-prose-link"]'))) expect(message).toContain(collapse(link.textContent!));
  });

  const chat = 'aa00000000000006';
  const wraps: [string, (c: string) => string][] = [
    ['right after streaming', (c) => `<span data-stream-block="inline_citations">${c}</span>`],
    ['after a reload', (c) => c],
  ];
  it.each(wraps)('%s: the message, the highlight, the paragraph, the nearby messages, the excerpts and the search query', async (_name, wrap) => {
    const chip = (site: string) =>
      wrap(`<span data-hide-from-message-actions=""><button aria-label="ARIA${site}" type="button"><span><span dir="ltr"><span>${site}</span></span></span></button></span>`);
    const answer = (i: number) =>
      `<p><span>Lighthouse fact ${i} ahead of 2027:</span>${chip(`CHIPSITE${i}`)}<span>The lamp is brighter.</span> <a data-test-id="inline-prose-link" href="#"><span>Linked words ${i}</span></a></p>`;
    SETTINGS.fullChatThresholdTokens = 50;
    embedState.queries.length = 0;
    try {
      const doc = loadPage(
        NEW_PAGE([0, 1, 2, 3, 4, 5].map((i) => newTurn(`ba${String(i).padStart(14, '0')}`, chat, `question ${i}`, { answerHtml: `<div>${answer(i)}</div>` })).join('')),
        `/app/${chat}`,
      );
      await runIndexPass();
      const source = doc.getElementById('ba00000000000005')!.querySelector(`${NEW_ANSWER} p`)!;
      const before = textNodeContaining(source, 'ahead of') as Text;
      const after = textNodeContaining(source, 'The lamp') as Text;
      const range = testRange(before, before.data.indexOf('ahead'), after, 'The lamp'.length);
      const prepared = await explain(range, range.toString());
      const prompt = prepared.assembled.prompt;
      expect(prepared.assembled.report.mode).toBe('retrieval');
      expect(numbered(prompt).some((x) => x.tag === 'excerpt')).toBe(true);
      expect(prompt).not.toContain('CHIPSITE');
      expect(section(prompt, 'highlight')).toContain('ahead of 2027: The lamp');
      expect(section(prompt, 'message_being_explained')).toContain('ahead of 2027: The lamp is brighter. Linked words 5');
      expect(embedState.queries).toHaveLength(1);
      expect(embedState.queries[0]).not.toContain('CHIPSITE');
      expect(prepared.assembled.report.search!.keywordTerms.join(' ')).not.toMatch(/chipsite/i);
    } finally {
      SETTINGS.fullChatThresholdTokens = 6000;
    }
  });
});

// Live check G11 (2026-12-20): "    total = a + b" arrived as "total = a + b".
describe('the 2026-12 layout: an indented question keeps its indentation all the way to the prompt', () => {
  const INDENTED = '\n    total = a + b\n    return total';
  const section = (prompt: string, tag: string) => prompt.match(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`))?.[0] ?? '';

  it('the capture: as the question of the explained answer, and as the message being explained', async () => {
    const html = readFileSync(resolve(__dirname, '../../fixtures/gemini-app-2026-12-multiline-question.html'), 'utf8');
    const doc = loadPage(html, '/app/23f632c32f5eff30');
    await runIndexPass();
    const answer = doc.querySelector(`${NEW_ANSWER} p`)!;
    const word = textsUnder(answer)[0]!;
    const fromAnswer = (await explain(testRange(word, 0, word, 4), word.data.slice(0, 4))).assembled.prompt;
    expect(section(fromAnswer, 'user_question')).toContain(INDENTED);

    const lines = Array.from(doc.querySelectorAll('[data-testid="user-prompt-content"] > p')).map((p) => textsUnder(p)[0]!);
    const range = testRange(lines[2]!, 0, lines[3]!, lines[3]!.data.length);
    const fromQuestion = (await explain(range, range.toString().trim())).assembled.prompt;
    expect(section(fromQuestion, 'message_being_explained')).toContain(INDENTED);
    expect(section(fromQuestion, 'highlight')).toContain(INDENTED);
    expect(fromQuestion.split('\n    total = a + b').length - 1).toBeGreaterThanOrEqual(3); // message, highlight, paragraph
  });

  it('as a nearby message and as an excerpt', async () => {
    const chat = 'aa00000000000007';
    const code = 'explain this code</p><p dir="ltr">def add(a, b):</p><p dir="ltr">    total = a + b</p><p dir="ltr">    return total';
    const questions = [code, 'q1', 'q2', 'q3', 'q4', 'q5'];
    const near = ['q0', 'q1', 'q2', 'q3', code, 'q5'];
    const pageOf = (qs: string[], id: string) =>
      NEW_PAGE(qs.map((q, i) => newTurn(`${id}${String(i).padStart(14, '0')}`, chat, q, { answerHtml: `<div><p><span>Answer ${i} about the total.</span></p></div>` })).join(''));
    SETTINGS.fullChatThresholdTokens = 50;
    try {
      for (const [qs, id, tag, number] of [[questions, 'bc', 'excerpt', '10000'], [near, 'bd', 'message', '10008']] as const) {
        const doc = loadPage(pageOf([...qs], id), `/app/${chat}`);
        await runIndexPass();
        const source = doc.getElementById(`${id}00000000000005`)!.querySelector(`${NEW_ANSWER} p`)!;
        const prompt = (await explain(selection(textNodeContaining(source, 'total'), 'total'), 'total')).assembled.prompt;
        expect(prompt, tag).toMatch(new RegExp(`<${tag} [^>]*message_number="${number}"[^>]*>[^<]*def add\\(a, b\\):\n    total = a \\+ b\n    return total`));
      }
    } finally {
      SETTINGS.fullChatThresholdTokens = 6000;
    }
  });
});

describe('the 2026-12 layout: a redo while it is being written, then a click: nothing of the replaced answer', () => {
  it('the replaced answer is gone from the prompt as soon as the redo starts, and its number goes to the new one', async () => {
    const chat = 'aa00000000000005';
    const turns = (last: string) =>
      NEW_PAGE(
        newTurn('ac00000000000000', chat, 'first question') +
          newTurn('ac00000000000001', chat, 'second question') +
          last,
      );
    loadPage(turns(newTurn('ac00000000000002', chat, 'third question', { answerHtml: '<div><p><span>OLDANSWER about lighthouses.</span></p></div>' })), `/app/${chat}`);
    await runIndexPass();
    expect(requireAdapter().getAllMessages().map((m) => m.id)).toEqual(['10000', '10001', '10002', '10003', '10004', '10005']);

    // Redo: the last two sections replaced; the new answer has no id yet.
    let doc = loadPage(turns(newTurn('ad00000000000009', chat, 'third question', { answerHtml: '<div><p><span>NEWANSWER</span></p></div>', status: 'pending' })), `/app/${chat}`);
    await runIndexPass();
    let first = doc.getElementById('ac00000000000000')!.querySelector(`${NEW_ANSWER} p`)!;
    let prompt = (await explain(selection(textNodeContaining(first, 'Answer'), 'Answer'), 'Answer')).assembled.prompt;
    expect(prompt).not.toContain('OLDANSWER');
    expect(prompt).not.toContain('NEWANSWER');
    for (const x of numbered(prompt)) expect(Number(x.number), x.tag).toBeLessThanOrEqual(10003);

    // Finished: the new answer under the number the old one had.
    doc = loadPage(turns(newTurn('ad00000000000009', chat, 'third question', { answerHtml: '<div><p><span>NEWANSWER about lighthouses.</span></p></div>' })), `/app/${chat}`);
    await runIndexPass();
    first = doc.getElementById('ac00000000000000')!.querySelector(`${NEW_ANSWER} p`)!;
    const prepared = await explain(selection(textNodeContaining(first, 'Answer'), 'Answer'), 'Answer');
    prompt = prepared.assembled.prompt;
    expect(prompt).toContain('NEWANSWER');
    expect(prompt).not.toContain('OLDANSWER');
    expect(numbered(prompt).filter((x) => x.relation === 'after_explained_message').map((x) => x.number)).toContain('10005');
    expect(prepared.assembled.report.orderNote).toBeNull();
  });
});
