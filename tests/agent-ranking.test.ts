import { describe, expect, it } from 'vitest';
import type { AgentBreakdown, DayEntry } from '@shared/report-types';
import {
  ALL_AGENTS,
  AVAILABLE_AGENTS,
  createFallbackReportCapabilities,
} from '@shared/constants';
import type { ReportCapabilities, ReportOptions } from '@shared/types';
import { buildReportArgs, resolveReportRequest } from '@shared/report-request';
import { buildAgentRanking, normalizeSupportedAgents } from '@renderer/utils/agent-ranking';
import { cacheKey } from '@renderer/utils/report-cache';
import { buildDashboardReportOptions } from '@renderer/utils/dashboard-query-plan';
import { makeAgentRow, makeEntry } from './fixtures';

function makeCapabilities(
  optionOverrides: Partial<ReportCapabilities['options']> = {},
  overrides: Partial<Omit<ReportCapabilities, 'options'>> = {}
): ReportCapabilities {
  return {
    agent: 'claude',
    periods: ['daily', 'weekly', 'monthly', 'session', 'blocks'],
    period: 'daily',
    periodSupported: true,
    resolved: true,
    ...overrides,
    options: {
      json: true,
      since: true,
      until: true,
      project: false,
      byAgent: false,
      flags: ['--json', '--since', '--until'],
      ...optionOverrides,
    },
  };
}

