/**
 * In-memory report cache.
 *
 * Keys are derived from ReportOptions so that switching agent / period / filters
 * always produces a fresh entry, while re-mounting a page with the same options
 * reuses the cached CliExecutionResult without re-invoking the CLI binary.
 *
 * The cache is intentionally process-scoped (a module-level Map). It does not
 * persist across app restarts — that keeps memory bounded and avoids stale
 * data surviving a binary upgrade.
 *
 * Freshness:
 * - Only validated successful results are cached. Failures are never stored.
 * - Queries that include today become stale quickly (TODAY_CACHE_TTL_MS, 60s)
 *   because today's usage keeps changing while the app sits in the tray.
 * - Historical queries (until < today) stay fresh longer (HISTORICAL_CACHE_TTL_MS,
 *   30 minutes) because completed days no longer change.
 * - Expired entries are deleted lazily whenever they are read.
 *
 * Memory bounds (LRU):
 * - At most CACHE_MAX_ENTRIES entries and CACHE_MAX_BYTES estimated payload
 *   bytes are retained. Reads refresh recency; inserts evict the oldest
 *   entries until both limits hold.
 * - A single result larger than CACHE_MAX_BYTES is never stored, so one huge
 *   report cannot defeat the byte cap.
 */
import type { CliExecutionResult, ReportOptions, Language } from '@shared/types';
import { getTodayLocalDate, isValidIsoDate } from './date-range';

export interface CacheEntry {
  result: CliExecutionResult;
  timestamp: number;
  options: ReportOptions;
}

/** Freshness window for queries whose range includes today's local date. */
export const TODAY_CACHE_TTL_MS = 60_000;
/** Freshness window for queries that end before today's local date. */
export const HISTORICAL_CACHE_TTL_MS = 30 * 60_000;
/** Maximum number of cached report results kept in memory. */
export const CACHE_MAX_ENTRIES = 60;
/** Maximum estimated payload bytes kept across all cached results (16 MiB). */
export const CACHE_MAX_BYTES = 16 * 1024 * 1024;

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function utf8ByteLength(value: string | undefined | null): number {
  if (!value) return 0;
  if (textEncoder) return textEncoder.encode(value).length;
  // Fallback for runtimes without TextEncoder. Mirrors UTF-8 byte counts,
  // including surrogate pairs (lone surrogates encode as U+FFFD, 3 bytes).
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Estimate the payload bytes charged to the cache for one entry.
 *
 * Caliber: counts only the result's two main string payloads (`stdout` +
 * `stderr`) as UTF-8 bytes. Map keys, options, numbers and JS object/string
 * overhead are excluded; this is a stable proxy for bounding large CLI JSON
 * outputs, not an exact heap measurement.
 */
export function estimateEntryBytes(entry: Pick<CacheEntry, 'result'>): number {
  return utf8ByteLength(entry.result.stdout) + utf8ByteLength(entry.result.stderr);
}

interface StoredEntry {
  entry: CacheEntry;
  bytes: number;
}

export interface CacheStats {
  entries: number;
  totalBytes: number;
}

// Map iteration order is insertion order. Fresh reads delete and re-insert the
// key at the end, so the first key is always the least recently used.
const store = new Map<string, StoredEntry>();
let totalBytes = 0;

function deleteStored(key: string): boolean {
  const stored = store.get(key);
  if (!stored) return false;
  store.delete(key);
  totalBytes = Math.max(0, totalBytes - stored.bytes);
  return true;
}

function evictOverflow(): void {
  while (store.size > CACHE_MAX_ENTRIES || totalBytes > CACHE_MAX_BYTES) {
    const oldest = store.keys().next();
    if (oldest.done) break;
    deleteStored(oldest.value);
  }
}

/** Build a stable cache key from the report options. */
export function cacheKey(options: ReportOptions): string {
  return JSON.stringify({
    agent: options.agent ?? '',
    period: options.period ?? '',
    since: options.since ?? '',
    until: options.until ?? '',
    project: options.project ?? '',
    json: options.json ?? false,
    byAgent: options.byAgent ?? false,
  });
}

/** True only for a successful CLI response. */
export function isSuccessResult(
  result: CliExecutionResult | null | undefined
): result is CliExecutionResult {
  return !!result && result.success === true;
}

