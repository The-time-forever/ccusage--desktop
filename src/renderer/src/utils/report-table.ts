import type { Translator } from '@shared/i18n';
import type { BillingBlock, DayEntry } from '@shared/report-types';
import type { ReportPeriod } from '@shared/types';
import { formatCost, formatNumber } from './chart-helpers';

export type ReportTableCell = string | number | null | undefined;

export type ReportTableRow =
  | { kind: 'entry'; entry: DayEntry; index: number }
  | { kind: 'block'; block: BillingBlock; index: number };

export interface ReportTableColumn {
  key: string;
  label: string;
  align: 'left' | 'right';
  kind: 'string' | 'number';
  raw: (row: ReportTableRow) => ReportTableCell;
  format: (value: ReportTableCell) => string;
}

export interface ReportTableModel {
  columns: ReportTableColumn[];
  rows: ReportTableRow[];
}

export type ReportSortDirection = 'asc' | 'desc';

export interface ReportSortState {
  key: string;
  direction: ReportSortDirection;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isMissingCell(value: ReportTableCell): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '') ||
    (typeof value === 'number' && !Number.isFinite(value))
  );
}

function formatCredits(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function formatDuration(ms: number, t: Translator): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return t('reports.duration.daysHours', { days, hours });
  if (hours > 0) return t('reports.duration.hoursMinutes', { hours, minutes });
  return t('reports.duration.minutes', { minutes });
}

function entryCost(entry: DayEntry): number | undefined {
  if (isFiniteNumber(entry.totalCost)) return entry.totalCost;
  if (isFiniteNumber(entry.costUSD)) return entry.costUSD;
  return undefined;
}

function entryReasoning(entry: DayEntry): number | undefined {
  if (isFiniteNumber(entry.reasoningOutputTokens)) return entry.reasoningOutputTokens;
  const metadata = entry.metadata as Record<string, unknown> | undefined;
  return isFiniteNumber(metadata?.reasoningOutputTokens)
    ? metadata.reasoningOutputTokens
    : undefined;
}

function entryModels(entry: DayEntry): string | undefined {
  if (entry.modelsUsed && entry.modelsUsed.length > 0) {
    return entry.modelsUsed.join(', ');
  }
  if (entry.modelBreakdowns && entry.modelBreakdowns.length > 0) {
    const names = [...new Set(entry.modelBreakdowns.map((item) => item.modelName))];
    if (names.length > 0) return names.join(', ');
  }
  if (entry.models && typeof entry.models === 'object') {
    const names = Object.keys(entry.models);
    if (names.length > 0) return names.join(', ');
  }
  return undefined;
}

function blockDurationMs(block: BillingBlock): number | undefined {
  const start = Date.parse(block.startTime);
  const endRaw = block.actualEndTime ?? block.endTime;
  const end = typeof endRaw === 'string' ? Date.parse(endRaw) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  return end - start;
}

function blockModels(block: BillingBlock): string | undefined {
  if (block.models && block.models.length > 0) return block.models.join(', ');
  return undefined;
}

interface ColumnOptions {
  key: string;
  label: string;
  align: 'left' | 'right';
  kind: 'string' | 'number';
  raw: (row: ReportTableRow) => ReportTableCell;
  valueFormatter?: (value: number) => string;
}

function makeColumn(
  options: ColumnOptions,
  missingLabel: string
): ReportTableColumn {
  const { key, label, align, kind, raw, valueFormatter } = options;
  return {
    key,
    label,
    align,
    kind,
    raw,
    format: (value) => {
      if (isMissingCell(value)) return missingLabel;
      if (kind === 'number') {
        const numeric = typeof value === 'number' ? value : Number(value);
        if (!Number.isFinite(numeric)) return missingLabel;
        return valueFormatter ? valueFormatter(numeric) : formatNumber(numeric);
      }
      return String(value);
    },
  };
}

function hasEntryValue(
  entries: DayEntry[],
  getter: (entry: DayEntry) => ReportTableCell
): boolean {
  return entries.some((entry) => !isMissingCell(getter(entry)));
}

function hasBlockValue(
  blocks: BillingBlock[],
  getter: (block: BillingBlock) => ReportTableCell
): boolean {
  return blocks.some((block) => !isMissingCell(getter(block)));
}

