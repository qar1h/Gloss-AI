// The Gemini app reader (v11 T2), checked against the real captured fixtures
// (fixtures/gemini-app-*.html) and small hand-built DOMs for the rules. Selectors are only ever
// written from the fixtures.
//
// The accounting tests are the point of this file. The widest stable answer element
// (`model-response`) holds much that is not the answer: screen-reader labels, source chips,
// suggested follow-ups, code labels, cards, images, disclaimers. Text from any of those silently
// entering the index is the well-formed-but-wrong failure at the site level. So every piece of text
// in every fixture turn must be either read by the reader or inside a NAMED exclusion; text that is
// neither, or that the reader took from inside a component nobody has looked at, fails here.

import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import {
  EXCLUSIONS,
  GENERATED_IMAGE_PLACEHOLDER,
  KNOWN_COMPONENTS,
  accountAnswer,
  accountUser,
  answerBlocks,
  userBlocks,
  type TextAccount,
} from './geminiAppBlocks';
import type { Block } from '../rag/types';

const FIXTURES = resolve(__dirname, '../../fixtures');
// Chat captures only. `gemini-app-chip.html` (v12, P2) and `gemini-app-chip-2026-12.html` are the
// site's selection chip, not a chat: they hold no turns, and the chip tests read them on their own.
// The 2026-12 layout's captures (`gemini-app-2026-12-*.html`) have their own tests
// (geminiAppBlocks2026.test.ts); here they only back the exclusion list.
const ALL_CHAT_FIXTURES = readdirSync(FIXTURES)
  .filter((f) => /^gemini-app-.*\.html$/.test(f) && !f.includes('-chip'))
  .sort();
const FIXTURE_NAMES = ALL_CHAT_FIXTURES.filter((f) => !f.startsWith('gemini-app-2026-12-'));

function parse(html: string): Document {
  return parseHTML(`<!doctype html><html><body>${html}</body></html>`).document as unknown as Document;
}
function fixtureDoc(name: string): Document {
  return parse(readFileSync(resolve(FIXTURES, name), 'utf8'));
}
function frag(html: string): Element {
  return parse(`<div id="root">${html}</div>`).getElementById('root')!;
}
const texts = (blocks: Block[]) => blocks.map((b) => b.text);
const joined = (blocks: Block[]) => texts(blocks).join('\n\n');
const turnsOf = (doc: Document) => Array.from(doc.querySelectorAll('div.conversation-container'));
const answerOf = (turn: Element) => turn.querySelector('model-response')!;
const questionOf = (turn: Element) => turn.querySelector('user-query')!;
const problems = (account: TextAccount[]) => account.filter((a) => a.mark === 'unread' || a.mark.startsWith('unfamiliar'));
const describeProblems = (account: TextAccount[]) =>
  problems(account).map((a) => `${a.mark} (${a.length} chars) at ${a.path}`);

describe('the fixtures this file relies on', () => {
  it('are all present', () => {
    expect(FIXTURE_NAMES).toEqual([
      'gemini-app-attachment.html',
      'gemini-app-code.html',
      'gemini-app-formula.html',
      'gemini-app-image-gen.html',
      'gemini-app-math.html',
      'gemini-app-prose.html',
      'gemini-app-ran-code.html',
      'gemini-app-sources.html',
      'gemini-app-stopped.html',
      'gemini-app-streaming.html',
      'gemini-app-table.html',
      'gemini-app-three-turns.html',
      'gemini-app-two-code-blocks.html',
    ]);
  });

  it('each turn has exactly one question and one answer; any text outside them is in a named exclusion', () => {
    // Seen: the "…can make mistakes." disclaimer sits in the last turn, beside model-response.
    const excludedBy = (el: Element | null): boolean => {
      for (let e = el; e; e = e.parentElement) if (EXCLUSIONS.some((x) => x.matches(e!))) return true;
      return false;
    };
    for (const name of FIXTURE_NAMES) {
      for (const turn of turnsOf(fixtureDoc(name))) {
        expect(turn.querySelectorAll('user-query'), name).toHaveLength(1);
        expect(turn.querySelectorAll('model-response'), name).toHaveLength(1);
        const outside = [...turn.querySelectorAll('*')]
          .filter((el) => !el.closest('user-query') && !el.closest('model-response'))
          .flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim()))
          .filter((n) => !excludedBy(n.parentElement));
        expect(outside.map((n) => n.textContent!.trim().length), name).toEqual([]);
      }
    }
  });
});

