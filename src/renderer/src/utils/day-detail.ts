import type { DayEntry, ModelBreakdown, ModelEntry } from '@shared/report-types';
import {
  resolveModelTokens,
  summarizeModelTokenCoverage,
  type ModelTokenCoverage,
} from './model-usage';
import { summarizeEntryMissingPricing } from './report-warnings';

/** A numeric field from the CLI output. `present` separates a real 0 from a missing value. */
export interface NumericField {
  present: boolean;
  value: number;
}

export type CacheHitStatus = 'available' | 'noPromptTokens' | 'missingFields';

export interface CacheHitRate {
  value: number | null;
  status: CacheHitStatus;
}

export interface ModelDetailRow {
  modelName: string;
  totalTokens: NumericField;
  inputTokens: NumericField;
  outputTokens: NumericField;
  cacheReadTokens: NumericField;
  cacheCreationTokens: NumericField;
  cost: NumericField;
  /** True when the CLI flagged this model as missing pricing data. */
  missingPricing?: boolean;
}

export interface DayDetail {
  date: string;
  hasRecord: boolean;
  totalTokens: NumericField;
  inputTokens: NumericField;
  outputTokens: NumericField;
  cacheReadTokens: NumericField;
  cacheCreationTokens: NumericField;
  cost: NumericField;
  cacheHitRate: CacheHitRate;
  models: ModelDetailRow[];
  /** Completeness of model-level token totals relative to the day total. */
  modelTokenCoverage: ModelTokenCoverage;
  /** True when any model on this day lacks pricing data. */
  hasMissingPricing: boolean;
  /** Deduplicated model names without pricing data. */
  unpricedModels: string[];
}

export interface MonthDetail {
  monthStart: string;
  monthEnd: string;
  hasRecord: boolean;
  totalTokens: NumericField;
  inputTokens: NumericField;
  outputTokens: NumericField;
  cacheReadTokens: NumericField;
  cacheCreationTokens: NumericField;
  cost: NumericField;
  cacheHitRate: CacheHitRate;
  activeDays: number;
  /** Days with recorded usage, newest first. */
  days: DayDetail[];
  /** True when any model in the month lacks pricing data. */
  hasMissingPricing: boolean;
  /** Deduplicated model names without pricing data. */
  unpricedModels: string[];
}

interface ModelAccumulator {
  totalTokens: NumericField[];
  inputTokens: NumericField[];
  outputTokens: NumericField[];
  cacheReadTokens: NumericField[];
  cacheCreationTokens: NumericField[];
  cost: NumericField[];
  missingPricing: boolean;
}

function zeroField(): NumericField {
  return { present: true, value: 0 };
}

function missingField(): NumericField {
  return { present: false, value: 0 };
}

function toField(value: unknown): NumericField {
  return typeof value === 'number' && Number.isFinite(value)
    ? { present: true, value }
    : { present: false, value: 0 };
}

/** Cost may live in `totalCost` (unified) or `costUSD` (Codex). */
function entryCost(entry: DayEntry): NumericField {
  const totalCost =
    typeof entry.totalCost === 'number' && Number.isFinite(entry.totalCost)
      ? entry.totalCost
      : null;
  const costUSD =
    typeof entry.costUSD === 'number' && Number.isFinite(entry.costUSD)
      ? entry.costUSD
      : null;

  if (totalCost !== null) {
    // Match the existing chart aggregation: a missing/zero totalCost falls
    // back to costUSD when that field carries a value.
    if (totalCost === 0 && costUSD !== null && costUSD !== 0) {
      return { present: true, value: costUSD };
    }
    return { present: true, value: totalCost };
  }
  if (costUSD !== null) return { present: true, value: costUSD };
  return { present: false, value: 0 };
}

/**
 * Sum fields across rows. No rows means a confirmed zero; if any row is
 * missing the field, the aggregate is marked missing instead of undercounting.
 */
function sumFields(fields: NumericField[]): NumericField {
  if (fields.length === 0) return zeroField();
  let total = 0;
  for (const field of fields) {
    if (!field.present) return missingField();
    total += field.value;
  }
  return { present: true, value: total };
}

function computeCacheHitRate(
  input: NumericField,
  cacheRead: NumericField,
  cacheWrite: NumericField
): CacheHitRate {
  if (!input.present || !cacheRead.present || !cacheWrite.present) {
    return { value: null, status: 'missingFields' };
  }
  const promptTokens = input.value + cacheRead.value + cacheWrite.value;
  if (promptTokens <= 0) return { value: null, status: 'noPromptTokens' };
  return { value: (cacheRead.value / promptTokens) * 100, status: 'available' };
}

