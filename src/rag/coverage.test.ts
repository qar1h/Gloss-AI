// The coverage line's total is the site's chat length, never "last position + 1": positions only
// count from 0 on claude.ai. On the Gemini app they start at 10000, which printed "2 of ~10002
// messages indexed" on a 2-message chat, in the console and in every popup footer.

import { describe, expect, it, vi } from 'vitest';

const site = vi.hoisted(() => ({ chatLength: null as number | null, lastPosition: null as number | null, positions: [] as number[] }));

vi.mock('@/sites', () => ({
  requireAdapter: () => ({ getChatLength: () => site.chatLength, getLastMessagePosition: () => site.lastPosition }),
}));
vi.mock('./store', () => ({
  getAllMessageRecords: async () => site.positions.map((position) => ({ position })),
}));

import { coverageOf, getCoverage } from './coverage';

describe('getCoverage', () => {
  it('a site that does not know its length (the Gemini app) gives no total, whatever its last position', async () => {
    Object.assign(site, { chatLength: null, lastPosition: 10001, positions: [10000, 10001] });
    expect(await getCoverage('c')).toEqual({ indexedMessages: 2, totalMessages: null });
  });

  it('a site that knows its length (claude.ai) gives it', async () => {
    Object.assign(site, { chatLength: 8, lastPosition: 7, positions: [0, 1, 2, 2] });
    expect(await getCoverage('c')).toEqual({ indexedMessages: 3, totalMessages: 8 });
  });

  it('coverageOf counts distinct positions of records already read', () => {
    expect(coverageOf([{ position: 4 }, { position: 4 }, { position: 5 }], null)).toEqual({ indexedMessages: 2, totalMessages: null });
  });
});
