import { describe, expect, it } from 'vitest';
import type { BillingBlock, DayEntry } from '@shared/report-types';
import type { CliErrorCode } from '@shared/types';
import {
  getReportEntries,
  getReportTotals,
  parseReportJson,
  type ParsedReport,
} from '@renderer/utils/chart-helpers';
import { buildReportTable } from '@renderer/utils/report-table';
import { buildReportCsv } from '@renderer/utils/report-table-csv';
import {
  collectPartialInputWarnings,
  mergeMissingPricingSummaries,
  missingPricingFromParsed,
  summarizeEntryMissingPricing,
  summarizeReportMissingPricing,
} from '@renderer/utils/report-warnings';
import {
  deriveIdleReportStatus,
  deriveReportStatus,
  describeReportFailure,
} from '@renderer/utils/report-errors';
import { failureFromException, type ReportFailure } from '@renderer/utils/report-query-state';
import { makeEntry, makeModel, makeResult, tEn } from './fixtures';

function parseJson(value: unknown): ParsedReport {
  const parsed = parseReportJson(JSON.stringify(value));
  if (!parsed) throw new Error('expected report JSON to parse');
  return parsed;
}

function makeBlock(overrides: Partial<BillingBlock> = {}): BillingBlock {
  return {
    startTime: '2026-12-01T10:00:00.000Z',
    endTime: '2026-12-01T11:00:00.000Z',
    ...overrides,
  };
}

