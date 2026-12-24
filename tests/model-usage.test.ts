import { describe, expect, it } from 'vitest';
import type { DayEntry, ModelBreakdown } from '@shared/report-types';
import { aggregateEntries, buildStackedBarData } from '@renderer/utils/chart-helpers';
import {
  describeModelTokenCoverage,
  formatCoveragePercent,
  getModelBreakdownTokens,
  mergeModelBreakdownValues,
  normalizeModelBreakdowns,
  resolveModelTokens,
  summarizeModelTokenCoverage,
} from '@renderer/utils/model-usage';
import { buildDayDetail, buildMonthDetail } from '@renderer/utils/day-detail';
import { makeEntry, makeModel, tEn, tZh } from './fixtures';

describe('resolveModelTokens', () => {
  it('prefers a finite kernel totalTokens over components and reasoning', () => {
    expect(resolveModelTokens({ totalTokens: 100, inputTokens: 10, outputTokens: 5 })).toEqual({
      tokens: 100,
      complete: true,
      source: 'total',
    });
    expect(resolveModelTokens({ totalTokens: 0, inputTokens: 10, outputTokens: 5 })).toEqual({
      tokens: 0,
      complete: true,
      source: 'total',
    });
    expect(
      resolveModelTokens({
        totalTokens: 100,
        inputTokens: 20,
        outputTokens: 30,
        cacheReadTokens: 10,
        cacheCreationTokens: 5,
        reasoningOutputTokens: 15,
      })
    ).toEqual({ tokens: 100, complete: true, source: 'total' });
    expect(
      resolveModelTokens({ totalTokens: Number.NaN, inputTokens: 5, outputTokens: 3 })
    ).toEqual({ tokens: 8, complete: false, source: 'partial' });
  });

  it('sums all four components without adding reasoningOutputTokens', () => {
    expect(
      resolveModelTokens({
        inputTokens: 20,
        outputTokens: 30,
        cacheReadTokens: 10,
        cacheCreationTokens: 5,
      })
    ).toEqual({ tokens: 65, complete: true, source: 'components' });
    expect(
      resolveModelTokens({
        inputTokens: 20,
        outputTokens: 30,
        cacheReadTokens: 10,
        cacheCreationTokens: 5,
        reasoningOutputTokens: 15,
      })
    ).toEqual({ tokens: 65, complete: true, source: 'components' });
    expect(
      getModelBreakdownTokens(
        makeModel({
          modelName: 'model-a',
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 2,
          cacheCreationTokens: 1,
        })
      )
    ).toEqual({ tokens: 18, complete: true, source: 'components' });
  });

  it('marks missing cache fields partial and missing input/output unavailable', () => {
    expect(resolveModelTokens({ inputTokens: 20, outputTokens: 30 })).toEqual({
      tokens: 50,
      complete: false,
      source: 'partial',
    });
    expect(
      resolveModelTokens({ inputTokens: 20, outputTokens: 30, cacheReadTokens: 10 })
    ).toEqual({ tokens: 60, complete: false, source: 'partial' });
    expect(
      resolveModelTokens({
        inputTokens: 20,
        outputTokens: 30,
        cacheCreationTokens: 5,
        reasoningOutputTokens: 9,
      })
    ).toEqual({ tokens: 55, complete: false, source: 'partial' });
    expect(resolveModelTokens({})).toEqual({
      tokens: null,
      complete: false,
      source: 'unavailable',
    });
    expect(resolveModelTokens({ inputTokens: 20, cacheReadTokens: 10 })).toEqual({
      tokens: null,
      complete: false,
      source: 'unavailable',
    });
    expect(
      resolveModelTokens({ inputTokens: '20' as unknown as number, outputTokens: 30 })
    ).toEqual({ tokens: null, complete: false, source: 'unavailable' });
  });
});

