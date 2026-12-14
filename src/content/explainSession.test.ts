// One Explain click's session, driven with fakes: a popup that records its calls in order, ports
// the test answers by hand, settings and a prepare step that resolve when the test says so. The
// prompts themselves are real (assemblePrompt, promptAtLevel, followUpPrompt), so what a call
// sends can be read back. This is the harness the v10 notes asked for (M9): which failure path a
// call takes, the order of the popup's begin* calls, and markDone before the thread advances.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExplainToBackground } from '@/messaging/types';
import type { Settings } from '@/options/storage';
import type { PreparedExplain } from '@/context/gather';
import { assemblePrompt } from '@/context/assemble';
import { SIMPLICITY_LEVELS } from '@/context/levels';
import type { FocalInput, RawFocal } from '@/context/types';
import type { CallPort } from './explainCall';
import type { PopupHandle, PopupHandlers } from './ui/popup';
import { startExplainSession, type ExplainSession, type SessionDeps } from './explainSession';
import { composerView } from './threadState';

/** Everything the session did, in order, across the popup, the ports and the recorder. */
let log: string[];
/** The view each popup.open was given. */
let openedViews: { theme: string; quote: string }[];
/** Every footer line the session set (the log keeps its full text as `note:`, today's note). */
let footers: { short: string; full: string; more?: number }[];

class FakePort implements CallPort {
  posted: ExplainToBackground[] = [];
  private messageListeners: ((message: unknown) => void)[] = [];
  private disconnectListeners: (() => void)[] = [];
  postMessage(message: ExplainToBackground): void {
    this.posted.push(message);
  }
  disconnect(): void {}
  onMessage = { addListener: (listener: (message: unknown) => void) => void this.messageListeners.push(listener) };
  onDisconnect = { addListener: (listener: () => void) => void this.disconnectListeners.push(listener) };

  get prompt(): string {
    return this.posted[0]!.prompt;
  }
  private emit(message: Record<string, unknown>): void {
    for (const listener of this.messageListeners) listener({ requestId: this.posted[0]!.requestId, ...message });
  }
  answer(text: string): void {
    this.emit({ type: 'explain-chunk', text });
    this.emit({ type: 'explain-done' });
  }
  fail(message: string): void {
    this.emit({ type: 'explain-error', message });
  }
}

function fakePopup() {
  let handlers: PopupHandlers | null = null;
  /** Like the real popup's flag: a follow-up was sent from this popup, so its box stays. */
  let sentAny = false;
  const popup: PopupHandle = {
    open: (_rect, next, view) => {
      handlers = next;
      sentAny = false;
      log.push('open');
      openedViews.push(view);
    },
    appendChunk: (text) => void log.push(`appendChunk:${text}`),
    markDone: () => void log.push('markDone'),
    showError: (message) => void log.push(`showError:${message}`),
    setSimplerButton: (view) => void log.push(`simpler:${view.visible ? 'shown' : 'hidden'},${view.enabled ? 'enabled' : 'disabled'}`),
    // What the footer shows in a popup whose box was not opened from its button.
    setComposer: (thread) => {
      const view = composerView(thread, { boxOpened: false, sentAny });
      log.push(`composer:${view.mode},${view.canSend ? 'can-send' : 'wait'}`);
    },
    beginRegenerate: (title) => void log.push(`beginRegenerate:${title}`),
    failRegenerate: (message) => void log.push(`failRegenerate:${message}`),
    beginFollowUp: (question) => {
      sentAny = true;
      log.push(`beginFollowUp:${question}`);
    },
    failFollowUp: (message, question) => void log.push(`failFollowUp:${message}|${question}`),
    setFooter: (line) => {
      footers.push(line);
      log.push(`note:${line.full}`);
    },
    setLevelBadge: (text) => void log.push(`badge:${text}`),
    hostElement: () => null,
    isOpen: () => handlers !== null,
    // Like the real popup: closing runs the open session's onClose once.
    close: () => {
      log.push('close');
      const callback = handlers?.onClose;
      handlers = null;
      callback?.();
    },
  };
  return {
    popup,
    simpler: () => handlers!.onSimpler!(),
    ask: (question: string) => handlers!.onAsk!(question),
  };
}

const SETTINGS: Settings = {
  apiKey: 'key',
  modelId: 'model',
  debugEnabled: false,
  retrievalK: 8,
  promptBudgetTokens: 6000,
  fullChatThresholdTokens: 6000,
  recentMessageCount: 2,
  theme: 'auto',
};

