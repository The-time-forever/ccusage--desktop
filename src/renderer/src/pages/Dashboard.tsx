import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { AppConfig, ReportOptions } from '@shared/types';
import type { DayEntry } from '@shared/report-types';
import { ALL_AGENTS, AVAILABLE_AGENTS } from '@shared/constants';
import {
  parseReportJson,
  formatCost,
  formatNumber,
  aggregateEntries,
  extractDetectedAgents,
  type ChartMetric,
  type Granularity,
  type AggregatedEntry,
} from '@renderer/utils/chart-helpers';
import {
  addDays,
  getBucketIntersection,
  getMonthStart,
  isValidIsoDate,
  resolveDateRange,
  type RangePreset,
} from '@renderer/utils/date-range';
import {
  parseDashboardFilters,
  persistDashboardFilters,
  readStoredDashboardFilters,
  serializeDashboardFilters,
  type DashboardFilters,
} from '@renderer/utils/dashboard-filters';
import {
  buildDashboardReportOptions,
  deriveSplitTrendStatus,
  filterEntriesByDateRange,
  isSameSummaryIdentity,
  mergeSplitTrendEntries,
  planDashboardQueries,
  selectDisplayedSummarySnapshot,
  trendIntersectsMonthToDate,
  type SummarySnapshot,
  type SummarySnapshotIdentity,
} from '@renderer/utils/dashboard-query-plan';
import { cacheKey, relativeTime } from '@renderer/utils/report-cache';
import {
  buildDayDetail,
  buildMonthDetail,
  formatCacheHitRate,
  formatExactCost,
  formatFieldValue,
  type DayDetail,
  type NumericField,
} from '@renderer/utils/day-detail';
import { useCachedReport } from '@renderer/hooks/use-cached-report';
import { useLocalToday } from '@renderer/hooks/use-local-today';
import { useSupportedAgents } from '@renderer/hooks/use-supported-agents';
import { buildAgentRanking } from '@renderer/utils/agent-ranking';
import {
  deriveIdleReportStatus,
  deriveReportStatus,
  describeReportFailure,
  type ReportIdleLoadStatus,
  type ReportLoadStatus,
} from '@renderer/utils/report-errors';
import { isJsonReportResult } from '@renderer/utils/report-validation';
import {
  collectPartialInputWarnings,
  mergeMissingPricingSummaries,
  summarizeEntryMissingPricing,
} from '@renderer/utils/report-warnings';
import BarChart from '@renderer/components/charts/BarChart';
import LineChart from '@renderer/components/charts/LineChart';
import HeatMapChart from '@renderer/components/charts/HeatMapChart';
import AgentSwitcher, { getAgentLabel } from '@renderer/components/AgentSwitcher';
import DatePicker from '@renderer/components/DatePicker';
import DayDetailContent from '@renderer/components/DayDetailContent';
import DayDetailDialog from '@renderer/components/DayDetailDialog';
import MonthDetailDialog from '@renderer/components/MonthDetailDialog';
import ReportErrorState from '@renderer/components/ReportErrorState';
import ReportWarningState from '@renderer/components/ReportWarningState';
import { useI18n } from '@renderer/i18n';
import { formatDisplayDate } from '@renderer/i18n/format';

interface DashboardProps {
  config: AppConfig;
}

type DetailTarget = { kind: 'day'; date: string } | { kind: 'month' } | null;

const GRANULARITIES: Granularity[] = ['daily', 'weekly', 'monthly'];
const RANGE_PRESETS: RangePreset[] = ['last7', 'last30', 'thisMonth', 'thisYear', 'custom'];
const METRICS: ChartMetric[] = ['tokens', 'cost'];

/** Fixed sliding window for the Heat Map: last 12 months (365 days inclusive). */
const HEATMAP_WINDOW_DAYS = 365;

function RefreshIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ width: '14px', height: '14px' }}
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-3-6.7" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

interface SummaryCardProps {
  label: string;
  value: string;
  fullValue: string;
  dateLabel: string;
  ariaLabel: string;
  title: string;
  disabled: boolean;
  onOpen: () => void;
}

function SummaryCard({
  label,
  value,
  fullValue,
  dateLabel,
  ariaLabel,
  title,
  disabled,
  onOpen,
}: SummaryCardProps) {
  return (
    <button
      type="button"
      className="stat-card stat-card-button summary-card"
      onClick={onOpen}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
    >
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="stat-change">{dateLabel}</span>
      <span className="summary-card-full" aria-hidden="true">
        {fullValue}
      </span>
    </button>
  );
}

interface DashboardContentProps {
  filters: DashboardFilters;
  today: string;
  recheckToday: () => string;
  onFiltersChange: (patch: Partial<DashboardFilters>) => void;
}

export default function Dashboard({ config }: DashboardProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { today, recheckToday } = useLocalToday();
  const [filters, setFilters] = useState<DashboardFilters>(() =>
    parseDashboardFilters(searchParams, readStoredDashboardFilters(), today, config.defaultAgent)
  );

  const updateFilters = useCallback((patch: Partial<DashboardFilters>) => {
    setFilters((previous) => ({ ...previous, ...patch }));
  }, []);

  const queryString = useMemo(() => serializeDashboardFilters(filters).toString(), [filters]);

  useEffect(() => {
    persistDashboardFilters(filters);
    if (searchParams.toString() !== queryString) {
      setSearchParams(new URLSearchParams(queryString), { replace: true });
    }
  }, [filters, queryString, searchParams, setSearchParams]);

  // Remount the data view when the agent changes so every query starts from
  // its own cache/loading state instead of briefly showing the old agent.
  return (
    <DashboardContent
      key={filters.agent}
      filters={filters}
      today={today}
      recheckToday={recheckToday}
      onFiltersChange={updateFilters}
    />
  );
}