function buildEntryIdentifierColumn(
  period: ReportPeriod,
  entries: DayEntry[],
  t: Translator
): ReportTableColumn {
  const missing = t('common.notAvailable');
  if (period === 'session') {
    const hasSessionId = entries.some(
      (entry) => typeof entry.sessionId === 'string' && entry.sessionId.length > 0
    );
    if (hasSessionId) {
      return makeColumn(
        {
          key: 'session',
          label: t('reports.column.sessionId'),
          align: 'left',
          kind: 'string',
          raw: (row) =>
            row.kind === 'entry'
              ? (row.entry.sessionId ?? row.entry.period ?? row.entry.date)
              : undefined,
        },
        missing
      );
    }
    return makeColumn(
      {
        key: 'session',
        label: t('reports.column.period'),
        align: 'left',
        kind: 'string',
        raw: (row) =>
          row.kind === 'entry'
            ? (row.entry.period ?? row.entry.sessionId ?? row.entry.date)
            : undefined,
      },
      missing
    );
  }

  if (period === 'weekly') {
    return makeColumn(
      {
        key: 'period',
        label: t('reports.column.week'),
        align: 'left',
        kind: 'string',
        raw: (row) =>
          row.kind === 'entry'
            ? (row.entry.week ?? row.entry.period ?? row.entry.date)
            : undefined,
      },
      missing
    );
  }

  if (period === 'monthly') {
    return makeColumn(
      {
        key: 'period',
        label: t('reports.column.month'),
        align: 'left',
        kind: 'string',
        raw: (row) =>
          row.kind === 'entry'
            ? (row.entry.month ?? row.entry.period ?? row.entry.date)
            : undefined,
      },
      missing
    );
  }

  return makeColumn(
    {
      key: 'period',
      label: t('reports.column.date'),
      align: 'left',
      kind: 'string',
      raw: (row) =>
        row.kind === 'entry' ? (row.entry.date ?? row.entry.period) : undefined,
    },
    missing
  );
}