const RAW: RawFocal = {
  highlight: 'pool_pre_ping',
  paragraph: 'Set pool_pre_ping to test connections before use.',
  source: { id: '12', role: 'assistant', text: 'Intro. Set pool_pre_ping to test connections before use. Outro.' },
  question: { id: '11', role: 'user', text: 'How do I keep connections healthy?' },
  questionStatus: 'found',
  preceding: [{ id: '11', role: 'user', text: 'How do I keep connections healthy?' }],
  precedingEndsAtGap: false,
};

function prepared(focal: FocalInput): PreparedExplain {
  const assembled = assemblePrompt(
    { focal, mode: 'full', modeReason: 'test', others: [], ranked: null, excludedMessageIds: [focal.source.id], excludedChunkCount: 0 },
    { budgetTokens: 6000, thresholdTokens: 6000, maxChunks: 8 },
  );
  return { assembled, coverage: { indexedMessages: 3, totalMessages: null } };
}

interface Harness {
  session: ExplainSession;
  ports: FakePort[];
  recorded: { prepared: PreparedExplain; label: string | null }[];
  popup: ReturnType<typeof fakePopup>;
  prepareCalls: { conversationId: string | null; focal: FocalInput }[];
  /** Resolves the prepare step, when started with `holdPrepare`. */
  releasePrepare: () => void;
  /** connect() throws for the call with this index (0 = the first explanation). */
  throwOnConnect: Set<number>;
}

function start(options: { holdPrepare?: boolean; settings?: Partial<Settings>; theme?: 'light' | 'dark' } = {}): Harness {
  const popup = fakePopup();
  const ports: FakePort[] = [];
  const recorded: Harness['recorded'] = [];
  const prepareCalls: Harness['prepareCalls'] = [];
  const throwOnConnect = new Set<number>();
  let release: () => void = () => undefined;
  const gate = options.holdPrepare ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
  let connects = 0;
  const deps: SessionDeps = {
    popup: popup.popup,
    connect: () => {
      const index = connects++;
      log.push('connect');
      if (throwOnConnect.has(index)) throw new Error('Extension context invalidated.');
      const port = new FakePort();
      ports.push(port);
      return port;
    },
    getSettings: async () => ({ ...SETTINGS, ...options.settings }),
    prepare: async (conversationId, focal) => {
      prepareCalls.push({ conversationId, focal });
      log.push('prepare');
      await gate;
      return prepared(focal);
    },
    record: (p, label) => {
      recorded.push({ prepared: p, label });
      log.push(`record:${label ?? 'no label'}`);
    },
    now: () => 0,
  };
  const session = startExplainSession(deps, {
    raw: RAW,
    range: {} as Range,
    selectionText: 'pool_pre_ping',
    conversationId: 'chat-1',
    anchorRect: { top: 10, bottom: 20, left: 10, right: 50, width: 40, height: 10 } as DOMRect,
    theme: options.theme ?? 'light',
  });
  return { session, ports, recorded, popup, prepareCalls, releasePrepare: () => release(), throwOnConnect };
}

/** Lets the session's awaits (settings, prepare) run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** The log from the last entry matching `from` on. */
function after(from: string): string[] {
  return log.slice(log.lastIndexOf(from));
}

const lastSimpler = () => log.filter((line) => line.startsWith('simpler:')).at(-1);
const lastComposer = () => log.filter((line) => line.startsWith('composer:')).at(-1);

let harness: Harness | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  log = [];
  openedViews = [];
  footers = [];
  harness = null;
});

afterEach(() => {
  harness?.session.close(); // cancels any call still open, and its idle timer
  vi.useRealTimers();
});

