import { describe, expect, it } from 'vitest';
import { describeLoads } from './loads';

const rec = (conversationId: string, chunks: number) => ({ conversationId, chunkIds: Array.from({ length: chunks }, (_, i) => `c${i}`) });
const emb = (conversationId: string, status: 'done' | 'failed' = 'done') => ({ conversationId, status });

describe('describeLoads (__glossLoads, live check B8c)', () => {
  it('one row per page load of this chat, this tab first, with its lock state and counts', () => {
    const rows = describeLoads(
      'chat~',
      [rec('chat~b', 2), rec('chat~b', 3), rec('chat~a', 1), rec('other~x', 9)],
      [emb('chat~b'), emb('chat~b', 'failed'), emb('chat~a'), emb('other~x')],
      new Set(['b']),
      'b',
    );
    expect(rows).toEqual([
      { load: 'b', 'this tab': 'yes', lock: 'open', messages: 2, chunks: 5, embedded: 1 },
      { load: 'a', 'this tab': '', lock: 'closed', messages: 1, chunks: 1, embedded: 1 },
    ]);
  });

  it('says "unknown" when the locks cannot be read', () => {
    expect(describeLoads('chat~', [rec('chat~a', 1)], [], null, 'b')[0]!.lock).toBe('unknown');
  });
});
