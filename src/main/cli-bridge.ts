import { execFile, spawn } from 'child_process';
import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import os from 'os';
import {
  CliErrorCode,
  CliExecutionResult,
  ReportCapabilities,
  ReportOptionSupport,
  ReportOptions,
  ReportPeriod
} from '../shared/types';
import {
  AVAILABLE_AGENTS,
  FALLBACK_REPORT_PERIODS,
  REPORT_PERIOD_VALUES,
  createFallbackReportCapabilities,
  isReportPeriod
} from '../shared/constants';

/**
 * Kernel provenance, written by scripts/stage-kernel.mjs next to the binary.
 */
export interface KernelInfo {
  version: string;
  target: string;
  binary: string;
  sha256: string;
}

const PLATFORM = os.platform();
const TARGET = `${PLATFORM}-${os.arch()}`;
const BINARY_NAME = PLATFORM === 'win32' ? 'ccusage.exe' : 'ccusage';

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
class ReportInputError extends Error {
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

function optionSupportFromFlags(flags: string[]): ReportOptionSupport {
  return {
    json: flags.includes('json'),
    since: flags.includes('since'),
    until: flags.includes('until'),
    project: flags.includes('project'),
    flags
  };
}

export class CliBridge {
  private binaryPath: string;
  private isDev: boolean;
  private supportedAgents: string[] | null = null;
  private reportPeriodsCache = new Map<
    string,
    { periods: ReportPeriod[]; resolved: boolean }
  >();
  private reportOptionsCache = new Map<
    string,
    { options: ReportOptionSupport; resolved: boolean }
  >();

  constructor() {
    this.isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    this.binaryPath = this.resolveBinaryPath();
  }

  private clearCapabilityCaches(): void {
    this.supportedAgents = null;
    this.reportPeriodsCache.clear();
    this.reportOptionsCache.clear();
  }

  /**
   * resources/binaries in dev, <resources>/binaries once packaged. Both are
   * populated by scripts/stage-kernel.mjs from the pinned npm package.
   */
  private binariesRoot(): string {
    return this.isDev
      ? path.resolve(__dirname, '../../resources/binaries')
      : path.join(process.resourcesPath, 'binaries');
  }

  private resolveBinaryPath(): string {
    const staged = path.join(this.binariesRoot(), `ccusage-${TARGET}`, 'bin', BINARY_NAME);
    if (fs.existsSync(staged)) {
      return staged;
    }

    // Dev fallback for a checkout where stage:kernel has not run yet. The
    // native package is an optional dependency of the wrapper, so it sits
    // beside the wrapper rather than at the project root.
    if (this.isDev) {
      try {
        const wrapperDir = path.dirname(require.resolve('ccusage/package.json'));
        const native = path.join(
          wrapperDir,
          '..',
          `@ccusage/ccusage-${TARGET}`,
          'bin',
          BINARY_NAME
        );
        if (fs.existsSync(native)) {
          return native;
        }
      } catch {
        // Fall through to PATH.
      }
    }

    return BINARY_NAME;
  }

  /**
   * The published kernel is compiled with telemetry enabled. The desktop shell
   * opts out so that updating the app cannot silently start reporting usage.
   * Delete this override to inherit the kernel's own default.
   */
  private childEnv(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      CCUSAGE_TELEMETRY_DISABLED: '1',
    };
  }

  public setCustomBinaryPath(customPath: string): void {
    if (fs.existsSync(customPath)) {
      this.binaryPath = customPath;
      this.clearCapabilityCaches();
    }
  }

  /** Fall back to the staged/installed binary after clearing the override. */
  public clearCustomBinaryPath(): void {
    this.binaryPath = this.resolveBinaryPath();
    this.clearCapabilityCaches();
  }

  public getBinaryPath(): string {
    return this.binaryPath;
  }

  public getKernelInfo(): KernelInfo | null {
    try {
      const raw = fs.readFileSync(path.join(this.binariesRoot(), 'kernel.json'), 'utf-8');
      return JSON.parse(raw) as KernelInfo;
    } catch {
      return null;
    }
  }

  public async execute(args: string[]): Promise<CliExecutionResult> {
    const startTime = Date.now();
    return new Promise((resolve) => {
      execFile(
        this.binaryPath,
        args,
        {
          maxBuffer: 100 * 1024 * 1024,
          env: this.childEnv(),
          windowsHide: true
        },
        (error, stdout, stderr) => {
          const durationMs = Date.now() - startTime;
          resolve({
            success: !error,
            stdout: stdout.toString(),
            stderr: stderr.toString(),
            exitCode: typeof error?.code === 'number' ? error.code : error ? 1 : 0,
            durationMs
          });
        }
      );
    });
  }

  public executeStream(
    args: string[],
    onStdout?: (chunk: string) => void,
    onStderr?: (chunk: string) => void
  ): Promise<CliExecutionResult> {
    const startTime = Date.now();
    return new Promise((resolve, reject) => {
      try {
        const child = spawn(this.binaryPath, args, {
          env: this.childEnv(),
          windowsHide: true
        });

        let stdout = '';
        let stderr = '';

        child.stdout?.on('data', (chunk) => {
          const str = chunk.toString();
          stdout += str;
          onStdout?.(str);
        });

        child.stderr?.on('data', (chunk) => {
          const str = chunk.toString();
          stderr += str;
          onStderr?.(str);
        });

        child.on('error', (err) => {
          reject(err);
        });

        child.on('close', (exitCode) => {
          const durationMs = Date.now() - startTime;
          resolve({
            success: exitCode === 0,
            stdout,
            stderr,
            exitCode: exitCode ?? 0,
            durationMs
          });
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  public async generateReport(options: ReportOptions): Promise<CliExecutionResult> {
    if (options.agent !== undefined && !isValidReportAgentName(options.agent)) {
      return {
        success: false,
        stdout: '',
        stderr: '',
        exitCode: 1,
        durationMs: 0,
        errorCode: 'invalidAgent'
      };
    }
    if (options.period !== undefined && !isReportPeriod(options.period)) {
      return {
        success: false,
        stdout: '',
        stderr: '',
        exitCode: 1,
        durationMs: 0,
        errorCode: 'invalidPeriod'
      };
    }

    let capabilities: ReportCapabilities;
    try {
      capabilities = await this.getReportCapabilities(options.agent, options.period);
    } catch (err) {
      const errorCode = err instanceof ReportInputError ? err.errorCode : undefined;
      return {
        success: false,
        stdout: '',
        stderr: errorCode ? '' : err instanceof Error ? err.message : String(err),
        exitCode: 1,
        durationMs: 0,
        ...(errorCode ? { errorCode } : {})
      };
    }

    // Server-side defense: never forward a flag the command's help does not
    // advertise. This keeps direct/stale calls from producing "Unknown option".
    const args: string[] = [];
    if (options.agent) {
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
    if (options.json && capabilities.options.json) {
      args.push('--json');
    }

    return this.execute(args);
  }

  public async getVersion(): Promise<string> {
    const result = await this.execute(['--version']);
    if (result.success) {
      return result.stdout.trim();
    }
    return 'unknown';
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

  public async getHelp(): Promise<string> {
    const result = await this.execute(['--help']);
    return result.stdout;
  }
}
