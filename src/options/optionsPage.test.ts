// The options page in a linkedom DOM: its real index.html and main.ts, with WXT's auto-imported
// `storage` replaced by an in-memory one, so what a save writes under each key can be read back.
// linkedom's <select> has a read-only `value` that ignores the first option; it is given a browser's
// (the selected option's value, else the first one's; setting it selects the matching option).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

const HTML = readFileSync(fileURLToPath(new URL('../entrypoints/options/index.html', import.meta.url)), 'utf8');

/** chrome.storage.local, in memory. */
let stored: Map<string, unknown>;
/** Its watchers, by key: a write from anywhere (the page, a popup in a tab) reaches them. */
let watchers: Map<string, Set<(value: unknown) => void>>;
/** When set, removing a key fails (storage unavailable), as chrome.storage can. */
let failRemove = false;

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** Loads the page fresh over `initial` storage, as opening the options tab would. */
async function openPage(initial: Record<string, unknown> = {}): Promise<Document> {
  stored = new Map(Object.entries(initial));
  failRemove = false;
  const { window, document } = parseHTML(HTML);
  const selectProto = Object.getPrototypeOf(document.createElement('select')) as object;
  Object.defineProperty(selectProto, 'value', {
    configurable: true,
    get(this: HTMLSelectElement) {
      const options = [...this.querySelectorAll('option')];
      return (options.find((o) => o.hasAttribute('selected')) ?? options[0])?.value ?? '';
    },
    set(this: HTMLSelectElement, value: string) {
      for (const o of this.querySelectorAll('option')) o.toggleAttribute('selected', o.value === value);
    },
  });
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = window;
  g.document = document;
  watchers = new Map();
  g.storage = {
    defineItem: (key: string, options: { fallback: unknown }) => {
      const notify = () => {
        for (const callback of watchers.get(key) ?? []) callback(stored.has(key) ? stored.get(key) : options.fallback);
      };
      return {
        getValue: async () => (stored.has(key) ? stored.get(key) : options.fallback),
        setValue: async (value: unknown) => {
          stored.set(key, value);
          notify();
        },
        removeValue: async () => {
          if (failRemove) throw new Error('storage is unavailable');
          stored.delete(key);
          notify();
        },
        watch: (callback: (value: unknown) => void) => {
          if (!watchers.has(key)) watchers.set(key, new Set());
          watchers.get(key)!.add(callback);
          return () => void watchers.get(key)?.delete(callback);
        },
      };
    },
  };
  vi.resetModules();
  await import('../entrypoints/options/main');
  await flush();
  return document as unknown as Document;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('options page', () => {
  it('options page saves and loads theme', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    let doc = await openPage();
    const select = () => doc.querySelector<HTMLSelectElement>('#theme')!;
    const options = [...select().querySelectorAll('option')].map((o) => [o.value, o.textContent]);
    expect(options).toEqual([
      ['auto', 'Auto (match the site)'],
      ['light', 'Light'],
      ['dark', 'Dark'],
    ]);
    expect(select().value).toBe('auto'); // nothing stored: the fallback

    select().value = 'dark';
    const form = doc.querySelector('#settings-form')!;
    form.dispatchEvent(new (window.Event as typeof Event)('submit', { cancelable: true }));
    await flush();
    expect(stored.get('local:theme')).toBe('dark');

    // A fresh page shows what was stored.
    doc = await openPage({ 'local:theme': 'light' });
    expect(select().value).toBe('light');
  });
});

// Batch B step 0, item 4 (V12-Z4): the key is cleaned on save; notes say what was done and whether the
// key has the usual shape. A shape note never blocks the save or changes what is saved.
describe('options page — the API key (batch B step 0, item 4)', () => {
  const KEY = 'AIzaSyA-1234567890abcdefghijklmnopqrstu';

  async function save(doc: Document, typed: string): Promise<string[]> {
    doc.querySelector<HTMLInputElement>('#api-key')!.value = typed;
    doc.querySelector('#settings-form')!.dispatchEvent(new (window.Event as typeof Event)('submit', { cancelable: true }));
    await flush();
    return [...doc.querySelectorAll('#key-notes p')].map((p) => p.textContent ?? '');
  }

  it('a pasted key with a line break and wrapping quotes is saved clean, with the cleaned note', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const doc = await openPage();
    const notes = await save(doc, `"${KEY.slice(0, 12)}\n${KEY.slice(12)}"`);
    expect(stored.get('local:apiKey')).toBe(KEY);
    expect(notes).toEqual(['Removed spaces or hidden characters from the pasted key.']);
    expect(doc.querySelector<HTMLInputElement>('#api-key')!.value).toBe(KEY); // the field shows what was stored
  });

  it('a clean key in the usual shape: saved as typed, no notes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const doc = await openPage();
    expect(await save(doc, KEY)).toEqual([]);
    expect(stored.get('local:apiKey')).toBe(KEY);
  });

  it('a key without the usual shape is SAVED anyway (as cleaned), with the note; the note never holds the key', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const doc = await openPage();
    const odd = 'sk-not-a-gemini-key-0123456789';
    const notes = await save(doc, odd);
    expect(stored.get('local:apiKey')).toBe(odd); // never blocked, never changed by the shape check
    expect(notes).toEqual([
      "This doesn't look like a Gemini API key (they usually start with AIza). Check that you copied the whole key.",
    ]);
    expect(notes.join(' ')).not.toContain(odd.slice(0, 6));
  });

  it('both notes at once when the key was cleaned and still has the wrong shape; none for an empty field', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const doc = await openPage();
    expect(await save(doc, ' not-a-key \n')).toHaveLength(2);
    expect(await save(doc, '')).toEqual([]);
    expect(stored.get('local:apiKey')).toBe('');
  });

  it('typing in the field takes the notes away', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const doc = await openPage();
    expect((await save(doc, ' abc')).length).toBeGreaterThan(0);
    doc.querySelector('#api-key')!.dispatchEvent(new (window.Event as typeof Event)('input'));
    expect(doc.querySelectorAll('#key-notes p')).toHaveLength(0);
  });
});

