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

export interface NormalizeSupportedAgentsOptions {
  /**
   * IPC callers treat an empty/invalid kernel response as "fall back to the
   * static list"; rankings must keep an explicit `[]` as empty.
   */
  fallbackWhenEmpty?: boolean;
}

/**
 * Trim, drop blank/`all` entries, and de-duplicate supported agent ids while
 * preserving the caller's order. `undefined`/non-array input falls back to
 * `AVAILABLE_AGENTS`; an explicit empty array stays empty unless the caller
 * opts into `fallbackWhenEmpty`.
 */
export function normalizeSupportedAgents(
  supportedAgents: unknown,
  options: NormalizeSupportedAgentsOptions = {}
): string[] {
  const source: readonly unknown[] = Array.isArray(supportedAgents)
    ? supportedAgents
    : AVAILABLE_AGENTS;
  const agents: string[] = [];
  const seen = new Set<string>();
  for (const value of source) {
    const agent = normalizeAgentId(value);
    if (agent && !seen.has(agent)) {
      seen.add(agent);
      agents.push(agent);
    }
  }
  if (agents.length === 0 && options.fallbackWhenEmpty) {
    return normalizeSupportedAgents(AVAILABLE_AGENTS);
  }
  return agents;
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

function isAgentRowObject(value: unknown): value is AgentBreakdown {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Aggregate per-agent usage over the supplied trend-range entries.
 *
 * The ranking is only marked complete when every entry carries a finite
 * non-negative `totalTokens`, and:
 * - positive-total entries include an `agents` array whose finite, non-negative
 *   per-agent totals cover `entry.totalTokens` (within epsilon);
 * - zero-total entries (when `agents` is present) contain only zero-token,
 *   well-formed rows. Missing `agents` on a zero entry is a valid empty day.
 *
 * Any missing/malformed breakdown hides the ranking instead of showing an
 * undercount. Agents named `all`, empty, or malformed identifiers are ignored
 * only when they carry no tokens; a dropped row with positive tokens makes the
 * result incomplete. Negative, non-finite, or missing entry totals/agent token
 * values are incomplete instead of silently skipped.
 */
export function buildAgentRanking(
  entries: readonly DayEntry[],
  supportedAgents?: readonly string[]
): AgentRankingResult {
  const supported = normalizeSupportedAgents(supportedAgents);
  const accumulators = new Map<string, AgentAccumulator>();

  for (const entry of entries) {
    if (!isFiniteNumber(entry.totalTokens) || entry.totalTokens < 0) {
      return incompleteResult(supported);
    }

    if (entry.totalTokens === 0) {
      if (entry.agents === undefined) continue;
      if (!Array.isArray(entry.agents)) return incompleteResult(supported);

      for (const raw of entry.agents) {
        if (!isAgentRowObject(raw)) return incompleteResult(supported);
        if (typeof raw.agent !== 'string') return incompleteResult(supported);
        const tokens = raw.totalTokens;
        if (!isFiniteNumber(tokens) || tokens < 0) return incompleteResult(supported);
        if (tokens > 0) return incompleteResult(supported);
        // All-zero rows (valid ids, `all`, or blank) contribute nothing.
      }
      continue;
    }

    if (!Array.isArray(entry.agents)) return incompleteResult(supported);

    let entryTokens = 0;
    for (const raw of entry.agents) {
      if (!isAgentRowObject(raw)) return incompleteResult(supported);
      if (typeof raw.agent !== 'string') return incompleteResult(supported);
      const tokens = raw.totalTokens;
      if (!isFiniteNumber(tokens) || tokens < 0) return incompleteResult(supported);

      const agent = normalizeAgentId(raw.agent);
      if (!agent) {
        // Filter `all`, empty, and blank identifiers; a dropped row carrying
        // tokens cannot be verified as part of the entry breakdown.
        if (tokens > 0) return incompleteResult(supported);
        continue;
      }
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
