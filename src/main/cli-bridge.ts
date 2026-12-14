import { execFile, spawn } from 'child_process';
import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { CliExecutionResult, ReportOptions } from '../shared/types';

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

export class CliBridge {
  private binaryPath: string;
  private isDev: boolean;
  private supportedAgents: string[] | null = null;

  constructor() {
    this.isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    this.binaryPath = this.resolveBinaryPath();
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
      this.supportedAgents = null;
    }
  }

  /** Fall back to the staged/installed binary after clearing the override. */
  public clearCustomBinaryPath(): void {
    this.binaryPath = this.resolveBinaryPath();
    this.supportedAgents = null;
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
    const args: string[] = [];

    if (options.agent) {
      args.push(options.agent);
    }
    if (options.period) {
      args.push(options.period);
    }
    if (options.since) {
      args.push('--since', options.since);
    }
    if (options.until) {
      args.push('--until', options.until);
    }
    if (options.project) {
      args.push('--project', options.project);
    }
    if (options.json) {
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
    if (agents.length > 0) {
      this.supportedAgents = agents;
    }
    return agents;
  }

  public async getHelp(): Promise<string> {
    const result = await this.execute(['--help']);
    return result.stdout;
  }
}
