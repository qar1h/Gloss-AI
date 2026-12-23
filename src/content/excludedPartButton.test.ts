// Task 16a fix 2 (live V12-X7a, Task 16): a selection wholly inside a part the reader leaves out must get
// the Explain button, and a click must give that part's one-sentence reason: never silence. Checked here
// through the code that decides whether the button shows (selection.ts, the gate; index.ts calls exactly
// these on a selectionchange) and then the click's own functions (readFocal.ts: readFocalAtClick refuses,
// whyNotExplainable gives the reason), on all three sites, against real fixtures and the real adapters.
//
// What decides "show the button" asks the site nothing: getCurrentSelectionInfo takes any selection that
// is not collapsed, has text and has a size, and the gate only looks at the open popup. The adapter's
// adjustSelection (Task 15c's trim to the readable part) runs only at the click, and a selection with no
// readable words is returned as it is (trimToReadable), so its start is still inside the part.
//
// The one live case that shows nothing is NOT an exclusion: ChatGPT's slider values are the text of an
// <input type="text"> (the fixture: `<input aria-label="a value" … value="1.0">`, no text node), and
// Chromium reports a selection inside a form control as COLLAPSED at the control's parent (probed in
// Chromium with Playwright: type "Range", isCollapsed true, toString "3.00", a zero rect). That is the
// same for every input on every page (a site's composer, a rename box), so it shows no button, by design
// since v1 (the isCollapsed check). Pinned below so a change to it is a decision, not an accident.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testRange, textsUnder } from '../sites/testRange';
import type { SiteAdapter } from '../sites/types';
import { getCurrentSelectionInfo } from './ui/selection';
import { createButtonGate } from './ui/buttonGate';

const site = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('@/sites', () => ({ requireAdapter: () => site.adapter }));

let readFocalAtClick: typeof import('./readFocal').readFocalAtClick;
let whyNotExplainable: typeof import('./readFocal').whyNotExplainable;

beforeEach(async () => {
  vi.resetModules(); // the Gemini app and ChatGPT number turns in module state, per page load
  ({ readFocalAtClick, whyNotExplainable } = await import('./readFocal'));
});

/** The page's selection, as window.getSelection() reports it (only what selection.ts reads). */
interface FakeSelection {
  isCollapsed: boolean;
  rangeCount: number;
  anchorNode: Node | null;
  focusNode: Node | null;
  getRangeAt(i: number): Range;
  toString(): string;
}
let current: FakeSelection | null = null;

function loadDom(bodyHtml: string, pathname: string): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname };
  g.window = { getSelection: () => current };
  return document as unknown as Document;
}
const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
async function use(s: 'claude' | 'chatgpt' | 'gemini-app'): Promise<void> {
  site.adapter = (
    s === 'claude' ? (await import('../sites/claude')).claudeAdapter : s === 'chatgpt' ? (await import('../sites/chatgpt')).chatgptAdapter : (await import('../sites/geminiApp')).geminiAppAdapter
  ) as SiteAdapter;
}

/** The user selects these words (a drag over them): the page reports that range, with a size on screen. */
function select(r: Range): void {
  (r as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ top: 100, bottom: 116, left: 40, right: 160, width: 120, height: 16, x: 40, y: 100 });
  current = {
    isCollapsed: r.collapsed,
    rangeCount: 1,
    anchorNode: r.startContainer,
    focusNode: r.endContainer,
    getRangeAt: () => r,
    toString: () => r.toString(),
  };
}

/** Wholly inside `part`: from its first text to the end of its last. */
function whollyInside(part: Element): Range {
  const texts = textsUnder(part);
  expect(texts.length, 'the part holds text').toBeGreaterThan(0);
  const last = texts.at(-1)!;
  return testRange(texts[0]!, 0, last, last.data.length);
}

/** The button shows for the selection, and a click gives `reason` (never silence). */
function expectButtonThenReason(r: Range, reason: RegExp | string): void {
  select(r);
  const info = getCurrentSelectionInfo([]);
  expect(info, 'the selection reaches the button (not collapsed, has text and a size)').not.toBeNull();
  expect(createButtonGate(() => false).mayShowOnChange(info!), 'the gate lets it show').toBe(true);
  // The click (index.ts openExplanation): not read, so the reason popup.
  expect(readFocalAtClick(info!.range, info!.text)).toBeNull();
  const why = whyNotExplainable(info!.range);
  if (typeof reason === 'string') expect(why).toBe(reason);
  else expect(why).toMatch(reason);
}

