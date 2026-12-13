import { Menu, app, shell, BrowserWindow } from 'electron';
import type { BaseWindow, MenuItem, MenuItemConstructorOptions } from 'electron';
import { APP_NAME } from '../shared/constants';

export class MenuManager {
  private isDev: boolean;

  constructor() {
    this.isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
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
        { role: 'about', label: `About ${APP_NAME}` },
        { type: 'separator' },
        {
          label: 'Preferences...',
          accelerator: 'CmdOrCtrl+,',
          click: () => this.sendToRenderer('navigate', '/settings')
        },
        { type: 'separator' },
        { role: 'services', label: 'Services' },
        { type: 'separator' },
        { role: 'hide', label: `Hide ${APP_NAME}` },
        { role: 'hideOthers', label: 'Hide Others' },
        { role: 'unhide', label: 'Unhide' },
        { type: 'separator' },
        { role: 'quit', label: `Quit ${APP_NAME}` }
      ]
    };
  }

  private buildFileMenu(): MenuItemConstructorOptions {
    return {
      label: 'File',
      submenu: [
        {
          label: 'New Report',
          accelerator: 'CmdOrCtrl+N',
          click: () => this.sendToRenderer('navigate', '/reports')
        },
        {
          label: 'Open Config File',
          accelerator: 'CmdOrCtrl+O',
          click: () => this.sendToRenderer('open-config')
        },
        { type: 'separator' },
        {
          label: 'Export Report',
          accelerator: 'CmdOrCtrl+S',
          click: () => this.sendToRenderer('export-report')
        },
        { type: 'separator' },
        ...(process.platform === 'darwin' ? [] : [
          {
            label: 'Settings',
            accelerator: 'Ctrl+,',
            click: () => this.sendToRenderer('navigate', '/settings')
          },
          { type: 'separator' as const },
          { role: 'quit' as const, label: 'Exit' }
        ])
      ]
    };
  }

  private buildEditMenu(): MenuItemConstructorOptions {
    return {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Find',
          accelerator: 'CmdOrCtrl+F',
          click: () => this.sendToRenderer('find')
        }
      ]
    };
  }

  private buildViewMenu(): MenuItemConstructorOptions {
    return {
      label: 'View',
      submenu: [
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: (_item: MenuItem, focusedWindow?: BaseWindow) => (focusedWindow as BrowserWindow | undefined)?.reload()
        },
        ...(this.isDev ? [
          {
            label: 'Toggle Developer Tools',
            accelerator: process.platform === 'darwin' ? 'Alt+Cmd+I' : 'Ctrl+Shift+I',
            click: (_item: MenuItem, focusedWindow?: BaseWindow) => (focusedWindow as BrowserWindow | undefined)?.webContents.toggleDevTools()
          } as MenuItemConstructorOptions
        ] : []),
        { type: 'separator' },
        { role: 'resetZoom', label: 'Actual Size' },
        { role: 'zoomIn', label: 'Zoom In' },
        { role: 'zoomOut', label: 'Zoom Out' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Toggle Full Screen' },
        {
          label: 'Toggle Always On Top',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => this.sendToRenderer('toggle-always-on-top')
        }
      ]
    };
  }

  private buildToolsMenu(): MenuItemConstructorOptions {
    return {
      label: 'Tools',
      submenu: [
        {
          label: 'Check for Updates',
          click: () => this.sendToRenderer('check-updates')
        },
        { type: 'separator' },
        {
          label: 'Open Logs Folder',
          click: () => this.sendToRenderer('open-logs')
        },
        {
          label: 'Open App Data Folder',
          click: () => this.sendToRenderer('open-app-data')
        }
      ]
    };
  }

  private buildHelpMenu(): MenuItemConstructorOptions {
    return {
      label: 'Help',
      submenu: [
        {
          label: 'Documentation',
          click: () => shell.openExternal('https://github.com/ccusage/ccusage#readme')
        },
        {
          label: 'Report an Issue',
          click: () => shell.openExternal('https://github.com/ccusage/ccusage/issues')
        },
        {
          label: 'Community Projects',
          click: () => shell.openExternal('https://github.com/ccusage/ccusage/discussions')
        },
        { type: 'separator' },
        {
          label: 'Sponsor',
          click: () => shell.openExternal('https://github.com/sponsors/ryoppippi')
        },
        ...(process.platform !== 'darwin' ? [
          { type: 'separator' as const },
          { role: 'about' as const, label: `About ${APP_NAME}` }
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
