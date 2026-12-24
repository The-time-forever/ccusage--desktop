/**
 * Pure planning helpers for the dashboard's main daily queries.
 *
 * The dashboard needs two datasets: the fixed month-to-date summary
 * (`monthStart..today`) and the selected trend range (`trend.from..trend.to`).
 *
 * Future dates are clipped from the effective trend range so they are never
 * queried, never rendered as fake zero buckets, and never clickable. The
 * user-selected range is kept separately (`requestedTrend`) for UI display.
 *
 * - `combined`: when the effective trend range overlaps or is adjacent to the
 *   month-to-date window (no calendar gap between them), does not extend past
 *   today (guaranteed by the effective-range clamp), and the combined window
 *   stays within `MAX_COMBINED_QUERY_DAYS`, one daily query
 *   `min(effectiveTrend.from, monthStart)..today` supplies both summary and
 *   trend data. That makes today's cards, the trend endpoint, and the update
 *   timestamp come from the exact same kernel result.
 * - `split`: far-history ranges, fully-future ranges, or overly long combined
 *   spans keep two independent queries. The summary query always covers
 *   `monthStart..today`; the trend's current-month segment is served only by
 *   the displayed summary snapshot, while `historicalTrend` (if any) queries
 *   just `[effectiveTrend.from, min(effectiveTrend.to, monthStart - 1)]`.
 *   A purely historical trend query therefore keeps the longer historical
 *   cache TTL instead of being polluted by a query that includes today.
 */
import type { CliExecutionResult, ReportOptions } from '@shared/types';
import { addDays, isValidIsoDate } from './date-range';
import { deriveReportStatus, type ReportLoadStatus } from './report-errors';
import type { ReportFailure } from './report-query-state';
import type { MissingPricingSummary } from './report-warnings';

/**
 * Safety ceiling for a combined query window, counted inclusively in calendar
 * days (for example 2026-01-01..2026-01-01 is 1 day). A year is 365/366 days,
 * so 400 supports "This year" plus a little adjacent history while refusing
 * multi-year custom ranges.
 */
export const MAX_COMBINED_QUERY_DAYS = 400;

export type DashboardQueryMode = 'combined' | 'split';

export interface DashboardTrendRange {
  from: string;
  to: string;
}

export interface DashboardQueryWindow {
  since: string;
  until: string;
}

export interface SplitTrendPieces {
  /** Historical segment strictly before monthStart; queried independently. */
  historical: DashboardQueryWindow | null;
  /** Current-month segment served by the displayed summary snapshot. */
  currentMonth: DashboardTrendRange | null;
}

export interface DashboardQueryPlan {
  mode: DashboardQueryMode;
  /** Original user-selected trend range, retained for UI display/controls. */
  requestedTrend: DashboardTrendRange;
  /**
   * Trend range clamped to today. Null when the whole range is in the future
   * (or invalid), in which case no trend data is queried or rendered.
   */
  effectiveTrend: DashboardTrendRange | null;
  /** Month-to-date window; always the summary query in split mode. */
  summary: DashboardQueryWindow;
  /** The single combined query in combined mode; null in split mode. */
  combined: DashboardQueryWindow | null;
  /** Inclusive calendar-day span of `combined` when combined, else null. */
  combinedDays: number | null;
  /**
   * Split mode only: historical trend piece strictly before monthStart,
   * `[effectiveTrend.from, min(effectiveTrend.to, monthStart - 1)]`.
   * Null when combined, when the effective trend is empty, or when there is
   * no pre-month segment to query.
   */
  historicalTrend: DashboardQueryWindow | null;
}

export interface PlanDashboardQueriesInput {
  today: string;
  monthStart: string;
  trend: DashboardTrendRange;
}

function toUtcDayNumber(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/**
 * Inclusive count of calendar days between two ISO dates, ignoring time zones
 * and DST (`2026-02-28..2026-03-01` is 2). Returns 0 for invalid or reversed
 * inputs so callers can reject them safely.
 */
export function calendarDaysInclusive(from: string, to: string): number {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) return 0;
  return toUtcDayNumber(to) - toUtcDayNumber(from) + 1;
}