describe('startExplainSession', () => {
  it('opens the popup, prepares with the click-time chat id, and sends the level-0 prompt', async () => {
    harness = start();
    expect(log.slice(0, 3)).toEqual(['open', 'simpler:shown,disabled', 'composer:hidden,wait']);
    await flush();
    expect(harness.prepareCalls).toHaveLength(1);
    expect(harness.prepareCalls[0]!.conversationId).toBe('chat-1');
    // finalizeFocal applied the nearby-message count: the question is one of the 2, not sent twice.
    expect(harness.prepareCalls[0]!.focal.recent).toEqual([]);
    expect(harness.prepareCalls[0]!.focal.nearby).toEqual({ asked: 2, questionTookSlot: true });
    expect(harness.ports).toHaveLength(1);
    expect(harness.ports[0]!.prompt).toBe(prepared(harness.prepareCalls[0]!.focal).assembled.prompt);
    expect(log).toContain('note:Whole indexed chat included · 3 messages indexed');
  });

  it('opens the popup in the theme read at click time (v12)', () => {
    harness = start({ theme: 'dark' });
    expect(openedViews.map((v) => v.theme)).toEqual(['dark']);
  });

  it('opens with the selection as the quote, and sets the footer line from the prepared prompt (v12)', async () => {
    harness = start();
    expect(openedViews.map((v) => v.quote)).toEqual(['pool_pre_ping']);
    await flush();
    expect(footers).toEqual([{ short: 'Whole chat · 3 messages indexed', full: 'Whole indexed chat included · 3 messages indexed', more: 0 }]);
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    expect(footers).toHaveLength(2);
    expect(footers[1]).toEqual(footers[0]);
  });

  it('streams chunks into the popup', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('It pings first.');
    expect(log).toContain('appendChunk:It pings first.');
  });

  it('a level-0 failure shows the error and leaves Simplify hidden', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('quota exceeded');
    expect(after('showError:quota exceeded')).toEqual(['showError:quota exceeded', 'simpler:hidden,disabled', 'composer:hidden,wait']);
    expect(log).not.toContain('markDone');
    expect(log.some((line) => line.startsWith('failRegenerate') || line.startsWith('failFollowUp'))).toBe(false);
  });

  it('a prepare failure shows it as such and leaves Simplify hidden', async () => {
    const popup = fakePopup();
    const session = startExplainSession(
      {
        popup: popup.popup,
        connect: () => {
          throw new Error('not expected');
        },
        getSettings: async () => SETTINGS,
        prepare: async () => {
          throw new Error('index unreadable');
        },
        record: () => log.push('record'),
        now: () => 0,
      },
      { raw: RAW, range: {} as Range, selectionText: 'x', conversationId: null, anchorRect: {} as DOMRect, theme: 'light' },
    );
    await flush();
    expect(after('showError:Could not prepare the explanation: index unreadable')).toEqual([
      'showError:Could not prepare the explanation: index unreadable',
      'simpler:hidden,disabled',
      'composer:hidden,wait',
    ]);
    expect(log).not.toContain('record');
    session.close();
  });

  it('markDone runs before the thread advances', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('It pings first.');
    // The answer is finished in the popup, its note set, and only then Simplify and Send come alive.
    expect(after('appendChunk:It pings first.')).toEqual([
      'appendChunk:It pings first.',
      'markDone',
      'note:Whole indexed chat included · 3 messages indexed',
      'simpler:shown,enabled',
      'composer:button,can-send',
    ]);
  });

  it('a follow-up shows its question before its call is sent, and quotes the finished explanation', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.ask('  why does it matter?  ');
    expect(after('simpler:shown,disabled')).toEqual([
      'simpler:shown,disabled',
      'composer:box,wait',
      'beginFollowUp:why does it matter?',
      'connect',
      'record:no label',
    ]);
    expect(harness.ports[1]!.prompt).toContain('EXPLANATION-TEXT');
    expect(harness.ports[1]!.prompt).toContain('why does it matter?');
  });

  it('a failed follow-up puts its question back and removes the turn', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.ask('first question?');
    harness.ports[1]!.fail('server error');
    expect(after('failFollowUp:server error|first question?')).toEqual([
      'failFollowUp:server error|first question?',
      'simpler:shown,enabled',
      'composer:box,can-send',
    ]);
    // The failed turn is not in the thread: the next follow-up's prompt does not quote it.
    harness.popup.ask('second question?');
    expect(harness.ports[2]!.prompt).toContain('second question?');
    expect(harness.ports[2]!.prompt).not.toContain('first question?');
  });

  it('a failed Simplify restores the old answer', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('OLD-ANSWER');
    harness.popup.simpler();
    const label = SIMPLICITY_LEVELS[1]!.badge; // v12: the header shows the level as a badge
    expect(log).toContain(`beginRegenerate:${label}`);
    expect(log.indexOf(`beginRegenerate:${label}`)).toBeLessThan(log.lastIndexOf('connect'));
    harness.ports[1]!.fail('quota exceeded');
    expect(after('failRegenerate:quota exceeded')).toEqual([
      'failRegenerate:quota exceeded',
      'simpler:shown,enabled',
      'composer:button,can-send',
    ]);
    // The level did not advance: a press retries level 1, and a follow-up still quotes the old answer.
    harness.popup.simpler();
    expect(log.filter((line) => line === `beginRegenerate:${label}`)).toHaveLength(2);
    expect(harness.ports[2]!.prompt).toBe(harness.ports[1]!.prompt);
    harness.ports[2]!.fail('again');
    harness.popup.ask('and then?');
    expect(harness.ports[3]!.prompt).toContain('OLD-ANSWER');
  });

  it('a failed Simplify on a follow-up restores it too (not the follow-up failure path)', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.ask('why?');
    harness.ports[1]!.answer('FOLLOW-UP-ANSWER');
    harness.popup.simpler();
    harness.ports[2]!.fail('quota exceeded');
    expect(log).toContain('failRegenerate:quota exceeded');
    expect(log.some((line) => line.startsWith('failFollowUp'))).toBe(false);
  });

  it('closing mid-prepare sends nothing', async () => {
    harness = start({ holdPrepare: true });
    await flush();
    expect(log).toContain('prepare');
    harness.session.close();
    harness.releasePrepare();
    await flush();
    expect(log).not.toContain('connect');
    expect(harness.recorded).toHaveLength(0);
    expect(log.some((line) => line.startsWith('note:'))).toBe(false);
  });

  it('closing the popup itself mid-prepare sends nothing either', async () => {
    harness = start({ holdPrepare: true });
    await flush();
    harness.popup.popup.close(); // the × or an outside click
    harness.releasePrepare();
    await flush();
    expect(log).not.toContain('connect');
    expect(harness.recorded).toHaveLength(0);
  });

  it('close() closes the popup once, and cancels the call in flight', async () => {
    harness = start();
    await flush();
    harness.session.close();
    harness.session.close();
    expect(log.filter((line) => line === 'close')).toHaveLength(1);
    harness.ports[0]!.answer('late');
    expect(log).not.toContain('appendChunk:late');
  });

  it('the prompt is recorded only after the call connected', async () => {
    harness = start();
    harness.throwOnConnect.add(0);
    await flush();
    // connect() threw: nothing was sent, so nothing is recorded, and the click shows why.
    expect(harness.recorded).toHaveLength(0);
    expect(log).toContain('showError:Could not prepare the explanation: Extension context invalidated.');
  });

  it('a connected call is recorded right after it connects, with what it sent', async () => {
    harness = start();
    harness.throwOnConnect.add(1);
    await flush();
    expect(log.slice(log.indexOf('connect'), log.indexOf('connect') + 2)).toEqual(['connect', 'record:no label']);
    expect(harness.recorded[0]!.prepared.assembled.prompt).toBe(harness.ports[0]!.prompt);
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    // A follow-up whose connect throws fails as a follow-up and is not recorded.
    harness.popup.ask('why?');
    expect(log).toContain('failFollowUp:Extension context invalidated.|why?');
    expect(harness.recorded).toHaveLength(1);
  });

  it('with the debug toggle on, the record carries a label naming the call', async () => {
    harness = start({ settings: { debugEnabled: true } });
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.simpler();
    harness.ports[1]!.answer('SIMPLER');
    harness.popup.ask('why?');
    expect(harness.recorded.map((r) => r.label)).toEqual([
      'prompt sent to the Gemini API:',
      'prompt sent to the Gemini API (Simpler, level 1 of 3):',
      'prompt sent to the Gemini API (follow-up 1, level 1 of 3):',
    ]);
    expect(harness.recorded[1]!.prepared.assembled.report.simplicityLevel).toBe(1);
  });

  it('a recorder that throws does not fail the call it records', async () => {
    const popup = fakePopup();
    const ports: FakePort[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const session = startExplainSession(
      {
        popup: popup.popup,
        connect: () => {
          const port = new FakePort();
          ports.push(port);
          return port;
        },
        getSettings: async () => SETTINGS,
        prepare: async (_id, focal) => prepared(focal),
        record: () => {
          throw new Error('console gone');
        },
        now: () => 0,
      },
      { raw: RAW, range: {} as Range, selectionText: 'x', conversationId: null, anchorRect: {} as DOMRect, theme: 'light' },
    );
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(log.some((line) => line.startsWith('showError'))).toBe(false);
    ports[0]!.answer('EXPLANATION-TEXT');
    expect(log).toContain('markDone');
    warn.mockRestore();
    session.close();
  });

  it('a late message from a finished call changes nothing', async () => {
    harness = start();
    await flush();
    const first = harness.ports[0]!;
    first.answer('EXPLANATION-TEXT');
    harness.popup.ask('why?');
    const before = log.length;
    first.fail('late');
    expect(log.length).toBe(before);
  });
});
