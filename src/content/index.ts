// Wires together selection, the Explain button, the popup, the site adapter and the indexer. A
// click reads the page synchronously (readFocal.ts), while the selection is still live, and hands
// the rest to one popup session (explainSession.ts): preparing the prompt, the calls to the
// background worker, Simplify (v9) and follow-up questions (v10). This file is the glue that gives
// the session its real popup, port, settings, prepare step and prompt recorder.
//
// v12: the button and the popup take the theme (theme.ts) read from the page behind the highlight
// at every show and every open. The setting is kept here, read once and followed through a storage
// watch, so a show (on every selection change) never waits for storage and a change on the options
// page applies to the next button and popup without a reload.

import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { isInsideHosts, onSelectionChange, onSelectionReshow, type SelectionInfo } from './ui/selection';
import { createExplainButton } from './ui/explainButton';
import { createPopup } from './ui/popup';
import { readRawFocal, whyNotExplainable } from './readFocal';
import { initPromptDebug, printPrepared, recordPrepared } from './promptDebug';
import { getAdapter, requireAdapter } from '@/sites';
import { initIndexer } from '@/rag/indexer';
import { getSettings, getThemeSetting, watchThemeSetting } from '@/options/storage';
import { prepareExplainPrompt } from '@/context/gather';
import { EXPLAIN_PORT_NAME, type OpenOptionsRequest } from '@/messaging/types';
import type { CallPort } from './explainCall';
import { startExplainSession } from './explainSession';
import { pickTheme, type ThemeName, type ThemeSetting } from './ui/theme';
import { readBackgroundLayers } from './ui/cssColor';

/** A Port to the background for one call; logs why it closed, if Chrome says. */
function connectExplainPort(): CallPort {
  const port = browser.runtime.connect({ name: EXPLAIN_PORT_NAME });
  port.onDisconnect.addListener(() => {
    const error = browser.runtime.lastError;
    if (error) console.warn('[gloss-ai] explain connection closed:', error.message);
  });
  return port;
}

/** Open settings (v12): the background opens the options page. Rejects once the extension context is gone. */
async function openSettingsPage(): Promise<void> {
  const request: OpenOptionsRequest = { type: 'gloss-open-options' };
  await browser.runtime.sendMessage(request);
}

/** The extension context is still there: after a reload under this tab, `runtime.id` is gone (or throws). */
function extensionAlive(): boolean {
  try {
    return !!browser.runtime?.id;
  } catch {
    return false;
  }
}

export async function initHighlightExplainer(ctx: ContentScriptContext): Promise<void> {
  if (!getAdapter()) return; // a page we have no adapter for: do nothing at all
  ctx.onInvalidated(initIndexer());
  initPromptDebug();

  let themeSetting: ThemeSetting = 'auto';
  let themeChanged = false; // a change seen by the watch is newer than the first read
  ctx.onInvalidated(
    watchThemeSetting((value) => {
      themeChanged = true;
      themeSetting = value;
    }),
  );
  getThemeSetting()
    .then((value) => {
      if (!themeChanged) themeSetting = value;
    })
    .catch((error: unknown) => console.warn('[gloss-ai] could not read the theme setting:', error));
  /** Light or dark for UI shown over `node`: the setting, or on auto the page behind it. Only ever the look. */
  const themeAt = (node: Node): ThemeName =>
    pickTheme(themeSetting === 'auto' ? readBackgroundLayers(node) : [], themeSetting);

  const button = await createExplainButton(ctx, () => {
    handleExplainClick().catch((error: unknown) => {
      // Only reachable if reading the page itself throws, before the popup is open.
      console.warn('[gloss-ai] could not start an explanation:', error);
    });
  });
  const popup = await createPopup(ctx);

  let lastSelection: SelectionInfo | null = null;
  // Our own popup and button: a selection touching them never brings up Explain.
  const ownHosts = (): HTMLElement[] =>
    [popup.hostElement(), button.hostElement()].filter((host): host is HTMLElement => host !== null);

  const showButton = (info: SelectionInfo): void => {
    lastSelection = info;
    button.show(info.rect, themeAt(info.range.startContainer));
  };
  onSelectionChange((info) => {
    if (info) showButton(info);
    else {
      lastSelection = null;
      button.hide();
    }
  }, ownHosts);
  // v12 Task 5: after Escape hid the button over a selection that is still there, the next mouse-up,
  // key-up or drag end brings it back (a press-drag inside a selection never changes it). Never while
  // a popup is open.
  ctx.onInvalidated(onSelectionReshow(showButton, () => !popup.isOpen(), ownHosts));

  async function handleExplainClick(): Promise<void> {
    const selection = lastSelection;
    if (!selection) return;
    button.hide();
    // Belt and braces: the selection may have changed between showing the button and this click.
    const { startContainer, endContainer } = selection.range;
    if (isInsideHosts(startContainer, ownHosts()) || isInsideHosts(endContainer, ownHosts())) return;

    // Read the page first and synchronously, while the selection is still live.
    const raw = readRawFocal(selection.range, selection.text);
    const theme = themeAt(selection.range.startContainer);
    if (!raw) {
      // Not inside a message we can read. Say why, if the site can: a click must not end in silence.
      const why = whyNotExplainable(selection.range);
      if (why) {
        popup.open(selection.rect, { onClose: () => undefined }, { theme, quote: selection.text });
        popup.showErrorBanner(why, null, 'top');
      }
      return;
    }

    startExplainSession(
      {
        popup,
        connect: connectExplainPort,
        getSettings,
        prepare: prepareExplainPrompt,
        record: (prepared, label) => {
          recordPrepared(prepared);
          if (label) printPrepared(prepared, label);
        },
        openSettings: openSettingsPage,
        extensionAlive,
        now: Date.now,
      },
      {
        raw,
        range: selection.range,
        selectionText: selection.text,
        conversationId: requireAdapter().getConversationId(),
        anchorRect: selection.rect,
        theme,
      },
    );
  }
}
