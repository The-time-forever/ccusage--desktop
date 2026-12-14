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
import { AppConfig, CliExecutionResult, ReportOptions, SystemInfo, UpdateStatus } from '../shared/types';
import { AVAILABLE_AGENTS } from '../shared/constants';

export function registerIpcHandlers(
  cliBridge: CliBridge,
  configManager: ConfigManager,
  windowManager: WindowManager,
  autoUpdater: AutoUpdaterManager,
  menuManager: MenuManager,
  trayManager: TrayManager
): void {
  ipcMain.handle('cli:execute', async (_event, args: string[]): Promise<CliExecutionResult> => {
    return cliBridge.execute(args);
  });

  ipcMain.handle('cli:generate-report', async (_event, options: ReportOptions): Promise<CliExecutionResult> => {
    return cliBridge.generateReport(options);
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
