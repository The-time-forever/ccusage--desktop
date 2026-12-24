import type { DayEntry } from '@shared/report-types';
import type { Translator } from '@shared/i18n';
import {
  buildTimeSeriesData,
  escapeHtml,
  formatBucketLabel,
  formatCost,
  formatCostTick,
  formatNumber,
  generateDateRange,
  type ChartMetric,
  type Granularity,
} from './chart-helpers';
import { FONT_DISPLAY, FONT_UI } from './typography';

export type LineChartMetric = ChartMetric | 'both';

export interface BuildLineChartOptionInput {
  entries: DayEntry[];
  fromDate?: string;
  toDate?: string;
  granularity?: Granularity;
  metric?: LineChartMetric;
  today?: string;
  t: Translator;
}

interface LineTooltipItem {
  axisValue?: unknown;
  seriesName?: unknown;
  seriesIndex?: unknown;
  value?: unknown;
  marker?: unknown;
}

const TOKEN_COLOR = '#7BA3C4';
const COST_COLOR = '#D97757';
const TOKEN_AREA_TOP = 'rgba(123, 163, 196, 0.25)';
const TOKEN_AREA_BOTTOM = 'rgba(123, 163, 196, 0.01)';
const COST_AREA_TOP = 'rgba(217, 119, 87, 0.20)';
const COST_AREA_BOTTOM = 'rgba(217, 119, 87, 0.01)';

function formatTokenTick(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
  return String(v);
}

/**
 * Build the ECharts option for the usage/cost line chart. Exported as a pure
 * helper so the dashboard (single metric), reports page (dual metric) and
 * tests all exercise the same option structure.
 */
