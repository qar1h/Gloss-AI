// Batch B step 0, item 4 (V12-Z4): a pasted key with stray characters that trim() leaves (a line break
// inside it, an invisible character, wrapping quotes, a NAME= prefix) gave a 401 that read as a bad
// key. cleanApiKey removes them; looksLikeGeminiKey is a shape check that only ever drives a NOTE
// (Google can change the format), never what is saved.

import { describe, expect, it } from 'vitest';
import { cleanApiKey, looksLikeGeminiKey } from './apiKey';

const KEY = 'AIzaSyA-1234567890abcdefghijklmnopqrstu'; // AIza + 35 characters, not a real key
const BODY = KEY.slice(4);

describe('cleanApiKey', () => {
  it('leaves an already clean key unchanged', () => {
    expect(BODY).toHaveLength(35);
    expect(cleanApiKey(KEY)).toBe(KEY);
  });

  it('removes spaces, tabs and line breaks at the ends and anywhere inside (a key pasted across lines)', () => {
    expect(cleanApiKey(`  ${KEY}\n`)).toBe(KEY);
    expect(cleanApiKey(`${KEY.slice(0, 10)}\n${KEY.slice(10)}`)).toBe(KEY);
    expect(cleanApiKey(`${KEY.slice(0, 10)}\r\n  ${KEY.slice(10, 20)}\t${KEY.slice(20)}`)).toBe(KEY);
  });

  it('removes a zero-width space, joiners, a word joiner, a byte-order mark', () => {
    for (const hidden of ['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF']) {
      expect(cleanApiKey(`${hidden}${KEY.slice(0, 8)}${hidden}${KEY.slice(8)}${hidden}`), JSON.stringify(hidden)).toBe(KEY);
    }
  });

  it('removes a non-breaking space', () => {
    expect(cleanApiKey(`${KEY.slice(0, 12)}\u00A0${KEY.slice(12)}\u00A0`)).toBe(KEY);
  });

  it('strips ONE pair of matching wrapping quotes or backticks', () => {
    expect(cleanApiKey(`"${KEY}"`)).toBe(KEY);
    expect(cleanApiKey(`'${KEY}'`)).toBe(KEY);
    expect(cleanApiKey(`\`${KEY}\``)).toBe(KEY);
    expect(cleanApiKey(` "${KEY}"\n`)).toBe(KEY); // the whitespace goes first
    expect(cleanApiKey(`""${KEY}""`)).toBe(`"${KEY}"`); // one pair only
  });

  it('leaves a lone, unmatched or mismatched quote alone', () => {
    expect(cleanApiKey(`"${KEY}`)).toBe(`"${KEY}`);
    expect(cleanApiKey(`"${KEY}'`)).toBe(`"${KEY}'`);
    expect(cleanApiKey('"')).toBe('"');
  });

  it('removes a leading NAME= prefix of capitals, digits and underscores (an .env line)', () => {
    expect(cleanApiKey(`GEMINI_API_KEY=${KEY}`)).toBe(KEY);
    expect(cleanApiKey(`GOOGLE_API_KEY=${KEY}`)).toBe(KEY);
    expect(cleanApiKey(`GEMINI_API_KEY="${KEY}"`)).toBe(KEY); // the quotes of an .env line
    expect(cleanApiKey(`"GEMINI_API_KEY=${KEY}"`)).toBe(KEY);
    expect(cleanApiKey(`GEMINI_API_KEY = ${KEY}\n`)).toBe(KEY); // spaces around the = are whitespace
    expect(cleanApiKey(`KEY2=${KEY}`)).toBe(KEY);
  });

  it('removes the shell form: export NAME=key, with or without quotes (Google\'s docs form)', () => {
    expect(cleanApiKey(`export GEMINI_API_KEY=${KEY}`)).toBe(KEY);
    expect(cleanApiKey(`export GEMINI_API_KEY="${KEY}"`)).toBe(KEY);
    expect(cleanApiKey(`  export  GOOGLE_API_KEY='${KEY}'\n`)).toBe(KEY);
    expect(cleanApiKey(`\u200Bexport GEMINI_API_KEY=${KEY}`)).toBe(KEY);
  });

  it('export before a lowercase name is not removed (neither is the name)', () => {
    expect(cleanApiKey(`export gemini_api_key=${KEY}`)).toBe(`exportgemini_api_key=${KEY}`); // only the space goes
    expect(cleanApiKey(`export ${KEY}`)).toBe(`export${KEY}`);
  });

  it('leaves a lowercase or mixed-case name= alone (it is not clearly a variable name)', () => {
    expect(cleanApiKey(`gemini_api_key=${KEY}`)).toBe(`gemini_api_key=${KEY}`);
    expect(cleanApiKey(`Gemini_Key=${KEY}`)).toBe(`Gemini_Key=${KEY}`);
  });

  it('an empty or all-whitespace paste is the empty string', () => {
    expect(cleanApiKey('')).toBe('');
    expect(cleanApiKey(' \n\t\u200B')).toBe('');
  });
});

describe('looksLikeGeminiKey', () => {
  it('accepts AIza plus 35 characters from A-Z a-z 0-9 _ -', () => {
    expect(looksLikeGeminiKey(KEY)).toBe(true);
    expect(looksLikeGeminiKey(`AIza${'_-aZ09'.repeat(5)}_-aZ0`)).toBe(true);
  });

  it('flags anything else: wrong start, wrong length, other characters', () => {
    expect(looksLikeGeminiKey(`sk-${BODY}`)).toBe(false);
    expect(looksLikeGeminiKey(KEY.slice(0, -1))).toBe(false);
    expect(looksLikeGeminiKey(`${KEY}x`)).toBe(false);
    expect(looksLikeGeminiKey(`AIza${'!'.repeat(35)}`)).toBe(false);
    expect(looksLikeGeminiKey('')).toBe(false);
  });
});
