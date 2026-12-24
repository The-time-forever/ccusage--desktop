import type {
  ReportJson,
  DayEntry,
  ModelBreakdown,
  ModelEntry,
  SummaryEntry,
  BillingBlock,
  PeriodGroup,
} from '@shared/report-types';
import type { Language, ReportPeriod } from '@shared/types';
import { getMonthShortLabels } from '@renderer/i18n/format';
import {
  formatLocalDate,
  getBucketKey,
  getIsoWeekKey,
  getIsoWeekStart,
  getMonthKey,
  isCurrentBucket,
  isValidIsoDate,
  parseLocalDate,
  type ChartMetric,
  type Granularity,
} from './date-range';

export type { ChartMetric, Granularity } from './date-range';

export interface ParsedReport {
  totals: SummaryEntry;
  /** CLI-provided totals, when present. */
  cliTotals: SummaryEntry | null;
  daily: DayEntry[];
  weekly: DayEntry[];
  monthly: DayEntry[];
  sessions: DayEntry[];
  blocks: BillingBlock[];
  /** Entries for each non-block report period (blocks is always empty here). */
  entriesByPeriod: Record<ReportPeriod, DayEntry[]>;
  byModel: Map<string, ModelBreakdown>;
  byDate: Map<string, DayEntry>;
  /**
   * Legacy aggregate used by the Dashboard (daily + session entries). Reports
   * should use getReportEntries(parsed, period) instead so sections never mix.
   */
  allEntries: DayEntry[];
}

export interface ReportTotals {
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalCost?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
}

/**
 * Convert a Codex-style `models` object into the unified `modelBreakdowns` array.
 *
 * Codex output shape:
 *   "models": {
 *     "gpt-5.3-codex": { "inputTokens": 100, "outputTokens": 15, "totalTokens": 227, "costUSD": 0.0004 }
 *   }
 *
 * Unified shape:
 *   "modelBreakdowns": [
 *     { "modelName": "gpt-5.3-codex", "inputTokens": 100, "outputTokens": 15, "cost": 0.0004 }
 *   ]
 */
function normalizeModelBreakdowns(entry: DayEntry): ModelBreakdown[] {
  // Already in unified format
  if (entry.modelBreakdowns && entry.modelBreakdowns.length > 0) {
    return entry.modelBreakdowns;
  }

  // Codex-style: models is an object keyed by model name
  if (entry.models && typeof entry.models === 'object') {
    return Object.entries(entry.models).map(([modelName, me]) => {
      const model = me as ModelEntry;
      const cost = model.cost ?? model.costUSD ?? 0;
      return {
        modelName,
        inputTokens: model.inputTokens ?? 0,
        outputTokens: model.outputTokens ?? 0,
        cost,
        cacheCreationTokens: model.cacheCreationTokens,
        cacheReadTokens: model.cacheReadTokens,
        reasoningOutputTokens: model.reasoningOutputTokens,
        isFallback: model.isFallback,
      };
    });
  }

  return [];
}

/**
 * Normalize a single DayEntry: fill in missing fields from alternate formats
 * (e.g. Codex uses `costUSD` instead of `totalCost`, nested `period` keys, etc.)
 */
function normalizeEntry(entry: DayEntry): DayEntry {
  // Ensure date field exists — some adapters use `week`, `month`, or `sessionId`
  // All-agent reports use `period` instead of `date`
  if (!entry.date) {
    entry.date = entry.period || entry.week || entry.month || entry.sessionId || '';
  }

  // Ensure modelBreakdowns is populated from the `models` object if needed
  if (!entry.modelBreakdowns || entry.modelBreakdowns.length === 0) {
    entry.modelBreakdowns = normalizeModelBreakdowns(entry);
  }

  // Ensure totalCost is set — some adapters (Codex) use `costUSD` instead
  if (entry.totalCost === undefined && typeof entry.costUSD === 'number') {
    entry.totalCost = entry.costUSD;
  } else if ((!entry.totalCost || entry.totalCost === 0) && entry.costUSD) {
    entry.totalCost = entry.costUSD;
  }

  // Ensure modelsUsed is populated from modelBreakdowns if missing
  if (!entry.modelsUsed || entry.modelsUsed.length === 0) {
    entry.modelsUsed = entry.modelBreakdowns.map((mb) => mb.modelName);
  }

  return entry;
}

