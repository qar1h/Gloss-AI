// v12 Task 13 (B): the popup's quote on claude.ai. The prompt's <highlight> was already cleaned by the
// adapter's getFormulaHighlight (a source chip's name is dropped, a formula is written once), but the
// quote (readFocalAtClick's `quote`) falls back to the browser's own selection text unless the adapter
// has `getSelectionText`, and claude.ai had none: the chip's name ("sciencedaily.com +3") showed in the
// popup although it was never sent. The quote must be what the prompt sends.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { testRange, textsUnder } from './testRange';
import type { SiteAdapter } from './types';

const site = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('@/sites', () => ({ requireAdapter: () => site.adapter }));

let adapter: Required<SiteAdapter>;
let readFocalAtClick: (range: Range, highlight: string) => { raw: { highlight: string }; quote: string } | null;

beforeAll(async () => {
  loadDom('<div></div>');
  adapter = (await import('./claude')).claudeAdapter as Required<SiteAdapter>;
  site.adapter = adapter;
  ({ readFocalAtClick } = (await import('../content/readFocal')) as never);
});

function loadDom(bodyHtml: string, pathname = '/chat/quote'): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname };
  return document as unknown as Document;
}
const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
const row = (doc: Document, i: number) => doc.querySelector<HTMLElement>(`[data-testid="transcript-row"][data-index="${i}"]`)!;
const CHIP = '[data-citations]';

describe('claude.ai: the popup quote has no source chip name', () => {
  it('a selection across a source chip: the quote is the highlight the prompt sends, without the chip', () => {
    const doc = loadDom(read('claude-tool-use-2.html'));
    const chip = row(doc, 1).querySelector(CHIP)!;
    const p = chip.closest('p')!;
    const next = p.nextElementSibling!;
    const before = textsUnder(p).filter((t) => !t.parentElement!.closest(CHIP))[0]!;
    const after = textsUnder(next)[0]!;
    const range = testRange(before, 0, after, Math.min(12, after.data.length));
    const browserText = range.toString(); // what the browser's selection holds: the chip's name too
    expect(browserText).toContain('sciencedaily.com');

    const got = readFocalAtClick(range, browserText)!;
    expect(got).not.toBeNull();
    expect(got.raw.highlight).not.toContain('sciencedaily.com'); // the prompt: already clean
    expect(got.quote).not.toContain('sciencedaily.com'); // the popup quote: the bug
    expect(got.quote).toBe(got.raw.highlight);
  });

  it('a selection that touches no chip: the quote is the browser text, as before', () => {
    const doc = loadDom(read('claude-tool-use-2.html'));
    const p = row(doc, 1).querySelector(CHIP)!.closest('p')!.nextElementSibling!;
    const t = textsUnder(p)[0]!;
    const range = testRange(t, 0, t, Math.min(10, t.data.length));
    expect(readFocalAtClick(range, 'exactly this')!.quote).toBe('exactly this');
  });
});

// v12 Task 15 (M-a): the cleaned text kept prose lines but stripped every line's leading whitespace, the
// indentation of code included ("def f(x):\nif x:\nreturn 1"). Code (inside a <pre>) is kept verbatim, as
// the ChatGPT and Gemini app cleaning keep it. Hand-built code: a fixture is never trusted for whitespace.
describe('claude.ai: the cleaned highlight keeps code indentation', () => {
  it('a selection from before a source chip through a code block: the code lines keep their indentation', () => {
    const doc = loadDom(read('claude-tool-use-2.html'));
    const chip = row(doc, 1).querySelector(CHIP)!;
    const p = chip.closest('p')!;
    const pre = doc.createElement('pre');
    const code = doc.createElement('code');
    code.textContent = '\ndef f(x):\n    if x:\n\n        return 1  \n    return 2\n';
    pre.append(code);
    p.after(pre);
    const before = textsUnder(p).filter((t) => !t.parentElement!.closest(CHIP))[0]!;
    const last = code.firstChild as Text;
    const range = testRange(before, 0, last, last.data.length);
    const got = readFocalAtClick(range, range.toString())!;
    expect(got.raw.highlight).not.toContain('sciencedaily.com'); // the cleaned path was taken
    // Verbatim, as the reader writes a code block: only the leading line break and the trailing whitespace go.
    expect(got.raw.highlight.endsWith('\ndef f(x):\n    if x:\n\n        return 1  \n    return 2')).toBe(true);
    expect(got.quote).toBe(got.raw.highlight);
    // The prose before the code is one tidy line, as before.
    const prose = got.raw.highlight.slice(0, got.raw.highlight.indexOf('\ndef f(x):'));
    expect(prose).toBe(prose.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
  });
});