/**
 * Clip the requested trend range to `today`. Returns null when the range is
 * invalid, reversed, or starts after today (entirely in the future).
 * Ranges that straddle today keep their start and end at today.
 */
export function getEffectiveTrendRange(
  trend: DashboardTrendRange,
  today: string
): DashboardTrendRange | null {
  if (
    !isValidIsoDate(today) ||
    !isValidIsoDate(trend.from) ||
    !isValidIsoDate(trend.to)
  ) {
    return null;
  }
  if (trend.from > trend.to) return null;
  if (trend.from > today) return null;
  return {
    from: trend.from,
    to: trend.to > today ? today : trend.to,
  };
}

/**
 * Range actually displayed and opened by the dashboard: the effective trend
 * range clamped to today. Null when the effective range is empty (entirely
 * future or invalid), so range labels are hidden and "open full report" is
 * disabled instead of showing/opening a range that was never queried.
 */
export function getDashboardDisplayRange(
  effectiveTrend: DashboardTrendRange | null
): DashboardTrendRange | null {
  if (!effectiveTrend) return null;
  if (!isValidIsoDate(effectiveTrend.from) || !isValidIsoDate(effectiveTrend.to)) {
    return null;
  }
  if (effectiveTrend.from > effectiveTrend.to) return null;
  return { from: effectiveTrend.from, to: effectiveTrend.to };
}

/**
 * True when the effective trend range overlaps the month-to-date window or is
 * directly adjacent to its start (`effectiveTrend.to === monthStart - 1`),
 * with no gap. Ranges entirely after today are clamped to an empty range and
 * never treated as adjacent.
 */
export function isTrendAdjacentOrOverlappingMonthToDate(
  trend: DashboardTrendRange,
  monthStart: string,
  today: string
): boolean {
  if (!isValidIsoDate(monthStart) || !isValidIsoDate(today)) return false;
  const effective = getEffectiveTrendRange(trend, today);
  if (!effective) return false;
  const dayBeforeMonthStart = addDays(monthStart, -1);
  return effective.to >= dayBeforeMonthStart && effective.from <= today;
}

/**
 * Window used when a trend range is eligible for a combined query. The
 * decision is based on the effective (clamped) trend range, so a range ending
 * in the future can still combine up to today.
 */
export function getCombinedQueryWindow(
  trend: DashboardTrendRange,
  monthStart: string,
  today: string
): DashboardQueryWindow | null {
  const effective = getEffectiveTrendRange(trend, today);
  if (!effective) return null;
  if (!isTrendAdjacentOrOverlappingMonthToDate(effective, monthStart, today)) return null;
  const since = effective.from < monthStart ? effective.from : monthStart;
  return { since, until: today };
}

/**
 * Whether the effective trend range can be served by one combined daily query
 * with the month-to-date summary, including the safety span limit.
 */
export function canCombineTrendRange(
  today: string,
  monthStart: string,
  trend: DashboardTrendRange
): boolean {
  const window = getCombinedQueryWindow(trend, monthStart, today);
  if (!window) return false;
  const days = calendarDaysInclusive(window.since, window.until);
  return days > 0 && days <= MAX_COMBINED_QUERY_DAYS;
}

/**
 * Split the effective trend range into its two possible pieces:
 * - `historical`: dates strictly before monthStart (queried independently);
 * - `currentMonth`: dates in [monthStart, today] served by the summary snapshot.
 * Future dates are excluded by the effective-range clamp.
 */
export function getSplitTrendPieces(
  trend: DashboardTrendRange,
  monthStart: string,
  today: string
): SplitTrendPieces {
  if (!isValidIsoDate(monthStart)) {
    return { historical: null, currentMonth: null };
  }
  const effective = getEffectiveTrendRange(trend, today);
  if (!effective) return { historical: null, currentMonth: null };

  const dayBeforeMonthStart = addDays(monthStart, -1);
  const historical =
    effective.from <= dayBeforeMonthStart
      ? {
          since: effective.from,
          until:
            effective.to <= dayBeforeMonthStart ? effective.to : dayBeforeMonthStart,
        }
      : null;

  const currentFrom = effective.from > monthStart ? effective.from : monthStart;
  const currentMonth =
    currentFrom <= effective.to ? { from: currentFrom, to: effective.to } : null;

  return { historical, currentMonth };
}