function resolvedTotalField(model: {
  totalTokens?: unknown;
  inputTokens?: unknown;
  outputTokens?: unknown;
  cacheReadTokens?: unknown;
  cacheCreationTokens?: unknown;
}): NumericField {
  const resolution = resolveModelTokens(model);
  return resolution.complete && resolution.tokens !== null
    ? { present: true, value: resolution.tokens }
    : missingField();
}

interface RawModelUsage {
  modelName: string;
  totalTokens: NumericField;
  inputTokens: NumericField;
  outputTokens: NumericField;
  cacheReadTokens: NumericField;
  cacheCreationTokens: NumericField;
  cost: NumericField;
  missingPricing: boolean;
}

function modelsForEntry(entry: DayEntry): RawModelUsage[] {
  // Prefer the raw Codex-style `models` map when present so optional fields
  // keep their missing/present distinction. The token total resolution still
  // applies the same helper used by charts (including `totalTokens`).
  if (entry.models && typeof entry.models === 'object' && Object.keys(entry.models).length > 0) {
    return Object.entries(entry.models).map(([modelName, raw]) => {
      const model = (raw ?? {}) as Partial<ModelEntry> & Record<string, unknown>;
      const cost = toField(model.cost);
      const costField = cost.present ? cost : toField(model.costUSD);
      return {
        modelName,
        totalTokens: resolvedTotalField(model),
        inputTokens: toField(model.inputTokens),
        outputTokens: toField(model.outputTokens),
        cacheReadTokens: toField(model.cacheReadTokens),
        cacheCreationTokens: toField(model.cacheCreationTokens),
        cost: costField,
        missingPricing: model.missingPricing === true,
      };
    });
  }

  // Read the raw breakdown rows so missing cost/cache fields are not turned
  // into zeros before this detail view inspects them.
  const breakdowns: ModelBreakdown[] = Array.isArray(entry.modelBreakdowns)
    ? entry.modelBreakdowns
    : [];
  return breakdowns.map((model) => ({
    modelName: model.modelName,
    totalTokens: resolvedTotalField(model),
    inputTokens: toField(model.inputTokens),
    outputTokens: toField(model.outputTokens),
    cacheReadTokens: toField(model.cacheReadTokens),
    cacheCreationTokens: toField(model.cacheCreationTokens),
    cost: toField(model.cost),
    missingPricing: model.missingPricing === true,
  }));
}

function buildModelRows(entries: DayEntry[]): ModelDetailRow[] {
  const byModel = new Map<string, ModelAccumulator>();

  const accumulatorFor = (modelName: string): ModelAccumulator => {
    let acc = byModel.get(modelName);
    if (!acc) {
      acc = {
        totalTokens: [],
        inputTokens: [],
        outputTokens: [],
        cacheReadTokens: [],
        cacheCreationTokens: [],
        cost: [],
        missingPricing: false,
      };
      byModel.set(modelName, acc);
    }
    return acc;
  };

  for (const entry of entries) {
    for (const model of modelsForEntry(entry)) {
      const acc = accumulatorFor(model.modelName);
      acc.totalTokens.push(model.totalTokens);
      acc.inputTokens.push(model.inputTokens);
      acc.outputTokens.push(model.outputTokens);
      acc.cacheReadTokens.push(model.cacheReadTokens);
      acc.cacheCreationTokens.push(model.cacheCreationTokens);
      acc.cost.push(model.cost);
      if (model.missingPricing) acc.missingPricing = true;
    }
  }

  const rows: ModelDetailRow[] = [...byModel.entries()].map(([modelName, acc]) => ({
    modelName,
    totalTokens: sumFields(acc.totalTokens),
    inputTokens: sumFields(acc.inputTokens),
    outputTokens: sumFields(acc.outputTokens),
    cacheReadTokens: sumFields(acc.cacheReadTokens),
    cacheCreationTokens: sumFields(acc.cacheCreationTokens),
    cost: sumFields(acc.cost),
    ...(acc.missingPricing ? { missingPricing: true } : {}),
  }));

  const seen = new Set(rows.map((row) => row.modelName));
  for (const entry of entries) {
    for (const modelName of entry.modelsUsed ?? []) {
      if (!modelName || seen.has(modelName)) continue;
      seen.add(modelName);
      // The model was reported as used but has no breakdown row: keep the
      // name visible while leaving every metric explicitly missing.
      rows.push({
        modelName,
        totalTokens: missingField(),
        inputTokens: missingField(),
        outputTokens: missingField(),
        cacheReadTokens: missingField(),
        cacheCreationTokens: missingField(),
        cost: missingField(),
      });
    }
  }

  return rows;
}

