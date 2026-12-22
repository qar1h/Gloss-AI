// What the popup says when an explanation fails (v12, plan section 5, D6): one plain sentence per
// error kind, and at most one button. The sentence never carries a detail from the API: Google's raw
// response goes only to the console. Every string says "the Gemini API" (our LLM), never bare
// "Gemini" (src/naming.test.ts). Pure.
//
// The `no-text` kind has no row in the plan's table; its sentence is ours (an empty answer is worth
// one more try). `no-key` is normally the first-run card (FIRST_RUN), not a banner.

import type { GeminiErrorKind, QuotaScope } from '@/llm/geminiErrors';

export type ErrorAction = 'open-settings' | 'retry';

export interface ErrorCopy {
  sentence: string;
  action: ErrorAction | null;
}

/** The button labels (spec). */
export const ACTION_LABELS: Record<ErrorAction, string> = {
  'open-settings': 'Open settings',
  retry: 'Try again',
};

/** The first-run card (plan section 8, picture 09). The key page is Google AI Studio's (live line V12-K2). */
export const FIRST_RUN = {
  title: 'To explain text, add a free Gemini API key.',
  subtitle: 'It takes about a minute, and the free tier costs nothing.',
  openSettings: ACTION_LABELS['open-settings'],
  getKey: 'Get a free key',
  keyUrl: 'https://aistudio.google.com/apikey',
} as const;

const QUOTA: Record<'day' | 'minute' | 'unnamed', string> = {
  unnamed: "Too many requests to the Gemini API. Try again in a minute; if it keeps happening, today's free quota may be used up.",
  minute: "Too many requests: you reached the Gemini API's per-minute limit. Try again in a minute.",
  // Batch A fix, item 5: the per-day quota is not retried and has no Try again (it resets tomorrow).
  day: "You've reached the Gemini API's free daily limit. It resets tomorrow.",
};

const COPY: Record<Exclude<GeminiErrorKind, 'quota'>, ErrorCopy> = {
  'no-key': { sentence: FIRST_RUN.title, action: 'open-settings' },
  'bad-key': {
    sentence: 'The Gemini API rejected the key. Paste a fresh key from Google AI Studio in settings.',
    action: 'open-settings',
  },
  'bad-model': { sentence: "The Gemini API doesn't know the model set in settings. Pick a current one.", action: 'open-settings' },
  'bad-request': { sentence: "The Gemini API couldn't handle this request. Details are in the console.", action: 'retry' },
  // Round S: the sentence names it as temporary (a 5xx before or inside the stream).
  server: { sentence: 'The Gemini API had a temporary problem. Try again in a moment.', action: 'retry' },
  blocked: { sentence: 'The Gemini API declined to explain this passage (its safety filter).', action: null },
  offline: { sentence: "Couldn't reach the Gemini API. Check your internet connection.", action: 'retry' },
  timeout: { sentence: 'The Gemini API took too long to answer (a temporary problem). Try again.', action: 'retry' },
  'connection-lost': { sentence: 'Lost the connection to the extension. Reload this tab and try again.', action: null },
  // The extension context is gone: nothing that needs the background (Open settings) can work.
  'extension-updated': { sentence: 'Gloss-AI was updated. Reload this tab to keep using it.', action: null },
  'no-text': { sentence: 'The Gemini API sent back an empty answer.', action: 'retry' },
  // Batch A fix: an answer that ended without the API's STOP is never shown as finished (item 1).
  'cut-short': { sentence: 'The answer was cut short.', action: 'retry' },
  // Round S: no finishReason and no error payload, or a body read that failed while online: most likely
  // a connection or temporary problem (the model itself stopping early always sends a finishReason).
  'stream-dropped': { sentence: 'The answer stopped early (a connection or temporary problem). Try again.', action: 'retry' },
  // Batch A fix, item 6: a local failure before the Gemini API was called (settings, prepare, the index).
  'prepare-failed': { sentence: 'Something went wrong while preparing the explanation.', action: 'retry' },
  unknown: { sentence: 'Something went wrong calling the Gemini API. Details are in the console.', action: 'retry' },
};

export function errorCopy(kind: GeminiErrorKind, quotaScope: QuotaScope): ErrorCopy {
  if (kind === 'quota') return { sentence: QUOTA[quotaScope ?? 'unnamed'], action: quotaScope === 'day' ? null : 'retry' };
  return COPY[kind];
}
