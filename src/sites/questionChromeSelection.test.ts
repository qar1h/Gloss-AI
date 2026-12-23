// v12 Task 15c fix round 2: the hidden text around a QUESTION leaked into the highlight and the quote of a
// drag that crosses into (or out of) that question. Found by fix round 1's cross-message test on claude.ai:
// a drag from answer 1's action bar into question 2 gave "You said: make one in java make one in". The
// question row holds a hidden "You said: …" summary for screen readers before the question, and an action
// bar (the time, retry/edit/copy) after it; neither is the question, and the selection cleaning did not
// know them (its named parts were the answer's only). ChatGPT has the same kind of label: each turn holds a
// hidden role heading ("You said:", "ChatGPT said:") outside both the question and the answer.
//
// What is indexed never had them: each reader reads a question only from its own text element. These
// tests show that too, so CHUNKER_VERSION is unchanged.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLAUDE_QUESTION_EXCLUSIONS } from './claudeExclusions';
import { testRange, textsUnder } from './testRange';
import type { SiteAdapter } from './types';

const site = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('@/sites', () => ({ requireAdapter: () => site.adapter }));

let readFocalAtClick: typeof import('../content/readFocal').readFocalAtClick;

beforeEach(async () => {
  vi.resetModules();
  ({ readFocalAtClick } = await import('../content/readFocal'));
});

function loadDom(bodyHtml: string, pathname: string): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname };
  return document as unknown as Document;
}
const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
async function use(s: 'claude' | 'chatgpt' | 'gemini-app'): Promise<Required<SiteAdapter>> {
  const a = (
    s === 'claude' ? (await import('./claude')).claudeAdapter : s === 'chatgpt' ? (await import('./chatgpt')).chatgptAdapter : (await import('./geminiApp')).geminiAppAdapter
  ) as Required<SiteAdapter>;
  site.adapter = a;
  return a;
}
const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();
const visible = (el: Element) => textsUnder(el).filter((t) => t.data.trim());

/** What the click sends and shows for `r`: none of it may hold `hidden`. */
function expectClean(r: Range, hidden: RegExp) {
  const focal = readFocalAtClick(r, r.toString());
  expect(focal, 'explained').not.toBeNull();
  for (const [what, out] of [
    ['highlight', focal!.raw.highlight],
    ['quote', focal!.quote],
    ['paragraph', focal!.raw.paragraph],
    ['message sent', focal!.raw.source.text],
  ] as const) {
    expect(out, what).not.toMatch(hidden);
  }
  return focal!;
}

// ---------------------------------------------------------------------------------------------
// claude.ai

const CLAUDE_FIXTURES = ['claude-conversation-2026-12.html', 'claude-math.html', 'claude-table.html', 'claude-tool-use.html', 'claude-tool-use-2.html', 'short-chat.html'];
const ROW = '[data-testid="transcript-row"]';
const QUESTION_TEXT = '[data-testid="user-message"]';
const userRows = (doc: Document) => Array.from(doc.querySelectorAll(ROW)).filter((r) => r.querySelector(QUESTION_TEXT));

describe('claude.ai: the parts of a question row that are not the question, named (no guessed selectors)', () => {
  it('each entry has a name, a reason, and matches an element holding text in a question row of every fixture it names', () => {
    expect(CLAUDE_QUESTION_EXCLUSIONS.map((e) => e.name).sort()).toEqual(['question actions', 'question summary heading']);
    for (const e of CLAUDE_QUESTION_EXCLUSIONS) {
      expect(e.reason.length, e.name).toBeGreaterThan(10);
      for (const f of e.fixture.split(/,\s*/)) {
        expect(CLAUDE_FIXTURES, `${e.name}: ${f}`).toContain(f);
        const doc = parseHTML(read(f)).document as unknown as Document;
        const hits = userRows(doc).flatMap((r) => Array.from(r.querySelectorAll(e.selector)));
        expect(hits.length, `${e.name} in ${f}`).toBeGreaterThan(0);
        expect(hits.some((h) => h.textContent!.trim()), `${e.name} in ${f} holds text`).toBe(true);
        expect(hits.every((h) => !h.closest(QUESTION_TEXT) && !h.querySelector(QUESTION_TEXT)), `${e.name} in ${f} is beside the question text`).toBe(true);
      }
    }
  });

  it.each(CLAUDE_FIXTURES)('%s: every text node of every question row is the question text or inside one of them', (f) => {
    const doc = parseHTML(read(f)).document as unknown as Document;
    const rows = userRows(doc);
    expect(rows.length).toBeGreaterThan(0);
    const unaccounted = rows.flatMap((r) =>
      visible(r).filter((t) => !t.parentElement!.closest(QUESTION_TEXT) && !CLAUDE_QUESTION_EXCLUSIONS.some((e) => t.parentElement!.closest(e.selector))),
    );
    expect(unaccounted.map((t) => t.data.trim())).toEqual([]);
  });

  it.each(CLAUDE_FIXTURES)('%s: never indexed: the reader\'s question text holds none of their text (CHUNKER_VERSION unchanged)', async (f) => {
    const a = await use('claude');
    const doc = loadDom(read(f), '/chat/x');
    for (const r of userRows(doc)) {
      const content = a.getMessageContent(r as HTMLElement);
      expect(content).not.toMatch(/You said/);
      for (const e of CLAUDE_QUESTION_EXCLUSIONS) {
        for (const part of Array.from(r.querySelectorAll(e.selector))) {
          for (const t of visible(part)) if (t.data.trim().length > 3) expect(content, `${e.name} in ${f}`).not.toContain(t.data.trim());
        }
      }
    }
  });
});

