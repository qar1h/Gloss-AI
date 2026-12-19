// One Explain click's popup session (v12, D8): everything from opening the popup to its close.
// It prepares the prompt once (retrieval and assembly, through `prepare`), sends the first
// explanation, and then each Simplify press or follow-up question as one more call. A press
// re-sends the click-time prompt with a simpler instruction (v9); a follow-up sends that same
// prompt plus the thread (v10, context/thread.ts). Nothing is re-read from the page or the index,
// retrieval does not re-run, and the context line (footerLine.ts) keeps its click-time text (plus a
// count when a follow-up's prompt had to leave earlier follow-ups out). What the thread holds, and
// which answer Simplify rewrites, is decided by threadState.ts; every call settles once (explainCall.ts).
//
// The popup, the port, settings, prepare, the prompt recorder and the clock are injected, so the
// orderings that matter are tested with fakes (explainSession.test.ts): which failure path a call
// takes, a begin* before its call is sent, markDone before the thread advances, nothing sent after
// a close, and (M5) a prompt recorded for __glossLastPrompt() only once its call has connected.
//
// v12 Task 7 (plan sections 5 and 8): the API key is checked first, before anything is read or sent;
// with none (or only spaces) the popup shows the first-run card and nothing else happens. Every
// failure (a settings read, prepare, connect, or the call) becomes one kind (geminiErrors.ts) and one
// banner (errorCopy.ts); its detail is logged here with the [gloss-ai] prefix, never shown. A content
// script that outlived an extension reload says so ("Gloss-AI was updated…") wherever that surfaces,
// and is never offered Open settings, which needs the background. Try again appears only after the
// first explanation failed; it reuses this popup (the box and its draft stay, M2) and is one call per
// press (or, if preparing failed, prepares again and makes that one call).
//
// Batch A fix: a failure before the first call is started (the settings read, prepare, the chat
// index) is `prepare-failed` ("Something went wrong while preparing the explanation."), unless the
// extension is gone. An answer the background reports `cut-short` (no STOP from the Gemini API) takes
// the same path as any failure after some chunks: a fresh Explain's partial text is replaced by the
// banner, a Simplify restores the previous answer, a follow-up's turn is removed; it is never marked
// done, so it never enters the thread.

import type { PreparedExplain } from '@/context/gather';
import { finalizeFocal } from '@/context/focal';
import { SIMPLICITY_LEVELS } from '@/context/levels';
import { resolveRecentCount } from '@/context/limits';
import { promptAtLevel } from '@/context/simplicity';
import { followUpPrompt } from '@/context/thread';
import type { FocalInput, RawFocal } from '@/context/types';
import type { Settings } from '@/options/storage';
import { cleanApiKey } from '@/options/apiKey';
import { browserOnline, describeFailure, type ExplainFailure } from '@/llm/geminiErrors';
import { CHAT_SWITCH_POLL_MS, isChatSwitch } from './chatSwitch';
import { ACTION_LABELS, errorCopy, FIRST_RUN } from './errorCopy';
import { startExplainCall, type CallPort, type ExplainCall } from './explainCall';
import {
  describeSend,
  initialThreadState,
  simplerButtonView,
  threadReduce,
  type ThreadEvent,
  type ThreadSend,
} from './threadState';
import { footerLine } from './ui/footerLine';
import type { BannerAction, BannerPlace, PopupAnchorSource, PopupHandle } from './ui/popup';
import type { ThemeName } from './ui/theme';

