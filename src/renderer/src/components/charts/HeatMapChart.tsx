import { useMemo, useRef, useState, useCallback, useLayoutEffect } from 'react';
import type { DayEntry } from '@shared/report-types';
import {
  buildCalendarHeatMapData,
  formatNumber,
} from '@renderer/utils/chart-helpers';
import {
  buildHeatMapGrid,
  getInitialHeatMapActiveDate,
  heatMapDateAt,
  listVisibleHeatMapDates,
  moveHeatMapActiveDate,
} from '@renderer/utils/heatmap-grid';
import { useI18n } from '@renderer/i18n';
import { getWeekdayLabels } from '@renderer/i18n/format';
import { useChartTheme } from '@renderer/utils/chart-theme';

interface HeatMapChartProps {
  entries: DayEntry[];
  height?: number;
  /** First day of the rendered window (YYYY-MM-DD). */
  fromDate?: string;
  /** Last day of the rendered window (YYYY-MM-DD). */
  toDate?: string;
  /** Called with the clicked cell's date (YYYY-MM-DD). */
  onSelectDate?: (date: string) => void;
}

function colorFor(value: number, max: number, stops: readonly string[]): string {
  if (value <= 0 || max <= 0) return stops[0];
  const ratio = value / max;
  // quartile-style mapping
  if (ratio <= 0.2) return stops[1];
  if (ratio <= 0.4) return stops[2];
  if (ratio <= 0.6) return stops[3];
  if (ratio <= 0.8) return stops[4];
  return stops[5];
}

// 16px cells + 3px gap give a readable GitHub-style grid. The number of
// columns shown is derived from the container width, so the chart crops to
// the most recent weeks instead of growing a horizontal scrollbar.
const CELL_SIZE = 16;
const CELL_GAP = 3;
const COL_WIDTH = CELL_SIZE + CELL_GAP;
const DAY_LABEL_WIDTH = 36;
const TOP_PADDING = 8;
const MONTH_LABEL_HEIGHT = 18;
const RIGHT_PADDING = 8;