describe('claude.ai: a drag across a question row\'s hidden parts', () => {
  const HIDDEN = /You said|ago\b|just now|\b\d{1,2}:\d{2} [AP]M\b/;

  /** Row `i` of claude-conversation-2026-12.html and the visible text of question 2. */
  function conversation() {
    const doc = loadDom(read('claude-conversation-2026-12.html'), '/chat/x');
    const row = (i: number) => doc.querySelector(`${ROW}[data-index="${i}"]`)!;
    const q = visible(row(2).querySelector(QUESTION_TEXT)!)[0]!;
    expect(q.data).toBe('make one in java');
    return { doc, row, q };
  }

  it('from answer 1\'s text into question 2: the answer\'s words then the question\'s, nothing hidden (2026-12 layout)', async () => {
    await use('claude');
    const { row, q } = conversation();
    const last = visible(row(1).querySelector('[data-cds="Prose"]')!).at(-1)!;
    const from = Math.max(0, last.data.length - 12);
    const focal = expectClean(testRange(last, from, q, 11), HIDDEN);
    expect(focal.message.id).toBe('1'); // the drag started in answer 1's own text
    expect(focal.raw.highlight.split('\n')).toEqual([collapse(last.data.slice(from)), 'make one in']);
    expect(focal.quote).toBe(focal.raw.highlight);
  });

  it('from an excluded part of answer 1 (its action bar) into question 2: question 2\'s words only', async () => {
    await use('claude');
    const { row, q } = conversation();
    const time = visible(row(1).querySelector('[data-testid="message-actions"]')!).find((t) => /ago|now/.test(t.data))!;
    const focal = expectClean(testRange(time, 0, q, 11), HIDDEN);
    expect(focal.message.id).toBe('2');
    expect(focal.raw.highlight).toBe('make one in');
    expect(focal.quote).toBe('make one in');
    const alone = readFocalAtClick(testRange(q, 0, q, 11), 'make one in')!;
    expect(focal.raw.paragraph).toBe(alone.raw.paragraph);
    expect(focal.raw.source.text).toBe(alone.raw.source.text);
  });

  it('from question 2 down into answer 3: its action bar (the time) is left out too', async () => {
    await use('claude');
    const { row, q } = conversation();
    expect(row(2).querySelector('[data-testid="user-message-actions"]')!.textContent).toMatch(/ago|now/);
    const answer = visible(row(3).querySelector('[data-cds="Prose"]')!).find((t) => /\w{3}/.test(t.data))!;
    const to = answer.data.search(/\w/) + 3;
    const focal = expectClean(testRange(q, 0, answer, to), HIDDEN);
    expect(focal.message.id).toBe('2');
    expect(focal.raw.highlight.split('\n')[0]).toBe('make one in java');
    expect(focal.raw.highlight).toContain(collapse(answer.data.slice(0, to)));
  });

  it('the old layout (short-chat.html): a drag from inside question 2 down across its actions (the time) is clean of the question\'s parts', async () => {
    await use('claude');
    const doc = loadDom(read('short-chat.html'), '/chat/x');
    const row = (i: number) => doc.querySelector(`${ROW}[data-index="${i}"]`)!;
    const question = visible(row(2).querySelector(QUESTION_TEXT)!);
    const actions = row(2).querySelector('[data-cds="UserMessage"] > [data-cds="MessageActions"]')!;
    const time = visible(actions)[0]!;
    expect(time.data).toMatch(/minutes/);
    const r = testRange(question[0]!, 0, time, time.data.length);
    const focal = expectClean(r, /You said|minutes/);
    expect(focal.message.id).toBe('2');
    // And from answer 1 into question 2: no "You said:" (the old layout's answer chrome is another matter).
    const answer = visible(row(1).querySelector('[data-perf-reply-text]')!).at(-1)!;
    const focal2 = readFocalAtClick(testRange(answer, 0, question[0]!, 7), '')!;
    expect(focal2.raw.highlight).not.toMatch(/You said/);
    expect(focal2.quote).not.toMatch(/You said/);
    expect(focal2.raw.paragraph).not.toMatch(/You said/);
  });
});

