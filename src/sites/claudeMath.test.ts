// claude.ai math (live check B1f, 2026-12-12; fixture fixtures/claude-math.html, a throwaway chat
// "Formula and list formatting demo"). claude.ai renders formulas with KaTeX: each `.katex` holds the
// formula three times (MathML, the TeX source in `annotation[encoding="application/x-tex"]`, and the
// rendered glyphs in `.katex-html`), and display math is a `span.katex-display` placed directly in
// the answer's block container, in none of the block tags the reader took.
// Seen live before the fix: every inline formula read three times ("a2+b2=c2a^2 + b^2 = c^2a2+b2=c2"),
// single letters as "aaa", and the display equation missing: a well-formed prompt with the wrong
// content (the recurring failure mode). No claude.ai fixture had math until this one.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SiteAdapter } from './types';

let adapter: Required<SiteAdapter>;

beforeAll(async () => {
  loadDom('<div></div>');
  adapter = (await import('./claude')).claudeAdapter as Required<SiteAdapter>;
});

function loadDom(bodyHtml: string, pathname = '/chat/math'): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname };
  return document as unknown as Document;
}

const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
const MATH = read('claude-math.html');
const row = (doc: Document, i: number) => doc.querySelector<HTMLElement>(`[data-testid="transcript-row"][data-index="${i}"]`)!;
const DISPLAY = '$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$';

