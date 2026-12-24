/**
 * Browser environment stub for window.electronAPI.
 * Only injected when running outside Electron (e.g. Vite dev server in IDE preview).
 * Provides mock data so the UI is navigable for development.
 */
import type { ElectronAPI } from '@shared/global';
import {
  DEFAULT_CONFIG,
  AVAILABLE_AGENTS,
  createFallbackReportCapabilities
} from '@shared/constants';
import type {
  AppConfig,
  CliExecutionResult,
  ReportCapabilities,
  ReportPeriod,
  SystemInfo,
  UpdateStatus
} from '@shared/types';

const noop = () => {};
const noopAsync = async () => undefined;
const noopCleanup = () => noop;

const mockSystemInfo: SystemInfo = {
  platform: 'win32',
  arch: 'x64',
  version: '10.0.0',
  electronVersion: '33.2.1',
  nodeVersion: '24.19.0',
  appVersion: '1.0.0',
  homeDir: 'C:\\Users\\user',
  appDataDir: 'C:\\Users\\user\\AppData\\Roaming\\ccusage'
};

const mockUpdateStatus: UpdateStatus = {
  checking: false,
  available: false,
  downloading: false,
  downloaded: false,
  downloadProgress: 0,
  latestVersion: '1.0.0',
  currentVersion: '1.0.0',
  error: undefined
};

function daysAgoDate(daysAgo: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - daysAgo);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const mockCliResult: CliExecutionResult = {
  success: true,
  stdout: JSON.stringify({
    totals: {
      totalTokens: 445951,
      inputTokens: 256456,
      outputTokens: 189495,
      totalCost: 2.785413,
      costUSD: 2.785413,
      cacheCreationTokens: 0,
      cacheReadTokens: 191014,
      reasoningOutputTokens: 16960,
    },
    daily: [
      {
        date: daysAgoDate(4),
        totalTokens: 45994,
        inputTokens: 25456,
        outputTokens: 20538,
        totalCost: 0.28413,
        cacheCreationTokens: 0,
        cacheReadTokens: 19014,
        modelBreakdowns: [
          { modelName: 'gpt-5.2-codex', inputTokens: 12000, outputTokens: 8500, cost: 0.15234, cacheCreationTokens: 0, cacheReadTokens: 8500 },
          { modelName: 'gpt-5.1-codex', inputTokens: 8000, outputTokens: 6000, cost: 0.08923, cacheCreationTokens: 0, cacheReadTokens: 6200 },
          { modelName: 'claude-sonnet-4-20250514', inputTokens: 5456, outputTokens: 6038, cost: 0.04256, cacheCreationTokens: 0, cacheReadTokens: 4314 },
        ],
        modelsUsed: ['gpt-5.2-codex', 'gpt-5.1-codex', 'claude-sonnet-4-20250514'],
      },
      {
        date: daysAgoDate(3),
        totalTokens: 68250,
        inputTokens: 38250,
        outputTokens: 30000,
        totalCost: 0.42156,
        cacheCreationTokens: 100,
        cacheReadTokens: 25000,
        modelBreakdowns: [
          { modelName: 'gpt-5.2-codex', inputTokens: 20000, outputTokens: 15000, cost: 0.25678, cacheCreationTokens: 50, cacheReadTokens: 15000 },
          { modelName: 'claude-sonnet-4-20250514', inputTokens: 12000, outputTokens: 9000, cost: 0.09876, cacheCreationTokens: 50, cacheReadTokens: 6000 },
          { modelName: 'deepseek-reasoner', inputTokens: 6250, outputTokens: 6000, cost: 0.06602 },
        ],
        modelsUsed: ['gpt-5.2-codex', 'claude-sonnet-4-20250514', 'deepseek-reasoner'],
      },
      {
        date: daysAgoDate(2),
        totalTokens: 52180,
        inputTokens: 30180,
        outputTokens: 22000,
        totalCost: 0.32541,
        cacheCreationTokens: 50,
        cacheReadTokens: 18000,
        modelBreakdowns: [
          { modelName: 'gpt-5.2-codex', inputTokens: 18000, outputTokens: 12000, cost: 0.19876, cacheReadTokens: 12000 },
          { modelName: 'gpt-5.1-codex', inputTokens: 7000, outputTokens: 5000, cost: 0.06543, cacheReadTokens: 6000 },
          { modelName: 'kimi-k2.5', inputTokens: 5180, outputTokens: 5000, cost: 0.06122 },
        ],
        modelsUsed: ['gpt-5.2-codex', 'gpt-5.1-codex', 'kimi-k2.5'],
      },
      {
        date: daysAgoDate(1),
        totalTokens: 98720,
        inputTokens: 55720,
        outputTokens: 43000,
        totalCost: 0.61234,
        cacheCreationTokens: 200,
        cacheReadTokens: 32000,
        modelBreakdowns: [
          { modelName: 'gpt-5.2-codex', inputTokens: 30000, outputTokens: 22000, cost: 0.38456, cacheCreationTokens: 100, cacheReadTokens: 22000 },
          { modelName: 'claude-sonnet-4-20250514', inputTokens: 15000, outputTokens: 12000, cost: 0.13456, cacheCreationTokens: 100, cacheReadTokens: 10000 },
          { modelName: 'deepseek-reasoner', inputTokens: 10720, outputTokens: 9000, cost: 0.09322 },
        ],
        modelsUsed: ['gpt-5.2-codex', 'claude-sonnet-4-20250514', 'deepseek-reasoner'],
      },
      {
        date: daysAgoDate(0),
        totalTokens: 180807,
        inputTokens: 106850,
        outputTokens: 73957,
        totalCost: 1.14197,
        cacheCreationTokens: 150,
        cacheReadTokens: 97000,
        modelBreakdowns: [
          { modelName: 'gpt-5.2-codex', inputTokens: 60000, outputTokens: 45000, cost: 0.71234, cacheReadTokens: 50000 },
          { modelName: 'claude-sonnet-4-20250514', inputTokens: 25000, outputTokens: 20000, cost: 0.21456, cacheReadTokens: 22000 },
          { modelName: 'kimi-k2.5', inputTokens: 15000, outputTokens: 8000, cost: 0.08456 },
          { modelName: 'qwen-max', inputTokens: 6850, outputTokens: 957, cost: 0.05251 },
        ],
        modelsUsed: ['gpt-5.2-codex', 'claude-sonnet-4-20250514', 'kimi-k2.5', 'qwen-max'],
      },
    ],
  }),
  stderr: '',
  exitCode: 0,
  durationMs: 18542,
};