/** Build the main dashboard query plan from the local date and trend range. */
export function planDashboardQueries({
  today,
  monthStart,
  trend,
}: PlanDashboardQueriesInput): DashboardQueryPlan {
  const requestedTrend: DashboardTrendRange = { from: trend.from, to: trend.to };
  const summary: DashboardQueryWindow = { since: monthStart, until: today };
  const effectiveTrend = getEffectiveTrendRange(trend, today);
  const combinedWindow = effectiveTrend
    ? getCombinedQueryWindow(effectiveTrend, monthStart, today)
    : null;
  const combinedDays = combinedWindow
    ? calendarDaysInclusive(combinedWindow.since, combinedWindow.until)
    : 0;

  if (
    effectiveTrend &&
    combinedWindow &&
    combinedDays > 0 &&
    combinedDays <= MAX_COMBINED_QUERY_DAYS
  ) {
    return {
      mode: 'combined',
      requestedTrend,
      effectiveTrend,
      summary,
      combined: combinedWindow,
      combinedDays,
      historicalTrend: null,
    };
  }

  const pieces = getSplitTrendPieces(trend, monthStart, today);
  return {
    mode: 'split',
    requestedTrend,
    effectiveTrend,
    summary,
    combined: null,
    combinedDays: null,
    historicalTrend: pieces.historical,
  };
}

/** True when an effective trend range intersects the month-to-date window. */
export function trendIntersectsMonthToDate(
  effectiveTrend: DashboardTrendRange | null,
  monthStart: string,
  today: string
): boolean {
  if (!effectiveTrend) return false;
  if (!isValidIsoDate(monthStart) || !isValidIsoDate(today)) return false;
  return effectiveTrend.from <= today && effectiveTrend.to >= monthStart;
}

export type DashboardTrendSourceStatus = 'ready' | 'loading' | 'error';

export interface SplitTrendStatusInput {
  usesSummary: boolean;
  usesHistorical: boolean;
  summaryStatus: DashboardTrendSourceStatus;
  historicalStatus: DashboardTrendSourceStatus;
}

/**
 * Combine split-mode trend source statuses. A trend range intersecting the
 * current month needs the displayed summary snapshot (current or retained);
 * a historical piece needs the historical query. Any still-loading required
 * source keeps the trend loading (never render only one side), and a failed
 * required source makes the trend error. Ready only when every required
 * source is ready.
 */
export function deriveSplitTrendStatus({
  usesSummary,
  usesHistorical,
  summaryStatus,
  historicalStatus,
}: SplitTrendStatusInput): DashboardTrendSourceStatus {
  const required: DashboardTrendSourceStatus[] = [];
  if (usesSummary) required.push(summaryStatus);
  if (usesHistorical) required.push(historicalStatus);
  if (required.length === 0) return 'ready';
  if (required.includes('loading')) return 'loading';
  if (required.includes('error')) return 'error';
  return 'ready';
}

export type DashboardTrendStatus = ReportLoadStatus | 'empty';

export interface TrendCoordinationInput {
  effectiveTrend: DashboardTrendRange | null;
  isCombined: boolean;
  monthStart: string;
  today: string;
  /** Split-mode historical query window; null in combined mode or for an empty range. */
  historicalTrend: DashboardQueryWindow | null;
  /** Displayed summary snapshot (current or same-identity retained), or null. */
  summarySnapshot: { timestamp: number } | null;
  /** Displayed summary status after retained-snapshot fallback. */
  summaryStatus: ReportLoadStatus;
  summaryLoading: boolean;
  summaryError: ReportFailure | null;
  combinedResult: CliExecutionResult | null;
  combinedParsed: boolean;
  combinedLoading: boolean;
  combinedError: ReportFailure | null;
  historicalResult: CliExecutionResult | null;
  historicalParsed: boolean;
  historicalLoading: boolean;
  historicalError: ReportFailure | null;
  historicalLastUpdated: number | null;
}