describe('normalizeModelBreakdowns and merging', () => {
  it('clones breakdowns, preserves optional fields and converts Codex models', () => {
    const rawBreakdown = makeModel({
      modelName: 'model-a',
      inputTokens: 10,
      outputTokens: 5,
      cost: 1,
      totalTokens: 20,
      cacheReadTokens: 8,
      missingPricing: true,
    });
    const normalized = normalizeModelBreakdowns({ modelBreakdowns: [rawBreakdown] });
    expect(normalized[0]).toEqual({
      modelName: 'model-a',
      inputTokens: 10,
      outputTokens: 5,
      cost: 1,
      totalTokens: 20,
      cacheReadTokens: 8,
      missingPricing: true,
    });
    expect('cacheCreationTokens' in normalized[0]).toBe(false);
    expect(normalized[0]).not.toBe(rawBreakdown);
    normalized[0].inputTokens = 999;
    expect(rawBreakdown.inputTokens).toBe(10);

    const fromModels = normalizeModelBreakdowns({
      models: {
        'model-codex': {
          inputTokens: 7,
          outputTokens: 3,
          totalTokens: 10,
          cacheReadTokens: 2,
          costUSD: 0.5,
          missingPricing: false,
        },
        'model-sparse': { inputTokens: 4, outputTokens: 1 },
      },
    });
    expect(fromModels).toEqual([
      {
        modelName: 'model-codex',
        inputTokens: 7,
        outputTokens: 3,
        totalTokens: 10,
        cacheReadTokens: 2,
        cost: 0.5,
        missingPricing: false,
      },
      {
        modelName: 'model-sparse',
        inputTokens: 4,
        outputTokens: 1,
        cost: 0,
      },
    ]);
    expect('cacheCreationTokens' in fromModels[0]).toBe(false);
    expect('totalTokens' in fromModels[1]).toBe(false);
  });

  it('merges complete rows while keeping optional fields undefined if either side lacks them', () => {
    const complete = mergeModelBreakdownValues(
      makeModel({
        modelName: 'model-a',
        inputTokens: 10,
        outputTokens: 5,
        cost: 1,
        cacheReadTokens: 2,
        cacheCreationTokens: 1,
        totalTokens: 18,
      }),
      makeModel({
        modelName: 'model-a',
        inputTokens: 4,
        outputTokens: 1,
        cost: 0.5,
        cacheReadTokens: 3,
        cacheCreationTokens: 2,
        totalTokens: 10,
      })
    );
    expect(complete).toEqual({
      modelName: 'model-a',
      inputTokens: 14,
      outputTokens: 6,
      cost: 1.5,
      cacheReadTokens: 5,
      cacheCreationTokens: 3,
      totalTokens: 28,
    });

    const partial = mergeModelBreakdownValues(
      makeModel({
        modelName: 'model-a',
        inputTokens: 10,
        outputTokens: 5,
        cost: 1,
        cacheReadTokens: 2,
      }),
      makeModel({ modelName: 'model-a', inputTokens: 4, outputTokens: 1, cost: 0.5 })
    );
    expect(partial.inputTokens).toBe(14);
    expect(partial.cost).toBe(1.5);
    expect('cacheReadTokens' in partial).toBe(false);
    expect('cacheCreationTokens' in partial).toBe(false);
    expect('totalTokens' in partial).toBe(false);
  });
});