describe('accounting: every piece of text in every fixture is read or in a named exclusion', () => {
  for (const name of FIXTURE_NAMES) {
    it(name, () => {
      const turns = turnsOf(fixtureDoc(name));
      expect(turns.length).toBeGreaterThan(0);
      for (const turn of turns) {
        expect(describeProblems(accountUser(questionOf(turn)))).toEqual([]);
        expect(describeProblems(accountAnswer(answerOf(turn)))).toEqual([]);
      }
    });
  }

  it('reports text it did not read, and text read from inside an unfamiliar component', () => {
    const answer = frag(
      '<model-response><message-content><div class="markdown"><p>Kept.</p>' +
        '<flight-card><p>A component nobody has looked at</p></flight-card></div></message-content></model-response>',
    ).firstElementChild!;
    const account = accountAnswer(answer);
    expect(problems(account).map((a) => a.mark)).toEqual(['unfamiliar flight-card']);
    // It is still read: an unfamiliar layout loses nothing live; it fails the tests instead.
    expect(texts(answerBlocks(answer))).toEqual(['Kept.', 'A component nobody has looked at']);
  });
});

describe('the exclusion list is explicit, and every entry is backed by a fixture', () => {
  const allDocs = ALL_CHAT_FIXTURES.map((name) => ({ name, doc: fixtureDoc(name) }));

  it('has a unique name, a reason and the fixtures it was seen in, for every entry', () => {
    expect(new Set(EXCLUSIONS.map((e) => e.name)).size).toBe(EXCLUSIONS.length);
    for (const e of EXCLUSIONS) {
      expect(e.why.length, e.name).toBeGreaterThan(10);
      expect(e.seenIn.length, e.name).toBeGreaterThan(0);
      for (const f of e.seenIn) expect(ALL_CHAT_FIXTURES, `${e.name}: ${f}`).toContain(f);
    }
  });

  it('matches a real element in every fixture it names (no guessed selectors)', () => {
    for (const e of EXCLUSIONS) {
      for (const f of e.seenIn) {
        const doc = allDocs.find((d) => d.name === f)!.doc;
        const hits = [...doc.querySelectorAll('*')].filter((el) => e.matches(el));
        expect(hits.length, `${e.name} in ${f}`).toBeGreaterThan(0);
      }
    }
  });

  it('says truthfully whether it holds text in the fixtures (an entry that does gets a real test below)', () => {
    for (const e of EXCLUSIONS) {
      const chars = e.seenIn
        .flatMap((f) => [...allDocs.find((d) => d.name === f)!.doc.querySelectorAll('*')].filter((el) => e.matches(el)))
        .reduce((n, el) => n + el.textContent!.trim().length, 0);
      expect(chars > 0, e.name).toBe(e.holdsText);
    }
  });

  it('marks the entries a highlight gets a popup reason for', () => {
    const reasons = Object.fromEntries(EXCLUSIONS.filter((e) => e.reason).map((e) => [e.name, e.reason]));
    expect(reasons).toEqual({
      'thinking panel': 'thinking',
      'rich card': 'card',
      'generated image': 'image',
      'inserted image': 'image',
      'code the model ran': 'ran-code',
    });
  });
});

