import type { ModelBreakdown, ModelEntry } from '@shared/report-types';
import type { Translator } from '@shared/i18n';

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Tolerance used when comparing integer token sums (no floating-point drift expected). */
const TOKEN_EPSILON = 1e-6;

export interface ModelTokenInput {
  inputTokens?: unknown;
  outputTokens?: unknown;
  cacheReadTokens?: unknown;
  cacheCreationTokens?: unknown;
  totalTokens?: unknown;
  /** Adapters include reasoning inside outputTokens; resolution never adds it again. */
  reasoningOutputTokens?: unknown;
}

export type ModelTokenSource = 'total' | 'components' | 'partial' | 'unavailable';

export interface ModelTokenResolution {
  /** Best known token total, or null when no token fields are available. */
  tokens: number | null;
  /**
   * True only when `tokens` is the kernel total or a complete sum of mutually
   * exclusive fields (input + output + cache read + cache creation).
   * `reasoningOutputTokens` is intentionally never added: adapters include it
   * inside `outputTokens`.
   */
  complete: boolean;
  source: ModelTokenSource;
}

/**
 * Resolve the token total for a single model row.
 *
 * 1. Prefer a finite kernel-provided `totalTokens` (Codex `models`, or any
 *    adapter that emits `modelBreakdowns[].totalTokens`).
 * 2. Otherwise only sum explicit, mutually exclusive components when all four
 *    cache/input/output fields are finite numbers. A missing cache field is
 *    NOT treated as zero: the resolution stays incomplete so callers can show
 *    coverage instead of silently undercounting.
 * 3. When only input/output are available, return them as a marked partial
 *    subtotal (plus any explicit cache fields that are present).
 */
export function resolveModelTokens(model: ModelTokenInput): ModelTokenResolution {
  if (isFiniteNumber(model.totalTokens)) {
    return { tokens: model.totalTokens, complete: true, source: 'total' };
  }

  const input = isFiniteNumber(model.inputTokens) ? model.inputTokens : null;
  const output = isFiniteNumber(model.outputTokens) ? model.outputTokens : null;
  const cacheRead = isFiniteNumber(model.cacheReadTokens) ? model.cacheReadTokens : null;
  const cacheCreation = isFiniteNumber(model.cacheCreationTokens)
    ? model.cacheCreationTokens
    : null;

  if (input !== null && output !== null && cacheRead !== null && cacheCreation !== null) {
    return {
      tokens: input + output + cacheRead + cacheCreation,
      complete: true,
      source: 'components',
    };
  }

  if (input !== null && output !== null) {
    return {
      tokens: input + output + (cacheRead ?? 0) + (cacheCreation ?? 0),
      complete: false,
      source: 'partial',
    };
  }

  return { tokens: null, complete: false, source: 'unavailable' };
}

/** Convenience alias for resolving a normalized model breakdown row. */
export function getModelBreakdownTokens(model: ModelBreakdown): ModelTokenResolution {
  return resolveModelTokens(model);
}

export function cloneModelBreakdown(mb: ModelBreakdown): ModelBreakdown {
  const copy: ModelBreakdown = {
    ...mb,
    inputTokens: isFiniteNumber(mb.inputTokens) ? mb.inputTokens : 0,
    outputTokens: isFiniteNumber(mb.outputTokens) ? mb.outputTokens : 0,
    cost: isFiniteNumber(mb.cost) ? mb.cost : 0,
  };

  if (isFiniteNumber(mb.totalTokens)) copy.totalTokens = mb.totalTokens;
  else delete copy.totalTokens;

  if (isFiniteNumber(mb.cacheCreationTokens)) {
    copy.cacheCreationTokens = mb.cacheCreationTokens;
  } else {
    delete copy.cacheCreationTokens;
  }

  if (isFiniteNumber(mb.cacheReadTokens)) copy.cacheReadTokens = mb.cacheReadTokens;
  else delete copy.cacheReadTokens;

  if (isFiniteNumber(mb.reasoningOutputTokens)) {
    copy.reasoningOutputTokens = mb.reasoningOutputTokens;
  } else {
    delete copy.reasoningOutputTokens;
  }

  if (typeof mb.missingPricing === 'boolean') copy.missingPricing = mb.missingPricing;
  else delete copy.missingPricing;

  if (typeof mb.isFallback === 'boolean') copy.isFallback = mb.isFallback;
  else delete copy.isFallback;

  return copy;
}

export interface ModelBreakdownSource {
  modelBreakdowns?: ModelBreakdown[];
  models?: Record<string, ModelEntry>;
}

/**
 * Convert a Codex-style `models` object into the unified `modelBreakdowns`
 * array, preserving `totalTokens` and `missingPricing`. Existing unified
 * breakdowns are cloned (never returned by reference) and their optional
 * fields are validated so missing cache fields stay distinguishable from 0.
 */