export interface TrendCoordination {
  status: DashboardTrendStatus;
  error: ReportFailure | null;
  ready: boolean;
  /** True while a required trend source is loading (drives retry spinners). */
  loading: boolean;
  usesSummary: boolean;
  usesHistorical: boolean;
  /** Derived status of the split historical query ('ready' when unused). */
  historicalStatus: ReportLoadStatus;
  intersectsMonthToDate: boolean;
  lastUpdated: number | null;
}

/**
 * Coordinate the trend card's status, error, busy flag, timestamp and source
 * flags across combined, split (current-month summary +/or historical), and
 * empty (entirely future) effective ranges. Behavior matches the dashboard's
 * previous inline branches:
 * - combined: one query supplies the trend, timestamp matches the displayed
 *   summary snapshot;
 * - split: required summary (current or retained snapshot) and/or historical
 *   query determine status; a summary failure only surfaces in the trend area
 *   when no displayed snapshot exists; timestamp is never mixed (summary
 *   snapshot when the range intersects the current month, historical
 *   timestamp for pure-history ranges);
 * - empty effective range: no query, no error, not ready, not loading.
 */
export function deriveTrendCoordination({
  effectiveTrend,
  isCombined,
  monthStart,
  today,
  historicalTrend,
  summarySnapshot,
  summaryStatus,
  summaryLoading,
  summaryError,
  combinedResult,
  combinedParsed,
  combinedLoading,
  combinedError,
  historicalResult,
  historicalParsed,
  historicalLoading,
  historicalError,
  historicalLastUpdated,
}: TrendCoordinationInput): TrendCoordination {
  const intersectsMonthToDate = trendIntersectsMonthToDate(
    effectiveTrend,
    monthStart,
    today
  );
  const usesSummary = !isCombined && intersectsMonthToDate;
  const usesHistorical = !isCombined && historicalTrend !== null;

  const combinedTrendStatus = deriveReportStatus(
    combinedResult,
    combinedParsed,
    combinedLoading,
    combinedError
  );
  const historicalStatus: ReportLoadStatus = usesHistorical
    ? deriveReportStatus(
        historicalResult,
        historicalParsed,
        historicalLoading,
        historicalError
      )
    : 'ready';

  const status: DashboardTrendStatus = !effectiveTrend
    ? 'empty'
    : isCombined
      ? combinedTrendStatus
      : deriveSplitTrendStatus({
          usesSummary,
          usesHistorical,
          summaryStatus,
          historicalStatus,
        });
  const ready = status === 'ready';

  const error = !effectiveTrend
    ? null
    : isCombined
      ? combinedError
      : usesHistorical && historicalError
        ? historicalError
        : usesSummary && summarySnapshot === null
          ? summaryError
          : null;

  const loading = isCombined
    ? combinedLoading
    : (usesSummary && summarySnapshot === null && summaryLoading) ||
      (usesHistorical && historicalLoading);

  const lastUpdated =
    !ready || !effectiveTrend
      ? null
      : isCombined || usesSummary
        ? summarySnapshot?.timestamp ?? null
        : historicalLastUpdated;

  return {
    status,
    error,
    ready,
    loading,
    usesSummary,
    usesHistorical,
    historicalStatus,
    intersectsMonthToDate,
    lastUpdated,
  };
}

export interface SplitTrendEntrySources<TEntry extends { date?: string }> {
  /** Current displayed summary snapshot entries (may be same-identity retained). */
  summaryEntries: readonly TEntry[] | null | undefined;
  /** Entries returned by the split historical trend query. */
  historicalEntries: readonly TEntry[] | null | undefined;
  effectiveTrend: DashboardTrendRange | null;
  monthStart: string;
}

/**
 * Merge split-mode trend entries:
 * - historical entries cover dates < monthStart inside `effectiveTrend`;
 * - summary snapshot entries cover dates >= monthStart inside `effectiveTrend`
 *   and win on date collisions.
 * Entries are sorted by date and deduplicated by date, so weekly/monthly
 * buckets that straddle the month boundary merge both sides before
 * aggregation.
 */
