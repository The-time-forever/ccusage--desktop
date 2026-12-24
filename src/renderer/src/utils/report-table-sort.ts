import {
  isFiniteNumber,
  isMissingCell,
  type ReportTableColumn,
  type ReportTableRow,
} from './report-table';

export type ReportSortDirection = 'asc' | 'desc';

export interface ReportSortState {
  key: string;
  direction: ReportSortDirection;
}

export function sortReportRows(
  rows: ReportTableRow[],
  columns: ReportTableColumn[],
  sort: ReportSortState | null
): ReportTableRow[] {
  if (!sort) return rows;
  const column = columns.find((item) => item.key === sort.key);
  if (!column) return rows;

  const direction = sort.direction === 'asc' ? 1 : -1;
  const decorated = rows.map((row, order) => ({ row, order }));
  decorated.sort((left, right) => {
    const a = column.raw(left.row);
    const b = column.raw(right.row);
    const aMissing =
      isMissingCell(a) || (column.kind === 'number' && !isFiniteNumber(a));
    const bMissing =
      isMissingCell(b) || (column.kind === 'number' && !isFiniteNumber(b));
    if (aMissing && bMissing) return left.order - right.order;
    if (aMissing) return 1;
    if (bMissing) return -1;

    let comparison: number;
    if (column.kind === 'number') {
      comparison = Number(a) - Number(b);
    } else {
      comparison = String(a).localeCompare(String(b));
    }
    if (comparison === 0) return left.order - right.order;
    return comparison * direction;
  });
  return decorated.map((item) => item.row);
}