describe('buildAgentRanking', () => {
  it('ranks active agents by tokens and aggregates finite costs', () => {
    const entries = [
      makeEntry({
        date: '2026-12-20',
        totalTokens: 100,
        agents: [
          makeAgentRow({ agent: 'claude', totalTokens: 60, totalCost: 1.2 }),
          makeAgentRow({ agent: 'codex', totalTokens: 40, totalCost: undefined, costUSD: 0.8 }),
        ],
      }),
      makeEntry({
        date: '2026-12-21',
        totalTokens: 50,
        agents: [
          makeAgentRow({ agent: 'claude', totalTokens: 50, totalCost: 0.5 }),
          makeAgentRow({ agent: 'codex', totalTokens: 0, totalCost: 0 }),
          makeAgentRow({ agent: 'gemini', totalTokens: 0, totalCost: 0 }),
        ],
      }),
    ];

    const ranking = buildAgentRanking(entries, [
      'claude',
      'codex',
      'all',
      '',
      '   ',
      'gemini',
      'claude',
    ]);
    expect(ranking).toEqual({
      complete: true,
      rows: [
        { agent: 'claude', totalTokens: 110, totalCost: 1.7 },
        { agent: 'codex', totalTokens: 40, totalCost: 0.8 },
      ],
      activeAgents: ['claude', 'codex'],
      activeCount: 2,
      supportedAgents: ['claude', 'codex', 'gemini'],
      supportedCount: 3,
    });
  });

  it('treats empty and zero-usage entries as complete with no rows', () => {
    expect(buildAgentRanking([])).toMatchObject({
      complete: true,
      rows: [],
      activeAgents: [],
      activeCount: 0,
    });
    expect(buildAgentRanking([]).supportedAgents).toEqual([...AVAILABLE_AGENTS]);
    expect(buildAgentRanking([]).supportedCount).toBe(AVAILABLE_AGENTS.length);

    const zeroEntries = [
      makeEntry({ totalTokens: 0 }),
      makeEntry({ totalTokens: 0, agents: [] }),
      makeEntry({
        totalTokens: 0,
        agents: [
          makeAgentRow({ agent: 'claude', totalTokens: 0, totalCost: 0 }),
          makeAgentRow({ agent: ALL_AGENTS, totalTokens: 0, totalCost: 0 }),
          makeAgentRow({ agent: '', totalTokens: 0, totalCost: 0 }),
          makeAgentRow({ agent: '   ', totalTokens: 0, totalCost: 0 }),
        ],
      }),
    ];
    const zeroRanking = buildAgentRanking(zeroEntries, ['claude']);
    expect(zeroRanking).toEqual({
      complete: true,
      rows: [],
      activeAgents: [],
      activeCount: 0,
      supportedAgents: ['claude'],
      supportedCount: 1,
    });
  });

  it('returns incomplete when entry totalTokens is missing, negative or non-finite', () => {
    const missingTotal = makeEntry({ totalTokens: 100 });
    delete (missingTotal as Partial<DayEntry>).totalTokens;
    const invalidEntries = [
      missingTotal,
      makeEntry({ totalTokens: -5 }),
      makeEntry({ totalTokens: Number.NaN }),
      makeEntry({ totalTokens: Number.POSITIVE_INFINITY }),
    ];

    for (const entry of invalidEntries) {
      const ranking = buildAgentRanking([entry], ['claude']);
      expect(ranking).toEqual({
        complete: false,
        rows: [],
        activeAgents: [],
        activeCount: 0,
        supportedAgents: ['claude'],
        supportedCount: 1,
      });
    }
  });

  it('validates zero-total entries with agents arrays and skips all-zero rows', () => {
    const invalidZeroCases: Array<[string, DayEntry]> = [
      [
        'non-array agents',
        makeEntry({
          totalTokens: 0,
          agents: 'invalid' as unknown as DayEntry['agents'],
        }),
      ],
      [
        'non-object row',
        makeEntry({
          totalTokens: 0,
          agents: [null as unknown as AgentBreakdown],
        }),
      ],
      [
        'positive tokens with zero entry total',
        makeEntry({
          totalTokens: 0,
          agents: [makeAgentRow({ agent: 'claude', totalTokens: 1, totalCost: 0 })],
        }),
      ],
      [
        'positive tokens on ignored agent id',
        makeEntry({
          totalTokens: 0,
          agents: [makeAgentRow({ agent: ALL_AGENTS, totalTokens: 5, totalCost: 0 })],
        }),
      ],
      [
        'negative agent tokens',
        makeEntry({
          totalTokens: 0,
          agents: [makeAgentRow({ agent: 'claude', totalTokens: -1, totalCost: 0 })],
        }),
      ],
      [
        'non-finite agent tokens',
        makeEntry({
          totalTokens: 0,
          agents: [makeAgentRow({ agent: 'claude', totalTokens: Number.NaN, totalCost: 0 })],
        }),
      ],
      [
        'missing agent tokens',
        makeEntry({
          totalTokens: 0,
          agents: [
            { agent: 'claude', totalCost: 0 } as unknown as AgentBreakdown,
          ],
        }),
      ],
      [
        'non-string agent identifier',
        makeEntry({
          totalTokens: 0,
          agents: [
            makeAgentRow({ agent: 123 as unknown as string, totalTokens: 0, totalCost: 0 }),
          ],
        }),
      ],
    ];

    for (const [label, entry] of invalidZeroCases) {
      const ranking = buildAgentRanking([entry], ['claude']);
      expect(ranking.complete, label).toBe(false);
      expect(ranking.rows, label).toEqual([]);
    }

    const zeroWithIgnoredRows = buildAgentRanking(
      [
        makeEntry({
          totalTokens: 0,
          agents: [
            makeAgentRow({ agent: 'all', totalTokens: 0, totalCost: 0 }),
            makeAgentRow({ agent: '   ', totalTokens: 0, totalCost: 0 }),
            makeAgentRow({ agent: 'unknown', totalTokens: 0, totalCost: 0 }),
          ],
        }),
      ],
      ['claude']
    );
    expect(zeroWithIgnoredRows.complete).toBe(true);
    expect(zeroWithIgnoredRows.rows).toEqual([]);
  });

  it('filters all/blank/unknown agent identifiers and zero-usage rows', () => {
    const entry = makeEntry({
      totalTokens: 100,
      agents: [
        makeAgentRow({ agent: 'claude', totalTokens: 100, totalCost: 1 }),
        makeAgentRow({ agent: ALL_AGENTS, totalTokens: 0, totalCost: 0 }),
        makeAgentRow({ agent: 'ALL', totalTokens: 0, totalCost: 0 }),
        makeAgentRow({ agent: '', totalTokens: 0 }),
        makeAgentRow({ agent: '   ', totalTokens: 0 }),
        makeAgentRow({ agent: '   all   ', totalTokens: 0 }),
      ],
    });
    const ranking = buildAgentRanking([entry], ['claude']);
    expect(ranking.complete).toBe(true);
    expect(ranking.rows).toEqual([{ agent: 'claude', totalTokens: 100, totalCost: 1 }]);
    expect(ranking.activeAgents).toEqual(['claude']);
    expect(ranking.activeCount).toBe(1);

    const allWithTokens = buildAgentRanking(
      [
        makeEntry({
          totalTokens: 100,
          agents: [
            makeAgentRow({ agent: 'all', totalTokens: 60, totalCost: 0.5 }),
            makeAgentRow({ agent: 'claude', totalTokens: 40, totalCost: 1 }),
          ],
        }),
      ],
      ['claude']
    );
    expect(allWithTokens.complete).toBe(false);
    expect(allWithTokens.rows).toEqual([]);
    expect(allWithTokens.activeAgents).toEqual([]);
    expect(allWithTokens.activeCount).toBe(0);
  });

  it('returns incomplete for any positive-total entry with missing or non-covering agents', () => {
    const validEntry = makeEntry({
      totalTokens: 100,
      agents: [makeAgentRow({ agent: 'claude', totalTokens: 100, totalCost: 1 })],
    });
    const cases: Array<[string, DayEntry[]]> = [
      ['missing agents array', [makeEntry({ totalTokens: 100 })]],
      [
        'non-array agents',
        [makeEntry({ totalTokens: 100, agents: 'invalid' as unknown as DayEntry['agents'] })],
      ],
      [
        'malformed agent row',
        [
          makeEntry({
            totalTokens: 100,
            agents: [null as unknown as AgentBreakdown],
          }),
        ],
      ],
      [
        'sum below entry total',
        [
          makeEntry({
            totalTokens: 100,
            agents: [makeAgentRow({ agent: 'claude', totalTokens: 60 })],
          }),
        ],
      ],
      [
        'sum above entry total',
        [
          makeEntry({
            totalTokens: 100,
            agents: [makeAgentRow({ agent: 'claude', totalTokens: 110 })],
          }),
        ],
      ],
      [
        'non-finite agent tokens',
        [
          makeEntry({
            totalTokens: 100,
            agents: [makeAgentRow({ agent: 'claude', totalTokens: Number.NaN })],
          }),
        ],
      ],
      [
        'negative agent tokens',
        [
          makeEntry({
            totalTokens: 100,
            agents: [
              makeAgentRow({ agent: 'claude', totalTokens: -10, totalCost: 1 }),
              makeAgentRow({ agent: 'other', totalTokens: 110, totalCost: 1 }),
            ],
          }),
        ],
      ],
      ['second entry missing agents', [validEntry, makeEntry({ totalTokens: 5 })]],
      [
        'dropped ignored row with positive tokens even when valid rows cover the total',
        [
          makeEntry({
            totalTokens: 100,
            agents: [
              makeAgentRow({ agent: 'claude', totalTokens: 100, totalCost: 1 }),
              makeAgentRow({ agent: ALL_AGENTS, totalTokens: 60, totalCost: 0 }),
            ],
          }),
        ],
      ],
      [
        'non-string agent identifier',
        [
          makeEntry({
            totalTokens: 100,
            agents: [
              makeAgentRow({ agent: 42 as unknown as string, totalTokens: 100, totalCost: 1 }),
            ],
          }),
        ],
      ],
    ];

    for (const [label, entries] of cases) {
      const ranking = buildAgentRanking(entries, ['claude']);
      expect(ranking.complete, label).toBe(false);
      expect(ranking.rows, label).toEqual([]);
      expect(ranking.activeAgents, label).toEqual([]);
      expect(ranking.activeCount, label).toBe(0);
      expect(ranking.supportedAgents, label).toEqual(['claude']);
      expect(ranking.supportedCount, label).toBe(1);
    }

    const withinEpsilon = buildAgentRanking([
      makeEntry({
        totalTokens: 100,
        agents: [makeAgentRow({ agent: 'claude', totalTokens: 99.9999995, totalCost: 1 })],
      }),
    ]);
    expect(withinEpsilon.complete).toBe(true);
  });

  it('sorts ties by cost descending then agent name, keeping missing costs undefined', () => {
    const entry = makeEntry({
      totalTokens: 400,
      agents: [
        makeAgentRow({ agent: 'beta', totalTokens: 100, totalCost: 2 }),
        makeAgentRow({ agent: 'alpha', totalTokens: 100, totalCost: 5 }),
        makeAgentRow({ agent: 'gamma', totalTokens: 100, totalCost: undefined }),
        makeAgentRow({ agent: 'delta', totalTokens: 100, totalCost: undefined }),
      ],
    });
    const ranking = buildAgentRanking([entry], ['alpha', 'beta', 'gamma', 'delta']);
    expect(ranking.complete).toBe(true);
    expect(ranking.rows.map((row) => row.agent)).toEqual(['alpha', 'beta', 'delta', 'gamma']);
    expect(ranking.rows[0]).toEqual({ agent: 'alpha', totalTokens: 100, totalCost: 5 });
    expect(ranking.rows[1]).toEqual({ agent: 'beta', totalTokens: 100, totalCost: 2 });
    expect(ranking.rows[2]).toEqual({ agent: 'delta', totalTokens: 100 });
    expect('totalCost' in ranking.rows[2]).toBe(false);
    expect('totalCost' in ranking.rows[3]).toBe(false);

    const mixedCost = buildAgentRanking(
      [
        makeEntry({
          totalTokens: 100,
          agents: [makeAgentRow({ agent: 'claude', totalTokens: 100, totalCost: 1 })],
        }),
        makeEntry({
          totalTokens: 50,
          agents: [makeAgentRow({ agent: 'claude', totalTokens: 50, totalCost: undefined })],
        }),
      ],
      ['claude']
    );
    expect(mixedCost.complete).toBe(true);
    expect(mixedCost.rows).toEqual([{ agent: 'claude', totalTokens: 150 }]);
    expect(mixedCost.rows[0].totalCost).toBeUndefined();
  });
});

