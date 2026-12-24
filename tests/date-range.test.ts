import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsToMonthStart,
  getBucketBounds,
  getBucketIntersection,
  getBucketKey,
  getIsoWeekEnd,
  getIsoWeekKey,
  getIsoWeekStart,
  getMonthEnd,
  getMonthKey,
  getMonthStart,
  getYearStart,
  intersectDateRanges,
  isCurrentBucket,
  isValidIsoDate,
  resolveDateRange,
  type Granularity,
} from '@renderer/utils/date-range';
import {
  aggregateEntries,
  computeSinceDate,
  formatBucketLabel,
  generateDateRange,
} from '@renderer/utils/chart-helpers';
import {
  MAX_COMBINED_QUERY_DAYS,
  calendarDaysInclusive,
  canCombineTrendRange,
  createSummaryIdentityKey,
  deriveSplitTrendStatus,
  filterEntriesByDateRange,
  getCombinedQueryWindow,
  getEffectiveTrendRange,
  getSplitTrendPieces,
  isSameSummaryIdentity,
  isTrendAdjacentOrOverlappingMonthToDate,
  mergeSplitTrendEntries,
  planDashboardQueries,
  selectDisplayedSummarySnapshot,
  trendIntersectsMonthToDate,
  type SummarySnapshot,
  type SummarySnapshotIdentity,
} from '@renderer/utils/dashboard-query-plan';
import { makeEntry } from './fixtures';

describe('resolveDateRange', () => {
  it('resolves last7 and last30 across month ends, leap day and year boundary', () => {
    expect(resolveDateRange('last7', '2026-03-31')).toEqual({
      preset: 'last7',
      from: '2026-03-25',
      to: '2026-03-31',
      valid: true,
    });
    expect(resolveDateRange('last30', '2026-03-31')).toEqual({
      preset: 'last30',
      from: '2026-03-02',
      to: '2026-03-31',
      valid: true,
    });
    expect(resolveDateRange('last7', '2024-02-29')).toEqual({
      preset: 'last7',
      from: '2024-02-23',
      to: '2024-02-29',
      valid: true,
    });
    expect(resolveDateRange('last30', '2024-02-29')).toEqual({
      preset: 'last30',
      from: '2024-01-31',
      to: '2024-02-29',
      valid: true,
    });
    expect(resolveDateRange('last7', '2026-01-01')).toEqual({
      preset: 'last7',
      from: '2025-12-26',
      to: '2026-01-01',
      valid: true,
    });
    expect(resolveDateRange('last30', '2026-01-01')).toEqual({
      preset: 'last30',
      from: '2025-12-03',
      to: '2026-01-01',
      valid: true,
    });
  });

  it('resolves thisMonth and thisYear at month ends, leap day and year start', () => {
    expect(resolveDateRange('thisMonth', '2024-02-29')).toEqual({
      preset: 'thisMonth',
      from: '2024-02-01',
      to: '2024-02-29',
      valid: true,
    });
    expect(resolveDateRange('thisMonth', '2026-12-31')).toEqual({
      preset: 'thisMonth',
      from: '2026-12-01',
      to: '2026-12-31',
      valid: true,
    });
    expect(resolveDateRange('thisYear', '2026-01-01')).toEqual({
      preset: 'thisYear',
      from: '2026-01-01',
      to: '2026-01-01',
      valid: true,
    });
    expect(resolveDateRange('thisYear', '2026-12-31')).toEqual({
      preset: 'thisYear',
      from: '2026-01-01',
      to: '2026-12-31',
      valid: true,
    });
  });

  it('resolves custom ranges and reports invalid inputs without empty ranges', () => {
    expect(
      resolveDateRange('custom', '2026-12-24', {
        since: '2026-12-07',
        until: '2026-12-20',
      })
    ).toEqual({
      preset: 'custom',
      from: '2026-12-07',
      to: '2026-12-20',
      valid: true,
    });
    expect(
      resolveDateRange('custom', '2024-02-29', {
        since: '2024-02-29',
        until: '2024-02-29',
      })
    ).toEqual({
      preset: 'custom',
      from: '2024-02-29',
      to: '2024-02-29',
      valid: true,
    });
    expect(
      resolveDateRange('custom', '2026-12-24', {
        since: '2026-12-20',
        until: '2026-12-07',
      })
    ).toEqual({
      preset: 'custom',
      from: '2026-12-07',
      to: '2026-12-20',
      valid: false,
      problem: 'reversedCustom',
    });
    expect(resolveDateRange('custom', '2026-12-24', { since: '2026-12-07' })).toEqual({
      preset: 'custom',
      from: '2026-11-25',
      to: '2026-12-24',
      valid: false,
      problem: 'incompleteCustom',
    });
    expect(
      resolveDateRange('custom', '2026-12-24', {
        since: '2026-02-30',
        until: '2026-12-10',
      })
    ).toEqual({
      preset: 'custom',
      from: '2026-11-25',
      to: '2026-12-24',
      valid: false,
      problem: 'incompleteCustom',
    });
  });

  it('validates real calendar dates including leap years', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-04-31')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-1-01')).toBe(false);
    expect(isValidIsoDate('')).toBe(false);
  });

  it('keeps date math consistent across boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(getMonthEnd('2024-02-10')).toBe('2024-02-29');
    expect(getMonthEnd('2026-02-10')).toBe('2026-02-28');
    expect(getMonthStart('2026-12-31')).toBe('2026-12-01');
    expect(getYearStart('2026-12-31')).toBe('2026-01-01');
    expect(getMonthKey('2026-12-31')).toBe('2026-12');
    expect(addMonthsToMonthStart('2026-01-15', -11)).toBe('2025-02-01');
    expect(addMonthsToMonthStart('2024-02-29', 12)).toBe('2025-02-01');
  });
});