export default function HeatMapChart({
  entries,
  height = 300,
  fromDate,
  toDate,
  onSelectDate,
}: HeatMapChartProps) {
  const { language, t } = useI18n();
  const chartTheme = useChartTheme();
  const dayLabels = useMemo(() => getWeekdayLabels(language), [language]);
  const { cells, weekLabels, maxValue } = useMemo(
    () => buildCalendarHeatMapData(entries, { startDate: fromDate, endDate: toDate, language }),
    [entries, fromDate, toDate, language]
  );

  const totalCols = weekLabels.length;
  const gridHeight = 7 * COL_WIDTH;
  const svgHeight = MONTH_LABEL_HEIGHT + TOP_PADDING + gridHeight;

  const cellMap = useMemo(() => {
    const m = new Map<string, (typeof cells)[number]>();
    for (const c of cells) m.set(`${c.col}|${c.row}`, c);
    return m;
  }, [cells]);

  // Same window/column geometry as the cells, so zero-usage days inside the
  // window can be hovered and selected too (padding cells stay inert).
  const grid = useMemo(
    () => buildHeatMapGrid(entries, fromDate, toDate),
    [entries, fromDate, toDate]
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const restoreFocusOnResizeRef = useRef(false);
  const hasCells = cells.length > 0;

  // Track the grid area's width so the visible slice follows the card as it
  // resizes. useLayoutEffect avoids painting the full-year grid first. Capture
  // whether a cell owned focus before the resize so the roving active cell can
  // reclaim focus after its column is cropped away. Re-attach when the chart
  // transitions out of the empty state, since the container mounts then.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      restoreFocusOnResizeRef.current = Boolean(
        containerRef.current && containerRef.current.contains(document.activeElement)
      );
      setAvailableWidth(el.clientWidth);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasCells]);

  // Crop to the most recent weeks that fit. When the card is wide enough for
  // the full year, every column is shown.
  const visibleCols = availableWidth > 0
    ? Math.max(1, Math.min(totalCols, Math.floor((availableWidth - RIGHT_PADDING) / COL_WIDTH)))
    : totalCols;
  const startCol = Math.max(0, totalCols - visibleCols);
  const svgWidth = visibleCols * COL_WIDTH + RIGHT_PADDING;

  // Month labels for the visible slice. If the slice starts mid-month, carry
  // the label from the last hidden column so the first cells stay labeled.
  const visibleLabels = useMemo(() => {
    const labels: Array<{ col: number; label: string }> = [];
    for (let col = startCol; col < totalCols; col++) {
      if (weekLabels[col]) labels.push({ col, label: weekLabels[col] });
    }
    if (labels.length === 0 || labels[0].col !== startCol) {
      for (let col = startCol - 1; col >= 0; col--) {
        if (weekLabels[col]) {
          labels.unshift({ col: startCol, label: weekLabels[col] });
          break;
        }
      }
    }
    return labels;
  }, [weekLabels, startCol, totalCols]);

  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    date: string;
    value: number;
  } | null>(null);

  const visibleDates = useMemo(
    () => listVisibleHeatMapDates(grid, startCol, visibleCols),
    [grid, startCol, visibleCols]
  );
  const visibleDateSet = useMemo(() => new Set(visibleDates), [visibleDates]);
  const fallbackActiveDate = useMemo(
    () => getInitialHeatMapActiveDate(grid, startCol, visibleCols),
    [grid, startCol, visibleCols]
  );
  const [activeDateState, setActiveDateState] = useState<string | null>(null);
  const activeDate =
    activeDateState !== null && visibleDateSet.has(activeDateState)
      ? activeDateState
      : fallbackActiveDate;
  const cellRefs = useRef(new Map<string, SVGRectElement>());

  // Roving tabindex: keep exactly one visible in-window date tabbable. If a
  // resize hides the active column (or on first mount), move the active date
  // to the latest visible cell and restore focus when the grid owned it.
  useLayoutEffect(() => {
    const shouldRestoreFocus = restoreFocusOnResizeRef.current;
    restoreFocusOnResizeRef.current = false;
    if (activeDateState === activeDate) return;
    setActiveDateState(activeDate);
    if (shouldRestoreFocus && activeDate) {
      cellRefs.current.get(activeDate)?.focus();
    }
  }, [activeDate, activeDateState, availableWidth]);

  const setCellRef = useCallback((date: string, node: SVGRectElement | null) => {
    if (node) cellRefs.current.set(date, node);
    else cellRefs.current.delete(date);
  }, []);

  const handleCellFocus = useCallback((date: string) => {
    setActiveDateState(date);
  }, []);

  const handleCellKeyDown = useCallback(
    (event: React.KeyboardEvent<SVGRectElement>, date: string) => {
      if (!onSelectDate) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setActiveDateState(date);
        onSelectDate(date);
        return;
      }
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown'
      ) {
        event.preventDefault();
        const target = moveHeatMapActiveDate(
          grid,
          startCol,
          visibleCols,
          activeDate ?? date,
          event.key
        );
        if (!target) return;
        setActiveDateState(target);
        cellRefs.current.get(target)?.focus();
      }
    },
    [activeDate, grid, onSelectDate, startCol, visibleCols]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const offset = Math.floor(x / COL_WIDTH);
      const col = startCol + offset;
      const row = Math.floor((y - MONTH_LABEL_HEIGHT - TOP_PADDING) / COL_WIDTH);

      if (offset < 0 || offset >= visibleCols || row < 0 || row >= 7) {
        setTooltip(null);
        return;
      }

      const date = heatMapDateAt(grid, col, row);
      if (!date) {
        setTooltip(null);
        return;
      }

      const cell = cellMap.get(`${col}|${row}`);
      setTooltip({ x, y, date, value: cell?.value ?? 0 });
    },
    [cellMap, grid, startCol, visibleCols]
  );

  const handleMouseLeave = useCallback(() => setTooltip(null), []);

  if (cells.length === 0) {
    return (
      <div
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: chartTheme.axisText,
          fontSize: 13,
        }}
      >
        {t('chart.noDataHeatMap')}
      </div>
    );
  }

  return (
    <div
      style={{ height, display: 'flex', flexDirection: 'column' }}
      onMouseLeave={handleMouseLeave}
    >
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {/* Day-of-week labels stay pinned at the left of the cropped grid. */}
        <svg
          width={DAY_LABEL_WIDTH}
          height={svgHeight}
          aria-hidden="true"
          style={{ display: 'block', flex: 'none', fontFamily: 'var(--font-family)' }}
        >
          {[1, 3, 5].map((row) => (
            <text
              key={`day-${row}`}
              x={DAY_LABEL_WIDTH - 6}
              y={MONTH_LABEL_HEIGHT + TOP_PADDING + row * COL_WIDTH + CELL_SIZE - 2}
              fontSize={9}
              fill={chartTheme.axisText}
              textAnchor="end"
            >
              {dayLabels[row]}
            </text>
          ))}
        </svg>

        {/* The visible slice is clipped to the container; no scrollbar. */}
        <div
          ref={containerRef}
          style={{ flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative' }}
        >
          <svg
            width={svgWidth}
            height={svgHeight}
            style={{ display: 'block', fontFamily: 'var(--font-family)' }}
            onMouseMove={handleMouseMove}
          >
            {/* Month labels along the top */}
            {visibleLabels.map(({ col, label }) => {
              const x = (col - startCol) * COL_WIDTH;
              return (
                <text
                  key={`month-${col}-${label}`}
                  x={x}
                  y={MONTH_LABEL_HEIGHT - 2}
                  fontSize={10}
                  fill={chartTheme.axisText}
                >
                  {label}
                </text>
              );
            })}

            {/* Grid cells for the visible slice */}
            {Array.from({ length: visibleCols }).map((_, offset) =>
              Array.from({ length: 7 }).map((_, row) => {
                const col = startCol + offset;
                const cell = cellMap.get(`${col}|${row}`);
                const val = cell?.value ?? 0;
                const date = heatMapDateAt(grid, col, row);
                const x = offset * COL_WIDTH;
                const y = MONTH_LABEL_HEIGHT + TOP_PADDING + row * COL_WIDTH;
                const fill = colorFor(val, maxValue, chartTheme.heatmapColors);
                // Every in-window date (including confirmed zero-usage days)
                // is selectable and keyboard accessible; padding outside the
                // window stays inert. Roving tabindex keeps one tab stop.
                const interactive = Boolean(date && onSelectDate);
                const isActive = interactive && date === activeDate;

                return (
                  <g key={`cell-${col}-${row}`}>
                    <rect
                      ref={
                        interactive && date
                          ? (node) => setCellRef(date, node)
                          : undefined
                      }
                      x={x}
                      y={y}
                      width={CELL_SIZE}
                      height={CELL_SIZE}
                      rx={3}
                      ry={3}
                      fill={fill}
                      stroke={chartTheme.elevatedBackground}
                      strokeWidth={1}
                      role={interactive ? 'button' : undefined}
                      tabIndex={interactive ? (isActive ? 0 : -1) : undefined}
                      aria-label={
                        interactive && date
                          ? `${date}: ${formatNumber(val)} ${t('chart.tokensUnit')}`
                          : undefined
                      }
                      data-heatmap-date={interactive && date ? date : undefined}
                      style={interactive ? { cursor: 'pointer' } : undefined}
                      onFocus={
                        interactive && date
                          ? () => handleCellFocus(date)
                          : undefined
                      }
                      onClick={
                        interactive && date
                          ? () => {
                              setActiveDateState(date);
                              onSelectDate?.(date);
                            }
                          : undefined
                      }
                      onKeyDown={
                        interactive && date
                          ? (event) => handleCellKeyDown(event, date)
                          : undefined
                      }
                    />
                  </g>
                );
              })
            )}
          </svg>
          {tooltip && (
            <div
              style={{
                position: 'absolute',
                left: Math.max(0, Math.min(tooltip.x + 12, svgWidth - 150)),
                top: tooltip.y + 12 > svgHeight - 60 ? tooltip.y - 64 : tooltip.y + 12,
                backgroundColor: chartTheme.tooltipBackground,
                border: `1px solid ${chartTheme.tooltipBorder}`,
                borderRadius: 10,
                padding: '8px 12px',
                boxShadow: chartTheme.tooltipShadow,
                pointerEvents: 'none',
                zIndex: 10,
                fontFamily: 'var(--font-family)',
                minWidth: 120,
              }}
            >
              <div style={{ fontSize: 11, color: chartTheme.legendText, marginBottom: 4 }}>
                {tooltip.date}
              </div>
              <div style={{ fontSize: 13, color: chartTheme.tooltipText, fontWeight: 600 }}>
                <span style={{ fontFamily: 'var(--font-numeric)', fontVariantNumeric: 'tabular-nums lining-nums' }}>
                  {formatNumber(tooltip.value)}
                </span>{' '}
                {t('chart.tokensUnit')}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Legend stays outside the clipped area so it never gets cropped. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          paddingLeft: DAY_LABEL_WIDTH,
          paddingTop: 4,
          flex: 'none',
          fontSize: 10,
          color: chartTheme.axisText,
        }}
      >
        <span style={{ marginRight: 2 }}>{t('chart.low')}</span>
        {chartTheme.heatmapColors.map((c, i) => (
          <span
            key={`legend-${i}`}
            style={{
              display: 'inline-block',
              width: 12,
              height: 12,
              borderRadius: 3,
              backgroundColor: c,
              border: `1px solid ${chartTheme.tooltipBorder}`,
            }}
          />
        ))}
        <span style={{ marginLeft: 2 }}>{t('chart.high')}</span>
      </div>
    </div>
  );
}
