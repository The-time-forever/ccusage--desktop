import { describe, expect, it } from 'vitest';
import {
  deriveTrendCoordination,
  getDashboardDisplayRange,
  planDashboardQueries,
  type TrendCoordinationInput,
} from '@renderer/utils/dashboard-query-plan';
import type { ReportFailure } from '@renderer/utils/report-query-state';
import { makeResult } from './fixtures';

const today = '2026-12-24';
const monthStart = '2026-12-01';

function makeFailure(): ReportFailure {
  return {
    ...makeResult({ success: false, exitCode: 1, stderr: 'synthetic failure' }),
    failureKind: 'execution',
  };
}

function baseInput(
  overrides: Partial<TrendCoordinationInput> = {}
): TrendCoordinationInput {
  return {
    effectiveTrend: { from: '2026-12-18', to: today },
    isCombined: true,
    monthStart,
    today,
    historicalTrend: null,
    summarySnapshot: { timestamp: 1000 },
    summaryStatus: 'ready',
    summaryLoading: false,
    summaryError: null,
    combinedResult: makeResult({ success: true }),
    combinedParsed: true,
    combinedLoading: false,
    combinedError: null,
    historicalResult: null,
    historicalParsed: false,
    historicalLoading: false,
    historicalError: null,
    historicalLastUpdated: null,
    ...overrides,
  };
}

describe('dashboard display range', () => {
  it('clamps a custom future end to today for labels and the full report', () => {
    const plan = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2026-12-20', to: '2026-12-31' },
    });
    expect(plan.requestedTrend).toEqual({ from: '2026-12-20', to: '2026-12-31' });
    expect(plan.effectiveTrend).toEqual({ from: '2026-12-20', to: today });
    expect(getDashboardDisplayRange(plan.effectiveTrend)).toEqual({
      from: '2026-12-20',
      to: today,
    });
  });

  it('returns null for an entirely future custom range while retaining requested values', () => {
    const plan = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2026-12-25', to: '2026-12-31' },
    });
    expect(plan.requestedTrend).toEqual({ from: '2026-12-25', to: '2026-12-31' });
    expect(plan.effectiveTrend).toBeNull();
    expect(getDashboardDisplayRange(plan.effectiveTrend)).toBeNull();
  });

  it('keeps normal, single-day, and historical ranges unchanged', () => {
    const last7 = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2026-12-18', to: today },
    });
    expect(getDashboardDisplayRange(last7.effectiveTrend)).toEqual({
      from: '2026-12-18',
      to: today,
    });

    const history = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2025-01-01', to: '2025-12-31' },
    });
    expect(getDashboardDisplayRange(history.effectiveTrend)).toEqual({
      from: '2025-01-01',
      to: '2025-12-31',
    });

    expect(
      getDashboardDisplayRange({ from: '2026-12-24', to: '2026-12-24' })
    ).toEqual({ from: today, to: today });
  });

  it('rejects invalid or reversed display ranges', () => {
    expect(getDashboardDisplayRange(null)).toBeNull();
    expect(
      getDashboardDisplayRange({ from: '2026-12-24', to: '2026-12-20' })
    ).toBeNull();
    expect(getDashboardDisplayRange({ from: 'bad', to: today })).toBeNull();
  });
});

