import { ipcMain, app, dialog, shell, BrowserWindow, OpenDialogOptions, SaveDialogOptions } from 'electron';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import { CliBridge } from './cli-bridge';
import { ConfigManager } from './config-manager';
import { WindowManager } from './window-manager';
import { AutoUpdaterManager } from './auto-updater';
import { MenuManager } from './menu-manager';
import { TrayManager } from './tray-manager';
import {
  AppConfig,
  CliExecutionResult,
  ReportCapabilities,
  ReportOptions,
  ReportPeriod,
  SystemInfo,
  UpdateStatus
} from '../shared/types';
import { AVAILABLE_AGENTS, isReportPeriod } from '../shared/constants';
import { ReportInputError, isValidReportAgentName } from './report-input';

const REPORT_DATE_PATTERN = /^(?:\d{4}-\d{2}-\d{2}|\d{8})$/;

function validateAgentInput(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (!isValidReportAgentName(value)) {
    throw new ReportInputError('invalidAgent', 'Invalid agent parameter.');
  }
  return value;
}

function validatePeriodInput(value: unknown): ReportPeriod | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (!isReportPeriod(value)) {
    throw new ReportInputError('invalidPeriod', 'Invalid period parameter.');
  }
  return value;
}

function validateDateInput(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 10 || !REPORT_DATE_PATTERN.test(value)) {
    throw new ReportInputError('invalidOptions', `Invalid ${name} parameter.`);
  }
  return value;
}

export function validateReportOptions(raw: unknown): ReportOptions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ReportInputError('invalidOptions', 'Invalid report options.');
  }
  const input = raw as Record<string, unknown>;
  const allowed = new Set(['agent', 'period', 'since', 'until', 'project', 'json', 'byAgent']);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      throw new ReportInputError('invalidOptions', `Unknown report option: ${key}`);
    }
  }

  const options: ReportOptions = {
    agent: validateAgentInput(input.agent),
    period: validatePeriodInput(input.period),
    since: validateDateInput(input.since, 'since'),
    until: validateDateInput(input.until, 'until')
  };

  if (input.project !== undefined && input.project !== null && input.project !== '') {
    if (
      typeof input.project !== 'string' ||
      input.project.length > 1024 ||
      /[\u0000-\u001f\u007f]/.test(input.project)
    ) {
      throw new ReportInputError('invalidOptions', 'Invalid project parameter.');
    }
    options.project = input.project;
  }
  if (input.json !== undefined) {
    if (typeof input.json !== 'boolean') {
      throw new ReportInputError('invalidOptions', 'Invalid json parameter.');
    }
    options.json = input.json;
  }
  if (input.byAgent !== undefined) {
    if (typeof input.byAgent !== 'boolean') {
      throw new ReportInputError('invalidOptions', 'Invalid byAgent parameter.');
    }
    options.byAgent = input.byAgent;
  }
  return options;
}

