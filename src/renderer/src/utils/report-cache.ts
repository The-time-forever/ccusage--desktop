/**
 * In-memory report cache.
 *
 * Keys are derived from ReportOptions so that switching agent / period / filters
 * always produces a fresh entry, while re-mounting a page with the same options
 * reuses the cached CliExecutionResult without re-invoking the CLI binary.
 *
 * The cache is intentionally process-scoped (a module-level Map). It does not
 * persist across app restarts — that keeps memory bounded and avoids stale
 * data surviving a binary upgrade. Users trigger refresh explicitly via the
 * update button.
 */
import type { CliExecutionResult, ReportOptions, Language } from '@shared/types';

export interface CacheEntry {
  result: CliExecutionResult;
  timestamp: number;
  options: ReportOptions;
}

const store = new Map<string, CacheEntry>();

/** Build a stable cache key from the report options. */
export function cacheKey(options: ReportOptions): string {
  return JSON.stringify({
    agent: options.agent ?? '',
    period: options.period ?? '',
    since: options.since ?? '',
    until: options.until ?? '',
    project: options.project ?? '',
    json: options.json ?? false,
  });
}

export function getCached(key: string): CacheEntry | undefined {
  return store.get(key);
}

export function setCached(key: string, entry: CacheEntry): void {
  store.set(key, entry);
}

export function hasCached(key: string): boolean {
  return store.has(key);
}

export function clearCached(key: string): boolean {
  return store.delete(key);
}

/** Drop every cached entry. Useful after a binary path change. */
export function clearAll(): void {
  store.clear();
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