describe('parseReportJson single sections', () => {
  it('parses daily reports with normalized models and legacy aggregates', () => {
    const parsed = parseJson({
      daily: [
        {
          date: '2026-12-01',
          totalTokens: 100,
          inputTokens: 60,
          outputTokens: 40,
          totalCost: 1.5,
          modelBreakdowns: [
            {
              modelName: 'model-a',
              inputTokens: 60,
              outputTokens: 40,
              totalTokens: 100,
              cost: 1.5,
            },
          ],
        },
      ],
    });

    expect(parsed.sections).toEqual(['daily']);
    expect(parsed.cliTotals).toBeNull();
    expect(getReportEntries(parsed, 'daily')).toHaveLength(1);
    expect(getReportEntries(parsed, 'weekly')).toEqual([]);
    expect(getReportEntries(parsed, 'monthly')).toEqual([]);
    expect(getReportEntries(parsed, 'session')).toEqual([]);
    expect(getReportEntries(parsed, 'blocks')).toEqual([]);
    expect(parsed.daily[0].modelsUsed).toEqual(['model-a']);
    expect(parsed.byModel.get('model-a')?.totalTokens).toBe(100);
    expect(parsed.byDate.get('2026-12-01')?.totalTokens).toBe(100);
    expect(parsed.allEntries).toHaveLength(1);
    expect(parsed.totals.totalTokens).toBe(100);
    expect(parsed.unpricedModels).toEqual([]);
    expect(parsed.hasMissingPricing).toBe(false);

    const totals = getReportTotals(parsed, 'daily');
    expect(totals.totalTokens).toBe(100);
    expect(totals.inputTokens).toBe(60);
    expect(totals.outputTokens).toBe(40);
    expect(totals.totalCost).toBe(1.5);
    expect(totals.cacheReadTokens).toBeUndefined();
    expect(totals.cacheCreationTokens).toBeUndefined();
  });

  it('parses weekly and monthly reports using their identifier fields', () => {
    const weekly = parseJson({
      weekly: [
        {
          week: '2026-W49',
          totalTokens: 200,
          inputTokens: 120,
          outputTokens: 80,
          totalCost: 2,
        },
      ],
    });
    expect(weekly.sections).toEqual(['weekly']);
    expect(weekly.weekly).toHaveLength(1);
    expect(weekly.weekly[0].date).toBe('2026-W49');
    expect(getReportEntries(weekly, 'weekly')).toHaveLength(1);
    expect(getReportTotals(weekly, 'weekly').totalTokens).toBe(200);
    expect(getReportEntries(weekly, 'daily')).toEqual([]);

    const monthly = parseJson({
      monthly: [
        {
          month: '2026-11',
          totalTokens: 300,
          inputTokens: 180,
          outputTokens: 120,
          totalCost: 3,
        },
      ],
    });
    expect(monthly.sections).toEqual(['monthly']);
    expect(monthly.monthly[0].date).toBe('2026-11');
    expect(getReportEntries(monthly, 'monthly')).toHaveLength(1);
    expect(getReportTotals(monthly, 'monthly').totalTokens).toBe(300);
    expect(getReportEntries(monthly, 'weekly')).toEqual([]);
  });

  it('parses unified session and adapter sessions reports', () => {
    const unified = parseJson({
      session: [
        {
          period: 'synthetic-session-a',
          totalTokens: 50,
          inputTokens: 30,
          outputTokens: 20,
          totalCost: 0.5,
        },
      ],
    });
    expect(unified.sections).toEqual(['session']);
    expect(unified.sessions).toHaveLength(1);
    expect(unified.sessions[0].date).toBe('synthetic-session-a');
    expect(getReportEntries(unified, 'session')).toHaveLength(1);
    expect(getReportTotals(unified, 'session').totalTokens).toBe(50);

    const adapters = parseJson({
      sessions: [
        {
          sessionId: 'synthetic-session-b',
          totalTokens: 60,
          inputTokens: 35,
          outputTokens: 25,
          totalCost: 0.75,
        },
      ],
    });
    expect(adapters.sections).toEqual(['session']);
    expect(adapters.sessions[0].date).toBe('synthetic-session-b');
    expect(getReportTotals(adapters, 'session').totalCost).toBe(0.75);
  });

  it('parses blocks reports and filters malformed blocks', () => {
    const parsed = parseJson({
      blocks: [
        {
          startTime: '2026-12-01T10:00:00.000Z',
          endTime: '2026-12-01T11:00:00.000Z',
          actualEndTime: '2026-12-01T10:45:00.000Z',
          isActive: false,
          tokenCounts: {
            inputTokens: 40,
            outputTokens: 30,
            cacheCreationInputTokens: 5,
            cacheReadInputTokens: 5,
          },
          costUSD: 1.25,
          models: ['model-a'],
          entries: 2,
        },
        { totalTokens: 999, startTime: 123 },
      ],
    });

    expect(parsed.sections).toEqual(['blocks']);
    expect(parsed.entriesByPeriod.blocks).toEqual([]);
    expect(getReportEntries(parsed, 'blocks')).toEqual([]);
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.blocks[0].models).toEqual(['model-a']);
    expect(parsed.totals.totalTokens).toBe(80);
    expect(parsed.totals.totalCost).toBe(1.25);

    const totals = getReportTotals(parsed, 'blocks');
    expect(totals).toEqual({
      totalTokens: 80,
      inputTokens: 40,
      outputTokens: 30,
      totalCost: 1.25,
      cacheCreationTokens: 5,
      cacheReadTokens: 5,
    });

    const partialBlocks = parseJson({
      blocks: [
        makeBlock({
          tokenCounts: { inputTokens: 10, outputTokens: 5 },
          costUSD: 0.5,
        }),
      ],
    });
    const partialTotals = getReportTotals(partialBlocks, 'blocks');
    expect(partialTotals.inputTokens).toBe(10);
    expect(partialTotals.outputTokens).toBe(5);
    expect(partialTotals.totalTokens).toBeUndefined();
    expect(partialTotals.cacheCreationTokens).toBeUndefined();
    expect(partialTotals.cacheReadTokens).toBeUndefined();
  });

  it('parses nested dailyReport shapes and rejects invalid JSON', () => {
    const parsed = parseJson({
      dailyReport: {
        daily: [
          {
            date: '2026-12-02',
            totalTokens: 10,
            inputTokens: 6,
            outputTokens: 4,
            totalCost: 0.1,
          },
        ],
      },
    });
    expect(parsed.sections).toEqual(['daily']);
    expect(parsed.daily).toHaveLength(1);
    expect(parsed.daily[0].date).toBe('2026-12-02');

    expect(parseReportJson('not json')).toBeNull();
    expect(parseReportJson('null')).toBeNull();
  });
});

