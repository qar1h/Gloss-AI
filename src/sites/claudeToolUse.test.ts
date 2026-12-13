// claude.ai answers with tool-use rows and source chips (v12 Task 0b; plan section 14). Fixtures, two
// throwaway chats captured 2026-12-13 by download:
//   - claude-tool-use.html (the rainbow chat): answer 1 is the screen-reader heading, a tool row
//     ("Settling where â€¦") BEFORE the first body, a body, a second tool row ("Used a tool"), a second
//     body and the action bar; answer 3 is a plain single-body answer.
//   - claude-tool-use-2.html: answer 1 is a web search (a lead-in body, a "Searched the web" row, then
//     a body whose paragraphs end in source chips, `span[data-not-prose][data-citations]`); answer 3
//     is an analysis-tool answer whose row is closed and holds only its title.
// Before this, an answer with more than one outer Prose was refused ("more than one text body"), and
// worse, its row had no role: never indexed, never a nearby message. And source chips were read into
// their sentence ("â€¦ capture. sciencedaily.com +3"), the ChatGPT citation-pill bug of v11 again.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CLAUDE_EXCLUSIONS, bodiesOf } from './claudeExclusions';
import { elementShape } from './structure';
import type { SiteAdapter } from './types';

let adapter: Required<SiteAdapter>;

beforeAll(async () => {
  loadDom('<div></div>');
  adapter = (await import('./claude')).claudeAdapter as Required<SiteAdapter>;
});

afterEach(() => vi.restoreAllMocks());

function loadDom(bodyHtml: string, pathname = '/chat/tool-use'): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname };
  return document as unknown as Document;
}

// CRLF -> LF as a browser's HTML parser does (linkedom does not).
const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
const TOOL = read('claude-tool-use.html');
const TOOL2 = read('claude-tool-use-2.html');
const CONV = read('claude-conversation-2026-12.html');

const ANSWER = '[data-cds="AssistantMessage"]';
const PROSE = '[data-cds="Prose"]';
const TOOL_ROW = '[data-testid="TurnStatus"]';
const CHIP = '[data-citations]';

const TOOL_REASON = "This is one of Claude's tool steps, not part of its answer, so I don't explain it.";
const CHIP_REASON = "This is a source link, not part of Claude's answer, so I don't explain it.";

const row = (doc: Document, i: number) => doc.querySelector<HTMLElement>(`[data-testid="transcript-row"][data-index="${i}"]`)!;
const answerOf = (r: HTMLElement) => r.querySelector(ANSWER)!;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

