import { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import type { DayEntry } from '@shared/report-types';
import type { Granularity } from '@renderer/utils/chart-helpers';
import {
  buildLineChartOption,
  type LineChartMetric,
} from '@renderer/utils/line-chart-option';
import { useI18n } from '@renderer/i18n';

interface LineChartProps {
  entries: DayEntry[];
  height?: number;
  /** When provided, the chart renders every date in this range (no gaps). */
  fromDate?: string;
  toDate?: string;
  granularity?: Granularity;
  /** Metric selection; `both` restores dual tokens/cost axes. Defaults to tokens. */
  metric?: LineChartMetric;
  /** Local today date used to mark the current unfinished week/month. */
  today?: string;
  /** Called with the clicked bucket key date (YYYY-MM-DD). */
  onSelectDate?: (date: string) => void;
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

  const option = useMemo(
    () =>
      buildLineChartOption({
        entries,
        fromDate,
        toDate,
        granularity,
        metric,
        today,
        t,
      }),
    [entries, fromDate, toDate, granularity, metric, today, t]
  );

  return (
    <ReactECharts
      option={option}
      onEvents={onEvents}
      style={{ height, width: '100%' }}
      opts={{ renderer: 'canvas' }}
    />
  );
}
