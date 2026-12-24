import type {
  ReportJson,
  DayEntry,
  AgentBreakdown,
  ModelBreakdown,
  SummaryEntry,
  BillingBlock,
  PeriodGroup,
} from '@shared/report-types';
import type { Language, ReportPeriod } from '@shared/types';
import { getMonthShortLabels } from '@renderer/i18n/format';
import {
  cloneModelBreakdown,
  getEntryModelBreakdowns,
  isFiniteNumber,
  mergeModelBreakdownValues,
  mergeModelBreakdowns,
  normalizeModelBreakdowns,
  resolveModelTokens,
  summarizeModelTokenCoverage,
  type ModelTokenCoverage,
} from './model-usage';
import {
  addDays,
  addMonthsToMonthStart,
  formatLocalDate,
  getBucketKey,
  getIsoWeekKey,
  getIsoWeekStart,
  getMonthKey,
  getMonthStart,
  getTodayLocalDate,
  isCurrentBucket,
  isValidIsoDate,
  parseLocalDate,
  type ChartMetric,
  type Granularity,
} from './date-range';
import { summarizeReportMissingPricing } from './report-warnings';

export type { ChartMetric, Granularity } from './date-range';

export interface ParsedReport {
  totals: SummaryEntry;
  /** CLI-provided totals, when present. */
  cliTotals: SummaryEntry | null;
  /**
   * Canonical report sections present in the raw JSON (including empty ones).
   * Multi-section output can include a `totals` block that is not tied to one
   * selected section, so totals are only trusted when exactly one section is
   * present and it matches the selected report period.
   */
  sections: ReportPeriod[];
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
  /** Deduplicated model names with missing pricing data across all sources. */
  unpricedModels: string[];
  /** True when any unpriced/missingPricing signal was present in the report. */
  hasMissingPricing: boolean;
}

export interface ReportTotals {
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalCost?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
}

function cloneAgentBreakdown(agent: AgentBreakdown): AgentBreakdown {
  const copy: AgentBreakdown = { ...agent };
  if (Array.isArray(agent.modelBreakdowns)) {
    copy.modelBreakdowns = agent.modelBreakdowns.map((mb) => ({ ...mb }));
  }
  if (Array.isArray(agent.modelsUsed)) copy.modelsUsed = [...agent.modelsUsed];
  if (agent.models && typeof agent.models === 'object') {
    copy.models = Object.fromEntries(
      Object.entries(agent.models).map(([name, model]) => [name, { ...model }])
    );
  }
  if (Array.isArray(agent.unpricedModels)) copy.unpricedModels = [...agent.unpricedModels];
  return copy;
}

/**
 * Normalize a single DayEntry: fill in missing fields from alternate formats
 * (e.g. Codex uses `costUSD` instead of `totalCost`, nested `period` keys, etc.)
 * Returns a cloned entry so aggregating or formatting never mutates the parsed
 * source records.
 */
