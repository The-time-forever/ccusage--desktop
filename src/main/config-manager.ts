import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import { AppConfig, Language } from '../shared/types';
import { DEFAULT_CONFIG } from '../shared/constants';
import { resolveLanguage } from '../shared/i18n';

export class ConfigManager {
  private configPath: string;
  private config: AppConfig;

  constructor() {
    this.configPath = path.join(app.getPath('userData'), 'config.json');
    this.config = this.loadConfig();
  }

  /**
   * First launch follows the OS locale instead of hardcoding English.
   * Must run after the `ready` event (ConfigManager is created there).
   */
  private getSystemLanguage(): Language {
    try {
      return resolveLanguage(app.getLocale());
    } catch {
      return 'en';
    }
  }

  private loadConfig(): AppConfig {
    const defaults: AppConfig = {
      ...DEFAULT_CONFIG,
      language: this.getSystemLanguage(),
    };

    try {
      if (fs.existsSync(this.configPath)) {
        const raw = fs.readFileSync(this.configPath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<AppConfig>;
        return {
          ...defaults,
          ...parsed,
          // Normalize legacy or unsupported values (e.g. `ja`) to a locale
          // the app can actually render.
          language: resolveLanguage(parsed.language ?? defaults.language),
        };
      }
    } catch (_err) {
      console.warn('Failed to load config, using defaults');
    }
    this.saveConfig(defaults);
    return defaults;
  }

  private saveConfig(config: AppConfig): void {
    try {
      const dir = path.dirname(this.configPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.configPath, JSON.stringify(config, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to save config:', err);
    }
  }

  public getConfig(): AppConfig {
    return { ...this.config };
  }

  public setConfig(updates: Partial<AppConfig>): AppConfig {
    const normalized: Partial<AppConfig> = updates.language === undefined
      ? updates
      : { ...updates, language: resolveLanguage(updates.language) };

    this.config = { ...this.config, ...normalized };
    this.saveConfig(this.config);
    return { ...this.config };
  }

  public getConfigPath(): string {
    return this.configPath;
  }
}