describe('preset windows and bucket generation', () => {
  it('generates 30 daily, 26 weekly and 12 monthly groups', () => {
    const cases: Array<{
      granularity: Granularity;
      today: string;
      count: number;
      first?: string;
      last?: string;
    }> = [
      { granularity: 'daily', today: '2026-12-31', count: 30, first: '2026-12-02', last: '2026-12-31' },
      { granularity: 'daily', today: '2024-02-29', count: 30, first: '2024-01-31', last: '2024-02-29' },
      { granularity: 'daily', today: '2026-01-01', count: 30, first: '2025-12-03', last: '2026-01-01' },
      { granularity: 'weekly', today: '2026-12-31', count: 26, first: '2026-07-06', last: '2026-12-28' },
      { granularity: 'weekly', today: '2026-01-01', count: 26, first: '2025-07-07', last: '2025-12-29' },
      { granularity: 'weekly', today: '2024-02-29', count: 26, last: '2024-02-26' },
      { granularity: 'monthly', today: '2026-12-31', count: 12, first: '2026-01-01', last: '2026-12-01' },
      { granularity: 'monthly', today: '2026-01-15', count: 12, first: '2025-02-01', last: '2026-01-01' },
      { granularity: 'monthly', today: '2024-02-29', count: 12, first: '2023-03-01', last: '2024-02-01' },
    ];

    for (const item of cases) {
      const since = computeSinceDate(item.granularity, item.today);
      const range = generateDateRange(since, item.today, item.granularity);
      const label = `${item.granularity} ${item.today}`;
      expect(range, label).toHaveLength(item.count);
      if (item.first) expect(range[0], label).toBe(item.first);
      if (item.last) expect(range[range.length - 1], label).toBe(item.last);
    }
  });

  it('starts weekly buckets on Monday and labels the current bucket', () => {
    expect(getIsoWeekStart('2026-12-13')).toBe('2026-12-07');
    expect(getIsoWeekStart('2026-12-14')).toBe('2026-12-14');
    expect(getIsoWeekEnd('2026-12-13')).toBe('2026-12-13');
    expect(getIsoWeekKey('2026-12-07')).toBe('2026-W50');
    expect(getIsoWeekKey('2026-12-13')).toBe('2026-W50');
    expect(getIsoWeekKey('2026-12-14')).toBe('2026-W51');

    expect(generateDateRange('2026-12-07', '2026-12-20', 'weekly')).toEqual([
      '2026-12-07',
      '2026-12-14',
    ]);
    expect(generateDateRange('2024-02-28', '2024-03-01', 'daily')).toEqual([
      '2024-02-28',
      '2024-02-29',
      '2024-03-01',
    ]);
    expect(generateDateRange('2026-01-15', '2026-03-02', 'monthly')).toEqual([
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
    ]);
    expect(generateDateRange('2026-12-20', '2026-12-07', 'daily')).toEqual([]);
    expect(generateDateRange('bad', '2026-12-07', 'daily')).toEqual([]);

    expect(getBucketKey('2026-12-13', 'weekly')).toBe('2026-12-07');
    expect(getBucketBounds('2026-12-13', 'weekly')).toEqual({
      from: '2026-12-07',
      to: '2026-12-13',
    });
    expect(getBucketBounds('2026-12-20', 'weekly')).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
    expect(getBucketBounds('2024-02-10', 'monthly')).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    });
    expect(getBucketBounds('2026-02-10', 'monthly')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(getBucketBounds('2026-12-07', 'daily')).toEqual({
      from: '2026-12-07',
      to: '2026-12-07',
    });

    expect(isCurrentBucket('2026-12-07', 'weekly', '2026-12-13')).toBe(true);
    expect(isCurrentBucket('2026-12-07', 'weekly', '2026-12-14')).toBe(false);
    expect(isCurrentBucket('2026-12-01', 'monthly', '2026-12-31')).toBe(true);
    expect(isCurrentBucket('2026-12-07', 'daily', '2026-12-07')).toBe(false);
    expect(isCurrentBucket('bad', 'weekly', '2026-12-07')).toBe(false);

    expect(
      formatBucketLabel('2026-12-07', 'weekly', {
        today: '2026-12-09',
        inProgressLabel: 'In progress',
      })
    ).toBe('W50 (In progress)');
    expect(
      formatBucketLabel('2026-12-07', 'weekly', {
        today: '2026-12-14',
        inProgressLabel: 'In progress',
      })
    ).toBe('W50');
  });

  it('aggregates 2026-12-13 as one week and 2026-12-14 as the next week', () => {
    const entries = [
      makeEntry({ date: '2026-12-13', totalTokens: 1 }),
      makeEntry({ date: '2026-12-14', totalTokens: 2 }),
    ];
    const weekly = aggregateEntries(entries, 'weekly');
    expect(weekly.map((bucket) => bucket.date)).toEqual(['2026-12-07', '2026-12-14']);
    expect(weekly.map((bucket) => bucket.totalTokens)).toEqual([1, 2]);
  });

  it('does not merge two Sundays into the same week bucket', () => {
    const entries = [
      makeEntry({ date: '2026-12-13', totalTokens: 1 }),
      makeEntry({ date: '2026-12-20', totalTokens: 2 }),
    ];
    const weekly = aggregateEntries(entries, 'weekly');
    expect(weekly.map((bucket) => bucket.date)).toEqual(['2026-12-07', '2026-12-14']);
    expect(weekly.map((bucket) => bucket.totalTokens)).toEqual([1, 2]);
  });

  it('intersects date ranges and bucket bounds', () => {
    expect(intersectDateRanges({ from: '2026-12-01', to: '2026-12-10' }, { from: '2026-12-11', to: '2026-12-20' })).toBeNull();
    expect(intersectDateRanges({ from: '2026-12-01', to: '2026-12-10' }, { from: '2026-12-10', to: '2026-12-20' })).toEqual({
      from: '2026-12-10',
      to: '2026-12-10',
    });
    expect(
      getBucketIntersection('2026-12-07', 'weekly', { from: '2026-12-10', to: '2026-12-20' })
    ).toEqual({ from: '2026-12-10', to: '2026-12-13' });
    expect(
      getBucketIntersection('2026-12-01', 'monthly', { from: '2026-12-15', to: '2027-01-05' })
    ).toEqual({ from: '2026-12-15', to: '2026-12-31' });
    expect(getBucketIntersection('bad', 'weekly', { from: '2026-12-01', to: '2026-12-20' })).toBeNull();
    expect(getBucketIntersection('2026-12-07', 'weekly', { from: '2026-12-14', to: '2026-12-20' })).toBeNull();
  });
});

