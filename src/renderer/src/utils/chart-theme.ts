import { useEffect, useState } from 'react';

/**
 * Theme tokens for canvas/SVG charts. CSS variables stay the single source of
 * truth; chart code reads this resolved snapshot instead of hardcoding colors.
 */
export interface ChartTheme {
  titleText: string;
  legendText: string;
  mutedText: string;
  axisText: string;
  axisLine: string;
  gridLine: string;
  axisPointer: string;
  tooltipBackground: string;
  tooltipBorder: string;
  tooltipText: string;
  tooltipShadow: string;
  elevatedBackground: string;
  tokenColor: string;
  tokenAreaTop: string;
  tokenAreaBottom: string;
  costColor: string;
  costAreaTop: string;
  costAreaBottom: string;
  otherColor: string;
  modelColors: readonly string[];
  heatmapColors: readonly string[];
}

export type ChartCssVarReader = (name: string) => string;

const MODEL_COLOR_COUNT = 10;
const HEATMAP_COLOR_COUNT = 6;

/** Pure token builder: maps CSS custom properties to chart colors. */
export function buildChartTheme(readVar: ChartCssVarReader): ChartTheme {
  const value = (name: string, fallback: string): string => readVar(name).trim() || fallback;
  const surfaceText = value('--text-primary', 'CanvasText');
  const secondaryText = value('--text-secondary', surfaceText);

  return {
    titleText: surfaceText,
    legendText: secondaryText,
    mutedText: value('--text-muted', 'GrayText'),
    axisText: value('--chart-axis-text', secondaryText),
    axisLine: value('--chart-axis-line', value('--border-color', 'GrayText')),
    gridLine: value('--chart-grid', value('--border-color', 'GrayText')),
    axisPointer: value('--chart-axis-pointer', value('--border-color-strong', 'GrayText')),
    tooltipBackground: value('--chart-tooltip-bg', value('--bg-elevated', 'Canvas')),
    tooltipBorder: value('--chart-tooltip-border', value('--border-color', 'GrayText')),
    tooltipText: value('--chart-tooltip-text', surfaceText),
    tooltipShadow: value('--chart-tooltip-shadow', 'none'),
    elevatedBackground: value('--bg-elevated', value('--chart-tooltip-bg', 'Canvas')),
    tokenColor: value('--chart-series-token', 'Highlight'),
    tokenAreaTop: value('--chart-series-token-area-top', 'transparent'),
    tokenAreaBottom: value('--chart-series-token-area-bottom', 'transparent'),
    costColor: value('--chart-series-cost', value('--accent-primary', 'Highlight')),
    costAreaTop: value('--chart-series-cost-area-top', 'transparent'),
    costAreaBottom: value('--chart-series-cost-area-bottom', 'transparent'),
    otherColor: value('--chart-series-other', 'GrayText'),
    modelColors: Array.from({ length: MODEL_COLOR_COUNT }, (_, index) =>
      value(`--chart-model-${index + 1}`, 'Highlight')
    ),
    heatmapColors: Array.from({ length: HEATMAP_COLOR_COUNT }, (_, index) =>
      value(`--chart-heatmap-${index}`, index === 0 ? 'transparent' : 'Highlight')
    ),
  };
}

/** Read the current computed chart tokens from the document root. */
export function readChartTheme(root: HTMLElement = document.documentElement): ChartTheme {
  const styles = getComputedStyle(root);
  return buildChartTheme((name) => styles.getPropertyValue(name));
}

/**
 * Reactive chart theme. Re-reads tokens when `data-theme` changes or the OS
 * color scheme changes (for the `system` theme); observers are cleaned up on
 * unmount.
 */
export function useChartTheme(): ChartTheme {
  const [chartTheme, setChartTheme] = useState<ChartTheme>(() =>
    typeof document === 'undefined'
      ? buildChartTheme(() => '')
      : readChartTheme()
  );

  useEffect(() => {
    const root = document.documentElement;
    const refresh = () => setChartTheme(readChartTheme(root));
    refresh();

    const observer = new MutationObserver(refresh);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const onColorSchemeChange = () => refresh();
    mediaQuery.addEventListener('change', onColorSchemeChange);

    return () => {
      observer.disconnect();
      mediaQuery.removeEventListener('change', onColorSchemeChange);
    };
  }, []);

  return chartTheme;
}
