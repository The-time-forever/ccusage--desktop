import type { ReportCapabilities, ReportOptions, ReportPeriod } from './types';
import { ALL_AGENTS } from './constants';

/**
 * Capability discovery has three distinct states:
 * - `pending`: the matching capability request has not resolved yet.
 * - `resolved`: the CLI help output was parsed successfully.
 * - `fallback`: help parsing failed and conservative defaults are in use. This
 *   is still a usable capability set (Generate must stay enabled) and is only
 *   surfaced as a warning in the UI.
 */
export type ReportCapabilitiesStatus = 'pending' | 'resolved' | 'fallback';

export function getReportCapabilitiesStatus(
  capabilities: ReportCapabilities | null | undefined
): ReportCapabilitiesStatus {
  if (!capabilities) return 'pending';
  return capabilities.resolved ? 'resolved' : 'fallback';
}

/**
 * Sanitize report options against a command's discovered capabilities and
 * build the CLI argument vector. Shared by the main process (actual execution)
 * and the renderer (command preview, URL state, tabs, exports) so both sides
 * always agree on which flags are sent.
 */
export function buildReportArgs(
  options: ReportOptions,
  capabilities: ReportCapabilities
): string[] {
  const args: string[] = [];
  if (options.agent && options.agent !== ALL_AGENTS) {
    args.push(options.agent);
  }
  if (options.period) {
    args.push(capabilities.period);
  }
  if (options.since && capabilities.options.since) {
    args.push('--since', options.since);
  }
  if (options.until && capabilities.options.until) {
    args.push('--until', options.until);
  }
  if (options.project && capabilities.options.project) {
    args.push('--project', options.project);
  }
  if (options.byAgent && capabilities.options.byAgent) {
    args.push('--by-agent');
  }
  if (options.json && capabilities.options.json) {
    args.push('--json');
  }
  return args;
}

export interface ResolveReportRequestInput {
  agent?: string;
  period: ReportPeriod;
  since?: string;
  until?: string;
  project?: string;
  byAgent?: boolean;
  asJson: boolean;
  capabilities: ReportCapabilities | null | undefined;
}

export interface ResolvedReportRequest {
  options: ReportOptions;
  args: string[];
  command: string;
  effectivePeriod: ReportPeriod;
  jsonSupported: boolean;
}

/**
 * Single source of truth for the report request derived from UI state and the
 * capability set matching the current agent + requested period.
 *
 * Returns `null` while capabilities are pending, when the requested period is
 * unsupported, or when the capability set is for a different period. Fallback
 * capabilities (`resolved: false`) are valid and produce a sanitized request
 * whenever the conservative period/options allow it.
 */
export function resolveReportRequest(
  input: ResolveReportRequestInput
): ResolvedReportRequest | null {
  const capabilities = input.capabilities;
  if (!capabilities) return null;
  if (!capabilities.periodSupported) return null;
  if (capabilities.period !== input.period) return null;

  const agent = input.agent && input.agent !== ALL_AGENTS ? input.agent : undefined;
  const options: ReportOptions = {
    period: capabilities.period,
    json: Boolean(input.asJson && capabilities.options.json),
  };
  if (agent) options.agent = agent;
  if (input.since && capabilities.options.since) options.since = input.since;
  if (input.until && capabilities.options.until) options.until = input.until;
  if (input.project && capabilities.options.project) options.project = input.project;
  if (input.byAgent && capabilities.options.byAgent) options.byAgent = true;

  const args = buildReportArgs(options, capabilities);
  return {
    options,
    args,
    command: ['ccusage', ...args].join(' '),
    effectivePeriod: capabilities.period,
    jsonSupported: capabilities.options.json,
  };
}

export interface ReportFilterState {
  agent: string;
  period: ReportPeriod;
  since: string;
  until: string;
  project: string;
}

/**
 * Agent switch state transition: reset to daily and drop the previous agent's
 * project filter immediately. URL normalization happens once capabilities for
 * the new agent/period arrive.
 */
export function applyReportAgentChange(
  state: ReportFilterState,
  nextAgent: string
): ReportFilterState {
  return {
    ...state,
    agent: nextAgent,
    period: 'daily',
    project: '',
  };
}

/**
 * Period switch state transition: clear the project filter only when the
 * capability for the newly selected period is already known to reject it.
 */
export function applyReportPeriodChange(
  state: ReportFilterState,
  nextPeriod: ReportPeriod,
  capabilities: ReportCapabilities | null | undefined
): ReportFilterState {
  const project = capabilities && !capabilities.options.project ? '' : state.project;
  return {
    ...state,
    period: nextPeriod,
    project,
  };
}

/** Canonical URL query parameters derived from a resolved request. */
export function buildReportUrlParams(
  agent: string,
  request: ResolvedReportRequest
): Record<string, string> {
  const params: Record<string, string> = {
    agent,
    period: request.effectivePeriod,
  };
  if (request.options.since) params.since = request.options.since;
  if (request.options.until) params.until = request.options.until;
  if (request.options.project) params.project = request.options.project;
  return params;
}