function extractEntries(obj: DayEntry[] | PeriodGroup | undefined): DayEntry[] {
  if (!obj) return [];
  if (Array.isArray(obj)) return obj.map(normalizeEntry);
  if (typeof obj === 'object' && obj !== null) {
    const pg = obj as PeriodGroup;
    let raw: DayEntry[] | undefined;
    if (Array.isArray(pg.daily)) raw = pg.daily;
    else if (Array.isArray(pg.weekly)) raw = pg.weekly;
    else if (Array.isArray(pg.monthly)) raw = pg.monthly;
    else if (Array.isArray(pg.session)) raw = pg.session;
    else if (pg.dailyReport?.daily) raw = pg.dailyReport.daily;
    else if (pg.sessionReport?.session) raw = pg.sessionReport.session;

    if (raw) return raw.map(normalizeEntry);
  }
  return [];
}

function extractBlocks(rawBlocks: unknown): BillingBlock[] {
  if (!Array.isArray(rawBlocks)) return [];
  return rawBlocks
    .filter(
      (block): block is BillingBlock =>
        typeof block === 'object' &&
        block !== null &&
        typeof (block as BillingBlock).startTime === 'string'
    )
    .map((block) => ({
      ...block,
      models: Array.isArray(block.models) ? [...block.models] : block.models,
    }));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function summarizeEntries(entries: DayEntry[]): ReportTotals {
  const result: ReportTotals = {};
  const add = (key: keyof ReportTotals, value: number | undefined): void => {
    if (value === undefined) return;
    result[key] = (result[key] ?? 0) + value;
  };
  for (const entry of entries) {
    add('totalTokens', isFiniteNumber(entry.totalTokens) ? entry.totalTokens : undefined);
    add('inputTokens', isFiniteNumber(entry.inputTokens) ? entry.inputTokens : undefined);
    add('outputTokens', isFiniteNumber(entry.outputTokens) ? entry.outputTokens : undefined);
    const cost = isFiniteNumber(entry.totalCost)
      ? entry.totalCost
      : isFiniteNumber(entry.costUSD)
        ? entry.costUSD
        : undefined;
    add('totalCost', cost);
    add(
      'cacheCreationTokens',
      isFiniteNumber(entry.cacheCreationTokens) ? entry.cacheCreationTokens : undefined
    );
    add('cacheReadTokens', isFiniteNumber(entry.cacheReadTokens) ? entry.cacheReadTokens : undefined);
  }
  return result;
}

function summarizeBlocks(blocks: BillingBlock[]): ReportTotals {
  const result: ReportTotals = {};
  const add = (key: keyof ReportTotals, value: number | undefined): void => {
    if (value === undefined) return;
    result[key] = (result[key] ?? 0) + value;
  };
  for (const block of blocks) {
    const counts = block.tokenCounts;
    add('inputTokens', isFiniteNumber(counts?.inputTokens) ? counts.inputTokens : undefined);
    add('outputTokens', isFiniteNumber(counts?.outputTokens) ? counts.outputTokens : undefined);
    add(
      'cacheCreationTokens',
      isFiniteNumber(counts?.cacheCreationInputTokens)
        ? counts.cacheCreationInputTokens
        : undefined
    );
    add(
      'cacheReadTokens',
      isFiniteNumber(counts?.cacheReadInputTokens) ? counts.cacheReadInputTokens : undefined
    );

    let totalTokens: number | undefined;
    if (isFiniteNumber(block.totalTokens)) {
      totalTokens = block.totalTokens;
    } else if (counts) {
      const parts = [
        counts.inputTokens,
        counts.outputTokens,
        counts.cacheCreationInputTokens,
        counts.cacheReadInputTokens,
      ].filter(isFiniteNumber);
      if (parts.length > 0) totalTokens = parts.reduce((sum, value) => sum + value, 0);
    }
    add('totalTokens', totalTokens);
    add('totalCost', isFiniteNumber(block.costUSD) ? block.costUSD : undefined);
  }
  return result;
}

/** Entries belonging to the selected report period (blocks returns []). */
export function getReportEntries(parsed: ParsedReport, period: ReportPeriod): DayEntry[] {
  if (period === 'blocks') return [];
  return parsed.entriesByPeriod[period] ?? [];
}

/**
 * Totals for the selected period. CLI totals win when present; otherwise
 * blocks are summed from their block structure and entry reports are summed
 * from the selected section only.
 */
export function getReportTotals(parsed: ParsedReport, period: ReportPeriod): ReportTotals {
  if (parsed.cliTotals) {
    const totals = parsed.cliTotals;
    return {
      totalTokens: isFiniteNumber(totals.totalTokens) ? totals.totalTokens : undefined,
      inputTokens: isFiniteNumber(totals.inputTokens) ? totals.inputTokens : undefined,
      outputTokens: isFiniteNumber(totals.outputTokens) ? totals.outputTokens : undefined,
      totalCost: isFiniteNumber(totals.totalCost)
        ? totals.totalCost
        : isFiniteNumber(totals.costUSD)
          ? totals.costUSD
          : undefined,
      cacheCreationTokens: isFiniteNumber(totals.cacheCreationTokens)
        ? totals.cacheCreationTokens
        : undefined,
      cacheReadTokens: isFiniteNumber(totals.cacheReadTokens) ? totals.cacheReadTokens : undefined,
    };
  }
  if (period === 'blocks') return summarizeBlocks(parsed.blocks);
  return summarizeEntries(getReportEntries(parsed, period));
}

export function parseReportJson(raw: string): ParsedReport | null {
  try {
    const json = JSON.parse(raw) as ReportJson;
    const daily = extractEntries(json.daily);
    const weekly = extractEntries(json.weekly);
    const monthly = extractEntries(json.monthly);

    // Unified session reports use `session` with a `period` identifier;
    // Claude/Codex adapters use `sessions` with `sessionId`. Prefer whichever
    // section actually carries the selected report's rows.
    let sessions = json.session !== undefined ? extractEntries(json.session) : [];
    if (sessions.length === 0 && Array.isArray(json.sessions)) {
      sessions = json.sessions.map(normalizeEntry);
    }
    if (sessions.length === 0 && json.sessionReport?.session) {
      sessions = json.sessionReport.session.map(normalizeEntry);
    }

    const blocks = extractBlocks(json.blocks);

    const entriesByPeriod: Record<ReportPeriod, DayEntry[]> = {
      daily,
      weekly,
      monthly,
      session: sessions,
      blocks: [],
    };

    const allEntries = [...daily, ...sessions];

    const byModel = new Map<string, ModelBreakdown>();
    const byDate = new Map<string, DayEntry>();

    for (const entry of allEntries) {
      if (entry.date) byDate.set(entry.date, entry);
      for (const mb of entry.modelBreakdowns ?? []) {
        const existing = byModel.get(mb.modelName);
        if (existing) {
          byModel.set(mb.modelName, {
            ...existing,
            inputTokens: existing.inputTokens + mb.inputTokens,
            outputTokens: existing.outputTokens + mb.outputTokens,
            cost: existing.cost + mb.cost,
            cacheCreationTokens: (existing.cacheCreationTokens ?? 0) + (mb.cacheCreationTokens ?? 0),
            cacheReadTokens: (existing.cacheReadTokens ?? 0) + (mb.cacheReadTokens ?? 0),
          });
        } else {
          byModel.set(mb.modelName, { ...mb });
        }
      }
    }

    let cliTotals: SummaryEntry | null = null;
    if (json.totals && typeof json.totals === 'object') {
      cliTotals = { ...json.totals };
      if (cliTotals.totalCost === undefined && typeof cliTotals.costUSD === 'number') {
        cliTotals.totalCost = cliTotals.costUSD;
      } else if ((cliTotals.totalCost === undefined || cliTotals.totalCost === 0) && cliTotals.costUSD) {
        cliTotals.totalCost = cliTotals.costUSD;
      }
    }

    let totals: SummaryEntry;
    if (cliTotals) {
      totals = cliTotals;
    } else if (
      blocks.length > 0 &&
      daily.length === 0 &&
      weekly.length === 0 &&
      monthly.length === 0 &&
      sessions.length === 0
    ) {
      const summed = summarizeBlocks(blocks);
      totals = {
        totalTokens: summed.totalTokens ?? 0,
        inputTokens: summed.inputTokens ?? 0,
        outputTokens: summed.outputTokens ?? 0,
        totalCost: summed.totalCost ?? 0,
        cacheCreationTokens: summed.cacheCreationTokens,
        cacheReadTokens: summed.cacheReadTokens,
      };
    } else {
      const fallbackTotals: SummaryEntry = {
        totalTokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalCost: 0,
      };
      const sumCost = allEntries.reduce((s, e) => s + (e.totalCost ?? 0), 0);
      const sumTokens = allEntries.reduce((s, e) => s + (e.totalTokens ?? 0), 0);
      const sumInput = allEntries.reduce((s, e) => s + (e.inputTokens ?? 0), 0);
      const sumOutput = allEntries.reduce((s, e) => s + (e.outputTokens ?? 0), 0);
      Object.assign(fallbackTotals, {
        totalCost: sumCost,
        totalTokens: sumTokens,
        inputTokens: sumInput,
        outputTokens: sumOutput,
      });
      totals = fallbackTotals;
    }

    return {
      totals,
      cliTotals,
      daily,
      weekly,
      monthly,
      sessions,
      blocks,
      entriesByPeriod,
      byModel,
      byDate,
      allEntries,
    };
  } catch {
    return null;
  }
}

export function extractDetectedAgents(entries: DayEntry[]): string[] {
  const agentSet = new Set<string>();
  for (const entry of entries) {
    const agents = (entry.metadata as Record<string, unknown> | undefined)?.agents;
    if (Array.isArray(agents)) {
      for (const a of agents) {
        if (typeof a === 'string' && a !== 'all') agentSet.add(a);
      }
    }
    if (entry.agent && entry.agent !== 'all') agentSet.add(entry.agent);
  }
  return [...agentSet].sort();
}

export function formatCost(v: number): string {
  if (v === 0) return '$0.00';
  if (v < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

export function formatNumber(v: number): string {
  return v.toLocaleString();
}

/** Axis tick formatting for estimated cost values. */
export function formatCostTick(v: number): string {
  if (v === 0) return '$0';
  if (Math.abs(v) < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

/** Escape text inserted into ECharts HTML tooltips. */
export function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return value.replace(/[&<>"']/g, (ch) => entities[ch] ?? ch);
}

export type HeatMapData = [number, number, number];

/**
 * Build model-vs-date heat map data (legacy, kept for Reports page).
 * Each cell [x, y, value] maps date × model → total tokens.
 */
export function buildHeatMapData(entries: DayEntry[]): { data: HeatMapData[]; xLabels: string[]; yLabels: string[] } {
  if (entries.length === 0) return { data: [], xLabels: [], yLabels: [] };

  const dates = [...new Set(entries.map((e) => e.date).filter((d): d is string => !!d))].sort();
  const modelSet = new Set<string>();
  const grid = new Map<string, number>();

  for (const entry of entries) {
    const breakdowns = entry.modelBreakdowns ?? [];
    for (const mb of breakdowns) {
      modelSet.add(mb.modelName);
      const key = `${entry.date}|${mb.modelName}`;
      grid.set(key, (grid.get(key) ?? 0) + mb.inputTokens + mb.outputTokens);
    }
    if (breakdowns.length === 0 && entry.totalTokens) {
      const key = `${entry.date}|__unknown__`;
      grid.set(key, (grid.get(key) ?? 0) + entry.totalTokens);
    }
  }

  const modelNames = [...modelSet].sort();
  const yLabels = modelNames.length > 0 ? modelNames : ['__unknown__'];
  const data: HeatMapData[] = [];

  for (let x = 0; x < dates.length; x++) {
    for (let y = 0; y < yLabels.length; y++) {
      const val = grid.get(`${dates[x]}|${yLabels[y]}`) ?? 0;
      if (val > 0) data.push([x, y, val]);
    }
  }

  return { data, xLabels: dates, yLabels };
}

// ---------------------------------------------------------------------------
// Calendar heat map (GitHub-style contribution graph)
// ---------------------------------------------------------------------------

export interface CalendarCell {
  date: string;      // YYYY-MM-DD
  value: number;     // aggregated token count
  col: number;       // week column index
  row: number;       // day-of-week index (0=Sun … 6=Sat)
}

export interface CalendarHeatMap {
  cells: CalendarCell[];
  weekLabels: string[];  // one label per column (month abbreviation)
  maxValue: number;
}

export interface CalendarHeatMapOptions {
  /** First day of the grid window (YYYY-MM-DD). Defaults to the first entry date. */
  startDate?: string;
  /** Last day of the grid window (YYYY-MM-DD). Defaults to the last entry date. */
  endDate?: string;
  /** Language used for the month labels along the top of the grid. */
  language?: Language;
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Build a GitHub-style calendar heat map from DayEntry data.
 *
 * - Each column = one ISO week (Sun→Sat).
 * - Each row = day of week (0=Sun … 6=Sat).
 * - `weekLabels` carries month abbreviations positioned at the first column
 *   that starts a new month, so the x-axis stays readable without rotating
 *   every date label.
 *
 * The function accepts already-aggregated entries (daily, weekly, or monthly)
 * but always projects them onto a per-day calendar grid. For weekly/monthly
 * granularities the caller should pre-aggregate into daily buckets so each
 * cell still represents one calendar day.
 *
 * Pass `startDate` / `endDate` to render a fixed window (for example, the last
 * 12 months) even when the data only covers part of it. Without a window the
 * grid spans from the first to the last entry date.
 */
export function buildCalendarHeatMapData(
  entries: DayEntry[],
  options: CalendarHeatMapOptions = {}
): CalendarHeatMap {
  // Aggregate tokens per date string
  const byDate = new Map<string, number>();
  for (const e of entries) {
    if (!e.date) continue;
    byDate.set(e.date, (byDate.get(e.date) ?? 0) + (e.totalTokens ?? 0));
  }

  const sortedDates = [...byDate.keys()].sort();
  const hasWindow = Boolean(options.startDate && options.endDate);
  if (!hasWindow && sortedDates.length === 0) {
    return { cells: [], weekLabels: [], maxValue: 0 };
  }

  const first = parseLocalDate(options.startDate ?? sortedDates[0]);
  const last = parseLocalDate(options.endDate ?? sortedDates[sortedDates.length - 1]);
  if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime()) || last < first) {
    return { cells: [], weekLabels: [], maxValue: 0 };
  }

  // Snap to the Sunday that starts the first week
  const startSunday = new Date(first);
  startSunday.setDate(first.getDate() - first.getDay());

  const cells: CalendarCell[] = [];
  const weekLabels: string[] = [];
  const monthLabels = getMonthShortLabels(options.language ?? 'en');
  let maxVal = 0;
  let lastMonthLabel = -1;

  const cursor = new Date(startSunday);
  let col = 0;

  while (cursor <= last) {
    // Determine month label for this column (only when the month changes)
    const monthIdx = cursor.getMonth();
    if (monthIdx !== lastMonthLabel) {
      weekLabels[col] = monthLabels[monthIdx];
      lastMonthLabel = monthIdx;
    } else if (weekLabels[col] === undefined) {
      weekLabels[col] = '';
    }

    for (let row = 0; row < 7; row++) {
      const dateStr = formatLocalDate(cursor);
      const inWindow = cursor >= first && cursor <= last;
      const val = inWindow ? (byDate.get(dateStr) ?? 0) : 0;
      if (val > 0) {
        cells.push({ date: dateStr, value: val, col, row });
        if (val > maxVal) maxVal = val;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    col++;
  }

  // Fill any trailing empty labels
  for (let i = 0; i < col; i++) {
    if (weekLabels[i] === undefined) weekLabels[i] = '';
  }

  return { cells, weekLabels, maxValue: maxVal };
}

// ---------------------------------------------------------------------------
// Period aggregation helpers (daily / weekly / monthly)
// ---------------------------------------------------------------------------

/**
 * Sliding window sizes (fixed, not user-configurable).
 *
 * Each value is expressed in days and measured from "today" so the window is
 * always relative to the current date — never aligned to natural month/week
 * boundaries. This keeps the number of data points in a tight band regardless
 * of how long the agent has been collecting data:
 *
 * - Daily:   30 days  → ~30 data points
 * - Weekly:  182 days (26 weeks) → ~26 data points after aggregation
 * - Monthly: 365 days (12 months) → ~12 data points after aggregation
 */
export const GRANULARITY_WINDOW_DAYS: Record<Granularity, number> = {
  daily: 30,
  weekly: 182,
  monthly: 365,
};

/**
 * Compute the `--since` date (YYYY-MM-DD) for the given granularity.
 * Returns today minus the window size, in local time.
 */
export function computeSinceDate(granularity: Granularity): string {
  const days = GRANULARITY_WINDOW_DAYS[granularity];
  const dt = new Date();
  dt.setDate(dt.getDate() - days);
  return formatLocalDate(dt);
}

/**
 * Filter raw DayEntry[] to only those within the sliding window starting
 * at `sinceDate` (inclusive). Both strings use "YYYY-MM-DD" local time.
 */
export function filterEntriesBySince(entries: DayEntry[], sinceDate: string): DayEntry[] {
  if (!sinceDate) return entries;
  return entries.filter((e) => e.date && e.date >= sinceDate);
}

export interface AggregatedEntry {
  date: string;
  label: string;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  totalCost: number;
  modelBreakdowns: ModelBreakdown[];
  modelsUsed: string[];
}

/** Short label for a week key, e.g. "W32". */
function weekShortLabel(key: string): string {
  const parts = key.split('-W');
  return `W${parts[1] ?? ''}`;
}

function monthShortLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${MONTH_ABBR[(m ?? 1) - 1]} ${String(y).slice(2)}`;
}

function dayShortLabel(dt: Date): string {
  return `${MONTH_ABBR[dt.getMonth()]} ${dt.getDate()}`;
}

/**
 * Readable label for a chart bucket key date. Uses the same date → label
 * mapping as `aggregateEntries` and optionally marks the still-running
 * current week/month.
 */
export function formatBucketLabel(
  date: string,
  granularity: Granularity,
  options: { today?: string; inProgressLabel?: string } = {}
): string {
  if (!isValidIsoDate(date)) return date;
  const dt = parseLocalDate(date);
  const base =
    granularity === 'daily'
      ? dayShortLabel(dt)
      : granularity === 'weekly'
        ? weekShortLabel(getIsoWeekKey(date))
        : monthShortLabel(getMonthKey(date));

  if (
    options.today &&
    options.inProgressLabel &&
    isCurrentBucket(date, granularity, options.today)
  ) {
    return `${base} (${options.inProgressLabel})`;
  }
  return base;
}

function cloneBreakdown(mb: ModelBreakdown): ModelBreakdown {
  return { ...mb };
}

/**
 * Aggregate raw DayEntry[] into the requested granularity.
 *
 * - daily:   keeps entries as-is (sorted), label = "Aug 5"
 * - weekly:  groups by ISO week, label = "W32"
 * - monthly: groups by calendar month, label = "Aug 26"
 *
 * The returned entries are sorted chronologically and carry `date` set to the
 * first day of the bucket (so the calendar heat map and trend charts stay
 * consistent).
 */
export function aggregateEntries(entries: DayEntry[], granularity: Granularity): AggregatedEntry[] {
  if (entries.length === 0) return [];
  const sorted = [...entries]
    .filter((e) => e.date && isValidIsoDate(e.date))
    .sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));

  if (granularity === 'daily') {
    return sorted.map((e) => {
      const dt = parseLocalDate(e.date!);
      return {
        date: e.date!,
        label: dayShortLabel(dt),
        totalTokens: e.totalTokens ?? 0,
        inputTokens: e.inputTokens ?? 0,
        outputTokens: e.outputTokens ?? 0,
        totalCost: e.totalCost ?? e.costUSD ?? 0,
        modelBreakdowns: e.modelBreakdowns ?? [],
        modelsUsed: e.modelsUsed ?? [],
      };
    });
  }

  if (granularity === 'weekly') {
    const buckets = new Map<string, AggregatedEntry>();
    for (const e of sorted) {
      // Monday of the ISO week: identical to generateDateRange's weekly key.
      const key = getBucketKey(e.date!, 'weekly');
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.totalTokens += e.totalTokens ?? 0;
        bucket.inputTokens += e.inputTokens ?? 0;
        bucket.outputTokens += e.outputTokens ?? 0;
        bucket.totalCost += e.totalCost ?? e.costUSD ?? 0;
        mergeBreakdowns(bucket.modelBreakdowns, e.modelBreakdowns ?? []);
        for (const m of e.modelsUsed ?? []) if (!bucket.modelsUsed.includes(m)) bucket.modelsUsed.push(m);
      } else {
        buckets.set(key, {
          date: key,
          label: weekShortLabel(getIsoWeekKey(e.date!)),
          totalTokens: e.totalTokens ?? 0,
          inputTokens: e.inputTokens ?? 0,
          outputTokens: e.outputTokens ?? 0,
          totalCost: e.totalCost ?? e.costUSD ?? 0,
          modelBreakdowns: (e.modelBreakdowns ?? []).map(cloneBreakdown),
          modelsUsed: [...(e.modelsUsed ?? [])],
        });
      }
    }
    return [...buckets.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  // monthly
  const buckets = new Map<string, AggregatedEntry>();
  for (const e of sorted) {
    const key = getBucketKey(e.date!, 'monthly');
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.totalTokens += e.totalTokens ?? 0;
      bucket.inputTokens += e.inputTokens ?? 0;
      bucket.outputTokens += e.outputTokens ?? 0;
      bucket.totalCost += e.totalCost ?? e.costUSD ?? 0;
      mergeBreakdowns(bucket.modelBreakdowns, e.modelBreakdowns ?? []);
      for (const m of e.modelsUsed ?? []) if (!bucket.modelsUsed.includes(m)) bucket.modelsUsed.push(m);
    } else {
      buckets.set(key, {
        date: key,
        label: monthShortLabel(getMonthKey(e.date!)),
        totalTokens: e.totalTokens ?? 0,
        inputTokens: e.inputTokens ?? 0,
        outputTokens: e.outputTokens ?? 0,
        totalCost: e.totalCost ?? e.costUSD ?? 0,
        modelBreakdowns: (e.modelBreakdowns ?? []).map(cloneBreakdown),
        modelsUsed: [...(e.modelsUsed ?? [])],
      });
    }
  }
  return [...buckets.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

function mergeBreakdowns(target: ModelBreakdown[], source: ModelBreakdown[]): void {
  for (const src of source) {
    const existing = target.find((t) => t.modelName === src.modelName);
    if (existing) {
      existing.inputTokens += src.inputTokens;
      existing.outputTokens += src.outputTokens;
      existing.cost += src.cost;
      existing.cacheCreationTokens = (existing.cacheCreationTokens ?? 0) + (src.cacheCreationTokens ?? 0);
      existing.cacheReadTokens = (existing.cacheReadTokens ?? 0) + (src.cacheReadTokens ?? 0);
    } else {
      target.push(cloneBreakdown(src));
    }
  }
}

/**
 * Generate a complete date range for the given granularity.
 *
 * - daily:   every calendar day from `from` to `to` inclusive
 * - weekly:  one ISO-week bucket per week from `from` to `to`
 * - monthly: one calendar-month bucket from `from` to `to`
 *
 * Returns an array of date strings (YYYY-MM-DD or first-day-of-bucket) that
 * can be used as x-axis categories so gaps always show up as 0 rather than
 * being skipped entirely.
 */
export function generateDateRange(fromDate: string, toDate: string, granularity: Granularity): string[] {
  if (!isValidIsoDate(fromDate) || !isValidIsoDate(toDate) || fromDate > toDate) return [];

  const from = parseLocalDate(fromDate);
  const to = parseLocalDate(toDate);
  const result: string[] = [];

  if (granularity === 'daily') {
    const cursor = new Date(from);
    while (cursor <= to) {
      result.push(formatLocalDate(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return result;
  }

  if (granularity === 'weekly') {
    // Include the partially covered first/last ISO week, keyed by its Monday.
    const cursor = parseLocalDate(getIsoWeekStart(fromDate));
    while (cursor <= to) {
      result.push(formatLocalDate(cursor));
      cursor.setDate(cursor.getDate() + 7);
    }
    return result;
  }

  // Monthly buckets keyed by the first day of the calendar month.
  const cursor = new Date(from.getFullYear(), from.getMonth(), 1);
  while (cursor <= to) {
    result.push(formatLocalDate(cursor));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return result;
}

export function buildTimeSeriesData(
  entries: DayEntry[],
  fullRange?: string[],
): { dates: string[]; tokens: number[]; cost: number[] } {
  const byDate = new Map<string, { tokens: number; cost: number }>();
  for (const entry of entries) {
    const key = entry.date ?? '';
    const existing = byDate.get(key) ?? { tokens: 0, cost: 0 };
    existing.tokens += entry.totalTokens ?? 0;
    existing.cost += (entry.totalCost ?? 0) || (entry.costUSD ?? 0);
    byDate.set(key, existing);
  }

  // If a full date range is provided, use it as the x-axis and fill gaps with 0
  if (fullRange && fullRange.length > 0) {
    const tokens = fullRange.map((d) => byDate.get(d)?.tokens ?? 0);
    const cost = fullRange.map((d) => byDate.get(d)?.cost ?? 0);
    return { dates: fullRange, tokens, cost };
  }

  const dates = [...byDate.keys()].filter((d) => d).sort();
  const tokens = dates.map((d) => byDate.get(d)?.tokens ?? 0);
  const cost = dates.map((d) => byDate.get(d)?.cost ?? 0);

  return { dates, tokens, cost };
}

export function buildStackedBarData(
  entries: DayEntry[],
  fullRange?: string[],
  metric: ChartMetric = 'tokens',
): { dates: string[]; models: string[]; series: Array<{ name: string; data: number[] }> } {
  const modelSet = new Set<string>();
  const grid = new Map<string, Map<string, number>>();

  for (const entry of entries) {
    const breakdowns = entry.modelBreakdowns ?? [];
    for (const mb of breakdowns) {
      modelSet.add(mb.modelName);
      const key = `${entry.date}|${mb.modelName}`;
      const existing = grid.get(key) ?? new Map();
      const amount =
        metric === 'cost'
          ? typeof mb.cost === 'number' && Number.isFinite(mb.cost)
            ? mb.cost
            : 0
          : mb.inputTokens + mb.outputTokens;
      existing.set(metric, (existing.get(metric) ?? 0) + amount);
      grid.set(key, existing);
    }
  }

  // Use the provided full date range (with gaps filled) or fall back to
  // dates that actually have data.
  const dates = fullRange ?? [...new Set(entries.map((e) => e.date).filter((d): d is string => !!d))].sort();
  const models = [...modelSet].sort();

  if (models.length === 0) {
    return { dates, models: [], series: [] };
  }

  const series = models.map((model) => ({
    name: model,
    data: dates.map((d) => grid.get(`${d}|${model}`)?.get(metric) ?? 0),
  }));

  return { dates, models, series };
}
