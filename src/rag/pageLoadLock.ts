// Which page loads are still open, across tabs, so one tab never deletes another live tab's rows.
//
// Sites whose positions are valid for one page load (ChatGPT, the Gemini app) give each load rows of
// its own (`<chat>~<load token>`, see namespace.ts), and a load removes earlier loads' rows of the
// same chat. Before this, it removed ALL of them, including those of a tab that was still open: live
// check B8 (v11) saw tab 1 of a Gemini app chat lose its whole index when tab 2 of the same chat
// started, then explain from a half-rebuilt index with nothing said.
//
// Each load holds a Web Lock named after its token for as long as its page lives (the callback's
// promise never settles). The browser releases it when the tab closes, reloads, crashes or is
// discarded, so "the lock is held" means "that load is still open", with no timer or threshold to
// tune. Locks are per origin, like IndexedDB, so every tab of the site sees the same set.

export const PAGE_LOAD_LOCK_PREFIX = 'highlight-explainer:page-load:';

/** How long to wait for our own lock before going on without it (granting is immediate in practice). */
const GRANT_TIMEOUT_MS = 2000;

interface LockManagerLike {
  request(name: string, callback: () => Promise<void>): Promise<unknown>;
  query(): Promise<{ held?: { name?: string }[]; pending?: { name?: string }[] }>;
}

function warnUnheld(token: string, why: string): void {
  console.warn(
    `[highlight-explainer] this page load is running without its page-load lock (${why}), so another tab of this chat may remove its index rows; an Explain then says the index is catching up and it re-indexes. (load ${token})`,
  );
}

function lockManager(): LockManagerLike | null {
  const nav = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator;
  return nav?.locks ?? null;
}

const holding = new Map<string, Promise<boolean>>();

/**
 * Holds this load's lock for the life of the page, once per token. Resolves true once it is held,
 * false when the Web Locks API is missing or the grant does not come in time.
 */
export function holdPageLoadLock(token: string): Promise<boolean> {
  let held = holding.get(token);
  if (held) return held;
  held = new Promise<boolean>((resolve) => {
    const locks = lockManager();
    if (!locks) return resolve(false);
    const timer = setTimeout(() => {
      // Still asked for, so it is listed as `pending` (counted as open by other tabs) until granted.
      warnUnheld(token, `not granted within ${GRANT_TIMEOUT_MS / 1000} s`);
      resolve(false);
    }, GRANT_TIMEOUT_MS);
    locks
      .request(PAGE_LOAD_LOCK_PREFIX + token, () => {
        clearTimeout(timer);
        resolve(true);
        return new Promise<void>(() => undefined); // never settles: held until the page goes away
      })
      .catch((error: unknown) => {
        clearTimeout(timer);
        warnUnheld(token, `the request was refused: ${error instanceof Error ? error.message : String(error)}`);
        resolve(false);
      });
  });
  holding.set(token, held);
  return held;
}

/**
 * Tokens of the page loads that are open right now in any tab of this site, or null if it can't be
 * known. A load still waiting for its lock (`pending`) counts as open: it is alive and may write.
 */
export async function openPageLoads(): Promise<Set<string> | null> {
  const locks = lockManager();
  if (!locks) return null;
  try {
    const { held = [], pending = [] } = await locks.query();
    const open = new Set<string>();
    for (const lock of [...held, ...pending]) {
      if (lock.name?.startsWith(PAGE_LOAD_LOCK_PREFIX)) open.add(lock.name.slice(PAGE_LOAD_LOCK_PREFIX.length));
    }
    return open;
  } catch {
    return null;
  }
}
