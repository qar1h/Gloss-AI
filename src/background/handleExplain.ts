// Handles one 'explain' Port connection: receives the finished prompt, calls the Gemini API, and
// streams chunks/done/error back over the port. The content script assembles the prompt
// (it owns the chat index), and logs it when debug is on. `browser` and `Browser` are
// auto-imported project-wide by WXT.
//
// v12: an error travels as its kind (geminiErrors.ts), which the popup turns into one plain
// sentence; the raw detail (status and Google's body) is logged here and in the tab's console,
// never shown in the popup.

import { EXPLAIN_PORT_NAME, type ExplainToBackground, type ExplainToContent } from '@/messaging/types';
import { createGeminiProvider, DEFAULT_MODEL_ID } from '@/llm/gemini';
import { browserOnline, describeFailure, GeminiApiError } from '@/llm/geminiErrors';
import { getSettings } from '@/options/storage';
import { cleanApiKey } from '@/options/apiKey';

function send(port: Browser.runtime.Port, message: ExplainToContent): void {
  try {
    port.postMessage(message);
  } catch {
    // Port already disconnected (popup closed) — nothing to deliver to.
  }
}

async function handleRequest(port: Browser.runtime.Port, message: ExplainToBackground, signal: AbortSignal): Promise<void> {
  const { requestId, prompt } = message;

  const settings = await getSettings();
  // The content script checks first (the first-run card); this is the backstop for a key removed since.
  // The key as saved may still hold stray characters (a line break inside, wrapping quotes, a NAME=
  // prefix) from before the options page cleaned it; the call always uses it cleaned (batch B step 0, item 4).
  const apiKey = cleanApiKey(settings.apiKey);
  if (!apiKey) throw new GeminiApiError('no-key', 'No Gemini API key is saved.');

  const provider = createGeminiProvider(apiKey, settings.modelId || DEFAULT_MODEL_ID);

  for await (const chunk of provider.streamExplain(prompt, signal)) {
    send(port, { type: 'explain-chunk', requestId, text: chunk });
  }

  send(port, { type: 'explain-done', requestId });
}

export function registerExplainPortListener(): void {
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== EXPLAIN_PORT_NAME) return;

    const controller = new AbortController();
    port.onDisconnect.addListener(() => controller.abort());

    port.onMessage.addListener((raw: unknown) => {
      const message = raw as ExplainToBackground;
      if (message.type !== 'explain-request') return;

      handleRequest(port, message, controller.signal).catch((error: unknown) => {
        if (controller.signal.aborted) return; // popup closed; nothing to report
        const failure = describeFailure(error, browserOnline());
        console.warn(`[gloss-ai] the Gemini API call failed (${failure.kind}):`, failure.detail);
        send(port, { type: 'explain-error', requestId: message.requestId, ...failure });
      });
    });
  });
}
