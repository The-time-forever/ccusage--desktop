import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import type { OpenDialogOptions, SaveDialogOptions } from 'electron';
import type { ElectronAPI } from '../shared/global';
import type {
  AppConfig,
  CliExecutionResult,
  ReportCapabilities,
  ReportOptions,
  ReportPeriod,
  SystemInfo,
  UpdateStatus,
  WindowResumedEvent
} from '../shared/types';

type Listener<T = unknown> = (event: IpcRendererEvent, data: T) => void;

const electronAPI: ElectronAPI = {
  cli: {
    execute: (args: string[]): Promise<CliExecutionResult> =>
      ipcRenderer.invoke('cli:execute', args),

    generateReport: (options: ReportOptions): Promise<CliExecutionResult> =>
      ipcRenderer.invoke('cli:generate-report', options),

    getVersion: (): Promise<string> =>
      ipcRenderer.invoke('cli:get-version'),

    getBinaryPath: (): Promise<string> =>
      ipcRenderer.invoke('cli:get-binary-path'),

    getAvailableAgents: (): Promise<string[]> =>
      ipcRenderer.invoke('cli:get-available-agents'),

    getReportCapabilities: (
      agent?: string,
      period?: ReportPeriod
    ): Promise<ReportCapabilities> =>
      ipcRenderer.invoke('cli:get-report-capabilities', agent, period)
  },

  app: {
    getConfig: (): Promise<AppConfig> =>
      ipcRenderer.invoke('app:get-config'),

    setConfig: (updates: Partial<AppConfig>): Promise<AppConfig> =>
      ipcRenderer.invoke('app:set-config', updates),

    getSystemInfo: (): Promise<SystemInfo> =>
      ipcRenderer.invoke('app:get-system-info'),

    openExternal: (url: string): Promise<boolean> =>
      ipcRenderer.invoke('app:open-external', url),

    showItemInFolder: (itemPath: string): Promise<boolean> =>
      ipcRenderer.invoke('app:show-item-in-folder', itemPath),

    openPath: (itemPath: string): Promise<boolean> =>
      ipcRenderer.invoke('app:open-path', itemPath),

    saveFile: (filePath: string, content: string): Promise<boolean> =>
      ipcRenderer.invoke('app:save-file', filePath, content),

    choosePath: (options?: OpenDialogOptions) =>
      ipcRenderer.invoke('app:choose-path', options),

    chooseSavePath: (options?: SaveDialogOptions) =>
      ipcRenderer.invoke('app:choose-save-path', options)
  },

  window: {
    minimize: (): Promise<void> =>
      ipcRenderer.invoke('window:minimize'),

    toggleMaximize: (): Promise<boolean> =>
      ipcRenderer.invoke('window:maximize-toggle'),

    close: (): Promise<void> =>
      ipcRenderer.invoke('window:close'),

    toggleAlwaysOnTop: (): Promise<boolean> =>
      ipcRenderer.invoke('window:toggle-always-on-top'),

    isAlwaysOnTop: (): Promise<boolean> =>
      ipcRenderer.invoke('window:is-always-on-top'),

    isMaximized: (): Promise<boolean> =>
      ipcRenderer.invoke('window:is-maximized'),

    onStateChanged: (callback: (data: { maximized: boolean }) => void) => {
      const listener: Listener<{ maximized: boolean }> = (_e, data) => callback(data);
      ipcRenderer.on('window:state-changed', listener);
      return () => ipcRenderer.removeListener('window:state-changed', listener);
    },

    onResumed: (callback: (event: WindowResumedEvent) => void) => {
      const listener: Listener<WindowResumedEvent> = (_e, data) => callback(data);
      ipcRenderer.on('window:resumed', listener);
      return () => ipcRenderer.removeListener('window:resumed', listener);
    }
  },

  update: {
    check: (manual?: boolean): Promise<UpdateStatus> =>
      ipcRenderer.invoke('update:check', manual),

    getStatus: (): Promise<UpdateStatus> =>
      ipcRenderer.invoke('update:get-status'),

    download: (): Promise<UpdateStatus> =>
      ipcRenderer.invoke('update:download'),

    install: (): Promise<void> =>
      ipcRenderer.invoke('update:install'),

    onStatus: (callback: (status: UpdateStatus) => void) => {
      const listener: Listener<UpdateStatus> = (_e, status) => callback(status);
      ipcRenderer.on('update:status', listener);
      return () => ipcRenderer.removeListener('update:status', listener);
    }
  },

  on: (channel: string, callback: (...args: unknown[]) => void) => {
    const listener: Listener = (_e, ...args) => callback(...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  once: (channel: string, callback: (...args: unknown[]) => void) => {
    const listener: Listener = (_e, ...args) => callback(...args);
    ipcRenderer.once(channel, listener);
  }
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