describe('exclusions on the real fixtures: their text reaches no block, and what is around them is still read', () => {
  it('the hidden "You said" label: the question is read once, not twice', () => {
    for (const name of FIXTURE_NAMES) {
      for (const turn of turnsOf(fixtureDoc(name))) {
        const label = questionOf(turn).querySelector('h5.cdk-visually-hidden');
        const lines = [...questionOf(turn).querySelectorAll('p.query-text-line')].map((p) => p.textContent!.trim()).filter(Boolean);
        const question = joined(userBlocks(questionOf(turn)));
        expect(label, name).not.toBeNull();
        expect(question.startsWith('You said'), name).toBe(false);
        for (const line of lines) expect(question.split(line).length - 1, `${name}: a line read twice`).toBe(1);
      }
    }
  });

  it('the hidden "Gemini said" label never starts an answer', () => {
    for (const name of FIXTURE_NAMES) {
      for (const turn of turnsOf(fixtureDoc(name))) {
        expect(turn.querySelector('h6.cdk-visually-hidden'), name).not.toBeNull();
        expect(joined(answerBlocks(answerOf(turn))).startsWith(turn.querySelector('h6.cdk-visually-hidden')!.textContent!.trim()), name).toBe(false);
      }
    }
  });

  it('source chips inside a paragraph: the title is left out and the sentence around it kept', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-attachment.html'))[0]!);
    const chips = [...answer.querySelectorAll('source-inline-chip')];
    expect(chips.length).toBe(6);
    const text = joined(answerBlocks(answer));
    for (const chip of chips) {
      const p = chip.closest('p')!;
      expect(p).not.toBeNull();
      // The paragraph's own words are read ...
      const own = [...p.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim().length > 15);
      for (const n of own) expect(text).toContain(n.textContent!.trim().replace(/\s+/g, ' '));
      // ... and the chip's title is not.
      expect(text).not.toContain(chip.textContent!.trim().replace(/\s+/g, ' '));
    }
  });

  it('suggested follow-ups are not part of the answer', () => {
    for (const name of ['gemini-app-code.html', 'gemini-app-formula.html', 'gemini-app-table.html']) {
      const answer = answerOf(turnsOf(fixtureDoc(name))[0]!);
      const followUp = answer.querySelector('follow-up')!;
      expect(followUp.textContent!.trim().length, name).toBeGreaterThan(20);
      expect(joined(answerBlocks(answer)), name).not.toContain(followUp.textContent!.trim().replace(/\s+/g, ' '));
    }
  });

  it('code labels and buttons are not code: a code block is exactly its pre', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-code.html'))[0]!);
    const code = answerBlocks(answer).filter((b) => b.type === 'code');
    const pre = answer.querySelector('code-block pre')!;
    expect(code).toHaveLength(1);
    expect(code[0]!.text).toBe(pre.textContent!.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, ''));
    expect(code[0]!.text.startsWith(answer.querySelector('.code-block-decoration')!.textContent!.trim())).toBe(false);
  });

  it('the "Show code" toggle in the header is not read', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-math.html'))[0]!);
    const header = answer.querySelector('.response-container-header')!;
    expect(header.textContent!.trim()).not.toBe('');
    const account = accountAnswer(answer);
    expect(account.filter((a) => a.mark === 'excluded response header').length).toBeGreaterThan(0);
  });

  it('code the model ran (and its output) is left out; the prose of that answer is read', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-math.html'))[0]!);
    const ran = answer.querySelector('code-block')!;
    expect(ran.querySelectorAll('pre')).toHaveLength(2);
    const blocks = answerBlocks(answer);
    expect(blocks.filter((b) => b.type === 'code')).toEqual([]);
    // The code itself is not read (its output, a number, is also stated in the prose, so it is checked by the account below).
    const codeLine = ran.querySelector('pre')!.textContent!.trim().split('\n')[0]!.trim();
    expect(codeLine.length).toBeGreaterThan(5);
    expect(joined(blocks)).not.toContain(codeLine);
    // Every piece of text inside the block, code and output, is left out by that exclusion.
    const inside = accountAnswer(answer).filter((a) => a.path.includes('code-block'));
    expect(inside.length).toBeGreaterThan(0);
    expect(new Set(inside.map((a) => a.mark))).toEqual(new Set(['excluded code the model ran']));
    expect(blocks.length).toBeGreaterThan(0);
  });

  it('decides PER CODE BLOCK: in an answer with ran code and ordinary code, only the ran block is left out (capture 6a)', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-ran-code.html'))[0]!);
    const [ran, ordinary] = [...answer.querySelectorAll('code-block')];
    expect(ran!.querySelector('.code-result-divider')).not.toBeNull();
    expect(ordinary!.querySelector('.code-result-divider')).toBeNull();
    const blocks = answerBlocks(answer);
    // The ordinary block is read, exactly as its pre, and it is the only code read.
    const code = blocks.filter((b) => b.type === 'code');
    expect(code).toHaveLength(1);
    expect(code[0]!.text).toBe(ordinary!.querySelector('pre')!.textContent!.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, ''));
    // Everything in the ran block is left out by that exclusion: the code, the labels and the output.
    const output = ran!.querySelector('.code-result-container')!;
    expect(output.closest('message-content')).not.toBeNull(); // the output is inside the answer's text area ...
    expect(output.textContent!.trim().length).toBeGreaterThan(20);
    const account = accountAnswer(answer);
    const inOutput = account.filter((a) => output.contains(a.node));
    const inRan = account.filter((a) => ran!.contains(a.node));
    expect(inOutput.length).toBeGreaterThan(0);
    expect(new Set(inRan.map((a) => a.mark))).toEqual(new Set(['excluded code the model ran'])); // ... and still not read
    expect(account.filter((a) => ordinary!.contains(a.node) && a.mark === 'read').length).toBeGreaterThan(0);
    const text = joined(blocks);
    for (const line of output.textContent!.split('\n').map((l) => l.trim()).filter((l) => l.length > 8)) expect(text).not.toContain(line);
    // The ordinary block in this capture repeats much of the code that ran (both define the same
    // function), so only the ran block's lines that the ordinary block does NOT also have can be
    // checked by text. The accounting above is the full check.
    const ordinaryText = ordinary!.textContent!;
    const ranOnly = [...ran!.querySelectorAll('pre')]
      .flatMap((pre) => pre.textContent!.split('\n').map((l) => l.trim()))
      .filter((l) => l.length > 8 && !ordinaryText.includes(l));
    expect(ranOnly.length).toBeGreaterThan(0);
    for (const line of ranOnly) expect(text).not.toContain(line);
  });

  it.each(['gemini-app-math.html', 'gemini-app-ran-code.html'])(
    'the rule for code the model ran does not depend on whether "Show code" is open (%s)',
    (name) => {
      const answer = answerOf(turnsOf(fixtureDoc(name))[0]!);
      const ran = [...answer.querySelectorAll('code-block')].find((cb) => cb.querySelector('.code-result-divider'))!;
      const panel = ran.querySelector('div.code-block')!;
      expect(panel.getAttribute('style')).toMatch(/display:\s*none/); // saved with "Show code" closed
      const closed = joined(answerBlocks(answer));
      panel.setAttribute('style', 'display: block;'); // as after a click
      expect(joined(answerBlocks(answer))).toBe(closed);
    },
  );

  it('the rich card is left out whole; the prose around it is read', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-sources.html'))[0]!);
    const card = answer.querySelector('card')!;
    const blocks = answerBlocks(answer);
    expect(card.textContent!.trim().length).toBeGreaterThan(100);
    for (const t of texts(blocks)) expect(card.textContent!.replace(/\s+/g, ' ')).not.toContain(t);
    expect(blocks.length).toBeGreaterThan(0);
  });

  it('an inserted image and its caption are left out', () => {
    for (const name of ['gemini-app-prose.html', 'gemini-app-stopped.html']) {
      const answer = answerOf(turnsOf(fixtureDoc(name))[0]!);
      const image = answer.querySelector('single-image')!;
      const account = accountAnswer(answer);
      expect(account.filter((a) => a.mark === 'excluded inserted image').length, name).toBeGreaterThanOrEqual(name.includes('prose') ? 1 : 0);
      const caption = image.textContent!.trim().replace(/\s+/g, ' ');
      if (caption) expect(joined(answerBlocks(answer)), name).not.toContain(caption);
    }
  });

  it('a generated image is ONE constant placeholder: no Edit button, no alt text, no menu (image-gen, turn 2)', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-image-gen.html'))[1]!);
    const image = answer.querySelector('generated-image')!;
    expect(image.textContent!.trim()).not.toBe(''); // the Edit button's text, at least
    expect(answerBlocks(answer)).toEqual([{ type: 'paragraph', text: GENERATED_IMAGE_PLACEHOLDER }]);
    expect(accountAnswer(answer).some((a) => a.mark === 'excluded generated image')).toBe(true);
  });

  it('the placeholder is constant: whatever the image component holds, the turn reads the same', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-image-gen.html'))[1]!);
    const before = answerBlocks(answer);
    // The 18:57 live state (not in any fixture): editing hints shown over the image.
    answer.querySelector('generated-image .overlay-container')!.insertAdjacentHTML('beforeend', '<div><p>Editing is now more precise. Tap on your image to edit it.</p></div>');
    expect(answerBlocks(answer)).toEqual(before);
  });

  it('the suggestions slot beside a generated image (elicitations, empty in the fixture) is left out when it fills', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-image-gen.html'))[1]!);
    const slot = answer.querySelector('elicitations')!;
    expect(slot.textContent!.trim()).toBe('');
    slot.innerHTML = '<div><span>You can also:</span><button>Create a reusable style from this image</button></div>';
    expect(answerBlocks(answer)).toEqual([{ type: 'paragraph', text: GENERATED_IMAGE_PLACEHOLDER }]);
    expect(accountAnswer(answer).filter((a) => a.mark === 'excluded image suggestions')).toHaveLength(2);
  });

  it('text the model writes around a generated image is still read, in order, with the placeholder between', () => {
    const root = frag(
      '<p>Here is your cat.</p><div class="attachment-container generated-images"><response-element><generated-image><single-image><button>Edit</button></single-image></generated-image></response-element></div><p>Want another?</p>',
    );
    expect(texts(answerBlocks(root))).toEqual(['Here is your cat.', GENERATED_IMAGE_PLACEHOLDER, 'Want another?']);
  });

  it('the other turns of the image-gen chat read as before (no placeholder where no image was generated)', () => {
    const turns = turnsOf(fixtureDoc('gemini-app-image-gen.html'));
    for (const i of [0, 2, 3]) {
      const blocks = answerBlocks(answerOf(turns[i]!));
      expect(blocks.length, `turn ${i}`).toBeGreaterThan(0);
      expect(joined(blocks), `turn ${i}`).not.toContain(GENERATED_IMAGE_PLACEHOLDER);
    }
  });

  it('the "You stopped this response" line (in the footer) is not part of the answer', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-stopped.html'))[0]!);
    const info = answer.querySelector('response-info-line')!;
    expect(info.textContent!.trim()).not.toBe('');
    expect(joined(answerBlocks(answer))).not.toContain(info.textContent!.trim());
    expect(accountAnswer(answer).some((a) => a.mark === 'excluded response footer')).toBe(true);
  });

  it('the thinking panel: text put inside a real turn\'s (empty) panel is left out, the answer still read', () => {
    // No real thinking capture exists (C5 skipped): this proves the rule on a real turn's structure
    // with synthetic text, not that it catches real thoughts.
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-code.html'))[0]!);
    const before = joined(answerBlocks(answer));
    const panel = answer.querySelector('thinking-overlay')!;
    expect(panel.textContent!.trim()).toBe('');
    panel.innerHTML = '<div><p>Thinking about how to answer this, step one.</p></div>';
    expect(joined(answerBlocks(answer))).toBe(before);
    expect(accountAnswer(answer).filter((a) => a.mark === 'excluded thinking panel')).toHaveLength(1);
  });
});

