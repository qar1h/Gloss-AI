// The words for each error kind (v12, plan section 5, D6): every kind has its sentence and its
// button, the quota sentence names the limit only when Google's body did, and every string passes the
// naming guard (src/naming.test.ts scans the source too; this checks the strings themselves).

import { describe, expect, it } from 'vitest';
import type { GeminiErrorKind } from '@/llm/geminiErrors';
import { ACTION_LABELS, errorCopy, FIRST_RUN } from './errorCopy';

const ALL_KINDS: GeminiErrorKind[] = [
  'no-key',
  'bad-key',
  'quota',
  'bad-model',
  'bad-request',
  'server',
  'blocked',
  'offline',
  'timeout',
  'connection-lost',
  'extension-updated',
  'no-text',
  'cut-short',
  'stream-dropped',
  'prepare-failed',
  'unknown',
];

/** The naming guard's rule (src/naming.test.ts): a "Gemini" must say API or app. */
const BARE_GEMINI = /\bGemini\b(?! API\b)(?! app\b)/;

describe('errorCopy (D6)', () => {
  it('every kind has its sentence and button', () => {
    expect(Object.fromEntries(ALL_KINDS.map((kind) => [kind, errorCopy(kind, null)]))).toEqual({
      'no-key': { sentence: 'To explain text, add a free Gemini API key.', action: 'open-settings' },
      'bad-key': {
        sentence: 'The Gemini API rejected the key. Paste a fresh key from Google AI Studio in settings.',
        action: 'open-settings',
      },
      quota: {
        sentence:
          "Too many requests to the Gemini API. Try again in a minute; if it keeps happening, today's free quota may be used up.",
        action: 'retry',
      },
      'bad-model': { sentence: "The Gemini API doesn't know the model set in settings. Pick a current one.", action: 'open-settings' },
      'bad-request': { sentence: "The Gemini API couldn't handle this request. Details are in the console.", action: 'retry' },
      server: { sentence: 'The Gemini API had a temporary problem. Try again in a moment.', action: 'retry' },
      blocked: { sentence: 'The Gemini API declined to explain this passage (its safety filter).', action: null },
      offline: { sentence: "Couldn't reach the Gemini API. Check your internet connection.", action: 'retry' },
      timeout: { sentence: 'The Gemini API took too long to answer (a temporary problem). Try again.', action: 'retry' },
      'connection-lost': { sentence: 'Lost the connection to the extension. Reload this tab and try again.', action: null },
      'extension-updated': { sentence: 'Gloss-AI was updated. Reload this tab to keep using it.', action: null },
      'no-text': { sentence: 'The Gemini API sent back an empty answer.', action: 'retry' },
      'cut-short': { sentence: 'The answer was cut short.', action: 'retry' },
      'stream-dropped': { sentence: 'The answer stopped early (a connection or temporary problem). Try again.', action: 'retry' },
      'prepare-failed': { sentence: 'Something went wrong while preparing the explanation.', action: 'retry' },
      unknown: { sentence: 'Something went wrong calling the Gemini API. Details are in the console.', action: 'retry' },
    });
  });

  it('the quota sentence names the limit only when the body did', () => {
    expect(errorCopy('quota', 'minute')).toEqual({
      sentence: "Too many requests: you reached the Gemini API's per-minute limit. Try again in a minute.",
      action: 'retry',
    });
    // Batch A fix, item 5: the daily limit, when it resets, and no Try again (nothing to retry today).
    expect(errorCopy('quota', 'day')).toEqual({
      sentence: "You've reached the Gemini API's free daily limit. It resets tomorrow.",
      action: null,
    });
    // A scope means nothing for another kind.
    expect(errorCopy('server', 'day')).toEqual(errorCopy('server', null));
  });

  it('the button labels and the first-run card follow the spec', () => {
    expect(ACTION_LABELS).toEqual({ 'open-settings': 'Open settings', retry: 'Try again' });
    expect(FIRST_RUN).toEqual({
      title: 'To explain text, add a free Gemini API key.',
      subtitle: 'It takes about a minute, and the free tier costs nothing.',
      openSettings: 'Open settings',
      getKey: 'Get a free key',
      keyUrl: 'https://aistudio.google.com/apikey',
    });
  });

  it('the naming guard covers them: every "Gemini" says the Gemini API', () => {
    const strings = [
      ...ALL_KINDS.flatMap((kind) => [errorCopy(kind, null), errorCopy(kind, 'day'), errorCopy(kind, 'minute')].map((c) => c.sentence)),
      ...Object.values(ACTION_LABELS),
      ...Object.values(FIRST_RUN),
    ];
    for (const text of strings) expect(text, text).not.toMatch(BARE_GEMINI);
    // Every API error names the Gemini API (not the site, not bare "Gemini").
    // cut-short and prepare-failed are about the answer and our own preparation, not the API's wording.
    const apiKinds = ALL_KINDS.filter((k) => !['connection-lost', 'extension-updated', 'cut-short', 'stream-dropped', 'prepare-failed'].includes(k));
    for (const kind of apiKinds) expect(errorCopy(kind, null).sentence).toContain('Gemini API');
  });
});