function textsIn(el: Element): Text[] {
  const out: Text[] = [];
  const walker = el.ownerDocument.createTreeWalker(el, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
  return out;
}
/** A selection from the start of `first` to the end of `last`, as a browser Range gives it (linkedom has no full Range). */
function over(first: Text, last: Text, common: Node): Range {
  return { startContainer: first, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: common, toString: () => '' } as unknown as Range;
}
/** A selection of every glyph of a formula's rendered part. */
function glyphsOf(katex: Element): Range {
  const t = textsIn(katex.querySelector('.katex-html')!);
  return over(t[0]!, t[t.length - 1]!, katex);
}

describe('claude.ai math is read once, from its TeX source', () => {
  it('an inline formula is $…$, once: no MathML or rendered glyphs beside it', () => {
    const doc = loadDom(MATH);
    const content = adapter.getMessageContent(row(doc, 1));
    expect(content).toContain('$a^2 + b^2 = c^2$');
    expect(content).not.toContain('a2+b2=c2');
    expect(content).not.toMatch(/c\^2a/);
  });

  it('the display equation is its own block, $$…$$, between the paragraph before it and the list after it', () => {
    const doc = loadDom(MATH);
    const blocks = adapter.getMessageBlocks(row(doc, 1));
    const i = blocks.findIndex((b) => b.text === DISPLAY);
    expect(i).toBeGreaterThan(0);
    expect(blocks[i]!.type).toBe('paragraph');
    expect(blocks[i - 1]!.text).toContain('$a^2 + b^2 = c^2$');
    expect(blocks[i + 1]!.type).toBe('list-item');
    expect(adapter.getMessageContent(row(doc, 1))).toContain(DISPLAY);
  });

  it('single-letter and operator formulas are $a$, $+$, $-$, never "aaa", "+++" or "−-−"', () => {
    const doc = loadDom(MATH);
    const content = adapter.getMessageContent(row(doc, 1));
    for (const tex of ['$a$', '$b$', '$c$', '$+$', '$-$', '$ax^2 + bx + c = 0$']) expect(content, tex).toContain(tex);
    expect(content).not.toMatch(/aaa|bbb|ccc|\+\+\+|−-−/);
  });

  it('the paragraph around a highlight is read the same way (the display equation is a paragraph of its own)', () => {
    const doc = loadDom(MATH);
    expect(adapter.getParagraphAround(glyphsOf(row(doc, 1).querySelector('.katex-display .katex')!))).toBe(DISPLAY);
    const inline = adapter.getParagraphAround(glyphsOf(row(doc, 1).querySelector('p .katex')!));
    expect(inline).toContain('$a^2 + b^2 = c^2$');
    expect(inline).not.toContain('a2+b2');
  });

  it('display math inside a paragraph (not seen) belongs to that paragraph: read once, in it, and its paragraph is the whole block', () => {
    const doc = loadDom(MATH);
    const display = row(doc, 1).querySelector('.katex-display')!;
    const p = row(doc, 1).querySelector('p')!;
    p.appendChild(display);
    const blocks = adapter.getMessageBlocks(row(doc, 1));
    expect(blocks.filter((b) => b.text.includes(DISPLAY))).toHaveLength(1);
    expect(blocks[0]!.text).toContain('$a^2 + b^2 = c^2$');
    expect(blocks[0]!.text).toContain(DISPLAY);
    expect(adapter.getParagraphAround(glyphsOf(display.querySelector('.katex')!))).toBe(blocks[0]!.text);
  });

  it('a formula with no TeX annotation (not seen) is read once, as its rendered glyphs', () => {
    const doc = loadDom(MATH);
    const katex = row(doc, 1).querySelector('p .katex')!;
    katex.querySelector('annotation')!.remove();
    const content = adapter.getMessageContent(row(doc, 1));
    const rendered = katex.querySelector('.katex-html')!.textContent!.replace(/\s+/g, '');
    expect(content.replace(/\s+/g, '')).toContain(rendered);
    expect(content.replace(/\s+/g, '')).not.toContain(rendered + rendered.slice(0, 3));
  });
});

describe('no words lost: every word of every claude.ai message reaches the reader', () => {
  // claude-message.html is a bare reply (no transcript row), so the adapter cannot read it as a message.
  // claude-table.html (v12 Task 15b item 1): a table, with a code block in the same answer. Table text
  // must reach the reader. Before item 1 this check could not see it go missing: tables had no fixture,
  // and its code-chrome rule (below, until then "text outside a block whose parent holds a <pre>")
  // dropped a whole table from the EXPECTED words whenever the answer also had a code block, as the
  // claude-table.html answer does. The rule is now the adapter's own (inCodeChrome), and a row is a block.
  const FIXTURES = ['short-chat.html', 'long-chat-with-code.html', 'claude-conversation-2026-12.html', 'claude-math.html', 'claude-table.html'];
  const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, .katex-display';

  /** Code-block chrome, as the adapter judges it: outside every block, and the nearest container holding a <pre> holds no other block. */
  function isCodeChrome(el: Element): boolean {
    if (el.closest(BLOCKS)) return false;
    for (let container: Element | null = el; container; container = container.parentElement) {
      if (container.querySelector('pre')) return Array.from(container.querySelectorAll(BLOCKS)).every((b) => b.closest('pre'));
    }
    return false;
  }

  /** The words a reader of the page sees in a message, formulas written as the reader writes them. */
  function expectedWords(content: Element): string[] {
    const clone = content.cloneNode(true) as Element;
    clone.querySelectorAll('style, script, noscript, template').forEach((e) => e.remove());
    for (const display of Array.from(clone.querySelectorAll('.katex-display'))) {
      display.replaceWith(clone.ownerDocument.createTextNode(` $$${display.querySelector('annotation')!.textContent!.trim()}$$ `));
    }
    for (const k of Array.from(clone.querySelectorAll('.katex'))) {
      k.replaceWith(clone.ownerDocument.createTextNode(`$${k.querySelector('annotation')!.textContent!.trim()}$`));
    }
    // Code-block chrome (language label, Copy button) is left out on purpose (v5).
    for (const el of Array.from(clone.querySelectorAll('*'))) {
      if (!el.querySelector(BLOCKS) && isCodeChrome(el)) el.remove();
    }
    // A cell is drawn apart from the next one, though no whitespace may sit between them in the DOM.
    for (const cell of Array.from(clone.querySelectorAll('td, th'))) cell.append(clone.ownerDocument.createTextNode(' '));
    return (clone.textContent ?? '').split(/\s+/).filter(Boolean);
  }

  function contentElements(doc: Document): Element[] {
    return Array.from(
      doc.querySelectorAll('[data-cds="UserMessage"] [data-testid="user-message"], [data-perf-reply-text], [data-cds="AssistantMessage"] [data-cds="Prose"]'),
    );
  }

  for (const name of FIXTURES) {
    it(name, () => {
      const doc = loadDom(read(name));
      const messages = adapter.getAllMessages();
      expect(messages.length, name).toBeGreaterThan(0);
      const out = new Set(messages.flatMap((m) => adapter.getMessageContent(m.element).split(/\s+/)));
      const lost = contentElements(doc).flatMap((c) => expectedWords(c).filter((w) => !out.has(w)));
      expect(lost, name).toEqual([]);
    });
  }

  it('text outside every block is only code-block chrome (so the check above leaves nothing else out)', () => {
    for (const name of FIXTURES) {
      const doc = loadDom(read(name));
      for (const content of contentElements(doc)) {
        const walker = doc.createTreeWalker(content, 4);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent!.trim()) continue;
          const p = n.parentElement!;
          if (p.closest(BLOCKS) || p.closest('style, script, noscript, template')) continue;
          expect(isCodeChrome(p) ? 'code chrome' : `outside any block at ${p.tagName}`, name).toBe('code chrome');
        }
      }
    }
  });
});