describe('summarizeModelTokenCoverage', () => {
  it('reports complete coverage when models match entry totals', () => {
    const entry = makeEntry({
      date: '2026-12-01',
      totalTokens: 100,
      modelBreakdowns: [
        makeModel({
          modelName: 'model-a',
          inputTokens: 40,
          outputTokens: 20,
          cacheReadTokens: 30,
          cacheCreationTokens: 10,
          cost: 1,
        }),
      ],
      modelsUsed: ['model-a'],
    });
    expect(summarizeModelTokenCoverage([entry])).toEqual({
      status: 'complete',
      modelTokens: 100,
      totalTokens: 100,
      ratio: 1,
      incompleteDates: [],
      incompleteEntryCount: 0,
      partialModels: [],
      entriesWithoutTotalTokens: 0,
    });
  });

  it('reports partial coverage for missing cache fields and entry total mismatches', () => {
    const mixed = makeEntry({
      date: '2026-12-02',
      totalTokens: 65,
      modelBreakdowns: [
        makeModel({ modelName: 'model-partial', inputTokens: 10, outputTokens: 5, cost: 0.5 }),
        makeModel({
          modelName: 'model-full',
          totalTokens: 50,
          inputTokens: 20,
          outputTokens: 30,
          cost: 1,
        }),
      ],
    });
    const mixedCoverage = summarizeModelTokenCoverage([mixed]);
    expect(mixedCoverage.status).toBe('partial');
    expect(mixedCoverage.modelTokens).toBe(65);
    expect(mixedCoverage.totalTokens).toBe(65);
    expect(mixedCoverage.ratio).toBe(1);
    expect(mixedCoverage.partialModels).toEqual(['model-partial']);
    expect(mixedCoverage.incompleteEntryCount).toBe(1);
    expect(mixedCoverage.incompleteDates).toEqual(['2026-12-02']);

    const mismatch = makeEntry({
      date: '2026-12-03',
      totalTokens: 80,
      modelBreakdowns: [
        makeModel({
          modelName: 'model-full',
          totalTokens: 50,
          inputTokens: 20,
          outputTokens: 30,
          cost: 1,
        }),
      ],
    });
    const mismatchCoverage = summarizeModelTokenCoverage([mismatch]);
    expect(mismatchCoverage.status).toBe('partial');
    expect(mismatchCoverage.modelTokens).toBe(50);
    expect(mismatchCoverage.totalTokens).toBe(80);
    expect(mismatchCoverage.ratio).toBeCloseTo(50 / 80);
    expect(mismatchCoverage.incompleteDates).toEqual(['2026-12-03']);
    expect(mismatchCoverage.incompleteEntryCount).toBe(1);
    expect(mismatchCoverage.partialModels).toEqual([]);
  });

  it('reports missing entry totals, unavailable partial-only data and zero-total ratios', () => {
    expect(summarizeModelTokenCoverage([])).toEqual({
      status: 'unavailable',
      modelTokens: 0,
      totalTokens: null,
      ratio: null,
      incompleteDates: [],
      incompleteEntryCount: 0,
      partialModels: [],
      entriesWithoutTotalTokens: 0,
    });

    const noTotal = makeEntry({
      date: '2026-12-04',
      totalTokens: 0,
      modelBreakdowns: [
        makeModel({
          modelName: 'model-full',
          totalTokens: 40,
          inputTokens: 20,
          outputTokens: 20,
          cost: 1,
        }),
      ],
    });
    delete (noTotal as Partial<DayEntry>).totalTokens;
    const noTotalCoverage = summarizeModelTokenCoverage([noTotal]);
    expect(noTotalCoverage.status).toBe('partial');
    expect(noTotalCoverage.modelTokens).toBe(40);
    expect(noTotalCoverage.totalTokens).toBeNull();
    expect(noTotalCoverage.ratio).toBeNull();
    expect(noTotalCoverage.entriesWithoutTotalTokens).toBe(1);

    const partialOnly = makeEntry({
      date: '2026-12-05',
      totalTokens: 15,
      modelBreakdowns: [
        makeModel({ modelName: 'model-partial', inputTokens: 10, outputTokens: 5, cost: 0.5 }),
      ],
    });
    const partialOnlyCoverage = summarizeModelTokenCoverage([partialOnly]);
    expect(partialOnlyCoverage.status).toBe('unavailable');
    expect(partialOnlyCoverage.modelTokens).toBe(15);
    expect(partialOnlyCoverage.totalTokens).toBe(15);
    expect(partialOnlyCoverage.partialModels).toEqual(['model-partial']);
    expect(partialOnlyCoverage.incompleteEntryCount).toBe(1);
    expect(partialOnlyCoverage.incompleteDates).toEqual(['2026-12-05']);

    const zeroEntry = makeEntry({
      date: '2026-12-06',
      totalTokens: 0,
      modelBreakdowns: [
        makeModel({
          modelName: 'model-zero',
          totalTokens: 0,
          inputTokens: 0,
          outputTokens: 0,
          cost: 0,
        }),
      ],
    });
    const zeroCoverage = summarizeModelTokenCoverage([zeroEntry]);
    expect(zeroCoverage.status).toBe('complete');
    expect(zeroCoverage.ratio).toBe(1);
    expect(zeroCoverage.modelTokens).toBe(0);
    expect(zeroCoverage.totalTokens).toBe(0);
  });

  it('formats coverage percentages and descriptions', () => {
    expect(formatCoveragePercent(0.5)).toBe('50%');
    expect(formatCoveragePercent(0.99999)).toBe('99.99%');
    expect(formatCoveragePercent(1.2)).toBe('120%');
    expect(formatCoveragePercent(Number.NaN)).toBe('—');

    expect(
      describeModelTokenCoverage(
        {
          status: 'complete',
          modelTokens: 100,
          totalTokens: 100,
          ratio: 1,
          incompleteDates: [],
          incompleteEntryCount: 0,
          partialModels: [],
          entriesWithoutTotalTokens: 0,
        },
        tEn
      )
    ).toBeNull();
    expect(
      describeModelTokenCoverage(
        {
          status: 'unavailable',
          modelTokens: 0,
          totalTokens: null,
          ratio: null,
          incompleteDates: [],
          incompleteEntryCount: 0,
          partialModels: [],
          entriesWithoutTotalTokens: 0,
        },
        tEn
      )
    ).toBe(tEn('modelCoverage.unavailable'));
    expect(
      describeModelTokenCoverage(
        {
          status: 'partial',
          modelTokens: 65,
          totalTokens: 65,
          ratio: 1,
          incompleteDates: ['2026-12-02'],
          incompleteEntryCount: 1,
          partialModels: ['model-partial'],
          entriesWithoutTotalTokens: 0,
        },
        tEn
      )
    ).toBe('Model breakdowns cover 100% of total tokens. Some model breakdowns are missing cache fields.');
    expect(
      describeModelTokenCoverage(
        {
          status: 'partial',
          modelTokens: 120,
          totalTokens: 100,
          ratio: 1.2,
          incompleteDates: [],
          incompleteEntryCount: 0,
          partialModels: [],
          entriesWithoutTotalTokens: 0,
        },
        tEn
      )
    ).toBe('Model breakdowns total 120% of recorded tokens.');
  });

  it('distinguishes missing entry totals from zero recorded totals with model tokens', () => {
    expect(tEn('modelCoverage.exceedsZero')).toBe(
      'Model tokens exceed recorded entry totals.'
    );
    expect(tZh('modelCoverage.exceedsZero')).toBe('模型 Token 超过记录总量。');

    const missingTotalEntry = makeEntry({
      date: '2026-12-07',
      totalTokens: 0,
      modelBreakdowns: [
        makeModel({
          modelName: 'model-a',
          totalTokens: 40,
          inputTokens: 20,
          outputTokens: 20,
          cost: 1,
        }),
      ],
    });
    delete (missingTotalEntry as Partial<DayEntry>).totalTokens;
    const missingCoverage = summarizeModelTokenCoverage([missingTotalEntry]);
    expect(missingCoverage.modelTokens).toBe(40);
    expect(missingCoverage.totalTokens).toBeNull();
    expect(missingCoverage.ratio).toBeNull();
    expect(describeModelTokenCoverage(missingCoverage, tEn)).toBe(
      'No entry token totals recorded. Some entries lack a recorded token total.'
    );

    const zeroRecordedEntry = makeEntry({
      date: '2026-12-08',
      totalTokens: 0,
      modelBreakdowns: [
        makeModel({
          modelName: 'model-a',
          totalTokens: 40,
          inputTokens: 20,
          outputTokens: 20,
          cost: 1,
        }),
      ],
    });
    const zeroRecordedCoverage = summarizeModelTokenCoverage([zeroRecordedEntry]);
    expect(zeroRecordedCoverage.modelTokens).toBe(40);
    expect(zeroRecordedCoverage.totalTokens).toBe(0);
    expect(zeroRecordedCoverage.ratio).toBeNull();
    expect(describeModelTokenCoverage(zeroRecordedCoverage, tEn)).toBe(
      'Model tokens exceed recorded entry totals.'
    );
    expect(describeModelTokenCoverage(zeroRecordedCoverage, tEn)).not.toContain(
      'No entry token totals recorded.'
    );
    expect(describeModelTokenCoverage(zeroRecordedCoverage, tZh)).toBe(
      '模型 Token 超过记录总量。'
    );
  });
});

