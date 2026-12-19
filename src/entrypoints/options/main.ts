// Options form: API key, model id, debug toggle, the retrieval/prompt numbers and the popup theme. Reads/writes
// chrome.storage.local directly through src/options/storage.ts — no messaging involved.

import { clearPopupSize, getPopupSize, getSettings, setSettings, watchPopupSize } from '@/options/storage';
import type { PopupSize } from '@/content/ui/drag';
import { describeKeyEntry } from '@/options/apiKey';
import { DEFAULT_MODEL_ID } from '@/llm/gemini';
import {
  DEFAULT_BUDGET_TOKENS,
  DEFAULT_MAX_CHUNKS,
  DEFAULT_RECENT_COUNT,
  DEFAULT_THRESHOLD_TOKENS,
  resolveAssemblyOptions,
  resolveRecentCount,
} from '@/context/limits';
import { resolveThemeSetting } from '@/content/ui/theme';

const form = document.querySelector<HTMLFormElement>('#settings-form')!;
const apiKeyInput = document.querySelector<HTMLInputElement>('#api-key')!;
const modelIdInput = document.querySelector<HTMLInputElement>('#model-id')!;
const debugEnabledInput = document.querySelector<HTMLInputElement>('#debug-enabled')!;
const retrievalKInput = document.querySelector<HTMLInputElement>('#retrieval-k')!;
const promptBudgetInput = document.querySelector<HTMLInputElement>('#prompt-budget')!;
const thresholdInput = document.querySelector<HTMLInputElement>('#full-chat-threshold')!;
const recentCountInput = document.querySelector<HTMLInputElement>('#recent-count')!;
const themeInput = document.querySelector<HTMLSelectElement>('#theme')!;
const keyNotes = document.querySelector<HTMLDivElement>('#key-notes')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;

/** The notes beside the key field (never the key): replaces what was shown before. */
function showKeyNotes(notes: string[]): void {
  keyNotes.replaceChildren(
    ...notes.map((text) => {
      const line = document.createElement('p');
      line.className = 'hint';
      line.textContent = text;
      return line;
    }),
  );
}

async function loadSettings(): Promise<void> {
  const settings = await getSettings();
  apiKeyInput.value = settings.apiKey;
  modelIdInput.value = settings.modelId || DEFAULT_MODEL_ID;
  debugEnabledInput.checked = settings.debugEnabled;
  retrievalKInput.value = String(settings.retrievalK || DEFAULT_MAX_CHUNKS);
  promptBudgetInput.value = String(settings.promptBudgetTokens || DEFAULT_BUDGET_TOKENS);
  thresholdInput.value = String(settings.fullChatThresholdTokens || DEFAULT_THRESHOLD_TOKENS);
  recentCountInput.value = String(settings.recentMessageCount ?? DEFAULT_RECENT_COUNT);
  themeInput.value = settings.theme;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const numbers = resolveAssemblyOptions({
    budgetTokens: Number(promptBudgetInput.value),
    thresholdTokens: Number(thresholdInput.value),
    maxChunks: Number(retrievalKInput.value),
  });

  // Stray characters in a pasted key (a line break inside, invisible characters, wrapping quotes, a
  // NAME= prefix) are removed; the shape check is a note only and never changes what is saved.
  const entry = describeKeyEntry(apiKeyInput.value);

  await setSettings({
    apiKey: entry.cleaned,
    modelId: modelIdInput.value.trim() || DEFAULT_MODEL_ID,
    debugEnabled: debugEnabledInput.checked,
    retrievalK: numbers.maxChunks,
    promptBudgetTokens: numbers.budgetTokens,
    fullChatThresholdTokens: numbers.thresholdTokens,
    // An empty field is "not set" (the default), not 0 — Number('') would be 0.
    recentMessageCount: resolveRecentCount(recentCountInput.value.trim() === '' ? undefined : Number(recentCountInput.value)),
    theme: resolveThemeSetting(themeInput.value),
  });

  await loadSettings(); // show the values that were actually stored (bad input is clamped)
  showKeyNotes(entry.notes);
  status.textContent = 'Saved.';
  setTimeout(() => {
    status.textContent = '';
  }, 2000);
});

// A note belongs to the key that was saved: typing in the field takes it away.
apiKeyInput.addEventListener('input', () => showKeyNotes([]));

// v12 Task 9: the remembered popup size (local:popupSize). The button resets it, and is disabled while
// nothing usable is saved; it follows a size saved or reset from a popup while this page is open.
const resetPopupSize = document.querySelector<HTMLButtonElement>('#reset-popup-size')!;
const showPopupSize = (size: PopupSize | null): void => {
  resetPopupSize.disabled = size === null;
};
watchPopupSize(showPopupSize);
getPopupSize()
  .then(showPopupSize)
  .catch(() => showPopupSize(null));
resetPopupSize.addEventListener('click', async () => {
  resetPopupSize.disabled = true;
  try {
    await clearPopupSize();
  } catch (error: unknown) {
    console.warn('[gloss-ai] could not reset the popup size:', error);
    // Still stored: the button comes back from what storage holds now.
    await getPopupSize()
      .then(showPopupSize)
      .catch(() => showPopupSize(null));
    status.textContent = 'Could not reset the popup size.';
    return;
  }
  status.textContent = 'Popup size reset.';
  setTimeout(() => {
    status.textContent = '';
  }, 2000);
});

void loadSettings();
