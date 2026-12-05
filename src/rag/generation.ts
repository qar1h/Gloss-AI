// The real wipe behind the generation gate (see generationGate.ts). I/O — verified live.

import { createGenerationGate } from './generationGate';
import { namespacePrefix } from './namespace';
import { holdPageLoadLock, openPageLoads } from './pageLoadLock';
import { deleteMessage, getAllMessageRecords, getMessageRecordsByPrefix } from './store';

/** Chats whose earlier page loads this load has already cleaned up (a prefix is `<chat>~`). */
const purgedEarlierLoads = new Set<string>();

const gate = createGenerationGate(async (conversationId) => {
  // deleteMessage removes a message's chunks and their embeddings with it.
  for (const record of await getAllMessageRecords(conversationId)) await deleteMessage(record);

  // A page-load namespace (`<chat>~<token>`): earlier loads of the same chat left rows of their own.
  // Those of a CLOSED tab are stale and removed; those of a tab that is still open are its live index
  // and are never touched (live check B8: removing them left that tab explaining from an index rebuilt
  // behind its back). Which loads are open comes from their Web Locks (pageLoadLock.ts). This is done
  // ONCE per load, when it first uses the index, never on a later wipe: a reset in this tab must not
  // delete the rows another tab has written since (the first version of this did exactly that).
  const prefix = namespacePrefix(conversationId);
  if (prefix) {
    // Held before this load writes anything, so a tab that starts later sees it as open.
    await holdPageLoadLock(conversationId.slice(prefix.length));
  }
  if (prefix && !purgedEarlierLoads.has(prefix)) {
    purgedEarlierLoads.add(prefix);
    const open = await openPageLoads();
    if (open === null) {
      // Can't tell open tabs from closed ones: keep everything. Closed tabs' rows are left behind
      // (never read: every read is by this load's own conversation id), never a live tab's rows lost.
      if (!warnedNoLocks) {
        warnedNoLocks = true;
        console.info('[highlight-explainer] Web Locks are not available here, so earlier page loads\' index rows are kept (unused) rather than risk deleting an open tab\'s.');
      }
      return;
    }
    for (const record of await getMessageRecordsByPrefix(prefix)) {
      if (record.conversationId === conversationId) continue;
      if (open.has(record.conversationId.slice(prefix.length))) continue; // another open tab's index
      await deleteMessage(record);
    }
  }
});

let warnedNoLocks = false;

/** Call before reading or writing a chat's index. A no-op for sites that report no generation. */
export const ensureIndexGeneration = gate.ensure;

/** Lets in-memory caches that describe a chat's rows (the indexer's embedding statuses) drop them on a wipe. */
export const onIndexWiped = gate.onWiped;