describe('buildStackedBarData', () => {
  it('includes cache read/write and kernel totals in tokens mode', () => {
    const entry = makeEntry({
      date: '2026-12-01',
      totalTokens: 88,
      inputTokens: 20,
      outputTokens: 10,
      totalCost: 2,
      modelBreakdowns: [
        makeModel({
          modelName: 'model-a',
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 20,
          cacheCreationTokens: 3,
          cost: 1,
        }),
        makeModel({
          modelName: 'model-b',
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 50,
          cost: 1,
          reasoningOutputTokens: 7,
        }),
      ],
      modelsUsed: ['model-a', 'model-b'],
    });
    const data = buildStackedBarData(
      [entry],
      ['2026-11-30', '2026-12-01', '2026-12-02'],
      'tokens'
    );
    expect(data.dates).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
    expect(data.models).toEqual(['model-a', 'model-b']);
    expect(data.series).toEqual([
      { name: 'model-a', data: [0, 38, 0] },
      { name: 'model-b', data: [0, 50, 0] },
    ]);
    expect(data.tokensCoverage.status).toBe('complete');
  });

  it('prefers totalTokens over components and never double-counts reasoning tokens', () => {
    const entry = makeEntry({
      date: '2026-12-02',
      totalTokens: 137,
      models: {
        'model-total': {
          totalTokens: 100,
          inputTokens: 20,
          outputTokens: 30,
          cacheReadTokens: 10,
          cacheCreationTokens: 5,
          reasoningOutputTokens: 15,
          cost: 1,
        },
        'model-components': {
          inputTokens: 10,
          outputTokens: 20,
          cacheReadTokens: 5,
          cacheCreationTokens: 2,
          reasoningOutputTokens: 7,
          cost: 2,
        },
      },
      modelsUsed: ['model-total', 'model-components'],
    });
    const data = buildStackedBarData([entry], ['2026-12-02'], 'tokens');
    expect(data.models).toEqual(['model-components', 'model-total']);
    expect(data.series).toEqual([
      { name: 'model-components', data: [37] },
      { name: 'model-total', data: [100] },
    ]);
    expect(data.tokensCoverage.status).toBe('complete');
    expect(data.tokensCoverage.modelTokens).toBe(137);
  });

  it('surfaces partial coverage and hides series when token coverage is unavailable', () => {
    const mixedEntry = makeEntry({
      date: '2026-12-03',
      totalTokens: 65,
      modelBreakdowns: [
        makeModel({ modelName: 'model-partial', inputTokens: 10, outputTokens: 5, cost: 0.5 }),
        makeModel({
          modelName: 'model-full',
          totalTokens: 50,
          inputTokens: 20,
          outputTokens: 30,
          cost: 1,
        }),
      ],
    });
    const mixed = buildStackedBarData([mixedEntry], undefined, 'tokens');
    expect(mixed.tokensCoverage.status).toBe('partial');
    expect(mixed.tokensCoverage.partialModels).toEqual(['model-partial']);
    expect(mixed.series).toEqual([
      { name: 'model-full', data: [50] },
      { name: 'model-partial', data: [15] },
    ]);

    const partialOnly = makeEntry({
      date: '2026-12-04',
      totalTokens: 15,
      modelBreakdowns: [
        makeModel({ modelName: 'model-only-partial', inputTokens: 10, outputTokens: 5, cost: 0.75 }),
      ],
    });
    const unavailable = buildStackedBarData(
      [partialOnly],
      ['2026-12-03', '2026-12-04'],
      'tokens'
    );
    expect(unavailable.tokensCoverage.status).toBe('unavailable');
    expect(unavailable.dates).toEqual(['2026-12-03', '2026-12-04']);
    expect(unavailable.models).toEqual([]);
    expect(unavailable.series).toEqual([]);

    const empty = buildStackedBarData([], ['2026-12-01'], 'tokens');
    expect(empty.tokensCoverage.status).toBe('unavailable');
    expect(empty.dates).toEqual(['2026-12-01']);
    expect(empty.series).toEqual([]);
  });

  it('keeps cost mode series independent of token coverage', () => {
    const partialOnly = makeEntry({
      date: '2026-12-04',
      totalTokens: 15,
      modelBreakdowns: [
        makeModel({ modelName: 'model-only-partial', inputTokens: 10, outputTokens: 5, cost: 0.75 }),
      ],
    });
    const cost = buildStackedBarData(
      [partialOnly],
      ['2026-12-03', '2026-12-04'],
      'cost'
    );
    expect(cost.tokensCoverage.status).toBe('unavailable');
    expect(cost.models).toEqual(['model-only-partial']);
    expect(cost.series).toEqual([{ name: 'model-only-partial', data: [0, 0.75] }]);
  });
});

