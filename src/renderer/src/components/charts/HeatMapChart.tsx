import { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import type { DayEntry } from '@shared/report-types';
import {
  buildCalendarHeatMapData,
  CALENDAR_DAY_LABELS,
  formatNumber,
} from '@renderer/utils/chart-helpers';

interface HeatMapChartProps {
  entries: DayEntry[];
  height?: number;
  /** First day of the rendered window (YYYY-MM-DD). */
  fromDate?: string;
  /** Last day of the rendered window (YYYY-MM-DD). */
  toDate?: string;
}

// Terracotta gradient stops (low → high)
const COLOR_STOPS = [
  '#EFEEE8', // 0 — empty / very low
  '#F0DDD2',
  '#E8C5B0',
  '#DDA887',
  '#D97757', // high
  '#B85A3D', // max
];

function colorFor(value: number, max: number): string {
  if (value <= 0 || max <= 0) return COLOR_STOPS[0];
  const ratio = value / max;
  // quartile-style mapping
  if (ratio <= 0.2) return COLOR_STOPS[1];
  if (ratio <= 0.4) return COLOR_STOPS[2];
  if (ratio <= 0.6) return COLOR_STOPS[3];
  if (ratio <= 0.8) return COLOR_STOPS[4];
  return COLOR_STOPS[5];
}

// 16px cells + 3px gap give a readable GitHub-style grid. A full 12-month
// window is 53 columns, so the grid is wider than most cards and the scroller
// auto-advances to the newest week.
const CELL_SIZE = 16;
const CELL_GAP = 3;
const DAY_LABEL_WIDTH = 36;
const TOP_PADDING = 8;
const MONTH_LABEL_HEIGHT = 18;
const RIGHT_PADDING = 8;

export default function HeatMapChart({
  entries,
  height = 300,
  fromDate,
  toDate,
}: HeatMapChartProps) {
  const { cells, weekLabels, maxValue } = useMemo(
    () => buildCalendarHeatMapData(entries, { startDate: fromDate, endDate: toDate }),
    [entries, fromDate, toDate]
  );

  const totalCols = weekLabels.length;
  const gridWidth = totalCols * (CELL_SIZE + CELL_GAP);
  const gridHeight = 7 * (CELL_SIZE + CELL_GAP);
  const svgWidth = gridWidth + RIGHT_PADDING;
  const svgHeight = MONTH_LABEL_HEIGHT + TOP_PADDING + gridHeight;

  const cellMap = useMemo(() => {
    const m = new Map<string, (typeof cells)[number]>();
    for (const c of cells) m.set(`${c.col}|${c.row}`, c);
    return m;
  }, [cells]);

  const containerRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    date: string;
    value: number;
  } | null>(null);

  // Keep the most recent week in view, like GitHub/Codex. Runs when the
  // 12-month grid first renders and whenever the data changes.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 0) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = requestAnimationFrame(() => {
      el.scrollTo({ left: maxScroll, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [cells, weekLabels.length]);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      // Use the SVG's rect so coordinates stay correct while the container
      // is horizontally scrolled.
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const col = Math.floor(x / (CELL_SIZE + CELL_GAP));
      const row = Math.floor((y - MONTH_LABEL_HEIGHT - TOP_PADDING) / (CELL_SIZE + CELL_GAP));

      if (col < 0 || col >= totalCols || row < 0 || row >= 7) {
        setTooltip(null);
        return;
      }

      const cell = cellMap.get(`${col}|${row}`);
      if (!cell) {
        setTooltip(null);
        return;
      }

      setTooltip({ x, y, date: cell.date, value: cell.value });
    },
    [cellMap, totalCols]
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
          color: 'var(--text-muted)',
          fontSize: 13,
        }}
      >
        No data for heat map
      </div>
    );
  }

  return (
    <div
      style={{ height, display: 'flex', flexDirection: 'column' }}
      onMouseLeave={handleMouseLeave}
    >
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {/* Day-of-week labels stay pinned while the 12-month grid scrolls. */}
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
              y={MONTH_LABEL_HEIGHT + TOP_PADDING + row * (CELL_SIZE + CELL_GAP) + CELL_SIZE - 2}
              fontSize={9}
              fill="var(--text-muted)"
              textAnchor="end"
            >
              {CALENDAR_DAY_LABELS[row]}
            </text>
          ))}
        </svg>

        {/* Horizontally scrollable grid. The scroller auto-advances to the
            newest week when the data changes. */}
        <div
          ref={containerRef}
          className="heatmap-scroller"
          style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden', position: 'relative' }}
        >
          <svg
            width={svgWidth}
            height={svgHeight}
            style={{ display: 'block', fontFamily: 'var(--font-family)' }}
            onMouseMove={handleMouseMove}
          >
            {/* Month labels along the top */}
            {weekLabels.map((label, col) => {
              if (!label) return null;
              const x = col * (CELL_SIZE + CELL_GAP);
              return (
                <text
                  key={`month-${col}`}
                  x={x}
                  y={MONTH_LABEL_HEIGHT - 2}
                  fontSize={10}
                  fill="var(--text-muted)"
                >
                  {label}
                </text>
              );
            })}

            {/* Grid cells */}
            {Array.from({ length: totalCols }).map((_, col) =>
              Array.from({ length: 7 }).map((_, row) => {
                const cell = cellMap.get(`${col}|${row}`);
                const val = cell?.value ?? 0;
                const x = col * (CELL_SIZE + CELL_GAP);
                const y = MONTH_LABEL_HEIGHT + TOP_PADDING + row * (CELL_SIZE + CELL_GAP);
                const fill = val > 0 ? colorFor(val, maxValue) : COLOR_STOPS[0];

                return (
                  <g key={`cell-${col}-${row}`}>
                    <rect
                      x={x}
                      y={y}
                      width={CELL_SIZE}
                      height={CELL_SIZE}
                      rx={3}
                      ry={3}
                      fill={fill}
                      stroke="var(--bg-elevated)"
                      strokeWidth={1}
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
                backgroundColor: '#FFFFFF',
                borderRadius: 10,
                padding: '8px 12px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                pointerEvents: 'none',
                zIndex: 10,
                fontFamily: 'var(--font-family)',
                minWidth: 120,
              }}
            >
              <div style={{ fontSize: 11, color: '#9B9690', marginBottom: 4 }}>
                {tooltip.date}
              </div>
              <div style={{ fontSize: 13, color: '#2D2A26', fontWeight: 600 }}>
                <span style={{ fontFamily: 'var(--font-numeric)', fontVariantNumeric: 'tabular-nums lining-nums' }}>
                  {formatNumber(tooltip.value)}
                </span>{' '}
                tokens
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Legend stays outside the scroller so it never scrolls away. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          paddingLeft: DAY_LABEL_WIDTH,
          paddingTop: 4,
          flex: 'none',
          fontSize: 10,
          color: 'var(--text-muted)',
        }}
      >
        <span style={{ marginRight: 2 }}>Low</span>
        {COLOR_STOPS.map((c, i) => (
          <span
            key={`legend-${i}`}
            style={{
              display: 'inline-block',
              width: 12,
              height: 12,
              borderRadius: 3,
              backgroundColor: c,
              border: '1px solid var(--border-color)',
            }}
          />
        ))}
        <span style={{ marginLeft: 2 }}>High</span>
      </div>
    </div>
  );
}