/**
 * Whether a query can still gain new data today.
 *
 * A query ending before today is purely historical. A query starting after
 * today cannot include today either. Missing/invalid bounds are treated as
 * "may include today" so they get the shorter TTL (conservative).
 */
export function reportIncludesToday(options: ReportOptions, today: string): boolean {
  if (typeof options.until === 'string' && isValidIsoDate(options.until) && options.until < today) {
    return false;
  }
  if (typeof options.since === 'string' && isValidIsoDate(options.since) && options.since > today) {
    return false;
  }
  return true;
}

/** Freshness TTL in milliseconds for a query on the given local date. */
export function getCacheTtl(options: ReportOptions, today: string = getTodayLocalDate()): number {
  return reportIncludesToday(options, today) ? TODAY_CACHE_TTL_MS : HISTORICAL_CACHE_TTL_MS;
}

/** Whether a cache entry may still be reused. Failed entries are never fresh. */
export function isEntryFresh(
  entry: CacheEntry,
  today: string = getTodayLocalDate(),
  now: number = Date.now()
): boolean {
  if (!isSuccessResult(entry.result)) return false;
  const age = now - entry.timestamp;
  return age < getCacheTtl(entry.options, today);
}

/** Whether a successful result timestamp is older than the freshness window. */
export function isReportStale(
  lastUpdated: number | null,
  options: ReportOptions,
  today: string = getTodayLocalDate(),
  now: number = Date.now()
): boolean {
  if (lastUpdated === null) return true;
  return now - lastUpdated >= getCacheTtl(options, today);
}

/**
 * Resume auto-refresh decision: only queries that include today and already
 * have a loaded successful result that is past its freshness TTL.
 * Never-loaded queries (e.g. the on-demand heat map) stay idle.
 */
export function shouldRefreshOnResume(
  options: ReportOptions,
  lastUpdated: number | null,
  today: string = getTodayLocalDate(),
  now: number = Date.now()
): boolean {
  if (lastUpdated === null) return false;
  if (!reportIncludesToday(options, today)) return false;
  return isReportStale(lastUpdated, options, today, now);
}

/** Return a fresh entry, deleting it when expired or unsuccessful. */
export function getCached(
  key: string,
  today: string = getTodayLocalDate(),
  now: number = Date.now()
): CacheEntry | undefined {
  const stored = store.get(key);
  if (!stored) return undefined;
  if (!isEntryFresh(stored.entry, today, now)) {
    deleteStored(key);
    return undefined;
  }
  // Move to the most-recently-used end of the Map.
  store.delete(key);
  store.set(key, stored);
  return stored.entry;
}

/** Store a successful result. Failed results are rejected defensively. */
export function setCached(key: string, entry: CacheEntry): void {
  if (!entry || !isSuccessResult(entry.result)) return;
  const bytes = estimateEntryBytes(entry);
  // Overwriting an existing key adjusts byte accounting before re-inserting.
  deleteStored(key);
  if (bytes > CACHE_MAX_BYTES) return;
  store.set(key, { entry, bytes });
  totalBytes += bytes;
  evictOverflow();
}

export function hasCached(
  key: string,
  today: string = getTodayLocalDate(),
  now: number = Date.now()
): boolean {
  return getCached(key, today, now) !== undefined;
}

export function clearCached(key: string): boolean {
  return deleteStored(key);
}

/** Drop every cached entry. Useful after a binary path change. */
export function clearAll(): void {
  store.clear();
  totalBytes = 0;
}

/** Current bounded-cache occupancy for diagnostics and tests. */
export function getCacheStats(): CacheStats {
  return { entries: store.size, totalBytes };
}

/** Localized relative time, e.g. "3 min ago" / "3分钟前". */
export function relativeTime(timestamp: number | null, language: Language = 'en'): string {
  if (!timestamp) return '';
  const diff = Date.now() - timestamp;
  if (diff < 5_000) return language === 'zh-CN' ? '刚刚' : 'just now';
  const formatter = new Intl.RelativeTimeFormat(language, { numeric: 'auto', style: 'short' });
  if (diff < 60_000) return formatter.format(-Math.floor(diff / 1000), 'second');
  if (diff < 3_600_000) return formatter.format(-Math.floor(diff / 60_000), 'minute');
  if (diff < 86_400_000) return formatter.format(-Math.floor(diff / 3_600_000), 'hour');
  return new Date(timestamp).toLocaleDateString(language);
}
