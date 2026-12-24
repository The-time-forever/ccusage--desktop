import { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import type { DayEntry } from '@shared/report-types';
import {
  buildTimeSeriesData,
  generateDateRange,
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
  /** Called with the clicked category date (YYYY-MM-DD). */
  onSelectDate?: (date: string) => void;
}

export default function LineChart({
  entries,
  height = 280,
  fromDate,
  toDate,
  granularity = 'daily',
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
    // With the sliding window caps (30 daily / 26 weekly / 12 monthly) we keep
    // rotation moderate and rely on interval thinning instead.
    const labelRotate = dates.length > 14 ? 45 : dates.length > 7 ? 20 : 0;
    const labelInterval = dates.length > 20
      ? Math.floor(dates.length / 10)
      : dates.length > 14
        ? 1
        : 0;

    // Bottom grid must accommodate rotated labels + extra breathing room so
    // the date text is not clipped by the chart container.
    const gridBottom = labelRotate > 0 ? 56 : 36;

    return {
      title: {
        text: t('chart.usageTrend'),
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
        valueFormatter: (v: number) => typeof v === 'number' ? v.toLocaleString() : String(v),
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
        },
        axisLine: { lineStyle: { color: '#E5E3DC' } },
        axisTick: { show: false },
      },
      yAxis: [
        {
          type: 'value',
          name: t('chart.tokens'),
          nameTextStyle: { color: '#7BA3C4', fontSize: 11, fontFamily: FONT_DISPLAY, padding: [0, 0, 0, 0] },
          axisLabel: {
            color: '#9B9690',
            fontSize: 11,
            fontFamily: FONT_DISPLAY,
            formatter: (v: number) => {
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
        {
          type: 'value',
          name: t('chart.costAxis'),
          nameTextStyle: { color: '#D97757', fontSize: 11, fontFamily: FONT_DISPLAY },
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
      ],
      series: [
        {
          name: t('chart.tokens'),
          type: 'line',
          smooth: true,
          data: tokens,
          lineStyle: { color: '#7BA3C4', width: 2.5 },
          itemStyle: { color: '#7BA3C4' },
          areaStyle: {
            color: {
              type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(123, 163, 196, 0.25)' },
                { offset: 1, color: 'rgba(123, 163, 196, 0.01)' },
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
        {
          name: t('chart.cost'),
          type: 'line',
          smooth: true,
          yAxisIndex: 1,
          data: cost,
          lineStyle: { color: '#D97757', width: 2 },
          itemStyle: { color: '#D97757' },
          symbol: 'circle',
          symbolSize: 5,
          connectNulls: true,
        },
      ],
    };
  }, [entries, fromDate, toDate, granularity, t]);

  return (
    <ReactECharts
      option={option}
      onEvents={onEvents}
      style={{ height, width: '100%' }}
      opts={{ renderer: 'canvas' }}
    />
  );
}
