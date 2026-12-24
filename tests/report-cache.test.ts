import { beforeEach, describe, expect, it } from 'vitest';
import type { CliExecutionResult, ReportOptions } from '@shared/types';
import type { CacheEntry } from '@renderer/utils/report-cache';
import {
  CACHE_MAX_BYTES,
  CACHE_MAX_ENTRIES,
  HISTORICAL_CACHE_TTL_MS,
  TODAY_CACHE_TTL_MS,
  cacheKey,
  clearAll,
  clearCached,
  estimateEntryBytes,
  getCacheStats,
  getCached,
  hasCached,
  setCached,
} from '@renderer/utils/report-cache';
import { addDays } from '@renderer/utils/date-range';
import { makeResult } from './fixtures';

const TODAY = '2026-12-24';
const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);

function historicalOptions(
  since = '2026-12-14',
  until = '2026-12-20'
): ReportOptions {
  return { agent: 'claude', period: 'daily', since, until, json: true };
}

function todayOptions(): ReportOptions {
  return {
    agent: 'claude',
    period: 'daily',
    since: '2026-12-01',
    until: TODAY,
    json: true,
  };
}

function makeCacheEntry(
  options: ReportOptions,
  stdout = '{"ok":true}',
  overrides: Partial<CliExecutionResult> = {},
  timestamp = NOW
): CacheEntry {
  return {
    result: makeResult({ stdout, ...overrides }),
    timestamp,
    options,
  };
}

function bytesFor(stdout: string, stderr = ''): number {
  return estimateEntryBytes(
    makeCacheEntry(historicalOptions(), stdout, { stderr })
  );
}

beforeEach(() => {
  clearAll();
});