describe('the real fixtures: what is read', () => {
  it('code keeps its newlines and real-space indentation', () => {
    const code = answerBlocks(answerOf(turnsOf(fixtureDoc('gemini-app-code.html'))[0]!)).find((b) => b.type === 'code')!;
    const lines = code.text.split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(10);
    expect(lines.some((l) => /^ {4}\S/.test(l))).toBe(true);
    expect(lines.some((l) => /^ {8}\S/.test(l))).toBe(true);
    expect(code.text).not.toContain('\t');
  });

  it('two code blocks are two code blocks, in order', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-two-code-blocks.html'))[0]!);
    const pres = [...answer.querySelectorAll('code-block pre')];
    const code = answerBlocks(answer).filter((b) => b.type === 'code');
    expect(code).toHaveLength(pres.length);
    expect(pres.length).toBe(2);
    code.forEach((c, i) => expect(c.text.split('\n')[0]).toBe(pres[i]!.textContent!.trim().split('\n')[0]!.replace(/\s+$/, '')));
  });

  it('every formula is written once, from its data-math source, $…$ inline and $$…$$ as a block', () => {
    for (const name of ['gemini-app-formula.html', 'gemini-app-prose.html', 'gemini-app-math.html']) {
      const answer = answerOf(turnsOf(fixtureDoc(name))[0]!);
      const text = joined(answerBlocks(answer));
      for (const el of answer.querySelectorAll('[data-math]')) {
        if (el.closest('code-block')) continue;
        const tex = el.getAttribute('data-math')!;
        const wrapped = el.classList.contains('math-block') ? `$$${tex}$$` : `$${tex}$`;
        expect(text, `${name}: ${tex}`).toContain(wrapped.replace(/\s+/g, ' '));
      }
      // The KaTeX copies are not read (it holds each formula three times). Short ones ("cc" for "c")
      // match ordinary words by chance, so only copies long enough to mean something are compared.
      for (const k of answer.querySelectorAll('.katex-mathml')) {
        const copy = k.textContent!.trim();
        if (copy.length >= 12) expect(text, `${name}: ${copy}`).not.toContain(copy);
      }
      // And every text node inside a formula is accounted as the formula, never as prose.
      const inFormulas = accountAnswer(answer).filter((a) => a.path.includes('math-'));
      expect(inFormulas.every((a) => a.mark === 'formula' || a.mark.startsWith('excluded')), name).toBe(true);
    }
  });

  it('a display formula is a paragraph of its own', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-formula.html'))[0]!);
    const blocks = answerBlocks(answer);
    const display = [...answer.querySelectorAll('.math-block[data-math]')];
    expect(display.length).toBeGreaterThan(0);
    for (const d of display) expect(texts(blocks)).toContain(`$$${d.getAttribute('data-math')!.replace(/\s+/g, ' ').trim()}$$`);
  });

  it('a table is one list-item per row, cells joined with " | "', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-table.html'))[0]!);
    const rows = [...answer.querySelectorAll('table tr')];
    expect(rows).toHaveLength(5);
    const blocks = answerBlocks(answer);
    for (const row of rows) {
      const cells = [...row.children].map((c) => c.textContent!.replace(/\s+/g, ' ').trim());
      expect(blocks).toContainEqual({ type: 'list-item', text: cells.join(' | ') });
    }
  });

  it('the three turns are read separately, each question and answer once', () => {
    const turns = turnsOf(fixtureDoc('gemini-app-three-turns.html'));
    expect(turns).toHaveLength(3);
    for (const turn of turns) {
      expect(userBlocks(questionOf(turn)).length).toBeGreaterThan(0);
      expect(answerBlocks(answerOf(turn)).length).toBeGreaterThan(0);
    }
  });

  it('the stopped answer is read like any other (decision 11)', () => {
    const answer = answerOf(turnsOf(fixtureDoc('gemini-app-stopped.html'))[0]!);
    const text = joined(answerBlocks(answer));
    expect(text.length).toBeGreaterThan(2000);
  });
});

