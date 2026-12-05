// The offscreen document's embedding queue. Live re-test of B8: an Explain's query embedding waited
// behind two tabs' indexing batches and timed out after 8 s, twice. A query must go next.

import { describe, expect, it } from 'vitest';
import { createEmbedQueue } from './embedQueue';

/** A model whose calls finish only when the test says so. */
function controllableModel() {
  const calls: { texts: string[]; finish: () => void; fail: (e: Error) => void }[] = [];
  const run = (texts: string[]) =>
    new Promise<number[][]>((resolve, reject) => {
      calls.push({ texts, finish: () => resolve(texts.map((t) => [t.length])), fail: reject });
    });
  return { calls, run };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('createEmbedQueue', () => {
  it('runs one call at a time, and indexing work in slices', async () => {
    const model = controllableModel();
    const queue = createEmbedQueue(model.run, { indexSlice: 2 });
    const done = queue.submit(['a', 'bb', 'ccc', 'dddd', 'e'], 'index');
    await flush();
    expect(model.calls.map((c) => c.texts)).toEqual([['a', 'bb']]);
    model.calls[0]!.finish();
    await flush();
    model.calls[1]!.finish();
    await flush();
    model.calls[2]!.finish();
    expect(await done).toEqual([[1], [2], [3], [4], [1]]);
    expect(model.calls.map((c) => c.texts)).toEqual([['a', 'bb'], ['ccc', 'dddd'], ['e']]);
  });

  it('a query goes next, ahead of indexing work already waiting (from any tab)', async () => {
    const model = controllableModel();
    const queue = createEmbedQueue(model.run, { indexSlice: 2 });
    const tab1 = queue.submit(['a1', 'a2', 'a3', 'a4'], 'index');
    const tab2 = queue.submit(['b1', 'b2'], 'index');
    await flush();
    const query = queue.submit(['the highlight'], 'query');
    model.calls[0]!.finish(); // the slice already running finishes; nothing is interrupted
    await flush();
    expect(model.calls[1]!.texts).toEqual(['the highlight']);
    model.calls[1]!.finish();
    expect(await query).toEqual([[13]]);
    await flush();
    model.calls[2]!.finish();
    await flush();
    model.calls[3]!.finish();
    await flush();
    expect(model.calls.map((c) => c.texts)).toEqual([['a1', 'a2'], ['the highlight'], ['a3', 'a4'], ['b1', 'b2']]);
    await Promise.all([tab1, tab2]);
  });

  it('a failed call fails only its own request, and the queue goes on', async () => {
    const model = controllableModel();
    const queue = createEmbedQueue(model.run, { indexSlice: 8 });
    const bad = queue.submit(['x'], 'index');
    const good = queue.submit(['yy'], 'index');
    await flush();
    model.calls[0]!.fail(new Error('boom'));
    await expect(bad).rejects.toThrow('boom');
    await flush();
    model.calls[1]!.finish();
    expect(await good).toEqual([[2]]);
  });

  it('counts throughput and how long queries waited', async () => {
    let now = 0;
    const queue = createEmbedQueue(
      async (texts) => {
        now += 100 * texts.length; // 100 ms per text
        return texts.map(() => [0]);
      },
      { indexSlice: 4, now: () => now },
    );
    await queue.submit(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], 'index');
    await queue.submit(['q'], 'query');
    const stats = queue.stats();
    expect(stats.index).toMatchObject({ texts: 8, calls: 2, busyMs: 800 });
    expect(stats.index.textsPerSecond).toBeCloseTo(10);
    expect(stats.query).toMatchObject({ texts: 1, calls: 1, busyMs: 100, maxWaitMs: 0 });
  });
});