// Task 9 (plan conflict 12, changed by the user 2026-12-19): the popup size the reader sets with the
// corner is remembered in local:popupSize; the options page can reset it.
describe('options page — Reset popup size', () => {
  const button = (doc: Document) => doc.querySelector<HTMLButtonElement>('#reset-popup-size')!;

  it('disabled when nothing is saved, or what is saved is not a usable size', async () => {
    expect(button(await openPage()).disabled).toBe(true);
    expect(button(await openPage()).type).toBe('button'); // never submits the form
    expect(button(await openPage({ 'local:popupSize': { width: 'wide', height: 250 } })).disabled).toBe(true);
    expect(button(await openPage({ 'local:popupSize': { width: 320, height: 250 } })).disabled).toBe(false);
  });

  it('a press clears local:popupSize, and the button then disables; nothing else is touched', async () => {
    const doc = await openPage({ 'local:popupSize': { width: 320, height: 250 }, 'local:theme': 'dark' });
    button(doc).click();
    await flush();
    expect(stored.has('local:popupSize')).toBe(false);
    expect(stored.get('local:theme')).toBe('dark');
    expect(button(doc).disabled).toBe(true);
  });

  it('a failed reset says so and re-enables the button from what is still stored (M3)', async () => {
    const doc = await openPage({ 'local:popupSize': { width: 320, height: 250 } });
    failRemove = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    button(doc).click();
    await flush();
    warn.mockRestore();
    expect(stored.get('local:popupSize')).toEqual({ width: 320, height: 250 });
    expect(doc.querySelector('#status')!.textContent).toBe('Could not reset the popup size.');
    expect(button(doc).disabled).toBe(false);
  });

  it('"Popup size" is not a label for the button: its name stays "Reset popup size", the hint describes it (M4)', async () => {
    const doc = await openPage({ 'local:popupSize': { width: 320, height: 250 } });
    expect(doc.querySelector('label[for="reset-popup-size"]')).toBeNull();
    expect(button(doc).closest('label')).toBeNull();
    expect(button(doc).textContent!.trim()).toBe('Reset popup size');
    expect(button(doc).hasAttribute('aria-label')).toBe(false);
    expect(button(doc).hasAttribute('aria-labelledby')).toBe(false);
    const hint = doc.getElementById(button(doc).getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toContain('bottom-right corner');
    // The "Popup size" title is still shown, as plain text.
    expect([...doc.querySelectorAll('.field-title')].map((el) => el.textContent)).toContain('Popup size');
  });

  it('follows a size saved or reset from a popup while the page is open (storage watch)', async () => {
    const doc = await openPage();
    const { savePopupSize, clearPopupSize } = await import('@/options/storage');
    await savePopupSize({ width: 360, height: 300 });
    await flush();
    expect(stored.get('local:popupSize')).toEqual({ width: 360, height: 300 });
    expect(button(doc).disabled).toBe(false);
    await clearPopupSize();
    await flush();
    expect(button(doc).disabled).toBe(true);
  });

  it('a bad or missing stored size reads as none (the default size), with one info line and no values', async () => {
    await openPage({ 'local:popupSize': { width: Number.NaN, height: 250 }, 'local:apiKey': 'AIzaSECRET' });
    const { getPopupSize } = await import('@/options/storage');
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect(await getPopupSize()).toBeNull();
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(info.mock.calls)).not.toContain('AIza');
    expect(JSON.stringify(info.mock.calls)).not.toContain('250');
    info.mockRestore();
    stored.delete('local:popupSize');
    expect(await getPopupSize()).toBeNull(); // missing: no line
    stored.set('local:popupSize', { width: 320.4, height: 250 });
    expect(await getPopupSize()).toEqual({ width: 320, height: 250 });
  });
});
