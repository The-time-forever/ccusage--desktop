export interface ModelBreakdown {
  modelName: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  /** Kernel-provided total when available (e.g. unified adapter output). */
  totalTokens?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningOutputTokens?: number;
  missingPricing?: boolean;
  isFallback?: boolean;
}

/**
 * Model entry from the Codex-style adapter output.
 * Uses `models` as an object keyed by model name instead of `modelBreakdowns` array.
 * Some adapters (e.g. Codex) also include `totalTokens` and `costUSD` fields.
 */
export interface ModelEntry {
  inputTokens: number;
  outputTokens: number;
  totalTokens?: number;
  cost?: number;
  costUSD?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningOutputTokens?: number;
  missingPricing?: boolean;
  isFallback?: boolean;
}

/**
 * Per-agent row inside a daily unified row when the CLI is called with
 * `--by-agent`. Numeric fields stay optional so malformed or partial output
 * remains distinguishable from a real zero.
 */
export interface AgentBreakdown {
  agent: string;
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalCost?: number;
  costUSD?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningOutputTokens?: number;
  modelBreakdowns?: ModelBreakdown[];
  modelsUsed?: string[];
  models?: Record<string, ModelEntry>;
  missingPricing?: boolean;
  unpricedModels?: string[];
}

export interface DayEntry {
  date?: string;
  week?: string;
  month?: string;
  sessionId?: string;
  agent?: string;
  period?: string;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  totalCost: number;
  costUSD?: number;
  credits?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningOutputTokens?: number;
  project?: string;
  modelBreakdowns: ModelBreakdown[];
  modelsUsed: string[];
  /** Per-agent breakdowns from unified `--by-agent` daily rows. */
  agents?: AgentBreakdown[];
  messageCount?: number;
  metadata?: Record<string, unknown>;
  /** Codex-style: models as an object keyed by model name */
  models?: Record<string, ModelEntry>;
  projectPath?: string;
  firstActivity?: string;
  lastActivity?: string;
  directory?: string;
  sessionFile?: string;
  /** True when pricing data is unavailable for this entry / its models. */
  missingPricing?: boolean;
  /** Model names from this entry that lack pricing data, when reported. */
  unpricedModels?: string[];
}

export interface BlockTokenCounts {
  inputTokens?: number;
  outputTokens?: number;
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
}

/**
 * Billing block entry from `ccusage blocks` / `ccusage claude blocks`.
 * This is a separate structure from DayEntry (it has tokenCounts, start/end
 * timestamps and no date/session rows), so it is modelled independently.
 */
export interface BillingBlock {
  id?: string;
  startTime: string;
  endTime?: string;
  actualEndTime?: string | null;
  isActive?: boolean;
  isGap?: boolean;
  totalTokens?: number;
  tokenCounts?: BlockTokenCounts;
  models?: string[];
  costUSD?: number;
  entries?: number;
  burnRate?: unknown;
  projection?: unknown;
}

export interface PeriodGroup {
  daily?: DayEntry[];
  weekly?: DayEntry[];
  monthly?: DayEntry[];
  session?: DayEntry[];
  blocks?: BillingBlock[];
  dailyReport?: { daily: DayEntry[] };
  sessionReport?: { session: DayEntry[] };
  totals?: SummaryEntry;
}

export interface SummaryEntry {
  /** Numeric fields are optional so missing CLI fields stay distinguishable from 0. */
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalCost?: number;
  costUSD?: number;
  credits?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningOutputTokens?: number;
  unpricedModels?: string[];
  missingPricing?: boolean;
}

export interface ReportJson {
  totals?: SummaryEntry;
  daily?: DayEntry[] | PeriodGroup;
  weekly?: DayEntry[] | PeriodGroup;
  monthly?: DayEntry[] | PeriodGroup;
  session?: DayEntry[] | PeriodGroup;
  sessions?: DayEntry[];
  blocks?: BillingBlock[];
  dailyReport?: { daily: DayEntry[] };
  sessionReport?: { session: DayEntry[] };
  [key: string]: unknown;
}
