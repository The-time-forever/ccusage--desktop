import { addDays, formatLocalDate, parseLocalDate } from './date-range';

/**
 * Geometry of the calendar heat map grid built by `buildCalendarHeatMapData`.
 * Mirrors its window resolution (explicit `fromDate`/`toDate`, otherwise the
 * earliest/latest entry dates) and Sunday-first week columns so date lookups
 * stay in sync with the rendered cells.
 */
export interface HeatMapGrid {
  /** Inclusive first day of the data window (YYYY-MM-DD). */
  firstDate: string;
  /** Inclusive last day of the data window (YYYY-MM-DD). */
  lastDate: string;
  /** Date of the Sunday that starts column 0 (YYYY-MM-DD). */
  startSunday: string;
  /** Number of week columns (matches `weekLabels.length`). */
  totalCols: number;
}

interface HeatMapEntryLike {
  date?: string | null;
}

export function buildHeatMapGrid(
  entries: ReadonlyArray<HeatMapEntryLike>,
  fromDate?: string,
  toDate?: string
): HeatMapGrid | null {
  const sortedDates = entries
    .map((entry) => entry.date)
    .filter((date): date is string => typeof date === 'string' && date.length > 0)
    .sort();

  const hasWindow = Boolean(fromDate && toDate);
  if (!hasWindow && sortedDates.length === 0) return null;

  const firstRaw = fromDate ?? sortedDates[0];
  const lastRaw = toDate ?? sortedDates[sortedDates.length - 1];
  if (!firstRaw || !lastRaw) return null;

  const first = parseLocalDate(firstRaw);
  const last = parseLocalDate(lastRaw);
  if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime()) || last < first) {
    return null;
  }

  const startSunday = new Date(first);
  startSunday.setDate(first.getDate() - first.getDay());

  let totalCols = 0;
  const cursor = new Date(startSunday);
  while (cursor <= last) {
    totalCols++;
    cursor.setDate(cursor.getDate() + 7);
  }

  return {
    firstDate: formatLocalDate(first),
    lastDate: formatLocalDate(last),
    startSunday: formatLocalDate(startSunday),
    totalCols,
  };
}

/**
 * Map a grid cell (column from the Sunday-start grid, row 0=Sun…6=Sat) to its
 * calendar date. Returns null for out-of-grid coordinates and for padding
 * cells outside the `[firstDate, lastDate]` window.
 */
export function heatMapDateAt(
  grid: HeatMapGrid | null,
  col: number,
  row: number
): string | null {
  if (!grid) return null;
  if (!Number.isInteger(col) || !Number.isInteger(row)) return null;
  if (col < 0 || col >= grid.totalCols || row < 0 || row >= 7) return null;
  const date = addDays(grid.startSunday, col * 7 + row);
  if (date < grid.firstDate || date > grid.lastDate) return null;
  return date;
}
