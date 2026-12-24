/**
 * useCachedReport — data fetching hook with key-isolated state and freshness.
 *
 * Behavior:
 * - State is scoped to the current cache key. When options change, the hook
 *   immediately renders the new key's state (fresh successful cache entry,
 *   otherwise loading for autoFetch=true or idle for autoFetch=false) and
 *   ignores late responses from previous keys.
 * - Only validated successful results are cached and reused. Failed runs
 *   (non-zero exit, thrown exception, or failed `validate` such as invalid
 *   JSON) are never cached.
 * - On refresh failure, an existing successful result for the same key is
 *   preserved with its timestamp, and `error` exposes the failure. A first
 *   failure leaves `result` null and exposes `error`.
 * - `refresh()` forces a new CLI invocation (deduplicated per key while one is
 *   already in flight). Automatic resume refresh only applies to loaded
 *   queries containing today whose result is past its freshness TTL, and is
 *   triggered by the main-process `window:resumed` event (tray/system wake).
 *   Ordinary window focus/visibility never auto-refreshes loaded data; those
 *   events only recheck the local date in `useLocalToday`, so a real midnight
 *   rollover changes the query key and fetches the new day's query.
 * - With `autoFetch=false` nothing is requested until `refresh()` is called.
 * - Passing `options=null` disables the query completely: it never hydrates
 *   from cache, never invokes the CLI (including resume refreshes), and
 *   returns an empty idle state. This lets callers mount a fixed set of hooks
 *   without conditionally calling hooks across modes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CliExecutionResult, ReportOptions } from '@shared/types';
import {
  cacheKey,
  getCached,
  hasCached,
  relativeTime,
  setCached,
  shouldRefreshOnResume,
} from '@renderer/utils/report-cache';
import {
  applyQueryFailure,
  applyQuerySuccess,
  beginQueryRefresh,
  createInitialQueryState,
  failureFromException,
  isActiveQueryResponse,
  normalizeExecutionResult,
  selectQueryState,
  type ReportFailure,
  type ReportQueryState,
  type ReportValidator,
} from '@renderer/utils/report-query-state';
import { getTodayLocalDate } from '@renderer/utils/date-range';
import { useI18n } from '@renderer/i18n';

export type {
  ReportFailure,
  ReportFailureKind,
  ReportValidator,
} from '@renderer/utils/report-query-state';

export interface UseCachedReportResult {
  result: CliExecutionResult | null;
  /** Latest refresh failure for the current key (null after success/retry start). */
  error: ReportFailure | null;
  loading: boolean;
  lastUpdated: number | null;
  lastUpdatedLabel: string;
  fromCache: boolean;
  /** Force a fresh CLI invocation, bypassing and overwriting the cache. */
  refresh: () => Promise<void>;
}

const DISABLED_QUERY_KEY = '\u0000disabled-query';

function createDisabledQueryState(): ReportQueryState {
  return {
    key: DISABLED_QUERY_KEY,
    result: null,
    error: null,
    lastUpdated: null,
    loading: false,
  };
}

