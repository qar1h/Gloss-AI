// How much of the chat the index covers: the number of distinct indexed messages against the
// chat's true length, which is only known while the last row is mounted (claude.ai virtualizes
// long chats). I/O — verified live, like the console commands that print it.

import { requireAdapter } from '@/sites';
import type { Coverage } from '@/context/types';
import { getAllMessageRecords } from './store';
import type { MessageRecord } from './types';

export async function getCoverage(conversationId: string): Promise<Coverage> {
  // The site's own count, never "last position + 1": positions start at 0 only on claude.ai.
  return coverageOf(await getAllMessageRecords(conversationId), requireAdapter().getChatLength());
}

/** Coverage from records already read (the Explain path reads them with the chunks, in one transaction). */
export function coverageOf(records: Pick<MessageRecord, 'position'>[], totalMessages: number | null): Coverage {
  return { indexedMessages: new Set(records.map((r) => r.position)).size, totalMessages };
}
