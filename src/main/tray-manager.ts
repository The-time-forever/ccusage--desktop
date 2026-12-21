import { Tray, Menu, app, nativeImage, BrowserWindow } from 'electron';
import path from 'path';
import { APP_NAME } from '../shared/constants';
import { translate, type TranslationKey, type TranslationParams } from '../shared/i18n';
import type { Language } from '../shared/types';

export class TrayManager {
  private tray: Tray | null = null;
  private onShowMainWindow: () => void;
  private onQuit: () => void;
  private language: Language;

  constructor(onShowMainWindow: () => void, onQuit: () => void, language: Language = 'en') {
    this.onShowMainWindow = onShowMainWindow;
    this.onQuit = onQuit;
    this.language = language;
  }

  public setLanguage(language: Language): void {
    this.language = language;
  }

  private t(key: TranslationKey, params?: TranslationParams): string {
    return translate(this.language, key, params);
  }

  public createTray(): Tray | null {
    if (this.tray) {
      this.refreshMenu();
      return this.tray;
    }
    try {
      const iconPath = this.getTrayIconPath();
      const image = nativeImage.createFromPath(iconPath);

      if (image.isEmpty()) {
        console.warn('Tray icon not found, using empty icon');
        return null;
      }

      this.tray = new Tray(image);
      this.setupTray();
      return this.tray;
    } catch (err) {
      console.error('Failed to create tray:', err);
      return null;
    }
  }

  private getTrayIconPath(): string {
    const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    const platform = process.platform;
    const ext = platform === 'darwin' ? 'Template.png' : platform === 'win32' ? 'ico' : 'png';
    const baseName = platform === 'darwin' ? 'tray-Template' : 'icon';

    if (isDev) {
      return path.resolve(__dirname, '../../build', `${baseName}.${ext}`);
    } else {
      return path.join(process.resourcesPath, 'build', `${baseName}.${ext}`);
    }
  }

  private setupTray(): void {
    if (!this.tray) return;

    this.tray.setToolTip(APP_NAME);
    this.tray.setContextMenu(this.buildContextMenu());

    this.tray.on('click', () => {
      this.onShowMainWindow();
    });

    this.tray.on('double-click', () => {
      this.onShowMainWindow();
    });
  }

  /** Rebuild the context menu in the current language. */
  public refreshMenu(): void {
    if (this.tray) {
      this.tray.setContextMenu(this.buildContextMenu());
    }
  }

  private buildContextMenu(): Menu {
    return Menu.buildFromTemplate([
      {
        label: this.t('tray.show', { app: APP_NAME }),
        click: () => this.onShowMainWindow()
      },
      { type: 'separator' },
      {
        label: this.t('tray.quickReports'),
        submenu: [
          {
            label: this.t('tray.daily'),
            click: () => this.sendToRenderer('navigate', '/reports?period=daily')
          },
          {
            label: this.t('tray.weekly'),
            click: () => this.sendToRenderer('navigate', '/reports?period=weekly')
          },
          {
            label: this.t('tray.monthly'),
            click: () => this.sendToRenderer('navigate', '/reports?period=monthly')
          }
        ]
      },
      { type: 'separator' },
      {
        label: this.t('tray.settings'),
        click: () => this.sendToRenderer('navigate', '/settings')
      },
      { type: 'separator' },
      {
        label: this.t('tray.quit', { app: APP_NAME }),
        click: () => this.onQuit()
      }
    ]);
  }

  private sendToRenderer(channel: string, ...args: unknown[]): void {
    this.onShowMainWindow();
    setTimeout(() => {
      const win = BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
      if (win) {
        win.webContents.send(channel, ...args);
      }
    }, 100);
  }

  public destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
