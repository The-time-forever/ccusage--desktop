/**
 * useCachedReport — data fetching hook with in-memory caching.
 *
 * Behavior:
 * - On mount / options change: if a cache entry exists for the given options,
 *   it is used immediately (no CLI invocation, no loading state).
 * - If no cache entry exists and `autoFetch` is true (default), a single fetch
 *   is fired automatically. When `autoFetch` is false, the caller must invoke
 *   `refresh()` explicitly (used by the Reports page).
 * - Subsequent re-renders with the same options never re-fetch.
 * - `refresh()` forces a new CLI invocation and updates the cache.
 *
 * This satisfies the requirement: data is only re-read when the user clicks
 * the update button, or when the options genuinely change (and only then if
 * autoFetch is enabled).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CliExecutionResult, ReportOptions } from '@shared/types';
import {
  cacheKey,
  getCached,
  hasCached,
  relativeTime,
  setCached,
} from '@renderer/utils/report-cache';

export interface UseCachedReportResult {
  result: CliExecutionResult | null;
  loading: boolean;
  lastUpdated: number | null;
  lastUpdatedLabel: string;
  fromCache: boolean;
  /** Force a fresh CLI invocation, bypassing and overwriting the cache. */
  refresh: () => Promise<void>;
}

export function useCachedReport(
  options: ReportOptions,
  autoFetch = true
): UseCachedReportResult {
  const key = cacheKey(options);

  const [result, setResult] = useState<CliExecutionResult | null>(() => {
    const entry = getCached(key);
    return entry ? entry.result : null;
  });
  const [loading, setLoading] = useState<boolean>(() => autoFetch && !hasCached(key));
  const [lastUpdated, setLastUpdated] = useState<number | null>(() => {
    const entry = getCached(key);
    return entry ? entry.timestamp : null;
  });
  const [label, setLabel] = useState<string>(() => {
    const entry = getCached(key);
    return entry ? relativeTime(entry.timestamp) : '';
  });

  // Track the in-flight request so a rapid option change does not race.
  const inflight = useRef<Promise<CliExecutionResult> | null>(null);
  // Track the current key so stale closures from a previous key are ignored.
  const activeKey = useRef(key);
  activeKey.current = key;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const promise = window.electronAPI.cli.generateReport(options);
      inflight.current = promise;
      const execResult = await promise;
      // Ignore the result if the options changed while we were waiting.
      if (activeKey.current !== key) return;
      const ts = Date.now();
      setCached(key, { result: execResult, timestamp: ts, options });
      setResult(execResult);
      setLastUpdated(ts);
      setLabel(relativeTime(ts));
    } catch (err) {
      if (activeKey.current !== key) return;
      setResult({
        success: false,
        stdout: '',
        stderr: err instanceof Error ? err.message : String(err),
        exitCode: -1,
        durationMs: 0,
      });
    } finally {
      if (activeKey.current === key) {
        setLoading(false);
        inflight.current = null;
      }
    }
  }, [key, options]);

  // When the key changes, hydrate from cache if available. Only auto-fetch
  // when autoFetch is true and there is no cache entry.
  useEffect(() => {
    if (hasCached(key)) {
      const entry = getCached(key)!;
      setResult(entry.result);
      setLastUpdated(entry.timestamp);
      setLabel(relativeTime(entry.timestamp));
      setLoading(false);
      return;
    }
    if (autoFetch) {
      refresh();
    } else {
      // No cache and no auto-fetch: clear stale state from a previous key.
      setResult(null);
      setLoading(false);
      setLastUpdated(null);
      setLabel('');
    }
  }, [key]);

  return {
    result,
    loading,
    lastUpdated,
    lastUpdatedLabel: label,
    fromCache: !!result && !loading && hasCached(key),
    refresh,
  };
}
