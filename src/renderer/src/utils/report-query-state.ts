/**
 * Pure state transitions for a single cached-report query.
 *
 * Keeping these helpers outside React makes the key-isolation and failure
 * semantics easy to test: a state belonging to another cache key is never
 * returned for the current key, and failures never overwrite a last
 * successful result/timestamp.
 */
import type { CliExecutionResult } from '@shared/types';
import { getCached } from './report-cache';

export type ReportFailureKind = 'execution' | 'exception' | 'invalidOutput';

export interface ReportFailure extends CliExecutionResult {
  failureKind: ReportFailureKind;
}

export type ReportValidator = (result: CliExecutionResult) => boolean;

/** Whether an async response still belongs to the mounted active key. */
export function isActiveQueryResponse(
  activeKey: string,
  requestKey: string,
  mounted: boolean
): boolean {
  return mounted && activeKey === requestKey;
}

export interface ReportQueryState {
  key: string;
  result: CliExecutionResult | null;
  error: ReportFailure | null;
  lastUpdated: number | null;
  loading: boolean;
}

export type NormalizedExecution =
  | { ok: true; result: CliExecutionResult }
  | { ok: false; failure: ReportFailure };

/** Initial state for a key: hydrate a fresh success from cache or start empty. */
export function createInitialQueryState(key: string, autoFetch: boolean): ReportQueryState {
  const entry = getCached(key);
  if (entry) {
    return {
      key,
      result: entry.result,
      error: null,
      lastUpdated: entry.timestamp,
      loading: false,
    };
  }
  return {
    key,
    result: null,
    error: null,
    lastUpdated: null,
    loading: autoFetch,
  };
}

/**
 * Render-time selector: if state still belongs to another key, derive the
 * new key's initial view (fresh cache hit or empty/loading) immediately so a
 * previous key's numbers/timestamps are never rendered under the new key.
 */
export function selectQueryState(
  state: ReportQueryState,
  key: string,
  autoFetch: boolean
): ReportQueryState {
  return state.key === key ? state : createInitialQueryState(key, autoFetch);
}

export function beginQueryRefresh(
  state: ReportQueryState,
  key: string,
  autoFetch: boolean
): ReportQueryState {
  const base = state.key === key ? state : createInitialQueryState(key, autoFetch);
  return { ...base, key, error: null, loading: true };
}

export function applyQuerySuccess(
  _state: ReportQueryState,
  key: string,
  _autoFetch: boolean,
  result: CliExecutionResult,
  timestamp: number
): ReportQueryState {
  return {
    key,
    result,
    error: null,
    lastUpdated: timestamp,
    loading: false,
  };
}

/**
 * Apply a failure without discarding an existing successful result or its
 * timestamp. A first failure leaves result/lastUpdated empty.
 */
export function applyQueryFailure(
  state: ReportQueryState,
  key: string,
  autoFetch: boolean,
  failure: ReportFailure
): ReportQueryState {
  const base = state.key === key ? state : createInitialQueryState(key, autoFetch);
  return { ...base, key, error: failure, loading: false };
}

/** Validate an execution result; successful-but-invalid JSON becomes a failure. */
export function normalizeExecutionResult(
  execResult: CliExecutionResult | null | undefined,
  validate?: ReportValidator
): NormalizedExecution {
  if (!execResult || execResult.success !== true) {
    const base: CliExecutionResult = execResult ?? {
      success: false,
      stdout: '',
      stderr: '',
      exitCode: -1,
      durationMs: 0,
    };
    return {
      ok: false,
      failure: { ...base, success: false, failureKind: 'execution' },
    };
  }
  if (validate) {
    let valid = false;
    try {
      valid = validate(execResult) === true;
    } catch {
      valid = false;
    }
    if (!valid) {
      return {
        ok: false,
        failure: { ...execResult, success: false, failureKind: 'invalidOutput' },
      };
    }
  }
  return { ok: true, result: execResult };
}

export function failureFromException(err: unknown): ReportFailure {
  return {
    success: false,
    stdout: '',
    stderr: err instanceof Error ? err.message : String(err),
    exitCode: -1,
    durationMs: 0,
    failureKind: 'exception',
  };
}