describe('parseReportJson multi-section isolation and totals', () => {
  const multiJson = {
    totals: {
      totalTokens: 9999,
      inputTokens: 9000,
      outputTokens: 999,
      totalCost: 99,
      unpricedModels: ['global-model'],
    },
    daily: [
      {
        date: '2026-12-01',
        totalTokens: 100,
        inputTokens: 60,
        outputTokens: 40,
        totalCost: 1.5,
        cacheReadTokens: 10,
        cacheCreationTokens: 5,
      },
    ],
    weekly: [
      {
        week: '2026-W49',
        totalTokens: 200,
        inputTokens: 120,
        outputTokens: 80,
        totalCost: 2.5,
      },
    ],
    monthly: [
      {
        month: '2026-11',
        totalTokens: 300,
        inputTokens: 180,
        outputTokens: 120,
        totalCost: 3.5,
      },
    ],
    session: [
      {
        period: 'synthetic-session-a',
        totalTokens: 50,
        inputTokens: 30,
        outputTokens: 20,
        totalCost: 0.5,
      },
    ],
    blocks: [
      {
        startTime: '2026-12-01T10:00:00.000Z',
        endTime: '2026-12-01T11:00:00.000Z',
        totalTokens: 80,
        tokenCounts: {
          inputTokens: 40,
          outputTokens: 30,
          cacheCreationInputTokens: 5,
          cacheReadInputTokens: 5,
        },
        costUSD: 1.25,
        models: ['model-a'],
        entries: 2,
      },
    ],
  };

  it('keeps each section isolated and selects entries by period', () => {
    const parsed = parseJson(multiJson);
    expect(parsed.sections).toEqual(['daily', 'weekly', 'monthly', 'session', 'blocks']);
    expect(parsed.allEntries).toHaveLength(2);

    expect(getReportEntries(parsed, 'daily').map((entry) => entry.totalTokens)).toEqual([100]);
    expect(getReportEntries(parsed, 'weekly').map((entry) => entry.totalTokens)).toEqual([200]);
    expect(getReportEntries(parsed, 'monthly').map((entry) => entry.totalTokens)).toEqual([300]);
    expect(getReportEntries(parsed, 'session').map((entry) => entry.totalTokens)).toEqual([50]);
    expect(getReportEntries(parsed, 'blocks')).toEqual([]);
    expect(parsed.blocks.map((block) => block.totalTokens)).toEqual([80]);
  });

  it('ignores shared CLI totals for every multi-section selection and sums the selected section', () => {
    const parsed = parseJson(multiJson);
    expect(parsed.cliTotals?.totalTokens).toBe(9999);

    expect(getReportTotals(parsed, 'daily')).toEqual({
      totalTokens: 100,
      inputTokens: 60,
      outputTokens: 40,
      totalCost: 1.5,
      cacheCreationTokens: 5,
      cacheReadTokens: 10,
    });
    const weeklyTotals = getReportTotals(parsed, 'weekly');
    expect(weeklyTotals.totalTokens).toBe(200);
    expect(weeklyTotals.totalCost).toBe(2.5);
    expect(weeklyTotals.cacheReadTokens).toBeUndefined();
    expect(weeklyTotals.cacheCreationTokens).toBeUndefined();

    const monthlyTotals = getReportTotals(parsed, 'monthly');
    expect(monthlyTotals.totalTokens).toBe(300);
    expect(monthlyTotals.inputTokens).toBe(180);
    expect(monthlyTotals.outputTokens).toBe(120);

    const sessionTotals = getReportTotals(parsed, 'session');
    expect(sessionTotals.totalTokens).toBe(50);
    expect(sessionTotals.totalCost).toBe(0.5);

    expect(getReportTotals(parsed, 'blocks')).toEqual({
      totalTokens: 80,
      inputTokens: 40,
      outputTokens: 30,
      totalCost: 1.25,
      cacheCreationTokens: 5,
      cacheReadTokens: 5,
    });
  });

  it('keeps missing numeric fields undefined when summing multi-section entries or blocks', () => {
    const parsed = parseJson({
      weekly: [
        {
          week: '2026-W49',
          totalTokens: 10,
          inputTokens: 6,
          outputTokens: 4,
          totalCost: 1,
          cacheReadTokens: 5,
        },
        {
          week: '2026-W50',
          totalTokens: 20,
          inputTokens: 12,
          outputTokens: 8,
          totalCost: 2,
        },
      ],
    });
    const totals = getReportTotals(parsed, 'weekly');
    expect(totals.totalTokens).toBe(30);
    expect(totals.inputTokens).toBe(18);
    expect(totals.outputTokens).toBe(12);
    expect(totals.totalCost).toBe(3);
    expect(totals.cacheReadTokens).toBeUndefined();
    expect(totals.cacheCreationTokens).toBeUndefined();
  });

  it('uses single-section CLI totals and keeps missing fields undefined', () => {
    const parsed = parseJson({
      daily: [
        {
          date: '2026-12-01',
          totalTokens: 10,
          inputTokens: 6,
          outputTokens: 4,
          totalCost: 0.1,
        },
      ],
      totals: {
        totalTokens: 1234,
        inputTokens: 800,
        outputTokens: 434,
        costUSD: 2.5,
        cacheCreationTokens: 7,
      },
    });
    expect(parsed.sections).toEqual(['daily']);
    expect(parsed.cliTotals?.totalCost).toBe(2.5);
    expect(getReportTotals(parsed, 'daily')).toEqual({
      totalTokens: 1234,
      inputTokens: 800,
      outputTokens: 434,
      totalCost: 2.5,
      cacheCreationTokens: 7,
      cacheReadTokens: undefined,
    });

    // A single-section totals block never applies to another period.
    const mismatched = getReportTotals(parsed, 'weekly');
    expect(mismatched.totalTokens).toBeUndefined();
    expect(mismatched.inputTokens).toBeUndefined();
    expect(mismatched.totalCost).toBeUndefined();
  });

  it('summarizes missing pricing from CLI JSON plus entries', () => {
    const parsed = parseJson({
      daily: [
        {
          date: '2026-12-01',
          totalTokens: 10,
          inputTokens: 6,
          outputTokens: 4,
          totalCost: 0,
          modelBreakdowns: [
            {
              modelName: 'model-b',
              inputTokens: 6,
              outputTokens: 4,
              cost: 0,
              missingPricing: true,
            },
          ],
          missingPricing: true,
        },
      ],
    });
    expect(parsed.hasMissingPricing).toBe(true);
    expect(parsed.unpricedModels).toEqual(['model-b']);
    expect(parsed.totals.unpricedModels).toEqual(['model-b']);
  });
});

