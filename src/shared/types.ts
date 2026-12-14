export interface CliExecutionResult {
  success: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

export interface ReportOptions {
  agent?: string;
  period?: 'daily' | 'weekly' | 'monthly' | 'session' | 'blocks';
  since?: string;
  until?: string;
  project?: string;
  json?: boolean;
}

export type Language = 'en' | 'zh-CN';

export interface AppConfig {
  theme: 'light' | 'dark' | 'system';
  language: Language;
  autoCheckUpdates: boolean;
  closeToTray: boolean;
  launchOnStartup: boolean;
  customBinaryPath?: string;
  defaultAgent?: string;
}

export interface SystemInfo {
  platform: string;
  arch: string;
  version: string;
  electronVersion: string;
  nodeVersion: string;
  appVersion: string;
  homeDir: string;
  appDataDir: string;
}

export interface UpdateStatus {
  checking: boolean;
  downloading: boolean;
  downloadProgress: number;
  available: boolean;
  latestVersion?: string;
  currentVersion: string;
  cliVersion?: string;
  error?: string;
  downloaded: boolean;
}

export type IpcChannel =
  | 'cli:execute'
  | 'cli:get-available-agents'
  | 'app:get-config'
  | 'app:set-config'
  | 'app:get-system-info'
  | 'app:open-external'
  | 'app:show-item-in-folder'
  | 'app:choose-path'
  | 'window:minimize'
  | 'window:maximize'
  | 'window:close'
  | 'window:toggle-always-on-top'
  | 'update:check'
  | 'update:status'
  | 'update:install'
  | 'update:download-progress';
