import { BrowserWindow, app, screen } from 'electron';
import path from 'path';
import fs from 'fs';
import { AppConfig, Language, WindowResumedEvent, WindowResumedReason } from '../shared/types';
import { translate } from '../shared/i18n';
import {
  decideResumeNotification,
  ResumeNotificationState
} from './window-resume-gate';

export class WindowManager {
  private mainWindow: BrowserWindow | null = null;
  private isAlwaysOnTop = false;
  private isDev: boolean;
  private trayAvailable = false;
  private language: Language = 'en';
  private readonly getIsQuitting: () => boolean;
  private resumeState: ResumeNotificationState = { lastActivationAt: null };

  constructor(getIsQuitting: () => boolean) {
    this.isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    this.getIsQuitting = getIsQuitting;
  }

  public setTrayAvailable(available: boolean): void {
    this.trayAvailable = available;
  }

  public createMainWindow(config: AppConfig): BrowserWindow {
    this.language = config.language;
    this.resumeState = { lastActivationAt: null };
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width, height } = primaryDisplay.workAreaSize;

    const windowWidth = Math.min(1200, width);
    const windowHeight = Math.min(800, height);

    const iconPath = this.getWindowIconPath();

    this.mainWindow = new BrowserWindow({
      width: windowWidth,
      height: windowHeight,
      minWidth: 800,
      minHeight: 600,
      // Match the app's CSS root variable so the splash/resize background
      // does not flash a dark color before React mounts.
      backgroundColor: '#FAF9F5',
      title: 'ccusage Desktop',
      show: false,
      frame: false,
      autoHideMenuBar: true,
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
      icon: iconPath,
      webPreferences: {
        preload: path.join(__dirname, '../preload/preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false
      }
    });

    this.setupWindowEvents(config);
    this.loadContent();

    this.mainWindow.once('ready-to-show', () => {
      this.mainWindow?.show();
      this.mainWindow?.focus();
    });

    return this.mainWindow;
  }

  private getWindowIconPath(): string | undefined {
    const iconName = process.platform === 'win32' ? 'icon.ico'
      : process.platform === 'darwin' ? 'icon.icns'
      : 'icon.png';

    const basePath = this.isDev
      ? path.join(process.cwd(), 'build')
      : path.join(process.resourcesPath, 'build');

    const iconPath = path.join(basePath, iconName);

    return fs.existsSync(iconPath) ? iconPath : undefined;
  }

  private setupWindowEvents(config: AppConfig): void {
    if (!this.mainWindow) return;

    this.mainWindow.on('close', (e) => {
      if (config.closeToTray && this.trayAvailable && !this.getIsQuitting()) {
        e.preventDefault();
        this.mainWindow?.hide();
      }
    });

    this.mainWindow.on('closed', () => {
      this.mainWindow = null;
    });

    this.mainWindow.on('show', () => {
      this.notifyWindowResumed('window-show');
    });

    this.mainWindow.on('restore', () => {
      this.notifyWindowResumed('restore');
    });
  }

  private loadContent(): void {
    if (!this.mainWindow) return;

    if (this.isDev) {
      const rendererUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
      this.mainWindow.loadURL(rendererUrl).catch((err) => {
        console.error('Failed to load dev server:', err);
        this.loadFallbackContent();
      });
    } else {
      const rendererPath = path.join(__dirname, '../renderer/index.html');
      this.mainWindow.loadFile(rendererPath).catch((err) => {
        console.error('Failed to load renderer:', err);
        this.loadFallbackContent();
      });
    }
  }

  private loadFallbackContent(): void {
    if (!this.mainWindow) return;
    this.mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      `<html lang="${this.language}"><body style="background:#FAF9F5;color:#2D2A26;font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;">
        <div>
          <h1>ccusage Desktop</h1>
          <p>${translate(this.language, 'app.loading')}</p>
          <p>${translate(this.language, 'app.loadingHint')}</p>
        </div>
      </body></html>`
    ));
  }

  public getMainWindow(): BrowserWindow | null {
    return this.mainWindow;
  }

  public showMainWindow(): void {
    if (!this.mainWindow) return;
    if (this.mainWindow.isMinimized()) {
      this.mainWindow.restore();
    }
    this.mainWindow.show();
    this.mainWindow.focus();
    this.notifyWindowResumed('show');
  }

  /**
   * Tell the renderer the window/system became active again so it can
   * re-check the local date and refresh stale queries that include today.
   */
  public notifyWindowResumed(reason: WindowResumedReason): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    if (this.mainWindow.webContents.isDestroyed()) return;
    const now = Date.now();
    // A single restore can emit restore/window-show plus an explicit show from
    // showMainWindow; forward only one event per activation burst while always
    // forwarding system-resume and later independent activations.
    const decision = decideResumeNotification(this.resumeState, reason, now);
    this.resumeState = decision.state;
    if (!decision.notify) return;
    const payload: WindowResumedEvent = { reason, at: now };
    this.mainWindow.webContents.send('window:resumed', payload);
  }

  public toggleAlwaysOnTop(): boolean {
    if (!this.mainWindow) return this.isAlwaysOnTop;
    this.isAlwaysOnTop = !this.isAlwaysOnTop;
    this.mainWindow.setAlwaysOnTop(this.isAlwaysOnTop, 'floating');
    return this.isAlwaysOnTop;
  }

  public isWindowAlwaysOnTop(): boolean {
    return this.isAlwaysOnTop;
  }

  public minimize(): void {
    this.mainWindow?.minimize();
  }

  public toggleMaximize(): void {
    if (!this.mainWindow) return;
    if (this.mainWindow.isMaximized()) {
      this.mainWindow.unmaximize();
    } else {
      this.mainWindow.maximize();
    }
  }

  public close(): void {
    if (!this.mainWindow) return;
    this.mainWindow.close();
  }
}