let currentConfig: AppConfig = { ...DEFAULT_CONFIG } as AppConfig;

const stub: ElectronAPI = {
  cli: {
    execute: async () => mockCliResult,
    generateReport: async () => mockCliResult,
    getVersion: async () => '20.1.3',
    getBinaryPath: async () => '(browser preview)',
    getAvailableAgents: async () => [...AVAILABLE_AGENTS],
    getReportCapabilities: async (
      agent?: string,
      period?: ReportPeriod
    ): Promise<ReportCapabilities> => {
      const periods: ReportPeriod[] =
        agent === 'codex'
          ? ['daily', 'weekly', 'monthly', 'session']
          : ['daily', 'weekly', 'monthly', 'session', 'blocks'];
      const periodSupported = period === undefined || periods.includes(period);
      const effectivePeriod: ReportPeriod = period && periodSupported ? period : 'daily';
      if (!periodSupported && period !== undefined) {
        const fallback = createFallbackReportCapabilities(agent, period);
        return { ...fallback, periods, resolved: true };
      }
      const projectSupported =
        agent === 'claude' ||
        (!agent && (effectivePeriod === 'session' || effectivePeriod === 'blocks'));
      const byAgentSupported = !agent && effectivePeriod === 'daily';
      return {
        agent,
        periods,
        period: effectivePeriod,
        periodSupported: true,
        options: {
          json: true,
          since: true,
          until: true,
          project: projectSupported,
          byAgent: byAgentSupported,
          flags: [
            'json',
            'since',
            'until',
            ...(projectSupported ? ['project'] : []),
            ...(byAgentSupported ? ['by-agent'] : [])
          ]
        },
        resolved: true
      };
    }
  },
  app: {
    getConfig: async () => currentConfig,
    setConfig: async (updates: Partial<AppConfig>) => {
      currentConfig = { ...currentConfig, ...updates };
      return currentConfig;
    },
    getSystemInfo: async () => mockSystemInfo,
    openExternal: async (url: string) => { window.open(url, '_blank'); return true; },
    showItemInFolder: async () => true as boolean,
    openPath: async () => true as boolean,
    saveFile: async () => true,
    choosePath: async () => ({ canceled: true, filePaths: [] }),
    chooseSavePath: async () => ({ canceled: true, filePath: '' })
  },
  window: {
    minimize: noopAsync,
    toggleMaximize: async () => false,
    close: noopAsync,
    toggleAlwaysOnTop: async () => false,
    isAlwaysOnTop: async () => false,
    isMaximized: async () => false,
    onStateChanged: noopCleanup as () => () => void,
    onResumed: noopCleanup
  },
  update: {
    check: async () => mockUpdateStatus,
    getStatus: async () => mockUpdateStatus,
    download: async () => mockUpdateStatus,
    install: noopAsync,
    onStatus: noopCleanup as () => () => void
  },
  on: noopCleanup as () => () => void,
  once: noop as () => void
};

if (typeof window !== 'undefined' && !window.electronAPI) {
  (window as unknown as { electronAPI: ElectronAPI }).electronAPI = stub;
  // Polyfill `process.platform` for browser-preview scenarios where some
  // code paths still consult it (e.g. legacy platform branching). Note that
  // the production Electron renderer must never rely on this — it is only
  // injected in stub mode because `process` does not exist in that context.
  if (typeof (globalThis as Record<string, unknown>).process === 'undefined') {
    (globalThis as Record<string, unknown>).process = {
      platform: mockSystemInfo.platform,
      version: '',
      versions: { node: mockSystemInfo.nodeVersion },
    };
  }
}

export {};
