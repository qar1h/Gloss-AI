// One Explain click's session, driven with fakes: a popup that records its calls in order, ports
// the test answers by hand, settings and a prepare step that resolve when the test says so. The
// prompts themselves are real (assemblePrompt, promptAtLevel, followUpPrompt), so what a call
// sends can be read back. This is the harness the v10 notes asked for (M9): which failure path a
// call takes, the order of the popup's begin* calls, and markDone before the thread advances.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { ExplainToBackground } from '@/messaging/types';
import { classifyHttpError, type GeminiErrorKind, type QuotaScope } from '@/llm/geminiErrors';
import type { Settings } from '@/options/storage';
import type { PreparedExplain } from '@/context/gather';
import { assemblePrompt } from '@/context/assemble';
import { SIMPLICITY_LEVELS } from '@/context/levels';
import type { FocalInput, RawFocal } from '@/context/types';
import type { CallPort } from './explainCall';
import type { BannerAction, PopupAnchorSource, PopupHandle, PopupHandlers } from './ui/popup';
import { startExplainSession, type ExplainSession, type SessionDeps } from './explainSession';
import { composerView } from './threadState';

const ANCHOR_RECT = { top: 10, bottom: 20, left: 10, right: 50 };
/** The click-time anchor (Task 8): read at the click, and read again on a resize or zoom. */
const ANCHOR: PopupAnchorSource = {
  anchor: { rect: ANCHOR_RECT, lastLine: ANCHOR_RECT, message: null },
  reread: () => null,
};

/** Everything the session did, in order, across the popup, the ports and the recorder. */
let log: string[];
/** The view each popup.open was given. */
let openedViews: { theme: string; quote: string }[];
/** Where each popup.open was told to open (v12 Task 8). */
let openedAnchors: PopupAnchorSource[];
/** Every footer line the session set (the log keeps its full text as `note:`, today's note). */
let footers: { short: string; full: string; more?: number }[];
/** The button of the banner shown last (null: none), and the first-run card's Open settings. */
let lastBannerAction: BannerAction | null;
let firstRunOpenSettings: (() => void) | null;
/** Every string the session handed the popup to show (sentences, labels, questions, notes). */
let shownText: string[];
let warn: MockInstance;

class FakePort implements CallPort {
  posted: ExplainToBackground[] = [];
  private messageListeners: ((message: unknown) => void)[] = [];
  private disconnectListeners: (() => void)[] = [];
  postMessage(message: ExplainToBackground): void {
    this.posted.push(message);
  }
  disconnected = false;
  disconnect(): void {
    this.disconnected = true;
  }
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
  /** One chunk, with no done after it (an answer still streaming, or one about to be cut). */
  chunk(text: string): void {
    this.emit({ type: 'explain-chunk', text });
  }
  /** A background error, as handleExplain.ts sends it. */
  fail(kind: GeminiErrorKind, detail = 'raw detail', quotaScope: QuotaScope = null): void {
    this.emit({ type: 'explain-error', kind, quotaScope, detail });
  }
  /** The background end closing (worker stopped, extension reloaded). */
  drop(): void {
    for (const listener of this.disconnectListeners) listener();
  }
}

