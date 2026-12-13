// The claude.ai layout seen from 2026-12 (fixtures/claude-conversation-2026-12.html, a throwaway
// 8-row chat). What changed, read off the fixture:
//   - the row (`[data-testid="transcript-row"]`, still carrying `data-index`) no longer has
//     `data-perf-row` / `data-perf-row-streaming`; they moved to its own `<article data-transcript-row>`
//   - answers are `[data-cds="AssistantMessage"]` (also `data-testid="assistant-message"`), their
//     text is in `[data-cds="Prose"]`, and `[data-perf-reply-text]` is gone
//   - each row has a screen-reader heading ("You said: …" / "Claude responded: …") outside the text
//   - no `div[role="feed"][data-perf-region="transcript"]` in the capture: the rows' parent is a
//     `[data-rocksteady-sizer]`
// The old layout stays pinned by claude.golden.test.ts; both must be read.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { elementShape } from './structure';
import type { SiteAdapter } from './types';

let adapter: SiteAdapter;

beforeAll(async () => {
  loadDom('<div></div>');
  adapter = (await import('./claude')).claudeAdapter;
});

afterEach(() => vi.restoreAllMocks());

function loadDom(bodyHtml: string, pathname = '/chat/new-layout'): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname };
  return document as unknown as Document;
}

// CRLF -> LF as a browser's HTML parser does (linkedom does not), so a checkout with CRLF line
// endings (core.autocrlf) reads the code block's lines the way the live page does.
const FIXTURE = readFileSync(resolve(__dirname, '../../fixtures/claude-conversation-2026-12.html'), 'utf8').replace(/\r\n/g, '\n');

function row(doc: Document, index: number): HTMLElement {
  return doc.querySelector<HTMLElement>(`[data-testid="transcript-row"][data-index="${index}"]`)!;
}

