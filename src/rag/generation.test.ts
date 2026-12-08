// The real wipe behind the generation gate, with an in-memory store. What matters here is WHEN it
// removes other page loads' rows of the same chat: once, when a load first uses the index. The
// first version purged on every wipe, so a conflict in one tab deleted the rows a second tab had
// just written (and left that tab believing its chunks were still embedded).

import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => ({ records: [] as { key: string; conversationId: string; chunkIds: string[] }[] }));

// navigator.locks, as the browser gives it: a lock is held while its callback's promise is pending,
// and query() lists the locks held by every tab of the origin. `otherTabs` are locks held elsewhere.
const locks = vi.hoisted(() => ({
  available: true,
  otherTabs: [] as string[],
  /** Locks other tabs have asked for and not been granted yet. */
  otherPending: [] as string[],
  mine: [] as string[],
  queries: 0,
  /** Runs right after query() has taken its snapshot (another tab acting in between). */
  afterQuery: null as null | (() => void),
  /** query() rejects this many times before it works again. */
  failQueries: 0,
}));
vi.stubGlobal('navigator', {
  get locks() {
    if (!locks.available) return undefined;
    return {
      request: (name: string, callback: () => Promise<void>) => {
        locks.mine.push(name);
        return callback();
      },
      query: async () => {
        locks.queries++;
        if (locks.failQueries > 0) {
          locks.failQueries--;
          throw new Error('query failed');
        }
        const result = {
          held: [...locks.otherTabs, ...locks.mine].map((name) => ({ name })),
          pending: locks.otherPending.map((name) => ({ name })),
        };
        locks.afterQuery?.();
        return result;
      },
    };
  },
});
beforeEach(() => {
  locks.available = true;
  locks.otherTabs = [];
  locks.otherPending = [];
  locks.queries = 0;
  locks.afterQuery = null;
  locks.failQueries = 0;
});

vi.mock('./store', () => ({
  getAllMessageRecords: async (id: string) => rows.records.filter((r) => r.conversationId === id),
  getMessageRecordsByPrefix: async (prefix: string) => rows.records.filter((r) => r.conversationId.startsWith(prefix)),
  deleteMessage: async (record: { key: string }) => {
    rows.records = rows.records.filter((r) => r.key !== record.key);
  },
}));

import { ensureIndexGeneration } from './generation';
import { PAGE_LOAD_LOCK_PREFIX } from './pageLoadLock';

const add = (conversationId: string, n = 1) => {
  for (let i = 0; i < n; i++) rows.records.push({ key: `${conversationId}:${i}`, conversationId, chunkIds: [] });
};
const left = (conversationId: string) => rows.records.filter((r) => r.conversationId === conversationId).length;