describe('rules, on hand-built DOMs', () => {
  const answer = (inner: string) =>
    frag(`<model-response><message-content><div class="markdown markdown-main-panel">${inner}</div></message-content></model-response>`)
      .firstElementChild!;

  it('reads paragraphs, headings and lists in order', () => {
    expect(answerBlocks(answer('<h2>Title</h2><p>One  two\n three.</p><ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>'))).toEqual([
      { type: 'heading', text: 'Title' },
      { type: 'paragraph', text: 'One two three.' },
      { type: 'list-item', text: '- a' },
      { type: 'list-item', text: '- b' },
      { type: 'list-item', text: '1. c' },
    ]);
  });

  it('reads a list item\'s paragraphs as one item and a nested list as items of their own', () => {
    expect(texts(answerBlocks(answer('<ul><li><p>one</p><p>more</p><ul><li>two</li></ul></li></ul>')))).toEqual(['- one more', '  - two']);
  });

  it('never glues words where a source chip was taken out', () => {
    const chip = '<sources-carousel-inline><source-inline-chip>Wikipedia</source-inline-chip></sources-carousel-inline>';
    expect(texts(answerBlocks(answer(`<p>alpha${chip}beta</p>`)))).toEqual(['alpha beta']);
    expect(texts(answerBlocks(answer(`<p>The end.${chip} Next one.</p>`)))).toEqual(['The end. Next one.']);
    expect(texts(answerBlocks(answer(`<p>Before the chip${chip}, after.</p>`)))).toEqual(['Before the chip, after.']);
  });

  it('writes an inline formula once from data-math, keeping the punctuation after it attached', () => {
    const p = '<p>Solve <span class="math-inline" data-math="x^2"><span class="katex">x2x^2x2</span></span>, then stop.</p>';
    expect(texts(answerBlocks(answer(p)))).toEqual(['Solve $x^2$, then stop.']);
  });

  it('writes a display formula as its own $$…$$ paragraph', () => {
    const html = '<p>Before.</p><div class="math-block" data-math="a + b"><span class="katex">a+ba + ba+b</span></div><p>After.</p>';
    expect(texts(answerBlocks(answer(html)))).toEqual(['Before.', '$$a + b$$', 'After.']);
  });

  it('reads a code block as its pre only, newlines and indentation kept', () => {
    const html =
      '<response-element><code-block><div class="code-block"><div class="code-block-decoration">Python<button aria-label="Copy code"></button></div>' +
      '<pre><code>def f():\n    return 1\n</code></pre></div></code-block></response-element>';
    expect(answerBlocks(answer(html))).toEqual([{ type: 'code', text: 'def f():\n    return 1' }]);
  });

  it('leaves out a code block with a result (code the model ran), whatever its display style', () => {
    const ran = (style: string) =>
      '<p>Prose.</p><response-element><code-block><div class="code-block" style="' +
      style +
      '"><div class="code-block-decoration">Python</div><pre>print(2**64)</pre>' +
      '<div class="code-block-decoration">Code output</div><mat-divider class="code-result-divider"></mat-divider><pre>18446744073709551616</pre></div></code-block></response-element>';
    expect(texts(answerBlocks(answer(ran('display: none;'))))).toEqual(['Prose.']);
    expect(texts(answerBlocks(answer(ran('display: block;'))))).toEqual(['Prose.']);
  });

  it('reads a table row by row', () => {
    const html = '<table-block><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><b>2</b></td></tr></tbody></table></table-block>';
    expect(answerBlocks(answer(html))).toEqual([
      { type: 'list-item', text: 'A | B' },
      { type: 'list-item', text: '1 | 2' },
    ]);
  });

  it('reads a blockquote', () => {
    expect(answerBlocks(answer('<blockquote><p>Quoted words.</p></blockquote>'))).toEqual([{ type: 'blockquote', text: 'Quoted words.' }]);
  });

  it('keeps text that sits beside blocks, as a paragraph of its own', () => {
    expect(texts(answerBlocks(answer('Loose intro <b>text</b><p>Then a paragraph.</p>')))).toEqual(['Loose intro text', 'Then a paragraph.']);
  });

  it('reads a user question line by line: one paragraph per blank-line-separated part, line breaks kept, no hidden label', () => {
    const query = frag(
      '<user-query><div class="query-text"><h5 class="cdk-visually-hidden screen-reader-user-query-label">You said first line second line</h5>' +
        '<p class="query-text-line">first line</p><p class="query-text-line">second line</p><p class="query-text-line"></p>' +
        '<p class="query-text-line">after a blank line</p></div></user-query>',
    ).firstElementChild!;
    expect(userBlocks(query)).toEqual([
      { type: 'paragraph', text: 'first line\nsecond line' },
      { type: 'paragraph', text: 'after a blank line' },
    ]);
  });
});

