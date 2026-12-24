import type {
  CliErrorCode,
  CliExecutionResult,
  ReportCapabilities,
  ReportOptionSupport,
  ReportPeriod
} from '../shared/types';
import {
  AVAILABLE_AGENTS,
  FALLBACK_REPORT_PERIODS,
  REPORT_PERIOD_VALUES,
  createFallbackReportCapabilities,
  isReportPeriod
} from '../shared/constants';

/** Commands in the kernel help that are report commands, not agent adapters. */
const NON_AGENT_COMMANDS = new Set([
  'daily',
  'monthly',
  'weekly',
  'session',
  'blocks',
  'statusline',
  'telemetry',
]);

/**
 * Parse the kernel's `--help` COMMANDS block to discover which agent adapters
 * the pinned binary actually supports. Agent commands describe themselves as
 * "... usage commands"; report commands do not. Returns [] when the layout is
 * not recognized so callers can fall back to the shell's static list.
 */
export function parseSupportedAgents(helpText: string): string[] {
  const lines = helpText.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === 'COMMANDS:');
  if (start === -1) return [];

  const agents: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) break;

    const match = line.match(/^\s{2,}([a-z][a-z0-9-]*)\s{2,}(.+)$/i);
    if (!match) continue;

    const [, command, description] = match;
    if (NON_AGENT_COMMANDS.has(command)) continue;
    if (!/usage commands/i.test(description)) continue;
    agents.push(command);
  }

  return agents;
}

const AGENT_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/** Report-input failure carrying a stable code so the renderer can localize it. */
export class ReportInputError extends Error {
  constructor(
    public readonly errorCode: CliErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'ReportInputError';
  }
}

/** Validate a renderer-supplied agent adapter name before using it as an argument. */
export function isValidReportAgentName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== 'all' &&
    AGENT_NAME_PATTERN.test(value) &&
    !NON_AGENT_COMMANDS.has(value)
  );
}

/**
 * Parse the COMMANDS block of a help screen. Used for both the top-level help
 * (no agent) and `<agent> --help` to discover the report periods a command
 * actually exposes instead of assuming every agent supports every period.
 */
export function parseHelpCommands(helpText: string): string[] {
  const lines = helpText.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === 'COMMANDS:');
  if (start === -1) return [];

  const commands: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) break;
    const match = line.match(/^\s{2,}([a-z][a-z0-9-]*)\s{2,}(.+)$/i);
    if (!match) continue;
    commands.push(match[1].toLowerCase());
  }
  return commands;
}

/** Report periods (daily/weekly/monthly/session/blocks) present in a COMMANDS block. */
export function parseReportPeriodsFromHelp(helpText: string): ReportPeriod[] {
  const commands = new Set(parseHelpCommands(helpText));
  return REPORT_PERIOD_VALUES.filter((period) => commands.has(period));
}

/**
 * Parse long option names from the OPTIONS block of a command help screen.
 * Handles both `-x, --long` and standalone `--long` lines (e.g. `--no-offline`).
 */
export function parseHelpOptionFlags(helpText: string): string[] {
  const lines = helpText.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === 'OPTIONS:');
  if (start === -1) return [];

  const flags = new Set<string>();
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      if (flags.size > 0) break;
      continue;
    }
    const match = line.match(/^\s+(?:-\w,\s+)?--([a-z][a-z0-9-]*)\b/);
    if (match) flags.add(match[1]);
  }
  return [...flags];
}

export function optionSupportFromFlags(flags: string[]): ReportOptionSupport {
  return {
    json: flags.includes('json'),
    since: flags.includes('since'),
    until: flags.includes('until'),
    project: flags.includes('project'),
    flags
  };
}

export type ReportHelpExecutor = (args: string[]) => Promise<CliExecutionResult>;

/**
 * Discovers and caches command capabilities from the pinned binary's own help
 * output. Kept free of Electron/binary-path concerns so it is testable with an
 * injected executor.
 */
