// Typed get/set for the API key, model id, debug toggle, the retrieval/prompt settings, the popup
// theme and the remembered popup size in chrome.storage.local (via WXT's storage helper, which is auto-imported project-wide).

import { DEFAULT_MODEL_ID } from '@/llm/gemini';
import {
  DEFAULT_BUDGET_TOKENS,
  DEFAULT_MAX_CHUNKS,
  DEFAULT_RECENT_COUNT,
  DEFAULT_THRESHOLD_TOKENS,
} from '@/context/limits';
import { resolveThemeSetting, type ThemeSetting } from '@/content/ui/theme';
import { resolvePopupSize, type PopupSize } from '@/content/ui/drag';

export interface Settings {
  apiKey: string;
  modelId: string;
  debugEnabled: boolean;
  /** Max excerpts added to an explain prompt; also the default k of __glossSearch / __glossHybrid. */
  retrievalK: number;
  /** Whole-prompt budget, in estimated tokens (characters / 4). */
  promptBudgetTokens: number;
  /** Chats whose whole indexed text fits this are sent in full, with no retrieval. */
  fullChatThresholdTokens: number;
  /** Messages immediately before the explained one that are always included (the question counts as one). */
  recentMessageCount: number;
  /** The popup and Explain button's look (v12): match the site, or always light or dark. */
  theme: ThemeSetting;
}

const apiKeyItem = storage.defineItem<string>('local:apiKey', { fallback: '' });
const modelIdItem = storage.defineItem<string>('local:modelId', { fallback: DEFAULT_MODEL_ID });
const debugEnabledItem = storage.defineItem<boolean>('local:debugEnabled', { fallback: false });
const retrievalKItem = storage.defineItem<number>('local:retrievalK', { fallback: DEFAULT_MAX_CHUNKS });
const promptBudgetItem = storage.defineItem<number>('local:promptBudgetTokens', { fallback: DEFAULT_BUDGET_TOKENS });
const thresholdItem = storage.defineItem<number>('local:fullChatThresholdTokens', {
  fallback: DEFAULT_THRESHOLD_TOKENS,
});
const recentCountItem = storage.defineItem<number>('local:recentMessageCount', { fallback: DEFAULT_RECENT_COUNT });
const themeItem = storage.defineItem<ThemeSetting>('local:theme', { fallback: 'auto' });
/**
 * The popup size set with its corner (v12 Task 9; plan conflict 12 as changed by the user 2026-12-19):
 * one size for every site and tab, `{ width, height }` in CSS px, or unset. Not part of Settings: the
 * popup saves it when a resize ends, and the options page only resets it.
 */
const popupSizeItem = storage.defineItem<PopupSize | null>('local:popupSize', { fallback: null });

export async function getSettings(): Promise<Settings> {
  const [apiKey, modelId, debugEnabled, retrievalK, promptBudgetTokens, fullChatThresholdTokens, recentMessageCount, theme] =
    await Promise.all([
      apiKeyItem.getValue(),
      modelIdItem.getValue(),
      debugEnabledItem.getValue(),
      retrievalKItem.getValue(),
      promptBudgetItem.getValue(),
      thresholdItem.getValue(),
      recentCountItem.getValue(),
      themeItem.getValue(),
    ]);
  return {
    apiKey,
    modelId,
    debugEnabled,
    retrievalK,
    promptBudgetTokens,
    fullChatThresholdTokens,
    recentMessageCount,
    theme: resolveThemeSetting(theme),
  };
}

export async function setSettings(settings: Settings): Promise<void> {
  await Promise.all([
    apiKeyItem.setValue(settings.apiKey),
    modelIdItem.setValue(settings.modelId),
    debugEnabledItem.setValue(settings.debugEnabled),
    retrievalKItem.setValue(settings.retrievalK),
    promptBudgetItem.setValue(settings.promptBudgetTokens),
    thresholdItem.setValue(settings.fullChatThresholdTokens),
    recentCountItem.setValue(settings.recentMessageCount),
    themeItem.setValue(settings.theme),
  ]);
}

/** The theme setting alone: the content script reads it once and then follows `watchThemeSetting`. */
export async function getThemeSetting(): Promise<ThemeSetting> {
  return resolveThemeSetting(await themeItem.getValue());
}

/** Calls back with the theme setting whenever it changes (e.g. saved on the options page); returns the unwatch. */
export function watchThemeSetting(callback: (theme: ThemeSetting) => void): () => void {
  return themeItem.watch((value) => callback(resolveThemeSetting(value)));
}

/** A stored size, or null (the default size): an unusable value is logged once per read, with no values. */
function readPopupSize(value: unknown): PopupSize | null {
  const size = resolvePopupSize(value);
  if (size === null && value !== null && value !== undefined) {
    console.info('[gloss-ai] the saved popup size is not usable; the default size is used.');
  }
  return size;
}

/** The remembered popup size, or null: the content script reads it once and then follows `watchPopupSize`. */
export async function getPopupSize(): Promise<PopupSize | null> {
  return readPopupSize(await popupSizeItem.getValue());
}

/** Calls back with the remembered size whenever it changes (a resize in any tab, a reset); returns the unwatch. */
export function watchPopupSize(callback: (size: PopupSize | null) => void): () => void {
  return popupSizeItem.watch((value) => callback(readPopupSize(value)));
}

/** A resize ended: its size, in whole CSS px, for every later popup. */
export async function savePopupSize(size: PopupSize): Promise<void> {
  await popupSizeItem.setValue({ width: Math.round(size.width), height: Math.round(size.height) });
}

/** Back to the default size: the item is removed. */
export async function clearPopupSize(): Promise<void> {
  await popupSizeItem.removeValue();
}
