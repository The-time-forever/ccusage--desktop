import { describe, expect, it } from 'vitest';
import { buildChartTheme } from '@renderer/utils/chart-theme';
import {
  buildHeatMapGrid,
  getInitialHeatMapActiveDate,
  heatMapDateAt,
  listVisibleHeatMapDates,
  moveHeatMapActiveDate,
} from '@renderer/utils/heatmap-grid';
import { buildLineChartOption } from '@renderer/utils/line-chart-option';
import { makeEntry, tEn } from './fixtures';

interface LooseAxis {
  name?: string;
  axisLabel?: { formatter?: (value: number) => string };
}

interface LooseSeries {
  name?: string;
  data?: number[];
  yAxisIndex?: number;
  lineStyle?: { color?: string };
  areaStyle?: {
    color?: {
      colorStops?: Array<{ offset: number; color: string }>;
    };
  };
}

interface LooseOption {
  title?: { text?: string; textStyle?: { color?: string } };
  tooltip?: { formatter?: (params: unknown) => string };
  xAxis?: {
    data?: string[];
    axisLabel?: { formatter?: (value: string) => string };
  };
  yAxis?: LooseAxis | LooseAxis[];
  series?: LooseSeries[];
}

const theme = buildChartTheme(() => '');
const today = '2026-12-03';
const chartEntries = [
  makeEntry({
    date: '2026-12-01',
    totalTokens: 100,
    inputTokens: 60,
    outputTokens: 40,
    totalCost: 1,
  }),
  makeEntry({
    date: '2026-12-03',
    totalTokens: 300,
    inputTokens: 180,
    outputTokens: 120,
    totalCost: 4.5,
  }),
];

function lineOption(
  overrides: Partial<Parameters<typeof buildLineChartOption>[0]> = {}
): LooseOption {
  return buildLineChartOption({
    entries: chartEntries,
    fromDate: '2026-12-01',
    toDate: '2026-12-03',
    granularity: 'daily',
    metric: 'tokens',
    today,
    t: tEn,
    theme,
    ...overrides,
  }) as unknown as LooseOption;
}

