import type { Language, ReportCapabilities, ReportPeriod } from './types';

export const APP_NAME = 'ccusage Desktop';
export const APP_ID = 'com.ccusage.desktop';
export const ALL_AGENTS = 'all';
export const DEFAULT_CONFIG = {
  theme: 'system' as const,
  language: 'en' as Language,
  autoCheckUpdates: true,
  closeToTray: true,
  launchOnStartup: false,
  defaultAgent: 'codex'
};

export const AVAILABLE_AGENTS = [
  'codex',
  'claude',
  'opencode',
  'pi',
  'amp',
  'codebuff',
  'copilot',
  'droid',
  'gemini',
  'goose',
  'hermes',
  'kilo',
  'kimi',
  'openclaw',
  'qwen',
  'antigravity',
  'grok',
  'zcode',
  'cline',
  'dsh'
] as const;

export const REPORT_PERIODS = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'session', label: 'Session' },
  { value: 'blocks', label: 'Blocks' }
] as const;

export const REPORT_PERIOD_VALUES: readonly ReportPeriod[] = REPORT_PERIODS.map(
  (period) => period.value
);

/**
 * Conservative period set used only when CLI help cannot be parsed. `blocks`
 * is omitted because only some adapters expose it; callers should hide
 * unconfirmed filters such as `--project`.
 */
export const FALLBACK_REPORT_PERIODS: readonly ReportPeriod[] = [
  'daily',
  'weekly',
  'monthly',
  'session'
];

export function isReportPeriod(value: unknown): value is ReportPeriod {
  return (
    typeof value === 'string' && (REPORT_PERIOD_VALUES as readonly string[]).includes(value)
  );
}

export function createFallbackReportCapabilities(
  agent: string | undefined,
  requestedPeriod?: ReportPeriod
): ReportCapabilities {
  const periodSupported =
    requestedPeriod === undefined ||
    (FALLBACK_REPORT_PERIODS as readonly string[]).includes(requestedPeriod);
  const period: ReportPeriod =
    requestedPeriod && periodSupported ? requestedPeriod : 'daily';
  return {
    agent,
    periods: [...FALLBACK_REPORT_PERIODS],
    period,
    periodSupported,
    options: {
      json: true,
      since: true,
      until: true,
      project: false,
      byAgent: false,
      flags: ['json', 'since', 'until']
    },
    resolved: false
  };
}
