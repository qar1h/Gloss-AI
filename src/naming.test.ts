// v11 naming rule: "Gemini" is both our LLM (the Gemini API) and a chat site we read (the Gemini
// app). On gemini.google.com a bare "No reply from Gemini" reads as the SITE failing, so every
// user-facing string says which one it means. This scans every string literal in src/ (and the
// options page's text) so a new string cannot quietly bring the ambiguity back.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname);

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path);
    return /\.(ts|html)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** The text a user (or a console reader) can see: string literals in .ts, all text in .html. */
function visibleText(path: string): string[] {
  const source = readFileSync(path, 'utf8');
  if (path.endsWith('.html')) return [source];
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '') // block comments
    .replace(/(^|\s)\/\/.*$/gm, '$1'); // line comments (not the // inside a URL string)
  return [...code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*?)\1/g)].map((m) => m[2]!);
}

/** A "Gemini" that does not say which one it means. */
const BARE_GEMINI = /\bGemini\b(?! API\b)(?! app\b)/;

describe('naming: the Gemini API vs the Gemini app', () => {
  it('every user-visible "Gemini" says "Gemini API" or "Gemini app"', () => {
    const offenders = filesUnder(SRC).flatMap((path) =>
      visibleText(path)
        .flatMap((text) => text.split('\n'))
        .filter((line) => BARE_GEMINI.test(line))
        .map((line) => `${relative(SRC, path)}: ${line.trim().slice(0, 100)}`),
    );
    expect(offenders).toEqual([]);
  });

  it('the scan itself catches a bare "Gemini" and allows the qualified forms', () => {
    expect(BARE_GEMINI.test('No reply from Gemini for 60 seconds')).toBe(true);
    expect(BARE_GEMINI.test('No reply from the Gemini API for 60 seconds')).toBe(false);
    expect(BARE_GEMINI.test('this text is on the Gemini app')).toBe(false);
  });
});