describe('a selection wholly inside an excluded part: the button shows, the click gives the reason (Task 16a fix 2)', () => {
  it('ChatGPT: a caption line of the interactive widget ("Positive discriminant: 2 real roots")', async () => {
    const doc = loadDom(read('chatgpt-code-math-table.html'), '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    await use('chatgpt');
    const widget = doc.querySelector('[data-client-defined-widget="learning_block"]')!;
    const line = Array.from(widget.querySelectorAll('[data-learning-block-caption-line]')).find((l) => /Positive discriminant/.test(l.textContent ?? ''))!;
    expect(line, 'the fixture has the caption').toBeTruthy();
    expectButtonThenReason(whollyInside(line), /interactive widget/);
  });

  it('ChatGPT: every caption line and every slider label of the widget, one at a time', async () => {
    const doc = loadDom(read('chatgpt-code-math-table.html'), '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    await use('chatgpt');
    const widget = doc.querySelector('[data-client-defined-widget="learning_block"]')!;
    const parts = Array.from(widget.querySelectorAll('[data-learning-block-caption-line], [data-input-selector-variable]'));
    expect(parts.length).toBeGreaterThanOrEqual(6); // 3 caption lines, 3 slider labels (a, b, c)
    for (const part of parts) expectButtonThenReason(whollyInside(part), /interactive widget/);
  });

  it('ChatGPT: a slider value is an <input>\'s own text, which the page reports as a collapsed selection: no button (a limitation, as for every input)', async () => {
    const doc = loadDom(read('chatgpt-code-math-table.html'), '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    await use('chatgpt');
    const input = doc.querySelector('[data-client-defined-widget="learning_block"] input[type="text"]')!;
    expect(input.getAttribute('value')).toBe('1.0');
    expect(textsUnder(input.parentElement!), 'the value is no text node of the page').toEqual([]);
    // As Chromium reports a double-click on the value (probed): collapsed at the input's parent.
    current = {
      isCollapsed: true,
      rangeCount: 1,
      anchorNode: input.parentElement,
      focusNode: input.parentElement,
      getRangeAt: () => testRange(input.parentElement!, 0, input.parentElement!, 0),
      toString: () => '1.0',
    };
    expect(getCurrentSelectionInfo([])).toBeNull();
  });

  it('claude.ai: a source chip, and a tool row\'s title', async () => {
    const CHIP_REASON = "This is a source link, not part of Claude's answer, so I don't explain it.";
    const TOOL_REASON = "This is one of Claude's tool steps, not part of its answer, so I don't explain it.";
    let doc = loadDom(read('claude-tool-use-2.html'), '/chat/x');
    await use('claude');
    const chip = doc.querySelector('[data-testid="transcript-row"][data-index="1"] [data-citations]')!;
    const domain = textsUnder(chip).find((t) => t.data === 'sciencedaily.com')!;
    expectButtonThenReason(testRange(domain, 0, domain, domain.data.length), CHIP_REASON);

    doc = loadDom(read('claude-tool-use.html'), '/chat/x');
    const status = doc.querySelector('[data-testid="transcript-row"][data-index="1"] [data-testid="TurnStatus"]')!;
    const title = textsUnder(status)[0]!;
    expectButtonThenReason(testRange(title, 0, title, title.data.length), TOOL_REASON);
  });

  const SCROLLER = (inner: string) => `<infinite-scroller data-test-id="chat-history-container" class="chat-history">${inner}</infinite-scroller>`;
  const ranRule = (doc: Document) =>
    doc.querySelector('[data-testid="ice-code-block"]') ?? Array.from(doc.querySelectorAll('code-block')).find((cb) => cb.querySelector('.code-result-divider'))!;
  it.each([
    { fixture: '2026-12-ran-code', chat: '9124dafd6e5f4c2f', part: ranRule, reason: /code the model ran/ },
    { fixture: 'ran-code', chat: 'e825bbef27c49add', part: ranRule, reason: /code the model ran/ },
    { fixture: 'sources', chat: '3e3edf7e18a12756', part: (d: Document) => d.querySelector('card')!, reason: /interactive card/ },
    { fixture: 'prose', chat: 'f4c5c9a26a0dfa86', part: (d: Document) => d.querySelector('single-image')!, reason: /Images and their captions/ },
  ])('the Gemini app ($fixture): wholly inside the part', async ({ fixture, chat, part, reason }) => {
    const raw = read(`gemini-app-${fixture}.html`);
    const html = fixture.startsWith('2026-12') ? raw : raw.includes('<infinite-scroller') ? SCROLLER('') + raw : SCROLLER('') + SCROLLER(raw);
    const doc = loadDom(html, `/app/${chat}`);
    await use('gemini-app');
    expectButtonThenReason(whollyInside(part(doc)), reason);
  });
});
