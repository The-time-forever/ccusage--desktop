import type { Language } from './types';

export const APP_NAME = 'ccusage Desktop';
export const APP_ID = 'com.ccusage.desktop';
export const ALL_AGENTS = 'all';
export const DEFAULT_CONFIG = {
  theme: 'system' as const,
  language: 'en' as Language,
  autoCheckUpdates: true,
  closeToTray: true,
  launchOnStartup: false,
  defaultAgent: 'codex'
};

export const AVAILABLE_AGENTS = [
  'codex',
  'claude',
  'opencode',
  'pi',
  'amp',
  'codebuff',
  'copilot',
  'droid',
  'gemini',
  'goose',
  'hermes',
  'kilo',
  'kimi',
  'openclaw',
  'qwen',
  'antigravity',
  'grok',
  'zcode',
  'cline',
  'dsh'
] as const;

export const REPORT_PERIODS = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'session', label: 'Session' },
  { value: 'blocks', label: 'Blocks' }
] as const;