describe('ensureIndexGeneration (the real wipe)', () => {
  it('on a load\'s first use, removes its own old rows and the rows of earlier loads of the same chat', async () => {
    rows.records = [];
    add('chat1~old', 2);
    add('chat1~new', 1);
    add('chat2~other', 1);
    await ensureIndexGeneration('chat1~new', 'g1');
    expect(left('chat1~new')).toBe(0);
    expect(left('chat1~old')).toBe(0);
    expect(left('chat2~other')).toBe(1); // another chat is never touched
  });

  it('does not purge other loads again when this load\'s numbering is reset later', async () => {
    rows.records = [];
    await ensureIndexGeneration('chat3~mine', 'g1');
    add('chat3~tab2', 2); // another tab starts, and indexes
    add('chat3~mine', 1);
    await ensureIndexGeneration('chat3~mine', 'g2'); // a conflict here renumbers this load only
    expect(left('chat3~mine')).toBe(0); // this load's own rows are gone (new numbering)
    expect(left('chat3~tab2')).toBe(2); // the other tab's rows are not
  });

  it('keeps the rows of a load that is still open in another tab (live check B8)', async () => {
    // B8: tab 2 of the same Gemini app chat deleted every row of tab 1, which was still open and
    // went on explaining from an index rebuilt behind its back, with no warning.
    rows.records = [];
    add('chat4~tab1', 3);
    locks.otherTabs = [`${PAGE_LOAD_LOCK_PREFIX}tab1`];
    await ensureIndexGeneration('chat4~tab2', 'g1');
    expect(left('chat4~tab1')).toBe(3);
  });

  it('removes the rows of a load whose tab is closed (its lock is gone)', async () => {
    rows.records = [];
    add('chat5~closed', 2);
    add('chat5~open', 1);
    locks.otherTabs = [`${PAGE_LOAD_LOCK_PREFIX}open`];
    await ensureIndexGeneration('chat5~new', 'g1');
    expect(left('chat5~closed')).toBe(0);
    expect(left('chat5~open')).toBe(1);
  });

  it('holds its own load lock from its first use, so a later tab keeps its rows', async () => {
    rows.records = [];
    await ensureIndexGeneration('chat6~mine', 'g1');
    expect(locks.mine).toContain(`${PAGE_LOAD_LOCK_PREFIX}mine`);
  });

  it('without the Web Locks API, removes no other load\'s rows (it cannot tell which are open)', async () => {
    rows.records = [];
    locks.available = false;
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    add('chat7~unknown', 2);
    await ensureIndexGeneration('chat7~new', 'g1');
    expect(left('chat7~unknown')).toBe(2);
    expect(info).toHaveBeenCalled();
    info.mockRestore();
  });

  // Review M1: the open loads were read BEFORE the rows. A tab granted its lock in between, which then
  // wrote its first rows, had rows that were found but a lock that was not, and they were deleted.
  it('never deletes the rows of a tab that started between reading the locks and reading the rows', async () => {
    rows.records = [];
    add('chat8~closed', 1);
    locks.afterQuery = () => {
      locks.afterQuery = null;
      locks.otherTabs.push(`${PAGE_LOAD_LOCK_PREFIX}late`); // tab C is granted its lock...
      add('chat8~late', 2); // ...and writes its first rows
    };
    await ensureIndexGeneration('chat8~new', 'g1');
    expect(left('chat8~late')).toBe(2);
    expect(left('chat8~closed')).toBe(0);
  });

  it('does not ask which loads are open when no other load of the chat has rows', async () => {
    // query() is not free: Chrome evicts the site's pages from the back/forward cache when another
    // tab queries locks they hold (review M8, seen in a probe).
    rows.records = [];
    add('chat9~new', 1);
    await ensureIndexGeneration('chat9~new', 'g1');
    expect(locks.queries).toBe(0);
  });

  it('counts a load still waiting for its lock as open (review M2)', async () => {
    rows.records = [];
    add('chat10~waiting', 2);
    locks.otherPending = [`${PAGE_LOAD_LOCK_PREFIX}waiting`];
    await ensureIndexGeneration('chat10~new', 'g1');
    expect(left('chat10~waiting')).toBe(2);
  });

  it('tries again at the next wipe when the locks could not be read the first time (review M6)', async () => {
    rows.records = [];
    add('chat11~closed', 2);
    locks.failQueries = 1;
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await ensureIndexGeneration('chat11~new', 'g1');
    expect(left('chat11~closed')).toBe(2); // could not tell: kept
    await ensureIndexGeneration('chat11~new', 'g2');
    expect(left('chat11~closed')).toBe(0);
    info.mockRestore();
  });

  // Brand-new ChatGPT chats are filed under their temporary id (sites/chatgpt.ts), which no later load
  // ever opens again; without this they would stay in IndexedDB forever.
  it('removes closed loads\' brand-new-chat rows, of any temporary id, and keeps open loads\' ones', async () => {
    rows.records = [];
    add('local-aaaa~closed', 2);
    add('local-bbbb~open', 1);
    add('realchat~closed', 1); // another chat's: not this purge's business
    locks.otherTabs = [`${PAGE_LOAD_LOCK_PREFIX}open`];
    await ensureIndexGeneration('local-cccc~mine', 'g1');
    expect(left('local-aaaa~closed')).toBe(0);
    expect(left('local-bbbb~open')).toBe(1);
    expect(left('realchat~closed')).toBe(1);
    expect(locks.mine).toContain(`${PAGE_LOAD_LOCK_PREFIX}mine`);
  });

  it('leaves a plain conversation id (claude.ai) alone beyond its own rows', async () => {
    rows.records = [];
    add('plainchat', 1);
    add('plainchat2', 1);
    await ensureIndexGeneration('plainchat', 'g1');
    expect(left('plainchat')).toBe(0);
    expect(left('plainchat2')).toBe(1); // no prefix, so no sibling purge
  });
});
