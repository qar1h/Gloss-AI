// v12 Task 0b fix 2: a zero-width overlap with an excluded part (claude.ai). Seen live 2026-12-13: a
// drag that starts in the blank space right after a source chip at the end of a paragraph ("...
// sciencedaily.com +3") lands its start INSIDE the chip's last text node, at its very end. Nothing
// of the chip is selected, but the click was refused with the source-link reason. The adapter's
// `adjustSelection` moves such a boundary just outside the part, strictly (zero characters, not
// "only whitespace"), and readFocal applies it once for the click and for __glossPrompt().
//
// v12 Task 15c fix 1 (the ruling after live check 16): a boundary inside a part with characters of it
// selected is no longer refused when answer text is selected too. The end is moved onto that text (the
// readable-text rule, trimToReadable), and the part's characters are dropped from the highlight; a part's
// reason is only for a selection that lies wholly inside it. The zero-width move above still comes first
// and still lands just outside the part; the tests below that said "still refused" now say "explained".
//
// Real fixtures (claude-tool-use.html, claude-tool-use-2.html). linkedom's Range is incomplete, so
// the tests use a small stand-in with the methods Chrome's Range has and the adapter calls
// (cloneRange, setStartAfter, setEndBefore, setStart, setEnd).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { selectedText } from './formulaSelection';
import type { SiteAdapter } from './types';

const site = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('@/sites', () => ({ requireAdapter: () => site.adapter }));

let adapter: Required<SiteAdapter>;
let readRawFocal: (range: Range, highlight: string) => import('@/context/types').RawFocal | null;
let whyNotExplainable: (range: Range) => string | null;

beforeAll(async () => {
  loadDom('<div></div>');
  adapter = (await import('./claude')).claudeAdapter as Required<SiteAdapter>;
  site.adapter = adapter;
  ({ readRawFocal, whyNotExplainable } = await import('../content/readFocal'));
});

function loadDom(bodyHtml: string): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname: '/chat/selection-edge' };
  return document as unknown as Document;
}

const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
const TOOL = read('claude-tool-use.html');
const TOOL2 = read('claude-tool-use-2.html');

const ANSWER = '[data-cds="AssistantMessage"]';
const PROSE = '[data-cds="Prose"]';
const CHIP = '[data-citations]';
const TOOL_ROW = '[data-testid="TurnStatus"]';
const TOOL_REASON = "This is one of Claude's tool steps, not part of its answer, so I don't explain it.";
const CHIP_REASON = "This is a source link, not part of Claude's answer, so I don't explain it.";

const row = (doc: Document, i: number) => doc.querySelector<HTMLElement>(`[data-testid="transcript-row"][data-index="${i}"]`)!;

