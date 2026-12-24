import type { AgentBreakdown, DayEntry } from '@shared/report-types';
import { ALL_AGENTS, AVAILABLE_AGENTS } from '@shared/constants';

const TOKEN_EPSILON = 1e-6;

export interface AgentUsageRow {
  agent: string;
  totalTokens: number;
  /**
   * Sum of finite per-entry costs. Undefined when any contributing row had no
   * finite cost so a missing value is never shown as $0.00.
   */
  totalCost?: number;
}

export interface AgentRankingResult {
  complete: boolean;
  rows: AgentUsageRow[];
  activeAgents: string[];
  activeCount: number;
  supportedAgents: string[];
  supportedCount: number;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeAgentId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const agent = value.trim();
  if (!agent || agent.toLowerCase() === ALL_AGENTS) return null;
  return agent;
}

function normalizeSupportedAgents(supportedAgents: readonly string[] | undefined): string[] {
  const source = supportedAgents ?? AVAILABLE_AGENTS;
  const seen = new Set<string>();
  for (const value of source) {
    const agent = normalizeAgentId(value);
    if (agent) seen.add(agent);
  }
  return [...seen];
}

function agentRowCost(row: AgentBreakdown): number | undefined {
  if (isFiniteNumber(row.totalCost)) return row.totalCost;
  if (isFiniteNumber(row.costUSD)) return row.costUSD;
  return undefined;
}

interface AgentAccumulator {
  totalTokens: number;
  costSum: number;
  costMissing: boolean;
}

function incompleteResult(supportedAgents: string[]): AgentRankingResult {
  return {
    complete: false,
    rows: [],
    activeAgents: [],
    activeCount: 0,
    supportedAgents,
    supportedCount: supportedAgents.length,
  };
}

/**
 * Aggregate per-agent usage over the supplied trend-range entries.
 *
 * The ranking is only marked complete when every entry with positive
 * `totalTokens` carries an `agents` array whose valid per-agent token totals
 * cover the entry total exactly. Any missing/malformed breakdown hides the
 * ranking instead of showing an undercount. Agents named `all`, empty, or
 * malformed identifiers are ignored; tokens from dropped rows still have to be
 * accounted for by the coverage check or the result stays incomplete.
 */
export function buildAgentRanking(
  entries: readonly DayEntry[],
  supportedAgents?: readonly string[]
): AgentRankingResult {
  const supported = normalizeSupportedAgents(supportedAgents);
  const accumulators = new Map<string, AgentAccumulator>();

  for (const entry of entries) {
    if (!isFiniteNumber(entry.totalTokens) || entry.totalTokens <= 0) continue;
    if (!Array.isArray(entry.agents)) return incompleteResult(supported);

    let entryTokens = 0;
    for (const raw of entry.agents) {
      if (!raw || typeof raw !== 'object') return incompleteResult(supported);
      const agent = normalizeAgentId(raw.agent);
      const tokens = raw.totalTokens;
      if (!agent) {
        // Filter `all`, empty, and malformed identifiers; coverage below still
        // fails when the dropped row carried unaccounted tokens.
        continue;
      }
      if (!isFiniteNumber(tokens) || tokens < 0) return incompleteResult(supported);
      entryTokens += tokens;

      const cost = agentRowCost(raw);
      const existing = accumulators.get(agent);
      if (existing) {
        existing.totalTokens += tokens;
        if (cost === undefined) existing.costMissing = true;
        else existing.costSum += cost;
      } else {
        accumulators.set(agent, {
          totalTokens: tokens,
          costSum: cost ?? 0,
          costMissing: cost === undefined,
        });
      }
    }

    if (Math.abs(entryTokens - entry.totalTokens) > TOKEN_EPSILON) {
      return incompleteResult(supported);
    }
  }

  const rows: AgentUsageRow[] = [...accumulators.entries()]
    .filter(([, acc]) => acc.totalTokens > 0)
    .map(([agent, acc]) => {
      const row: AgentUsageRow = { agent, totalTokens: acc.totalTokens };
      if (!acc.costMissing) row.totalCost = acc.costSum;
      return row;
    })
    .sort((a, b) => {
      if (a.totalTokens !== b.totalTokens) return b.totalTokens - a.totalTokens;
      const costA = a.totalCost ?? Number.NEGATIVE_INFINITY;
      const costB = b.totalCost ?? Number.NEGATIVE_INFINITY;
      if (costA !== costB) return costB - costA;
      return a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0;
    });

  const activeAgents = rows.map((row) => row.agent);
  return {
    complete: true,
    rows,
    activeAgents,
    activeCount: rows.length,
    supportedAgents: supported,
    supportedCount: supported.length,
  };
}
