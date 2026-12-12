// A load that goes on without its lock is invisible to other tabs, so a tab starting then may delete
// its rows (the next Explain notices and catches up). That must never happen silently (review M2).

import { afterEach, describe, expect, it, vi } from 'vitest';

const lockApi = vi.hoisted(() => ({ request: (() => Promise.resolve()) as (name: string, cb: () => Promise<void>) => Promise<unknown> }));
vi.stubGlobal('navigator', {
  locks: {
    request: (name: string, cb: () => Promise<void>) => lockApi.request(name, cb),
    query: async () => ({ held: [], pending: [] }),
  },
});

import { holdPageLoadLock } from './pageLoadLock';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('holdPageLoadLock', () => {
  it('warns when the lock is not granted in time', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    lockApi.request = () => new Promise(() => undefined); // never granted
    const held = holdPageLoadLock('slow');
    await vi.advanceTimersByTimeAsync(2000);
    expect(await held).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('page-load lock'));
  });

  it('warns when the lock request is refused', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    lockApi.request = () => Promise.reject(new Error('refused'));
    expect(await holdPageLoadLock('refused')).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('page-load lock'));
  });

  it('says nothing when the lock is granted', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    lockApi.request = (_name, cb) => cb();
    expect(await holdPageLoadLock('fine')).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});