export interface SessionDeps {
  popup: PopupHandle;
  /** A Port to the background for one call. May throw (the extension was reloaded under this tab). */
  connect: () => CallPort;
  getSettings: () => Promise<Settings>;
  prepare: (conversationId: string | null, focal: FocalInput, settings: Settings) => Promise<PreparedExplain>;
  /** Keeps a sent prompt for __glossLastPrompt(); with a label (the debug toggle on) it also prints it. */
  record: (prepared: PreparedExplain, label: string | null) => void;
  /** Open settings: asks the background to open the options page. Rejects if the extension is gone. */
  openSettings: () => Promise<void>;
  /** The extension's context is still there (false after a reload under this tab). Default: yes. */
  extensionAlive?: () => boolean;
  /** The browser says it is online (navigator.onLine). Default: navigator's. */
  online?: () => boolean;
  /**
   * The chat the page shows right now (Task 11). While the popup is open it is read every 500 ms; a
   * different, non-null id than at the click closes the popup (chatSwitch.ts). Absent: never checked.
   */
  currentConversationId?: () => string | null;
  now: () => number;
}

export interface SessionInput {
  /** The page as read at click time, synchronously, while the selection was live. */
  raw: RawFocal;
  range: Range;
  selectionText: string;
  /** Read in the same tick as `raw`. */
  conversationId: string | null;
  /** Where the popup opens (v12 Task 8): the anchor read at the click, and how to read it again. */
  anchor: PopupAnchorSource;
  /** The popup's look, read at click time (v12, theme.ts). */
  theme: ThemeName;
}

export interface ExplainSession {
  /** Closes this session's popup and cancels its call; does nothing once the session is closed. */
  close(): void;
}