function textsIn(el: Element): Text[] {
  const out: Text[] = [];
  const walker = el.ownerDocument.createTreeWalker(el, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
  return out;
}

function commonAncestor(a: Node, b: Node): Node {
  for (let n: Node | null = a; n; n = n.parentNode) if (n.contains(b)) return n;
  throw new Error('no common ancestor');
}

/** A selection from the start of `first` to the end of `last`, as a browser Range gives it (linkedom has no full Range). */
function over(first: Text, last: Text): Range {
  return {
    startContainer: first,
    startOffset: 0,
    endContainer: last,
    endOffset: last.data.length,
    commonAncestorContainer: commonAncestor(first, last),
    toString: () => '',
  } as unknown as Range;
}

/** The answer's outer Proses that are not inside a tool row, read off the fixture by the test itself. */
function outerBodies(answer: Element): Element[] {
  return Array.from(answer.querySelectorAll(PROSE)).filter((p) => !p.closest(TOOL_ROW) && !p.parentElement!.closest(PROSE));
}

const TOOL_ANSWERS: [string, string, number][] = [
  ['claude-tool-use.html (rainbow)', TOOL, 1],
  ['claude-tool-use-2.html (web search)', TOOL2, 1],
  ['claude-tool-use-2.html (analysis tool)', TOOL2, 3],
];

describe('claude.ai: an answer with tool rows', () => {
  for (const [label, html, index] of TOOL_ANSWERS) {
    it(`reads every body in order, no tool-row text: ${label}`, () => {
      const doc = loadDom(html);
      const r = row(doc, index);
      const bodies = outerBodies(answerOf(r));
      expect(bodies).toHaveLength(2);
      const content = adapter.getMessageContent(r);
      const text = adapter.getMessageText(r);
      const firstOf = (body: Element) => norm(body.querySelector('p, h3, li')!.textContent!).slice(0, 30);
      const at = bodies.map((b) => content.indexOf(firstOf(b)));
      expect(at[0], 'first body').toBeGreaterThanOrEqual(0);
      expect(at[1]!, 'second body after the first').toBeGreaterThan(at[0]!);
      expect(text.indexOf(firstOf(bodies[1]!))).toBeGreaterThan(text.indexOf(firstOf(bodies[0]!)));
      for (const status of Array.from(answerOf(r).querySelectorAll(TOOL_ROW))) {
        for (const t of textsIn(status)) {
          expect(content, 'tool-row text in the content').not.toContain(t.data.trim());
          expect(text, 'tool-row text in the change key').not.toContain(t.data.trim());
        }
      }
      expect(content).not.toContain('Claude responded');
      expect(content).not.toMatch(/minutes? ago|just now/);
      expect(adapter.getMessageBlocks(r).length).toBeGreaterThan(1);
    });
  }

  it('the rainbow answer: a tool row comes before any body, and the content starts with the first body', () => {
    const doc = loadDom(TOOL);
    const answer = answerOf(row(doc, 1));
    const firstRow = answer.querySelector(TOOL_ROW)!;
    const firstBody = outerBodies(answer)[0]!;
    expect(firstRow.compareDocumentPosition(firstBody) & 4).toBeTruthy(); // DOCUMENT_POSITION_FOLLOWING
    expect(adapter.getMessageContent(row(doc, 1)).startsWith(norm(firstBody.querySelector('p')!.textContent!))).toBe(true);
  });

  it('bodiesOf gives the outer Proses outside every exclusion, in document order', () => {
    for (const [label, html, index] of TOOL_ANSWERS) {
      const doc = loadDom(html);
      const answer = answerOf(row(doc, index));
      expect(bodiesOf(answer), label).toEqual(outerBodies(answer));
    }
  });

  it('the answer is recognised (role assistant, id from data-index), so it is indexed and can be a nearby message', () => {
    for (const html of [TOOL, TOOL2]) {
      const doc = loadDom(html);
      const messages = adapter.getAllMessages();
      expect(messages.map((m) => m.id)).toEqual(['0', '1', '2', '3']);
      expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
      expect(adapter.getUnrecognizedRowIds()).toEqual([]);
      const second = outerBodies(answerOf(row(doc, 1)))[1]!;
      const node = textsIn(second)[0]!;
      const message = adapter.getMessageForNode(node);
      expect(message?.id).toBe('1');
      expect(message?.role).toBe('assistant');
      expect(adapter.explainBlockedReason(node)).toBeNull();
    }
  });

  it("a following answer's nearby messages include it", () => {
    for (const html of [TOOL, TOOL2]) {
      const doc = loadDom(html);
      const recent = adapter.getRecentMessages('3', 2);
      expect(recent.messages.map((m) => m.id)).toEqual(['1', '2']);
      const second = outerBodies(answerOf(row(doc, 1)))[1]!;
      expect(recent.messages[0]!.text).toContain(norm(second.querySelector('p, h3')!.textContent!).slice(0, 30));
      expect(adapter.getUserQuestionFor('3').message?.id).toBe('2');
    }
  });

  it('a highlight in a tool row gets the reason (its title and its hidden live region alike)', () => {
    for (const html of [TOOL, TOOL2]) {
      const doc = loadDom(html);
      const rows = Array.from(doc.querySelectorAll(`${ANSWER} ${TOOL_ROW}`));
      expect(rows.length).toBeGreaterThan(0);
      for (const status of rows) {
        for (const t of textsIn(status)) {
          expect(adapter.getMessageForNode(t)).toBeNull();
          expect(adapter.explainBlockedReason(t)).toBe(TOOL_REASON);
        }
      }
    }
  });

  it('a highlight on the action bar (its time) is not explained, and says why', () => {
    const doc = loadDom(TOOL);
    const time = textsIn(answerOf(row(doc, 1)).querySelector('[data-testid="message-actions"]')!)[0]!;
    expect(adapter.getMessageForNode(time)).toBeNull();
    expect(adapter.explainBlockedReason(time)).toMatch(/not the answer itself/);
  });

  it('an opened tool row (data-closed removed, code added inside it) changes nothing that is read', () => {
    for (const [label, html, index] of TOOL_ANSWERS) {
      const doc = loadDom(html);
      const r = row(doc, index);
      const readAll = () => ({ content: adapter.getMessageContent(r), text: adapter.getMessageText(r), blocks: adapter.getMessageBlocks(r) });
      const before = readAll();
      for (const status of Array.from(r.querySelectorAll(TOOL_ROW))) {
        status.removeAttribute('data-closed');
        status.setAttribute('data-state', 'open');
        const details = doc.createElement('div');
        details.innerHTML = '<div data-cds="Prose"><pre><code>for n in range(2, 50):\n    print(n)</code></pre><p>Output: 2 3 5 7</p></div>';
        status.appendChild(details);
      }
      expect(readAll(), label).toEqual(before);
    }
  });

  it('text outside bodies and exclusions logs a structure-only warning and is not read', () => {
    const doc = loadDom(TOOL2);
    const r = row(doc, 1);
    const extra = doc.createElement('div');
    extra.setAttribute('data-unseen-panel', '');
    extra.innerHTML = '<span>Zebra quartz marmalade</span>';
    const bodies = outerBodies(answerOf(r));
    bodies[1]!.parentElement!.insertBefore(extra, bodies[1]!);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const content = adapter.getMessageContent(r);
    expect(content).not.toContain('Zebra');
    expect(adapter.getMessageText(r)).not.toContain('Zebra');
    expect(content).toContain(norm(bodies[1]!.querySelector('p')!.textContent!).slice(0, 30)); // the bodies are still read
    const logged = JSON.stringify(warn.mock.calls);
    expect(warn).toHaveBeenCalled();
    expect(logged).toContain('[gloss-ai]');
    expect(logged).toContain('data-unseen-panel');
    expect(logged).not.toContain('Zebra');
  });

  it('the plain answer after a tool answer reads byte for byte as a single-Prose answer (pinned before the change)', () => {
    const doc = loadDom(TOOL);
    const r = row(doc, 3);
    expect(outerBodies(answerOf(r))).toHaveLength(1);
    expect(sha(adapter.getMessageContent(r))).toBe('0eef496800ef1f77');
    expect(sha(adapter.getMessageText(r))).toBe('09619b23ff33ab5c');
    expect(sha(JSON.stringify(adapter.getMessageBlocks(r)))).toBe('bf17c209a968f7b8');
  });
});

describe('claude.ai: a selection across two bodies', () => {
  it('the paragraph comes from the body where the selection starts; the highlight has no tool-row text', () => {
    const doc = loadDom(TOOL);
    const r = row(doc, 1);
    const [first, second] = outerBodies(answerOf(r));
    const lastP = Array.from(first!.querySelectorAll('p')).at(-1)!;
    const firstHeading = second!.querySelector('h3')!;
    const range = over(textsIn(lastP)[0]!, textsIn(firstHeading).at(-1)!);
    const insideStart = over(textsIn(lastP)[0]!, textsIn(lastP).at(-1)!);
    expect(adapter.getMessageForNode(range.startContainer)?.id).toBe('1');
    expect(adapter.getParagraphAround(range)).toBe(adapter.getParagraphAround(insideStart));
    const highlight = adapter.getFormulaHighlight(range);
    expect(highlight).not.toBeNull();
    expect(highlight).not.toContain('Used a tool');
    expect(norm(highlight!)).toContain(norm(lastP.textContent!));
    expect(norm(highlight!)).toContain(norm(firstHeading.textContent!));
  });
});

describe('claude.ai: source chips', () => {
  it('source chips are not read; the sentence before them is whole', () => {
    const doc = loadDom(TOOL2);
    const r = row(doc, 1);
    const chips = Array.from(r.querySelectorAll(CHIP));
    expect(chips).toHaveLength(3);
    const content = adapter.getMessageContent(r);
    const blocks = adapter.getMessageBlocks(r).map((b) => b.text);
    for (const chip of chips) {
      for (const t of textsIn(chip)) expect(content).not.toContain(t.data.trim());
      const p = chip.closest('p')!.cloneNode(true) as Element;
      p.querySelectorAll(CHIP).forEach((c) => c.remove());
      expect(blocks).toContain(norm(p.textContent!));
    }
    expect(content).not.toContain('sciencedaily.com');
    expect(content).not.toContain('science.nasa.gov');
    expect(content).not.toMatch(/\+[23]\b/);
  });

  it('getMessageText leaves them out too, so the change key and the content agree', () => {
    const doc = loadDom(TOOL2);
    const r = row(doc, 1);
    const text = adapter.getMessageText(r);
    for (const chip of Array.from(r.querySelectorAll(CHIP))) for (const t of textsIn(chip)) expect(text).not.toContain(t.data.trim());
    // A chip changing (a different source count, say) changes neither the key nor the content.
    const content = adapter.getMessageContent(r);
    for (const chip of Array.from(r.querySelectorAll(CHIP))) textsIn(chip).forEach((t) => (t.data = 'other-source.example +9'));
    expect(adapter.getMessageText(r)).toBe(text);
    expect(adapter.getMessageContent(r)).toBe(content);
  });

  it('the paragraph around a highlight next to a chip has no chip text', () => {
    const doc = loadDom(TOOL2);
    const chip = row(doc, 1).querySelector(CHIP)!;
    const words = textsIn(chip.closest('p')!).filter((t) => !t.parentElement!.closest(CHIP));
    const paragraph = adapter.getParagraphAround(over(words[0]!, words.at(-1)!));
    expect(paragraph).not.toContain('sciencedaily.com');
    expect(paragraph.length).toBeGreaterThan(50);
  });

  it('a highlight that is only a source chip gets the reason; a selection with words and a chip sends the words', () => {
    const doc = loadDom(TOOL2);
    for (const chip of Array.from(row(doc, 1).querySelectorAll(CHIP))) {
      const chipTexts = textsIn(chip);
      for (const t of chipTexts) {
        expect(adapter.getMessageForNode(t)).toBeNull();
        expect(adapter.explainBlockedReason(t)).toBe(CHIP_REASON);
      }
      const p = chip.closest('p')!;
      const words = textsIn(p).filter((t) => !t.parentElement!.closest(CHIP));
      const range = over(words[0]!, chipTexts.at(-1)!);
      expect(adapter.getMessageForNode(range.startContainer)?.id).toBe('1');
      const highlight = adapter.getFormulaHighlight(range);
      expect(highlight).not.toBeNull();
      const withoutChip = p.cloneNode(true) as Element;
      withoutChip.querySelectorAll(CHIP).forEach((c) => c.remove());
      expect(norm(highlight!)).toBe(norm(withoutChip.textContent!));
    }
  });

  it('a selection with no chip and no formula keeps its own text (null)', () => {
    const doc = loadDom(TOOL2);
    const p = outerBodies(answerOf(row(doc, 3)))[1]!.querySelector('p')!;
    const t = textsIn(p);
    expect(adapter.getFormulaHighlight(over(t[0]!, t.at(-1)!))).toBeNull();
  });
});

describe('claude.ai: data-not-prose is not an exclusion', () => {
  it('div[data-not-prose] around a code block is still read (claude-conversation-2026-12.html)', () => {
    const doc = loadDom(CONV);
    const r = row(doc, 1);
    expect(r.querySelector('div[data-not-prose] pre')).not.toBeNull();
    expect(adapter.getMessageContent(r)).toContain('def reverse_string(text):\n    return text[::-1]');
    expect(adapter.getMessageBlocks(r)[0]!.type).toBe('code');
  });
});

describe('accounting: every text node in every claude.ai answer is in a read body or a named exclusion', () => {
  const FIXTURES = ['claude-conversation-2026-12.html', 'claude-math.html', 'claude-tool-use.html', 'claude-tool-use-2.html'];
  const docs = () => FIXTURES.map((name) => ({ name, doc: parseHTML(read(name)).document as unknown as Document }));

  /** The exclusion an element is inside, below `answer`, innermost first (the test's own walk). */
  function excludedBy(el: Element, answer: Element): string | null {
    for (let e: Element | null = el; e && e !== answer.parentElement; e = e.parentElement) {
      const hit = CLAUDE_EXCLUSIONS.find((x) => e!.matches(x.selector));
      if (hit) return hit.name;
    }
    return null;
  }

  it('every exclusion entry has a unique name, a reason and fixtures it was seen in', () => {
    expect(CLAUDE_EXCLUSIONS.map((e) => e.name).sort()).toEqual(['action bar', 'screen-reader heading', 'source chip', 'tool row']);
    for (const e of CLAUDE_EXCLUSIONS) {
      expect(e.reason.length, e.name).toBeGreaterThan(10);
      const named = e.fixture.split(/,\s*/);
      for (const f of named) expect(FIXTURES, `${e.name}: ${f}`).toContain(f);
    }
  });

  it('every exclusion matches a real element holding text inside an answer, in every fixture it names (no guessed selectors)', () => {
    const all = docs();
    for (const e of CLAUDE_EXCLUSIONS) {
      for (const f of e.fixture.split(/,\s*/)) {
        const doc = all.find((d) => d.name === f)!.doc;
        const hits = Array.from(doc.querySelectorAll(`${ANSWER} ${e.selector}`));
        expect(hits.length, `${e.name} in ${f}`).toBeGreaterThan(0);
        expect(hits.some((h) => h.textContent!.trim().length > 0), `${e.name} in ${f} holds text`).toBe(true);
      }
    }
  });

  for (const name of FIXTURES) {
    it(name, () => {
      const doc = parseHTML(read(name)).document as unknown as Document;
      const answers = Array.from(doc.querySelectorAll(ANSWER));
      expect(answers.length).toBeGreaterThan(0);
      const unaccounted: string[] = [];
      const used = new Set<string>();
      for (const answer of answers) {
        const bodies = bodiesOf(answer);
        for (const t of textsIn(answer)) {
          const parent = t.parentElement!;
          if (parent.closest('style, script, noscript, template')) continue;
          const ex = excludedBy(parent, answer);
          if (ex) {
            used.add(ex);
            continue;
          }
          if (bodies.some((b) => b.contains(t))) continue;
          unaccounted.push(elementShape(parent));
        }
      }
      expect(unaccounted, name).toEqual([]);
      const expectedUse = CLAUDE_EXCLUSIONS.filter((e) => e.fixture.split(/,\s*/).includes(name)).map((e) => e.name).sort();
      expect([...used].sort(), name).toEqual(expectedUse);
    });
  }
});

describe('no words lost in the tool-use fixtures: every word of every body (chips and code chrome aside) reaches the content', () => {
  for (const [name, html] of [['claude-tool-use.html', TOOL], ['claude-tool-use-2.html', TOOL2]] as const) {
    it(name, () => {
      const doc = loadDom(html);
      const messages = adapter.getAllMessages();
      const out = new Set(messages.flatMap((m) => adapter.getMessageContent(m.element).split(/\s+/)));
      const lost: string[] = [];
      for (const answer of Array.from(doc.querySelectorAll(ANSWER))) {
        for (const body of outerBodies(answer)) {
          const clone = body.cloneNode(true) as Element;
          clone.querySelectorAll(CHIP).forEach((c) => c.remove());
          for (const w of (clone.textContent ?? '').split(/\s+/).filter(Boolean)) if (!out.has(w)) lost.push(w);
        }
      }
      expect(lost, name).toEqual([]);
    });
  }
});
