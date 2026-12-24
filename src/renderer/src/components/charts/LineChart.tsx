import { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import type { DayEntry } from '@shared/report-types';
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
} from '@renderer/utils/chart-helpers';
import { FONT_DISPLAY, FONT_UI } from '@renderer/utils/typography';
import { useI18n } from '@renderer/i18n';

interface LineChartProps {
  entries: DayEntry[];
  height?: number;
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

interface LineTooltipItem {
  axisValue?: unknown;
  value?: unknown;
  marker?: unknown;
}

export default function LineChart({
  entries,
  height = 280,
  fromDate,
  toDate,
  granularity = 'daily',
  metric = 'tokens',
  today,
  onSelectDate,
}: LineChartProps) {
  const { t } = useI18n();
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

  const option = useMemo(() => {
    // Build the full date range so the x-axis never has gaps — days without
    // data still appear as 0, preserving the true rhythm of usage.
    const fullRange = fromDate && toDate
      ? generateDateRange(fromDate, toDate, granularity)
      : undefined;

    const { dates, tokens, cost } = buildTimeSeriesData(entries, fullRange);
    const values = metric === 'cost' ? cost : tokens;
    const seriesName = metric === 'cost' ? t('chart.estimatedCost') : t('chart.tokens');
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
          textStyle: { color: '#9B9690', fontSize: 13, fontWeight: 'normal', fontFamily: FONT_DISPLAY },
        },
      };
    }

    // Adaptive label rotation: more points → more rotation to avoid overlap.
    const labelRotate = dates.length > 14 ? 45 : dates.length > 7 ? 20 : 0;
    const labelInterval = dates.length > 20
      ? Math.floor(dates.length / 10)
      : dates.length > 14
        ? 1
        : 0;

    // Bottom grid must accommodate rotated labels + extra breathing room so
    // the date text is not clipped by the chart container.
    const gridBottom = labelRotate > 0 ? 56 : 36;
    const isCost = metric === 'cost';
    const lineColor = isCost ? '#D97757' : '#7BA3C4';
    const areaTop = isCost ? 'rgba(217, 119, 87, 0.20)' : 'rgba(123, 163, 196, 0.25)';
    const areaBottom = isCost ? 'rgba(217, 119, 87, 0.01)' : 'rgba(123, 163, 196, 0.01)';

    return {
      title: {
        text: isCost ? t('chart.costTrend') : t('chart.usageTrend'),
        left: 'center',
        top: 0,
        textStyle: { color: '#2D2A26', fontSize: 13, fontWeight: 600, fontFamily: FONT_DISPLAY },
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
          const items = Array.isArray(params) ? params : [params];
          const first = items[0] as LineTooltipItem | undefined;
          const axisValue = typeof first?.axisValue === 'string' ? first.axisValue : '';
          const label = axisValue ? (labels.get(axisValue) ?? axisValue) : '';
          const rawValue = first?.value;
          const value = typeof rawValue === 'number' ? rawValue : Number(rawValue ?? 0);
          const formatted = isCost ? formatCost(value) : formatNumber(value);
          const marker = typeof first?.marker === 'string' ? first.marker : '';
          return `<div style="font-weight:600;margin-bottom:2px">${escapeHtml(label)}</div>` +
            `<div>${marker}${escapeHtml(seriesName)}: ${escapeHtml(formatted)}</div>`;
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
      yAxis: {
        type: 'value',
        name: isCost ? t('chart.estimatedCostAxis') : t('chart.tokens'),
        nameTextStyle: {
          color: isCost ? '#D97757' : '#7BA3C4',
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
            : (v: number) => {
                if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
                if (v >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
                return String(v);
              },
          margin: 4,
        },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: '#EFEEE8', type: 'dashed' } },
      },
      series: [
        {
          name: seriesName,
          type: 'line',
          smooth: true,
          data: values,
          lineStyle: { color: lineColor, width: 2.5 },
          itemStyle: { color: lineColor },
          areaStyle: {
            color: {
              type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: areaTop },
                { offset: 1, color: areaBottom },
              ],
            },
          },
          symbol: 'circle',
          symbolSize: 6,
          // Connect through zero-value gaps so the line never breaks when
          // a day has no usage — this makes the rhythm of usage visually
          // continuous across the full date range.
          connectNulls: true,
        },
      ],
    };
  }, [entries, fromDate, toDate, granularity, metric, today, t]);

  return (
    <ReactECharts
      option={option}
      onEvents={onEvents}
      style={{ height, width: '100%' }}
      opts={{ renderer: 'canvas' }}
    />
  );
}
