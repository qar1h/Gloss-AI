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

import type { PreparedExplain } from '@/context/gather';
import { finalizeFocal } from '@/context/focal';
import { SIMPLICITY_LEVELS } from '@/context/levels';
import { resolveRecentCount } from '@/context/limits';
import { promptAtLevel } from '@/context/simplicity';
import { followUpPrompt } from '@/context/thread';
import type { FocalInput, RawFocal } from '@/context/types';
import type { Settings } from '@/options/storage';
import { startExplainCall, type CallPort, type ExplainCall } from './explainCall';
import {
  composerView,
  describeSend,
  initialThreadState,
  simplerButtonView,
  threadReduce,
  type ThreadEvent,
  type ThreadSend,
} from './threadState';
import { footerLine } from './ui/footerLine';
import type { PopupHandle } from './ui/popup';
import type { ThemeName } from './ui/theme';

export interface SessionDeps {
  popup: PopupHandle;
  /** A Port to the background for one call. May throw (the extension was reloaded under this tab). */
  connect: () => CallPort;
  getSettings: () => Promise<Settings>;
  prepare: (conversationId: string | null, focal: FocalInput, settings: Settings) => Promise<PreparedExplain>;
  /** Keeps a sent prompt for __glossLastPrompt(); with a label (the debug toggle on) it also prints it. */
  record: (prepared: PreparedExplain, label: string | null) => void;
  now: () => number;
}

export interface SessionInput {
  /** The page as read at click time, synchronously, while the selection was live. */
  raw: RawFocal;
  range: Range;
  selectionText: string;
  /** Read in the same tick as `raw`. */
  conversationId: string | null;
  /** Where the popup opens: the selection's rect as last reported. */
  anchorRect: DOMRect;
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

  const finish = (): void => {
    state.closed = true;
    state.call?.cancel();
  };

  // How a failed call shows itself depends on what it was.
  const showFailure = (send: ThreadSend, message: string): void => {
    if (send.kind === 'follow-up' && !send.regenerate) popup.failFollowUp(message, send.input.question);
    else if (send.kind === 'explanation' && send.level === 0) popup.showError(message);
    else popup.failRegenerate(message);
  };

  const dispatch = (event: ThreadEvent): void => {
    if (state.closed) return;
    const result = threadReduce(thread, event);
    thread = result.state;
    popup.setSimplerButton(simplerButtonView(thread));
    popup.setComposer(composerView(thread));
    const send = result.send;
    if (!send || !startRequest) return;
    try {
      startRequest(send);
    } catch (error) {
      // e.g. the extension was reloaded under this tab: connect() throws, and the press must not hang.
      showFailure(send, error instanceof Error ? error.message : String(error));
      dispatch({ type: 'error', request: send.request });
    }
  };

  popup.open(
    input.anchorRect,
    {
      onClose: finish,
      onSimpler: () => dispatch({ type: 'press' }),
      onAsk: (question) => dispatch({ type: 'ask', question }),
    },
    { theme: input.theme, quote: input.selectionText },
  );
  popup.setSimplerButton(simplerButtonView(thread));
  popup.setComposer(composerView(thread));

  async function run(): Promise<void> {
    try {
      const settings = await deps.getSettings();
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
        if (send.kind === 'follow-up' && !send.regenerate) popup.beginFollowUp(send.input.question);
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
          onError: (message) => {
            showFailure(send, message);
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
      startRequest({ kind: 'explanation', level: 0, request: 0 });
    } catch (error) {
      if (state.closed) return;
      const message = error instanceof Error ? error.message : String(error);
      popup.showError(`Could not prepare the explanation: ${message}`);
      dispatch({ type: 'error', request: 0 });
    }
  }

  run().catch((error: unknown) => {
    // Only reachable if the popup itself throws while showing a failure.
    console.warn('[gloss-ai] could not start an explanation:', error);
  });

  return {
    close() {
      if (state.closed) return;
      finish();
      popup.close();
    },
  };
}