function DashboardContent({
  filters,
  today,
  recheckToday,
  onFiltersChange,
}: DashboardContentProps) {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const [detailTarget, setDetailTarget] = useState<DetailTarget>(null);
  const [heatmapLoaded, setHeatmapLoaded] = useState(false);
  const lastHeatmapKeyRef = useRef<string | null>(null);

  const {
    agent: quickAgent,
    rangePreset,
    customSince,
    customUntil,
    granularity,
    metric,
    chartView,
  } = filters;

  const granularityLabels: Record<Granularity, string> = {
    daily: t('dashboard.granularity.daily'),
    weekly: t('dashboard.granularity.weekly'),
    monthly: t('dashboard.granularity.monthly'),
  };
  const rangePresetLabels: Record<RangePreset, string> = {
    last7: t('dashboard.range.last7'),
    last30: t('dashboard.range.last30'),
    thisMonth: t('dashboard.range.thisMonth'),
    thisYear: t('dashboard.range.thisYear'),
    custom: t('dashboard.range.custom'),
  };
  const metricLabels: Record<ChartMetric, string> = {
    tokens: t('dashboard.metricOption.tokens'),
    cost: t('dashboard.metricOption.cost'),
  };

  const monthStart = getMonthStart(today);
  const heatmapSinceDate = addDays(today, -(HEATMAP_WINDOW_DAYS - 1));
  const agentOption = quickAgent === ALL_AGENTS ? undefined : quickAgent;
  const byAgentOption = quickAgent === ALL_AGENTS;
  const supportedAgents = useSupportedAgents();

  const resolvedRange = useMemo(
    () => resolveDateRange(rangePreset, today, { since: customSince, until: customUntil }),
    [rangePreset, today, customSince, customUntil]
  );
  // Original user-selected range (shown in controls/labels); future dates are
  // clipped only from the effective query/chart range via the query plan.
  const requestedFromDate = resolvedRange.from;
  const requestedToDate = resolvedRange.to;

  // --- Main query plan: one combined query when eligible, otherwise split ---
  const queryPlan = useMemo(
    () =>
      planDashboardQueries({
        today,
        monthStart,
        trend: { from: requestedFromDate, to: requestedToDate },
      }),
    [today, monthStart, requestedFromDate, requestedToDate]
  );
  const isCombined = queryPlan.mode === 'combined';
  const effectiveTrend = queryPlan.effectiveTrend;
  const trendUsesSummary =
    !isCombined && trendIntersectsMonthToDate(effectiveTrend, monthStart, today);
  const trendUsesHistorical = !isCombined && queryPlan.historicalTrend !== null;

  const combinedReportOptions = useMemo<ReportOptions | null>(
    () =>
      isCombined
        ? buildDashboardReportOptions(queryPlan.combined, agentOption, byAgentOption)
        : null,
    [isCombined, queryPlan, agentOption, byAgentOption]
  );

  const summaryReportOptions = useMemo<ReportOptions | null>(
    () =>
      !isCombined
        ? buildDashboardReportOptions(queryPlan.summary, agentOption, byAgentOption)
        : null,
    [isCombined, queryPlan, agentOption, byAgentOption]
  );

  const historicalTrendReportOptions = useMemo<ReportOptions | null>(
    () => buildDashboardReportOptions(queryPlan.historicalTrend, agentOption, byAgentOption),
    [queryPlan, agentOption, byAgentOption]
  );

  // All main/trend slots are always mounted; inactive slots get `null`
  // options (and autoFetch=false) and never invoke the CLI. This keeps hook
  // order stable across combined/split transitions and empty future ranges.
  const {
    result: combinedResult,
    error: combinedError,
    loading: combinedLoading,
    lastUpdated: combinedLastUpdated,
    refresh: combinedRefresh,
  } = useCachedReport(combinedReportOptions, true, isJsonReportResult);

  const {
    result: summaryResult,
    error: summaryError,
    loading: summaryLoading,
    lastUpdated: summaryLastUpdated,
    refresh: summaryRefresh,
  } = useCachedReport(summaryReportOptions, true, isJsonReportResult);

  const {
    result: historicalResult,
    error: historicalError,
    loading: historicalLoading,
    lastUpdated: historicalLastUpdated,
    refresh: historicalRefresh,
  } = useCachedReport(historicalTrendReportOptions, trendUsesHistorical, isJsonReportResult);

  // --- Heat Map query (current agent, on-demand, annual window) ---
  const heatmapReportOptions = useMemo<ReportOptions>(
    () => ({
      agent: agentOption,
      period: 'daily',
      json: true,
      since: heatmapSinceDate,
      until: today,
    }),
    [agentOption, heatmapSinceDate, today]
  );

  const {
    result: heatmapResult,
    error: heatmapError,
    loading: heatmapLoading,
    lastUpdated: heatmapLastUpdated,
    refresh: heatmapRefresh,
  } = useCachedReport(heatmapReportOptions, false, isJsonReportResult);

  const combinedParsed = useMemo(() => {
    if (!combinedResult?.success || !combinedResult.stdout) return null;
    return parseReportJson(combinedResult.stdout);
  }, [combinedResult]);

  const summaryParsed = useMemo(() => {
    if (!summaryResult?.success || !summaryResult.stdout) return null;
    return parseReportJson(summaryResult.stdout);
  }, [summaryResult]);

  const historicalTrendParsed = useMemo(() => {
    if (!historicalResult?.success || !historicalResult.stdout) return null;
    return parseReportJson(historicalResult.stdout);
  }, [historicalResult]);

  const heatmapParsed = useMemo(() => {
    if (!heatmapResult?.success || !heatmapResult.stdout) return null;
    return parseReportJson(heatmapResult.stdout);
  }, [heatmapResult]);

  const heatmapKey = useMemo(() => cacheKey(heatmapReportOptions), [heatmapReportOptions]);

  // Active main query per plan mode. The header/summary query is the combined
  // query in combined mode or the month-to-date summary query in split mode.
  const summaryQueryResult = isCombined ? combinedResult : summaryResult;
  const summaryQueryParsed = isCombined ? combinedParsed : summaryParsed;
  const summaryQueryError = isCombined ? combinedError : summaryError;
  const summaryQueryLoading = isCombined ? combinedLoading : summaryLoading;
  const summaryQueryLastUpdated = isCombined ? combinedLastUpdated : summaryLastUpdated;
  const refreshSummaryQuery = isCombined ? combinedRefresh : summaryRefresh;

  const summaryQueryStatus = deriveReportStatus(
    summaryQueryResult,
    summaryQueryParsed !== null,
    summaryQueryLoading,
    summaryQueryError
  );
  const heatmapStatus = deriveIdleReportStatus(
    heatmapResult,
    heatmapParsed !== null,
    heatmapLoading,
    heatmapError
  );
  // Once the user has loaded the on-demand heat map, a date change/key change
  // must fetch the new range instead of showing idle/old-range data.
  const heatmapPending = heatmapLoaded && heatmapStatus === 'idle';
  const heatmapDisplayStatus: ReportIdleLoadStatus = heatmapPending ? 'loading' : heatmapStatus;
  const heatmapReady = heatmapDisplayStatus === 'ready';
  const heatmapBusy = heatmapDisplayStatus === 'loading';

  // --- Same-identity retained summary snapshot ---
  // A combined query changes key when the trend range changes, and switching
  // between combined/split swaps which query supplies the summary. While the
  // current summary query is loading or fails first for a new key, the last
  // complete summary snapshot may stay visible only for the exact same
  // agent/today/monthStart; its original timestamp is kept. Trend data never
  // falls back to a previous range.
  const summaryIdentity = useMemo<SummarySnapshotIdentity>(
    () => ({ agent: quickAgent, today, monthStart }),
    [quickAgent, today, monthStart]
  );

  const currentSummarySnapshot = useMemo<SummarySnapshot<DayEntry> | null>(() => {
    if (summaryQueryStatus !== 'ready' || !summaryQueryParsed) return null;
    if (summaryQueryLastUpdated === null) return null;
    const entries = filterEntriesByDateRange(summaryQueryParsed.allEntries, monthStart, today);
    return {
      identity: summaryIdentity,
      entries,
      pricing: mergeMissingPricingSummaries(
        {
          hasMissingPricing: summaryQueryParsed.hasMissingPricing,
          unpricedModels: summaryQueryParsed.unpricedModels,
        },
        summarizeEntryMissingPricing(entries)
      ),
      timestamp: summaryQueryLastUpdated,
    };
  }, [
    summaryQueryStatus,
    summaryQueryParsed,
    summaryQueryLastUpdated,
    summaryIdentity,
    monthStart,
    today,
  ]);

  const [retainedSummary, setRetainedSummary] = useState<SummarySnapshot<DayEntry> | null>(null);

  useEffect(() => {
    if (currentSummarySnapshot) {
      setRetainedSummary((previous) => {
        if (!previous) return currentSummarySnapshot;
        const samePricing =
          previous.pricing.hasMissingPricing ===
            currentSummarySnapshot.pricing.hasMissingPricing &&
          previous.pricing.unpricedModels.length ===
            currentSummarySnapshot.pricing.unpricedModels.length &&
          previous.pricing.unpricedModels.every(
            (name, index) => name === currentSummarySnapshot.pricing.unpricedModels[index]
          );
        return isSameSummaryIdentity(previous.identity, currentSummarySnapshot.identity) &&
          previous.timestamp === currentSummarySnapshot.timestamp &&
          previous.entries === currentSummarySnapshot.entries &&
          samePricing
          ? previous
          : currentSummarySnapshot;
      });
      return;
    }
    // No current snapshot: drop any retained snapshot from another identity
    // immediately so old agent/date/month data can never reappear.
    setRetainedSummary((previous) =>
      previous && isSameSummaryIdentity(previous.identity, summaryIdentity) ? previous : null
    );
  }, [currentSummarySnapshot, summaryIdentity]);

  const summarySnapshot = useMemo(
    () => selectDisplayedSummarySnapshot(currentSummarySnapshot, retainedSummary, summaryIdentity),
    [currentSummarySnapshot, retainedSummary, summaryIdentity]
  );
  const summaryReady = summarySnapshot !== null;
  const summaryStatus: ReportLoadStatus = summaryReady
    ? 'ready'
    : summaryQueryStatus === 'ready'
      ? 'error'
      : summaryQueryStatus;

  // --- Trend status coordination (combined vs split) ---
  const combinedTrendStatus = deriveReportStatus(
    combinedResult,
    combinedParsed !== null,
    combinedLoading,
    combinedError
  );
  const historicalStatus: ReportLoadStatus = trendUsesHistorical
    ? deriveReportStatus(
        historicalResult,
        historicalTrendParsed !== null,
        historicalLoading,
        historicalError
      )
    : 'ready';

  // Empty effective range (entirely future): no trend query, no confirmed zero
  // or single-day "no usage" view.
  const trendStatus: ReportLoadStatus | 'empty' = !effectiveTrend
    ? 'empty'
    : isCombined
      ? combinedTrendStatus
      : deriveSplitTrendStatus({
          usesSummary: trendUsesSummary,
          usesHistorical: trendUsesHistorical,
          summaryStatus,
          historicalStatus,
        });
  const trendReady = trendStatus === 'ready';

  // Latest error relevant to the trend card. Combined keeps its single query
  // error; split surfaces historical failures independently of summary cards,
  // and only reports a summary failure in the trend area when no displayed
  // snapshot exists (same-identity retained snapshots stay usable).
  const trendError = !effectiveTrend
    ? null
    : isCombined
      ? combinedError
      : trendUsesHistorical && historicalError
        ? historicalError
        : trendUsesSummary && summarySnapshot === null
          ? summaryQueryError
          : null;

  const trendBusy = isCombined
    ? combinedLoading
    : (trendUsesSummary && summarySnapshot === null && summaryLoading) ||
      (trendUsesHistorical && historicalLoading);

  // Trend card timestamp is never mixed: when the effective range intersects
  // the current month it equals the displayed summary snapshot's timestamp
  // (the exact snapshot supplying that segment); a pure historical split
  // range uses the historical query's own timestamp. Header always uses the
  // displayed summary snapshot.
  const trendLastUpdated =
    !trendReady || !effectiveTrend
      ? null
      : isCombined || trendUsesSummary
        ? summarySnapshot?.timestamp ?? null
        : historicalLastUpdated;

  // --- Summary datasets: today and month-to-date share the same snapshot ---
  const summaryEntries = useMemo(() => summarySnapshot?.entries ?? [], [summarySnapshot]);
  const monthDetail = useMemo(
    () => buildMonthDetail(monthStart, today, summaryEntries),
    [monthStart, today, summaryEntries]
  );
  const todayDetail = useMemo(
    () => buildDayDetail(today, summaryEntries.filter((entry) => entry.date === today)),
    [summaryEntries, today]
  );

  // --- Split-mode historical entries: strictly the pre-month piece ---
  const historicalTrendEntries = useMemo(() => {
    if (isCombined || !queryPlan.historicalTrend || !historicalTrendParsed) return [];
    return filterEntriesByDateRange(
      historicalTrendParsed.allEntries,
      queryPlan.historicalTrend.since,
      queryPlan.historicalTrend.until
    );
  }, [isCombined, queryPlan, historicalTrendParsed]);

  // --- Trend chart data ---
  // Combined: strictly the single combined result. Split: current-month
  // segment comes only from the displayed summary snapshot (current or
  // same-identity retained) and the pre-month segment from the historical
  // query; both sides merge by date before weekly/monthly aggregation.
  const trendEntries = useMemo(() => {
    if (!effectiveTrend || !trendReady) return [];
    if (isCombined) {
      if (!combinedParsed) return [];
      return filterEntriesByDateRange(
        combinedParsed.allEntries,
        effectiveTrend.from,
        effectiveTrend.to
      );
    }
    return mergeSplitTrendEntries({
      summaryEntries: summarySnapshot?.entries ?? null,
      historicalEntries: historicalTrendEntries,
      effectiveTrend,
      monthStart,
    });
  }, [
    effectiveTrend,
    trendReady,
    isCombined,
    combinedParsed,
    summarySnapshot,
    historicalTrendEntries,
    monthStart,
  ]);

  const aggregated: AggregatedEntry[] = useMemo(() => {
    if (trendEntries.length === 0) return [];
    return aggregateEntries(trendEntries, granularity);
  }, [trendEntries, granularity]);

  const agentRanking = useMemo(
    () => buildAgentRanking(trendEntries, supportedAgents),
    [trendEntries, supportedAgents]
  );

  const hasTrendData = aggregated.length > 0;
  const chartEntries: DayEntry[] = aggregated;

  const singleDayDetail = useMemo<DayDetail | null>(() => {
    if (!trendReady || !effectiveTrend || effectiveTrend.from !== effectiveTrend.to) {
      return null;
    }
    const date = effectiveTrend.from;
    return buildDayDetail(
      date,
      trendEntries.filter((entry) => entry.date === date)
    );
  }, [trendReady, effectiveTrend, trendEntries]);

  // --- Heat map data (current agent, on-demand) ---
  const heatmapEntries = useMemo(() => {
    if (!heatmapParsed) return [];
    return heatmapParsed.allEntries.filter(
      (entry) => !!entry.date && entry.date >= heatmapSinceDate && entry.date <= today
    );
  }, [heatmapParsed, heatmapSinceDate, today]);

  const detectedAgents = useMemo(() => {
    const agents = new Set<string>(AVAILABLE_AGENTS);
    for (const agent of extractDetectedAgents(summaryEntries)) agents.add(agent);
    for (const agent of extractDetectedAgents(trendEntries)) agents.add(agent);
    for (const agent of extractDetectedAgents(heatmapEntries)) agents.add(agent);
    return [...agents];
  }, [summaryEntries, trendEntries, heatmapEntries]);

  // --- Non-fatal warnings for successful results ---
  // Combined queries share one result; split summary/historical warnings are
  // deduplicated by diagnostics text. Failed queries never add warnings here.
  const mainPartialInputWarnings = useMemo(
    () =>
      collectPartialInputWarnings(
        isCombined ? [combinedResult] : [summaryResult, historicalResult]
      ),
    [isCombined, combinedResult, summaryResult, historicalResult]
  );

  const trendSourcePricing = useMemo(() => {
    if (isCombined) {
      return mergeMissingPricingSummaries(
        combinedParsed
          ? {
              hasMissingPricing: combinedParsed.hasMissingPricing,
              unpricedModels: combinedParsed.unpricedModels,
            }
          : null,
        trendReady ? summarizeEntryMissingPricing(trendEntries) : null
      );
    }
    return mergeMissingPricingSummaries(
      trendUsesHistorical && historicalTrendParsed
        ? {
            hasMissingPricing: historicalTrendParsed.hasMissingPricing,
            unpricedModels: historicalTrendParsed.unpricedModels,
          }
        : null,
      trendReady ? summarizeEntryMissingPricing(trendEntries) : null
    );
  }, [
    isCombined,
    combinedParsed,
    trendUsesHistorical,
    historicalTrendParsed,
    trendReady,
    trendEntries,
  ]);

  const mainPricing = useMemo(
    () =>
      mergeMissingPricingSummaries(
        summarySnapshot?.pricing ?? null,
        summarizeEntryMissingPricing(summaryEntries),
        trendSourcePricing
      ),
    [summarySnapshot, summaryEntries, trendSourcePricing]
  );

  const heatmapPartialInputWarnings = useMemo(
    () => collectPartialInputWarnings([heatmapResult]),
    [heatmapResult]
  );

  const heatmapPricing = useMemo(
    () =>
      mergeMissingPricingSummaries(
        heatmapParsed
          ? {
              hasMissingPricing: heatmapParsed.hasMissingPricing,
              unpricedModels: heatmapParsed.unpricedModels,
            }
          : null,
        summarizeEntryMissingPricing(heatmapEntries)
      ),
    [heatmapParsed, heatmapEntries]
  );

  // --- Shared day detail resolver: one canonical day view regardless of trigger ---
  const selectedDayDetail = useMemo<DayDetail | null>(() => {
    if (detailTarget?.kind !== 'day') return null;
    const date = detailTarget.date;
    // Future dates never open or drill down.
    if (!isValidIsoDate(date) || date > today) return null;

    // Current-month dates prefer the displayed summary snapshot.
    if (summaryReady && date >= monthStart && date <= today) {
      return buildDayDetail(
        date,
        summaryEntries.filter((entry) => entry.date === date)
      );
    }
    if (trendReady && effectiveTrend && date >= effectiveTrend.from && date <= effectiveTrend.to) {
      // Split historical dates use the historical query entries; combined
      // queries have one result covering the whole effective trend range.
      const sourceEntries =
        !isCombined && date < monthStart && trendUsesHistorical
          ? historicalTrendEntries
          : trendEntries;
      return buildDayDetail(
        date,
        sourceEntries.filter((entry) => entry.date === date)
      );
    }
    if (heatmapReady && date >= heatmapSinceDate && date <= today) {
      return buildDayDetail(
        date,
        heatmapEntries.filter((entry) => entry.date === date)
      );
    }
    return null;
  }, [
    detailTarget,
    summaryReady,
    summaryEntries,
    monthStart,
    today,
    trendReady,
    trendEntries,
    historicalTrendEntries,
    trendUsesHistorical,
    isCombined,
    effectiveTrend,
    heatmapReady,
    heatmapEntries,
    heatmapSinceDate,
  ]);

  const selectedMonthDetail =
    detailTarget?.kind === 'month' && summaryReady ? monthDetail : null;

  useEffect(() => {
    if (detailTarget?.kind === 'day' && !selectedDayDetail) {
      setDetailTarget(null);
    } else if (detailTarget?.kind === 'month' && !selectedMonthDetail) {
      setDetailTarget(null);
    }
  }, [detailTarget, selectedDayDetail, selectedMonthDetail]);

  const openDayDetail = useCallback(
    (date: string) => {
      if (!isValidIsoDate(date) || date > today) return;
      setDetailTarget({ kind: 'day', date });
    },
    [today]
  );

  const openMonthDetail = useCallback(() => {
    setDetailTarget({ kind: 'month' });
  }, []);

  const closeDetail = useCallback(() => {
    setDetailTarget(null);
  }, []);

  const handleRangePresetChange = useCallback(
    (preset: RangePreset) => {
      if (preset === 'custom' && (!isValidIsoDate(customSince) || !isValidIsoDate(customUntil))) {
        onFiltersChange({
          rangePreset: preset,
          customSince: requestedFromDate,
          customUntil: requestedToDate,
        });
        return;
      }
      onFiltersChange({ rangePreset: preset });
    },
    [customSince, customUntil, requestedFromDate, requestedToDate, onFiltersChange]
  );

  const handleSelectBucket = useCallback(
    (date: string) => {
      if (!effectiveTrend) return;
      if (granularity === 'daily') {
        if (date < effectiveTrend.from || date > effectiveTrend.to) return;
        openDayDetail(date);
        return;
      }
      const intersection = getBucketIntersection(date, granularity, {
        from: effectiveTrend.from,
        to: effectiveTrend.to,
      });
      if (!intersection) return;
      onFiltersChange({
        rangePreset: 'custom',
        customSince: intersection.from,
        customUntil: intersection.to,
        granularity: 'daily',
      });
    },
    [granularity, effectiveTrend, onFiltersChange, openDayDetail]
  );

  const openFullReport = useCallback(() => {
    const params = new URLSearchParams();
    params.set('agent', quickAgent);
    params.set('period', 'daily');
    params.set('since', requestedFromDate);
    params.set('until', requestedToDate);
    navigate(`/reports?${params.toString()}`);
  }, [navigate, quickAgent, requestedFromDate, requestedToDate]);

  const refreshingAll = summaryQueryLoading || historicalLoading || heatmapBusy;

  const handleHeatmapRefresh = useCallback(() => {
    setHeatmapLoaded(true);
    const freshToday = recheckToday();
    if (freshToday !== today) {
      // The date rolled over: new options derive from the new `today` and the
      // loaded-key effect below initiates the fetch for the new range.
      return;
    }
    lastHeatmapKeyRef.current = heatmapKey;
    void heatmapRefresh();
  }, [recheckToday, today, heatmapKey, heatmapRefresh]);

  // A heat map hydrated from fresh cache counts as loaded so a later date
  // rollover refreshes it for the new range instead of reverting to idle.
  useEffect(() => {
    if (heatmapResult !== null || heatmapError !== null) {
      setHeatmapLoaded(true);
    }
  }, [heatmapResult, heatmapError]);

  // Loaded heat maps follow date/range changes (e.g. midnight rollover) by
  // fetching the new key instead of leaving stale/previous-range entries or
  // reverting to idle. Never-loaded heat maps remain on demand.
  useEffect(() => {
    if (!heatmapLoaded) return;
    if (lastHeatmapKeyRef.current === heatmapKey) return;
    lastHeatmapKeyRef.current = heatmapKey;
    if (heatmapResult !== null) return;
    void heatmapRefresh();
  }, [heatmapLoaded, heatmapKey, heatmapResult, heatmapRefresh]);

  const refreshAll = useCallback(() => {
    const freshToday = recheckToday();
    if (freshToday !== today) {
      // Date changed: let the new query keys auto-fetch instead of refreshing
      // the previous date's options through stale closures.
      return;
    }
    if (isCombined) {
      void combinedRefresh();
    } else {
      void summaryRefresh();
      if (trendUsesHistorical) void historicalRefresh();
    }
    if (heatmapLoaded) void heatmapRefresh();
  }, [
    recheckToday,
    today,
    isCombined,
    combinedRefresh,
    summaryRefresh,
    trendUsesHistorical,
    historicalRefresh,
    heatmapRefresh,
    heatmapLoaded,
  ]);

  // Retry the trend card by refreshing only the required sources that are
  // currently missing/errored (summary snapshot or historical query).
  const retryTrend = useCallback(() => {
    if (isCombined) {
      void combinedRefresh();
      return;
    }
    if (trendUsesSummary && (summarySnapshot === null || summaryQueryError !== null)) {
      void summaryRefresh();
    }
    if (
      trendUsesHistorical &&
      (historicalStatus === 'error' || historicalError !== null)
    ) {
      void historicalRefresh();
    }
  }, [
    isCombined,
    combinedRefresh,
    trendUsesSummary,
    summarySnapshot,
    summaryQueryError,
    summaryRefresh,
    trendUsesHistorical,
    historicalStatus,
    historicalError,
    historicalRefresh,
  ]);

  // Header time always belongs to the displayed summary snapshot (combined
  // main snapshot or split summary snapshot). Trend card time uses the same
  // snapshot timestamp when the range intersects the current month, or the
  // historical query's own timestamp for pure historical ranges.
  const headerLastUpdated = summarySnapshot?.timestamp ?? null;
  const lastUpdatedText =
    headerLastUpdated !== null
      ? t('dashboard.lastSuccessfulUpdate', {
          time: relativeTime(headerLastUpdated, language),
        })
      : summaryQueryLoading
        ? t('common.loadingPlaceholder')
        : t('dashboard.notUpdatedYet');
  const lastUpdatedTitle =
    headerLastUpdated !== null ? new Date(headerLastUpdated).toLocaleString(language) : undefined;

  const missing = t('common.notAvailable');
  const loadingPlaceholder = t('common.loadingPlaceholder');
  const activeAgentName = getAgentLabel(quickAgent, t('common.allAgents'));
  const todayDateLabel = formatDisplayDate(language, today);
  const monthRangeLabel = `${formatDisplayDate(language, monthStart)} – ${formatDisplayDate(
    language,
    today
  )}`;

  const summaryMetricValue = (
    field: NumericField,
    formatter: (value: number) => string
  ): string => {
    if (summaryStatus === 'loading') return loadingPlaceholder;
    if (summaryStatus === 'error') return missing;
    return formatFieldValue(field, formatter, missing);
  };

  const todayTokensValue = summaryMetricValue(todayDetail.totalTokens, formatNumber);
  const todayCostValue = summaryMetricValue(todayDetail.cost, formatCost);
  const monthCostValue = summaryMetricValue(monthDetail.cost, formatCost);

  const todayTokensFull =
    summaryReady && todayDetail.totalTokens.present
      ? formatNumber(todayDetail.totalTokens.value)
      : todayTokensValue;
  const todayCostFull =
    summaryReady && todayDetail.cost.present
      ? formatExactCost(todayDetail.cost.value)
      : todayCostValue;
  const monthCostFull =
    summaryReady && monthDetail.cost.present
      ? formatExactCost(monthDetail.cost.value)
      : monthCostValue;

  const cardAria = (label: string, value: string, dateLabel: string): string =>
    t('dashboard.summary.cardAria', { label, value, date: dateLabel });
  const cardTitle = (aria: string): string =>
    summaryReady ? `${aria} · ${t('dashboard.summary.openDetails')}` : aria;

  const cacheHitValue =
    summaryStatus === 'loading'
      ? loadingPlaceholder
      : summaryStatus === 'error'
        ? missing
        : formatCacheHitRate(todayDetail.cacheHitRate, missing);
  const cacheHitHint = summaryReady
    ? todayDetail.cacheHitRate.status === 'missingFields'
      ? t('dashboard.breakdown.cacheHitMissing')
      : todayDetail.cacheHitRate.status === 'noPromptTokens'
        ? t('dashboard.breakdown.cacheHitNoPrompt')
        : undefined
    : undefined;

  const todayTokensAria = cardAria(
    t('dashboard.todayTokens'),
    todayTokensFull,
    todayDateLabel
  );
  const todayCostAria = cardAria(
    t('dashboard.todayEstimatedCost'),
    todayCostFull,
    todayDateLabel
  );
  const monthCostAria = cardAria(
    t('dashboard.monthEstimatedCost'),
    monthCostFull,
    monthRangeLabel
  );

  const actualRangeLabel =
    requestedFromDate === requestedToDate
      ? formatDisplayDate(language, requestedFromDate)
      : `${formatDisplayDate(language, requestedFromDate)} – ${formatDisplayDate(language, requestedToDate)}`;
  const rangeSummary = `${rangePresetLabels[rangePreset]} · ${actualRangeLabel}`;
  const rangeProblemText =
    resolvedRange.problem === 'incompleteCustom'
      ? t('dashboard.range.incompleteCustom')
      : resolvedRange.problem === 'reversedCustom'
        ? t('dashboard.range.reversedCustom', {
            from: formatDisplayDate(language, requestedFromDate),
            to: formatDisplayDate(language, requestedToDate),
          })
        : null;

  return (
    <>
      <div className="content-header dashboard-header">
        <div className="dashboard-header-copy">
          <h1>{t('dashboard.title')}</h1>
          <p>{t('dashboard.subtitle')}</p>
        </div>
        <div className="dashboard-toolbar">
          <div className="dashboard-toolbar-group">
            <span className="dashboard-toolbar-label">{t('dashboard.agent')}</span>
            <AgentSwitcher
              options={detectedAgents}
              value={quickAgent}
              onChange={(agent) => onFiltersChange({ agent })}
              label={t('dashboard.agent')}
            />
          </div>
          <span
            className="cache-timestamp dashboard-toolbar-updated"
            title={lastUpdatedTitle}
          >
            {lastUpdatedText}
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={refreshAll}
            disabled={refreshingAll}
            title={t('dashboard.refreshData')}
            aria-label={t('dashboard.refreshData')}
          >
            {refreshingAll ? (
              <span
                className="spinner"
                style={{ width: '14px', height: '14px', borderWidth: '2px' }}
              />
            ) : (
              <RefreshIcon />
            )}
            {t('common.refresh')}
          </button>
        </div>
      </div>

      <div className="content-body">
        {summaryQueryStatus === 'error' && (
          <ReportErrorState
            message={t('dashboard.error.title')}
            detail={describeReportFailure(summaryQueryError, t)}
            retrying={summaryQueryLoading}
            onRetry={() => void refreshSummaryQuery()}
          />
        )}
        {summaryQueryStatus === 'ready' && summaryQueryError && (
          <ReportErrorState
            message={t('dashboard.error.refreshFailed')}
            detail={describeReportFailure(summaryQueryError, t)}
            retrying={summaryQueryLoading}
            onRetry={() => void refreshSummaryQuery()}
          />
        )}

        {(mainPartialInputWarnings.length > 0 || mainPricing.hasMissingPricing) && (
          <div className="report-warning-stack">
            {mainPartialInputWarnings.length > 0 && (
              <ReportWarningState
                title={t('reportWarning.partialInput.title')}
                detail={t('reportWarning.partialInput.detail')}
                diagnostics={mainPartialInputWarnings}
              />
            )}
            {mainPricing.hasMissingPricing && (
              <ReportWarningState
                title={t('reportWarning.pricing.title')}
                detail={t('reportWarning.pricing.detail')}
                models={mainPricing.unpricedModels}
              />
            )}
          </div>
        )}

        {/* Fixed summary: today + month-to-date, independent of chart range */}
        <div className="stats-grid dashboard-stats">
          <SummaryCard
            label={t('dashboard.todayTokens')}
            value={todayTokensValue}
            fullValue={todayTokensFull}
            dateLabel={todayDateLabel}
            ariaLabel={todayTokensAria}
            title={cardTitle(todayTokensAria)}
            disabled={!summaryReady}
            onOpen={() => openDayDetail(today)}
          />
          <SummaryCard
            label={t('dashboard.todayEstimatedCost')}
            value={todayCostValue}
            fullValue={todayCostFull}
            dateLabel={todayDateLabel}
            ariaLabel={todayCostAria}
            title={cardTitle(todayCostAria)}
            disabled={!summaryReady}
            onOpen={() => openDayDetail(today)}
          />
          <SummaryCard
            label={t('dashboard.monthEstimatedCost')}
            value={monthCostValue}
            fullValue={monthCostFull}
            dateLabel={monthRangeLabel}
            ariaLabel={monthCostAria}
            title={cardTitle(monthCostAria)}
            disabled={!summaryReady}
            onOpen={openMonthDetail}
          />
        </div>

        {/* Today's breakdown: input / output / cache read / cache write */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('dashboard.todayBreakdown')}</div>
            <span className="cache-timestamp">{todayDateLabel}</span>
          </div>
          <div className="breakdown-grid">
            <div className="breakdown-item">
              <div className="stat-label">{t('dashboard.metric.input')}</div>
              <div className="breakdown-value">
                {summaryMetricValue(todayDetail.inputTokens, formatNumber)}
              </div>
            </div>
            <div className="breakdown-item">
              <div className="stat-label">{t('dashboard.metric.output')}</div>
              <div className="breakdown-value">
                {summaryMetricValue(todayDetail.outputTokens, formatNumber)}
              </div>
            </div>
            <div className="breakdown-item">
              <div className="stat-label">{t('dashboard.metric.cacheRead')}</div>
              <div className="breakdown-value">
                {summaryMetricValue(todayDetail.cacheReadTokens, formatNumber)}
              </div>
            </div>
            <div className="breakdown-item">
              <div className="stat-label">{t('dashboard.metric.cacheWrite')}</div>
              <div className="breakdown-value">
                {summaryMetricValue(todayDetail.cacheCreationTokens, formatNumber)}
              </div>
            </div>
            <div className="breakdown-item">
              <div className="stat-label">{t('dashboard.metric.cacheHitRate')}</div>
              <div className="breakdown-value">{cacheHitValue}</div>
              {cacheHitHint && <div className="breakdown-hint">{cacheHitHint}</div>}
            </div>
          </div>
          <p className="breakdown-formula">{t('dashboard.breakdown.cacheHitFormula')}</p>
        </div>

        {/* Trend / by-model chart: range-scoped, independent of fixed summary */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('dashboard.usageOverview')}</div>
            <div className="card-header-actions">
              <span className="cache-timestamp">{rangeSummary}</span>
              {trendReady && trendLastUpdated !== null && (
                <span
                  className="cache-timestamp"
                  title={new Date(trendLastUpdated).toLocaleString(language)}
                >
                  {t('common.updated', {
                    time: relativeTime(trendLastUpdated, language),
                  })}
                </span>
              )}
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={openFullReport}
              >
                {t('dashboard.openFullReport')}
              </button>
            </div>
          </div>

          <div className="trend-controls">
            <div className="trend-control">
              <span className="trend-control-label">{t('dashboard.rangeLabel')}</span>
              <div
                className="granularity-tabs trend-preset-tabs"
                role="group"
                aria-label={t('dashboard.rangeLabel')}
              >
                {RANGE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={rangePreset === preset}
                    className={`granularity-tab ${rangePreset === preset ? 'active' : ''}`}
                    onClick={() => handleRangePresetChange(preset)}
                  >
                    {rangePresetLabels[preset]}
                  </button>
                ))}
              </div>
            </div>

            {rangePreset === 'custom' && (
              <div className="trend-custom-range">
                <div className="trend-control">
                  <span className="trend-control-label">{t('reports.since')}</span>
                  <div className="trend-date-picker">
                    <DatePicker
                      value={customSince}
                      onChange={(date) => onFiltersChange({ customSince: date })}
                      label={t('reports.since')}
                    />
                  </div>
                </div>
                <div className="trend-control">
                  <span className="trend-control-label">{t('reports.until')}</span>
                  <div className="trend-date-picker">
                    <DatePicker
                      value={customUntil}
                      onChange={(date) => onFiltersChange({ customUntil: date })}
                      label={t('reports.until')}
                      align="right"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="trend-control">
              <span className="trend-control-label">{t('dashboard.granularityLabel')}</span>
              <div
                className="granularity-tabs"
                role="group"
                aria-label={t('dashboard.granularityLabel')}
              >
                {GRANULARITIES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={granularity === g}
                    className={`granularity-tab ${granularity === g ? 'active' : ''}`}
                    onClick={() => onFiltersChange({ granularity: g })}
                  >
                    {granularityLabels[g]}
                  </button>
                ))}
              </div>
            </div>

            <div className="trend-control">
              <span className="trend-control-label">{t('dashboard.metricLabel')}</span>
              <div
                className="granularity-tabs"
                role="group"
                aria-label={t('dashboard.metricLabel')}
              >
                {METRICS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={metric === option}
                    className={`granularity-tab ${metric === option ? 'active' : ''}`}
                    onClick={() => onFiltersChange({ metric: option })}
                  >
                    {metricLabels[option]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {rangeProblemText && (
            <p className="trend-range-warning" role="status">
              {rangeProblemText}
            </p>
          )}

          {trendReady && trendError && (
            <ReportErrorState
              message={t('dashboard.error.refreshFailed')}
              detail={describeReportFailure(trendError, t)}
              retrying={trendBusy}
              onRetry={retryTrend}
            />
          )}

          {trendStatus === 'loading' ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
              <div className="spinner" />
            </div>
          ) : trendStatus === 'error' ? (
            <ReportErrorState
              message={t('dashboard.error.title')}
              detail={describeReportFailure(trendError, t)}
              retrying={trendBusy}
              onRetry={retryTrend}
            />
          ) : !effectiveTrend ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18" />
                  <path d="M7 14l3-4 3 3 5-7" />
                </svg>
              </div>
              <h3>{t('chart.noDataTrend')}</h3>
            </div>
          ) : effectiveTrend.from === effectiveTrend.to && singleDayDetail ? (
            <div className="chart-main day-detail-inline">
              <div className="day-detail-inline-header">
                <div className="card-title">{t('dashboard.dayDetail.title')}</div>
                <span className="cache-timestamp">
                  {formatDisplayDate(language, effectiveTrend.from)}
                </span>
              </div>
              <DayDetailContent detail={singleDayDetail} />
            </div>
          ) : !hasTrendData ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18" />
                  <path d="M7 14l3-4 3 3 5-7" />
                </svg>
              </div>
              <h3>{t('dashboard.noData.title')}</h3>
              <p>{t('dashboard.noData.body')}</p>
            </div>
          ) : (
            <div>
              <div
                className="chart-view-tabs"
                role="tablist"
                aria-label={t('dashboard.chartViewLabel')}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartView === 'trend'}
                  className={`chart-view-tab ${chartView === 'trend' ? 'active' : ''}`}
                  onClick={() => onFiltersChange({ chartView: 'trend' })}
                >
                  {t('dashboard.trend')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartView === 'model'}
                  className={`chart-view-tab ${chartView === 'model' ? 'active' : ''}`}
                  onClick={() => onFiltersChange({ chartView: 'model' })}
                >
                  {t('dashboard.byModel')}
                </button>
              </div>

              <div className="chart-main">
                {chartView === 'trend' && (
                  <LineChart
                    entries={chartEntries}
                    height={360}
                    fromDate={effectiveTrend.from}
                    toDate={effectiveTrend.to}
                    granularity={granularity}
                    metric={metric}
                    today={today}
                    onSelectDate={handleSelectBucket}
                  />
                )}
                {chartView === 'model' && (
                  <BarChart
                    entries={chartEntries}
                    height={360}
                    title={
                      metric === 'cost'
                        ? t('chart.costUsageByModel', {
                            granularity: granularityLabels[granularity],
                          })
                        : t('chart.tokenUsageByModel', {
                            granularity: granularityLabels[granularity],
                          })
                    }
                    fromDate={effectiveTrend.from}
                    toDate={effectiveTrend.to}
                    granularity={granularity}
                    metric={metric}
                    today={today}
                    onSelectDate={handleSelectBucket}
                  />
                )}
              </div>
              <p className="chart-hint">
                {granularity === 'daily'
                  ? t('dashboard.clickDayHint')
                  : t('dashboard.clickBucketHint')}
              </p>
            </div>
          )}
        </div>

        {/* Per-agent usage ranking over the effective trend range (all agents) */}
        {agentRanking.complete && agentRanking.rows.length > 0 && (
          <div className="card">
            <div className="card-header">
              <div className="card-title">{t('dashboard.agentRanking.title')}</div>
              <div className="card-header-actions">
                <span
                  className="cache-timestamp"
                  title={agentRanking.supportedAgents
                    .map((agent) => getAgentLabel(agent, t('common.allAgents')))
                    .join(', ')}
                >
                  {t('dashboard.agentRanking.meta', {
                    active: agentRanking.activeCount,
                    supported: agentRanking.supportedCount,
                  })}
                </span>
                <span className="cache-timestamp">{rangeSummary}</span>
              </div>
            </div>
            <div className="agent-ranking-wrap">
              <table className="agent-ranking-table">
                <thead>
                  <tr>
                    <th scope="col" className="agent-ranking-rank">
                      {t('dashboard.agentRanking.rank')}
                    </th>
                    <th scope="col">{t('dashboard.agent')}</th>
                    <th scope="col" className="numeric">
                      {t('dashboard.metricOption.tokens')}
                    </th>
                    <th scope="col" className="numeric">
                      {t('dashboard.metricOption.cost')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {agentRanking.rows.map((row, index) => (
                    <tr key={row.agent}>
                      <td className="agent-ranking-rank">{index + 1}</td>
                      <td className="agent-ranking-name">
                        {getAgentLabel(row.agent, t('common.allAgents'))}
                      </td>
                      <td className="numeric">{formatNumber(row.totalTokens)}</td>
                      <td className="numeric">
                        {typeof row.totalCost === 'number' ? formatCost(row.totalCost) : missing}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Yearly activity heat map for the current agent (loaded on demand) */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('dashboard.heatmap.title')}</div>
            <div className="card-header-actions">
              {heatmapReady && heatmapLastUpdated !== null && (
                <span
                  className="cache-timestamp"
                  title={new Date(heatmapLastUpdated).toLocaleString(language)}
                >
                  {t('common.updated', {
                    time: relativeTime(heatmapLastUpdated, language),
                  })}
                </span>
              )}
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleHeatmapRefresh}
                disabled={heatmapBusy}
                title={t('dashboard.heatmap.refresh')}
              >
                {heatmapBusy ? (
                  <span
                    className="spinner"
                    style={{ width: '14px', height: '14px', borderWidth: '2px' }}
                  />
                ) : (
                  <RefreshIcon />
                )}
                {t('common.refresh')}
              </button>
              <div className="heatmap-meta">
                <span>{t('dashboard.heatmap.last12Months')}</span>
                <span>{t('dashboard.heatmap.scope', { agent: activeAgentName })}</span>
              </div>
            </div>
          </div>

          {heatmapReady &&
            (heatmapPartialInputWarnings.length > 0 || heatmapPricing.hasMissingPricing) && (
              <div className="report-warning-stack">
                {heatmapPartialInputWarnings.length > 0 && (
                  <ReportWarningState
                    title={t('reportWarning.partialInput.title')}
                    detail={t('reportWarning.partialInput.detail')}
                    diagnostics={heatmapPartialInputWarnings}
                  />
                )}
                {heatmapPricing.hasMissingPricing && (
                  <ReportWarningState
                    title={t('reportWarning.pricing.title')}
                    detail={t('reportWarning.pricing.detail')}
                    models={heatmapPricing.unpricedModels}
                  />
                )}
              </div>
            )}

          {heatmapReady && heatmapError && (
            <ReportErrorState
              message={t('dashboard.error.refreshFailed')}
              detail={describeReportFailure(heatmapError, t)}
              retrying={heatmapLoading}
              onRetry={handleHeatmapRefresh}
            />
          )}

          {heatmapDisplayStatus === 'loading' ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
              <div className="spinner" />
            </div>
          ) : heatmapDisplayStatus === 'error' ? (
            <ReportErrorState
              message={t('dashboard.error.title')}
              detail={describeReportFailure(heatmapError, t)}
              retrying={heatmapLoading}
              onRetry={handleHeatmapRefresh}
            />
          ) : heatmapDisplayStatus === 'idle' ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
              </div>
              <h3>{t('dashboard.heatmap.loadTitle')}</h3>
              <p>{t('dashboard.heatmap.loadBody')}</p>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ marginTop: '12px' }}
                onClick={handleHeatmapRefresh}
              >
                {t('common.loadData')}
              </button>
            </div>
          ) : heatmapEntries.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18" />
                  <path d="M7 14l3-4 3 3 5-7" />
                </svg>
              </div>
              <h3>{t('dashboard.heatmap.noDataTitle')}</h3>
              <p>{t('dashboard.heatmap.noDataBody')}</p>
            </div>
          ) : (
            <HeatMapChart
              entries={heatmapEntries}
              height={200}
              fromDate={heatmapSinceDate}
              toDate={today}
              onSelectDate={openDayDetail}
            />
          )}
        </div>

        {/* Quick actions */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">{t('dashboard.quickActions')}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <button type="button" className="btn btn-secondary" onClick={openFullReport}>
              {t('dashboard.generateReport')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/agents')}>
              {t('dashboard.manageAgents')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/settings')}>
              {t('dashboard.configureApp')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => window.electronAPI.app.openExternal('https://ccusage.com/guide/getting-started')}
            >
              {t('common.documentation')}
            </button>
          </div>
        </div>
      </div>

      {selectedDayDetail && (
        <DayDetailDialog detail={selectedDayDetail} onClose={closeDetail} />
      )}
      {selectedMonthDetail && (
        <MonthDetailDialog
          detail={selectedMonthDetail}
          onClose={closeDetail}
          onSelectDay={openDayDetail}
        />
      )}
    </>
  );
}
