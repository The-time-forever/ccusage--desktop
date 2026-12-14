import { Menu, app, shell, BrowserWindow } from 'electron';
import type { BaseWindow, MenuItem, MenuItemConstructorOptions } from 'electron';
import { APP_NAME } from '../shared/constants';
import { translate, type TranslationKey, type TranslationParams } from '../shared/i18n';
import type { Language } from '../shared/types';

export class MenuManager {
  private isDev: boolean;
  private language: Language;

  constructor(language: Language = 'en') {
    this.isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    this.language = language;
  }

  public setLanguage(language: Language): void {
    this.language = language;
  }

  private t(key: TranslationKey, params?: TranslationParams): string {
    return translate(this.language, key, params);
  }

  public buildMenu(): Menu {
    const template: MenuItemConstructorOptions[] = [];

    if (process.platform === 'darwin') {
      template.push(this.buildAppMenu());
    }

    template.push(this.buildFileMenu());
    template.push(this.buildEditMenu());
    template.push(this.buildViewMenu());
    template.push(this.buildToolsMenu());
    template.push(this.buildHelpMenu());

    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);
    return menu;
  }

  private buildAppMenu(): MenuItemConstructorOptions {
    return {
      label: APP_NAME,
      submenu: [
        { role: 'about', label: this.t('menu.about', { app: APP_NAME }) },
        { type: 'separator' },
        {
          label: this.t('menu.preferences'),
          accelerator: 'CmdOrCtrl+,',
          click: () => this.sendToRenderer('navigate', '/settings')
        },
        { type: 'separator' },
        { role: 'services', label: this.t('menu.services') },
        { type: 'separator' },
        { role: 'hide', label: this.t('menu.hide', { app: APP_NAME }) },
        { role: 'hideOthers', label: this.t('menu.hideOthers') },
        { role: 'unhide', label: this.t('menu.unhide') },
        { type: 'separator' },
        { role: 'quit', label: this.t('menu.quit', { app: APP_NAME }) }
      ]
    };
  }

  private buildFileMenu(): MenuItemConstructorOptions {
    return {
      label: this.t('menu.file'),
      submenu: [
        {
          label: this.t('menu.newReport'),
          accelerator: 'CmdOrCtrl+N',
          click: () => this.sendToRenderer('navigate', '/reports')
        },
        {
          label: this.t('menu.openConfig'),
          accelerator: 'CmdOrCtrl+O',
          click: () => this.sendToRenderer('open-config')
        },
        { type: 'separator' },
        {
          label: this.t('menu.exportReport'),
          accelerator: 'CmdOrCtrl+S',
          click: () => this.sendToRenderer('export-report')
        },
        { type: 'separator' },
        ...(process.platform === 'darwin' ? [] : [
          {
            label: this.t('menu.settings'),
            accelerator: 'Ctrl+,',
            click: () => this.sendToRenderer('navigate', '/settings')
          },
          { type: 'separator' as const },
          { role: 'quit' as const, label: this.t('menu.exit') }
        ])
      ]
    };
  }

  private buildEditMenu(): MenuItemConstructorOptions {
    return {
      label: this.t('menu.edit'),
      submenu: [
        { role: 'undo', label: this.t('menu.undo') },
        { role: 'redo', label: this.t('menu.redo') },
        { type: 'separator' },
        { role: 'cut', label: this.t('menu.cut') },
        { role: 'copy', label: this.t('menu.copy') },
        { role: 'paste', label: this.t('menu.paste') },
        { role: 'selectAll', label: this.t('menu.selectAll') },
        { type: 'separator' },
        {
          label: this.t('menu.find'),
          accelerator: 'CmdOrCtrl+F',
          click: () => this.sendToRenderer('find')
        }
      ]
    };
  }

  private buildViewMenu(): MenuItemConstructorOptions {
    return {
      label: this.t('menu.view'),
      submenu: [
        {
          label: this.t('menu.reload'),
          accelerator: 'CmdOrCtrl+R',
          click: (_item: MenuItem, focusedWindow?: BaseWindow) => (focusedWindow as BrowserWindow | undefined)?.reload()
        },
        ...(this.isDev ? [
          {
            label: this.t('menu.toggleDevTools'),
            accelerator: process.platform === 'darwin' ? 'Alt+Cmd+I' : 'Ctrl+Shift+I',
            click: (_item: MenuItem, focusedWindow?: BaseWindow) => (focusedWindow as BrowserWindow | undefined)?.webContents.toggleDevTools()
          } as MenuItemConstructorOptions
        ] : []),
        { type: 'separator' },
        { role: 'resetZoom', label: this.t('menu.actualSize') },
        { role: 'zoomIn', label: this.t('menu.zoomIn') },
        { role: 'zoomOut', label: this.t('menu.zoomOut') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: this.t('menu.toggleFullScreen') },
        {
          label: this.t('menu.toggleAlwaysOnTop'),
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => this.sendToRenderer('toggle-always-on-top')
        }
      ]
    };
  }

  private buildToolsMenu(): MenuItemConstructorOptions {
    return {
      label: this.t('menu.tools'),
      submenu: [
        {
          label: this.t('menu.checkUpdates'),
          click: () => this.sendToRenderer('check-updates')
        },
        { type: 'separator' },
        {
          label: this.t('menu.openLogs'),
          click: () => this.sendToRenderer('open-logs')
        },
        {
          label: this.t('menu.openAppData'),
          click: () => this.sendToRenderer('open-app-data')
        }
      ]
    };
  }

  private buildHelpMenu(): MenuItemConstructorOptions {
    return {
      label: this.t('menu.help'),
      submenu: [
        {
          label: this.t('menu.documentation'),
          click: () => shell.openExternal('https://github.com/ccusage/ccusage#readme')
        },
        {
          label: this.t('menu.reportIssue'),
          click: () => shell.openExternal('https://github.com/ccusage/ccusage/issues')
        },
        {
          label: this.t('menu.community'),
          click: () => shell.openExternal('https://github.com/ccusage/ccusage/discussions')
        },
        { type: 'separator' },
        {
          label: this.t('menu.sponsor'),
          click: () => shell.openExternal('https://github.com/sponsors/ryoppippi')
        },
        ...(process.platform !== 'darwin' ? [
          { type: 'separator' as const },
          { role: 'about' as const, label: this.t('menu.about', { app: APP_NAME }) }
        ] : [])
      ]
    };
  }

  private sendToRenderer(channel: string, ...args: unknown[]): void {
    const win = BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
    if (win) {
      win.webContents.send(channel, ...args);
    }
  }
}