// ---------------------------------------------------------------------------------------------
// ChatGPT: the hidden role heading of a turn

describe('ChatGPT: a turn\'s hidden role heading ("You said:", "ChatGPT said:") is left out of a drag across it', () => {
  const TURN = '[data-turn-key]';
  const BUBBLE = '[data-user-message-bubble]';
  const ANSWER = '[data-markdown-text-style="assistant-message"]';
  const HIDDEN = /You said|ChatGPT said/;
  const turns = (doc: Document) => Array.from(doc.querySelectorAll(TURN)).filter((t) => !t.parentElement!.closest(TURN));

  // Each fixture's own chat (the id it carries); a brand-new chat's page has no id in its URL.
  const CHATS: Record<string, string> = {
    'chatgpt-conversation.html': '/c/6acf73f9-4a00-83e8-9c29-2b25edf40e55',
    'chatgpt-citations.html': '/c/6b144b75-c254-83ec-b650-d8e87847e6da',
    'chatgpt-code-math-table.html': '/c/6b17db6d-5608-83e8-b1ce-e12641164693',
    'chatgpt-new-chat.html': '/',
    'chatgpt-other-answer.html': '/c/6a68ecdb-3c58-83e8-9ab9-528a1bad682f',
  };

  it.each(Object.keys(CHATS))(
    '%s: the heading is an h4 in a turn outside its question and its answer, and is never read',
    async (f) => {
      const a = await use('chatgpt');
      const doc = loadDom(read(f), CHATS[f]!);
      const headings = turns(doc).flatMap((t) => Array.from(t.querySelectorAll('h4')).filter((h) => !h.closest(`${BUBBLE}, ${ANSWER}`)));
      expect(headings.length).toBeGreaterThan(0);
      expect(headings.every((h) => /^(You said:|ChatGPT said:)/.test(h.textContent!.trim()))).toBe(true);
      const messages = a.getAllMessages();
      expect(messages.length).toBeGreaterThan(0);
      for (const m of messages) expect(a.getMessageContent(m.element)).not.toMatch(HIDDEN);
    },
  );

  it('from answer 1 into question 2, and from question 2 into answer 2 (chatgpt-conversation.html)', async () => {
    await use('chatgpt');
    const doc = loadDom(read('chatgpt-conversation.html'), CHATS['chatgpt-conversation.html']!);
    const [t1, t2] = turns(doc);
    const answer1 = visible(t1!.querySelector(ANSWER)!).at(-1)!;
    const question2 = visible(t2!.querySelector(BUBBLE)!)[0]!;
    const answer2 = visible(t2!.querySelector(ANSWER)!)[0]!;
    const down = expectClean(testRange(answer1, 0, question2, Math.min(5, question2.data.length)), HIDDEN);
    expect(down.message.role).toBe('assistant');
    expect(down.raw.highlight.split('\n').at(-1)).toBe(collapse(question2.data.slice(0, 5)));
    const across = expectClean(testRange(question2, 0, answer2, Math.min(5, answer2.data.length)), HIDDEN);
    expect(across.message.role).toBe('user');
    expect(across.raw.highlight.split('\n')[0]).toBe(collapse(question2.data));
  });
});

// ---------------------------------------------------------------------------------------------
// The Gemini app: its question label is a named exclusion already (old layout `.cdk-visually-hidden`,
// "You said …"; the 2026-12 layout has none in a question). Shown, not changed.

describe('the Gemini app: a drag from answer 1 into question 2 carries no question label (unchanged)', () => {
  it('the old layout (gemini-app-three-turns.html) and the 2026-12 layout (gemini-app-2026-12-content.html)', async () => {
    const SCROLLER = (inner: string) => `<infinite-scroller data-test-id="chat-history-container" class="chat-history">${inner}</infinite-scroller>`;
    const old = read('gemini-app-three-turns.html');
    for (const [html, path, answerSel, questionSel] of [
      [old.includes('<infinite-scroller') ? SCROLLER('') + old : SCROLLER('') + SCROLLER(old), '/app/98a367e48f8c978e', 'model-response message-content', 'user-query p.query-text-line'],
      [read('gemini-app-2026-12-content.html'), '/app/094cb6d8f56722b5', 'section[data-test-id="model-response"] [data-model-response-turn-id]', 'section[data-test-id="user-query"] [data-testid="user-prompt-content"] p'],
    ] as const) {
      await use('gemini-app');
      const doc = loadDom(html, path);
      const answer1 = visible(doc.querySelectorAll(answerSel)[0]!).at(-1)!;
      const question2 = visible(doc.querySelectorAll(questionSel)[1]!)[0]!;
      expectClean(testRange(answer1, 0, question2, 5), /You said|Gemini said|thumb_up|content_copy/);
    }
  });
});