function fakePopup() {
  let handlers: PopupHandlers | null = null;
  /** Like the real popup's flag: a follow-up was sent from this popup, so its box stays. */
  let sentAny = false;
  const popup: PopupHandle = {
    open: (anchor, next, view) => {
      // Like the real popup: opening over an open one closes it properly first (its onClose runs).
      if (handlers) popup.close();
      openedAnchors.push(anchor);
      handlers = next;
      sentAny = false;
      log.push('open');
      openedViews.push(view);
    },
    appendChunk: (text) => void log.push(`appendChunk:${text}`),
    markDone: () => void log.push('markDone'),
    showErrorBanner: (sentence, action, where) => {
      lastBannerAction = action;
      shownText.push(sentence, action?.label ?? '');
      log.push(`banner:${where}:${sentence}|${action?.label ?? 'no button'}`);
    },
    showInfo: (sentence) => {
      shownText.push(sentence);
      log.push(`info:${sentence}`);
    },
    showFirstRun: (onOpenSettings, keyUrl) => {
      firstRunOpenSettings = onOpenSettings;
      log.push(`firstRun:${keyUrl}`);
    },
    beginRetry: () => void log.push('beginRetry'),
    setSimplerButton: (view) => void log.push(`simpler:${view.visible ? 'shown' : 'hidden'},${view.enabled ? 'enabled' : 'disabled'}`),
    // What the footer shows in a popup whose box was not opened from its button.
    setComposer: (thread) => {
      const view = composerView(thread, { boxOpened: false, sentAny });
      log.push(`composer:${view.mode},${view.canSend ? 'can-send' : 'wait'}`);
    },
    beginRegenerate: (title) => void log.push(`beginRegenerate:${title}`),
    failRegenerate: () => void log.push('failRegenerate'),
    beginFollowUp: (question, options) => {
      sentAny = true;
      log.push(`beginFollowUp:${question}${options?.retry ? ' (retry)' : ''}`);
    },
    clearBanner: () => void log.push('clearBanner'),
    failFollowUp: (question) => {
      shownText.push(question);
      log.push(`failFollowUp:${question}`);
    },
    setFooter: (line) => {
      footers.push(line);
      shownText.push(line.short, line.full);
      log.push(`note:${line.full}`);
    },
    setLevelBadge: (text) => void log.push(`badge:${text}`),
    hostElement: () => null,
    isMoved: () => false,
    onMoved: () => () => undefined,
    snapBack: () => undefined,
    // Like the real popup: following's close is the normal close (Task 10).
    reposition: (action) => {
      log.push(`reposition:${action.kind}`);
      if (action.kind === 'close') popup.close();
    },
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
  /** How often Open settings asked the background. */
  openSettingsCalls: () => number;
  /** The extension's context: false after a reload under this tab. */
  setAlive: (alive: boolean) => void;
}

interface StartOptions {
  holdPrepare?: boolean;
  settings?: Partial<Settings>;
  theme?: 'light' | 'dark';
  /** getSettings, prepare or openSettings throws this (once each, unless `always`). */
  settingsThrows?: Error;
  prepareThrows?: Error;
  prepareThrowsAlways?: boolean;
  openSettingsThrows?: Error;
  /** The extension context at the start (default alive), and what the browser says about the network. */
  alive?: boolean;
  online?: boolean;
  /** The chat the page shows now (Task 11); the click was in 'chat-1'. Absent: the session is given no way to ask. */
  currentId?: () => string | null;
  /** The chat id read at the click (default 'chat-1'). */
  clickId?: string | null;
}

function start(options: StartOptions = {}): Harness {
  const popup = fakePopup();
  const ports: FakePort[] = [];
  const recorded: Harness['recorded'] = [];
  const prepareCalls: Harness['prepareCalls'] = [];
  const throwOnConnect = new Set<number>();
  let release: () => void = () => undefined;
  const gate = options.holdPrepare ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
  let connects = 0;
  let openSettingsCalls = 0;
  let alive = options.alive ?? true;
  let settingsThrows = options.settingsThrows;
  let prepareThrows = options.prepareThrows;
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
    getSettings: async () => {
      log.push('getSettings');
      const error = settingsThrows;
      settingsThrows = undefined;
      if (error) throw error;
      return { ...SETTINGS, ...options.settings };
    },
    prepare: async (conversationId, focal) => {
      prepareCalls.push({ conversationId, focal });
      log.push('prepare');
      await gate;
      const error = prepareThrows;
      if (!options.prepareThrowsAlways) prepareThrows = undefined;
      if (error) throw error;
      return prepared(focal);
    },
    openSettings: async () => {
      openSettingsCalls++;
      log.push('openSettings');
      if (options.openSettingsThrows) throw options.openSettingsThrows;
    },
    extensionAlive: () => alive,
    online: () => options.online ?? true,
    currentConversationId: options.currentId,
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
    conversationId: options.clickId === undefined ? 'chat-1' : options.clickId,
    anchor: ANCHOR,
    theme: options.theme ?? 'light',
  });
  return {
    session,
    ports,
    recorded,
    popup,
    prepareCalls,
    releasePrepare: () => release(),
    throwOnConnect,
    openSettingsCalls: () => openSettingsCalls,
    setAlive: (value) => void (alive = value),
  };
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
  openedAnchors = [];
  footers = [];
  shownText = [];
  lastBannerAction = null;
  firstRunOpenSettings = null;
  harness = null;
  // Failures are logged to the tab console ([gloss-ai]); kept out of the test output, and checked.
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  harness?.session.close(); // cancels any call still open, and its idle timer
  warn.mockRestore();
  vi.useRealTimers();
});

const TIMEOUT_SENTENCE = 'The Gemini API took too long to answer (a temporary problem). Try again.';
const SERVER_SENTENCE = 'The Gemini API had a temporary problem. Try again in a moment.';
const DROPPED_SENTENCE = 'The answer stopped early (a connection or temporary problem). Try again.';
const QUOTA_SENTENCE =
  "Too many requests to the Gemini API. Try again in a minute; if it keeps happening, today's free quota may be used up.";
