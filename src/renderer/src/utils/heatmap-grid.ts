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

/**
 * Enumerate every in-window date inside the visible column slice, in
 * chronological order (the same col-major order as the rendered grid).
 * Padding cells before `firstDate`/after `lastDate` are excluded; zero-usage
 * days are data-independent and therefore included.
 */
export function listVisibleHeatMapDates(
  grid: HeatMapGrid | null,
  startCol: number,
  visibleCols: number
): string[] {
  if (!grid || grid.totalCols <= 0) return [];
  if (!Number.isFinite(startCol) || !Number.isFinite(visibleCols)) return [];
  const start = Math.max(0, Math.min(grid.totalCols, Math.trunc(startCol)));
  const count = Math.max(0, Math.trunc(visibleCols));
  const end = Math.min(grid.totalCols, start + count);
  if (start >= end) return [];

  const dates: string[] = [];
  for (let col = start; col < end; col++) {
    for (let row = 0; row < 7; row++) {
      const date = heatMapDateAt(grid, col, row);
      if (date) dates.push(date);
    }
  }
  return dates;
}

/**
 * Pick the roving-tabindex active date for the visible slice. The preferred
 * date is kept when it is still visible; otherwise (initial mount, resize that
 * cropped the column away) fall back to the latest visible in-window date.
 */
export function getInitialHeatMapActiveDate(
  grid: HeatMapGrid | null,
  startCol: number,
  visibleCols: number,
  preferredDate?: string | null
): string | null {
  const dates = listVisibleHeatMapDates(grid, startCol, visibleCols);
  if (dates.length === 0) return null;
  if (preferredDate && dates.includes(preferredDate)) return preferredDate;
  return dates[dates.length - 1];
}

const HEATMAP_DAY_DELTAS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

/**
 * Move the roving active date with arrow keys: left/right shift one day,
 * up/down shift one week. The target must stay inside the visible in-window
 * date set, so padding cells and cropped columns are never reached; at a
 * boundary the current date is clamped in place.
 */
export function moveHeatMapActiveDate(
  grid: HeatMapGrid | null,
  startCol: number,
  visibleCols: number,
  currentDate: string | null | undefined,
  key: string
): string | null {
  const dates = listVisibleHeatMapDates(grid, startCol, visibleCols);
  if (dates.length === 0) return null;
  const current = currentDate && dates.includes(currentDate)
    ? currentDate
    : dates[dates.length - 1];
  const delta = HEATMAP_DAY_DELTAS[key];
  if (delta === undefined) return current;
  const target = addDays(current, delta);
  return dates.includes(target) ? target : current;
}