function buildEntryColumns(
  period: ReportPeriod,
  entries: DayEntry[],
  t: Translator
): ReportTableColumn[] {
  const missing = t('common.notAvailable');
  const columns: ReportTableColumn[] = [buildEntryIdentifierColumn(period, entries, t)];

  if (hasEntryValue(entries, (entry) => entry.agent)) {
    columns.push(
      makeColumn(
        {
          key: 'agent',
          label: t('reports.column.agent'),
          align: 'left',
          kind: 'string',
          raw: (row) => (row.kind === 'entry' ? row.entry.agent : undefined),
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entry.project ?? entry.projectPath)) {
    columns.push(
      makeColumn(
        {
          key: 'project',
          label: t('reports.column.project'),
          align: 'left',
          kind: 'string',
          raw: (row) =>
            row.kind === 'entry' ? (row.entry.project ?? row.entry.projectPath) : undefined,
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entry.inputTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'inputTokens',
          label: t('reports.column.input'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'entry' ? row.entry.inputTokens : undefined),
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entry.outputTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'outputTokens',
          label: t('reports.column.output'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'entry' ? row.entry.outputTokens : undefined),
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entry.cacheReadTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'cacheReadTokens',
          label: t('reports.column.cacheRead'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'entry' ? row.entry.cacheReadTokens : undefined),
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entry.cacheCreationTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'cacheCreationTokens',
          label: t('reports.column.cacheWrite'),
          align: 'right',
          kind: 'number',
          raw: (row) =>
            row.kind === 'entry' ? row.entry.cacheCreationTokens : undefined,
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entryReasoning(entry))) {
    columns.push(
      makeColumn(
        {
          key: 'reasoningOutputTokens',
          label: t('reports.column.reasoning'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'entry' ? entryReasoning(row.entry) : undefined),
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entry.credits)) {
    columns.push(
      makeColumn(
        {
          key: 'credits',
          label: t('reports.column.credits'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'entry' ? row.entry.credits : undefined),
          valueFormatter: formatCredits,
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entry.totalTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'totalTokens',
          label: t('reports.totalTokens'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'entry' ? row.entry.totalTokens : undefined),
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entryCost(entry))) {
    columns.push(
      makeColumn(
        {
          key: 'cost',
          label: t('reports.column.cost'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'entry' ? entryCost(row.entry) : undefined),
          valueFormatter: formatCost,
        },
        missing
      )
    );
  }

  if (hasEntryValue(entries, (entry) => entryModels(entry))) {
    columns.push(
      makeColumn(
        {
          key: 'models',
          label: t('reports.column.models'),
          align: 'left',
          kind: 'string',
          raw: (row) => (row.kind === 'entry' ? entryModels(row.entry) : undefined),
        },
        missing
      )
    );
  }

  return columns;
}

function buildBlockColumns(
  blocks: BillingBlock[],
  t: Translator
): ReportTableColumn[] {
  const missing = t('common.notAvailable');
  const columns: ReportTableColumn[] = [];
  const yes = t('reports.yes');
  const no = t('reports.no');

  if (hasBlockValue(blocks, (block) => block.startTime)) {
    columns.push(
      makeColumn(
        {
          key: 'startTime',
          label: t('reports.column.start'),
          align: 'left',
          kind: 'string',
          raw: (row) => (row.kind === 'block' ? row.block.startTime : undefined),
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => block.endTime)) {
    columns.push(
      makeColumn(
        {
          key: 'endTime',
          label: t('reports.column.end'),
          align: 'left',
          kind: 'string',
          raw: (row) => (row.kind === 'block' ? row.block.endTime : undefined),
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => (typeof block.isActive === 'boolean' ? 1 : undefined))) {
    columns.push(
      makeColumn(
        {
          key: 'active',
          label: t('reports.column.active'),
          align: 'left',
          kind: 'string',
          raw: (row) =>
            row.kind === 'block' && typeof row.block.isActive === 'boolean'
              ? row.block.isActive
                ? yes
                : no
              : undefined,
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => blockDurationMs(block))) {
    columns.push(
      makeColumn(
        {
          key: 'duration',
          label: t('reports.column.duration'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'block' ? blockDurationMs(row.block) : undefined),
          valueFormatter: (value) => formatDuration(value, t),
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => block.tokenCounts?.inputTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'inputTokens',
          label: t('reports.column.input'),
          align: 'right',
          kind: 'number',
          raw: (row) =>
            row.kind === 'block' ? row.block.tokenCounts?.inputTokens : undefined,
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => block.tokenCounts?.outputTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'outputTokens',
          label: t('reports.column.output'),
          align: 'right',
          kind: 'number',
          raw: (row) =>
            row.kind === 'block' ? row.block.tokenCounts?.outputTokens : undefined,
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => block.tokenCounts?.cacheCreationInputTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'cacheCreationTokens',
          label: t('reports.column.cacheWrite'),
          align: 'right',
          kind: 'number',
          raw: (row) =>
            row.kind === 'block'
              ? row.block.tokenCounts?.cacheCreationInputTokens
              : undefined,
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => block.tokenCounts?.cacheReadInputTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'cacheReadTokens',
          label: t('reports.column.cacheRead'),
          align: 'right',
          kind: 'number',
          raw: (row) =>
            row.kind === 'block' ? row.block.tokenCounts?.cacheReadInputTokens : undefined,
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => block.totalTokens)) {
    columns.push(
      makeColumn(
        {
          key: 'totalTokens',
          label: t('reports.totalTokens'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'block' ? row.block.totalTokens : undefined),
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => block.costUSD)) {
    columns.push(
      makeColumn(
        {
          key: 'cost',
          label: t('reports.column.cost'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'block' ? row.block.costUSD : undefined),
          valueFormatter: formatCost,
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => block.entries)) {
    columns.push(
      makeColumn(
        {
          key: 'entries',
          label: t('reports.column.entries'),
          align: 'right',
          kind: 'number',
          raw: (row) => (row.kind === 'block' ? row.block.entries : undefined),
        },
        missing
      )
    );
  }

  if (hasBlockValue(blocks, (block) => (Array.isArray(block.models) ? 1 : undefined))) {
    columns.push(
      makeColumn(
        {
          key: 'models',
          label: t('reports.column.models'),
          align: 'left',
          kind: 'string',
          raw: (row) => (row.kind === 'block' ? blockModels(row.block) : undefined),
        },
        missing
      )
    );
  }

  return columns;
}

export function buildReportTable(
  period: ReportPeriod,
  entries: DayEntry[],
  blocks: BillingBlock[],
  t: Translator
): ReportTableModel {
  if (period === 'blocks') {
    return {
      columns: buildBlockColumns(blocks, t),
      rows: blocks.map((block, index) => ({ kind: 'block', block, index })),
    };
  }
  return {
    columns: buildEntryColumns(period, entries, t),
    rows: entries.map((entry, index) => ({ kind: 'entry', entry, index })),
  };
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
