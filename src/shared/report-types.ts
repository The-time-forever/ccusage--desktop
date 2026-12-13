export interface ModelBreakdown {
  modelName: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningOutputTokens?: number;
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
  isFallback?: boolean;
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
  messageCount?: number;
  metadata?: Record<string, unknown>;
  /** Codex-style: models as an object keyed by model name */
  models?: Record<string, ModelEntry>;
  projectPath?: string;
  firstActivity?: string;
  lastActivity?: string;
}

export interface PeriodGroup {
  daily?: DayEntry[];
  weekly?: DayEntry[];
  monthly?: DayEntry[];
  session?: DayEntry[];
  dailyReport?: { daily: DayEntry[] };
  sessionReport?: { session: DayEntry[] };
  totals?: SummaryEntry;
}

export interface SummaryEntry {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  totalCost: number;
  costUSD?: number;
  credits?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningOutputTokens?: number;
}

export interface ReportJson {
  totals?: SummaryEntry;
  daily?: DayEntry[] | PeriodGroup;
  weekly?: DayEntry[] | PeriodGroup;
  monthly?: DayEntry[] | PeriodGroup;
  session?: DayEntry[] | PeriodGroup;
  sessions?: DayEntry[];
  dailyReport?: { daily: DayEntry[] };
  sessionReport?: { session: DayEntry[] };
  [key: string]: unknown;
}