export function buildLineChartOption({
  entries,
  fromDate,
  toDate,
  granularity = 'daily',
  metric = 'tokens',
  today,
  t,
}: BuildLineChartOptionInput) {
  // Build the full date range so the x-axis never has gaps — days without
  // data still appear as 0, preserving the true rhythm of usage.
  const fullRange =
    fromDate && toDate ? generateDateRange(fromDate, toDate, granularity) : undefined;

  const { dates, tokens, cost } = buildTimeSeriesData(entries, fullRange);
  const inProgressLabel = today ? t('chart.inProgress') : undefined;
  const labels = new Map(
    dates.map((date) => [
      date,
      formatBucketLabel(date, granularity, { today, inProgressLabel }),
    ])
  );

  if (dates.length === 0) {
    return {
      title: {
        text: t('chart.noDataTrend'),
        left: 'center',
        top: 'middle',
        textStyle: {
          color: '#9B9690',
          fontSize: 13,
          fontWeight: 'normal',
          fontFamily: FONT_DISPLAY,
        },
      },
    };
  }

  const isBoth = metric === 'both';
  const isCost = metric === 'cost';

  // Adaptive label rotation: more points → more rotation to avoid overlap.
  const labelRotate = dates.length > 14 ? 45 : dates.length > 7 ? 20 : 0;
  const labelInterval =
    dates.length > 20
      ? Math.floor(dates.length / 10)
      : dates.length > 14
        ? 1
        : 0;

  // Bottom grid must accommodate rotated labels + extra breathing room so
  // the date text is not clipped by the chart container.
  const gridBottom = labelRotate > 0 ? 56 : 36;

  const tokensName = t('chart.tokens');
  const singleCostName = t('chart.estimatedCost');
  const dualCostName = t('chart.cost');

  const tokensSeries = {
    name: tokensName,
    type: 'line' as const,
    smooth: true,
    data: tokens,
    lineStyle: { color: TOKEN_COLOR, width: 2.5 },
    itemStyle: { color: TOKEN_COLOR },
    areaStyle: {
      color: {
        type: 'linear' as const,
        x: 0,
        y: 0,
        x2: 0,
        y2: 1,
        colorStops: [
          { offset: 0, color: TOKEN_AREA_TOP },
          { offset: 1, color: TOKEN_AREA_BOTTOM },
        ],
      },
    },
    symbol: 'circle',
    symbolSize: 6,
    // Connect through zero-value gaps so the line never breaks when
    // a day has no usage — this makes the rhythm of usage visually
    // continuous across the full date range.
    connectNulls: true,
  };

  const dualCostSeries = {
    name: dualCostName,
    type: 'line' as const,
    smooth: true,
    yAxisIndex: 1,
    data: cost,
    lineStyle: { color: COST_COLOR, width: 2 },
    itemStyle: { color: COST_COLOR },
    symbol: 'circle',
    symbolSize: 5,
    connectNulls: true,
  };

  const singleSeries = isCost
    ? {
        name: singleCostName,
        type: 'line' as const,
        smooth: true,
        data: cost,
        lineStyle: { color: COST_COLOR, width: 2.5 },
        itemStyle: { color: COST_COLOR },
        areaStyle: {
          color: {
            type: 'linear' as const,
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: COST_AREA_TOP },
              { offset: 1, color: COST_AREA_BOTTOM },
            ],
          },
        },
        symbol: 'circle',
        symbolSize: 6,
        connectNulls: true,
      }
    : tokensSeries;

  const singleYAxis = {
    type: 'value' as const,
    name: isCost ? t('chart.estimatedCostAxis') : tokensName,
    nameTextStyle: {
      color: isCost ? COST_COLOR : TOKEN_COLOR,
      fontSize: 11,
      fontFamily: FONT_DISPLAY,
      padding: [0, 0, 0, 0],
    },
    axisLabel: {
      color: '#9B9690',
      fontSize: 11,
      fontFamily: FONT_DISPLAY,
      formatter: isCost
        ? (v: number) => formatCostTick(v)
        : (v: number) => formatTokenTick(v),
      margin: 4,
    },
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: '#EFEEE8', type: 'dashed' } },
  };

  const dualYAxis = [
    {
      type: 'value' as const,
      name: tokensName,
      nameTextStyle: {
        color: TOKEN_COLOR,
        fontSize: 11,
        fontFamily: FONT_DISPLAY,
        padding: [0, 0, 0, 0],
      },
      axisLabel: {
        color: '#9B9690',
        fontSize: 11,
        fontFamily: FONT_DISPLAY,
        formatter: (v: number) => formatTokenTick(v),
        margin: 4,
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: '#EFEEE8', type: 'dashed' } },
    },
    {
      type: 'value' as const,
      name: t('chart.costAxis'),
      nameTextStyle: {
        color: COST_COLOR,
        fontSize: 11,
        fontFamily: FONT_DISPLAY,
      },
      axisLabel: {
        color: '#9B9690',
        fontSize: 11,
        fontFamily: FONT_DISPLAY,
        formatter: (v: number) => `$${v.toFixed(2)}`,
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
    },
  ];

  return {
    title: {
      text: isCost ? t('chart.costTrend') : t('chart.usageTrend'),
      left: 'center',
      top: 0,
      textStyle: {
        color: '#2D2A26',
        fontSize: 13,
        fontWeight: 600,
        fontFamily: FONT_DISPLAY,
      },
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#FFFFFF',
      borderColor: '#E5E3DC',
      borderWidth: 1,
      textStyle: { color: '#2D2A26', fontSize: 12, fontFamily: FONT_UI },
      extraCssText: 'box-shadow: 0 2px 8px rgba(45,42,38,0.08); border-radius: 8px;',
      axisPointer: { type: 'cross', lineStyle: { color: '#D5D2CA' } },
      formatter: (params: unknown) => {
        const items = (Array.isArray(params) ? params : [params]).filter(
          (item): item is LineTooltipItem =>
            typeof item === 'object' && item !== null
        );
        if (items.length === 0) return '';
        const first = items[0];
        const axisValue = typeof first.axisValue === 'string' ? first.axisValue : '';
        const label = axisValue ? (labels.get(axisValue) ?? axisValue) : '';
        // Dual-metric mode shows every series; single-metric shows only the
        // current item even if the tooltip trigger supplies extra params.
        const displayItems = isBoth ? items : items.slice(0, 1);
        const rows = displayItems.map((item, index) => {
          const rawValue = item.value;
          const value =
            typeof rawValue === 'number' ? rawValue : Number(rawValue ?? 0);
          const name =
            typeof item.seriesName === 'string'
              ? item.seriesName
              : isCost
                ? singleCostName
                : isBoth && index === 1
                  ? dualCostName
                  : tokensName;
          let costItem = isCost;
          if (isBoth) {
            if (typeof item.seriesName === 'string') {
              costItem =
                item.seriesName === dualCostName ||
                item.seriesName === singleCostName;
            } else if (typeof item.seriesIndex === 'number') {
              costItem = item.seriesIndex === 1;
            } else {
              costItem = index === 1;
            }
          }
          const formatted = costItem ? formatCost(value) : formatNumber(value);
          const marker = typeof item.marker === 'string' ? item.marker : '';
          return `<div>${marker}${escapeHtml(name)}: ${escapeHtml(formatted)}</div>`;
        });
        return (
          `<div style="font-weight:600;margin-bottom:2px">${escapeHtml(label)}</div>` +
          rows.join('')
        );
      },
    },
    legend: {
      top: 18,
      textStyle: { color: '#6B6660', fontSize: 11, fontFamily: FONT_UI },
      itemWidth: 14,
      itemHeight: 8,
      itemGap: 12,
    },
    grid: {
      top: 40,
      left: 52,
      right: 44,
      bottom: gridBottom,
      containLabel: true,
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: dates,
      axisLabel: {
        color: '#9B9690',
        fontSize: 11,
        fontFamily: FONT_DISPLAY,
        rotate: labelRotate,
        interval: labelInterval,
        margin: 8,
        verticalAlign: 'top',
        align: 'right',
        formatter: (value: string) => labels.get(value) ?? value,
      },
      axisLine: { lineStyle: { color: '#E5E3DC' } },
      axisTick: { show: false },
    },
    yAxis: isBoth ? dualYAxis : singleYAxis,
    series: isBoth ? [tokensSeries, dualCostSeries] : [singleSeries],
  };
}
