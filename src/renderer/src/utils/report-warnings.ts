/**
 * Pure helpers for non-fatal report warnings:
 * - successful CLI runs whose stderr lists skipped/unreadable inputs;
 * - model-level missing pricing data reported across totals/entries/models.
 *
 * These helpers never convert a warning into a failure: callers should keep
 * showing the successful result and surface the warning alongside it.
 */
import type {
  DayEntry,
  ReportJson,
  SummaryEntry,
} from '@shared/report-types';
import type { CliExecutionResult } from '@shared/types';

export interface MissingPricingSummary {
  hasMissingPricing: boolean;
  unpricedModels: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function createPricingCollector() {
  const modelNames = new Set<string>();
  let hasMissingPricing = false;

  const addModel = (value: unknown): void => {
    if (isNonEmptyString(value)) modelNames.add(value);
  };

  const addModelList = (value: unknown, markFlag: boolean): void => {
    if (!Array.isArray(value)) return;
    let added = false;
    for (const item of value) {
      if (isNonEmptyString(item)) {
        addModel(item);
        added = true;
      } else if (isRecord(item)) {
        const name = item.modelName ?? item.name;
        if (isNonEmptyString(name)) {
          addModel(name);
          added = true;
        }
      }
    }
    if (added && markFlag) hasMissingPricing = true;
  };

  const markMissing = (): void => {
    hasMissingPricing = true;
  };

  return {
    addModel,
    addModelList,
    markMissing,
    get hasMissingPricing(): boolean {
      return hasMissingPricing;
    },
    result(): MissingPricingSummary {
      return {
        hasMissingPricing: hasMissingPricing || modelNames.size > 0,
        unpricedModels: [...modelNames].sort(),
      };
    },
  };
}

/** Scan a single raw entry-like object (including nested `agents` rows) for missing pricing. */
function scanEntryObject(
  raw: unknown,
  seen: WeakSet<object>,
  collector: ReturnType<typeof createPricingCollector>
): void {
  if (!isRecord(raw) || seen.has(raw)) return;
  seen.add(raw);

  if (raw.missingPricing === true) {
    collector.markMissing();
    collector.addModelList(raw.unpricedModels, false);
    collector.addModelList(raw.modelsUsed, false);
    if (isRecord(raw.models)) {
      for (const name of Object.keys(raw.models)) collector.addModel(name);
    }
    if (Array.isArray(raw.modelBreakdowns)) {
      for (const mb of raw.modelBreakdowns) {
        if (isRecord(mb)) collector.addModel(mb.modelName);
      }
    }
  } else if (Array.isArray(raw.unpricedModels) && raw.unpricedModels.length > 0) {
    collector.addModelList(raw.unpricedModels, true);
  }

  if (Array.isArray(raw.modelBreakdowns)) {
    for (const mb of raw.modelBreakdowns) {
      if (!isRecord(mb)) continue;
      if (mb.missingPricing === true) {
        collector.markMissing();
        collector.addModel(mb.modelName);
      }
    }
  }

  if (isRecord(raw.models)) {
    for (const [name, model] of Object.entries(raw.models)) {
      if (isRecord(model) && model.missingPricing === true) {
        collector.markMissing();
        collector.addModel(name);
      }
    }
  }

  // Unified `--by-agent` output nests per-agent breakdowns under `agents`.
  if (Array.isArray(raw.agents)) {
    for (const agentEntry of raw.agents) {
      scanEntryObject(agentEntry, seen, collector);
    }
  }
}

/**
 * Summarize missing pricing information from parsed report entries.
 * Model names come from `models`, `modelBreakdowns`, `modelsUsed` and any
 * explicit `unpricedModels` arrays; an entry-level `missingPricing` flag alone
 * still marks the summary as incomplete even when no model name is available.
 */
export function summarizeEntryMissingPricing(
  entries: readonly DayEntry[]
): MissingPricingSummary {
  const collector = createPricingCollector();
  const seen = new WeakSet<object>();
  for (const entry of entries) {
    scanEntryObject(entry, seen, collector);
  }
  return collector.result();
}

/**
 * Summarize pricing diagnostics from the raw parsed JSON plus normalized
 * entries (covers `totals.unpricedModels`, top-level `unpricedModels`, entry /
 * modelBreakdowns / models `missingPricing: true`).
 */
export function summarizeReportMissingPricing(
  json: ReportJson,
  entries: readonly DayEntry[]
): MissingPricingSummary {
  const collector = createPricingCollector();
  const seen = new WeakSet<object>();

  if (isRecord(json)) {
    if (json.missingPricing === true) collector.markMissing();
    collector.addModelList(json.unpricedModels, true);

    if (isRecord(json.totals)) {
      const totals = json.totals as SummaryEntry & Record<string, unknown>;
      if (totals.missingPricing === true) collector.markMissing();
      collector.addModelList(totals.unpricedModels, true);
    }
  }

  for (const entry of entries) {
    scanEntryObject(entry, seen, collector);
  }

  return collector.result();
}

export function mergeMissingPricingSummaries(
  ...summaries: ReadonlyArray<MissingPricingSummary | null | undefined>
): MissingPricingSummary {
  const names = new Set<string>();
  let hasMissingPricing = false;
  for (const summary of summaries) {
    if (!summary) continue;
    if (summary.hasMissingPricing) hasMissingPricing = true;
    for (const name of summary.unpricedModels) names.add(name);
  }
  return {
    hasMissingPricing: hasMissingPricing || names.size > 0,
    unpricedModels: [...names].sort(),
  };
}

/** Structural subset of a parsed report used for the CLI-level pricing fields. */
export interface ParsedMissingPricing {
  hasMissingPricing: boolean;
  unpricedModels: readonly string[];
}

/** Extract the pricing summary carried directly by a parsed report. */
export function missingPricingFromParsed(
  parsed: ParsedMissingPricing | null | undefined
): MissingPricingSummary {
  if (!parsed) return { hasMissingPricing: false, unpricedModels: [] };
  const names = new Set<string>();
  for (const name of parsed.unpricedModels) {
    if (isNonEmptyString(name)) names.add(name);
  }
  return {
    hasMissingPricing: parsed.hasMissingPricing || names.size > 0,
    unpricedModels: [...names].sort(),
  };
}

/**
 * Extract raw stderr diagnostics from successful CLI results. Failed results
 * are handled by the error state instead and intentionally return no warning.
 * Identical diagnostics across queries (e.g. combined summary/trend) are
 * deduplicated while preserving the original CLI text.
 */
export function collectPartialInputWarnings(
  results: ReadonlyArray<CliExecutionResult | null | undefined>
): string[] {
  const seen = new Set<string>();
  const warnings: string[] = [];
  for (const result of results) {
    if (!result || result.success !== true) continue;
    if (typeof result.stderr !== 'string') continue;
    const key = result.stderr.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    warnings.push(result.stderr);
  }
  return warnings;
}