describe('claude adapter, 2026-12 layout', () => {
  it('recognises every row, with its position and role', () => {
    loadDom(FIXTURE);
    const messages = adapter.getAllMessages();
    expect(messages.map((m) => m.id)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    expect(adapter.getUnrecognizedRowIds()).toEqual([]);
  });

  it('reads an answer from its Prose: code keeps its lines, no heading, label or action bar', () => {
    const doc = loadDom(FIXTURE);
    const answer = row(doc, 1);
    const content = adapter.getMessageContent(answer);
    expect(content).toContain('def reverse_string(text):\n    return text[::-1]');
    expect(content).toContain('Python strings are immutable');
    expect(content).not.toContain('Claude responded');
    expect(content).not.toMatch(/^python/m); // the code block's language label is outside <pre>
    expect(content).not.toContain('minutes ago');
    expect(adapter.getMessageText(answer)).not.toContain('Claude responded');
    const blocks = adapter.getMessageBlocks(answer);
    expect(blocks.map((b) => b.type)).toEqual(['code', 'paragraph', 'paragraph']);
  });

  it('reads a question without its "You said" heading', () => {
    const doc = loadDom(FIXTURE);
    const question = row(doc, 0);
    const content = adapter.getMessageContent(question);
    expect(content.startsWith('Write a short Python function')).toBe(true);
    expect(content).not.toContain('You said');
    expect(adapter.getMessageBlocks(question).map((b) => b.type)).toEqual(['paragraph']);
  });

  it('finds the question and the nearby messages by data-index', () => {
    loadDom(FIXTURE);
    const lookup = adapter.getUserQuestionFor('3');
    expect(lookup.status).toBe('found');
    expect(lookup.message?.id).toBe('2');
    expect(lookup.message?.text.startsWith('make one in jav')).toBe(true);
    const recent = adapter.getRecentMessages('5', 3);
    expect(recent.messages.map((m) => m.id)).toEqual(['2', '3', '4']);
    expect(recent.endsAtGap).toBe(false);
  });

  it('reads the streaming flag from the row\'s article', () => {
    const doc = loadDom(FIXTURE);
    const answer = row(doc, 7);
    expect(adapter.isStreaming(answer)).toBe(false);
    answer.querySelector<HTMLElement>('article[data-transcript-row]')!.setAttribute('data-perf-row-streaming', 'true');
    expect(adapter.isStreaming(answer)).toBe(true);
  });

  it('finds the last message and a root to watch', () => {
    const doc = loadDom(FIXTURE);
    expect(adapter.getLastMessagePosition()).toBe(7);
    expect(adapter.getChatLength()).toBe(8); // data-index is absolute from 0
    const root = adapter.getTranscriptRoot();
    expect(root).not.toBeNull();
    expect(root!.contains(row(doc, 0))).toBe(true);
  });

  it('a highlight inside an answer finds that answer', () => {
    const doc = loadDom(FIXTURE);
    const p = row(doc, 5).querySelector('[data-cds="Prose"] p')!;
    const message = adapter.getMessageForNode(p.firstChild!);
    expect(message?.id).toBe('5');
    expect(message?.role).toBe('assistant');
    expect(adapter.explainBlockedReason?.(p.firstChild!)).toBeNull();
  });

  it('the role comes from the named component, so a renamed data-perf-row value still reads', () => {
    const doc = loadDom(FIXTURE);
    for (const article of Array.from(doc.querySelectorAll('article[data-transcript-row]'))) {
      article.setAttribute('data-perf-row', 'something-new');
    }
    expect(adapter.getAllMessages().map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
  });

  it('a row whose two role signals disagree is not read', () => {
    const doc = loadDom(FIXTURE);
    row(doc, 0).querySelector('article[data-transcript-row]')!.setAttribute('data-perf-row', 'assistant');
    expect(adapter.getAllMessages().map((m) => m.id)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(adapter.getUnrecognizedRowIds()).toEqual([`0: ${elementShape(row(doc, 0))}`]);
    expect(adapter.getUnrecognizedRowIds()[0]).toMatch(/^0: div\[.*data-index.*\]$/);
  });
});

// Until v12 this layout was refused ("more than one text body"). v12 Task 0b captured it (tool-use
// answers, claudeToolUse.test.ts): every body is read, in order, so this test now pins that.
describe('an answer with more than one Prose is read body by body, not refused', () => {
  function withSecondProse(): Document {
    const doc = loadDom(FIXTURE, '/chat/two-prose');
    const answer = row(doc, 3).querySelector('[data-cds="AssistantMessage"]')!;
    const extra = doc.createElement('div');
    extra.setAttribute('data-cds', 'Prose');
    extra.innerHTML = '<p>SECOND BODY</p>';
    answer.appendChild(extra);
    return doc;
  }

  it('is a message, both bodies are read in order, and its neighbours include it', () => {
    const firstBodyOnly = adapter.getMessageContent(row(loadDom(FIXTURE, '/chat/two-prose'), 3));
    const doc = withSecondProse();
    expect(adapter.getAllMessages().map((m) => m.id)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
    expect(adapter.getUnrecognizedRowIds()).toEqual([]);
    const p = row(doc, 3).querySelector('[data-cds="Prose"] p')!;
    expect(adapter.getMessageForNode(p.firstChild!)?.id).toBe('3');
    expect(adapter.explainBlockedReason?.(p.firstChild!)).toBeNull();
    const content = adapter.getMessageContent(row(doc, 3));
    expect(content).toBe(`${firstBodyOnly}\n\nSECOND BODY`);
    expect(adapter.getRecentMessages('4', 2).messages.map((m) => m.id)).toEqual(['2', '3']);
    expect(adapter.getUserQuestionFor('5').message?.id).toBe('4');
  });
});

describe('a click never ends in silence on claude.ai', () => {
  it('outside any row', () => {
    const doc = loadDom(`<div id="side">sidebar</div>${FIXTURE}`);
    expect(adapter.explainBlockedReason?.(doc.getElementById('side')!.firstChild!)).toMatch(/not part of a chat message/);
  });

  it('a page with no chat yet', () => {
    const doc = loadDom(FIXTURE, '/new');
    const p = row(doc, 1).querySelector('p')!;
    expect(adapter.explainBlockedReason?.(p.firstChild!)).toMatch(/no chat yet/);
  });

  it('a row in a layout it does not recognise, logging structure only', () => {
    const doc = loadDom(FIXTURE, '/chat/unknown-row');
    const r = row(doc, 1);
    r.querySelector('article')!.removeAttribute('data-perf-row');
    r.querySelector('[data-cds="AssistantMessage"]')!.setAttribute('data-cds', 'SomethingElse');
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const p = r.querySelector('p')!;
    expect(adapter.getMessageForNode(p.firstChild!)).toBeNull();
    expect(adapter.explainBlockedReason?.(p.firstChild!)).toMatch(/layout may have changed/);
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(info.mock.calls)).not.toContain('slicing'); // no chat text in the log
  });
});

describe('every row unrecognised: one warning that the layout may have changed', () => {
  function stripRoles(doc: Document): void {
    for (const article of Array.from(doc.querySelectorAll('article[data-transcript-row]'))) article.removeAttribute('data-perf-row');
    for (const el of Array.from(doc.querySelectorAll('[data-cds="UserMessage"], [data-cds="AssistantMessage"]'))) el.setAttribute('data-cds', 'Renamed');
  }

  it('warns once per chat, with no chat text', () => {
    const doc = loadDom(FIXTURE, '/chat/all-unknown');
    stripRoles(doc);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(adapter.getAllMessages()).toEqual([]);
    adapter.getAllMessages();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(/layout may have changed/);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('reverse');
  });

  it('does not warn when some rows are read, or when there are no rows', () => {
    const doc = loadDom(FIXTURE, '/chat/some-unknown');
    row(doc, 0).querySelector('article')!.setAttribute('data-perf-row', 'assistant'); // one conflict
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    adapter.getAllMessages();
    loadDom('<div></div>', '/chat/empty');
    adapter.getAllMessages();
    expect(warn).not.toHaveBeenCalled();
  });
});

// Reader-wide rule (2026-12-08): text inside <style>, <script>, <noscript> or <template> is never
// read, on any site. Seen live on ChatGPT (a widget's <style> put ~900 characters of CSS into a
// prompt); the fixtures can't show it (the capture helper strips <style> and <script>), so the
// junk is put into a real 2026-12 answer and question here.
describe('claude adapter: style, script, noscript and template are never read', () => {
  const JUNK =
    '<style>.junk-css { color: red }</style><script>junkScript()</script>' +
    '<noscript>junk noscript</noscript><template><p>junk template</p></template>';

  it('leaves them out of the answer, its change key, its blocks and the paragraph around a highlight', () => {
    const doc = loadDom(FIXTURE);
    const answer = row(doc, 1);
    const prose = answer.querySelector('[data-cds="Prose"]')!;
    const p = doc.createElement('p');
    p.innerHTML = `Kept before. ${JUNK} Kept after.`;
    prose.appendChild(p);
    prose.insertAdjacentHTML('beforeend', JUNK);
    const texts = [adapter.getMessageContent(answer), adapter.getMessageText(answer), adapter.getMessageBlocks(answer).map((b) => b.text).join('\n')];
    const range = { commonAncestorContainer: p.firstChild!, toString: () => 'Kept before.' } as unknown as Range;
    texts.push(adapter.getParagraphAround(range));
    for (const text of texts) {
      expect(text).not.toMatch(/junk/i);
      expect(text).toContain('Kept before.');
      expect(text).toContain('Kept after.');
    }
  });

  it('leaves them out of a question', () => {
    const doc = loadDom(FIXTURE);
    const question = row(doc, 0);
    const own = question.querySelector('[data-testid="user-message"]') ?? question;
    own.insertAdjacentHTML('beforeend', JUNK);
    expect(adapter.getMessageContent(question)).not.toMatch(/junk/i);
    expect(adapter.getMessageText(question)).not.toMatch(/junk/i);
  });
});
