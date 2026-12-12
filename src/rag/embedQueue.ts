// The embedding queue of the offscreen document, the one place every tab's embedding work meets.
// Pure (the model call is injected), unit-tested.
//
// Live re-test of B8 (v11): the query embedding of an Explain timed out after 8 s, twice, because it
// waited behind indexing batches from two tabs. Here a query always goes next: one model call runs
// at a time, indexing requests are run in small slices, and between slices a waiting query is taken
// first. So a query waits for at most one slice, whatever the backlog.

export type EmbedPriority = 'query' | 'index';

/**
 * How many indexing texts go into one model call: the longest a query can wait. Measured
 * (synthetic text, one machine; the v11 plan, "Live re-test of B8", 2c): on the single-threaded WASM
 * backend batching adds nothing for 150-word texts (about 10 texts/s at any batch size) and, past 2,
 * hurts for 400-word ones (2.1 texts/s one at a time, 2.6 in pairs, 1.15 in batches of 8). So a slice of 2 costs no
 * throughput, and a query waits at most about one second behind two long texts.
 */
export const EMBED_INDEX_SLICE = 2;

export interface PriorityStats {
  calls: number;
  texts: number;
  chars: number;
  /** Time spent inside the model, in ms. */
  busyMs: number;
  /** Texts per second of model time. */
  textsPerSecond: number;
  /** From submitting a request to its first model call. */
  maxWaitMs: number;
  avgWaitMs: number;
}

export interface EmbedStats {
  query: PriorityStats;
  index: PriorityStats;
  indexSlice: number;
}

interface Job {
  texts: string[];
  priority: EmbedPriority;
  vectors: number[][];
  next: number;
  submittedAt: number;
  started: boolean;
  resolve: (vectors: number[][]) => void;
  reject: (error: unknown) => void;
}

export interface EmbedQueue {
  submit(texts: string[], priority: EmbedPriority): Promise<number[][]>;
  stats(): EmbedStats;
}

export function createEmbedQueue(
  run: (texts: string[]) => Promise<number[][]>,
  options: { indexSlice: number; now?: () => number },
): EmbedQueue {
  const now = options.now ?? (() => performance.now());
  const jobs: Job[] = [];
  let running = false;
  const raw = {
    query: { calls: 0, texts: 0, chars: 0, busyMs: 0, waits: [] as number[] },
    index: { calls: 0, texts: 0, chars: 0, busyMs: 0, waits: [] as number[] },
  };

  const pick = (): Job | undefined => jobs.find((j) => j.priority === 'query') ?? jobs[0];

  async function pump(): Promise<void> {
    if (running) return;
    running = true;
    try {
      for (let job = pick(); job; job = pick()) {
        const size = job.priority === 'query' ? job.texts.length : options.indexSlice;
        const slice = job.texts.slice(job.next, job.next + size);
        const counters = raw[job.priority];
        const start = now();
        if (!job.started) {
          job.started = true;
          counters.waits.push(start - job.submittedAt);
        }
        try {
          const vectors = await run(slice);
          counters.calls++;
          counters.texts += slice.length;
          counters.chars += slice.reduce((n, t) => n + t.length, 0);
          counters.busyMs += now() - start;
          job.vectors.push(...vectors);
          job.next += slice.length;
          if (job.next >= job.texts.length) {
            jobs.splice(jobs.indexOf(job), 1);
            job.resolve(job.vectors);
          }
        } catch (error) {
          jobs.splice(jobs.indexOf(job), 1);
          job.reject(error);
        }
      }
    } finally {
      running = false;
    }
  }

  function summarize(r: (typeof raw)['query']): PriorityStats {
    const sum = r.waits.reduce((a, b) => a + b, 0);
    return {
      calls: r.calls,
      texts: r.texts,
      chars: r.chars,
      busyMs: Math.round(r.busyMs),
      textsPerSecond: r.busyMs > 0 ? (r.texts * 1000) / r.busyMs : 0,
      maxWaitMs: Math.round(r.waits.reduce((a, b) => Math.max(a, b), 0)),
      avgWaitMs: r.waits.length > 0 ? Math.round(sum / r.waits.length) : 0,
    };
  }

  return {
    submit(texts, priority) {
      if (texts.length === 0) return Promise.resolve([]);
      return new Promise<number[][]>((resolve, reject) => {
        jobs.push({ texts, priority, vectors: [], next: 0, submittedAt: now(), started: false, resolve, reject });
        void pump();
      });
    },
    stats: () => ({ query: summarize(raw.query), index: summarize(raw.index), indexSlice: options.indexSlice }),
  };
}