/**
 * Build the reusable per-day detail. Pass only the entries for `date`.
 * An empty entry list means the query succeeded with no records: all fields
 * are confirmed zeros rather than missing values.
 */
export function buildDayDetail(date: string, entries: DayEntry[]): DayDetail {
  const modelTokenCoverage = summarizeModelTokenCoverage(entries);
  const pricing = summarizeEntryMissingPricing(entries);
  if (entries.length === 0) {
    const inputTokens = zeroField();
    const cacheReadTokens = zeroField();
    const cacheCreationTokens = zeroField();
    return {
      date,
      hasRecord: false,
      totalTokens: zeroField(),
      inputTokens,
      outputTokens: zeroField(),
      cacheReadTokens,
      cacheCreationTokens,
      cost: zeroField(),
      cacheHitRate: computeCacheHitRate(inputTokens, cacheReadTokens, cacheCreationTokens),
      models: [],
      modelTokenCoverage,
      hasMissingPricing: false,
      unpricedModels: [],
    };
  }

  const totalTokens = sumFields(entries.map((entry) => toField(entry.totalTokens)));
  const inputTokens = sumFields(entries.map((entry) => toField(entry.inputTokens)));
  const outputTokens = sumFields(entries.map((entry) => toField(entry.outputTokens)));
  const cacheReadTokens = sumFields(entries.map((entry) => toField(entry.cacheReadTokens)));
  const cacheCreationTokens = sumFields(
    entries.map((entry) => toField(entry.cacheCreationTokens))
  );
  const cost = sumFields(entries.map(entryCost));

  return {
    date,
    hasRecord: true,
    totalTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    cost,
    cacheHitRate: computeCacheHitRate(inputTokens, cacheReadTokens, cacheCreationTokens),
    models: buildModelRows(entries),
    modelTokenCoverage,
    hasMissingPricing: pricing.hasMissingPricing,
    unpricedModels: pricing.unpricedModels,
  };
}

/** Build month-to-date totals plus per-day details for the given range. */
export function buildMonthDetail(
  monthStart: string,
  monthEnd: string,
  entries: DayEntry[]
): MonthDetail {
  const inRange = entries.filter(
    (entry) => !!entry.date && entry.date >= monthStart && entry.date <= monthEnd
  );

  const byDate = new Map<string, DayEntry[]>();
  for (const entry of inRange) {
    const date = entry.date as string;
    const list = byDate.get(date) ?? [];
    list.push(entry);
    byDate.set(date, list);
  }

  const days = [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, dayEntries]) => buildDayDetail(date, dayEntries));

  const totalTokens = sumFields(inRange.map((entry) => toField(entry.totalTokens)));
  const inputTokens = sumFields(inRange.map((entry) => toField(entry.inputTokens)));
  const outputTokens = sumFields(inRange.map((entry) => toField(entry.outputTokens)));
  const cacheReadTokens = sumFields(inRange.map((entry) => toField(entry.cacheReadTokens)));
  const cacheCreationTokens = sumFields(
    inRange.map((entry) => toField(entry.cacheCreationTokens))
  );
  const cost = sumFields(inRange.map(entryCost));
  const pricing = summarizeEntryMissingPricing(inRange);

  return {
    monthStart,
    monthEnd,
    hasRecord: inRange.length > 0,
    totalTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    cost,
    cacheHitRate: computeCacheHitRate(inputTokens, cacheReadTokens, cacheCreationTokens),
    activeDays: byDate.size,
    days,
    hasMissingPricing: pricing.hasMissingPricing,
    unpricedModels: pricing.unpricedModels,
  };
}

export function formatFieldValue(
  field: NumericField,
  formatter: (value: number) => string,
  missing: string
): string {
  return field.present ? formatter(field.value) : missing;
}

export function formatCacheHitRate(rate: CacheHitRate, missing: string): string {
  return rate.value === null ? missing : `${rate.value.toFixed(1)}%`;
}

/** Full-precision cost for titles/aria labels (display cards round for layout). */
export function formatExactCost(value: number): string {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 8,
  })}`;
}
