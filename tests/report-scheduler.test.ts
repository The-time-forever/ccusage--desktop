import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_CONCURRENT,
  ReportRequestScheduler,
  createReportScheduler,
} from '../src/main/report-scheduler';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('ReportRequestScheduler', () => {
  it('defaults to a bounded concurrency of at least two', () => {
    expect(DEFAULT_MAX_CONCURRENT).toBeGreaterThanOrEqual(2);
    expect(createReportScheduler().getStats().maxConcurrent).toBe(DEFAULT_MAX_CONCURRENT);
  });

  it('rejects invalid maxConcurrent values', () => {
    expect(() => new ReportRequestScheduler({ maxConcurrent: 0 })).toThrow(RangeError);
    expect(() => new ReportRequestScheduler({ maxConcurrent: -1 })).toThrow(RangeError);
    expect(() => new ReportRequestScheduler({ maxConcurrent: 1.5 })).toThrow(RangeError);
  });

  it('coalesces concurrent requests with the same key into one task and promise', async () => {
    const scheduler = new ReportRequestScheduler({ maxConcurrent: 2 });
    let calls = 0;
    const gate = deferred<string>();
    const task = (): Promise<string> => {
      calls += 1;
      return gate.promise;
    };

    const first = scheduler.run('daily:last=7', task);
    const second = scheduler.run('daily:last=7', task);
    const third = scheduler.run('daily:last=7', () => Promise.resolve('other'));

    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(calls).toBe(1);
    expect(scheduler.getStats()).toMatchObject({
      active: 1,
      queued: 0,
      inflight: 1,
      started: 1,
      deduped: 2,
      completed: 0,
      failed: 0,
      maxObservedConcurrent: 1,
    });

    gate.resolve('report');
    await expect(first).resolves.toBe('report');
    await expect(second).resolves.toBe('report');
    await flush();

    expect(scheduler.getStats()).toMatchObject({
      active: 0,
      queued: 0,
      inflight: 0,
      started: 1,
      deduped: 2,
      completed: 1,
      failed: 0,
    });
  });

  it('starts a new task for the same key after the previous one settles', async () => {
    const scheduler = new ReportRequestScheduler({ maxConcurrent: 1 });

    const first = scheduler.run('same-key', async () => 'first');
    await expect(first).resolves.toBe('first');
    await flush();
    expect(scheduler.getStats()).toMatchObject({ inflight: 0, active: 0, started: 1 });

    const second = scheduler.run('same-key', async () => 'second');
    await expect(second).resolves.toBe('second');
    await flush();

    expect(scheduler.getStats()).toMatchObject({
      active: 0,
      queued: 0,
      inflight: 0,
      started: 2,
      completed: 2,
      deduped: 0,
      maxObservedConcurrent: 1,
    });
  });

  it('bounds concurrency and drains queued keys in FIFO order', async () => {
    const scheduler = new ReportRequestScheduler({ maxConcurrent: 2 });
    const gates = new Map<string, Deferred<string>>();
    const launched: string[] = [];

    const runKey = (key: string): Promise<string> => {
      const gate = deferred<string>();
      gates.set(key, gate);
      return scheduler.run(key, () => {
        launched.push(key);
        return gate.promise;
      });
    };

    const pa = runKey('a');
    const pb = runKey('b');
    const pc = runKey('c');
    const pd = runKey('d');

    expect(launched).toEqual(['a', 'b']);
    expect(scheduler.getStats()).toMatchObject({
      active: 2,
      queued: 2,
      inflight: 4,
      started: 2,
      maxObservedConcurrent: 2,
    });

    // Finishing the second active key frees one slot; FIFO starts "c" next.
    gates.get('b')?.resolve('b');
    await expect(pb).resolves.toBe('b');
    await flush();
    expect(launched).toEqual(['a', 'b', 'c']);
    expect(scheduler.getStats()).toMatchObject({
      active: 2,
      queued: 1,
      inflight: 3,
      started: 3,
      completed: 1,
      maxObservedConcurrent: 2,
    });

    gates.get('a')?.resolve('a');
    await expect(pa).resolves.toBe('a');
    await flush();
    expect(launched).toEqual(['a', 'b', 'c', 'd']);
    expect(scheduler.getStats()).toMatchObject({
      active: 2,
      queued: 0,
      inflight: 2,
      started: 4,
      completed: 2,
      maxObservedConcurrent: 2,
    });

    gates.get('c')?.resolve('c');
    gates.get('d')?.resolve('d');
    await expect(pc).resolves.toBe('c');
    await expect(pd).resolves.toBe('d');
    await flush();

    expect(scheduler.getStats()).toMatchObject({
      active: 0,
      queued: 0,
      inflight: 0,
      started: 4,
      completed: 4,
      failed: 0,
      maxObservedConcurrent: 2,
    });
  });

  it('dedupes a queued key without consuming an extra queue entry', async () => {
    const scheduler = new ReportRequestScheduler({ maxConcurrent: 1 });
    const blocker = deferred<string>();
    const queuedGate = deferred<string>();
    let queuedCalls = 0;

    const blockerPromise = scheduler.run('blocker', () => blocker.promise);
    const queuedTask = (): Promise<string> => {
      queuedCalls += 1;
      return queuedGate.promise;
    };
    const first = scheduler.run('queued', queuedTask);
    const second = scheduler.run('queued', () => Promise.resolve('ignored'));

    expect(second).toBe(first);
    expect(queuedCalls).toBe(0);
    expect(scheduler.getStats()).toMatchObject({
      active: 1,
      queued: 1,
      inflight: 2,
      started: 1,
      deduped: 1,
    });

    blocker.resolve('blocker');
    await expect(blockerPromise).resolves.toBe('blocker');
    await flush();
    expect(queuedCalls).toBe(1);
    expect(scheduler.getStats()).toMatchObject({
      active: 1,
      queued: 0,
      started: 2,
      deduped: 1,
    });

    queuedGate.resolve('queued');
    await expect(first).resolves.toBe('queued');
    await flush();
    expect(scheduler.getStats()).toMatchObject({
      active: 0,
      queued: 0,
      inflight: 0,
      started: 2,
      completed: 2,
      deduped: 1,
    });
  });

  it('clears inflight and continues the queue after a rejected task', async () => {
    const scheduler = new ReportRequestScheduler({ maxConcurrent: 1 });
    const gate = deferred<string>();
    let nextLaunched = false;

    const failing = scheduler.run('failing', () => Promise.reject(new Error('boom')));
    const next = scheduler.run('next', () => {
      nextLaunched = true;
      return gate.promise;
    });

    await expect(failing).rejects.toThrow('boom');
    await flush();

    expect(nextLaunched).toBe(true);
    expect(scheduler.getStats()).toMatchObject({
      active: 1,
      queued: 0,
      inflight: 1,
      started: 2,
      completed: 0,
      failed: 1,
      maxObservedConcurrent: 1,
    });

    gate.resolve('ok');
    await expect(next).resolves.toBe('ok');
    await flush();

    // The failed key is usable again once settled.
    const retried = scheduler.run('failing', async () => 'recovered');
    await expect(retried).resolves.toBe('recovered');
    await flush();
    expect(scheduler.getStats()).toMatchObject({
      active: 0,
      queued: 0,
      inflight: 0,
      started: 3,
      completed: 2,
      failed: 1,
    });
  });

  it('handles a task that throws synchronously and keeps draining', async () => {
    const scheduler = new ReportRequestScheduler({ maxConcurrent: 1 });

    const thrown = scheduler.run('sync-throw', () => {
      throw new Error('sync boom');
    });
    const following = scheduler.run('following', async () => 'after');

    await expect(thrown).rejects.toThrow('sync boom');
    await expect(following).resolves.toBe('after');
    await flush();

    expect(scheduler.getStats()).toMatchObject({
      active: 0,
      queued: 0,
      inflight: 0,
      started: 2,
      completed: 1,
      failed: 1,
      maxObservedConcurrent: 1,
    });
  });

  it('never exceeds maxConcurrent under an interleaved workload', async () => {
    const scheduler = new ReportRequestScheduler({ maxConcurrent: 3 });
    let live = 0;
    let peak = 0;
    let completed = 0;

    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        scheduler.run(`key-${index}`, async () => {
          live += 1;
          peak = Math.max(peak, live);
          await flush();
          live -= 1;
          completed += 1;
          return index;
        })
      )
    );

    await flush();
    expect(results).toEqual(Array.from({ length: 12 }, (_, index) => index));
    expect(completed).toBe(12);
    expect(peak).toBeLessThanOrEqual(3);
    expect(scheduler.getStats()).toMatchObject({
      active: 0,
      queued: 0,
      inflight: 0,
      started: 12,
      completed: 12,
      failed: 0,
      maxObservedConcurrent: peak,
    });
  });
});
