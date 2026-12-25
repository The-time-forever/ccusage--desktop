export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

/** localStorage key for the last saved theme preference (read before first paint). */
export const THEME_STORAGE_KEY = 'ccusage.themePreference';

/** Resolve the configured theme preference to the concrete theme applied to the DOM. */
export function resolveTheme(theme: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (theme === 'system') {
    return prefersDark ? 'dark' : 'light';
  }
  return theme;
}

/** Narrow untrusted storage values to a supported theme preference. */
export function parseThemePreference(value: string | null | undefined): ThemePreference | null {
  return value === 'light' || value === 'dark' || value === 'system' ? value : null;
}

/**
 * Pick the concrete theme before React renders. Explicit light/dark preferences
 * are applied immediately (so they do not flash the OS theme while config
 * loads); system or missing preference follows the current OS setting.
 */
export function resolveInitialTheme(
  storedPreference: string | null | undefined,
  prefersDark: boolean
): ResolvedTheme {
  return resolveTheme(parseThemePreference(storedPreference) ?? 'system', prefersDark);
}