// Reader-wide rule (2026-12-08): text inside <style>, <script>, <noscript> or <template> is never
// read, on any site (seen live on ChatGPT: a widget's <style> sent ~900 characters of CSS). The
// fixtures can't show it (the capture helper strips <style> and <script>), so it is put into a real
// answer and question here, and the accounting must name it, not call it unread.
describe('style, script, noscript and template are never read', () => {
  const JUNK =
    '<style>.junk-css { color: red }</style><script>junkScript()</script>' +
    '<noscript>junk noscript</noscript><template><p>junk template</p></template>';
  const firstTurn = (name: string) => turnsOf(fixtureDoc(name))[0]!;

  it('in an answer: inline in a paragraph and as a block of its own; the accounting names it', async () => {
    const { paragraphText } = await import('./geminiAppBlocks');
    const answer = answerOf(firstTurn('gemini-app-table.html'));
    const p = answer.querySelector('message-content p')!;
    p.insertAdjacentHTML('afterbegin', `Kept before. ${JUNK} `);
    p.parentElement!.insertAdjacentHTML('beforeend', JUNK);
    const text = joined(answerBlocks(answer));
    expect(text).not.toMatch(/junk/i);
    expect(text).toContain('Kept before.');
    expect(paragraphText(p)).not.toMatch(/junk/i);
    expect(paragraphText(p).startsWith('Kept before. ')).toBe(true);
    const account = accountAnswer(answer);
    expect(problems(account)).toEqual([]);
    const junk = account.filter((a) => /junk/i.test(a.node.textContent ?? ''));
    expect(junk.length).toBeGreaterThan(0);
    for (const a of junk) expect(a.mark).toBe('excluded non-text element');
  });

  it('in a question', () => {
    const question = questionOf(firstTurn('gemini-app-table.html'));
    question.querySelector('p.query-text-line')!.insertAdjacentHTML('beforeend', JUNK);
    expect(joined(userBlocks(question))).not.toMatch(/junk/i);
    expect(problems(accountUser(question))).toEqual([]);
  });
});

// List numbers are drawn by CSS, not in the DOM text (src/sites/listMarkers.ts).
describe('list items keep their markers (numbers for <ol>, "-" for <ul>)', () => {
  it('numbers gemini-app-math.html\'s <ol start="1">, and indents its nested "-" items', () => {
    const blocks = answerBlocks(answerOf(turnsOf(fixtureDoc('gemini-app-math.html'))[0]!));
    const numbered = texts(blocks.filter((b) => b.type === 'list-item')).filter((t) => /^\d+\. /.test(t));
    expect(numbered.map((t) => t.split(' ')[0])).toEqual(['1.', '2.', '3.', '4.', '5.']);
    expect(numbered[0]!.startsWith('1. Find the midpoint:')).toBe(true);
    expect(texts(blocks).filter((t) => t.startsWith('  - ')).length).toBe(6); // the four nested <ul>s
  });

  it('respects <ol start>, and never marks a table row', () => {
    const blocks = answerBlocks(frag('<message-content><div class="markdown"><ol start="3"><li>Saturn</li><li>Jupiter</li></ol><table><tr><td>a</td><td>b</td></tr></table></div></message-content>'));
    expect(texts(blocks)).toEqual(['3. Saturn', '4. Jupiter', 'a | b']);
  });
});