describe('session identifier column and CSV export', () => {
  it('labels the session column and falls back sessionId -> period -> date', () => {
    const entries: DayEntry[] = [
      makeEntry({
        sessionId: 'synthetic-session-id',
        period: 'synthetic-period',
        date: '2026-12-01',
        totalTokens: 10,
        inputTokens: 6,
        outputTokens: 4,
        totalCost: 0.1,
      }),
      makeEntry({
        period: 'synthetic-period-only',
        date: '2026-12-02',
        totalTokens: 20,
        inputTokens: 12,
        outputTokens: 8,
        totalCost: 0.2,
      }),
      makeEntry({
        date: '2026-12-03',
        totalTokens: 30,
        inputTokens: 18,
        outputTokens: 12,
        totalCost: 0.3,
      }),
      makeEntry({
        totalTokens: 40,
        inputTokens: 24,
        outputTokens: 16,
        totalCost: 0.4,
      }),
    ];

    const table = buildReportTable('session', entries, [], tEn);
    const idColumn = table.columns[0];
    expect(idColumn.key).toBe('session');
    expect(idColumn.label).toBe('Session ID');
    expect(idColumn.label).toBe(tEn('reports.column.sessionId'));

    expect(idColumn.raw(table.rows[0])).toBe('synthetic-session-id');
    expect(idColumn.raw(table.rows[1])).toBe('synthetic-period-only');
    expect(idColumn.raw(table.rows[2])).toBe('2026-12-03');
    expect(idColumn.raw(table.rows[3])).toBeUndefined();
    expect(idColumn.format(idColumn.raw(table.rows[3]))).toBe('—');

    const csv = buildReportCsv(table.columns, table.rows);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n').filter((line) => line.length > 0);
    expect(lines[0].split(',')[0]).toBe('Session ID');
    expect(lines[1].startsWith('synthetic-session-id,')).toBe(true);
    expect(lines[2].startsWith('synthetic-period-only,')).toBe(true);
    expect(lines[3].startsWith('2026-12-03,')).toBe(true);
    expect(lines[4].startsWith('—,')).toBe(true);
    expect(lines).toHaveLength(5);
  });
});