describe('heatmap-grid', () => {
  it('builds a Sunday-start window grid and maps dates including zero-usage days', () => {
    const grid = buildHeatMapGrid([{ date: '2026-12-08' }], '2026-12-07', '2026-12-20');
    expect(grid).toEqual({
      firstDate: '2026-12-07',
      lastDate: '2026-12-20',
      startSunday: '2026-12-06',
      totalCols: 3,
    });

    // Leading padding before the window start is inert.
    expect(heatMapDateAt(grid, 0, 0)).toBeNull();
    expect(heatMapDateAt(grid, 0, 1)).toBe('2026-12-07');
    expect(heatMapDateAt(grid, 0, 6)).toBe('2026-12-12');
    expect(heatMapDateAt(grid, 1, 0)).toBe('2026-12-13');
    expect(heatMapDateAt(grid, 1, 1)).toBe('2026-12-14');
    // 2026-12-15 has no entry but is inside the window and remains clickable.
    expect(heatMapDateAt(grid, 1, 2)).toBe('2026-12-15');
    expect(heatMapDateAt(grid, 2, 0)).toBe('2026-12-20');
    // Trailing padding after the window end is inert.
    expect(heatMapDateAt(grid, 2, 1)).toBeNull();

    expect(heatMapDateAt(grid, -1, 0)).toBeNull();
    expect(heatMapDateAt(grid, 3, 0)).toBeNull();
    expect(heatMapDateAt(grid, 0, -1)).toBeNull();
    expect(heatMapDateAt(grid, 0, 7)).toBeNull();
    expect(heatMapDateAt(grid, 1.5, 0)).toBeNull();
    expect(heatMapDateAt(null, 0, 0)).toBeNull();
  });

  it('clips leading padding at month boundaries', () => {
    const grid = buildHeatMapGrid([], '2026-01-01', '2026-01-31');
    expect(grid).toEqual({
      firstDate: '2026-01-01',
      lastDate: '2026-01-31',
      startSunday: '2025-12-28',
      totalCols: 5,
    });
    expect(heatMapDateAt(grid, 0, 0)).toBeNull();
    expect(heatMapDateAt(grid, 0, 3)).toBeNull();
    expect(heatMapDateAt(grid, 0, 4)).toBe('2026-01-01');
    expect(heatMapDateAt(grid, 0, 6)).toBe('2026-01-03');
    expect(heatMapDateAt(grid, 4, 0)).toBe('2026-01-25');
    expect(heatMapDateAt(grid, 4, 6)).toBe('2026-01-31');
    expect(heatMapDateAt(grid, 5, 0)).toBeNull();

    const clippedEnd = buildHeatMapGrid([], '2026-12-07', '2026-12-15');
    expect(clippedEnd).toEqual({
      firstDate: '2026-12-07',
      lastDate: '2026-12-15',
      startSunday: '2026-12-06',
      totalCols: 2,
    });
    expect(heatMapDateAt(clippedEnd, 1, 2)).toBe('2026-12-15');
    expect(heatMapDateAt(clippedEnd, 1, 3)).toBeNull();
  });

  it('derives the window from entry dates and rejects empty or invalid windows', () => {
    const implicit = buildHeatMapGrid([
      { date: '2026-12-09' },
      { date: undefined },
      { date: null },
      { date: '2026-12-06' },
      { date: '2026-12-10' },
    ]);
    expect(implicit).toEqual({
      firstDate: '2026-12-06',
      lastDate: '2026-12-10',
      startSunday: '2026-12-06',
      totalCols: 1,
    });
    expect(heatMapDateAt(implicit, 0, 0)).toBe('2026-12-06');
    expect(heatMapDateAt(implicit, 0, 4)).toBe('2026-12-10');
    expect(heatMapDateAt(implicit, 0, 5)).toBeNull();
    expect(heatMapDateAt(implicit, 1, 0)).toBeNull();

    expect(buildHeatMapGrid([])).toBeNull();
    expect(buildHeatMapGrid([{ date: '' }, { date: null }])).toBeNull();
    expect(buildHeatMapGrid([{ date: '2026-12-09' }], '2026-12-20', '2026-12-07')).toBeNull();
    expect(buildHeatMapGrid([], 'bad', '2026-12-07')).toBeNull();
  });

  it('lists visible in-window dates including zero-usage days and excludes padding', () => {
    const grid = buildHeatMapGrid([{ date: '2026-12-08' }], '2026-12-07', '2026-12-20');
    const allVisible = listVisibleHeatMapDates(grid, 0, 3);
    expect(allVisible).toHaveLength(14);
    expect(allVisible[0]).toBe('2026-12-07');
    expect(allVisible[allVisible.length - 1]).toBe('2026-12-20');
    // 2026-12-15 has no entry but is a normal in-window date.
    expect(allVisible).toContain('2026-12-15');
    expect(allVisible).not.toContain('2026-12-06');
    expect(allVisible).not.toContain('2026-12-21');

    // Cropping to the latest columns drops earlier dates and their padding.
    expect(listVisibleHeatMapDates(grid, 2, 1)).toEqual(['2026-12-20']);
    expect(listVisibleHeatMapDates(grid, 1, 1)).toEqual([
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
    ]);
    expect(listVisibleHeatMapDates(grid, 0, 1)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
    ]);
    expect(listVisibleHeatMapDates(grid, 1, 2)).toEqual([
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);

    expect(listVisibleHeatMapDates(null, 0, 3)).toEqual([]);
    expect(listVisibleHeatMapDates(grid, 0, 0)).toEqual([]);
    expect(listVisibleHeatMapDates(grid, -5, 1)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
    ]);
  });

  it('chooses the initial active date and resets it after a resize hides it', () => {
    const grid = buildHeatMapGrid([{ date: '2026-12-08' }], '2026-12-07', '2026-12-20');
    expect(getInitialHeatMapActiveDate(grid, 0, 3)).toBe('2026-12-20');
    expect(getInitialHeatMapActiveDate(grid, 0, 1)).toBe('2026-12-12');
    expect(getInitialHeatMapActiveDate(grid, 1, 1)).toBe('2026-12-19');
    expect(getInitialHeatMapActiveDate(grid, 2, 1)).toBe('2026-12-20');

    // A visible preferred date stays active; a hidden one falls back to the
    // latest visible in-window date after the resize.
    expect(getInitialHeatMapActiveDate(grid, 0, 3, '2026-12-10')).toBe('2026-12-10');
    expect(getInitialHeatMapActiveDate(grid, 1, 1, '2026-12-15')).toBe('2026-12-15');
    expect(getInitialHeatMapActiveDate(grid, 2, 1, '2026-12-15')).toBe('2026-12-20');
    expect(getInitialHeatMapActiveDate(grid, 0, 1, '2026-12-20')).toBe('2026-12-12');
    expect(getInitialHeatMapActiveDate(null, 0, 1)).toBeNull();
    expect(getInitialHeatMapActiveDate(grid, 0, 0)).toBeNull();
  });

  it('moves the active date with arrows while skipping padding and cropped columns', () => {
    const grid = buildHeatMapGrid([{ date: '2026-12-08' }], '2026-12-07', '2026-12-20');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-07', 'ArrowRight')).toBe('2026-12-08');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-07', 'ArrowLeft')).toBe('2026-12-07');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-07', 'ArrowDown')).toBe('2026-12-14');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-14', 'ArrowUp')).toBe('2026-12-07');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-20', 'ArrowRight')).toBe('2026-12-20');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-20', 'ArrowDown')).toBe('2026-12-20');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-20', 'ArrowLeft')).toBe('2026-12-19');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-20', 'ArrowUp')).toBe('2026-12-13');

    // Cropped to the newest columns: earlier dates are unreachable, and top
    // arrows that would leave the visible window clamp to the current date.
    expect(moveHeatMapActiveDate(grid, 1, 2, '2026-12-13', 'ArrowLeft')).toBe('2026-12-13');
    expect(moveHeatMapActiveDate(grid, 1, 2, '2026-12-20', 'ArrowUp')).toBe('2026-12-13');
    expect(moveHeatMapActiveDate(grid, 1, 2, '2026-12-19', 'ArrowDown')).toBe('2026-12-19');
    expect(moveHeatMapActiveDate(grid, 2, 1, '2026-12-20', 'ArrowLeft')).toBe('2026-12-20');

    // Leading padding in the first column is never a target.
    const padded = buildHeatMapGrid([], '2026-01-01', '2026-01-31');
    expect(heatMapDateAt(padded, 0, 3)).toBeNull();
    expect(moveHeatMapActiveDate(padded, 0, 5, '2026-01-01', 'ArrowLeft')).toBe('2026-01-01');
    expect(moveHeatMapActiveDate(padded, 0, 5, '2026-01-01', 'ArrowUp')).toBe('2026-01-01');
    expect(moveHeatMapActiveDate(padded, 0, 5, '2026-01-01', 'ArrowDown')).toBe('2026-01-08');

    expect(moveHeatMapActiveDate(grid, 0, 3, '2026-12-10', 'Enter')).toBe('2026-12-10');
    expect(moveHeatMapActiveDate(grid, 0, 3, '2099-01-01', 'ArrowLeft')).toBe('2026-12-19');
    expect(moveHeatMapActiveDate(null, 0, 3, '2026-12-10', 'ArrowLeft')).toBeNull();
    expect(moveHeatMapActiveDate(grid, 0, 0, '2026-12-10', 'ArrowLeft')).toBeNull();
  });
});