describe('aggregateEntries immutability', () => {
  it('never mutates or aliases raw daily entries across granularities', () => {
    const entries = [
      makeEntry({
        date: '2026-12-08',
        totalTokens: 10,
        inputTokens: 6,
        outputTokens: 4,
        totalCost: 1,
        modelBreakdowns: [
          makeModel({
            modelName: 'model-a',
            inputTokens: 6,
            outputTokens: 4,
            cost: 0.5,
            cacheReadTokens: 2,
            cacheCreationTokens: 1,
          }),
        ],
        modelsUsed: ['model-a'],
      }),
      makeEntry({
        date: '2026-12-09',
        totalTokens: 20,
        inputTokens: 12,
        outputTokens: 8,
        totalCost: 2,
        modelBreakdowns: [
          makeModel({
            modelName: 'model-a',
            inputTokens: 12,
            outputTokens: 8,
            cost: 1.5,
            totalTokens: 25,
          }),
          makeModel({
            modelName: 'model-b',
            inputTokens: 0,
            outputTokens: 0,
            cost: 0,
            totalTokens: 0,
          }),
        ],
        modelsUsed: ['model-a', 'model-b'],
      }),
    ];
    const snapshot = JSON.parse(JSON.stringify(entries)) as unknown;

    for (const granularity of ['daily', 'weekly', 'monthly'] as const) {
      const result = aggregateEntries(entries, granularity);
      expect(result.length).toBeGreaterThan(0);
      expect(JSON.parse(JSON.stringify(entries))).toEqual(snapshot);
    }

    const daily = aggregateEntries(entries, 'daily');
    expect(daily[0].modelsUsed).not.toBe(entries[0].modelsUsed);
    expect(daily[0].modelBreakdowns[0]).not.toBe(entries[0].modelBreakdowns[0]);
    daily[0].modelsUsed.push('model-mutated');
    daily[0].modelBreakdowns[0].inputTokens = 999;
    expect(entries[0].modelsUsed).toEqual(['model-a']);
    expect(entries[0].modelBreakdowns[0].inputTokens).toBe(6);
    expect(entries[0].modelBreakdowns[0].cacheCreationTokens).toBe(1);

    const weekly = aggregateEntries(entries, 'weekly');
    expect(weekly).toHaveLength(1);
    expect(weekly[0].date).toBe('2026-12-07');
    expect(weekly[0].totalTokens).toBe(30);
    expect(weekly[0].inputTokens).toBe(18);
    expect(weekly[0].outputTokens).toBe(12);
    expect(weekly[0].totalCost).toBe(3);
    expect(weekly[0].modelsUsed).toEqual(['model-a', 'model-b']);
    const weeklyModel = weekly[0].modelBreakdowns.find(
      (item) => item.modelName === 'model-a'
    );
    expect(weeklyModel?.modelName).toBe('model-a');
    expect(JSON.parse(JSON.stringify(entries))).toEqual(snapshot);

    const withNovember = [
      ...entries,
      makeEntry({
        date: '2026-11-30',
        totalTokens: 5,
        inputTokens: 3,
        outputTokens: 2,
        totalCost: 0.25,
      }),
    ];
    const monthly = aggregateEntries(withNovember, 'monthly');
    expect(monthly.map((bucket) => bucket.date)).toEqual(['2026-11-01', '2026-12-01']);
    expect(JSON.parse(JSON.stringify(entries))).toEqual(snapshot);
  });
});

