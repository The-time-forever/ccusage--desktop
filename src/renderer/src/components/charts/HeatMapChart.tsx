import { useMemo, useRef, useState, useCallback } from 'react';
import type { DayEntry } from '@shared/report-types';
import {
  buildCalendarHeatMapData,
  CALENDAR_DAY_LABELS,
  formatNumber,
} from '@renderer/utils/chart-helpers';

interface HeatMapChartProps {
  entries: DayEntry[];
  height?: number;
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

// Cell size tuned for the full-width independent card. At 16px + 3px gap,
// 53 columns need ~1007px which fits comfortably in a full-width card;
// narrower screens scroll horizontally via the container's overflowX.
const CELL_SIZE = 16;
const CELL_GAP = 3;
const LABEL_WIDTH = 36;
const TOP_PADDING = 8;
const BOTTOM_PADDING = 28; // legend row
const MONTH_LABEL_HEIGHT = 18;

export default function HeatMapChart({ entries, height = 300 }: HeatMapChartProps) {
  const { cells, weekLabels, maxValue } = useMemo(
    () => buildCalendarHeatMapData(entries),
    [entries]
  );

  const totalCols = weekLabels.length;
  const gridWidth = totalCols * (CELL_SIZE + CELL_GAP);
  const gridHeight = 7 * (CELL_SIZE + CELL_GAP);
  const svgWidth = LABEL_WIDTH + gridWidth + 8;
  const svgHeight = MONTH_LABEL_HEIGHT + gridHeight + TOP_PADDING + BOTTOM_PADDING;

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

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const col = Math.floor((x - LABEL_WIDTH) / (CELL_SIZE + CELL_GAP));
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

      setTooltip({ x: e.clientX - rect.left, y: e.clientY - rect.top, date: cell.date, value: cell.value });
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
      ref={containerRef}
      style={{ height, overflowX: 'auto', overflowY: 'hidden', paddingTop: 4, position: 'relative' }}
      onMouseLeave={handleMouseLeave}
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
          const x = LABEL_WIDTH + col * (CELL_SIZE + CELL_GAP);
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

        {/* Day-of-week labels (only Mon/Wed/Fri to avoid clutter) */}
        {[1, 3, 5].map((row) => (
          <text
            key={`day-${row}`}
            x={LABEL_WIDTH - 6}
            y={MONTH_LABEL_HEIGHT + TOP_PADDING + row * (CELL_SIZE + CELL_GAP) + CELL_SIZE - 2}
            fontSize={9}
            fill="var(--text-muted)"
            textAnchor="end"
          >
            {CALENDAR_DAY_LABELS[row]}
          </text>
        ))}

        {/* Grid cells */}
        {Array.from({ length: totalCols }).map((_, col) =>
          Array.from({ length: 7 }).map((_, row) => {
            const cell = cellMap.get(`${col}|${row}`);
            const val = cell?.value ?? 0;
            const x = LABEL_WIDTH + col * (CELL_SIZE + CELL_GAP);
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

        {/* Legend — Low → High gradient bar */}
        <g
          transform={`translate(${LABEL_WIDTH}, ${MONTH_LABEL_HEIGHT + TOP_PADDING + gridHeight + 10})`}
        >
          <text x={0} y={9} fontSize={10} fill="var(--text-muted)">
            Low
          </text>
          {COLOR_STOPS.map((c, i) => (
            <rect
              key={`legend-${i}`}
              x={28 + i * (CELL_SIZE + 2)}
              y={0}
              width={CELL_SIZE}
              height={CELL_SIZE}
              rx={3}
              ry={3}
              fill={c}
            />
          ))}
          <text
            x={28 + COLOR_STOPS.length * (CELL_SIZE + 2) + 4}
            y={9}
            fontSize={10}
            fill="var(--text-muted)"
          >
            High
          </text>
        </g>
      </svg>
      {tooltip && (
        <div
          style={{
            position: 'absolute',
            left: tooltip.x + 12,
            top: tooltip.y + 12,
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
  );
}
