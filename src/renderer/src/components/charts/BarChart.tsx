import { useMemo, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import type { DayEntry } from '@shared/report-types';
import {
  buildStackedBarData,
  generateDateRange,
  type Granularity,
} from '@renderer/utils/chart-helpers';
import { FONT_DISPLAY, FONT_UI } from '@renderer/utils/typography';
import { useI18n } from '@renderer/i18n';

interface BarChartProps {
  entries: DayEntry[];
  height?: number;
  title?: string;
  /** When provided, the chart renders every date in this range (no gaps). */
  fromDate?: string;
  toDate?: string;
  granularity?: Granularity;
  /** Called with the clicked category date (YYYY-MM-DD). */
  onSelectDate?: (date: string) => void;
}

// Low-saturation warm/neutral palette
export const MODEL_COLORS = [
  '#D97757', '#8B7CB6', '#6B9E7A', '#C9A961', '#7BA3C4',
  '#B85A3D', '#9B8AA6', '#8AAB7A', '#B89C5A', '#6B8AA4',
];

const TOP_N = 6;

export default function BarChart({
  entries,
  height = 300,
  title,
  fromDate,
  toDate,
  granularity = 'daily',
  onSelectDate,
}: BarChartProps) {
  const { t } = useI18n();
  const [showAll, setShowAll] = useState(false);
  const displayTitle = title ?? t('chart.dailyTokenUsageByModel');
  const otherLabel = t('chart.other');
  const onEvents = useMemo(() => {
    if (!onSelectDate) return undefined;
    return {
      click: (params: { name?: unknown }) => {
        if (typeof params?.name === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.name)) {
          onSelectDate(params.name);
        }
      },
    };
  }, [onSelectDate]);

  const fullRange = useMemo(
    () => (fromDate && toDate ? generateDateRange(fromDate, toDate, granularity) : undefined),
    [fromDate, toDate, granularity]
  );

  const { dates, series } = useMemo(
    () => buildStackedBarData(entries, fullRange),
    [entries, fullRange]
  );

  // Aggregate per-model totals for legend ordering (Top N + "Other")
  const modelTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const s of series) {
      totals.set(s.name, s.data.reduce((sum, v) => sum + v, 0));
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [series]);

  const topModels = showAll ? modelTotals : modelTotals.slice(0, TOP_N);
  const otherModels = showAll ? [] : modelTotals.slice(TOP_N);
  const hasMore = modelTotals.length > TOP_N;

  const visibleSeries = useMemo(() => {
    if (!hasMore || showAll) return series;
    const topNames = new Set(topModels.map(([n]) => n));
    const otherSum = dates.map((_, i) =>
      series
        .filter((s) => !topNames.has(s.name))
        .reduce((sum, s) => sum + (s.data[i] ?? 0), 0)
    );
    return [
      ...series.filter((s) => topNames.has(s.name)),
      { name: otherLabel, data: otherSum },
    ];
  }, [series, topModels, hasMore, showAll, dates, otherLabel]);

  const otherTotal = otherModels.reduce((s, [, v]) => s + v, 0);
  const legendItems: Array<[string, number]> = showAll
    ? modelTotals
    : otherModels.length > 0
      ? [...topModels, [otherLabel, otherTotal]]
      : topModels;

  const option = useMemo(() => {
    if (dates.length === 0 || visibleSeries.length === 0) {
      return {
        title: {
          text: t('chart.noDataComparison'),
          left: 'center',
          top: 'middle',
          textStyle: { color: '#9B9690', fontSize: 13, fontWeight: 'normal', fontFamily: FONT_DISPLAY },
        },
      };
    }

    // Adaptive label layout — more data points → more rotation + thinning
    const labelRotate = dates.length > 14 ? 45 : dates.length > 7 ? 20 : 0;
    const labelInterval = dates.length > 20
      ? Math.floor(dates.length / 10)
      : dates.length > 14
        ? 1
        : 0;
    const gridBottom = labelRotate > 0 ? 48 : 32;

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#FFFFFF',
        borderColor: '#E5E3DC',
        borderWidth: 1,
        textStyle: { color: '#2D2A26', fontSize: 12, fontFamily: FONT_UI },
        extraCssText: 'box-shadow: 0 2px 8px rgba(45,42,38,0.08); border-radius: 8px;',
        valueFormatter: (val: number) => val.toLocaleString(),
      },
      legend: { show: false },
      grid: {
        top: 8,
        left: 48,
        right: 16,
        bottom: gridBottom,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: dates,
        axisLabel: {
          color: '#9B9690',
          fontSize: 11,
          fontFamily: FONT_DISPLAY,
          rotate: labelRotate,
          interval: labelInterval,
          margin: 6,
        },
        axisLine: { lineStyle: { color: '#E5E3DC' } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        name: t('chart.tokens'),
        nameTextStyle: { color: '#9B9690', fontSize: 11, fontFamily: FONT_DISPLAY },
        axisLabel: {
          color: '#9B9690',
          fontSize: 11,
          fontFamily: FONT_DISPLAY,
          margin: 4,
          formatter: (v: number) => {
            if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
            if (v >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
            return String(v);
          },
        },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: '#EFEEE8', type: 'dashed' } },
      },
      series: visibleSeries.map((s, i) => ({
        name: s.name,
        type: 'bar',
        stack: 'total',
        data: s.data,
        emphasis: { focus: 'series' },
        itemStyle: {
          color: s.name === otherLabel ? '#C5C0B8' : MODEL_COLORS[i % MODEL_COLORS.length],
          borderRadius: i === visibleSeries.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0],
        },
      })),
    };
  }, [dates, visibleSeries, otherLabel, t]);

  return (
    <div>
      {/* Title */}
      <div
        style={{
          fontSize: 14,
          fontWeight: 600,
          fontFamily: 'var(--font-serif)',
          color: 'var(--text-primary)',
          marginBottom: 8,
        }}
      >
        {displayTitle}
      </div>

      {/* Legend — its own row, flex-wrap, never overlaps the title */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px 14px',
          marginBottom: 12,
          alignItems: 'center',
        }}
      >
        {legendItems.map(([name, val], i) => {
          const color = name === otherLabel ? '#C5C0B8' : MODEL_COLORS[i % MODEL_COLORS.length];
          return (
            <span
              key={name}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11,
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  display: 'inline-block',
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  backgroundColor: color,
                  flexShrink: 0,
                }}
              />
              {name}
              <span
                style={{
                  color: 'var(--text-muted)',
                  fontFamily: 'var(--font-numeric)',
                  fontVariantNumeric: 'tabular-nums lining-nums',
                }}
              >
                ({val.toLocaleString()})
              </span>
            </span>
          );
        })}
        {hasMore && (
          <button
            onClick={() => setShowAll((v) => !v)}
            style={{
              fontSize: 11,
              color: 'var(--accent-primary)',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '0 4px',
              fontWeight: 500,
            }}
          >
            {showAll ? t('common.showLess') : t('common.more', { count: modelTotals.length - TOP_N })}
          </button>
        )}
      </div>

      {/* Chart */}
      <ReactECharts
        option={option}
        onEvents={onEvents}
        style={{ height, width: '100%' }}
        opts={{ renderer: 'canvas' }}
      />
    </div>
  );
}
