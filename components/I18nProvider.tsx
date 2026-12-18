'use client';

import React, { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from 'react';
import { getLocaleDirection, isValidLocale, Locale, MESSAGES, MessageKey } from '@/lib/i18n';

const LOCALE_STORAGE_KEY = 'coolify_gateway_locale';
const LOCALE_CHANGE_EVENT = 'coolify-gateway-locale-change';

function subscribeLocale(onStoreChange: () => void) {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(LOCALE_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(LOCALE_CHANGE_EVENT, onStoreChange);
  };
}

function getClientLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isValidLocale(stored)) return stored;
  } catch {
    // ignore storage restriction
  }
  return 'en';
}

function getServerLocale(): Locale {
  return 'en';
}

interface I18nContextValue {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  isRtl: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (key: MessageKey) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const locale = useSyncExternalStore(subscribeLocale, getClientLocale, getServerLocale);
  const dir = getLocaleDirection(locale);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dir = dir;
    }
  }, [locale, dir]);

  const setLocale = useCallback((next: Locale) => {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore storage restriction
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
      document.documentElement.dir = getLocaleDirection(next);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(LOCALE_CHANGE_EVENT));
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === 'en' ? 'ar' : 'en');
  }, [locale, setLocale]);

  const t = useCallback(
    (key: MessageKey): string => MESSAGES[locale][key],
    [locale]
  );

  return (
    <I18nContext.Provider
      value={{
        locale,
        dir,
        isRtl: locale === 'ar',
        setLocale,
        toggleLocale,
        t,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      locale: 'en',
      dir: 'ltr',
      isRtl: false,
      setLocale: () => {},
      toggleLocale: () => {},
      t: (key: MessageKey) => MESSAGES.en[key],
    };
  }
  return ctx;
}
