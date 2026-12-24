/**
 * Pure local-date helpers shared by the dashboard range controls, chart
 * aggregation, and bucket drill-down. All dates are "YYYY-MM-DD" local
 * calendar dates; callers pass `today` explicitly so the logic stays testable
 * and ready for a future date-freshness trigger.
 */

export type Granularity = 'daily' | 'weekly' | 'monthly';
export type ChartMetric = 'tokens' | 'cost';
export type RangePreset = 'last7' | 'last30' | 'thisMonth' | 'thisYear' | 'custom';

export interface DateRange {
  from: string;
  to: string;
}

export interface ResolvedDateRange extends DateRange {
  preset: RangePreset;
  /** False when custom input was incomplete or reversed; from/to is still a safe query range. */
  valid: boolean;
  problem?: 'incompleteCustom' | 'reversedCustom';
}

export interface BucketBounds {
  from: string;
  to: string;
}

export function formatLocalDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parse "YYYY-MM-DD" into a local-midnight Date (never UTC to avoid off-by-one). */
export function parseLocalDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function getTodayLocalDate(now: Date = new Date()): string {
  return formatLocalDate(now);
}

/** Milliseconds until the next local calendar midnight (00:00:00.000). */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(0, nextMidnight.getTime() - now.getTime());
}

/**
 * Delay before the midnight recheck. A small buffer avoids firing a few
 * milliseconds early (which would recheck the old date and reschedule).
 */
export function nextMidnightTimerDelay(now: Date = new Date()): number {
  return Math.max(20, msUntilNextLocalMidnight(now) + 20);
}

export function addDays(isoDate: string, days: number): string {
  const dt = parseLocalDate(isoDate);
  dt.setDate(dt.getDate() + days);
  return formatLocalDate(dt);
}

export function getMonthStart(isoDate: string): string {
  const dt = parseLocalDate(isoDate);
  return formatLocalDate(new Date(dt.getFullYear(), dt.getMonth(), 1));
}

export function getMonthEnd(isoDate: string): string {
  const dt = parseLocalDate(isoDate);
  return formatLocalDate(new Date(dt.getFullYear(), dt.getMonth() + 1, 0));
}

/**
 * First day of the month `months` months from the month containing `isoDate`.
 * Uses calendar-month arithmetic (never day offsets) so month lengths, leap
 * years and year boundaries stay exact.
 */
export function addMonthsToMonthStart(isoDate: string, months: number): string {
  const dt = parseLocalDate(getMonthStart(isoDate));
  return formatLocalDate(new Date(dt.getFullYear(), dt.getMonth() + months, 1));
}

export function getYearStart(isoDate: string): string {
  const dt = parseLocalDate(isoDate);
  return `${dt.getFullYear()}-01-01`;
}

export function getMonthKey(isoDate: string): string {
  const dt = parseLocalDate(isoDate);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

/** ISO weeks start on Monday. */
export function getIsoWeekStart(isoDate: string): string {
  const dt = parseLocalDate(isoDate);
  const day = dt.getDay() || 7; // Monday = 1 … Sunday = 7
  dt.setDate(dt.getDate() - (day - 1));
  return formatLocalDate(dt);
}

export function getIsoWeekEnd(isoDate: string): string {
  return addDays(getIsoWeekStart(isoDate), 6);
}

/** ISO week key "YYYY-Www" for a calendar date. */
export function getIsoWeekKey(isoDate: string): string {
  const dt = parseLocalDate(isoDate);
  const tmp = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Stable bucket key used by both aggregation and gap-filled chart ranges. */
export function getBucketKey(isoDate: string, granularity: Granularity): string {
  if (granularity === 'daily') return isoDate;
  if (granularity === 'weekly') return getIsoWeekStart(isoDate);
  return `${getMonthKey(isoDate)}-01`;
}

/** Inclusive calendar bounds for the bucket identified by its key date. */
export function getBucketBounds(bucketDate: string, granularity: Granularity): BucketBounds {
  if (granularity === 'daily') return { from: bucketDate, to: bucketDate };
  if (granularity === 'weekly') {
    const from = getIsoWeekStart(bucketDate);
    return { from, to: addDays(from, 6) };
  }
  const from = getMonthStart(bucketDate);
  return { from, to: getMonthEnd(from) };
}

/** True when `today` falls in a current, not-yet-finished week/month bucket. */
export function isCurrentBucket(
  bucketDate: string,
  granularity: Granularity,
  today: string
): boolean {
  if (granularity === 'daily') return false;
  if (!isValidIsoDate(bucketDate) || !isValidIsoDate(today)) return false;
  const bounds = getBucketBounds(bucketDate, granularity);
  return today >= bounds.from && today <= bounds.to;
}

export function intersectDateRanges(a: DateRange, b: DateRange): DateRange | null {
  const from = a.from > b.from ? a.from : b.from;
  const to = a.to < b.to ? a.to : b.to;
  return from <= to ? { from, to } : null;
}

/**
 * Intersect a clicked week/month bucket with the currently displayed range.
 * The result is the inclusive custom daily range to drill into.
 */
export function getBucketIntersection(
  bucketDate: string,
  granularity: Granularity,
  range: DateRange
): DateRange | null {
  if (!isValidIsoDate(bucketDate)) return null;
  return intersectDateRanges(getBucketBounds(bucketDate, granularity), range);
}

function lastNDays(today: string, days: number): DateRange {
  return { from: addDays(today, -(days - 1)), to: today };
}

/**
 * Resolve the selected preset to an inclusive [from, to] calendar range.
 *
 * - last7:   today and the previous 6 days
 * - last30:  today and the previous 29 days
 * - thisMonth / thisYear: natural boundary through today
 * - custom:  the selected dates inclusive; reversed input is shown in
 *            chronological order, incomplete input falls back to last30 so a
 *            query is never empty.
 */
export function resolveDateRange(
  preset: RangePreset,
  today: string,
  custom?: { since?: string; until?: string }
): ResolvedDateRange {
  if (!isValidIsoDate(today)) {
    const fallback = getTodayLocalDate();
    if (fallback !== today) return resolveDateRange(preset, fallback, custom);
  }

  switch (preset) {
    case 'last7': {
      const range = lastNDays(today, 7);
      return { preset, ...range, valid: true };
    }
    case 'last30': {
      const range = lastNDays(today, 30);
      return { preset, ...range, valid: true };
    }
    case 'thisMonth':
      return { preset, from: getMonthStart(today), to: today, valid: true };
    case 'thisYear':
      return { preset, from: getYearStart(today), to: today, valid: true };
    case 'custom': {
      const since = custom?.since ?? '';
      const until = custom?.until ?? '';
      if (!isValidIsoDate(since) || !isValidIsoDate(until)) {
        return {
          preset,
          ...lastNDays(today, 30),
          valid: false,
          problem: 'incompleteCustom',
        };
      }
      if (since > until) {
        return {
          preset,
          from: until,
          to: since,
          valid: false,
          problem: 'reversedCustom',
        };
      }
      return { preset, from: since, to: until, valid: true };
    }
  }
}