describe('report-warnings pricing and diagnostic helpers', () => {
  it('missingPricingFromParsed normalizes, dedupes and sorts model names', () => {
    expect(missingPricingFromParsed(null)).toEqual({ hasMissingPricing: false, unpricedModels: [] });
    expect(missingPricingFromParsed(undefined)).toEqual({
      hasMissingPricing: false,
      unpricedModels: [],
    });
    expect(missingPricingFromParsed({ hasMissingPricing: false, unpricedModels: [] })).toEqual({
      hasMissingPricing: false,
      unpricedModels: [],
    });
    expect(
      missingPricingFromParsed({
        hasMissingPricing: false,
        unpricedModels: ['model-b', 'model-a', 'model-a', '', '   '],
      })
    ).toEqual({
      hasMissingPricing: true,
      unpricedModels: ['model-a', 'model-b'],
    });
    expect(missingPricingFromParsed({ hasMissingPricing: true, unpricedModels: [] })).toEqual({
      hasMissingPricing: true,
      unpricedModels: [],
    });
    expect(missingPricingFromParsed({ hasMissingPricing: false, unpricedModels: ['   '] })).toEqual({
      hasMissingPricing: false,
      unpricedModels: [],
    });
  });

  it('summarizeEntryMissingPricing scans entries, models, breakdowns and nested agents', () => {
    expect(summarizeEntryMissingPricing([])).toEqual({
      hasMissingPricing: false,
      unpricedModels: [],
    });

    const entries: DayEntry[] = [
      makeEntry({
        missingPricing: true,
        unpricedModels: ['model-b'],
        modelsUsed: ['model-a', 'model-b'],
        modelBreakdowns: [makeModel({ modelName: 'model-c', missingPricing: true })],
      }),
      makeEntry({
        modelBreakdowns: [
          makeModel({ modelName: 'model-d', missingPricing: true }),
          makeModel({ modelName: 'model-e' }),
        ],
      }),
      makeEntry({
        models: {
          'model-f': { inputTokens: 0, outputTokens: 0, missingPricing: true },
          'model-g': { inputTokens: 0, outputTokens: 0 },
        },
      }),
      makeEntry({
        totalTokens: 5,
        agents: [
          {
            agent: 'claude',
            totalTokens: 5,
            missingPricing: true,
            modelBreakdowns: [makeModel({ modelName: 'model-h', missingPricing: true })],
          },
        ],
      }),
      makeEntry({ unpricedModels: ['model-i', 'model-b'] }),
    ];
    const summary = summarizeEntryMissingPricing(entries);
    expect(summary.hasMissingPricing).toBe(true);
    expect(summary.unpricedModels).toEqual([
      'model-a',
      'model-b',
      'model-c',
      'model-d',
      'model-f',
      'model-h',
      'model-i',
    ]);

    const flagOnly = summarizeEntryMissingPricing([makeEntry({ missingPricing: true })]);
    expect(flagOnly).toEqual({ hasMissingPricing: true, unpricedModels: [] });

    const blank = summarizeEntryMissingPricing([
      makeEntry({
        unpricedModels: ['', '   '],
        modelBreakdowns: [makeModel({ modelName: '   ', missingPricing: true })],
      }),
    ]);
    expect(blank).toEqual({ hasMissingPricing: true, unpricedModels: [] });

    const agentBreakdownOnly = summarizeEntryMissingPricing([
      makeEntry({
        totalTokens: 5,
        agents: [{ agent: 'codex', totalTokens: 5, unpricedModels: ['model-agent'] }],
      }),
    ]);
    expect(agentBreakdownOnly).toEqual({
      hasMissingPricing: true,
      unpricedModels: ['model-agent'],
    });
  });

  it('summarizeReportMissingPricing combines CLI JSON and entries, and merges summaries', () => {
    const summary = summarizeReportMissingPricing(
      {
        missingPricing: true,
        unpricedModels: ['model-top'],
        totals: { unpricedModels: ['model-total'] },
      },
      [makeEntry({ modelBreakdowns: [makeModel({ modelName: 'model-entry', missingPricing: true })] })]
    );
    expect(summary).toEqual({
      hasMissingPricing: true,
      unpricedModels: ['model-entry', 'model-top', 'model-total'],
    });

    expect(mergeMissingPricingSummaries()).toEqual({
      hasMissingPricing: false,
      unpricedModels: [],
    });
    expect(
      mergeMissingPricingSummaries(
        null,
        { hasMissingPricing: false, unpricedModels: ['model-b'] },
        undefined,
        { hasMissingPricing: true, unpricedModels: ['model-a', 'model-b'] }
      )
    ).toEqual({ hasMissingPricing: true, unpricedModels: ['model-a', 'model-b'] });
  });

  it('collectPartialInputWarnings keeps unique stderr diagnostics from successful runs', () => {
    const results = [
      makeResult({ success: true, stderr: 'Warning A\n' }),
      makeResult({ success: true, stderr: 'Warning A\n' }),
      makeResult({ success: true, stderr: 'Warning A' }),
      makeResult({ success: true, stderr: '   ' }),
      makeResult({ success: true, stderr: '' }),
      makeResult({ success: false, stderr: 'Failed B' }),
      makeResult({ success: true, stderr: 'Warning C' }),
      null,
      undefined,
    ];
    expect(collectPartialInputWarnings(results)).toEqual(['Warning A\n', 'Warning C']);
    expect(collectPartialInputWarnings([])).toEqual([]);
  });
});