describe('line-chart-option', () => {
  it('builds the tokens option with a single y-axis and token formatting', () => {
    const option = lineOption({ metric: 'tokens' });
    expect(option.title?.text).toBe(tEn('chart.usageTrend'));
    expect(option.title?.text).toBe('Usage Trend');
    expect(option.xAxis?.data).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(option.xAxis?.axisLabel?.formatter?.('2026-12-01')).toBe('Dec 1');
    expect(option.xAxis?.axisLabel?.formatter?.('2026-12-03')).toBe('Dec 3');

    expect(Array.isArray(option.yAxis)).toBe(false);
    const yAxis = option.yAxis as LooseAxis;
    expect(yAxis.name).toBe('Tokens');
    expect(yAxis.axisLabel?.formatter?.(1500)).toBe('2K');
    expect(yAxis.axisLabel?.formatter?.(2_500_000)).toBe('2.5M');
    expect(yAxis.axisLabel?.formatter?.(42)).toBe('42');

    expect(option.series).toHaveLength(1);
    expect(option.series?.[0]?.name).toBe('Tokens');
    expect(option.series?.[0]?.data).toEqual([100, 0, 300]);
    expect(option.series?.[0]?.yAxisIndex).toBeUndefined();
    expect(option.series?.[0]?.lineStyle?.color).toBe(theme.tokenColor);
    expect(option.series?.[0]?.areaStyle?.color?.colorStops).toEqual([
      { offset: 0, color: theme.tokenAreaTop },
      { offset: 1, color: theme.tokenAreaBottom },
    ]);

    const tooltip = option.tooltip?.formatter?.([
      { axisValue: '2026-12-02', seriesName: 'Tokens', value: 0, marker: 'A' },
      { axisValue: '2026-12-02', seriesName: 'Extra', value: 999, marker: 'B' },
    ]);
    expect(tooltip).toContain('Dec 2');
    expect(tooltip).toContain('ATokens: 0');
    expect(tooltip).not.toContain('Extra');
    expect(tooltip).not.toContain('999');
  });

  it('fills missing dates with zero across the requested range', () => {
    const option = lineOption({ entries: [], metric: 'tokens' });
    expect(option.xAxis?.data).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(option.series?.[0]?.data).toEqual([0, 0, 0]);
  });

  it('builds the cost option with cost formatting and cost colors', () => {
    const option = lineOption({ metric: 'cost' });
    expect(option.title?.text).toBe('Cost Trend');
    expect(option.series).toHaveLength(1);
    expect(option.series?.[0]?.name).toBe('Cost');
    expect(option.series?.[0]?.data).toEqual([1, 0, 4.5]);
    expect(option.series?.[0]?.lineStyle?.color).toBe(theme.costColor);
    expect(option.series?.[0]?.areaStyle?.color?.colorStops).toEqual([
      { offset: 0, color: theme.costAreaTop },
      { offset: 1, color: theme.costAreaBottom },
    ]);

    const yAxis = option.yAxis as LooseAxis;
    expect(yAxis.name).toBe('Cost ($)');
    expect(yAxis.axisLabel?.formatter?.(1.5)).toBe('$1.50');

    const tooltip = option.tooltip?.formatter?.([
      { axisValue: '2026-12-03', seriesName: 'Cost', value: 4.5, marker: 'A' },
    ]);
    expect(tooltip).toContain('Dec 3');
    expect(tooltip).toContain('ACost: $4.50');
    expect(tooltip).not.toContain('Tokens');
  });

  it('builds the both option with dual y-axes, dual series and a tooltip covering every series', () => {
    const option = lineOption({ metric: 'both' });
    expect(option.title?.text).toBe('Usage Trend');

    expect(Array.isArray(option.yAxis)).toBe(true);
    const axes = option.yAxis as LooseAxis[];
    expect(axes).toHaveLength(2);
    expect(axes[0].name).toBe('Tokens');
    expect(axes[1].name).toBe('Cost ($)');
    expect(axes[0].axisLabel?.formatter?.(1500)).toBe('2K');
    expect(axes[1].axisLabel?.formatter?.(1.5)).toBe('$1.50');

    expect(option.series).toHaveLength(2);
    expect(option.series?.[0]?.name).toBe('Tokens');
    expect(option.series?.[0]?.data).toEqual([100, 0, 300]);
    expect(option.series?.[0]?.yAxisIndex).toBeUndefined();
    expect(option.series?.[1]?.name).toBe('Cost');
    expect(option.series?.[1]?.data).toEqual([1, 0, 4.5]);
    expect(option.series?.[1]?.yAxisIndex).toBe(1);
    expect(option.series?.[1]?.lineStyle?.color).toBe(theme.costColor);

    const tooltip = option.tooltip?.formatter?.([
      {
        axisValue: '2026-12-03',
        seriesName: 'Tokens',
        seriesIndex: 0,
        value: 300,
        marker: '<i>t</i>',
      },
      {
        axisValue: '2026-12-03',
        seriesName: 'Cost',
        seriesIndex: 1,
        value: 4.5,
        marker: '<i>c</i>',
      },
    ]);
    expect(tooltip).toContain('Dec 3');
    expect(tooltip).toContain('<i>t</i>Tokens: 300');
    expect(tooltip).toContain('<i>c</i>Cost: $4.50');
    expect(tooltip?.match(/<div/g)).toHaveLength(3);

    const fallbackTooltip = option.tooltip?.formatter?.([
      { axisValue: '2026-12-03', seriesIndex: 0, value: 12.5, marker: 'A' },
      { axisValue: '2026-12-03', seriesIndex: 1, value: 2.5, marker: 'B' },
    ]);
    expect(fallbackTooltip).toContain('ATokens: 12.5');
    expect(fallbackTooltip).toContain('BCost: $2.50');
  });

  it('shows the empty-state title when no dates are available', () => {
    const option = lineOption({ entries: [], fromDate: undefined, toDate: undefined });
    expect(option.title?.text).toBe(tEn('chart.noDataTrend'));
    expect(option.title?.text).toBe('No data for trend');
    expect(option.series).toBeUndefined();
    expect(option.title?.textStyle?.color).toBe(theme.axisText);
  });
});

describe('chart theme tokens', () => {
  it('provides fallback tokens and maps CSS custom properties', () => {
    expect(theme.tokenColor).toBe('Highlight');
    expect(theme.costColor).toBe('Highlight');
    expect(theme.titleText).toBe('CanvasText');
    expect(theme.axisText).toBe('CanvasText');
    expect(theme.modelColors).toHaveLength(10);
    expect(theme.heatmapColors).toHaveLength(6);

    const custom = buildChartTheme((name) => {
      if (name === '--chart-series-token') return '#111111';
      if (name === '--chart-series-cost') return '#222222';
      if (name === '--text-primary') return '#333333';
      return '';
    });
    expect(custom.tokenColor).toBe('#111111');
    expect(custom.costColor).toBe('#222222');
    expect(custom.titleText).toBe('#333333');
    expect(custom.legendText).toBe('#333333');
  });
});