describe('day detail', () => {
  it('confirms zeros for empty entries', () => {
    const detail = buildDayDetail('2026-12-01', []);
    expect(detail).toEqual({
      date: '2026-12-01',
      hasRecord: false,
      totalTokens: { present: true, value: 0 },
      inputTokens: { present: true, value: 0 },
      outputTokens: { present: true, value: 0 },
      cacheReadTokens: { present: true, value: 0 },
      cacheCreationTokens: { present: true, value: 0 },
      cost: { present: true, value: 0 },
      cacheHitRate: { value: null, status: 'noPromptTokens' },
      models: [],
      modelTokenCoverage: {
        status: 'unavailable',
        modelTokens: 0,
        totalTokens: null,
        ratio: null,
        incompleteDates: [],
        incompleteEntryCount: 0,
        partialModels: [],
        entriesWithoutTotalTokens: 0,
      },
      hasMissingPricing: false,
      unpricedModels: [],
    });
  });

  it('builds complete model totals, coverage and cache hit rate', () => {
    const entry = makeEntry({
      date: '2026-12-01',
      totalTokens: 100,
      inputTokens: 60,
      outputTokens: 40,
      totalCost: 0,
      costUSD: 1.25,
      cacheReadTokens: 30,
      cacheCreationTokens: 10,
      modelBreakdowns: [
        makeModel({
          modelName: 'model-full',
          totalTokens: 100,
          inputTokens: 60,
          outputTokens: 40,
          cacheReadTokens: 30,
          cacheCreationTokens: 10,
          cost: 1.25,
        }),
      ],
      modelsUsed: ['model-full'],
    });
    const detail = buildDayDetail('2026-12-01', [entry]);
    expect(detail.hasRecord).toBe(true);
    expect(detail.totalTokens).toEqual({ present: true, value: 100 });
    expect(detail.inputTokens).toEqual({ present: true, value: 60 });
    expect(detail.outputTokens).toEqual({ present: true, value: 40 });
    expect(detail.cacheReadTokens).toEqual({ present: true, value: 30 });
    expect(detail.cacheCreationTokens).toEqual({ present: true, value: 10 });
    expect(detail.cost).toEqual({ present: true, value: 1.25 });
    expect(detail.cacheHitRate.status).toBe('available');
    expect(detail.cacheHitRate.value).toBeCloseTo(30);
    expect(detail.models).toHaveLength(1);
    expect(detail.models[0]).toMatchObject({
      modelName: 'model-full',
      totalTokens: { present: true, value: 100 },
      inputTokens: { present: true, value: 60 },
      outputTokens: { present: true, value: 40 },
      cacheReadTokens: { present: true, value: 30 },
      cacheCreationTokens: { present: true, value: 10 },
      cost: { present: true, value: 1.25 },
    });
    expect(detail.modelTokenCoverage.status).toBe('complete');
    expect(detail.modelTokenCoverage.ratio).toBe(1);
    expect(detail.hasMissingPricing).toBe(false);
    expect(detail.unpricedModels).toEqual([]);
  });

  it('keeps missing model and entry fields present=false instead of zero', () => {
    const partialModel = makeModel({
      modelName: 'model-partial',
      inputTokens: 10,
      outputTokens: 5,
    });
    delete (partialModel as Partial<ModelBreakdown>).cost;
    const entry = makeEntry({
      date: '2026-12-02',
      totalTokens: 15,
      inputTokens: 10,
      outputTokens: 5,
      modelBreakdowns: [partialModel],
      modelsUsed: ['model-partial', 'model-unused'],
    });
    delete (entry as Partial<DayEntry>).totalCost;
    delete (entry as Partial<DayEntry>).costUSD;

    const detail = buildDayDetail('2026-12-02', [entry]);
    expect(detail.hasRecord).toBe(true);
    expect(detail.totalTokens).toEqual({ present: true, value: 15 });
    expect(detail.inputTokens).toEqual({ present: true, value: 10 });
    expect(detail.outputTokens).toEqual({ present: true, value: 5 });
    expect(detail.cacheReadTokens).toEqual({ present: false, value: 0 });
    expect(detail.cacheCreationTokens).toEqual({ present: false, value: 0 });
    expect(detail.cost).toEqual({ present: false, value: 0 });
    expect(detail.cacheHitRate).toEqual({ value: null, status: 'missingFields' });

    const partialRow = detail.models.find((row) => row.modelName === 'model-partial');
    expect(partialRow).toMatchObject({
      totalTokens: { present: false, value: 0 },
      inputTokens: { present: true, value: 10 },
      outputTokens: { present: true, value: 5 },
      cacheReadTokens: { present: false, value: 0 },
      cacheCreationTokens: { present: false, value: 0 },
      cost: { present: false, value: 0 },
    });
    const unusedRow = detail.models.find((row) => row.modelName === 'model-unused');
    expect(unusedRow).toMatchObject({
      totalTokens: { present: false, value: 0 },
      inputTokens: { present: false, value: 0 },
      outputTokens: { present: false, value: 0 },
      cacheReadTokens: { present: false, value: 0 },
      cacheCreationTokens: { present: false, value: 0 },
      cost: { present: false, value: 0 },
    });

    expect(detail.modelTokenCoverage.status).toBe('unavailable');
    expect(detail.modelTokenCoverage.modelTokens).toBe(15);
    expect(detail.modelTokenCoverage.totalTokens).toBe(15);
    expect(detail.modelTokenCoverage.ratio).toBe(1);
    expect(detail.modelTokenCoverage.partialModels).toEqual(['model-partial']);
    expect(detail.modelTokenCoverage.incompleteEntryCount).toBe(1);
    expect(detail.modelTokenCoverage.incompleteDates).toEqual(['2026-12-02']);
  });

  it('reports missing pricing models and prefers Codex models maps with costUSD', () => {
    const breakdownEntry = makeEntry({
      date: '2026-12-03',
      totalTokens: 20,
      inputTokens: 12,
      outputTokens: 8,
      totalCost: 0,
      modelBreakdowns: [
        makeModel({ modelName: 'model-b', inputTokens: 12, outputTokens: 8, cost: 0, missingPricing: true }),
        makeModel({ modelName: 'model-a', inputTokens: 0, outputTokens: 0, cost: 0, missingPricing: true }),
      ],
      modelsUsed: ['model-a', 'model-b'],
    });
    const breakdownDetail = buildDayDetail('2026-12-03', [breakdownEntry]);
    expect(breakdownDetail.hasMissingPricing).toBe(true);
    expect(breakdownDetail.unpricedModels).toEqual(['model-a', 'model-b']);
    expect(breakdownDetail.models.find((row) => row.modelName === 'model-a')?.missingPricing).toBe(
      true
    );
    expect(breakdownDetail.modelTokenCoverage.status).toBe('unavailable');

    const codexEntry = makeEntry({
      date: '2026-12-04',
      totalTokens: 70,
      inputTokens: 40,
      outputTokens: 30,
      totalCost: 0,
      costUSD: 0.75,
      models: {
        'model-x': {
          totalTokens: 70,
          inputTokens: 40,
          outputTokens: 30,
          costUSD: 0.75,
          missingPricing: true,
        },
      },
      modelsUsed: ['model-x'],
    });
    const codexDetail = buildDayDetail('2026-12-04', [codexEntry]);
    expect(codexDetail.cost).toEqual({ present: true, value: 0.75 });
    expect(codexDetail.models).toHaveLength(1);
    expect(codexDetail.models[0]).toMatchObject({
      modelName: 'model-x',
      totalTokens: { present: true, value: 70 },
      inputTokens: { present: true, value: 40 },
      outputTokens: { present: true, value: 30 },
      cost: { present: true, value: 0.75 },
      missingPricing: true,
    });
    expect(codexDetail.hasMissingPricing).toBe(true);
    expect(codexDetail.unpricedModels).toEqual(['model-x']);
    expect(codexDetail.modelTokenCoverage.status).toBe('complete');
    expect(codexDetail.modelTokenCoverage.ratio).toBe(1);
  });

  it('marks aggregated fields missing when one entry lacks the field', () => {
    const complete = makeEntry({
      date: '2026-12-05',
      totalTokens: 10,
      inputTokens: 6,
      outputTokens: 4,
      totalCost: 1,
      cacheReadTokens: 2,
      cacheCreationTokens: 1,
    });
    const partial = makeEntry({
      date: '2026-12-05',
      totalTokens: 5,
      inputTokens: 3,
      outputTokens: 2,
      totalCost: 0.5,
    });
    const detail = buildDayDetail('2026-12-05', [complete, partial]);
    expect(detail.totalTokens).toEqual({ present: true, value: 15 });
    expect(detail.inputTokens).toEqual({ present: true, value: 9 });
    expect(detail.inputTokens.present).toBe(true);
    expect(detail.cost).toEqual({ present: true, value: 1.5 });
    expect(detail.cacheReadTokens).toEqual({ present: false, value: 0 });
    expect(detail.cacheCreationTokens).toEqual({ present: false, value: 0 });
  });
});