describe('report-errors mapping', () => {
  it('maps null and invalidOutput failures to the invalid JSON message', () => {
    expect(describeReportFailure(null, tEn)).toBe(tEn('reportError.invalidJson'));
    expect(describeReportFailure(null, tEn)).toBe('Invalid JSON from CLI');

    const invalidOutput: ReportFailure = {
      ...makeResult({ success: false, exitCode: 1, stderr: 'synthetic syntax error' }),
      failureKind: 'invalidOutput',
    };
    expect(describeReportFailure(invalidOutput, tEn)).toBe('Invalid JSON from CLI');

    const invalidWithCode: ReportFailure = {
      ...makeResult({ success: false, errorCode: 'invalidAgent' }),
      failureKind: 'invalidOutput',
    };
    expect(describeReportFailure(invalidWithCode, tEn)).toBe('Invalid JSON from CLI');
  });

  it('maps CLI error codes to localized messages', () => {
    const cases: Array<[CliErrorCode, string]> = [
      ['invalidAgent', 'Invalid agent.'],
      ['invalidPeriod', 'Invalid period.'],
      ['invalidOptions', 'Invalid report options.'],
      ['unsupportedAgent', 'Agent not supported by CLI.'],
    ];
    for (const [errorCode, message] of cases) {
      const result = makeResult({
        success: false,
        exitCode: 1,
        stderr: 'synthetic stderr',
        errorCode,
      });
      expect(describeReportFailure(result, tEn)).toBe(message);
    }
  });

  it('maps exception, execution and success fallbacks with compact diagnostics', () => {
    const exception = failureFromException(new Error('boom'));
    expect(exception.failureKind).toBe('exception');
    expect(describeReportFailure(exception, tEn)).toBe('Request failed: boom');

    const emptyException: ReportFailure = {
      ...makeResult({ success: false, exitCode: -1, stderr: '   ' }),
      failureKind: 'exception',
    };
    expect(describeReportFailure(emptyException, tEn)).toBe('Request failed');

    const longException: ReportFailure = {
      ...makeResult({ success: false, exitCode: -1, stderr: 'x'.repeat(500) }),
      failureKind: 'exception',
    };
    expect(describeReportFailure(longException, tEn)).toBe(
      `Request failed: ${'x'.repeat(400)}…`
    );

    const execution = makeResult({ success: false, exitCode: 2, stderr: 'bad input' });
    expect(describeReportFailure(execution, tEn)).toBe('Exit code: 2: bad input');

    const executionNoStderr = makeResult({ success: false, exitCode: 2, stderr: '   ' });
    expect(describeReportFailure(executionNoStderr, tEn)).toBe('Exit code: 2');

    expect(describeReportFailure(makeResult({ success: true }), tEn)).toBe(
      'Invalid JSON from CLI'
    );
  });

  it('derives loaded, loading, error and idle statuses', () => {
    const success = makeResult({ success: true });
    const failure: ReportFailure = {
      ...makeResult({ success: false, exitCode: 1 }),
      failureKind: 'exception',
    };

    expect(deriveReportStatus(success, true, false, null)).toBe('ready');
    expect(deriveReportStatus(success, false, true, null)).toBe('loading');
    expect(deriveReportStatus(null, false, false, null)).toBe('loading');
    expect(deriveReportStatus(success, false, false, failure)).toBe('error');
    expect(deriveReportStatus(failure, false, false, null)).toBe('error');

    expect(deriveIdleReportStatus(null, false, false, null)).toBe('idle');
    expect(deriveIdleReportStatus(success, true, false, null)).toBe('ready');
    expect(deriveIdleReportStatus(success, false, true, null)).toBe('loading');
    expect(deriveIdleReportStatus(null, false, false, failure)).toBe('error');
  });
});