describe('report cache bounds and LRU eviction', () => {
  it('estimates payload bytes from stdout and stderr as UTF-8', () => {
    expect(bytesFor('')).toBe(0);
    expect(bytesFor('abc', 'de')).toBe(5);
    expect(bytesFor('你', '')).toBe(3);
    expect(bytesFor('😀', 'é')).toBe(4 + 2);
  });

  it('keeps byAgent in the cache key', () => {
    const base = historicalOptions();
    expect(cacheKey({ ...base, byAgent: true })).not.toBe(cacheKey(base));
    expect(cacheKey({ ...base })).toBe(cacheKey(base));
  });

  it('evicts least recently used entries when entry count exceeds the limit', () => {
    const overflow = 5;
    const total = CACHE_MAX_ENTRIES + overflow;
    for (let i = 0; i < total; i += 1) {
      setCached(
        `entry-${i}`,
        makeCacheEntry(historicalOptions(), `payload-${i}`)
      );
      expect(getCacheStats().entries).toBeLessThanOrEqual(CACHE_MAX_ENTRIES);
    }

    let expectedBytes = 0;
    for (let i = overflow; i < total; i += 1) {
      expectedBytes += bytesFor(`payload-${i}`);
    }
    expect(getCacheStats()).toEqual({
      entries: CACHE_MAX_ENTRIES,
      totalBytes: expectedBytes,
    });

    for (let i = 0; i < overflow; i += 1) {
      expect(getCached(`entry-${i}`, TODAY, NOW)).toBeUndefined();
    }
    expect(getCached(`entry-${overflow}`, TODAY, NOW)).toBeDefined();
    expect(getCached(`entry-${total - 1}`, TODAY, NOW)).toBeDefined();
  });

  it('refreshes LRU order on getCached and hasCached hits', () => {
    for (let i = 0; i < CACHE_MAX_ENTRIES; i += 1) {
      setCached(
        `entry-${i}`,
        makeCacheEntry(historicalOptions(), `payload-${i}`)
      );
    }

    expect(getCached('entry-0', TODAY, NOW)).toBeDefined();
    setCached('overflow-get', makeCacheEntry(historicalOptions(), 'overflow'));
    expect(getCacheStats().entries).toBe(CACHE_MAX_ENTRIES);
    expect(getCached('entry-0', TODAY, NOW)).toBeDefined();
    expect(getCached('entry-1', TODAY, NOW)).toBeUndefined();
    expect(getCached('overflow-get', TODAY, NOW)).toBeDefined();

    clearAll();
    for (let i = 0; i < CACHE_MAX_ENTRIES; i += 1) {
      setCached(
        `entry-${i}`,
        makeCacheEntry(historicalOptions(), `payload-${i}`)
      );
    }
    expect(hasCached('entry-3', TODAY, NOW)).toBe(true);
    setCached('overflow-has', makeCacheEntry(historicalOptions(), 'overflow'));
    expect(getCached('entry-0', TODAY, NOW)).toBeUndefined();
    expect(getCached('entry-3', TODAY, NOW)).toBeDefined();
  });

  it('enforces the byte cap and evicts the least recently used entries', () => {
    const chunk = 5 * 1024 * 1024;
    const payload = 'x'.repeat(chunk);
    expect(bytesFor(payload)).toBe(chunk);
    expect(chunk * 3).toBeLessThanOrEqual(CACHE_MAX_BYTES);
    expect(chunk * 4).toBeGreaterThan(CACHE_MAX_BYTES);

    setCached('big-a', makeCacheEntry(historicalOptions(), payload));
    setCached('big-b', makeCacheEntry(historicalOptions(), payload));
    setCached('big-c', makeCacheEntry(historicalOptions(), payload));
    expect(getCacheStats()).toEqual({ entries: 3, totalBytes: chunk * 3 });

    // Refresh big-a so big-b becomes the least recently used entry.
    expect(getCached('big-a', TODAY, NOW)).toBeDefined();
    setCached('big-d', makeCacheEntry(historicalOptions(), payload));

    expect(getCacheStats()).toEqual({
      entries: 3,
      totalBytes: chunk * 3,
    });
    expect(getCacheStats().totalBytes).toBeLessThanOrEqual(CACHE_MAX_BYTES);
    expect(getCached('big-a', TODAY, NOW)).toBeDefined();
    expect(getCached('big-b', TODAY, NOW)).toBeUndefined();
    expect(getCached('big-c', TODAY, NOW)).toBeDefined();
    expect(getCached('big-d', TODAY, NOW)).toBeDefined();
  });

  it('does not cache a single entry larger than the byte cap', () => {
    const small = makeCacheEntry(historicalOptions(), 'small-payload');
    setCached('kept', small);
    const oversize = 'x'.repeat(CACHE_MAX_BYTES + 1);
    setCached('huge', makeCacheEntry(historicalOptions(), oversize));

    expect(getCacheStats()).toEqual({
      entries: 1,
      totalBytes: estimateEntryBytes(small),
    });
    expect(getCached('huge', TODAY, NOW)).toBeUndefined();
    expect(getCached('kept', TODAY, NOW)).toBe(small);

    // Overwriting an existing key with an oversize result drops the old entry
    // instead of leaving stale data or violating the byte cap.
    setCached('kept', makeCacheEntry(historicalOptions(), oversize));
    expect(getCacheStats()).toEqual({ entries: 0, totalBytes: 0 });
    expect(getCached('kept', TODAY, NOW)).toBeUndefined();
  });

  it('adjusts byte accounting when overwriting an existing key', () => {
    setCached(
      'same-key',
      makeCacheEntry(historicalOptions(), 'a'.repeat(100))
    );
    expect(getCacheStats()).toEqual({
      entries: 1,
      totalBytes: bytesFor('a'.repeat(100)),
    });

    const replacement = makeCacheEntry(
      historicalOptions(),
      'b'.repeat(250),
      { stderr: 'e'.repeat(20) }
    );
    setCached('same-key', replacement);
    expect(getCacheStats()).toEqual({
      entries: 1,
      totalBytes: 270,
    });
    expect(getCached('same-key', TODAY, NOW)).toBe(replacement);

    setCached('same-key', makeCacheEntry(historicalOptions(), 'short'));
    expect(getCacheStats()).toEqual({
      entries: 1,
      totalBytes: bytesFor('short'),
    });
  });

  it('deletes expired entries on read and updates occupancy', () => {
    const historicalKey = cacheKey(historicalOptions());
    const todayKey = cacheKey(todayOptions());
    const timestamp = NOW - TODAY_CACHE_TTL_MS;
    const historicalEntry = makeCacheEntry(
      historicalOptions(),
      'historical',
      {},
      timestamp
    );
    const todayEntry = makeCacheEntry(todayOptions(), 'today', {}, timestamp);

    setCached(historicalKey, historicalEntry);
    setCached(todayKey, todayEntry);
    expect(getCacheStats()).toEqual({
      entries: 2,
      totalBytes:
        estimateEntryBytes(historicalEntry) + estimateEntryBytes(todayEntry),
    });

    // The today-inclusive query expires after 60s; the historical one stays
    // fresh at the same age.
    expect(getCached(todayKey, TODAY, NOW)).toBeUndefined();
    expect(getCacheStats()).toEqual({
      entries: 1,
      totalBytes: estimateEntryBytes(historicalEntry),
    });
    expect(getCached(historicalKey, TODAY, NOW)).toBe(historicalEntry);

    // Past the historical TTL, lazy read removes the remaining entry too.
    expect(
      getCached(historicalKey, TODAY, NOW + HISTORICAL_CACHE_TTL_MS)
    ).toBeUndefined();
    expect(getCacheStats()).toEqual({ entries: 0, totalBytes: 0 });
  });

  it('never caches failed results and preserves an existing success', () => {
    const failed = makeCacheEntry(historicalOptions(), '', {
      success: false,
      exitCode: 1,
      stderr: 'boom',
    });
    setCached('failed', failed);
    expect(getCacheStats()).toEqual({ entries: 0, totalBytes: 0 });
    expect(getCached('failed', TODAY, NOW)).toBeUndefined();

    const good = makeCacheEntry(historicalOptions(), 'good');
    setCached('failed', good);
    setCached('failed', failed);
    expect(getCached('failed', TODAY, NOW)).toBe(good);
    expect(getCacheStats()).toEqual({
      entries: 1,
      totalBytes: estimateEntryBytes(good),
    });
  });

  it('clears entries and byte stats via clearCached and clearAll', () => {
    const a = makeCacheEntry(historicalOptions(), 'a'.repeat(40));
    const b = makeCacheEntry(historicalOptions(), 'b'.repeat(80));
    setCached('a', a);
    setCached('b', b);

    expect(clearCached('a')).toBe(true);
    expect(clearCached('missing')).toBe(false);
    expect(getCacheStats()).toEqual({
      entries: 1,
      totalBytes: estimateEntryBytes(b),
    });

    clearAll();
    expect(getCacheStats()).toEqual({ entries: 0, totalBytes: 0 });
    expect(getCached('b', TODAY, NOW)).toBeUndefined();

    const c = makeCacheEntry(historicalOptions(), 'c'.repeat(20));
    setCached('c', c);
    expect(getCacheStats()).toEqual({
      entries: 1,
      totalBytes: estimateEntryBytes(c),
    });
  });

  it('keeps occupancy bounded across many distinct date-range queries', () => {
    const payload = 'x'.repeat(300 * 1024);
    const payloadBytes = bytesFor(payload);
    const queries: ReportOptions[] = [];
    const totalQueries = 100;

    for (let i = 0; i < totalQueries; i += 1) {
      const until = addDays(TODAY, -(i + 2));
      const since = addDays(until, -6);
      const options: ReportOptions = {
        agent: i % 2 === 0 ? 'claude' : 'codex',
        period: 'daily',
        since,
        until,
        json: true,
      };
      queries.push(options);
      setCached(cacheKey(options), makeCacheEntry(options, payload));

      const stats = getCacheStats();
      expect(stats.entries).toBeLessThanOrEqual(CACHE_MAX_ENTRIES);
      expect(stats.totalBytes).toBeLessThanOrEqual(CACHE_MAX_BYTES);
    }

    const stats = getCacheStats();
    expect(stats.entries).toBeGreaterThan(0);
    expect(stats.entries).toBeLessThan(totalQueries);
    expect(stats.totalBytes).toBe(stats.entries * payloadBytes);
    expect(stats.totalBytes).toBeLessThanOrEqual(CACHE_MAX_BYTES);

    const firstKey = cacheKey(queries[0]);
    const lastKey = cacheKey(queries[totalQueries - 1]);
    expect(getCached(firstKey, TODAY, NOW)).toBeUndefined();
    expect(getCached(lastKey, TODAY, NOW)).toBeDefined();
  });
});
