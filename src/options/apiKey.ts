// The Gemini API key as the user pasted it, made into the key (batch B step 0, item 4). The options
// page used `trim()`, which leaves a line break inside a key pasted across lines, an invisible
// character (U+200B and the like) and wrapping quotes or backticks copied from a code block or a
// `.env` line. Google answers every one of those with a 401 that reads like a bad key.
//
// `cleanApiKey` is applied when the options page saves and again when a call reads the key, so a key
// saved with stray characters before this fix works too. The stored key and its storage name are
// unchanged. `looksLikeGeminiKey` is a shape check that may only drive a NOTE on the options page: it
// never blocks a save and never changes what is saved (design rule: a signal that might misfire, and
// Google can change the key format, may only ever drive a note).

/** Whitespace of every kind (a no-break space included) and the zero-width or invisible characters. */
const STRAY = /[\s\u200B-\u200D\u2060\uFEFF\u00A0]/g;
/** A variable name before `=`: capitals, digits and underscores only (GEMINI_API_KEY, GOOGLE_API_KEY). */
const NAME_PREFIX = /^[A-Z0-9_]+=/;
/** Today's keys: AIza followed by 35 characters. */
const GEMINI_KEY_SHAPE = /^AIza[A-Za-z0-9_-]{35}$/;

/** One pair of matching wrapping quotes or backticks off, if there is one. */
function stripWrappingPair(text: string): string {
  if (text.length < 2) return text;
  const first = text[0]!;
  if ((first === '"' || first === "'" || first === '`') && text[text.length - 1] === first) return text.slice(1, -1);
  return text;
}

/** The shell form `export NAME=…` (Google's docs form): `export` and the space after it, before an all-capitals name. */
const EXPORT_PREFIX = /^export\s+(?=[A-Z0-9_]+\s*=)/;
const LEADING_STRAY = /^[\s\u200B-\u200D\u2060\uFEFF\u00A0]+/;

export function cleanApiKey(raw: string): string {
  // `export` is a word, so it goes before whitespace removal glues it to the name. Only before a
  // NAME= of capitals, digits and underscores; anything else is left as it is.
  const text = raw.replace(LEADING_STRAY, '');
  let key = (EXPORT_PREFIX.test(text) ? text.replace(EXPORT_PREFIX, '') : raw).replace(STRAY, '');
  const unquoted = stripWrappingPair(key);
  const quoted = unquoted !== key;
  key = unquoted;
  if (NAME_PREFIX.test(key)) {
    key = key.replace(NAME_PREFIX, '');
    // An .env line: GEMINI_API_KEY="…" has its quotes after the name. Still never more than one pair.
    if (!quoted) key = stripWrappingPair(key);
  }
  return key;
}

/** A note only: the key is not saved or changed because of this. Never log the key. */
export function looksLikeGeminiKey(key: string): boolean {
  return GEMINI_KEY_SHAPE.test(key);
}

export const CLEANED_NOTE = 'Removed spaces or hidden characters from the pasted key.';
export const SHAPE_NOTE =
  "This doesn't look like a Gemini API key (they usually start with AIza). Check that you copied the whole key.";

/**
 * What the options page saves for what was typed or pasted, and the notes to show beside the field.
 * Never contains the key itself, not even partly. The shape note is a note only: `cleaned` is saved
 * whatever it says. An empty field has no shape to check.
 */
export function describeKeyEntry(raw: string): { cleaned: string; notes: string[] } {
  const cleaned = cleanApiKey(raw);
  const notes: string[] = [];
  if (cleaned !== raw) notes.push(CLEANED_NOTE);
  if (cleaned !== '' && !looksLikeGeminiKey(cleaned)) notes.push(SHAPE_NOTE);
  return { cleaned, notes };
}