describe('dashboard query planning', () => {
  const today = '2026-12-24';
  const monthStart = '2026-12-01';

  it('counts inclusive calendar days across month and leap boundaries', () => {
    expect(calendarDaysInclusive('2026-12-07', '2026-12-07')).toBe(1);
    expect(calendarDaysInclusive('2026-02-28', '2026-03-01')).toBe(2);
    expect(calendarDaysInclusive('2024-02-28', '2024-03-01')).toBe(3);
    expect(calendarDaysInclusive('2026-12-08', '2026-12-07')).toBe(0);
    expect(calendarDaysInclusive('bad', '2026-12-07')).toBe(0);
  });

  it('clips effective trend ranges to today', () => {
    expect(getEffectiveTrendRange({ from: '2026-12-20', to: '2026-12-31' }, today)).toEqual({
      from: '2026-12-20',
      to: today,
    });
    expect(getEffectiveTrendRange({ from: '2026-12-25', to: '2026-12-31' }, today)).toBeNull();
    expect(getEffectiveTrendRange({ from: '2026-12-24', to: '2026-12-20' }, today)).toBeNull();
    expect(getEffectiveTrendRange({ from: 'bad', to: '2026-12-20' }, today)).toBeNull();
    expect(getEffectiveTrendRange({ from: '2026-12-01', to: '2026-12-10' }, today)).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
    });
  });

  it('plans combined queries when adjacent or overlapping the month-to-date window', () => {
    const last7 = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2026-12-18', to: today },
    });
    expect(last7.mode).toBe('combined');
    expect(last7.requestedTrend).toEqual({ from: '2026-12-18', to: today });
    expect(last7.effectiveTrend).toEqual({ from: '2026-12-18', to: today });
    expect(last7.summary).toEqual({ since: monthStart, until: today });
    expect(last7.combined).toEqual({ since: monthStart, until: today });
    expect(last7.combinedDays).toBe(24);
    expect(last7.historicalTrend).toBeNull();

    const crossing = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2026-11-25', to: today },
    });
    expect(crossing.mode).toBe('combined');
    expect(crossing.combined).toEqual({ since: '2026-11-25', until: today });
    expect(crossing.combinedDays).toBe(30);

    const adjacent = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2026-11-01', to: '2026-11-30' },
    });
    expect(adjacent.mode).toBe('combined');
    expect(adjacent.combined).toEqual({ since: '2026-11-01', until: today });
    expect(adjacent.combinedDays).toBe(54);

    const futureClipped = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2026-12-20', to: '2026-12-31' },
    });
    expect(futureClipped.mode).toBe('combined');
    expect(futureClipped.requestedTrend).toEqual({ from: '2026-12-20', to: '2026-12-31' });
    expect(futureClipped.effectiveTrend).toEqual({ from: '2026-12-20', to: today });
    expect(futureClipped.combined).toEqual({ since: monthStart, until: today });
  });

  it('enforces the combined span ceiling inclusively', () => {
    const maxStart = addDays(today, -(MAX_COMBINED_QUERY_DAYS - 1));
    const overStart = addDays(today, -MAX_COMBINED_QUERY_DAYS);
    expect(calendarDaysInclusive(maxStart, today)).toBe(MAX_COMBINED_QUERY_DAYS);
    expect(calendarDaysInclusive(overStart, today)).toBe(MAX_COMBINED_QUERY_DAYS + 1);

    const atLimit = planDashboardQueries({
      today,
      monthStart,
      trend: { from: maxStart, to: today },
    });
    expect(atLimit.mode).toBe('combined');
    expect(atLimit.combinedDays).toBe(MAX_COMBINED_QUERY_DAYS);
    expect(
      canCombineTrendRange(today, monthStart, { from: maxStart, to: today })
    ).toBe(true);

    const overLimit = planDashboardQueries({
      today,
      monthStart,
      trend: { from: overStart, to: today },
    });
    expect(overLimit.mode).toBe('split');
    expect(overLimit.combined).toBeNull();
    expect(overLimit.combinedDays).toBeNull();
    expect(overLimit.historicalTrend).toEqual({
      since: overStart,
      until: '2026-11-30',
    });
    expect(
      canCombineTrendRange(today, monthStart, { from: overStart, to: today })
    ).toBe(false);
  });

  it('plans split queries for far history and keeps historicalTrend inside the effective range', () => {
    const farHistory = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2025-01-01', to: '2025-12-31' },
    });
    expect(farHistory.mode).toBe('split');
    expect(farHistory.requestedTrend).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(farHistory.effectiveTrend).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(farHistory.summary).toEqual({ since: monthStart, until: today });
    expect(farHistory.combined).toBeNull();
    expect(farHistory.combinedDays).toBeNull();
    expect(farHistory.historicalTrend).toEqual({
      since: '2025-01-01',
      until: '2025-12-31',
    });

    const longCrossing = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2024-11-15', to: today },
    });
    expect(longCrossing.mode).toBe('split');
    expect(longCrossing.effectiveTrend).toEqual({ from: '2024-11-15', to: today });
    expect(longCrossing.historicalTrend).toEqual({
      since: '2024-11-15',
      until: '2026-11-30',
    });

    const longWithFutureEnd = planDashboardQueries({
      today,
      monthStart,
      trend: { from: '2024-11-15', to: '2027-01-01' },
    });
    expect(longWithFutureEnd.mode).toBe('split');
    expect(longWithFutureEnd.requestedTrend).toEqual({ from: '2024-11-15', to: '2027-01-01' });
    expect(longWithFutureEnd.effectiveTrend).toEqual({ from: '2024-11-15', to: today });
    expect(longWithFutureEnd.historicalTrend).toEqual({
      since: '2024-11-15',
      until: '2026-11-30',
    });
  });

  it('keeps summary query valid when the effective trend is empty', () => {
    for (const trend of [
      { from: '2026-12-25', to: '2026-12-31' },
      { from: '2026-12-24', to: '2026-12-20' },
      { from: 'bad', to: '2026-12-24' },
    ]) {
      const plan = planDashboardQueries({ today, monthStart, trend });
      expect(plan.mode).toBe('split');
      expect(plan.requestedTrend).toEqual(trend);
      expect(plan.effectiveTrend).toBeNull();
      expect(plan.summary).toEqual({ since: monthStart, until: today });
      expect(plan.combined).toBeNull();
      expect(plan.historicalTrend).toBeNull();
    }
  });

  it('derives split pieces and month-to-date intersection flags', () => {
    expect(getSplitTrendPieces({ from: '2026-10-15', to: '2026-12-10' }, monthStart, today)).toEqual({
      historical: { since: '2026-10-15', until: '2026-11-30' },
      currentMonth: { from: '2026-12-01', to: '2026-12-10' },
    });
    expect(getSplitTrendPieces({ from: '2026-12-05', to: '2026-12-10' }, monthStart, today)).toEqual({
      historical: null,
      currentMonth: { from: '2026-12-05', to: '2026-12-10' },
    });
    expect(getSplitTrendPieces({ from: '2026-12-25', to: '2026-12-31' }, monthStart, today)).toEqual({
      historical: null,
      currentMonth: null,
    });

    expect(trendIntersectsMonthToDate({ from: '2026-11-01', to: '2026-11-30' }, monthStart, today)).toBe(false);
    expect(trendIntersectsMonthToDate({ from: '2026-11-01', to: '2026-12-01' }, monthStart, today)).toBe(true);
    expect(trendIntersectsMonthToDate(null, monthStart, today)).toBe(false);

    expect(isTrendAdjacentOrOverlappingMonthToDate({ from: '2026-11-01', to: '2026-11-30' }, monthStart, today)).toBe(true);
    expect(isTrendAdjacentOrOverlappingMonthToDate({ from: '2026-11-01', to: '2026-11-29' }, monthStart, today)).toBe(false);
    expect(isTrendAdjacentOrOverlappingMonthToDate({ from: '2026-12-25', to: '2026-12-31' }, monthStart, today)).toBe(false);
    expect(getCombinedQueryWindow({ from: '2026-12-18', to: today }, monthStart, today)).toEqual({
      since: monthStart,
      until: today,
    });
  });
});

