import type { Language } from '@shared/types';

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(language: Language, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${language}:${JSON.stringify(options)}`;
  let instance = formatterCache.get(key);
  if (!instance) {
    instance = new Intl.DateTimeFormat(language, options);
    formatterCache.set(key, instance);
  }
  return instance;
}

/** Weekday labels in Sunday-first order, used by the date picker and heat map. */
export function getWeekdayLabels(language: Language): string[] {
  const fmt = formatter(language, { weekday: 'short' });
  // 2024-01-07 was a Sunday.
  return Array.from({ length: 7 }, (_, index) => fmt.format(new Date(2024, 0, 7 + index)));
}

/** Jan … Dec labels in the active language. */
export function getMonthShortLabels(language: Language): string[] {
  const fmt = formatter(language, { month: 'short' });
  return Array.from({ length: 12 }, (_, index) => fmt.format(new Date(2024, index, 1)));
}

/** Localized "January 2026" / "2026年1月" heading for the date picker. */
export function formatMonthYear(language: Language, year: number, month: number): string {
  return formatter(language, { year: 'numeric', month: 'long' }).format(new Date(year, month, 1));
}

/** Localized "Dec 24, 2026" / "2026年12月24日" for an ISO date (YYYY-MM-DD). */
export function formatDisplayDate(language: Language, isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return formatter(language, { year: 'numeric', month: 'short', day: 'numeric' }).format(
    new Date(y, m - 1, d)
  );
}