export function mergeSplitTrendEntries<TEntry extends { date?: string }>({
  summaryEntries,
  historicalEntries,
  effectiveTrend,
  monthStart,
}: SplitTrendEntrySources<TEntry>): TEntry[] {
  if (!effectiveTrend || !isValidIsoDate(monthStart)) return [];
  if (
    !isValidIsoDate(effectiveTrend.from) ||
    !isValidIsoDate(effectiveTrend.to) ||
    effectiveTrend.from > effectiveTrend.to
  ) {
    return [];
  }

  const byDate = new Map<string, TEntry>();
  const dayBeforeMonthStart = addDays(monthStart, -1);
  const historicalTo =
    effectiveTrend.to <= dayBeforeMonthStart ? effectiveTrend.to : dayBeforeMonthStart;

  if (historicalEntries && effectiveTrend.from <= historicalTo) {
    for (const entry of historicalEntries) {
      if (!entry.date || !isValidIsoDate(entry.date)) continue;
      if (entry.date < effectiveTrend.from || entry.date > historicalTo) continue;
      byDate.set(entry.date, entry);
    }
  }

  const summaryFrom = effectiveTrend.from > monthStart ? effectiveTrend.from : monthStart;
  if (summaryEntries && summaryFrom <= effectiveTrend.to) {
    for (const entry of summaryEntries) {
      if (!entry.date || !isValidIsoDate(entry.date)) continue;
      if (entry.date < summaryFrom || entry.date > effectiveTrend.to) continue;
      byDate.set(entry.date, entry);
    }
  }

  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, entry]) => entry);
}

export interface SummarySnapshotIdentity {
  agent: string;
  today: string;
  monthStart: string;
}

export interface SummarySnapshot<TEntry> {
  identity: SummarySnapshotIdentity;
  entries: TEntry[];
  /**
   * Missing-pricing diagnostics captured with this snapshot. Retained so a
   * same-identity summary keeps showing warnings derived from CLI totals even
   * when per-entry data carries no explicit missingPricing flags.
   */
  pricing: MissingPricingSummary;
  timestamp: number;
}

/** Stable key for the identity a retained summary snapshot belongs to. */
export function createSummaryIdentityKey(identity: SummarySnapshotIdentity): string {
  return JSON.stringify([identity.agent, identity.today, identity.monthStart]);
}

/** A retained snapshot may only be reused for the exact same agent/date/month. */
export function isSameSummaryIdentity(
  a: SummarySnapshotIdentity,
  b: SummarySnapshotIdentity
): boolean {
  return a.agent === b.agent && a.today === b.today && a.monthStart === b.monthStart;
}

/**
 * Pick the summary snapshot to render: the current ready snapshot when
 * available, otherwise a retained snapshot only if it matches the active
 * identity. A snapshot for an old agent/date/month is never returned.
 */
export function selectDisplayedSummarySnapshot<TEntry>(
  current: SummarySnapshot<TEntry> | null,
  retained: SummarySnapshot<TEntry> | null,
  identity: SummarySnapshotIdentity
): SummarySnapshot<TEntry> | null {
  if (current && isSameSummaryIdentity(current.identity, identity)) return current;
  if (retained && isSameSummaryIdentity(retained.identity, identity)) return retained;
  return null;
}

/** Filter report entries to an inclusive calendar-date range. */
export function filterEntriesByDateRange<T extends { date?: string }>(
  entries: T[],
  from: string,
  to: string
): T[] {
  return entries.filter((entry) => !!entry.date && entry.date >= from && entry.date <= to);
}

/**
 * Report options for one dashboard main/trend daily query. All-agents view
 * explicitly requests `--by-agent` breakdowns; agent-specific queries omit it.
 */
export function buildDashboardReportOptions(
  window: DashboardQueryWindow | null,
  agent: string | undefined,
  byAgent: boolean
): ReportOptions | null {
  if (!window) return null;
  return {
    agent,
    period: 'daily',
    json: true,
    ...(byAgent ? { byAgent: true } : {}),
    since: window.since,
    until: window.until,
  };
}