describe('split trend merging and status', () => {
  const monthStart = '2026-12-01';

  it('merges cross-month entries, filters to the effective range and prefers summary on collisions', () => {
    const summaryEntries = [
      { date: '2026-11-28', totalTokens: 77, source: 'summary' },
      { date: '2026-12-01', totalTokens: 10, source: 'summary' },
      { date: '2026-12-05', totalTokens: 5, source: 'summary' },
      { date: '2026-12-10', totalTokens: 9, source: 'summary' },
      { date: '2026-12-11', totalTokens: 88, source: 'summary' },
    ];
    const historicalEntries = [
      { date: '2026-11-28', totalTokens: 76, source: 'historical' },
      { date: '2026-11-29', totalTokens: 3, source: 'historical' },
      { date: '2026-11-30', totalTokens: 4, source: 'historical' },
      { date: '2026-12-01', totalTokens: 99, source: 'historical' },
      { date: '2026-12-05', totalTokens: 98, source: 'historical' },
      { date: 'not-a-date', totalTokens: 1, source: 'historical' },
      { totalTokens: 2, source: 'historical' },
    ];

    const merged = mergeSplitTrendEntries({
      summaryEntries,
      historicalEntries,
      effectiveTrend: { from: '2026-11-29', to: '2026-12-10' },
      monthStart,
    });
    expect(merged).toEqual([
      { date: '2026-11-29', totalTokens: 3, source: 'historical' },
      { date: '2026-11-30', totalTokens: 4, source: 'historical' },
      { date: '2026-12-01', totalTokens: 10, source: 'summary' },
      { date: '2026-12-05', totalTokens: 5, source: 'summary' },
      { date: '2026-12-10', totalTokens: 9, source: 'summary' },
    ]);

    // Weekly aggregation over the merged rows combines the straddling week.
    const weekly = aggregateEntries(merged.map((entry) => makeEntry(entry)), 'weekly');
    expect(weekly.map((bucket) => bucket.date)).toEqual([
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
    ]);
    expect(weekly.map((bucket) => bucket.totalTokens)).toEqual([3, 19, 9]);
  });

  it('merges only summary entries when the effective range starts inside the month', () => {
    const merged = mergeSplitTrendEntries({
      summaryEntries: [
        { date: '2026-12-01', totalTokens: 10 },
        { date: '2026-12-05', totalTokens: 5 },
        { date: '2026-12-10', totalTokens: 9 },
      ],
      historicalEntries: [{ date: '2026-11-30', totalTokens: 4 }],
      effectiveTrend: { from: '2026-12-03', to: '2026-12-10' },
      monthStart,
    });
    expect(merged).toEqual([
      { date: '2026-12-05', totalTokens: 5 },
      { date: '2026-12-10', totalTokens: 9 },
    ]);
  });

  it('returns empty for missing or invalid effective ranges and ignores nullish sources', () => {
    const base = { monthStart };
    expect(
      mergeSplitTrendEntries({
        summaryEntries: [{ date: '2026-12-01', totalTokens: 1 }],
        historicalEntries: [],
        effectiveTrend: null,
        ...base,
      })
    ).toEqual([]);
    expect(
      mergeSplitTrendEntries({
        summaryEntries: [{ date: '2026-12-01', totalTokens: 1 }],
        historicalEntries: [],
        effectiveTrend: { from: '2026-12-10', to: '2026-12-01' },
        ...base,
      })
    ).toEqual([]);
    expect(
      mergeSplitTrendEntries({
        summaryEntries: [{ date: '2026-12-01', totalTokens: 1 }],
        historicalEntries: [],
        effectiveTrend: { from: '2026-12-01', to: '2026-12-10' },
        monthStart: 'bad',
      })
    ).toEqual([]);
    expect(
      mergeSplitTrendEntries({
        summaryEntries: null,
        historicalEntries: undefined,
        effectiveTrend: { from: '2026-11-01', to: '2026-12-10' },
        monthStart,
      })
    ).toEqual([]);
  });

  it('derives split trend status from only the required sources', () => {
    expect(
      deriveSplitTrendStatus({
        usesSummary: false,
        usesHistorical: false,
        summaryStatus: 'error',
        historicalStatus: 'loading',
      })
    ).toBe('ready');
    expect(
      deriveSplitTrendStatus({
        usesSummary: true,
        usesHistorical: false,
        summaryStatus: 'loading',
        historicalStatus: 'error',
      })
    ).toBe('loading');
    expect(
      deriveSplitTrendStatus({
        usesSummary: false,
        usesHistorical: true,
        summaryStatus: 'error',
        historicalStatus: 'ready',
      })
    ).toBe('ready');
    expect(
      deriveSplitTrendStatus({
        usesSummary: false,
        usesHistorical: true,
        summaryStatus: 'ready',
        historicalStatus: 'error',
      })
    ).toBe('error');
    expect(
      deriveSplitTrendStatus({
        usesSummary: true,
        usesHistorical: true,
        summaryStatus: 'loading',
        historicalStatus: 'error',
      })
    ).toBe('loading');
    expect(
      deriveSplitTrendStatus({
        usesSummary: true,
        usesHistorical: true,
        summaryStatus: 'ready',
        historicalStatus: 'error',
      })
    ).toBe('error');
    expect(
      deriveSplitTrendStatus({
        usesSummary: true,
        usesHistorical: true,
        summaryStatus: 'ready',
        historicalStatus: 'loading',
      })
    ).toBe('loading');
    expect(
      deriveSplitTrendStatus({
        usesSummary: true,
        usesHistorical: true,
        summaryStatus: 'error',
        historicalStatus: 'error',
      })
    ).toBe('error');
    expect(
      deriveSplitTrendStatus({
        usesSummary: true,
        usesHistorical: true,
        summaryStatus: 'ready',
        historicalStatus: 'ready',
      })
    ).toBe('ready');
  });

  it('filters entries by inclusive date range', () => {
    const entries = [
      { date: '2026-11-30' },
      { date: '2026-12-01' },
      { date: '2026-12-24' },
      { date: '2026-12-25' },
      { date: undefined },
    ];
    expect(filterEntriesByDateRange(entries, '2026-12-01', '2026-12-24')).toEqual([
      { date: '2026-12-01' },
      { date: '2026-12-24' },
    ]);
  });
});