describe('normalizeSupportedAgents', () => {
  it('trims, drops blank/all entries, dedupes in order and keeps explicit empty arrays', () => {
    expect(
      normalizeSupportedAgents([
        '  claude  ',
        'codex',
        '',
        '   ',
        'ALL',
        'all',
        ' claude ',
        ' Gemini ',
        'codex',
        'Opencode',
        'opencode',
      ])
    ).toEqual(['claude', 'codex', 'Gemini', 'Opencode', 'opencode']);

    expect(normalizeSupportedAgents([])).toEqual([]);
    expect(normalizeSupportedAgents(['all', '', '   ', 'ALL'])).toEqual([]);
    expect(normalizeSupportedAgents(undefined)).toEqual([...AVAILABLE_AGENTS]);
    expect(normalizeSupportedAgents(null)).toEqual([...AVAILABLE_AGENTS]);
    expect(normalizeSupportedAgents('not-an-array')).toEqual([...AVAILABLE_AGENTS]);
  });

  it('falls back to AVAILABLE_AGENTS on empty IPC results only when requested', () => {
    expect(normalizeSupportedAgents([], { fallbackWhenEmpty: true })).toEqual([
      ...AVAILABLE_AGENTS,
    ]);
    expect(
      normalizeSupportedAgents(['all', '', '   '], { fallbackWhenEmpty: true })
    ).toEqual([...AVAILABLE_AGENTS]);
    expect(
      normalizeSupportedAgents(null, { fallbackWhenEmpty: true })
    ).toEqual([...AVAILABLE_AGENTS]);
    expect(
      normalizeSupportedAgents([' claude ', 'claude', 'ALL'], { fallbackWhenEmpty: true })
    ).toEqual(['claude']);
    expect(
      normalizeSupportedAgents([], { fallbackWhenEmpty: false })
    ).toEqual([]);
  });
});