/** Every text node under `el`, empty and whitespace-only ones included. */
function allTexts(el: Node): Text[] {
  const out: Text[] = [];
  const walker = (el.ownerDocument ?? (el as Document)).createTreeWalker(el, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

const indexIn = (node: Node) => Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode);

/** The few parts of a browser Range this code uses, with the live behaviour of the boundary setters. */
class FakeRange {
  constructor(
    public startContainer: Node,
    public startOffset: number,
    public endContainer: Node,
    public endOffset: number,
  ) {}
  get commonAncestorContainer(): Node {
    for (let n: Node | null = this.startContainer; n; n = n.parentNode) if (n.contains(this.endContainer)) return n;
    throw new Error('no common ancestor');
  }
  cloneRange() {
    return new FakeRange(this.startContainer, this.startOffset, this.endContainer, this.endOffset);
  }
  setStart(node: Node, offset: number) {
    this.startContainer = node;
    this.startOffset = offset;
  }
  setEnd(node: Node, offset: number) {
    this.endContainer = node;
    this.endOffset = offset;
  }
  setStartAfter(node: Node) {
    this.setStart(node.parentNode!, indexIn(node) + 1);
  }
  setEndBefore(node: Node) {
    this.setEnd(node.parentNode!, indexIn(node));
  }
  toString() {
    return selectedText(this as unknown as Range).map((p) => p.text).join('');
  }
}

const range = (sc: Node, so: number, ec: Node, eo: number) => new FakeRange(sc, so, ec, eo) as unknown as Range;
const bounds = (r: Range) => [r.startContainer, r.startOffset, r.endContainer, r.endOffset] as const;

/** The first source chip of the web-search answer, the paragraph it ends, and the paragraph after it. */
function chipCase() {
  const doc = loadDom(TOOL2);
  const chip = row(doc, 1).querySelector(CHIP)!;
  const p = chip.closest('p')!;
  const next = p.nextElementSibling as Element;
  expect(next.tagName).toBe('P');
  expect(p.lastElementChild).toBe(chip); // the chip really ends its paragraph
  const chipTexts = allTexts(chip);
  // The chip's text, in order: "sciencedaily.com", " +3", then an icon glyph (a private-use character in
  // span[data-cds="Icon"]), so " +3" is NOT the chip's last text node (the 2026-12-13 live case).
  const plus3 = chipTexts.find((t) => t.data === ' +3')!;
  const icon = chipTexts.at(-1)!;
  expect(plus3.data.length).toBe(3);
  expect(icon.parentElement!.closest('[data-cds="Icon"]')).not.toBeNull();
  expect(chipTexts.indexOf(icon)).toBeGreaterThan(chipTexts.indexOf(plus3));
  const nextText = allTexts(next).find((t) => t.data.trim().length > 12)!;
  const prevText = allTexts(p).filter((t) => !t.parentElement!.closest(CHIP)).find((t) => t.data.trim().length > 12)!;
  return { doc, chip, p, next, chipTexts, plus3, icon, nextText, prevText };
}

describe('claude.ai: a zero-width overlap with a source chip is not a selection inside it', () => {
  it('the live case: a drag from the end of the chip text " +3" (its icon glyph still follows) into the next paragraph is explained, answer text only', () => {
    const { plus3, nextText } = chipCase();
    const last = plus3;
    const original = range(last, last.data.length, nextText, 10);
    const highlight = original.toString();
    expect(highlight.length).toBeGreaterThan(0);
    expect(highlight).not.toContain('sciencedaily.com'); // the browser's own text has none of the chip: zero characters of it

    expect(adapter.getMessageForNode(original.startContainer)).toBeNull(); // the bug: today this start is refused
    const focal = readRawFocal(original, highlight);
    expect(focal).not.toBeNull();
    expect(focal!.source.id).toBe('1');
    expect(focal!.highlight.replace(/\s+/g, ' ').trim()).toBe(highlight.replace(/[\uE000-\uF8FF]/g, '').replace(/\s+/g, ' ').trim());
    expect(focal!.paragraph).not.toContain('sciencedaily.com');
    expect(focal!.paragraph).not.toMatch(/\+\d\b/);
    expect(focal!.paragraph).toContain(nextText.data.slice(0, 10));
    expect(whyNotExplainable(original)).not.toBe(CHIP_REASON);
    // The answer text is all there: the next paragraph from the start of the selection on.
    expect(adapter.getParagraphAround(adapter.adjustSelection(original))).toContain(nextText.data.slice(0, 10));
  });

  it('the highlight of the live drag has no icon glyph and no chip text, and all of the answer text', () => {
    const { plus3, icon, next, nextText } = chipCase();
    const texts = allTexts(next);
    const upToEnd = texts.slice(0, texts.indexOf(nextText)).map((t) => t.data).join('') + nextText.data.slice(0, 10);
    const answer = upToEnd.replace(/\s+/g, ' ').trim();
    // What a browser gives: the chip's invisible icon glyph first, then the answer text.
    const browserText = `${icon.data}\n\n${upToEnd}`;
    expect(browserText).toMatch(/[\uE000-\uF8FF]/);
    const focal = readRawFocal(range(plus3, plus3.data.length, nextText, 10), browserText);
    expect(focal).not.toBeNull();
    expect(focal!.highlight).not.toContain(icon.data);
    expect(focal!.highlight).not.toMatch(/[\uE000-\uF8FF]/);
    expect(focal!.highlight).not.toContain('sciencedaily');
    expect(focal!.highlight.replace(/\s+/g, ' ').trim()).toBe(answer);
  });

  it('with no boundary moved the highlight is exactly the text it was given (as before)', () => {
    const { next, nextText } = chipCase();
    const original = range(allTexts(next)[0]!, 0, nextText, 10);
    expect(adapter.adjustSelection(original)).toBe(original);
    expect(readRawFocal(original, 'exactly this')!.highlight).toBe('exactly this');
  });

  it('the mirror: a drag from an earlier paragraph to the very start of the chip is explained, with answer text only', () => {
    const { chipTexts, prevText } = chipCase();
    const first = chipTexts.find((t) => t.data === 'sciencedaily.com')!; // the chip's first visible text, nothing before it
    const original = range(prevText, 3, first, 0);
    const highlight = original.toString();
    expect(highlight.length).toBeGreaterThan(0);
    expect(highlight).not.toContain('sciencedaily.com');
    const adjusted = adapter.adjustSelection(original);
    expect(adjusted.endContainer).not.toBe(first); // the end now sits just outside the chip
    expect(adapter.getFormulaHighlight(adjusted)).toBeNull(); // nothing of the chip is touched, so the text is the browser's
    const focal = readRawFocal(original, highlight);
    expect(focal).not.toBeNull();
    expect(focal!.source.id).toBe('1');
    expect(focal!.highlight).toBe(highlight);
    expect(focal!.paragraph).not.toContain('sciencedaily.com');
    expect(focal!.paragraph).not.toMatch(/\+\d\b/);
  });

  it('real chip characters (start inside the chip, one character selected) with answer text after: explained, the chip character dropped (Task 15c fix 1)', () => {
    const { chip, plus3, nextText } = chipCase();
    const last = plus3;
    const original = range(last, last.data.length - 1, nextText, 10);
    const adjusted = adapter.adjustSelection(original);
    expect(chip.contains(adjusted.startContainer)).toBe(false); // moved onto the answer text, not by the zero-width rule
    const focal = readRawFocal(original, original.toString());
    expect(focal).not.toBeNull();
    expect(focal!.source.id).toBe('1');
    expect(focal!.highlight).not.toContain('+3');
    expect(focal!.highlight.replace(/\s+/g, ' ').trim()).toBe(nextText.data.slice(0, 10).replace(/\s+/g, ' ').trim());
    expect(focal!.paragraph).not.toContain('sciencedaily.com');
  });

  it('wholly inside the chip (its characters only): still refused with the source-link reason', () => {
    const { plus3 } = chipCase();
    const original = range(plus3, 0, plus3, plus3.data.length);
    expect(adapter.adjustSelection(original)).toBe(original);
    expect(readRawFocal(original, original.toString())).toBeNull();
    expect(whyNotExplainable(original)).toBe(CHIP_REASON);
  });

  it('a start before a real visible chip character (" +3" still follows) is not zero-width, but the answer text after it is explained (Task 15c fix 1)', () => {
    const { chip, chipTexts, nextText } = chipCase();
    const domain = chipTexts.find((t) => t.data === 'sciencedaily.com')!;
    const original = range(domain, domain.data.length, nextText, 10);
    const adjusted = adapter.adjustSelection(original);
    expect(adjusted.startContainer).toBe(nextText); // the readable-text rule, not the zero-width move (which lands in the chip's <p>)
    expect(chip.contains(adjusted.startContainer)).toBe(false);
    const focal = readRawFocal(original, original.toString());
    expect(focal).not.toBeNull();
    expect(focal!.highlight).not.toContain('+3');
  });

  it('only claude.ai\'s icon component is ignored: the same glyph outside [data-cds="Icon"] counts as a character (no zero-width move; the answer text is still explained, Task 15c fix 1)', () => {
    const { p, plus3, icon, nextText } = chipCase();
    icon.parentElement!.closest('[data-cds="Icon"]')!.removeAttribute('data-cds');
    const original = range(plus3, plus3.data.length, nextText, 10);
    const adjusted = adapter.adjustSelection(original);
    expect(adjusted.startContainer).not.toBe(p); // not the zero-width move, which lands just after the chip in its <p>
    expect(adjusted.startContainer).toBe(nextText);
    const focal = readRawFocal(original, original.toString());
    expect(focal).not.toBeNull();
    expect(focal!.highlight).not.toContain(icon.data);
  });

  it('the mirror with a real chip character (end one character into the chip): the chip text is dropped from the highlight, and the end moves out of the chip', () => {
    const { chip, chipTexts, prevText } = chipCase();
    const first = chipTexts.find((t) => t.data === 'sciencedaily.com')!; // the chip's first visible text, nothing before it
    const original = range(prevText, 3, first, 1);
    expect(chip.contains(adapter.adjustSelection(original).endContainer)).toBe(false); // Task 15c fix 1
    const highlight = adapter.getFormulaHighlight(original);
    expect(highlight).not.toBeNull();
    expect(highlight!.length).toBeLessThan(original.toString().length); // the chip's character is dropped
  });

  it('strict: a chip boundary with only whitespace after it is NOT zero-width (no zero-width move); the answer text after it is explained (Task 15c fix 1)', () => {
    const { p, plus3, nextText } = chipCase();
    const last = plus3;
    const spaced = last.data + ' ';
    last.data = spaced;
    const original = range(last, spaced.length - 1, nextText, 10); // selects the one trailing space of the chip
    const adjusted = adapter.adjustSelection(original);
    expect(adjusted.startContainer).not.toBe(p);
    expect(adjusted.startContainer).toBe(nextText);
    expect(readRawFocal(original, original.toString())).not.toBeNull();
  });

  it('an element boundary at the end of the chip (the chip element, past its last child) also counts as zero-width', () => {
    const { chip, nextText } = chipCase();
    const original = range(chip, chip.childNodes.length, nextText, 10);
    const focal = readRawFocal(original, original.toString());
    expect(focal).not.toBeNull();
    expect(focal!.source.id).toBe('1');
  });

  it('uses the outermost excluded part: the start in an inner span of the chip moves out of the whole chip', () => {
    const { chip, p, plus3, nextText } = chipCase();
    const adjusted = adapter.adjustSelection(range(plus3, plus3.data.length, nextText, 10));
    expect(chip.contains(adjusted.startContainer)).toBe(false);
    expect(adjusted.startContainer).toBe(p);
    expect(adjusted.startOffset).toBe(indexIn(chip) + 1);
  });

  it('does not mutate the range it is given', () => {
    const { chipTexts, plus3, nextText, prevText } = chipCase();
    const last = plus3;
    for (const original of [range(last, last.data.length, nextText, 10), range(prevText, 3, chipTexts[0]!, 0)]) {
      const before = bounds(original);
      const adjusted = adapter.adjustSelection(original);
      expect(adjusted).not.toBe(original);
      expect(bounds(original)).toEqual(before);
    }
  });

  it('a range that would end up collapsed or inverted is returned unchanged', () => {
    const { chip, chipTexts, plus3 } = chipCase();
    const last = plus3;
    // Start at the very end of the chip and end at the very start of it: already inverted, and
    // moving the start after the chip and the end before it would leave them even further apart.
    const inverted = range(last, last.data.length, chipTexts[0]!, 0);
    expect(adapter.adjustSelection(inverted)).toBe(inverted);
    // Start at the end of the chip and end at the end of the same chip: zero characters, collapses.
    const collapsed = range(last, last.data.length, last, last.data.length);
    expect(adapter.adjustSelection(collapsed)).toBe(collapsed);
    expect(chip.contains(collapsed.startContainer)).toBe(true);
  });

  it('a selection that touches no excluded part is returned as it is', () => {
    const { next, nextText } = chipCase();
    // Not the paragraph's last text node: that is the empty icon glyph of a chip of its own.
    const lastPlain = allTexts(next).filter((t) => t.data.trim() && !t.parentElement!.closest(CHIP)).at(-1)!;
    const plain = range(nextText, 2, lastPlain, 3);
    expect(adapter.adjustSelection(plain)).toBe(plain);
  });
});

describe('claude.ai: a zero-width overlap with a tool row', () => {
  function toolCase() {
    const doc = loadDom(TOOL);
    const answer = row(doc, 1).querySelector(ANSWER)!;
    const status = answer.querySelector(TOOL_ROW)!;
    const statusTexts = allTexts(status);
    const body = Array.from(answer.querySelectorAll(PROSE)).find((b) => !b.closest(TOOL_ROW))!;
    const bodyText = allTexts(body).find((t) => t.data.trim().length > 12)!;
    return { status, statusTexts, bodyText };
  }

  // A tool row's text, in order: the visible title, the icon glyph of its toggle button (an
  // [data-cds="Icon"], ignored), then a visually hidden live region (span.sr-only role=status) that
  // repeats the title. The last text node is that live region; the visible title is the first.
  it('the tool row ends with a hidden live region repeating its title, after the icon glyph', () => {
    const { status, statusTexts } = toolCase();
    const texts = statusTexts.filter((t) => t.data !== '');
    const visible = texts[0]!;
    const live = texts.at(-1)!;
    expect(live).not.toBe(visible);
    expect(live.data).toBe(visible.data);
    expect(live.parentElement!.closest('.sr-only')).not.toBeNull();
    expect(status.querySelector('[data-cds="Icon"]')).not.toBeNull();
  });

  it('a start at the end of the visible title is explained: only an icon glyph and the hidden live region follow it', () => {
    const { statusTexts, bodyText } = toolCase();
    const texts = statusTexts.filter((t) => t.data !== '');
    const title = texts[0]!;
    // Nothing else is visible in the row after its title: the icon (Icon), then the sr-only repeat.
    for (const t of statusTexts.slice(statusTexts.indexOf(title) + 1)) {
      expect(!!t.parentElement!.closest('[data-cds="Icon"]') || !!t.parentElement!.closest('.sr-only') || t.data.trim() === '', t.data).toBe(true);
    }
    const original = range(title, title.data.length, bodyText, 10);
    expect(adapter.getMessageForNode(original.startContainer)).toBeNull(); // refused before the adjustment
    const focal = readRawFocal(original, original.toString());
    expect(focal).not.toBeNull();
    expect(focal!.source.id).toBe('1');
  });

  it('one visible title character selected, with answer text after it: explained without the title (Task 15c fix 1)', () => {
    const { status, statusTexts, bodyText } = toolCase();
    const title = statusTexts.filter((t) => t.data !== '')[0]!;
    const original = range(title, title.data.length - 1, bodyText, 10);
    expect(status.contains(adapter.adjustSelection(original).startContainer)).toBe(false);
    const focal = readRawFocal(original, original.toString());
    expect(focal).not.toBeNull();
    expect(focal!.source.id).toBe('1');
    expect(focal!.highlight.replace(/\s+/g, ' ').trim()).toBe(bodyText.data.slice(0, 10).replace(/\s+/g, ' ').trim());
  });

  it('wholly inside the tool row\'s title: still refused with the tool-step reason', () => {
    const { statusTexts } = toolCase();
    const title = statusTexts.filter((t) => t.data !== '')[0]!;
    const original = range(title, 0, title, title.data.length);
    expect(readRawFocal(original, original.toString())).toBeNull();
    expect(whyNotExplainable(original)).toBe(TOOL_REASON);
  });

  it('the highlight of a drag from the end of the visible title has no tool-row text, glyph or hidden text', () => {
    const { statusTexts, bodyText } = toolCase();
    const texts = statusTexts.filter((t) => t.data !== '');
    const title = texts[0]!;
    const glyph = statusTexts.find((t) => t.parentElement!.closest('[data-cds="Icon"]'))!.data;
    const selected = bodyText.data.slice(0, 10);
    // What a browser gives for this selection: the icon glyph, the hidden repeat of the title, then the answer text.
    const browserText = `${glyph}${texts.at(-1)!.data}${selected}`;
    const focal = readRawFocal(range(title, title.data.length, bodyText, 10), browserText);
    expect(focal).not.toBeNull();
    expect(focal!.highlight).not.toContain(glyph);
    expect(focal!.highlight).not.toMatch(/[\uE000-\uF8FF]/);
    expect(focal!.highlight).not.toContain(title.data.trim());
    expect(focal!.highlight).toContain(selected.trim());
    expect(focal!.paragraph).not.toContain(title.data.trim());
  });

  it('a drag from the very end of a tool row (its last text, the hidden live region) into the answer is explained', () => {
    const { statusTexts, bodyText } = toolCase();
    const last = statusTexts.at(-1)!;
    const original = range(last, last.data.length, bodyText, 10);
    expect(adapter.getMessageForNode(original.startContainer)).toBeNull(); // refused today
    const focal = readRawFocal(original, original.toString());
    expect(focal).not.toBeNull();
    expect(focal!.source.id).toBe('1');
    expect(focal!.highlight).not.toContain('Settling where');
    expect(focal!.paragraph).not.toContain('Settling where');
  });

  it('a start inside the hidden live region is explained too: hidden text is not a character a user selects', () => {
    const { statusTexts, bodyText } = toolCase();
    const last = statusTexts.at(-1)!;
    const original = range(last, last.data.length - 1, bodyText, 10);
    expect(readRawFocal(original, original.toString())).not.toBeNull();
  });

  it('the mirror: an answer-to-tool-row drag ending at the very start of the row is explained', () => {
    const doc = loadDom(TOOL);
    const answer = row(doc, 1).querySelector(ANSWER)!;
    const second = Array.from(answer.querySelectorAll(TOOL_ROW))[1]!; // "Used a tool", between two bodies
    const first = allTexts(second)[0]!;
    const body = Array.from(answer.querySelectorAll(PROSE)).find((b) => !b.closest(TOOL_ROW))!;
    const startText = allTexts(body).find((t) => t.data.trim().length > 12)!;
    const original = range(startText, 2, first, 0);
    const focal = readRawFocal(original, original.toString());
    expect(focal).not.toBeNull();
    expect(focal!.source.id).toBe('1');
    expect(focal!.highlight).not.toContain('Used a tool');
  });
});

describe('the other sites', () => {
  it('the ChatGPT adapter moves only an end inside the learning widget\'s live part (Task 15c fix 1, selectionFromExcluded.test.ts); the Gemini app has its own (geminiAppChips.test.ts)', async () => {
    const { chatgptAdapter } = await import('./chatgpt');
    loadDom('<div data-markdown-text-style="assistant-message"><p>Plain words here.</p></div>');
    const t = document.querySelector('p')!.firstChild as Text;
    const plain = range(t, 0, t, 5);
    expect(chatgptAdapter.adjustSelection!(plain)).toBe(plain);
  });
});
