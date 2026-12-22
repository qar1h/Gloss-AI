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
import { createChipReader } from './ui/buttonPlacement';
import { createButtonGate } from './ui/buttonGate';
import { createPopup, type PopupAnchorSource } from './ui/popup';
import { besideElement, readAnchor } from './ui/anchorRects';
import { anchorReader } from './ui/anchor';
import type { SiteMessage } from '@/sites/types';
import { quoteForReason, readFocalAtClick, whyNotExplainable } from './readFocal';
import { initPromptDebug, printPrepared, recordPrepared } from './promptDebug';
import { getAdapter, requireAdapter } from '@/sites';
import { initIndexer } from '@/rag/indexer';
import {
  clearPopupSize,
  getPopupSize,
  getSettings,
  getThemeSetting,
  savePopupSize,
  watchPopupSize,
  watchThemeSetting,
} from '@/options/storage';
import { resolvePopupSize, type PopupSize } from './ui/drag';
import { prepareExplainPrompt } from '@/context/gather';
import { EXPLAIN_PORT_NAME } from '@/messaging/types';
import { openSettingsPage } from './openSettings';
import type { CallPort } from './explainCall';
import { startExplainSession } from './explainSession';
import { openReasonPopup } from './reasonPopup';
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

  // v12 Task 12: the site's own selection chip, read by its adapter, may only move the button.
  const adapter = requireAdapter();
  const chips = createChipReader(adapter.getSelectionChipRects ? () => adapter.getSelectionChipRects!() : undefined);
  const button = await createExplainButton(
    ctx,
    () => {
      handleExplainClick().catch((error: unknown) => {
        // Only reachable if reading the page itself throws, before the popup is open.
        console.warn('[gloss-ai] could not start an explanation:', error);
      });
    },
    {
      chips,
      predictChips: adapter.predictSelectionChipRects ? (selection) => adapter.predictSelectionChipRects!(selection) : undefined,
      container: () => adapter.getTranscriptRoot(),
      // Debug toggle on: one structure-only line per page load about the root (is a composer inside it?).
      rootHint: (describe) => {
        getSettings()
          .then((settings) => {
            if (settings.debugEnabled) console.info(describe());
          })
          .catch(() => undefined);
      },
    },
  );
  // Console helper: why the Explain button is where it is (or hidden) for the current selection.
  // Structure only: tag names, attribute names, positions, numbers; never page text.
  (window as unknown as { __glossCoverage?: () => unknown }).__glossCoverage = () => {
    const report = button.diagnose();
    console.info('[gloss-ai] button coverage', report ?? 'no selection is showing the button');
    return report;
  };
  // v12 Task 9: the popup size set with its corner is remembered for every later popup (local:popupSize),
  // read once and followed by a storage watch like the theme, so an open never waits for storage. A
  // resize in another tab applies here from the next open; an open popup does not change.
  let popupSize: PopupSize | null = null;
  let popupSizeChanged = false;
  ctx.onInvalidated(
    watchPopupSize((value) => {
      popupSizeChanged = true;
      popupSize = value;
    }),
  );
  getPopupSize()
    .then((value) => {
      if (!popupSizeChanged) popupSize = value;
    })
    .catch((error: unknown) => console.warn('[gloss-ai] could not read the saved popup size:', error));
  const popup = await createPopup(ctx, {
    remembered: () => popupSize,
    save: (size) => {
      // Never a size that is not usable, in this tab's copy or in storage (Task 9 review M2).
      const usable = resolvePopupSize(size);
      if (!usable) return;
      popupSize = usable;
      popupSizeChanged = true;
      savePopupSize(usable).catch((error: unknown) => console.warn('[gloss-ai] could not save the popup size:', error));
    },
    clear: () => {
      popupSize = null;
      popupSizeChanged = true;
      clearPopupSize().catch((error: unknown) => console.warn('[gloss-ai] could not reset the popup size:', error));
    },
  });

  let lastSelection: SelectionInfo | null = null;
  // Our own popup and button: a selection touching them never brings up Explain.
  const ownHosts = (): HTMLElement[] =>
    [popup.hostElement(), button.hostElement()].filter((host): host is HTMLElement => host !== null);

  // Batch A fix, item 2: every show asks the gate. Never while a popup is open or an Explain is in
  // progress for the re-show rule; for a selectionchange, never for the words the open popup explains.
  const gate = createButtonGate(() => popup.isOpen());
  const showButton = (info: SelectionInfo): void => {
    lastSelection = info;
    button.show(info, themeAt(info.range.startContainer));
  };
  ctx.onInvalidated(
    onSelectionChange((info) => {
      if (!info) {
        lastSelection = null;
        button.hide();
      } else if (gate.mayShowOnChange(info)) {
        showButton(info);
      } else {
        // Which path tried, for the next live run (item 2's cause was inferred, not seen).
        console.info('[gloss-ai] the Explain button stays hidden: a selectionchange reported the words the open popup explains.');
      }
    }, ownHosts),
  );
  // v12 Task 5: after Escape hid the button over a selection that is still there, the next mouse-up,
  // key-up or drag end brings it back (a press-drag inside a selection never changes it). Never while
  // an Explain is in progress, and never for the words an open popup explains (other words: yes).
  ctx.onInvalidated(onSelectionReshow(showButton, (info) => gate.mayReshow(info), ownHosts));

  async function handleExplainClick(): Promise<void> {
    const selection = lastSelection;
    if (!selection) return;
    button.hide();
    // Until its popup is open (all synchronous below: no await), nothing may show the button again.
    gate.beginExplain(selection);
    try {
      openExplanation(selection);
    } finally {
      gate.endExplain();
    }
  }

  /**
   * v12 Task 8: the popup's anchor is read now, at the click, not taken from the last selection change
   * (the chat may have scrolled since). A copy of the range is kept (the selection's own range changes
   * with the next selection), with the message's element the adapter returned for the highlight, so a
   * scroll, resize or zoom can read both again. Falls back to the last reported rect if the range has no
   * size. Task 10: the highlight's text anchor is saved now too (anchor.ts), so a range the site
   * collapsed or changed by re-rendering is found again by the message's id among the adapter's messages
   * (where the popup sits only; never what is read or sent).
   */
  function popupAnchorAt(selection: SelectionInfo, message: SiteMessage | null): PopupAnchorSource {
    const range = selection.range.cloneRange();
    const { top, bottom, left, right } = selection.rect;
    const last = { top, bottom, left, right };
    return {
      anchor: readAnchor(range, besideElement(message)) ?? { rect: last, lastLine: last, message: null },
      reread: anchorReader(range, message, () => requireAdapter().getAllMessages()),
    };
  }

  function openExplanation(selection: SelectionInfo): void {
    // Belt and braces: the selection may have changed between showing the button and this click.
    const { startContainer, endContainer } = selection.range;
    if (isInsideHosts(startContainer, ownHosts()) || isInsideHosts(endContainer, ownHosts())) return;

    // Read the page first and synchronously, while the selection is still live.
    const read = readFocalAtClick(selection.range, selection.text);
    const raw = read?.raw ?? null;
    const theme = themeAt(selection.range.startContainer);
    const anchor = popupAnchorAt(selection, read?.message ?? null);
    if (!raw) {
      // Not inside a message we can read. Say why, if the site can: a click must not end in silence.
      const why = whyNotExplainable(selection.range);
      if (why) {
        // Task 11 (fix round 1, M1): it closes on a chat switch too (reasonPopup.ts).
        openReasonPopup(popup, {
          anchor,
          theme,
          quote: quoteForReason(selection.range, selection.text),
          reason: why,
          clickId: requireAdapter().getConversationId(),
          readId: () => requireAdapter().getConversationId(),
        });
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
        openSettings: () => openSettingsPage(),
        extensionAlive,
        currentConversationId: () => requireAdapter().getConversationId(),
        now: Date.now,
      },
      {
        raw,
        range: selection.range,
        selectionText: read?.quote ?? selection.text,
        conversationId: requireAdapter().getConversationId(),
        anchor,
        theme,
      },
    );
  }
}
