import type { ReportTableColumn, ReportTableRow } from './report-table';

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Build a CSV document from the current columns and row order. Cells use the
 * exact same formatter strings as the visible table, and a UTF-8 BOM is added
 * so Excel opens the file with the right encoding.
 */
export function buildReportCsv(
  columns: ReportTableColumn[],
  rows: ReportTableRow[]
): string {
  const lines: string[] = [];
  lines.push(columns.map((column) => escapeCsvCell(column.label)).join(','));
  for (const row of rows) {
    lines.push(
      columns
        .map((column) => escapeCsvCell(column.format(column.raw(row))))
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