describe('summary snapshot identity and selection', () => {
  const identity: SummarySnapshotIdentity = {
    agent: 'all',
    today: '2026-12-24',
    monthStart: '2026-12-01',
  };

  function snapshot(
    snapshotIdentity: SummarySnapshotIdentity,
    timestamp: number
  ): SummarySnapshot<{ date: string }> {
    return {
      identity: snapshotIdentity,
      entries: [{ date: '2026-12-01' }],
      pricing: { hasMissingPricing: false, unpricedModels: [] },
      timestamp,
    };
  }

  it('builds stable identity keys and compares every field', () => {
    expect(createSummaryIdentityKey(identity)).toBe(
      JSON.stringify(['all', '2026-12-24', '2026-12-01'])
    );
    expect(isSameSummaryIdentity(identity, { ...identity })).toBe(true);
    expect(isSameSummaryIdentity(identity, { ...identity, agent: 'claude' })).toBe(false);
    expect(isSameSummaryIdentity(identity, { ...identity, today: '2026-12-23' })).toBe(false);
    expect(isSameSummaryIdentity(identity, { ...identity, monthStart: '2026-11-01' })).toBe(false);
  });

  it('selects current or same-identity retained snapshots only', () => {
    const current = snapshot(identity, 10);
    const wrongIdentity = snapshot({ ...identity, today: '2026-12-23' }, 5);
    const retainedSame = snapshot(identity, 5);

    expect(
      selectDisplayedSummarySnapshot(current, wrongIdentity, identity)
    ).toBe(current);
    expect(selectDisplayedSummarySnapshot(null, wrongIdentity, identity)).toBeNull();
    expect(selectDisplayedSummarySnapshot(null, retainedSame, identity)).toBe(retainedSame);
    expect(selectDisplayedSummarySnapshot(null, null, identity)).toBeNull();
  });
});
