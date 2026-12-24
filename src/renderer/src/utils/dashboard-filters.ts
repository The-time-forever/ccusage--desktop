import { ALL_AGENTS } from '@shared/constants';
import {
  isValidIsoDate,
  resolveDateRange,
  type ChartMetric,
  type Granularity,
  type RangePreset,
} from './date-range';

export type ChartView = 'trend' | 'model';

export interface DashboardFilters {
  agent: string;
  rangePreset: RangePreset;
  customSince: string;
  customUntil: string;
  granularity: Granularity;
  metric: ChartMetric;
  chartView: ChartView;
}

export const DASHBOARD_FILTERS_STORAGE_KEY = 'ccusage.dashboard.filters.v1';

const RANGE_PRESETS: readonly RangePreset[] = [
  'last7',
  'last30',
  'thisMonth',
  'thisYear',
  'custom',
];
const GRANULARITIES: readonly Granularity[] = ['daily', 'weekly', 'monthly'];
const METRICS: readonly ChartMetric[] = ['tokens', 'cost'];
const CHART_VIEWS: readonly ChartView[] = ['trend', 'model'];

function isRangePreset(value: string): value is RangePreset {
  return (RANGE_PRESETS as readonly string[]).includes(value);
}

function isGranularity(value: string): value is Granularity {
  return (GRANULARITIES as readonly string[]).includes(value);
}

function isMetric(value: string): value is ChartMetric {
  return (METRICS as readonly string[]).includes(value);
}

function isChartView(value: string): value is ChartView {
  return (CHART_VIEWS as readonly string[]).includes(value);
}

function isNonEmpty(value: string): value is string {
  return value.length > 0;
}

function isIsoDateInput(value: string): value is string {
  return isValidIsoDate(value);
}

function pickValid<T extends string>(
  candidates: Array<string | null | undefined>,
  isValid: (value: string) => value is T,
  fallback: T
): T {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && isValid(candidate)) return candidate;
  }
  return fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Read the last dashboard filter snapshot from sessionStorage (best effort). */
export function readStoredDashboardFilters(): Record<string, unknown> {
  try {
    if (typeof sessionStorage === 'undefined') return {};
    const raw = sessionStorage.getItem(DASHBOARD_FILTERS_STORAGE_KEY);
    if (!raw) return {};
    return asRecord(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function persistDashboardFilters(filters: DashboardFilters): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(DASHBOARD_FILTERS_STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // Storage can be unavailable in restricted contexts; URL state still works.
  }
}

export function createDefaultDashboardFilters(
  today: string,
  defaultAgent?: string
): DashboardFilters {
  const range = resolveDateRange('last30', today);
  return {
    agent: defaultAgent || ALL_AGENTS,
    rangePreset: 'last30',
    customSince: range.from,
    customUntil: range.to,
    granularity: 'daily',
    metric: 'tokens',
    chartView: 'trend',
  };
}

/**
 * Resolve initial dashboard filters with priority:
 * URL query params > sessionStorage snapshot > defaults.
 */
export function parseDashboardFilters(
  url: URLSearchParams,
  storedInput: unknown,
  today: string,
  defaultAgent?: string
): DashboardFilters {
  const stored = asRecord(storedInput);
  const defaults = createDefaultDashboardFilters(today, defaultAgent);
  const storedString = (key: keyof DashboardFilters): string | null => {
    const value = stored[key];
    return typeof value === 'string' ? value : null;
  };

  return {
    agent: pickValid(
      [url.get('agent'), storedString('agent')],
      isNonEmpty,
      defaults.agent
    ),
    rangePreset: pickValid(
      [url.get('range'), storedString('rangePreset')],
      isRangePreset,
      defaults.rangePreset
    ),
    customSince: pickValid(
      [url.get('since'), storedString('customSince')],
      isIsoDateInput,
      defaults.customSince
    ),
    customUntil: pickValid(
      [url.get('until'), storedString('customUntil')],
      isIsoDateInput,
      defaults.customUntil
    ),
    granularity: pickValid(
      [url.get('granularity'), storedString('granularity')],
      isGranularity,
      defaults.granularity
    ),
    metric: pickValid(
      [url.get('metric'), storedString('metric')],
      isMetric,
      defaults.metric
    ),
    chartView: pickValid(
      [url.get('view'), storedString('chartView')],
      isChartView,
      defaults.chartView
    ),
  };
}

/** Build the canonical dashboard URL query for the current filters. */
export function serializeDashboardFilters(filters: DashboardFilters): URLSearchParams {
  const params = new URLSearchParams();
  params.set('agent', filters.agent);
  params.set('range', filters.rangePreset);
  if (filters.rangePreset === 'custom') {
    if (filters.customSince) params.set('since', filters.customSince);
    if (filters.customUntil) params.set('until', filters.customUntil);
  }
  params.set('granularity', filters.granularity);
  params.set('metric', filters.metric);
  params.set('view', filters.chartView);
  return params;
}
