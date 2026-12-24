import { describe, expect, it } from 'vitest';
import type { CliExecutionResult } from '../src/shared/types';
import {
  ReportCapabilityResolver,
  optionSupportFromFlags,
  parseHelpCommands,
  parseHelpOptionFlags,
  parseReportPeriodsFromHelp,
  parseSupportedAgents,
} from '../src/main/report-help';
import { ReportInputError } from '../src/main/report-input';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function helpResult(stdout: string, success = true): CliExecutionResult {
  return {
    success,
    stdout,
    stderr: success ? '' : 'help failed',
    exitCode: success ? 0 : 1,
    durationMs: 0,
  };
}

function helpText(lines: string[]): string {
  return lines.join('\n');
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('Expected promise to reject');
}

const TOP_HELP_OLD = helpText([
  'Usage: ccusage [command]',
  '',
  'COMMANDS:',
  '  daily        Daily usage report',
  '  codex        Codex usage commands',
]);

const TOP_HELP_FRESH = helpText([
  'Usage: ccusage [command]',
  '',
  'COMMANDS:',
  '  daily        Daily usage report',
  '  weekly       Weekly usage report',
  '  codex        Codex usage commands',
  '  claude       Claude usage commands',
]);

const AGENTS_HELP_BEFORE = helpText([
  'COMMANDS:',
  '  codex        Codex usage commands',
]);

const AGENTS_HELP_AFTER = helpText([
  'COMMANDS:',
  '  claude       Claude usage commands',
]);

const CODEX_HELP_OLD = helpText([
  'COMMANDS:',
  '  daily        Daily usage report',
]);

const CODEX_HELP_FRESH = helpText([
  'COMMANDS:',
  '  daily        Daily usage report',
  '  weekly       Weekly usage report',
]);

const CODEX_DAILY_OPTIONS_OLD = helpText([
  'OPTIONS:',
  '  -j, --json          Output JSON',
]);

const CODEX_DAILY_OPTIONS_FRESH = helpText([
  'OPTIONS:',
  '  -j, --json          Output JSON',
  '      --project <name> Filter by project',
  '      --by-agent      Group by agent',
]);

const DAILY_OPTIONS_OLD = helpText([
  'OPTIONS:',
  '      --json          Output JSON',
]);

const DAILY_OPTIONS_FRESH = helpText([
  'OPTIONS:',
  '      --json          Output JSON',
  '      --project <name> Filter by project',
]);

describe('report help parsing', () => {
  it('parses supported agents from usage-command rows only', () => {
    const help = helpText([
      'COMMANDS:',
      '  daily        Daily usage commands',
      '  codex        Codex usage commands',
      '  claude       Claude usage commands',
      '  blocks       Usage blocks report',
      '',
      '  grok         Grok usage commands',
    ]);

    expect(parseSupportedAgents(help)).toEqual(['codex', 'claude']);
    expect(parseSupportedAgents('no commands section')).toEqual([]);
  });

  it('parses commands and report periods from the COMMANDS block', () => {
    const help = helpText([
      'COMMANDS:',
      '  daily        Daily usage report',
      '  weekly       Weekly usage report',
      '  blocks       Blocks usage report',
      '  session      Session usage report',
      '  codex        Codex usage commands',
    ]);

    expect(parseHelpCommands(help)).toEqual([
      'daily',
      'weekly',
      'blocks',
      'session',
      'codex',
    ]);
    expect(parseReportPeriodsFromHelp(help)).toEqual([
      'daily',
      'weekly',
      'session',
      'blocks',
    ]);
    expect(parseHelpCommands('no commands section')).toEqual([]);
  });

  it('parses long option flags including standalone and --no-* options', () => {
    const help = helpText([
      'OPTIONS:',
      '  -j, --json          Output JSON',
      '      --since <date>  Start date',
      '      --no-offline    Disable offline mode',
      '',
      '      --after-block   Ignored after blank line',
    ]);

    expect(parseHelpOptionFlags(help)).toEqual(['json', 'since', 'no-offline']);
    expect(optionSupportFromFlags(['json', 'since', 'until', 'project', 'by-agent'])).toEqual({
      json: true,
      since: true,
      until: true,
      project: true,
      byAgent: true,
      flags: ['json', 'since', 'until', 'project', 'by-agent'],
    });
  });
});