export function normalizeModelBreakdowns(entry: ModelBreakdownSource): ModelBreakdown[] {
  if (entry.modelBreakdowns && entry.modelBreakdowns.length > 0) {
    return entry.modelBreakdowns.map(cloneModelBreakdown);
  }

  if (entry.models && typeof entry.models === 'object') {
    return Object.entries(entry.models).map(([modelName, raw]) => {
      const model = (raw ?? {}) as Partial<ModelEntry>;
      const cost = isFiniteNumber(model.cost)
        ? model.cost
        : isFiniteNumber(model.costUSD)
          ? model.costUSD
          : 0;

      const breakdown: ModelBreakdown = {
        modelName,
        inputTokens: isFiniteNumber(model.inputTokens) ? model.inputTokens : 0,
        outputTokens: isFiniteNumber(model.outputTokens) ? model.outputTokens : 0,
        cost,
      };

      if (isFiniteNumber(model.totalTokens)) breakdown.totalTokens = model.totalTokens;
      if (isFiniteNumber(model.cacheCreationTokens)) {
        breakdown.cacheCreationTokens = model.cacheCreationTokens;
      }
      if (isFiniteNumber(model.cacheReadTokens)) {
        breakdown.cacheReadTokens = model.cacheReadTokens;
      }
      if (isFiniteNumber(model.reasoningOutputTokens)) {
        breakdown.reasoningOutputTokens = model.reasoningOutputTokens;
      }
      if (typeof model.missingPricing === 'boolean') {
        breakdown.missingPricing = model.missingPricing;
      }
      if (typeof model.isFallback === 'boolean') breakdown.isFallback = model.isFallback;

      return breakdown;
    });
  }

  return [];
}

/** Return cloned, normalized breakdowns for an entry (supports raw Codex rows). */
export function getEntryModelBreakdowns(entry: ModelBreakdownSource): ModelBreakdown[] {
  return normalizeModelBreakdowns(entry);
}

function mergeOptionalNumbers(
  a: number | undefined,
  b: number | undefined
): number | undefined {
  return isFiniteNumber(a) && isFiniteNumber(b) ? a + b : undefined;
}

/**
 * Merge two rows for the same model. Optional fields only stay defined when
 * both sides provide them, so missing data is never fabricated as zero.
 */
export function mergeModelBreakdownValues(
  existing: ModelBreakdown,
  incoming: ModelBreakdown
): ModelBreakdown {
  const existingResolution = resolveModelTokens(existing);
  const incomingResolution = resolveModelTokens(incoming);

  const merged: ModelBreakdown = {
    ...existing,
    modelName: existing.modelName,
    inputTokens: existing.inputTokens + incoming.inputTokens,
    outputTokens: existing.outputTokens + incoming.outputTokens,
    cost: existing.cost + incoming.cost,
  };

  const cacheCreation = mergeOptionalNumbers(
    existing.cacheCreationTokens,
    incoming.cacheCreationTokens
  );
  if (cacheCreation !== undefined) merged.cacheCreationTokens = cacheCreation;
  else delete merged.cacheCreationTokens;

  const cacheRead = mergeOptionalNumbers(existing.cacheReadTokens, incoming.cacheReadTokens);
  if (cacheRead !== undefined) merged.cacheReadTokens = cacheRead;
  else delete merged.cacheReadTokens;

  const reasoning = mergeOptionalNumbers(
    existing.reasoningOutputTokens,
    incoming.reasoningOutputTokens
  );
  if (reasoning !== undefined) merged.reasoningOutputTokens = reasoning;
  else delete merged.reasoningOutputTokens;

  if (
    existingResolution.complete &&
    existingResolution.tokens !== null &&
    incomingResolution.complete &&
    incomingResolution.tokens !== null
  ) {
    merged.totalTokens = existingResolution.tokens + incomingResolution.tokens;
  } else {
    delete merged.totalTokens;
  }

  if (existing.missingPricing === true || incoming.missingPricing === true) {
    merged.missingPricing = true;
  } else if (existing.missingPricing === false && incoming.missingPricing === false) {
    merged.missingPricing = false;
  } else {
    delete merged.missingPricing;
  }

  if (existing.isFallback === true || incoming.isFallback === true) {
    merged.isFallback = true;
  } else if (existing.isFallback === false && incoming.isFallback === false) {
    merged.isFallback = false;
  } else {
    delete merged.isFallback;
  }

  return merged;
}

/** Merge `source` rows into `target` by model name (mutates `target`). */
export function mergeModelBreakdowns(target: ModelBreakdown[], source: ModelBreakdown[]): void {
  for (const src of source) {
    const index = target.findIndex((item) => item.modelName === src.modelName);
    if (index >= 0) {
      target[index] = mergeModelBreakdownValues(target[index], src);
    } else {
      target.push(cloneModelBreakdown(src));
    }
  }
}

export interface ModelCoverageEntry extends ModelBreakdownSource {
  date?: string;
  totalTokens?: number;
}

