import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { createTranslator, resolveLanguage, type Translator } from '@shared/i18n';
import type { Language } from '@shared/types';

interface I18nContextValue {
  language: Language;
  t: Translator;
}

const fallbackTranslator = createTranslator('en');

const I18nContext = createContext<I18nContextValue>({
  language: 'en',
  t: fallbackTranslator,
});

interface I18nProviderProps {
  language: Language;
  children: ReactNode;
}

export function I18nProvider({ language, children }: I18nProviderProps) {
  const resolved = resolveLanguage(language);
  const value = useMemo<I18nContextValue>(
    () => ({ language: resolved, t: createTranslator(resolved) }),
    [resolved]
  );

  useEffect(() => {
    document.documentElement.lang = resolved;
  }, [resolved]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