describe('byAgent capability filtering and cache keys', () => {
  const fullOptions: ReportOptions = {
    agent: 'claude',
    period: 'daily',
    since: '2026-12-01',
    until: '2026-12-24',
    project: 'synthetic-project',
    byAgent: true,
    json: true,
  };

  it('buildReportArgs only emits --by-agent when requested and supported', () => {
    expect(
      buildReportArgs(fullOptions, makeCapabilities({ byAgent: true, project: true }))
    ).toEqual([
      'claude',
      'daily',
      '--since',
      '2026-12-01',
      '--until',
      '2026-12-24',
      '--project',
      'synthetic-project',
      '--by-agent',
      '--json',
    ]);
    expect(
      buildReportArgs(fullOptions, makeCapabilities({ byAgent: false, project: true }))
    ).toEqual([
      'claude',
      'daily',
      '--since',
      '2026-12-01',
      '--until',
      '2026-12-24',
      '--project',
      'synthetic-project',
      '--json',
    ]);
    expect(
      buildReportArgs(
        { period: 'daily', byAgent: false, json: true },
        makeCapabilities({ byAgent: true })
      )
    ).toEqual(['daily', '--json']);
    expect(
      buildReportArgs(
        { agent: ALL_AGENTS, period: 'daily', project: 'synthetic-project', byAgent: true, json: false },
        makeCapabilities({ byAgent: true, project: false })
      )
    ).toEqual(['daily', '--by-agent']);
  });

  it('resolveReportRequest sanitizes byAgent and other unsupported option flags', () => {
    const capabilities = makeCapabilities({ byAgent: true, project: true });
    const resolved = resolveReportRequest({
      agent: 'claude',
      period: 'daily',
      since: '2026-12-01',
      until: '2026-12-24',
      project: 'synthetic-project',
      byAgent: true,
      asJson: true,
      capabilities,
    });
    expect(resolved).toEqual({
      options: {
        agent: 'claude',
        period: 'daily',
        json: true,
        since: '2026-12-01',
        until: '2026-12-24',
        project: 'synthetic-project',
        byAgent: true,
      },
      args: [
        'claude',
        'daily',
        '--since',
        '2026-12-01',
        '--until',
        '2026-12-24',
        '--project',
        'synthetic-project',
        '--by-agent',
        '--json',
      ],
      command:
        'ccusage claude daily --since 2026-12-01 --until 2026-12-24 --project synthetic-project --by-agent --json',
      effectivePeriod: 'daily',
      jsonSupported: true,
    });

    const filtered = resolveReportRequest({
      agent: ALL_AGENTS,
      period: 'daily',
      since: '2026-12-01',
      until: '2026-12-24',
      project: 'synthetic-project',
      byAgent: true,
      asJson: true,
      capabilities: makeCapabilities({ byAgent: false, project: false }, { agent: 'codex' }),
    });
    expect(filtered?.options).toEqual({
      period: 'daily',
      json: true,
      since: '2026-12-01',
      until: '2026-12-24',
    });
    expect('agent' in (filtered?.options ?? {})).toBe(false);
    expect('project' in (filtered?.options ?? {})).toBe(false);
    expect('byAgent' in (filtered?.options ?? {})).toBe(false);
    expect(filtered?.args).toEqual([
      'daily',
      '--since',
      '2026-12-01',
      '--until',
      '2026-12-24',
      '--json',
    ]);
  });

  it('resolveReportRequest handles pending, unsupported, mismatched periods and fallback capabilities', () => {
    expect(
      resolveReportRequest({ period: 'daily', asJson: true, capabilities: null })
    ).toBeNull();
    expect(
      resolveReportRequest({
        period: 'daily',
        asJson: true,
        capabilities: makeCapabilities({}, { periodSupported: false }),
      })
    ).toBeNull();
    expect(
      resolveReportRequest({
        period: 'weekly',
        asJson: true,
        capabilities: makeCapabilities({}, { period: 'daily' }),
      })
    ).toBeNull();

    const fallback = createFallbackReportCapabilities('claude', 'daily');
    const resolvedFallback = resolveReportRequest({
      agent: 'claude',
      period: 'daily',
      project: 'synthetic-project',
      byAgent: true,
      asJson: true,
      capabilities: fallback,
    });
    expect(resolvedFallback?.options).toEqual({
      agent: 'claude',
      period: 'daily',
      json: true,
    });
    expect(resolvedFallback?.args).toEqual(['claude', 'daily', '--json']);
    expect(resolvedFallback?.jsonSupported).toBe(true);
    expect(resolvedFallback?.effectivePeriod).toBe('daily');
  });

  it('cacheKey distinguishes byAgent from omitted/false and stays stable', () => {
    const base: ReportOptions = {
      agent: 'claude',
      period: 'daily',
      since: '2026-12-01',
      until: '2026-12-24',
      json: true,
    };
    const withByAgent = cacheKey({ ...base, byAgent: true });
    expect(withByAgent).not.toBe(cacheKey(base));
    expect(withByAgent).not.toBe(cacheKey({ ...base, byAgent: false }));
    expect(withByAgent).toBe(cacheKey({ ...base, byAgent: true }));
    expect(cacheKey(base)).toBe(cacheKey({ ...base, byAgent: false }));
  });

  it('buildDashboardReportOptions only adds byAgent for all-agents queries', () => {
    const window = { since: '2026-12-01', until: '2026-12-24' };
    expect(buildDashboardReportOptions(null, undefined, true)).toBeNull();

    const allAgents = buildDashboardReportOptions(window, undefined, true);
    expect(allAgents).toEqual({
      agent: undefined,
      period: 'daily',
      json: true,
      byAgent: true,
      since: '2026-12-01',
      until: '2026-12-24',
    });

    const agentSpecific = buildDashboardReportOptions(window, 'claude', false);
    expect(agentSpecific).toEqual({
      agent: 'claude',
      period: 'daily',
      json: true,
      since: '2026-12-01',
      until: '2026-12-24',
    });
    expect('byAgent' in (agentSpecific ?? {})).toBe(false);

    const allAgentsWithoutFlag = buildDashboardReportOptions(window, undefined, false);
    expect('byAgent' in (allAgentsWithoutFlag ?? {})).toBe(false);
  });
});
