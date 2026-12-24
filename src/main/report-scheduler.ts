/**
 * Small in-flight coalescing scheduler for CLI report requests.
 *
 * - Two calls with the same key while the first is still queued/running share
 *   the original Promise and only launch one task.
 * - At most `maxConcurrent` tasks run at once; the rest wait in FIFO order.
 * - Only in-flight work is coalesced. Once a task settles the key is removed,
 *   so a later call with the same key starts a fresh task (results are not
 *   cached here).
 * - There is no cancellation: queued/running work always completes.
 *
 * Measurements on Windows x64 with the pinned ccusage 20.1.3 kernel (offline,
 * daily): one cold CLI process start takes ~95-101 ms. Eight concurrent
 * distinct queries with maxConcurrent=2 peaked at 2 live processes vs 8 when
 * launched directly, while total wall time stayed around 1.3 s either way.
 * Six concurrent calls for the same key launched one process (peak 1) and took
 * ~146 ms vs ~663 ms uncoalesced. Cancellation is therefore not implemented.
 *
 * Kept free of Electron imports so it can be unit-tested in isolation.
 */

export const DEFAULT_MAX_CONCURRENT = 2;

export interface ReportSchedulerOptions {
  /** Maximum number of tasks allowed to run simultaneously (>= 1). */
  maxConcurrent?: number;
}

export interface ReportSchedulerStats {
  readonly maxConcurrent: number;
  readonly active: number;
  readonly queued: number;
  readonly inflight: number;
  readonly started: number;
  readonly completed: number;
  readonly failed: number;
  readonly deduped: number;
  readonly maxObservedConcurrent: number;
}

interface PendingEntry {
  key: string;
  task: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

export class ReportRequestScheduler {
  private readonly maxConcurrent: number;
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly queue: PendingEntry[] = [];
  private active = 0;
  private started = 0;
  private completed = 0;
  private failed = 0;
  private deduped = 0;
  private maxObservedConcurrent = 0;

  constructor(options: ReportSchedulerOptions = {}) {
    const maxConcurrent = options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT;
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
      throw new RangeError('maxConcurrent must be a positive integer');
    }
    this.maxConcurrent = maxConcurrent;
  }

  public run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing) {
      this.deduped += 1;
      return existing as Promise<T>;
    }

    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });

    const entry: PendingEntry = {
      key,
      task: () => task(),
      resolve: (value) => resolve(value as T),
      reject,
    };

    // Register before starting/queueing so concurrent calls for the same key
    // see the in-flight promise regardless of whether a slot is available.
    this.inflight.set(key, promise);

    if (this.active < this.maxConcurrent) {
      this.start(entry);
    } else {
      this.queue.push(entry);
    }

    return promise;
  }

  public getStats(): ReportSchedulerStats {
    return {
      maxConcurrent: this.maxConcurrent,
      active: this.active,
      queued: this.queue.length,
      inflight: this.inflight.size,
      started: this.started,
      completed: this.completed,
      failed: this.failed,
      deduped: this.deduped,
      maxObservedConcurrent: this.maxObservedConcurrent,
    };
  }

  private start(entry: PendingEntry): void {
    this.active += 1;
    this.started += 1;
    if (this.active > this.maxObservedConcurrent) {
      this.maxObservedConcurrent = this.active;
    }

    let execution: Promise<unknown>;
    try {
      execution = Promise.resolve(entry.task());
    } catch (err) {
      execution = Promise.reject(err);
    }

    execution.then(
      (value) => this.settle(entry, true, value),
      (reason) => this.settle(entry, false, reason)
    );
  }

  private settle(entry: PendingEntry, fulfilled: boolean, outcome: unknown): void {
    // Clear bookkeeping before waking waiters so re-entrant run(key) calls from
    // a completion handler start a new task instead of joining a settled one.
    this.inflight.delete(entry.key);
    this.active -= 1;
    if (fulfilled) {
      this.completed += 1;
    } else {
      this.failed += 1;
    }

    this.drain();

    if (fulfilled) {
      entry.resolve(outcome);
    } else {
      entry.reject(outcome);
    }
  }

  private drain(): void {
    while (this.active < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) {
        this.start(next);
      }
    }
  }
}