describe('trend coordination selector', () => {
  it('derives combined ready state from the single query and summary snapshot', () => {
    expect(deriveTrendCoordination(baseInput())).toEqual({
      status: 'ready',
      error: null,
      ready: true,
      loading: false,
      usesSummary: false,
      usesHistorical: false,
      historicalStatus: 'ready',
      intersectsMonthToDate: true,
      lastUpdated: 1000,
    });
  });

  it('derives combined loading state with no timestamp or error', () => {
    const coordination = deriveTrendCoordination(
      baseInput({
        summarySnapshot: null,
        summaryStatus: 'loading',
        combinedResult: null,
        combinedParsed: false,
        combinedLoading: true,
      })
    );
    expect(coordination).toEqual({
      status: 'loading',
      error: null,
      ready: false,
      loading: true,
      usesSummary: false,
      usesHistorical: false,
      historicalStatus: 'ready',
      intersectsMonthToDate: true,
      lastUpdated: null,
    });
  });

  it('derives combined error state and surfaces refresh errors on ready data', () => {
    const failure = makeFailure();
    const failed = deriveTrendCoordination(
      baseInput({
        summarySnapshot: null,
        summaryStatus: 'error',
        summaryError: failure,
        combinedResult: null,
        combinedParsed: false,
        combinedError: failure,
      })
    );
    expect(failed).toEqual({
      status: 'error',
      error: failure,
      ready: false,
      loading: false,
      usesSummary: false,
      usesHistorical: false,
      historicalStatus: 'ready',
      intersectsMonthToDate: true,
      lastUpdated: null,
    });

    const refreshFailed = deriveTrendCoordination(
      baseInput({ combinedError: failure })
    );
    expect(refreshFailed.status).toBe('ready');
    expect(refreshFailed.ready).toBe(true);
    expect(refreshFailed.error).toBe(failure);
    expect(refreshFailed.lastUpdated).toBe(1000);
  });

  it('coordinates split summary and historical sources with the summary timestamp', () => {
    const coordination = deriveTrendCoordination(
      baseInput({
        effectiveTrend: { from: '2026-11-25', to: '2026-12-10' },
        isCombined: false,
        historicalTrend: { since: '2026-11-25', until: '2026-11-30' },
        summarySnapshot: { timestamp: 2000 },
        summaryStatus: 'ready',
        combinedResult: null,
        combinedParsed: false,
        historicalResult: makeResult({ success: true }),
        historicalParsed: true,
        historicalLastUpdated: 1000,
      })
    );
    expect(coordination).toEqual({
      status: 'ready',
      error: null,
      ready: true,
      loading: false,
      usesSummary: true,
      usesHistorical: true,
      historicalStatus: 'ready',
      intersectsMonthToDate: true,
      lastUpdated: 2000,
    });
  });

  it('uses the historical timestamp for a pure historical split range', () => {
    const coordination = deriveTrendCoordination(
      baseInput({
        effectiveTrend: { from: '2025-01-01', to: '2025-12-31' },
        isCombined: false,
        historicalTrend: { since: '2025-01-01', until: '2025-12-31' },
        summarySnapshot: { timestamp: 9999 },
        summaryStatus: 'ready',
        combinedResult: null,
        combinedParsed: false,
        historicalResult: makeResult({ success: true }),
        historicalParsed: true,
        historicalLastUpdated: 3000,
      })
    );
    expect(coordination).toEqual({
      status: 'ready',
      error: null,
      ready: true,
      loading: false,
      usesSummary: false,
      usesHistorical: true,
      historicalStatus: 'ready',
      intersectsMonthToDate: false,
      lastUpdated: 3000,
    });
  });

  it('keeps a same-identity retained summary usable while refreshing or after a summary refresh failure', () => {
    const failure = makeFailure();
    const coordination = deriveTrendCoordination(
      baseInput({
        effectiveTrend: { from: '2026-11-25', to: '2026-12-10' },
        isCombined: false,
        historicalTrend: { since: '2026-11-25', until: '2026-11-30' },
        summarySnapshot: { timestamp: 5555 },
        summaryStatus: 'ready',
        summaryLoading: true,
        summaryError: failure,
        combinedResult: null,
        combinedParsed: false,
        historicalResult: makeResult({ success: true }),
        historicalParsed: true,
        historicalLastUpdated: 4000,
      })
    );
    expect(coordination).toEqual({
      status: 'ready',
      error: null,
      ready: true,
      loading: false,
      usesSummary: true,
      usesHistorical: true,
      historicalStatus: 'ready',
      intersectsMonthToDate: true,
      lastUpdated: 5555,
    });
  });

  it('surfaces split summary failure only when no displayed snapshot exists', () => {
    const failure = makeFailure();
    const coordination = deriveTrendCoordination(
      baseInput({
        effectiveTrend: { from: '2026-11-25', to: '2026-12-10' },
        isCombined: false,
        historicalTrend: { since: '2026-11-25', until: '2026-11-30' },
        summarySnapshot: null,
        summaryStatus: 'error',
        summaryError: failure,
        combinedResult: null,
        combinedParsed: false,
        historicalResult: makeResult({ success: true }),
        historicalParsed: true,
        historicalLastUpdated: 4000,
      })
    );
    expect(coordination.status).toBe('error');
    expect(coordination.ready).toBe(false);
    expect(coordination.error).toBe(failure);
    expect(coordination.loading).toBe(false);
    expect(coordination.lastUpdated).toBeNull();
  });

  it('reports split historical loading and error independently of summary readiness', () => {
    const base = {
      effectiveTrend: { from: '2026-11-25', to: '2026-12-10' },
      isCombined: false,
      historicalTrend: { since: '2026-11-25', until: '2026-11-30' },
      summarySnapshot: { timestamp: 2000 },
      summaryStatus: 'ready' as const,
      combinedResult: null,
      combinedParsed: false,
    };

    const loading = deriveTrendCoordination(
      baseInput({ ...base, historicalLoading: true })
    );
    expect(loading.status).toBe('loading');
    expect(loading.loading).toBe(true);
    expect(loading.ready).toBe(false);
    expect(loading.error).toBeNull();
    expect(loading.lastUpdated).toBeNull();

    const failure = makeFailure();
    const errored = deriveTrendCoordination(
      baseInput({
        ...base,
        historicalError: failure,
        historicalResult: null,
        historicalParsed: false,
      })
    );
    expect(errored.status).toBe('error');
    expect(errored.error).toBe(failure);
    expect(errored.loading).toBe(false);
    expect(errored.lastUpdated).toBeNull();
  });

  it('returns empty for a purely future effective range regardless of source state', () => {
    const coordination = deriveTrendCoordination(
      baseInput({
        effectiveTrend: null,
        isCombined: false,
        historicalTrend: null,
        summarySnapshot: { timestamp: 1234 },
        summaryStatus: 'ready',
        summaryLoading: true,
        combinedResult: null,
        combinedParsed: false,
        combinedLoading: true,
        combinedError: makeFailure(),
        historicalLoading: true,
        historicalError: makeFailure(),
        historicalLastUpdated: 4321,
      })
    );
    expect(coordination).toEqual({
      status: 'empty',
      error: null,
      ready: false,
      loading: false,
      usesSummary: false,
      usesHistorical: false,
      historicalStatus: 'ready',
      intersectsMonthToDate: false,
      lastUpdated: null,
    });
  });
});