export class ReportCapabilityResolver {
  private supportedAgents: string[] | null = null;
  private reportPeriodsCache = new Map<
    string,
    { periods: ReportPeriod[]; resolved: boolean }
  >();
  private reportOptionsCache = new Map<
    string,
    { options: ReportOptionSupport; resolved: boolean }
  >();

  constructor(private readonly execute: ReportHelpExecutor) {}

  /** Drop all cached help-derived capabilities (e.g. after binary path change). */
  public clearCapabilityCaches(): void {
    this.supportedAgents = null;
    this.reportPeriodsCache.clear();
    this.reportOptionsCache.clear();
  }

  /**
   * Agent adapters supported by the pinned kernel. Parsed from `--help` and
   * cached so adding a harness through a kernel bump needs no shell change.
   */
  public async getSupportedAgents(): Promise<string[]> {
    if (this.supportedAgents) return this.supportedAgents;

    const result = await this.execute(['--help']);
    if (!result.success) return [];

    const agents = parseSupportedAgents(result.stdout);
    this.supportedAgents = agents;
    return agents;
  }

  /**
   * Discover the report periods and optional flags of `ccusage [agent]
   * [period]` from the pinned binary's own help output. Results are cached per
   * agent/period so switching controls does not spawn a process each time.
   */
  public async getReportCapabilities(
    agent?: string,
    period?: string
  ): Promise<ReportCapabilities> {
    if (agent !== undefined && !isValidReportAgentName(agent)) {
      throw new ReportInputError('invalidAgent', 'Invalid agent parameter.');
    }
    if (period !== undefined && !isReportPeriod(period)) {
      throw new ReportInputError('invalidPeriod', 'Invalid period parameter.');
    }

    if (agent) {
      const supported = await this.getSupportedAgents();
      const known =
        supported.length > 0
          ? supported.includes(agent)
          : (AVAILABLE_AGENTS as readonly string[]).includes(agent);
      if (!known) {
        throw new ReportInputError('unsupportedAgent', `Unsupported agent: ${agent}`);
      }
    }

    const agentKey = agent ?? '';
    let periodInfo = this.reportPeriodsCache.get(agentKey);
    if (!periodInfo) {
      const help = await this.execute(agent ? [agent, '--help'] : ['--help']);
      const parsedPeriods = help.success ? parseReportPeriodsFromHelp(help.stdout) : [];
      if (parsedPeriods.length > 0) {
        periodInfo = { periods: parsedPeriods, resolved: true };
      } else {
        periodInfo = { periods: [...FALLBACK_REPORT_PERIODS], resolved: false };
      }
      this.reportPeriodsCache.set(agentKey, periodInfo);
    }

    const defaultPeriod: ReportPeriod = periodInfo.periods.includes('daily')
      ? 'daily'
      : (periodInfo.periods[0] ?? 'daily');
    const periodSupported = period === undefined || periodInfo.periods.includes(period);
    const effectivePeriod: ReportPeriod =
      period !== undefined && periodSupported ? period : defaultPeriod;

    const optionKey = `${agentKey}:${effectivePeriod}`;
    let optionInfo = this.reportOptionsCache.get(optionKey);
    if (!optionInfo) {
      const help = await this.execute(
        agent ? [agent, effectivePeriod, '--help'] : [effectivePeriod, '--help']
      );
      const flags = help.success ? parseHelpOptionFlags(help.stdout) : [];
      if (flags.length > 0) {
        optionInfo = { options: optionSupportFromFlags(flags), resolved: true };
      } else {
        optionInfo = {
          options: createFallbackReportCapabilities(agent, effectivePeriod).options,
          resolved: false
        };
      }
      this.reportOptionsCache.set(optionKey, optionInfo);
    }

    return {
      agent,
      periods: periodInfo.periods,
      period: effectivePeriod,
      periodSupported,
      options: optionInfo.options,
      resolved: periodInfo.resolved && optionInfo.resolved
    };
  }
}
