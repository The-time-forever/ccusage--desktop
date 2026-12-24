import { useMemo, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import type { DayEntry } from '@shared/report-types';
import {
  buildStackedBarData,
  escapeHtml,
  formatBucketLabel,
  formatCost,
  formatCostTick,
  formatNumber,
  generateDateRange,
  type ChartMetric,
  type Granularity,
} from '@renderer/utils/chart-helpers';
import { describeModelTokenCoverage } from '@renderer/utils/model-usage';
import { useChartTheme } from '@renderer/utils/chart-theme';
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
  /** Single metric selection; defaults to tokens for Reports compatibility. */
  metric?: ChartMetric;
  /** Local today date used to mark the current unfinished week/month. */
  today?: string;
  /** Called with the clicked bucket key date (YYYY-MM-DD). */
  onSelectDate?: (date: string) => void;
}

interface BarTooltipItem {
  axisValue?: unknown;
  seriesName?: unknown;
  value?: unknown;
  marker?: unknown;
}

const TOP_N = 6;

export default function BarChart({
  entries,
  height = 300,
  title,
  fromDate,
  toDate,
  granularity = 'daily',
  metric = 'tokens',
  today,
  onSelectDate,
}: BarChartProps) {
  const { t } = useI18n();
  const chartTheme = useChartTheme();
  const [showAll, setShowAll] = useState(false);
  const displayTitle =
    title ??
    (metric === 'cost'
      ? t('chart.dailyCostUsageByModel')
      : t('chart.dailyTokenUsageByModel'));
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

  const { dates, series, tokensCoverage } = useMemo(
    () => buildStackedBarData(entries, fullRange, metric),
    [entries, fullRange, metric]
  );

  const coverageNote = useMemo(
    () =>
      metric === 'tokens' && tokensCoverage.status === 'partial'
        ? describeModelTokenCoverage(tokensCoverage, t)
        : null,
    [metric, tokensCoverage, t]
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
      const emptyTitle =
        metric === 'tokens' && entries.length > 0 && tokensCoverage.status === 'unavailable'
          ? t('modelCoverage.unavailable')
          : t('chart.noDataComparison');
      return {
        title: {
          text: emptyTitle,
          left: 'center',
          top: 'middle',
          textStyle: { color: chartTheme.axisText, fontSize: 13, fontWeight: 'normal', fontFamily: FONT_DISPLAY },
        },
      };
    }

    const isCost = metric === 'cost';
    const inProgressLabel = today ? t('chart.inProgress') : undefined;
    const labels = new Map(
      dates.map((date) => [
        date,
        formatBucketLabel(date, granularity, { today, inProgressLabel }),
      ])
    );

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
        backgroundColor: chartTheme.tooltipBackground,
        borderColor: chartTheme.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: chartTheme.tooltipText, fontSize: 12, fontFamily: FONT_UI },
        extraCssText: `box-shadow: ${chartTheme.tooltipShadow}; border-radius: 8px;`,
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const first = items[0] as BarTooltipItem | undefined;
          const axisValue = typeof first?.axisValue === 'string' ? first.axisValue : '';
          const label = axisValue ? (labels.get(axisValue) ?? axisValue) : '';
          const header = isCost ? `${label} · ${t('chart.estimatedCost')}` : label;
          const rows = items
            .map((raw) => {
              const item = raw as BarTooltipItem | undefined;
              const name = typeof item?.seriesName === 'string' ? item.seriesName : '';
              const rawValue = item?.value;
              const value = typeof rawValue === 'number' ? rawValue : Number(rawValue ?? 0);
              const formatted = isCost ? formatCost(value) : formatNumber(value);
              const marker = typeof item?.marker === 'string' ? item.marker : '';
              return `<div>${marker}${escapeHtml(name)}: ${escapeHtml(formatted)}</div>`;
            })
            .join('');
          return `<div style="font-weight:600;margin-bottom:2px">${escapeHtml(header)}</div>${rows}`;
        },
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
          color: chartTheme.axisText,
          fontSize: 11,
          fontFamily: FONT_DISPLAY,
          rotate: labelRotate,
          interval: labelInterval,
          margin: 6,
          formatter: (value: string) => labels.get(value) ?? value,
        },
        axisLine: { lineStyle: { color: chartTheme.axisLine } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        name: isCost ? t('chart.estimatedCostAxis') : t('chart.tokens'),
        nameTextStyle: { color: chartTheme.axisText, fontSize: 11, fontFamily: FONT_DISPLAY },
        axisLabel: {
          color: chartTheme.axisText,
          fontSize: 11,
          fontFamily: FONT_DISPLAY,
          margin: 4,
          formatter: isCost
            ? (v: number) => formatCostTick(v)
            : (v: number) => {
                if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
                if (v >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
                return String(v);
              },
        },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: chartTheme.gridLine, type: 'dashed' } },
      },
      series: visibleSeries.map((s, i) => ({
        name: s.name,
        type: 'bar',
        stack: 'total',
        data: s.data,
        emphasis: { focus: 'series' },
        itemStyle: {
          color: s.name === otherLabel
            ? chartTheme.otherColor
            : chartTheme.modelColors[i % chartTheme.modelColors.length],
          borderRadius: i === visibleSeries.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0],
        },
      })),
    };
  }, [dates, visibleSeries, otherLabel, metric, granularity, today, t, tokensCoverage, entries.length, chartTheme]);

  const formatLegendValue = (value: number): string =>
    metric === 'cost' ? formatCost(value) : formatNumber(value);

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

      {coverageNote && (
        <p className="chart-coverage-note" role="status">
          {coverageNote}
        </p>
      )}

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
          const color = name === otherLabel
            ? chartTheme.otherColor
            : chartTheme.modelColors[i % chartTheme.modelColors.length];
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
                ({formatLegendValue(val)})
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
        notMerge
        onEvents={onEvents}
        style={{ height, width: '100%' }}
        opts={{ renderer: 'canvas' }}
      />
    </div>
  );
}