export function registerIpcHandlers(
  cliBridge: CliBridge,
  configManager: ConfigManager,
  windowManager: WindowManager,
  autoUpdater: AutoUpdaterManager,
  menuManager: MenuManager,
  trayManager: TrayManager
): void {
  ipcMain.handle('cli:execute', async (_event, args: unknown): Promise<CliExecutionResult> => {
    if (
      !Array.isArray(args) ||
      args.length > 64 ||
      !args.every(
        (arg) => typeof arg === 'string' && arg.length <= 2048 && !arg.includes('\u0000')
      )
    ) {
      throw new Error('Invalid CLI arguments.');
    }
    return cliBridge.execute(args);
  });

  ipcMain.handle('cli:generate-report', async (_event, options: unknown): Promise<CliExecutionResult> => {
    let validated: ReportOptions;
    try {
      validated = validateReportOptions(options);
    } catch (err) {
      return {
        success: false,
        stdout: '',
        stderr: '',
        exitCode: 1,
        durationMs: 0,
        errorCode: err instanceof ReportInputError ? err.errorCode : 'invalidOptions'
      };
    }
    return cliBridge.generateReport(validated);
  });

  ipcMain.handle('cli:get-version', async (): Promise<string> => {
    return cliBridge.getVersion();
  });

  ipcMain.handle('cli:get-binary-path', (): string => {
    return cliBridge.getBinaryPath();
  });

  ipcMain.handle('cli:get-available-agents', async (): Promise<string[]> => {
    const supported = await cliBridge.getSupportedAgents();
    return supported.length > 0 ? supported : [...AVAILABLE_AGENTS];
  });

  ipcMain.handle(
    'cli:get-report-capabilities',
    async (_event, agent?: unknown, period?: unknown): Promise<ReportCapabilities> => {
      return cliBridge.getReportCapabilities(
        validateAgentInput(agent),
        validatePeriodInput(period)
      );
    }
  );

  ipcMain.handle('app:get-config', (): AppConfig => {
    return configManager.getConfig();
  });

  ipcMain.handle('app:set-config', (_event, updates: Partial<AppConfig>): AppConfig => {
    const newConfig = configManager.setConfig(updates);
    if (updates.autoCheckUpdates !== undefined) {
      autoUpdater.setAutoCheck(updates.autoCheckUpdates);
    }
    if (updates.launchOnStartup !== undefined) {
      setLaunchOnStartup(updates.launchOnStartup);
    }
    if (updates.customBinaryPath !== undefined) {
      if (updates.customBinaryPath) {
        cliBridge.setCustomBinaryPath(updates.customBinaryPath);
      } else {
        cliBridge.clearCustomBinaryPath();
      }
    }
    if (updates.language !== undefined) {
      menuManager.setLanguage(newConfig.language);
      menuManager.buildMenu();
      trayManager.setLanguage(newConfig.language);
      trayManager.refreshMenu();
    }
    return newConfig;
  });

  ipcMain.handle('app:get-system-info', (): SystemInfo => {
    return {
      platform: os.platform(),
      arch: os.arch(),
      version: os.release(),
      electronVersion: process.versions.electron,
      nodeVersion: process.versions.node,
      appVersion: app.getVersion(),
      homeDir: os.homedir(),
      appDataDir: app.getPath('userData')
    };
  });

  ipcMain.handle('app:open-external', async (_event, url: string): Promise<boolean> => {
    try {
      await shell.openExternal(url);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('app:show-item-in-folder', (_event, itemPath: string): boolean => {
    try {
      const resolvedPath = itemPath === 'config' ? configManager.getConfigPath() : itemPath;
      shell.showItemInFolder(resolvedPath);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('app:open-path', async (_event, itemPath: string): Promise<boolean> => {
    try {
      await shell.openPath(itemPath);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('app:save-file', async (_event, filePath: string, content: string): Promise<boolean> => {
    try {
      const dir = path.dirname(filePath);
      try { await fs.access(dir); } catch { await fs.mkdir(dir, { recursive: true }); }
      await fs.writeFile(filePath, content, 'utf-8');
      return true;
    } catch (err) {
      console.error('app:save-file failed:', err);
      return false;
    }
  });

  ipcMain.handle('app:choose-path', async (_event, options?: OpenDialogOptions) => {
    const win = BrowserWindow.getFocusedWindow();
    const dialogOptions: OpenDialogOptions = {
      properties: ['openFile', 'openDirectory'],
      ...options
    };
    const result = win
      ? await dialog.showOpenDialog(win, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);
    return result;
  });

  ipcMain.handle('app:choose-save-path', async (_event, options?: SaveDialogOptions) => {
    const win = BrowserWindow.getFocusedWindow();
    const dialogOptions: SaveDialogOptions = options ?? {};
    const result = win
      ? await dialog.showSaveDialog(win, dialogOptions)
      : await dialog.showSaveDialog(dialogOptions);
    return result;
  });

  ipcMain.handle('window:minimize', (): void => {
    windowManager.minimize();
  });

  ipcMain.handle('window:maximize-toggle', (): boolean => {
    windowManager.toggleMaximize();
    const win = windowManager.getMainWindow();
    return win?.isMaximized() ?? false;
  });

  ipcMain.handle('window:close', (): void => {
    windowManager.close();
  });

  ipcMain.handle('window:toggle-always-on-top', (): boolean => {
    return windowManager.toggleAlwaysOnTop();
  });

  ipcMain.handle('window:is-always-on-top', (): boolean => {
    return windowManager.isWindowAlwaysOnTop();
  });

  ipcMain.handle('window:is-maximized', (): boolean => {
    const win = windowManager.getMainWindow();
    return win?.isMaximized() ?? false;
  });

  ipcMain.handle('update:check', async (_event, manual: boolean = false): Promise<UpdateStatus> => {
    return autoUpdater.checkForUpdates(manual);
  });

  ipcMain.handle('update:get-status', (): UpdateStatus => {
    return autoUpdater.getStatus();
  });

  ipcMain.handle('update:download', async (): Promise<UpdateStatus> => {
    return autoUpdater.downloadUpdate();
  });

  ipcMain.handle('update:install', (): void => {
    autoUpdater.installAndRestart();
  });
}

function setLaunchOnStartup(enabled: boolean): void {
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  if (isDev) return;

  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: process.execPath,
    args: []
  });
}
