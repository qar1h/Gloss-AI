// The real wipe behind the generation gate (see generationGate.ts). I/O — verified live.

import { createGenerationGate } from './generationGate';
import { loadTokenOf, purgePrefix } from './namespace';
import { holdPageLoadLock, openPageLoads } from './pageLoadLock';
import { deleteMessage, getAllMessageRecords, getMessageRecordsByPrefix } from './store';

/** Chats whose earlier page loads this load has already cleaned up (a prefix is `<chat>~`, or `local-`). */
const purgedEarlierLoads = new Set<string>();

const gate = createGenerationGate(async (conversationId) => {
  // deleteMessage removes a message's chunks and their embeddings with it.
  for (const record of await getAllMessageRecords(conversationId)) await deleteMessage(record);

  // A page-load namespace (`<chat>~<token>`): earlier loads of the same chat left rows of their own.
  // Those of a CLOSED tab are stale and removed; those of a tab that is still open are its live index
  // and are never touched (live check B8: removing them left that tab explaining from an index rebuilt
  // behind its back). Which loads are open comes from their Web Locks (pageLoadLock.ts). This is done
  // once per load, when it first uses the index (again at a later wipe only if the locks could not be
  // read). Rows written since by an open tab are safe either way: they are protected by its lock.
  // `<chat>~`, or `local-` for a brand-new chat (see purgePrefix).
  const prefix = purgePrefix(conversationId);
  const token = loadTokenOf(conversationId);
  if (prefix && token) {
    // Held before this load writes anything, so a tab that starts later sees it as open.
    await holdPageLoadLock(token);
  }
  if (prefix && !purgedEarlierLoads.has(prefix)) {
    // The rows FIRST, then the locks (review M1). A load takes its lock before it writes, so any row
    // found here belongs to a load whose lock was already taken: the query that follows either still
    // lists it (open) or not (closed). Read the other way round, a tab starting in between had rows
    // that were found and a lock that was not, and they were deleted.
    const others = (await getMessageRecordsByPrefix(prefix)).filter((r) => r.conversationId !== conversationId);
    if (others.length === 0) {
      // Nothing to purge, so no lock query: a query evicts the site's pages from the back/forward
      // cache in other tabs (seen in a probe, review M8).
      purgedEarlierLoads.add(prefix);
      return;
    }
    const open = await openPageLoads();
    if (open === null) {
      // Can't tell open tabs from closed ones: keep everything, and try again at the next wipe. Closed
      // tabs' rows are left behind (never read: every read is by this load's own conversation id),
      // never a live tab's rows lost.
      if (!warnedNoLocks) {
        warnedNoLocks = true;
        console.info('[highlight-explainer] Web Locks are not available here, so earlier page loads\' index rows are kept (unused) rather than risk deleting an open tab\'s.');
      }
      return;
    }
    purgedEarlierLoads.add(prefix);
    for (const record of others) {
      const other = loadTokenOf(record.conversationId);
      if (other === null || open.has(other)) continue; // another open tab's index
      await deleteMessage(record);
    }
  }
});

let warnedNoLocks = false;

/** Call before reading or writing a chat's index. A no-op for sites that report no generation. */
export const ensureIndexGeneration = gate.ensure;

/** Lets in-memory caches that describe a chat's rows (the indexer's embedding statuses) drop them on a wipe. */
export const onIndexWiped = gate.onWiped;