describe('a claude.ai formula highlight is sent as its TeX (B2h on claude.ai)', () => {
  it('an inline formula gives $…$, which is exactly the text of its paragraph', () => {
    const doc = loadDom(MATH);
    const range = glyphsOf(row(doc, 1).querySelector('p .katex')!);
    expect(adapter.getFormulaHighlight(range)).toBe('$a^2 + b^2 = c^2$');
    expect(adapter.getParagraphAround(range)).toContain(adapter.getFormulaHighlight(range)!);
  });

  it('the display equation gives $$…$$', () => {
    const doc = loadDom(MATH);
    expect(adapter.getFormulaHighlight(glyphsOf(row(doc, 1).querySelector('.katex-display .katex')!))).toBe(DISPLAY);
  });

  it('a formula plus a word outside it: the formula as its TeX, the word kept (v12 Task 13; was null)', () => {
    const doc = loadDom(MATH);
    const p = row(doc, 1).querySelector('p')!;
    const first = textsIn(p.querySelector('.katex .katex-html')!)[0]!;
    const after = textsIn(p).filter((t) => !t.parentElement!.closest('.katex')).at(-1)!;
    const out = adapter.getFormulaHighlight(over(first, after, p))!;
    expect(out.startsWith('$a^2 + b^2 = c^2$')).toBe(true);
    expect(out.length).toBeGreaterThan('$a^2 + b^2 = c^2$'.length);
  });

  it('plain text gives null', () => {
    const doc = loadDom(read('claude-conversation-2026-12.html'), '/chat/new-layout');
    const t = textsIn(doc.querySelector('[data-cds="Prose"] p')!);
    expect(adapter.getFormulaHighlight(over(t[0]!, t[t.length - 1]!, t[0]!.parentElement!))).toBeNull();
  });
});

// v12 Task 13 (item 6): a selection that mixes words with whole formulas sends each whole formula as its TeX.
describe('claude.ai: a mixed selection writes each whole formula as its TeX (v12 Task 13)', () => {
  it('word + whole inline formula + word: $…$ between the words, once', () => {
    const doc = loadDom(MATH);
    const p = row(doc, 1).querySelector('p')!;
    const first = textsIn(p).find((t) => !t.parentElement!.closest('.katex'))!;
    const after = textsIn(p).filter((t) => !t.parentElement!.closest('.katex')).at(-1)!;
    const out = adapter.getFormulaHighlight(over(first, after, p))!;
    expect(out).not.toBeNull();
    expect(out.split('$a^2 + b^2 = c^2$').length - 1).toBe(1);
    expect(out).not.toContain('a2+b2');
    expect(adapter.getSelectionText(over(first, after, p))).toBe(out); // the popup quote is the same text
  });

  it('a selection starting inside the only formula, no other formula: nothing to replace (null), the browser text is sent', () => {
    const doc = loadDom(MATH);
    const p = row(doc, 1).querySelector('p')!;
    const glyphs = textsIn(p.querySelector('.katex .katex-html')!);
    const after = textsIn(p).filter((t) => !t.parentElement!.closest('.katex')).at(-1)!;
    const range = { startContainer: glyphs[1]!, startOffset: 0, endContainer: after, endOffset: after.data.length, commonAncestorContainer: p, toString: () => '' } as unknown as Range;
    expect(adapter.getFormulaHighlight(range)).toBeNull();
  });
});
