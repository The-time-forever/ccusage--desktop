import { execFile, spawn } from 'child_process';
import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import os from 'os';
import {
  CliExecutionResult,
  ReportCapabilities,
  ReportOptions
} from '../shared/types';
import { isReportPeriod } from '../shared/constants';
import { buildReportArgs } from '../shared/report-request';
import { ReportCapabilityResolver } from './report-help';
import { ReportInputError, isValidReportAgentName } from './report-input';
import {
  ReportRequestScheduler,
  type ReportSchedulerStats
} from './report-scheduler';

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

export class CliBridge {
  private binaryPath: string;
  private isDev: boolean;
  private readonly capabilityResolver: ReportCapabilityResolver;
  private readonly reportScheduler: ReportRequestScheduler;
  private readonly capabilityRequests = new Map<string, Promise<ReportCapabilities>>();

  constructor() {
    this.isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    this.binaryPath = this.resolveBinaryPath();
    this.reportScheduler = new ReportRequestScheduler();
    this.capabilityResolver = new ReportCapabilityResolver((args) =>
      this.reportScheduler.run(JSON.stringify(args), () => this.execute(args))
    );
  }

  private clearCapabilityCaches(): void {
    this.capabilityResolver.clearCapabilityCaches();
    this.capabilityRequests.clear();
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

    // Reject an explicitly requested period the command does not offer
    // instead of silently running the capability resolver's fallback period.
    if (options.period !== undefined && !capabilities.periodSupported) {
      return {
        success: false,
        stdout: '',
        stderr: '',
        exitCode: 1,
        durationMs: 0,
        errorCode: 'invalidPeriod'
      };
    }

    // Server-side defense: never forward a flag the command's help does not
    // advertise. Shared with the renderer so previewed/executed commands match.
    const args = buildReportArgs(options, capabilities);
    // Coalesce identical in-flight reports (e.g. rapid dashboard toggles) and
    // bound how many CLI processes run at once.
    const key = JSON.stringify(args);
    return this.reportScheduler.run(key, () => this.execute(args));
  }

  public async getVersion(): Promise<string> {
    const result = await this.execute(['--version']);
    if (result.success) {
      return result.stdout.trim();
    }
    return 'unknown';
  }

  /** Agent adapters supported by the pinned kernel (delegated to help resolver). */
  public getSupportedAgents(): Promise<string[]> {
    return this.capabilityResolver.getSupportedAgents();
  }

  /** Discover report periods/options for `[agent] [period]` from CLI help. */
  public getReportCapabilities(
    agent?: string,
    period?: string
  ): Promise<ReportCapabilities> {
    // Share concurrent discovery for the same query so cold duplicate calls do
    // not each spawn the same `--help` processes. Settled entries are dropped
    // so the resolver's own cache (or a binary-path change) stays authoritative.
    const key = `${agent ?? ''}\u0000${period ?? ''}`;
    const existing = this.capabilityRequests.get(key);
    if (existing) {
      return existing;
    }

    const request = this.capabilityResolver.getReportCapabilities(agent, period);
    this.capabilityRequests.set(key, request);
    const clear = (): void => {
      if (this.capabilityRequests.get(key) === request) {
        this.capabilityRequests.delete(key);
      }
    };
    request.then(clear, clear);
    return request;
  }

  /** Diagnostic snapshot for the report request scheduler. */
  public getReportSchedulerStats(): ReportSchedulerStats {
    return this.reportScheduler.getStats();
  }

  public async getHelp(): Promise<string> {
    const result = await this.execute(['--help']);
    return result.stdout;
  }
}