export type ModelTokenCoverageStatus = 'complete' | 'partial' | 'unavailable';

export interface ModelTokenCoverage {
  status: ModelTokenCoverageStatus;
  /** Sum of resolved model token totals used by the chart/table. */
  modelTokens: number;
  /** Sum of finite entry.totalTokens values, or null when none are recorded. */
  totalTokens: number | null;
  /** modelTokens / totalTokens when verifiable; null when unverifiable. */
  ratio: number | null;
  /** Dates where breakdowns do not fully account for entry.totalTokens. */
  incompleteDates: string[];
  incompleteEntryCount: number;
  /** Model names whose token total is a partial subtotal (missing cache fields). */
  partialModels: string[];
  entriesWithoutTotalTokens: number;
}

/**
 * Compare model-level token totals against entry totals for a set of entries.
 * Works for raw daily entries, kernel weekly/monthly entries and aggregated
 * dashboard buckets because merged breakdowns carry merged totals.
 */
export function summarizeModelTokenCoverage(
  entries: readonly ModelCoverageEntry[]
): ModelTokenCoverage {
  let modelTokens = 0;
  let totalTokensSum = 0;
  let knownTotalEntries = 0;
  let entriesWithoutTotalTokens = 0;
  let incompleteEntryCount = 0;
  const incompleteDates = new Set<string>();
  const partialModels = new Set<string>();
  let hasReliableModels = false;

  for (const entry of entries) {
    const breakdowns = getEntryModelBreakdowns(entry);
    let entryModelTokens = 0;
    let entryHasIncompleteModel = false;

    for (const mb of breakdowns) {
      const resolution = resolveModelTokens(mb);
      if (resolution.source === 'total' || resolution.source === 'components') {
        hasReliableModels = true;
      }
      if (resolution.tokens !== null) entryModelTokens += resolution.tokens;
      if (!resolution.complete) {
        entryHasIncompleteModel = true;
        partialModels.add(mb.modelName);
      }
    }

    modelTokens += entryModelTokens;

    const entryTotal = isFiniteNumber(entry.totalTokens) ? entry.totalTokens : null;
    let entryIncomplete = entryHasIncompleteModel;

    if (entryTotal !== null) {
      knownTotalEntries += 1;
      totalTokensSum += entryTotal;
      if (Math.abs(entryModelTokens - entryTotal) > TOKEN_EPSILON) {
        entryIncomplete = true;
      }
    } else {
      entriesWithoutTotalTokens += 1;
    }

    if (entryIncomplete) {
      incompleteEntryCount += 1;
      if (entry.date) incompleteDates.add(entry.date);
    }
  }

  const totalTokens = knownTotalEntries > 0 ? totalTokensSum : null;
  let ratio: number | null = null;
  if (totalTokens !== null) {
    if (totalTokens > 0) {
      ratio = modelTokens / totalTokens;
    } else if (modelTokens === 0) {
      ratio = 1;
    }
  }

  let status: ModelTokenCoverageStatus;
  if (!hasReliableModels) {
    status = 'unavailable';
  } else if (
    incompleteEntryCount > 0 ||
    partialModels.size > 0 ||
    entriesWithoutTotalTokens > 0
  ) {
    status = 'partial';
  } else {
    status = 'complete';
  }

  return {
    status,
    modelTokens,
    totalTokens,
    ratio,
    incompleteDates: [...incompleteDates],
    incompleteEntryCount,
    partialModels: [...partialModels].sort(),
    entriesWithoutTotalTokens,
  };
}

export function formatCoveragePercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return '—';
  const clamped = Math.max(0, ratio);
  let pct = Math.round(clamped * 10000) / 100;
  if (clamped < 1 && pct >= 100) pct = 99.99;
  return `${pct}%`;
}

/**
 * Human-readable coverage warning shared by the bar chart and day detail.
 * Returns null when model breakdowns fully cover the recorded totals.
 */
export function describeModelTokenCoverage(
  coverage: ModelTokenCoverage,
  t: Translator
): string | null {
  if (coverage.status === 'complete') return null;
  if (coverage.status === 'unavailable') return t('modelCoverage.unavailable');

  const parts: string[] = [];
  if (coverage.ratio !== null) {
    const percent = formatCoveragePercent(coverage.ratio);
    parts.push(
      coverage.ratio > 1 + TOKEN_EPSILON
        ? t('modelCoverage.exceeds', { percent })
        : t('modelCoverage.partial', { percent })
    );
  } else if (coverage.totalTokens === 0 && coverage.modelTokens > 0) {
    parts.push(t('modelCoverage.exceedsZero'));
  } else {
    parts.push(t('modelCoverage.unknown'));
  }
  if (coverage.partialModels.length > 0) {
    parts.push(t('modelCoverage.missingFields'));
  }
  if (coverage.entriesWithoutTotalTokens > 0) {
    parts.push(t('modelCoverage.missingEntryTotals'));
  }
  return parts.join(' ');
}
