import type { AgentBreakdown, DayEntry, ModelBreakdown } from '@shared/report-types';
import type { CliExecutionResult } from '@shared/types';
import { createTranslator } from '@shared/i18n';

/** Synthetic day entry with only the fields these tests need. */
export function makeEntry(overrides: Partial<DayEntry> = {}): DayEntry {
  return {
    totalTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalCost: 0,
    modelBreakdowns: [],
    modelsUsed: [],
    ...overrides,
  };
}

export function makeModel(
  overrides: Partial<ModelBreakdown> & { modelName: string }
): ModelBreakdown {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cost: 0,
    ...overrides,
  };
}

export function makeAgentRow(overrides: Partial<AgentBreakdown> & { agent: string }): AgentBreakdown {
  return {
    totalTokens: 0,
    totalCost: 0,
    ...overrides,
  };
}

export function makeResult(overrides: Partial<CliExecutionResult> = {}): CliExecutionResult {
  return {
    success: true,
    stdout: '',
    stderr: '',
    exitCode: 0,
    durationMs: 0,
    ...overrides,
  };
}

export const tEn = createTranslator('en');
export const tZh = createTranslator('zh-CN');