describe('month detail', () => {
  it('confirms zeros for empty months and filters entries to the range', () => {
    const empty = buildMonthDetail('2026-12-01', '2026-12-31', []);
    expect(empty.hasRecord).toBe(false);
    expect(empty.activeDays).toBe(0);
    expect(empty.days).toEqual([]);
    expect(empty.totalTokens).toEqual({ present: true, value: 0 });
    expect(empty.cost).toEqual({ present: true, value: 0 });
    expect(empty.hasMissingPricing).toBe(false);

    const month = buildMonthDetail('2026-12-01', '2026-12-31', [
      makeEntry({ date: '2026-11-30', totalTokens: 99, inputTokens: 99, outputTokens: 0, totalCost: 9 }),
      makeEntry({ date: '2026-12-02', totalTokens: 10, inputTokens: 6, outputTokens: 4, totalCost: 1 }),
      makeEntry({ date: '2026-12-01', totalTokens: 20, inputTokens: 12, outputTokens: 8, totalCost: 2 }),
    ]);
    expect(month.hasRecord).toBe(true);
    expect(month.activeDays).toBe(2);
    expect(month.totalTokens).toEqual({ present: true, value: 30 });
    expect(month.cost).toEqual({ present: true, value: 3 });
    expect(month.days.map((day) => day.date)).toEqual(['2026-12-02', '2026-12-01']);
  });
});