function normalizeEntry(entry: DayEntry): DayEntry {
  const models =
    entry.models && typeof entry.models === 'object'
      ? Object.fromEntries(
          Object.entries(entry.models).map(([name, model]) => [name, { ...model }])
        )
      : entry.models;

  const normalized: DayEntry = {
    ...entry,
    date: entry.date || entry.period || entry.week || entry.month || entry.sessionId || '',
    modelBreakdowns: normalizeModelBreakdowns(entry),
    models,
    modelsUsed: entry.modelsUsed ? [...entry.modelsUsed] : [],
  };

  if (Array.isArray(entry.agents)) {
    normalized.agents = entry.agents.map(cloneAgentBreakdown);
  } else {
    delete normalized.agents;
  }

  // Ensure totalCost is set — some adapters (Codex) use `costUSD` instead
  if (normalized.totalCost === undefined && typeof normalized.costUSD === 'number') {
    normalized.totalCost = normalized.costUSD;
  } else if ((!normalized.totalCost || normalized.totalCost === 0) && normalized.costUSD) {
    normalized.totalCost = normalized.costUSD;
  }

  // Ensure modelsUsed is populated from modelBreakdowns if missing
  if (!normalized.modelsUsed || normalized.modelsUsed.length === 0) {
    normalized.modelsUsed = normalized.modelBreakdowns.map((mb) => mb.modelName);
  }

  return normalized;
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

function summarizeEntries(entries: DayEntry[]): ReportTotals {
  const empty: ReportTotals = {
    totalTokens: undefined,
    inputTokens: undefined,
    outputTokens: undefined,
    totalCost: undefined,
    cacheCreationTokens: undefined,
    cacheReadTokens: undefined,
  };
  if (entries.length === 0) return empty;

  const sumFinite = (getter: (entry: DayEntry) => unknown): number | undefined => {
    let sum = 0;
    for (const entry of entries) {
      const value = getter(entry);
      if (!isFiniteNumber(value)) return undefined;
      sum += value;
    }
    return sum;
  };

  return {
    totalTokens: sumFinite((entry) => entry.totalTokens),
    inputTokens: sumFinite((entry) => entry.inputTokens),
    outputTokens: sumFinite((entry) => entry.outputTokens),
    totalCost: sumFinite((entry) =>
      isFiniteNumber(entry.totalCost)
        ? entry.totalCost
        : isFiniteNumber(entry.costUSD)
          ? entry.costUSD
          : undefined
    ),
    cacheCreationTokens: sumFinite((entry) => entry.cacheCreationTokens),
    cacheReadTokens: sumFinite((entry) => entry.cacheReadTokens),
  };
}

function summarizeBlocks(blocks: BillingBlock[]): ReportTotals {
  const empty: ReportTotals = {
    totalTokens: undefined,
    inputTokens: undefined,
    outputTokens: undefined,
    totalCost: undefined,
    cacheCreationTokens: undefined,
    cacheReadTokens: undefined,
  };
  if (blocks.length === 0) return empty;

  const sumFinite = (getter: (block: BillingBlock) => unknown): number | undefined => {
    let sum = 0;
    for (const block of blocks) {
      const value = getter(block);
      if (!isFiniteNumber(value)) return undefined;
      sum += value;
    }
    return sum;
  };

  const blockTotalTokens = (block: BillingBlock): number | undefined => {
    if (isFiniteNumber(block.totalTokens)) return block.totalTokens;
    const counts = block.tokenCounts;
    if (!counts) return undefined;
    const parts = [
      counts.inputTokens,
      counts.outputTokens,
      counts.cacheCreationInputTokens,
      counts.cacheReadInputTokens,
    ];
    if (!parts.every(isFiniteNumber)) return undefined;
    return parts.reduce((sum, value) => sum + value, 0);
  };

  return {
    inputTokens: sumFinite((block) => block.tokenCounts?.inputTokens),
    outputTokens: sumFinite((block) => block.tokenCounts?.outputTokens),
    cacheCreationTokens: sumFinite(
      (block) => block.tokenCounts?.cacheCreationInputTokens
    ),
    cacheReadTokens: sumFinite((block) => block.tokenCounts?.cacheReadInputTokens),
    totalTokens: sumFinite(blockTotalTokens),
    totalCost: sumFinite((block) => block.costUSD),
  };
}

/** Entries belonging to the selected report period (blocks returns []). */
export function getReportEntries(parsed: ParsedReport, period: ReportPeriod): DayEntry[] {
  if (period === 'blocks') return [];
  return parsed.entriesByPeriod[period] ?? [];
}

/**
 * Totals for the selected period. CLI totals are used only when the output
 * contains exactly one report section and it matches `period`; multi-section
 * output (whose `totals` may span several sections) and mismatched selections
 * fall back to summing the selected section strictly. Missing numeric fields
 * stay `undefined` instead of being fabricated as zero.
 */
export function getReportTotals(parsed: ParsedReport, period: ReportPeriod): ReportTotals {
  const sections = Array.isArray(parsed.sections) ? parsed.sections : [];
  const cliTotalsMatch =
    parsed.cliTotals !== null &&
    (!Array.isArray(parsed.sections) ||
      (sections.length === 1 && sections[0] === period));
  if (cliTotalsMatch && parsed.cliTotals) {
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
    let daily = extractEntries(json.daily);
    if (daily.length === 0 && json.dailyReport?.daily) {
      daily = extractEntries(json.dailyReport.daily);
    }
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

    const hasSectionValue = (value: unknown): boolean => value !== undefined && value !== null;
    const sections: ReportPeriod[] = [];
    if (hasSectionValue(json.daily) || hasSectionValue(json.dailyReport)) {
      sections.push('daily');
    }
    if (hasSectionValue(json.weekly)) sections.push('weekly');
    if (hasSectionValue(json.monthly)) sections.push('monthly');
    if (
      hasSectionValue(json.session) ||
      hasSectionValue(json.sessions) ||
      hasSectionValue(json.sessionReport)
    ) {
      sections.push('session');
    }
    if (hasSectionValue(json.blocks)) sections.push('blocks');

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
          byModel.set(mb.modelName, mergeModelBreakdownValues(existing, mb));
        } else {
          byModel.set(mb.modelName, cloneModelBreakdown(mb));
        }
      }
    }

    let cliTotals: SummaryEntry | null = null;
    if (json.totals && typeof json.totals === 'object') {
      cliTotals = { ...json.totals };
      if (Array.isArray(cliTotals.unpricedModels)) {
        cliTotals.unpricedModels = cliTotals.unpricedModels.filter(
          (item): item is string => typeof item === 'string'
        );
      }
      if (cliTotals.totalCost === undefined && typeof cliTotals.costUSD === 'number') {
        cliTotals.totalCost = cliTotals.costUSD;
      } else if (
        (cliTotals.totalCost === undefined || cliTotals.totalCost === 0) &&
        cliTotals.costUSD
      ) {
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
      // Keep missing fields undefined instead of fabricating zeros.
      totals = { ...summarizeBlocks(blocks) };
    } else {
      totals = { ...summarizeEntries(allEntries) };
    }

    const pricing = summarizeReportMissingPricing(json, [
      ...daily,
      ...weekly,
      ...monthly,
      ...sessions,
    ]);
    if (!cliTotals && pricing.unpricedModels.length > 0) {
      totals = { ...totals, unpricedModels: [...pricing.unpricedModels] };
    }

    return {
      totals,
      cliTotals,
      sections,
      daily,
      weekly,
      monthly,
      sessions,
      blocks,
      entriesByPeriod,
      byModel,
      byDate,
      allEntries,
      unpricedModels: pricing.unpricedModels,
      hasMissingPricing: pricing.hasMissingPricing,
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
    const breakdowns = getEntryModelBreakdowns(entry);
    for (const mb of breakdowns) {
      const tokens = resolveModelTokens(mb).tokens;
      if (tokens === null) continue;
      modelSet.add(mb.modelName);
      const key = `${entry.date}|${mb.modelName}`;
      grid.set(key, (grid.get(key) ?? 0) + tokens);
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
 * Calendar windows for the preset "since" dates. Each preset includes the
 * current day/week/month:
 *
 * - Daily:   the last 30 calendar days including today (today - 29 days)
 * - Weekly:  the last 26 ISO weeks (Mon–Sun) including the current week
 *            (Monday of the current week - 25 weeks)
 * - Monthly: the last 12 calendar months including the current month
 *            (first day of the current month - 11 months)
 *
 * These match `generateDateRange`'s inclusive buckets, so the generated bucket
 * count stays 30 / 26 / 12 without an extra partial-leading group.
 */
export function computeSinceDate(
  granularity: Granularity,
  now: Date | string = new Date()
): string {
  let today: string;
  if (typeof now === 'string') {
    today = isValidIsoDate(now) ? now : getTodayLocalDate();
  } else {
    today = Number.isFinite(now.getTime()) ? getTodayLocalDate(now) : getTodayLocalDate();
  }

  if (granularity === 'daily') return addDays(today, -29);
  if (granularity === 'weekly') return addDays(getIsoWeekStart(today), -25 * 7);
  return addMonthsToMonthStart(getMonthStart(today), -11);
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
        modelBreakdowns: getEntryModelBreakdowns(e),
        modelsUsed: [...(e.modelsUsed ?? [])],
      };
    });
  }

  if (granularity === 'weekly') {
    const buckets = new Map<string, AggregatedEntry>();
    for (const e of sorted) {
      // Monday of the ISO week: identical to generateDateRange's weekly key.
      const key = getBucketKey(e.date!, 'weekly');
      const breakdowns = getEntryModelBreakdowns(e);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.totalTokens += e.totalTokens ?? 0;
        bucket.inputTokens += e.inputTokens ?? 0;
        bucket.outputTokens += e.outputTokens ?? 0;
        bucket.totalCost += e.totalCost ?? e.costUSD ?? 0;
        mergeModelBreakdowns(bucket.modelBreakdowns, breakdowns);
        for (const m of e.modelsUsed ?? []) if (!bucket.modelsUsed.includes(m)) bucket.modelsUsed.push(m);
      } else {
        buckets.set(key, {
          date: key,
          label: weekShortLabel(getIsoWeekKey(e.date!)),
          totalTokens: e.totalTokens ?? 0,
          inputTokens: e.inputTokens ?? 0,
          outputTokens: e.outputTokens ?? 0,
          totalCost: e.totalCost ?? e.costUSD ?? 0,
          modelBreakdowns: breakdowns,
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
    const breakdowns = getEntryModelBreakdowns(e);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.totalTokens += e.totalTokens ?? 0;
      bucket.inputTokens += e.inputTokens ?? 0;
      bucket.outputTokens += e.outputTokens ?? 0;
      bucket.totalCost += e.totalCost ?? e.costUSD ?? 0;
      mergeModelBreakdowns(bucket.modelBreakdowns, breakdowns);
      for (const m of e.modelsUsed ?? []) if (!bucket.modelsUsed.includes(m)) bucket.modelsUsed.push(m);
    } else {
      buckets.set(key, {
        date: key,
        label: monthShortLabel(getMonthKey(e.date!)),
        totalTokens: e.totalTokens ?? 0,
        inputTokens: e.inputTokens ?? 0,
        outputTokens: e.outputTokens ?? 0,
        totalCost: e.totalCost ?? e.costUSD ?? 0,
        modelBreakdowns: breakdowns,
        modelsUsed: [...(e.modelsUsed ?? [])],
      });
    }
  }
  return [...buckets.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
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

export interface StackedBarData {
  dates: string[];
  models: string[];
  series: Array<{ name: string; data: number[] }>;
  /**
   * How completely model-level token totals cover entry.totalTokens across the
   * supplied entries. Only the token metric depends on this; cost charts are
   * independent of token-field completeness.
   */
  tokensCoverage: ModelTokenCoverage;
}

export function buildStackedBarData(
  entries: DayEntry[],
  fullRange?: string[],
  metric: ChartMetric = 'tokens',
): StackedBarData {
  // Use the provided full date range (with gaps filled) or fall back to
  // dates that actually have data.
  const dates = fullRange ?? [...new Set(entries.map((e) => e.date).filter((d): d is string => !!d))].sort();
  const tokensCoverage = summarizeModelTokenCoverage(entries);

  // When no model has a reliable token total (neither kernel totalTokens nor
  // complete mutually exclusive components), hide the token chart instead of
  // drawing an incomplete subtotal as if it were the full total.
  if (metric === 'tokens' && tokensCoverage.status === 'unavailable') {
    return { dates, models: [], series: [], tokensCoverage };
  }

  const modelSet = new Set<string>();
  const grid = new Map<string, Map<string, number>>();

  for (const entry of entries) {
    const breakdowns = getEntryModelBreakdowns(entry);
    for (const mb of breakdowns) {
      let amount: number;
      if (metric === 'cost') {
        amount = typeof mb.cost === 'number' && Number.isFinite(mb.cost) ? mb.cost : 0;
      } else {
        const resolved = resolveModelTokens(mb);
        if (resolved.tokens === null) continue;
        amount = resolved.tokens;
      }
      modelSet.add(mb.modelName);
      const key = `${entry.date}|${mb.modelName}`;
      const existing = grid.get(key) ?? new Map();
      existing.set(metric, (existing.get(metric) ?? 0) + amount);
      grid.set(key, existing);
    }
  }

  const models = [...modelSet].sort();

  if (models.length === 0) {
    return { dates, models: [], series: [], tokensCoverage };
  }

  const series = models.map((model) => ({
    name: model,
    data: dates.map((d) => grid.get(`${d}|${model}`)?.get(metric) ?? 0),
  }));

  return { dates, models, series, tokensCoverage };
}