export function startExplainSession(deps: SessionDeps, input: SessionInput): ExplainSession {
  const { popup } = deps;
  const state: { closed: boolean; call: ExplainCall | null } = { closed: false, call: null };
  // One thread state per popup; startRequest is set once the prompt is prepared.
  let thread = initialThreadState();
  let startRequest: ((send: ThreadSend) => void) | null = null;
  /** The follow-up being sent is a Try again of a failed one (the box is cleared only if it still holds it). */
  let retryingQuestion = false;
  const extensionAlive = deps.extensionAlive ?? (() => true);
  const online = deps.online ?? browserOnline;

  let chatPoll: ReturnType<typeof setInterval> | null = null;
  const finish = (): void => {
    state.closed = true;
    state.call?.cancel();
    // Every close path comes through here (the reader's close, an Escape, following's close, a switch).
    if (chatPoll !== null) clearInterval(chatPoll);
    chatPoll = null;
  };

  /**
   * Anything thrown here (settings, prepare, connect, Open settings) as a failure. With the extension
   * context gone, whatever it threw (often a TypeError: `browser.storage` or `browser.runtime` is
   * undefined in an orphaned script) is the reload, not something Try again could fix (fix 1).
   */
  const thrownFailure = (error: unknown): ExplainFailure => {
    const failure = describeFailure(error, online());
    return extensionAlive() ? failure : { ...failure, kind: 'extension-updated', quotaScope: null };
  };

  /** A dropped connection is the extension's reload when its context is gone with it. */
  const withContext = (failure: ExplainFailure): ExplainFailure =>
    failure.kind === 'connection-lost' && !extensionAlive() ? { ...failure, kind: 'extension-updated' } : failure;

  /** Open settings goes through the background; if the extension is gone by then, the banner says so. */
  const openSettings = (where: BannerPlace): void => {
    deps.openSettings().catch((error: unknown) => {
      const failure = withContext(thrownFailure(error));
      console.warn(`[gloss-ai] could not open the settings (${failure.kind}):`, failure.detail);
      if (state.closed || failure.kind !== 'extension-updated') return;
      popup.showErrorBanner(errorCopy('extension-updated', null).sentence, null, where);
    });
  };

  /**
   * The banner for a failure at `where`: its sentence, and its button where one can work. `retry` is
   * what Try again does there (Batch A fix round 2, I1: every place offers it for a kind whose copy
   * says retry, `cut-short` included): the first explanation sends again; a Simplify is pressed again
   * at the same level; a follow-up re-asks the same question. One call per press: the banner goes first.
   */
  const showBanner = (failure: ExplainFailure, where: BannerPlace, retry: () => void): void => {
    const copy = errorCopy(failure.kind, failure.quotaScope);
    let action: BannerAction | null = null;
    // Open settings needs the background: never offered once the extension context is gone.
    if (copy.action === 'open-settings' && extensionAlive()) {
      action = { label: ACTION_LABELS['open-settings'], run: () => openSettings(where) };
    } else if (copy.action === 'retry') {
      let pressed = false;
      action = {
        label: ACTION_LABELS.retry,
        run: () => {
          if (pressed || state.closed) return;
          pressed = true;
          retry();
        },
      };
    }
    popup.showErrorBanner(copy.sentence, action, where);
  };

  /** Try again on the first explanation: beginRetry (in dispatch) takes the banner away. */
  const retryFirst = (): void => dispatch({ type: 'retry' });

  /** The first explanation could not be made (prepare, or its call, failed). */
  const showFirstFailure = (failure: ExplainFailure): void => {
    if (failure.kind === 'no-key') popup.showFirstRun(() => openSettings('top'), FIRST_RUN.keyUrl);
    else showBanner(failure, 'top', retryFirst);
  };

  // How a failed call shows itself depends on what it was. The detail goes to the tab console.
  const showFailure = (send: ThreadSend, raw: ExplainFailure): void => {
    const failure = withContext(raw);
    console.warn(`[gloss-ai] the explanation failed (${failure.kind}):`, failure.detail);
    if (send.kind === 'follow-up' && !send.regenerate) {
      const question = send.input.question;
      popup.failFollowUp(question);
      // Re-asks the same question, whatever the box now holds (a draft there is left alone).
      showBanner(failure, 'thread-end', () => {
        popup.clearBanner();
        retryingQuestion = true;
        try {
          dispatch({ type: 'ask', question });
        } finally {
          retryingQuestion = false;
        }
      });
    } else if (send.kind === 'explanation' && send.level === 0) {
      showFirstFailure(failure);
    } else {
      popup.failRegenerate();
      // The level did not advance, so a press is the same level again.
      showBanner(failure, 'above-answer', () => {
        popup.clearBanner();
        dispatch({ type: 'press' });
      });
    }
  };

  const dispatch = (event: ThreadEvent): void => {
    if (state.closed) return;
    const result = threadReduce(thread, event);
    thread = result.state;
    // Try again: the banner goes and the loading lines come back before anything is sent or read.
    if (event.type === 'retry' && result.send) popup.beginRetry();
    popup.setSimplerButton(simplerButtonView(thread));
    popup.setComposer(thread);
    const send = result.send;
    if (!send) return;
    if (!startRequest) {
      // Preparing failed before: Try again prepares again, then makes its one call.
      if (event.type === 'retry') runLogged(send.request);
      return;
    }
    try {
      startRequest(send);
    } catch (error) {
      // e.g. the extension was reloaded under this tab: connect() throws, and the press must not hang.
      showFailure(send, thrownFailure(error));
      dispatch({ type: 'error', request: send.request });
    }
  };

  popup.open(
    input.anchor,
    {
      onClose: finish,
      onSimpler: () => dispatch({ type: 'press' }),
      onAsk: (question) => dispatch({ type: 'ask', question }),
    },
    { theme: input.theme, quote: input.selectionText },
  );
  popup.setSimplerButton(simplerButtonView(thread));
  popup.setComposer(thread);

  // Task 11 (D4 A): a switch to another chat closes the popup, whatever its state, through the normal
  // close (the call is cancelled, listeners and timers go). The log line carries no ids or text.
  const readChatId = deps.currentConversationId;
  if (readChatId) {
    let warned = false;
    chatPoll = setInterval(() => {
      if (state.closed) return;
      let current: string | null = null;
      try {
        current = readChatId();
      } catch (error) {
        // No id this tick, so no switch; said once per popup.
        if (!warned) {
          warned = true;
          console.warn('[gloss-ai] could not read the chat id to watch for a chat switch:', error);
        }
      }
      if (!isChatSwitch(input.conversationId, current)) return;
      console.info('[gloss-ai] the chat changed: the popup was closed.');
      popup.close();
    }, CHAT_SWITCH_POLL_MS);
  }

  /** Reads the settings, prepares the prompt and sends the first explanation as `request`. */
  async function run(request: number): Promise<void> {
    // Until the first call is started, a failure is our own preparation's, not the Gemini API's
    // (batch A fix, item 6): it says so, unless the extension itself is gone (extension-updated wins).
    let calling = false;
    try {
      const settings = await deps.getSettings();
      if (state.closed) return;
      if (!cleanApiKey(settings.apiKey)) {
        // No key (or only spaces): the first-run card. Nothing is read from the index or sent.
        popup.showFirstRun(() => openSettings('top'), FIRST_RUN.keyUrl);
        dispatch({ type: 'error', request });
        return;
      }
      const focal = finalizeFocal(input.raw, resolveRecentCount(settings.recentMessageCount));
      const prepared = await deps.prepare(input.conversationId, focal, settings);
      if (state.closed) return; // popup was closed while retrieval ran — send nothing

      const clickReport = prepared.assembled.report;
      popup.setFooter(footerLine(clickReport, prepared.coverage, null));

      startRequest = (send) => {
        // Always built from the level-0 prompt of this click, never from the page or the index again.
        const assembled =
          send.kind === 'explanation'
            ? promptAtLevel(prepared.assembled, send.level)
            : followUpPrompt(prepared.assembled, send.input, send.level);
        if (send.kind === 'follow-up' && !send.regenerate) popup.beginFollowUp(send.input.question, { retry: retryingQuestion });
        else if (send.level > 0) popup.beginRegenerate(SIMPLICITY_LEVELS[send.level]!.badge);

        state.call?.cancel(); // the previous call has finished; nothing more may arrive from it
        state.call = startExplainCall(deps.connect, assembled.prompt, {
          onChunk: (text) => popup.appendChunk(text),
          onDone: (text) => {
            popup.markDone();
            // The line describes the answer now at the bottom: its prompt may have left follow-ups out.
            popup.setFooter(footerLine(clickReport, prepared.coverage, assembled.report.thread));
            dispatch({ type: 'done', request: send.request, text });
          },
          onError: (failure) => {
            showFailure(send, failure);
            dispatch({ type: 'error', request: send.request });
          },
        });
        // M5: recorded only once the call has connected, i.e. connect() returned a port and the
        // request was posted on it (startExplainCall did not throw). A call that then fails at the
        // Gemini API was still sent, so it stays recorded; one whose connect threw never was.
        // Debug only: the call is already running, so a recorder that throws must not fail it.
        try {
          deps.record(
            { ...prepared, assembled },
            settings.debugEnabled ? `prompt sent to the Gemini API${describeSend(send)}:` : null,
          );
        } catch (error) {
          console.warn('[gloss-ai] could not record the prompt for __glossLastPrompt():', error);
        }
      };
      calling = true;
      startRequest({ kind: 'explanation', level: 0, request });
    } catch (error) {
      if (state.closed) return;
      const failure = thrownFailure(error);
      const local = !calling && failure.kind !== 'extension-updated';
      showFailure({ kind: 'explanation', level: 0, request }, local ? { ...failure, kind: 'prepare-failed', quotaScope: null } : failure);
      dispatch({ type: 'error', request });
    }
  }

  function runLogged(request: number): void {
    run(request).catch((error: unknown) => {
      // Only reachable if the popup itself throws while showing a failure.
      console.warn('[gloss-ai] could not start an explanation:', error);
    });
  }

  runLogged(0);

  return {
    close() {
      if (state.closed) return;
      finish();
      popup.close();
    },
  };
}