describe('ReportCapabilityResolver', () => {
  it('caches help-derived capabilities per agent and period', async () => {
    const calls: string[][] = [];
    const replies = new Map<string, CliExecutionResult>([
      [JSON.stringify(['--help']), helpResult(TOP_HELP_FRESH)],
      [JSON.stringify(['codex', '--help']), helpResult(CODEX_HELP_FRESH)],
      [
        JSON.stringify(['codex', 'daily', '--help']),
        helpResult(CODEX_DAILY_OPTIONS_FRESH),
      ],
      [
        JSON.stringify(['codex', 'weekly', '--help']),
        helpResult(
          helpText([
            'OPTIONS:',
            '  -j, --json          Output JSON',
            '      --project <name> Filter by project',
          ])
        ),
      ],
    ]);
    const resolver = new ReportCapabilityResolver((args) => {
      calls.push(args);
      const reply = replies.get(JSON.stringify(args));
      if (!reply) {
        throw new Error(`Unexpected help args: ${args.join(' ')}`);
      }
      return Promise.resolve(reply);
    });

    await expect(resolver.getSupportedAgents()).resolves.toEqual(['codex', 'claude']);
    await expect(resolver.getSupportedAgents()).resolves.toEqual(['codex', 'claude']);
    expect(calls).toEqual([['--help']]);

    const daily = await resolver.getReportCapabilities('codex', 'daily');
    expect(daily).toEqual({
      agent: 'codex',
      periods: ['daily', 'weekly'],
      period: 'daily',
      periodSupported: true,
      options: {
        json: true,
        since: false,
        until: false,
        project: true,
        byAgent: true,
        flags: ['json', 'project', 'by-agent'],
      },
      resolved: true,
    });
    expect(calls).toEqual([
      ['--help'],
      ['codex', '--help'],
      ['codex', 'daily', '--help'],
    ]);

    // Fully cached repeat does not spawn another help process.
    await expect(resolver.getReportCapabilities('codex', 'daily')).resolves.toEqual(daily);
    expect(calls).toHaveLength(3);

    // Explicitly unsupported period falls back to daily (already cached options).
    const unsupportedPeriod = await resolver.getReportCapabilities('codex', 'monthly');
    expect(unsupportedPeriod).toEqual({
      ...daily,
      periodSupported: false,
    });
    expect(calls).toHaveLength(3);

    // A different supported period fetches its own option help.
    const weekly = await resolver.getReportCapabilities('codex', 'weekly');
    expect(weekly).toEqual({
      agent: 'codex',
      periods: ['daily', 'weekly'],
      period: 'weekly',
      periodSupported: true,
      options: {
        json: true,
        since: false,
        until: false,
        project: true,
        byAgent: false,
        flags: ['json', 'project'],
      },
      resolved: true,
    });
    expect(calls).toEqual([
      ['--help'],
      ['codex', '--help'],
      ['codex', 'daily', '--help'],
      ['codex', 'weekly', '--help'],
    ]);
  });

  it('falls back to conservative capabilities when help fails', async () => {
    const calls: string[][] = [];
    const resolver = new ReportCapabilityResolver((args) => {
      calls.push(args);
      return Promise.resolve(helpResult('', false));
    });

    const caps = await resolver.getReportCapabilities(undefined, 'daily');
    expect(caps).toEqual({
      agent: undefined,
      periods: ['daily', 'weekly', 'monthly', 'session'],
      period: 'daily',
      periodSupported: true,
      options: {
        json: true,
        since: true,
        until: true,
        project: false,
        byAgent: false,
        flags: ['json', 'since', 'until'],
      },
      resolved: false,
    });
    expect(calls).toEqual([['--help'], ['daily', '--help']]);

    const blocks = await resolver.getReportCapabilities(undefined, 'blocks');
    expect(blocks).toEqual({
      ...caps,
      period: 'daily',
      periodSupported: false,
    });
    expect(calls).toHaveLength(2);
  });

  it('rejects invalid or unsupported inputs with stable ReportInputError codes', async () => {
    const calls: string[][] = [];
    const resolver = new ReportCapabilityResolver((args) => {
      calls.push(args);
      return Promise.resolve(helpResult(TOP_HELP_FRESH));
    });

    const invalidAgent = await captureError(resolver.getReportCapabilities('daily'));
    expect(invalidAgent).toBeInstanceOf(ReportInputError);
    expect((invalidAgent as ReportInputError).errorCode).toBe('invalidAgent');

    const invalidPeriod = await captureError(resolver.getReportCapabilities('codex', 'yearly'));
    expect(invalidPeriod).toBeInstanceOf(ReportInputError);
    expect((invalidPeriod as ReportInputError).errorCode).toBe('invalidPeriod');

    expect(calls).toEqual([]);

    const unsupportedAgent = await captureError(resolver.getReportCapabilities('unknown'));
    expect(unsupportedAgent).toBeInstanceOf(ReportInputError);
    expect((unsupportedAgent as ReportInputError).errorCode).toBe('unsupportedAgent');
    expect(calls).toEqual([['--help']]);
  });

  it('does not cache a supported-agents result from before a cache clear', async () => {
    const calls: string[][] = [];
    const staleHelp = deferred<CliExecutionResult>();
    const resolver = new ReportCapabilityResolver((args) => {
      calls.push(args);
      if (calls.length === 1) {
        return staleHelp.promise;
      }
      return Promise.resolve(helpResult(AGENTS_HELP_AFTER));
    });

    const stale = resolver.getSupportedAgents();
    expect(calls).toEqual([['--help']]);

    resolver.clearCapabilityCaches();
    staleHelp.resolve(helpResult(AGENTS_HELP_BEFORE));
    await expect(stale).resolves.toEqual(['codex']);

    // The stale result must not have populated the post-clear cache.
    await expect(resolver.getSupportedAgents()).resolves.toEqual(['claude']);
    expect(calls).toEqual([['--help'], ['--help']]);

    // The fresh result is cached normally.
    await expect(resolver.getSupportedAgents()).resolves.toEqual(['claude']);
    expect(calls).toHaveLength(2);
  });

  it('does not backfill caches from a stale in-flight getReportCapabilities call', async () => {
    const calls: string[][] = [];
    let phase: 'stale' | 'fresh' = 'stale';
    const staleTopHelp = deferred<CliExecutionResult>();
    let topHelpCalls = 0;
    const resolver = new ReportCapabilityResolver((args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key === '--help') {
        topHelpCalls += 1;
        if (topHelpCalls === 1) {
          return staleTopHelp.promise;
        }
        return Promise.resolve(helpResult(TOP_HELP_FRESH));
      }
      if (key === 'codex --help') {
        return Promise.resolve(
          helpResult(phase === 'stale' ? CODEX_HELP_OLD : CODEX_HELP_FRESH)
        );
      }
      if (key === 'codex daily --help') {
        return Promise.resolve(
          helpResult(phase === 'stale' ? CODEX_DAILY_OPTIONS_OLD : CODEX_DAILY_OPTIONS_FRESH)
        );
      }
      throw new Error(`Unexpected help args: ${key}`);
    });

    const stale = resolver.getReportCapabilities('codex', 'daily');
    expect(calls).toEqual([['--help']]);

    resolver.clearCapabilityCaches();
    staleTopHelp.resolve(helpResult(TOP_HELP_OLD));
    await expect(stale).resolves.toMatchObject({
      agent: 'codex',
      periods: ['daily'],
      period: 'daily',
      periodSupported: true,
      options: {
        json: true,
        since: false,
        until: false,
        project: false,
        byAgent: false,
        flags: ['json'],
      },
      resolved: true,
    });
    expect(calls).toEqual([
      ['--help'],
      ['codex', '--help'],
      ['codex', 'daily', '--help'],
    ]);

    phase = 'fresh';
    const fresh = await resolver.getReportCapabilities('codex', 'daily');
    expect(fresh).toMatchObject({
      agent: 'codex',
      periods: ['daily', 'weekly'],
      period: 'daily',
      periodSupported: true,
      options: {
        json: true,
        since: false,
        until: false,
        project: true,
        byAgent: true,
        flags: ['json', 'project', 'by-agent'],
      },
      resolved: true,
    });
    expect(calls).toEqual([
      ['--help'],
      ['codex', '--help'],
      ['codex', 'daily', '--help'],
      ['--help'],
      ['codex', '--help'],
      ['codex', 'daily', '--help'],
    ]);

    // The fresh call populated all caches; another request hits them.
    await expect(resolver.getReportCapabilities('codex', 'daily')).resolves.toMatchObject({
      periods: ['daily', 'weekly'],
      options: { byAgent: true },
    });
    expect(calls).toHaveLength(6);
  });

  it('does not backfill option help when caches clear while it is in flight', async () => {
    const calls: string[][] = [];
    const staleOptions = deferred<CliExecutionResult>();
    let dailyOptionCalls = 0;
    const resolver = new ReportCapabilityResolver((args) => {
      calls.push(args);
      const key = args.join(' ');
      if (key === '--help') {
        return Promise.resolve(helpResult(TOP_HELP_OLD));
      }
      if (key === 'daily --help') {
        dailyOptionCalls += 1;
        if (dailyOptionCalls === 1) {
          return staleOptions.promise;
        }
        return Promise.resolve(helpResult(DAILY_OPTIONS_FRESH));
      }
      throw new Error(`Unexpected help args: ${key}`);
    });

    const stale = resolver.getReportCapabilities(undefined, 'daily');
    await flush();
    expect(calls).toEqual([['--help'], ['daily', '--help']]);

    resolver.clearCapabilityCaches();
    staleOptions.resolve(helpResult(DAILY_OPTIONS_OLD));
    await expect(stale).resolves.toMatchObject({
      periods: ['daily'],
      period: 'daily',
      options: {
        json: true,
        project: false,
        flags: ['json'],
      },
      resolved: true,
    });

    const fresh = await resolver.getReportCapabilities(undefined, 'daily');
    expect(fresh).toMatchObject({
      periods: ['daily'],
      period: 'daily',
      options: {
        json: true,
        project: true,
        flags: ['json', 'project'],
      },
      resolved: true,
    });
    expect(calls).toEqual([
      ['--help'],
      ['daily', '--help'],
      ['--help'],
      ['daily', '--help'],
    ]);
  });
});