export function useCachedReport(
  options: ReportOptions | null,
  autoFetch = true,
  validate?: ReportValidator
): UseCachedReportResult {
  const { language } = useI18n();
  const enabled = options !== null;
  const key = enabled ? cacheKey(options) : DISABLED_QUERY_KEY;

  const [state, setState] = useState<ReportQueryState>(() =>
    enabled ? createInitialQueryState(key, autoFetch) : createDisabledQueryState()
  );
  // Render-time isolation: never expose a previous key's data under this key.
  const view = enabled ? selectQueryState(state, key, autoFetch) : createDisabledQueryState();

  // Current key for async response guards.
  const activeKeyRef = useRef(key);
  activeKeyRef.current = key;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Latest rendered state for event handlers (avoid stale closures).
  const latestRef = useRef<{ key: string; state: ReportQueryState }>({ key, state: view });
  latestRef.current = { key, state: view };

  // Deduplicate concurrent refreshes of the same key.
  const inflightRef = useRef(new Map<string, Promise<void>>());

  const refresh = useCallback((): Promise<void> => {
    const requestOptions = options;
    if (!requestOptions) return Promise.resolve();
    const requestKey = key;
    const existing = inflightRef.current.get(requestKey);
    if (existing) return existing;

    setState((previous) => beginQueryRefresh(previous, requestKey, autoFetch));

    let task: Promise<void>;
    task = (async () => {
      let success: { result: CliExecutionResult; timestamp: number } | null = null;
      let failure: ReportFailure | null = null;

      try {
        const execResult = await window.electronAPI.cli.generateReport(requestOptions);
        const normalized = normalizeExecutionResult(execResult, validate);
        if (normalized.ok) {
          const timestamp = Date.now();
          setCached(requestKey, {
            result: normalized.result,
            timestamp,
            options: requestOptions,
          });
          success = { result: normalized.result, timestamp };
        } else {
          failure = normalized.failure;
        }
      } catch (err) {
        failure = failureFromException(err);
      }

      if (success) {
        // Even if the user switched away, the validated success belongs to
        // this key's cache. Only the active key may update rendered state.
        if (isActiveQueryResponse(activeKeyRef.current, requestKey, mountedRef.current)) {
          const completed = success;
          setState(() =>
            applyQuerySuccess(requestKey, completed.result, completed.timestamp)
          );
        }
        return;
      }

      // Failed results are never cached and never overwrite active state for
      // a different key. Preserve any prior success for this key.
      if (!isActiveQueryResponse(activeKeyRef.current, requestKey, mountedRef.current)) return;
      const failed: ReportFailure = failure ?? {
        success: false,
        stdout: '',
        stderr: '',
        exitCode: -1,
        durationMs: 0,
        failureKind: 'exception',
      };
      setState((previous) =>
        applyQueryFailure(previous, requestKey, autoFetch, failed)
      );
    })().finally(() => {
      if (inflightRef.current.get(requestKey) === task) {
        inflightRef.current.delete(requestKey);
      }
    });

    inflightRef.current.set(requestKey, task);
    return task;
  }, [key, options, validate, autoFetch]);

  // Key transition: commit the new key's initial state (render already used
  // `view`) and auto-fetch only when enabled and no fresh cache exists.
  useEffect(() => {
    if (!options) {
      setState((previous) =>
        previous.key === DISABLED_QUERY_KEY ? previous : createDisabledQueryState()
      );
      return;
    }
    const initial = createInitialQueryState(key, autoFetch);
    setState((previous) => (previous.key === key ? previous : initial));
    if (autoFetch && initial.result === null) {
      void refresh();
    }
    // Intentionally keyed only on the cache key: a new request is triggered
    // by a key change, not by every render. `options`/`refresh` match the
    // render that produced this key.
  }, [key]);

  // Resume freshness for loaded queries that include today. Only the typed
  // main-process resume event refreshes data; ordinary focus/visibility is
  // handled by useLocalToday for date rollover detection only.
  useEffect(() => {
    const enabledOptions = options;
    if (!enabledOptions) return;
    const maybeRefresh = () => {
      const current = latestRef.current;
      if (!mountedRef.current || current.key !== key) return;
      if (current.state.loading) return;
      if (inflightRef.current.has(key)) return;
      const today = getTodayLocalDate();
      // A success that just landed may not have re-rendered `latestRef` yet.
      const cached = getCached(key);
      if (cached && !shouldRefreshOnResume(enabledOptions, cached.timestamp, today)) {
        return;
      }
      if (!shouldRefreshOnResume(enabledOptions, current.state.lastUpdated, today)) {
        return;
      }
      void refresh();
    };

    const offResumed = window.electronAPI?.window?.onResumed?.(() => {
      maybeRefresh();
    });

    return () => {
      offResumed?.();
    };
  }, [key, options, refresh]);

  return {
    result: view.result,
    error: view.error,
    loading: view.loading,
    lastUpdated: view.lastUpdated,
    lastUpdatedLabel: view.lastUpdated ? relativeTime(view.lastUpdated, language) : '',
    fromCache: enabled && !!view.result && !view.loading && hasCached(key),
    refresh,
  };
}
