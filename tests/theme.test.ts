import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  resolveInitialTheme,
  resolveTheme,
} from '../src/renderer/src/utils/theme';

describe('resolveTheme', () => {
  it('returns explicit light and dark themes unchanged', () => {
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('dark', true)).toBe('dark');
  });

  it('resolves system theme from the dark-mode preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('prefers a saved explicit theme before first paint and falls back to system', () => {
    expect(resolveInitialTheme('dark', false)).toBe('dark');
    expect(resolveInitialTheme('light', true)).toBe('light');
    expect(resolveInitialTheme('system', true)).toBe('dark');
    expect(resolveInitialTheme(null, true)).toBe('dark');
    expect(resolveInitialTheme('invalid', false)).toBe('light');
  });
});

describe('theme stylesheets', () => {
  const stylesDir = path.resolve(__dirname, '../src/renderer/src/styles');

  it('defines dark tokens once and applies them only through resolved data-theme', () => {
    const globalCss = fs.readFileSync(path.join(stylesDir, 'global.css'), 'utf8');
    const switcherCss = fs.readFileSync(path.join(stylesDir, 'switcher.css'), 'utf8');

    expect(globalCss).not.toMatch(/data-theme\s*=\s*['"]?system/);
    expect(switcherCss).not.toMatch(/data-theme\s*=\s*['"]?system/);
    expect(globalCss.match(/\[data-theme='dark'\]\s*\{/g)).toHaveLength(1);
  });
});
