import { app, BrowserWindow, powerMonitor, shell } from 'electron';
import { CliBridge } from './cli-bridge';
import { ConfigManager } from './config-manager';
import { WindowManager } from './window-manager';
import { MenuManager } from './menu-manager';
import { TrayManager } from './tray-manager';
import { AutoUpdaterManager } from './auto-updater';
import { registerIpcHandlers } from './ipc-handlers';

// Replacement for the deprecated `app.isQuiting` runtime flag on Electron 30+.
let isQuitting = false;

let cliBridge: CliBridge;
let configManager: ConfigManager;
let windowManager: WindowManager;
let menuManager: MenuManager;
let trayManager: TrayManager;
let autoUpdater: AutoUpdaterManager;

const isSingleInstance = app.requestSingleInstanceLock();

if (!isSingleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (windowManager) {
      windowManager.showMainWindow();
    }
  });

  initializeApp();
}

function initializeApp(): void {
  app.on('ready', () => {
    createServices();
    // IPC handlers and the tray are process-wide resources: register them once
    // here, not in createWindow(). On macOS the app stays alive after the last
    // window closes and `activate` calls createWindow() again, which would
    // otherwise throw "Attempted to register a second handler".
    registerIpcHandlers(cliBridge, configManager, windowManager, autoUpdater, menuManager, trayManager);
    const tray = trayManager.createTray();
    windowManager.setTrayAvailable(tray !== null);
    createWindow();
    setupPostReady();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      if (trayManager) {
        trayManager.destroy();
      }
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else {
      windowManager?.showMainWindow();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });
}

function createServices(): void {
  cliBridge = new CliBridge();
  configManager = new ConfigManager();
  const language = configManager.getConfig().language;
  windowManager = new WindowManager(() => isQuitting);
  menuManager = new MenuManager(language);
  autoUpdater = new AutoUpdaterManager(cliBridge);

  trayManager = new TrayManager(
    () => windowManager.showMainWindow(),
    () => {
      isQuitting = true;
      app.quit();
    },
    language
  );
}

function createWindow(): void {
  const config = configManager.getConfig();
  if (config.customBinaryPath) {
    cliBridge.setCustomBinaryPath(config.customBinaryPath);
  }
  const mainWindow = windowManager.createMainWindow(config);

  menuManager.setLanguage(config.language);
  menuManager.buildMenu();
  trayManager.setLanguage(config.language);
  trayManager.refreshMenu();

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:state-changed', { maximized: true });
  });

  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:state-changed', { maximized: false });
  });

  mainWindow.webContents.on('did-finish-load', () => {
    const initData = {
      config: configManager.getConfig(),
      systemInfo: {
        platform: process.platform,
        arch: process.arch,
        version: app.getVersion()
      }
    };
    mainWindow.webContents.send('app:initialized', initData);
  });
}

function setupPostReady(): void {
  const config = configManager.getConfig();

  // Registered once after app ready (setupPostReady runs only from the ready
  // handler). The renderer re-checks today's date and stale today-queries.
  powerMonitor.on('resume', () => {
    windowManager.notifyWindowResumed('system-resume');
  });

  if (config.autoCheckUpdates) {
    setTimeout(() => {
      autoUpdater.checkForUpdates(false).catch(() => {});
    }, 5000);
  }

  if (config.launchOnStartup) {
    const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    if (!isDev) {
      app.setLoginItemSettings({
        openAtLogin: true,
        path: process.execPath,
        args: []
      });
    }
  }

  setupContentSecurityPolicy();
}

function setupContentSecurityPolicy(): void {
  app.on('web-contents-created', (_event, contents) => {
    // The renderer is loaded from file:// in production and from
    // http://localhost:5173 in dev. Keep both origins and the dev HMR
    // websocket whitelisted. Clipboard-read/write are needed for the
    // "Copy command" button and similar copy-to-clipboard actions.
    const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    const connectSrc = isDev
      ? "'self' http://localhost:5173 ws://localhost:5173"
      : "'self'";

    const csp = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https: blob:",
      "font-src 'self' data:",
      `connect-src ${connectSrc}`,
      "frame-src 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "allow 'clipboard-read; clipboard-write'"
    ].join('; ');

    contents.session.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [csp]
        }
      });
    });

    contents.on('will-navigate', (event, navigationUrl) => {
      const parsedUrl = new URL(navigationUrl);
      if (parsedUrl.origin !== new URL(contents.getURL()).origin) {
        event.preventDefault();
      }
    });

    contents.setWindowOpenHandler(({ url }) => {
      setImmediate(() => {
        shell.openExternal(url);
      });
      return { action: 'deny' };
    });
  });
}