const UPDATED_SENTENCE = 'Gloss-AI was updated. Reload this tab to keep using it.';
const UNKNOWN_SENTENCE = 'Something went wrong calling the Gemini API. Details are in the console.';
const PREPARE_SENTENCE = 'Something went wrong while preparing the explanation.';
const CUT_SENTENCE = 'The answer was cut short.';
const BAD_KEY_SENTENCE = 'The Gemini API rejected the key. Paste a fresh key from Google AI Studio in settings.';
const KEY_URL = 'https://aistudio.google.com/apikey';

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

  it('opens the popup where the click read the highlight, with its way to read it again (v12 Task 8)', () => {
    harness = start();
    expect(openedAnchors).toEqual([ANCHOR]);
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

  it('a level-0 failure shows its banner at the top with Try again, and leaves Simplify hidden', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('quota');
    const banner = `banner:top:${QUOTA_SENTENCE}|Try again`;
    expect(after(banner)).toEqual([banner, 'simpler:hidden,disabled', 'composer:hidden,wait']);
    expect(log).not.toContain('markDone');
    expect(log.some((line) => line.startsWith('failRegenerate') || line.startsWith('failFollowUp'))).toBe(false);
    // The detail went to the tab console, with the prefix.
    expect(warn).toHaveBeenCalledWith('[gloss-ai] the explanation failed (quota):', 'raw detail');
  });

  it('a prepare failure shows a banner, logs the error, and Try again prepares again (one call)', async () => {
    harness = start({ prepareThrows: new Error('index unreadable') });
    await flush();
    const banner = `banner:top:${PREPARE_SENTENCE}|Try again`;
    expect(after(banner)).toEqual([banner, 'simpler:hidden,disabled', 'composer:hidden,wait']);
    expect(log).not.toContain('connect');
    expect(log).not.toContain('record:no label');
    expect(shownText.join(' ')).not.toContain('index unreadable'); // the message is for the console
    expect(warn.mock.calls.some((call) => call[0] === '[gloss-ai] the explanation failed (prepare-failed):' && String(call[1]).includes('index unreadable'))).toBe(true);

    lastBannerAction!.run();
    expect(after('beginRetry').slice(0, 3)).toEqual(['beginRetry', 'simpler:shown,disabled', 'composer:hidden,wait']);
    await flush();
    expect(harness.prepareCalls).toHaveLength(2);
    expect(harness.ports).toHaveLength(1);
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    expect(lastSimpler()).toBe('simpler:shown,enabled');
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

  it('a failed follow-up puts its question back and removes the turn; its banner ends the thread, with Try again', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.ask('first question?');
    harness.ports[1]!.fail('timeout');
    expect(after('failFollowUp:first question?')).toEqual([
      'failFollowUp:first question?',
      `banner:thread-end:${TIMEOUT_SENTENCE}|Try again`,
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
    harness.ports[1]!.fail('quota');
    expect(after('failRegenerate')).toEqual([
      'failRegenerate',
      `banner:above-answer:${QUOTA_SENTENCE}|Try again`, // or by pressing Simplify
      'simpler:shown,enabled',
      'composer:button,can-send',
    ]);
    // The level did not advance: a press retries level 1, and a follow-up still quotes the old answer.
    harness.popup.simpler();
    expect(log.filter((line) => line === `beginRegenerate:${label}`)).toHaveLength(2);
    expect(harness.ports[2]!.prompt).toBe(harness.ports[1]!.prompt);
    harness.ports[2]!.fail('server');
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
    harness.ports[2]!.fail('quota');
    expect(log).toContain('failRegenerate');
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

  it('Task 10: a scroll that takes a fresh popup\'s highlight off screen closes it the normal way, and cancels its call', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.chunk('partial');
    harness.popup.popup.reposition({ kind: 'close' });
    expect(log.filter((line) => line === 'close')).toHaveLength(1);
    harness.ports[0]!.answer(' late');
    expect(log).not.toContain('appendChunk: late');
    expect(log).not.toContain('markDone');
    harness.session.close(); // already closed: nothing more
    expect(log.filter((line) => line === 'close')).toHaveLength(1);
  });

  it('the prompt is recorded only after the call connected', async () => {
    harness = start();
    harness.throwOnConnect.add(0);
    await flush();
    // connect() threw: nothing was sent, so nothing is recorded, and the click shows why.
    expect(harness.recorded).toHaveLength(0);
    expect(log).toContain(`banner:top:${UPDATED_SENTENCE}|no button`);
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
    expect(after('failFollowUp:why?').slice(0, 2)).toEqual(['failFollowUp:why?', `banner:thread-end:${UPDATED_SENTENCE}|no button`]);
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
        openSettings: async () => undefined,
        now: () => 0,
      },
      { raw: RAW, range: {} as Range, selectionText: 'x', conversationId: null, anchor: ANCHOR, theme: 'light' },
    );
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(log.some((line) => line.startsWith('banner'))).toBe(false);
    ports[0]!.answer('EXPLANATION-TEXT');
    expect(log).toContain('markDone');
    session.close();
  });

  it('a late message from a finished call changes nothing', async () => {
    harness = start();
    await flush();
    const first = harness.ports[0]!;
    first.answer('EXPLANATION-TEXT');
    harness.popup.ask('why?');
    const before = log.length;
    first.fail('server');
    expect(log.length).toBe(before);
  });
});

// ---- v12 Task 7: error kinds, Try again, the first run, Open settings (plan sections 5 and 8) -------

const fixtureBody = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../../fixtures/gemini-api-errors/${name}`, import.meta.url)), 'utf8');

describe('startExplainSession — the first run (section 8)', () => {
  it('no key → the first-run card; `prepare` is not called', async () => {
    harness = start({ settings: { apiKey: '' } });
    await flush();
    expect(after(`firstRun:${KEY_URL}`)).toEqual([`firstRun:${KEY_URL}`, 'simpler:hidden,disabled', 'composer:hidden,wait']);
    expect(harness.prepareCalls).toHaveLength(0);
    expect(log).not.toContain('connect');
  });

  it('a key that is only spaces shows the first-run card and sends nothing', async () => {
    harness = start({ settings: { apiKey: '   \t ' } });
    await flush();
    expect(log).toContain(`firstRun:${KEY_URL}`);
    expect(harness.prepareCalls).toHaveLength(0);
    expect(harness.ports).toHaveLength(0);
    expect(log).not.toContain('connect');
    expect(harness.recorded).toHaveLength(0);
    expect(log.some((line) => line.startsWith('note:'))).toBe(false);
  });

  it("its Open settings asks the background, once per click", async () => {
    harness = start({ settings: { apiKey: '' } });
    await flush();
    firstRunOpenSettings!();
    await flush();
    expect(harness.openSettingsCalls()).toBe(1);
    expect(log).not.toContain('connect');
  });

  it('a no-key error from the background (the key removed since the click) shows the first-run card too', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('no-key');
    expect(log).toContain(`firstRun:${KEY_URL}`);
    expect(log.some((line) => line.startsWith('banner'))).toBe(false);
  });
});

describe('startExplainSession — Try again (section 5)', () => {
  it('Try again after a failed first explanation keeps a draft', async () => {
    // M2: Try again reuses the popup (beginRetry), never re-opens it, so the box and its draft stay.
    harness = start();
    await flush();
    harness.ports[0]!.fail('offline');
    expect(log).toContain("banner:top:Couldn't reach the Gemini API. Check your internet connection.|Try again");
    lastBannerAction!.run();
    expect(log.filter((line) => line === 'open')).toHaveLength(1);
    expect(log).not.toContain('close');
    // beginRetry before the call is sent; the same prompt, at level 0, no prepare again.
    expect(after('beginRetry')).toEqual(['beginRetry', 'simpler:shown,disabled', 'composer:hidden,wait', 'connect', 'record:no label']);
    expect(harness.prepareCalls).toHaveLength(1);
    expect(harness.ports).toHaveLength(2);
    expect(harness.ports[1]!.prompt).toBe(harness.ports[0]!.prompt);
    harness.ports[1]!.answer('SECOND-TRY');
    expect(lastComposer()).toBe('composer:button,can-send');
    harness.popup.ask('why?');
    expect(harness.ports[2]!.prompt).toContain('SECOND-TRY');
  });

  it('one call per press: a second press of the same banner sends nothing', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('server');
    const action = lastBannerAction!;
    action.run();
    action.run();
    expect(log.filter((line) => line === 'connect')).toHaveLength(2); // the first call, and one retry
    expect(log.filter((line) => line === 'beginRetry')).toHaveLength(1);
  });

  it('a retry that fails again shows its banner again, with Try again', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('server');
    lastBannerAction!.run();
    harness.ports[1]!.fail('timeout');
    expect(log.at(-3)).toBe(`banner:top:${TIMEOUT_SENTENCE}|Try again`);
    lastBannerAction!.run();
    expect(harness.ports).toHaveLength(3);
  });

  it('the kinds with no button get none; blocked has none', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('blocked');
    expect(log).toContain('banner:top:The Gemini API declined to explain this passage (its safety filter).|no button');
    expect(lastBannerAction).toBeNull();
  });
});

describe('startExplainSession — Open settings', () => {
  it('a bad key: Open settings, which asks the background', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('bad-key');
    expect(log).toContain(`banner:top:${BAD_KEY_SENTENCE}|Open settings`);
    lastBannerAction!.run();
    await flush();
    expect(harness.openSettingsCalls()).toBe(1);
    expect(harness.ports).toHaveLength(1); // no call
  });

  it('a bad model: Open settings too', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('bad-model');
    expect(log).toContain("banner:top:The Gemini API doesn't know the model set in settings. Pick a current one.|Open settings");
  });

  it('Open settings when the extension was reloaded since: the updated sentence, no button', async () => {
    harness = start({ openSettingsThrows: new Error('Extension context invalidated.') });
    await flush();
    harness.ports[0]!.fail('bad-key');
    lastBannerAction!.run();
    await flush();
    expect(log.at(-1)).toBe(`banner:top:${UPDATED_SENTENCE}|no button`);
  });
});

describe('startExplainSession — extension-updated (ruling 2)', () => {
  it('when reading settings throws it: the sentence, no button, nothing prepared', async () => {
    harness = start({ settingsThrows: new Error('Extension context invalidated.') });
    await flush();
    expect(log).toContain(`banner:top:${UPDATED_SENTENCE}|no button`);
    expect(harness.prepareCalls).toHaveLength(0);
  });

  it('when prepare throws it', async () => {
    harness = start({ prepareThrows: new Error('Extension context invalidated.') });
    await flush();
    expect(log).toContain(`banner:top:${UPDATED_SENTENCE}|no button`);
    expect(log).not.toContain('connect');
  });

  it('when connect throws it', async () => {
    harness = start();
    harness.throwOnConnect.add(0);
    await flush();
    expect(log).toContain(`banner:top:${UPDATED_SENTENCE}|no button`);
  });

  it('mid-call: the connection drops and the extension context is gone', async () => {
    harness = start();
    await flush();
    harness.setAlive(false);
    harness.ports[0]!.drop();
    expect(log).toContain(`banner:top:${UPDATED_SENTENCE}|no button`);
  });

  it('a drop with the extension still there is connection-lost', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.drop();
    expect(log).toContain('banner:top:Lost the connection to the extension. Reload this tab and try again.|no button');
  });

  it('a bad-key banner after a reload offers no Open settings (it needs the background)', async () => {
    harness = start();
    await flush();
    harness.setAlive(false);
    harness.ports[0]!.fail('bad-key');
    expect(log).toContain(`banner:top:${BAD_KEY_SENTENCE}|no button`);
  });
});

describe('startExplainSession — fix 1 (review Minors)', () => {
  it('a successful Open settings logs no warning', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('bad-key');
    warn.mockClear();
    lastBannerAction!.run();
    await flush();
    expect(harness.openSettingsCalls()).toBe(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a TypeError while extensionAlive() is false gives the extension-updated sentence with no button', async () => {
    // An orphaned content script: browser.storage or browser.runtime is gone, and reading it throws a
    // TypeError rather than "Extension context invalidated".
    const orphaned = () => new TypeError("Cannot read properties of undefined (reading 'local')");
    for (const options of [{ settingsThrows: orphaned() }, { prepareThrows: orphaned() }, {}] as StartOptions[]) {
      harness?.session.close();
      log = [];
      harness = start({ ...options, alive: false });
      if (!options.settingsThrows && !options.prepareThrows) harness.throwOnConnect.add(0); // connect throws instead
      await flush();
      expect(log, JSON.stringify(Object.keys(options))).toContain(`banner:top:${UPDATED_SENTENCE}|no button`);
      expect(lastBannerAction).toBeNull();
    }
  });

  it('the same TypeError with the extension alive is a local failure, with Try again', async () => {
    harness = start({ prepareThrows: new TypeError("Cannot read properties of undefined (reading 'x')") });
    await flush();
    expect(log).toContain(`banner:top:${PREPARE_SENTENCE}|Try again`);
  });

  it('a local error while offline is not offline', async () => {
    harness = start({ prepareThrows: new Error('IndexedDB: the transaction was aborted'), online: false });
    await flush();
    expect(log).toContain(`banner:top:${PREPARE_SENTENCE}|Try again`);
    expect(log.some((line) => line.includes("Couldn't reach the Gemini API"))).toBe(false);
  });
});

describe('startExplainSession — raw details never reach the popup (ruling 5)', () => {
  it('a raw 400/401/403/404 body never reaches any popup text', async () => {
    const bodies: [number, string][] = [
      [400, fixtureBody('400-api-key-invalid.json')],
      [401, '{"error":{"code":401,"message":"Request had invalid authentication credentials.","status":"UNAUTHENTICATED"}}'],
      [403, fixtureBody('403-empty-key-access-denied.json')],
      [404, fixtureBody('404-bad-model.json')],
    ];
    for (const [status, body] of bodies) {
      harness?.session.close();
      log = [];
      shownText = [];
      harness = start();
      await flush();
      // As the background sends it: the kind from the classifier, the raw body only as the detail.
      const { kind, quotaScope } = classifyHttpError(status, body);
      harness.ports[0]!.fail(kind, `HTTP ${status}: ${body}`, quotaScope);
      const shown = [...shownText, ...log].join('\n');
      for (const fragment of ['{', '"error"', 'API_KEY_INVALID', 'PERMISSION_DENIED', 'NOT_FOUND', 'UNAUTHENTICATED', 'gemini-0-not-a-model', 'Permission denied', 'API key not valid', String(status)]) {
        expect(shown, `${status}: ${fragment}`).not.toContain(fragment);
      }
      // It is in the tab console instead.
      expect(warn.mock.calls.some((call) => String(call[1]).includes(body))).toBe(true);
    }
  });
});


// ---- Batch A fix round -----------------------------------------------------------------------------

describe('startExplainSession — an error inside the stream (round S)', () => {
  it('a server error after some text shows the temporary-problem banner with Try again, and nothing is marked finished', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.chunk('Some text. ');
    harness.ports[0]!.fail('server');
    expect(after('appendChunk:Some text. ')).toContain(`banner:top:${SERVER_SENTENCE}|Try again`);
    expect(log).not.toContain('markDone');
  });

  it('a dropped stream shows its own sentence with Try again', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.chunk('Some text. ');
    harness.ports[0]!.fail('stream-dropped');
    expect(after('appendChunk:Some text. ')).toContain(`banner:top:${DROPPED_SENTENCE}|Try again`);
  });
});

describe('startExplainSession — an answer cut short (batch A fix, item 1)', () => {
  it('a fresh Explain: the banner with Try again replaces the partial text; nothing is marked finished', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.chunk('The highlighted fragment—');
    harness.ports[0]!.fail('cut-short');
    const banner = `banner:top:${CUT_SENTENCE}|Try again`;
    expect(after('appendChunk:The highlighted fragment—')).toEqual([
      'appendChunk:The highlighted fragment—',
      banner,
      'simpler:hidden,disabled', // no Simplify offered on a cut answer
      'composer:hidden,wait', // no Ask a follow-up either
    ]);
    expect(log).not.toContain('markDone');
  });

  it('Try again after cut-short sends exactly one new call, and its finished answer is the one quoted', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.chunk('PARTIAL-');
    harness.ports[0]!.fail('cut-short');
    lastBannerAction!.run();
    lastBannerAction!.run(); // a second press of the same banner sends nothing
    await flush();
    expect(harness.ports).toHaveLength(2);
    expect(harness.ports[1]!.posted).toHaveLength(1);
    expect(harness.prepareCalls).toHaveLength(1); // it was prepared: only the call is made again
    harness.ports[1]!.answer('WHOLE-ANSWER');
    harness.popup.ask('why?');
    expect(harness.ports[2]!.prompt).toContain('WHOLE-ANSWER');
    expect(harness.ports[2]!.prompt).not.toContain('PARTIAL-');
  });

  it('a Simplify cut short keeps the previous answer, with the banner by it; the cut text never enters the thread', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('OLD-ANSWER');
    harness.popup.simpler();
    harness.ports[1]!.chunk('CUT-SIMPLER-');
    harness.ports[1]!.fail('cut-short');
    expect(after('failRegenerate')).toEqual([
      'failRegenerate',
      `banner:above-answer:${CUT_SENTENCE}|Try again`, // fix round 2, I1: as at the top
      'simpler:shown,enabled',
      'composer:button,can-send',
    ]);
    expect(log.filter((line) => line === 'markDone')).toHaveLength(1); // only the first answer's
    harness.popup.ask('and then?');
    expect(harness.ports[2]!.prompt).toContain('OLD-ANSWER');
    expect(harness.ports[2]!.prompt).not.toContain('CUT-SIMPLER-');
  });

  it('a follow-up cut short puts its question back, with the banner by the item; the cut text never enters the thread', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.ask('first question?');
    harness.ports[1]!.chunk('CUT-FOLLOW-UP-');
    harness.ports[1]!.fail('cut-short');
    expect(after('failFollowUp:first question?')).toEqual([
      'failFollowUp:first question?',
      `banner:thread-end:${CUT_SENTENCE}|Try again`, // fix round 2, I1: as at the top
      'simpler:shown,enabled',
      'composer:box,can-send',
    ]);
    expect(log.filter((line) => line === 'markDone')).toHaveLength(1);
    harness.popup.ask('second question?');
    expect(harness.ports[2]!.prompt).not.toContain('CUT-FOLLOW-UP-');
    expect(harness.ports[2]!.prompt).not.toContain('first question?');
  });
});

describe('startExplainSession — Try again by the item (batch A fix round 2, I1)', () => {
  it('a Simplify cut short: Try again clears the banner and sends exactly one call at the same level', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('OLD-ANSWER');
    harness.popup.simpler();
    harness.ports[1]!.chunk('CUT-');
    harness.ports[1]!.fail('cut-short');
    const label = SIMPLICITY_LEVELS[1]!.badge;
    const action = lastBannerAction!;
    expect(action.label).toBe('Try again');
    log = [];
    action.run();
    action.run(); // a second press of the same banner sends nothing
    await flush();
    expect(log[0]).toBe('clearBanner'); // the banner goes first
    expect(log.filter((line) => line.startsWith('begin') || line === 'connect')).toEqual([`beginRegenerate:${label}`, 'connect']);
    expect(log.filter((line) => line === 'connect')).toHaveLength(1);
    expect(harness.ports).toHaveLength(3);
    expect(harness.ports[2]!.posted).toHaveLength(1);
    expect(harness.ports[2]!.prompt).toBe(harness.ports[1]!.prompt); // the same level's prompt
    harness.ports[2]!.answer('SIMPLER-ANSWER');
    harness.popup.ask('and then?');
    expect(harness.ports[3]!.prompt).toContain('SIMPLER-ANSWER');
    expect(harness.ports[3]!.prompt).not.toContain('CUT-');
  });

  it('a follow-up cut short: Try again clears the banner and re-asks the same question in exactly one call', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.ask('first question?');
    harness.ports[1]!.chunk('CUT-FOLLOW-UP-');
    harness.ports[1]!.fail('cut-short');
    const action = lastBannerAction!;
    expect(action.label).toBe('Try again');
    log = [];
    action.run();
    action.run();
    await flush();
    // The popup is told it is a retry: it clears the box only if the box still holds this question.
    expect(log[0]).toBe('clearBanner'); // the banner goes first
    expect(log.filter((line) => line.startsWith('begin') || line === 'connect')).toEqual([
      'beginFollowUp:first question? (retry)',
      'connect',
    ]);
    expect(log.filter((line) => line === 'connect')).toHaveLength(1);
    expect(harness.ports).toHaveLength(3);
    expect(harness.ports[2]!.prompt).toBe(harness.ports[1]!.prompt);
    harness.ports[2]!.answer('FOLLOW-UP-ANSWER');
    harness.popup.ask('second question?');
    expect(harness.ports[3]!.prompt).toContain('first question?');
    expect(harness.ports[3]!.prompt).toContain('FOLLOW-UP-ANSWER');
    expect(harness.ports[3]!.prompt).not.toContain('CUT-FOLLOW-UP-');
  });

  it('a follow-up asked from the box is not a retry', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.ask('first question?');
    harness.ports[1]!.fail('timeout');
    harness.popup.ask('first question?');
    expect(log).toContain('beginFollowUp:first question?');
    expect(log).not.toContain('beginFollowUp:first question? (retry)');
  });

  it('a per-day quota by the item has no button, at either place', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('OLD-ANSWER');
    harness.popup.simpler();
    harness.ports[1]!.fail('quota', 'raw detail', 'day');
    expect(log).toContain("banner:above-answer:You've reached the Gemini API's free daily limit. It resets tomorrow.|no button");
    harness.popup.ask('why?');
    harness.ports[2]!.fail('quota', 'raw detail', 'day');
    expect(log).toContain("banner:thread-end:You've reached the Gemini API's free daily limit. It resets tomorrow.|no button");
    expect(lastBannerAction).toBeNull();
  });

  it('Try again after the popup closed sends nothing', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('EXPLANATION-TEXT');
    harness.popup.ask('first question?');
    harness.ports[1]!.fail('timeout');
    const action = lastBannerAction!;
    harness.session.close();
    action.run();
    await flush();
    expect(harness.ports).toHaveLength(2);
  });
});

describe('startExplainSession — a failure before the call (batch A fix, item 6)', () => {
  it('a settings read that throws: the preparing sentence, with Try again', async () => {
    harness = start({ settingsThrows: new Error('storage is unavailable') });
    await flush();
    expect(log).toContain(`banner:top:${PREPARE_SENTENCE}|Try again`);
    expect(log).not.toContain('connect');
  });

  it('prepare that throws: the preparing sentence', async () => {
    harness = start({ prepareThrows: new Error('IndexedDB is gone') });
    await flush();
    expect(log).toContain(`banner:top:${PREPARE_SENTENCE}|Try again`);
  });

  it('prepare that throws a network-looking TypeError is still preparing, not offline', async () => {
    harness = start({ prepareThrows: new TypeError('Failed to fetch') });
    await flush();
    expect(log).toContain(`banner:top:${PREPARE_SENTENCE}|Try again`);
  });

  it('extension-updated still wins when the extension is dead', async () => {
    harness = start({ prepareThrows: new Error('IndexedDB is gone'), alive: false });
    await flush();
    expect(log).toContain(`banner:top:${UPDATED_SENTENCE}|no button`);
  });

  it('the call itself keeps its kind: an unknown failure from the background says calling the Gemini API', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('unknown');
    expect(log).toContain(`banner:top:${UNKNOWN_SENTENCE}|Try again`);
  });

  it('a first call whose connect throws is the call, not preparing', async () => {
    harness = start();
    harness.throwOnConnect.add(0); // throws "Extension context invalidated."
    await flush();
    expect(log).toContain(`banner:top:${UPDATED_SENTENCE}|no button`);
    expect(log.some((line) => line.includes(PREPARE_SENTENCE))).toBe(false);
  });
});

describe('startExplainSession — the per-day quota (batch A fix, item 5)', () => {
  it('a per-day 429: the daily-limit sentence and no Try again; per-minute and unnamed keep Try again', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.fail('quota', 'raw detail', 'day');
    expect(log).toContain("banner:top:You've reached the Gemini API's free daily limit. It resets tomorrow.|no button");
    expect(lastBannerAction).toBeNull();

    for (const scope of ['minute', null] as const) {
      harness.session.close();
      log = [];
      harness = start();
      await flush();
      harness.ports[0]!.fail('quota', 'raw detail', scope);
      expect(log.some((line) => line.startsWith('banner:top:') && line.endsWith('|Try again')), String(scope)).toBe(true);
    }
  });
});

describe('startExplainSession — Open settings is never silent (batch A fix, item 3)', () => {
  it('a press whose open is refused logs "could not open the settings" with the reason, from the card and from a banner', async () => {
    harness = start({ settings: { apiKey: '' }, openSettingsThrows: new Error('no options page') });
    await flush();
    firstRunOpenSettings!();
    await flush();
    expect(warn).toHaveBeenCalledWith('[gloss-ai] could not open the settings (unknown):', 'no options page');

    harness.session.close();
    warn.mockClear();
    harness = start({ openSettingsThrows: new Error('The background did not answer the open-settings request.') });
    await flush();
    harness.ports[0]!.fail('bad-key');
    lastBannerAction!.run();
    await flush();
    expect(warn).toHaveBeenCalledWith('[gloss-ai] could not open the settings (unknown):', 'The background did not answer the open-settings request.');
  });
});

describe('startExplainSession — closes on an in-app chat switch (v12 Task 11, D4 A)', () => {
  const INFO_LINE = '[gloss-ai] the chat changed: the popup was closed.';
  let info: MockInstance;
  beforeEach(() => {
    info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => info.mockRestore());

  it('a different chat id closes a fresh popup mid-answer, cancels its call and logs one line without ids', async () => {
    let current: string | null = 'chat-1';
    harness = start({ currentId: () => current });
    await flush();
    harness.ports[0]!.chunk('partial');
    vi.advanceTimersByTime(500);
    expect(log).not.toContain('close');
    current = 'chat-2';
    vi.advanceTimersByTime(500);
    expect(log).toContain('close');
    expect(harness.ports[0]!.disconnected).toBe(true);
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(INFO_LINE);
  });

  it('closes a kept popup (a follow-up asked), whatever its state', async () => {
    let current: string | null = 'chat-1';
    harness = start({ currentId: () => current });
    await flush();
    harness.ports[0]!.answer('First answer');
    harness.popup.ask('And why?');
    await flush();
    expect(harness.ports).toHaveLength(2);
    current = 'chat-2';
    vi.advanceTimersByTime(500);
    expect(log).toContain('close');
    expect(harness.ports[1]!.disconnected).toBe(true);
  });

  it('closes a popup showing an error banner or the first-run card', async () => {
    let current: string | null = 'chat-1';
    harness = start({ settings: { apiKey: '' }, currentId: () => current });
    await flush();
    expect(log.some((line) => line.startsWith('firstRun:'))).toBe(true);
    current = 'chat-2';
    vi.advanceTimersByTime(500);
    expect(log).toContain('close');
  });

  it('null in between does not close, and the same id after it does not either', async () => {
    let current: string | null = 'chat-1';
    harness = start({ currentId: () => current });
    await flush();
    current = null;
    vi.advanceTimersByTime(2000);
    expect(log).not.toContain('close');
    current = 'chat-1';
    vi.advanceTimersByTime(2000);
    expect(log).not.toContain('close');
    expect(info).not.toHaveBeenCalled();
  });

  it('a click with no chat id is never closed by the first id that appears (ruling)', async () => {
    harness = start({ currentId: () => 'chat-9', clickId: null });
    await flush();
    vi.advanceTimersByTime(2000);
    expect(log).not.toContain('close');
  });

  it('a read that throws counts as null for that tick and warns once per popup', async () => {
    let throws = true;
    let current: string | null = 'chat-1';
    harness = start({
      currentId: () => {
        if (throws) throw new Error('adapter is gone');
        return current;
      },
    });
    await flush();
    vi.advanceTimersByTime(3000);
    expect(log).not.toContain('close');
    expect(warn.mock.calls.filter((call) => String(call[0]).includes('could not read the chat id'))).toHaveLength(1);
    throws = false;
    current = 'chat-2';
    vi.advanceTimersByTime(500);
    expect(log).toContain('close');
  });

  it('checks only while the popup is open: nothing is left running after any close', async () => {
    let reads = 0;
    harness = start({
      currentId: () => {
        reads++;
        return 'chat-1';
      },
    });
    await flush();
    vi.advanceTimersByTime(1500);
    expect(reads).toBe(3);
    harness.popup.popup.close(); // the reader closes it (x, Escape, an outside click)
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(reads).toBe(3);
  });

  it('a popup whose close does nothing is still released: the poll stops and the line is logged once (review M2)', async () => {
    let current: string | null = 'chat-1';
    harness = start({ currentId: () => current });
    await flush();
    harness.popup.popup.close = () => void log.push('close-noop');
    current = 'chat-2';
    vi.advanceTimersByTime(5000);
    expect(log.filter((line) => line === 'close-noop')).toHaveLength(1);
    expect(info).toHaveBeenCalledTimes(1);
    expect(harness.ports[0]!.disconnected).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a second session opened over the first clears the first one\'s poll', async () => {
    const popup = fakePopup();
    const reads = { first: 0, second: 0 };
    const make = (which: 'first' | 'second') =>
      startExplainSession(
        {
          popup: popup.popup,
          connect: () => new FakePort(),
          getSettings: async () => SETTINGS,
          prepare: async (_id, focal) => prepared(focal),
          record: () => undefined,
          openSettings: async () => undefined,
          currentConversationId: () => {
            reads[which]++;
            return 'chat-1';
          },
          now: () => 0,
        },
        { raw: RAW, range: {} as Range, selectionText: 'x', conversationId: 'chat-1', anchor: ANCHOR, theme: 'light' },
      );
    const first = make('first');
    vi.advanceTimersByTime(1000);
    expect(reads.first).toBe(2);
    const second = make('second');
    vi.advanceTimersByTime(1000);
    expect(reads.first).toBe(2); // stopped when the second popup opened over it
    expect(reads.second).toBe(2);
    first.close();
    second.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a session given no way to read the chat starts no timer', async () => {
    harness = start();
    await flush();
    harness.ports[0]!.answer('done');
    expect(vi.getTimerCount()).toBe(0);
  });
});
