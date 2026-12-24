/** Stable error categories for report requests (localized in the renderer). */
export type CliErrorCode =
  | 'invalidAgent'
  | 'invalidPeriod'
  | 'invalidOptions'
  | 'unsupportedAgent';

export interface CliExecutionResult {
  success: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  errorCode?: CliErrorCode;
}

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'session' | 'blocks';

export interface ReportOptions {
  agent?: string;
  period?: ReportPeriod;
  since?: string;
  until?: string;
  project?: string;
  json?: boolean;
  byAgent?: boolean;
}

/** Which optional flags a specific report command actually supports. */
export interface ReportOptionSupport {
  json: boolean;
  since: boolean;
  until: boolean;
  project: boolean;
  byAgent: boolean;
  /** Long option names parsed from the command's OPTIONS help block. */
  flags: string[];
}

export interface ReportCapabilities {
  agent?: string;
  /** Report periods available for this agent (from its COMMANDS help block). */
  periods: ReportPeriod[];
  /** Effective period: the requested period when supported, otherwise a safe default. */
  period: ReportPeriod;
  /** False when the requested period is not offered by this command. */
  periodSupported: boolean;
  /** Option support for the effective period command. */
  options: ReportOptionSupport;
  /** False when help could not be parsed and conservative defaults were used. */
  resolved: boolean;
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

export type WindowResumedReason = 'show' | 'window-show' | 'restore' | 'system-resume';

/** Main -> renderer notification that the window became active again. */
export interface WindowResumedEvent {
  reason: WindowResumedReason;
  at: number;
}

export type IpcChannel =
  | 'cli:execute'
  | 'cli:generate-report'
  | 'cli:get-version'
  | 'cli:get-binary-path'
  | 'cli:get-available-agents'
  | 'cli:get-report-capabilities'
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
