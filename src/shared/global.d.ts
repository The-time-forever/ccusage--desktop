import type { IpcRendererEvent } from 'electron';
import type {
  AppConfig,
  CliExecutionResult,
  ReportCapabilities,
  ReportOptions,
  ReportPeriod,
  SystemInfo,
  UpdateStatus,
  WindowResumedEvent
} from './types';

type Listener<T = unknown> = (event: IpcRendererEvent, data: T) => void;

export interface ElectronAPI {
  cli: {
    execute: (args: string[]) => Promise<CliExecutionResult>;
    generateReport: (options: ReportOptions) => Promise<CliExecutionResult>;
    getVersion: () => Promise<string>;
    getBinaryPath: () => Promise<string>;
    getAvailableAgents: () => Promise<string[]>;
    getReportCapabilities: (
      agent?: string,
      period?: ReportPeriod
    ) => Promise<ReportCapabilities>;
  };
  app: {
    getConfig: () => Promise<AppConfig>;
    setConfig: (updates: Partial<AppConfig>) => Promise<AppConfig>;
    getSystemInfo: () => Promise<SystemInfo>;
    openExternal: (url: string) => Promise<boolean>;
    showItemInFolder: (itemPath: string) => Promise<boolean>;
    openPath: (itemPath: string) => Promise<boolean>;
    saveFile: (filePath: string, content: string) => Promise<boolean>;
    choosePath: (options?: import('electron').OpenDialogOptions) => Promise<import('electron').OpenDialogReturnValue>;
    chooseSavePath: (options?: import('electron').SaveDialogOptions) => Promise<import('electron').SaveDialogReturnValue>;
  };
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    toggleAlwaysOnTop: () => Promise<boolean>;
    isAlwaysOnTop: () => Promise<boolean>;
    isMaximized: () => Promise<boolean>;
    onStateChanged: (callback: (data: { maximized: boolean }) => void) => () => void;
    onResumed: (callback: (event: WindowResumedEvent) => void) => () => void;
  };
  update: {
    check: (manual?: boolean) => Promise<UpdateStatus>;
    getStatus: () => Promise<UpdateStatus>;
    download: () => Promise<UpdateStatus>;
    install: () => Promise<void>;
    onStatus: (callback: (status: UpdateStatus) => void) => () => void;
  };
  on: (channel: string, callback: (...args: unknown[]) => void) => () => void;
  once: (channel: string, callback: (...args: unknown[]) => void) => void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
