/**
 * Pure planning helpers for the dashboard's main daily queries.
 *
 * The dashboard needs two datasets: the fixed month-to-date summary
 * (`monthStart..today`) and the selected trend range (`trend.from..trend.to`).
 *
 * - `combined`: when the trend range overlaps or is adjacent to the
 *   month-to-date window (no calendar gap between them), does not extend past
 *   today, and the combined window stays within `MAX_COMBINED_QUERY_DAYS`, one
 *   daily query `min(trend.from, monthStart)..today` supplies both summary and
 *   trend data. That makes today's cards, the trend endpoint, and the update
 *   timestamp come from the exact same kernel result.
 * - `split`: far-history ranges, future ranges, or overly long combined spans
 *   keep two independent queries. In particular a far-history trend query
 *   stays purely historical so it keeps the longer historical cache TTL
 *   instead of being polluted by a combined query that always includes today.
 */
import { addDays, isValidIsoDate } from './date-range';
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

export interface DashboardQueryPlan {
  mode: DashboardQueryMode;
  /** Month-to-date window; always the summary query in split mode. */
  summary: DashboardQueryWindow;
  /** Selected trend window; always the trend query in split mode. */
  trend: DashboardQueryWindow;
  /** The single combined query in combined mode; null in split mode. */
  combined: DashboardQueryWindow | null;
  /** Inclusive calendar-day span of `combined` when combined, else null. */
  combinedDays: number | null;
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
 * True when the trend range overlaps the month-to-date window or is directly
 * adjacent to its start (`trend.to === monthStart - 1`), with no gap. Future
 * ranges starting after today are not treated as adjacent: the dashboard
 * intentionally never unions queries beyond today.
 */
export function isTrendAdjacentOrOverlappingMonthToDate(
  trend: DashboardTrendRange,
  monthStart: string,
  today: string
): boolean {
  if (
    !isValidIsoDate(today) ||
    !isValidIsoDate(monthStart) ||
    !isValidIsoDate(trend.from) ||
    !isValidIsoDate(trend.to)
  ) {
    return false;
  }
  if (trend.from > trend.to) return false;
  const dayBeforeMonthStart = addDays(monthStart, -1);
  return trend.to >= dayBeforeMonthStart && trend.from <= today;
}

/** Window used when a trend range is eligible for a combined query. */
export function getCombinedQueryWindow(
  trend: DashboardTrendRange,
  monthStart: string,
  today: string
): DashboardQueryWindow | null {
  if (!isTrendAdjacentOrOverlappingMonthToDate(trend, monthStart, today)) return null;
  // Never extend a combined query into the future: ranges ending after today
  // stay split so the summary query does not fetch future days (and every
  // combined query always includes today, otherwise it cannot supply the
  // month-to-date summary).
  if (trend.to > today) return null;
  const since = trend.from < monthStart ? trend.from : monthStart;
  return { since, until: today };
}

/**
 * Whether the trend range can be served by one combined daily query with the
 * month-to-date summary, including the safety span limit.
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

/** Build the main dashboard query plan from the local date and trend range. */
export function planDashboardQueries({
  today,
  monthStart,
  trend,
}: PlanDashboardQueriesInput): DashboardQueryPlan {
  const summary: DashboardQueryWindow = { since: monthStart, until: today };
  const trendQuery: DashboardQueryWindow = { since: trend.from, until: trend.to };
  const combinedWindow = getCombinedQueryWindow(trend, monthStart, today);
  const combinedDays = combinedWindow
    ? calendarDaysInclusive(combinedWindow.since, combinedWindow.until)
    : 0;

  if (combinedWindow && combinedDays > 0 && combinedDays <= MAX_COMBINED_QUERY_DAYS) {
    return {
      mode: 'combined',
      summary,
      trend: trendQuery,
      combined: combinedWindow,
      combinedDays,
    };
  }

  return {
    mode: 'split',
    summary,
    trend: trendQuery,
    combined: null,
    combinedDays: null,
  };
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
