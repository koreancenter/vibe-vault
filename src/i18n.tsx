import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { SupportedCurrency } from './types';
import { translations, type TranslationKey, type TranslationDictionary } from './locales';

export { translations };
export type { TranslationKey, TranslationDictionary };

export type LanguageCode = 'ko' | 'en' | 'ja' | 'eu';

export function getLocalizedCurrencyName(currency: string, language: LanguageCode): string {
  if (!/^[A-Z]{3}$/.test(currency)) return currency;
  return new Intl.DisplayNames([language === 'eu' ? 'en-GB' : language], { type: 'currency' }).of(currency) || currency;
}

export const LANGUAGE_STORAGE_KEY = 'vibe_user_language';

export const DEFAULT_CURRENCY_BY_LANGUAGE: Record<LanguageCode, SupportedCurrency> = {
  ko: 'KRW',
  en: 'USD',
  ja: 'JPY',
  eu: 'EUR',
};

/**
 * Tier 2 Detection Helper: Matches navigator languages to one of the 4 supported regional codes
 */
export function detectBrowserLanguage(): LanguageCode {
  if (typeof navigator === 'undefined') return 'en';

  const languages =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language || ''];

  for (const rawLang of languages) {
    if (!rawLang) continue;
    const l = rawLang.toLowerCase();

    if (l.startsWith('ko')) return 'ko';
    if (l.startsWith('ja')) return 'ja';
    if (
      l.startsWith('de') ||
      l.startsWith('fr') ||
      l.startsWith('es') ||
      l.startsWith('it') ||
      l.startsWith('nl') ||
      l.startsWith('pt')
    ) {
      return 'eu';
    }
    if (l.startsWith('en')) return 'en';
  }

  // Tier 3 Canonical fallback
  return 'en';
}

/**
 * 3-Tier Language Resolution:
 * 1. Tier 1: localStorage saved preference ('vibe_user_language')
 * 2. Tier 2: navigator.language / languages browser detection
 * 3. Tier 3: Canonical fallback ('en')
 */
export function resolveInitialLanguage(): LanguageCode {
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY) as LanguageCode | null;
    if (saved && (saved === 'ko' || saved === 'en' || saved === 'ja' || saved === 'eu')) {
      return saved;
    }
  }

  return detectBrowserLanguage();
}

/**
 * Interpolates `{param}` placeholders in a translation template string.
 */
export function interpolateTranslation(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  let result = template;
  for (const [k, v] of Object.entries(params)) {
    result = result.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }
  return result;
}

export function translateKey(
  lang: LanguageCode,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const activeDict: TranslationDictionary = translations[lang] || translations.en;
  const template = activeDict[key] ?? translations.en[key] ?? String(key);
  return interpolateTranslation(template, params);
}

export interface I18nContextType {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  getLocalizedCategory: (catKeyOrName: string) => string;
  getLocalizedPaymentMethod: (method?: string, transactionType?: string) => string;
  getLocalizedTransactionType: (type: string) => string;
}

const I18nContext = createContext<I18nContextType | null>(null);

/**
 * Mapping of generic category keys / English names to translation keys
 */
const CATEGORY_TRANSLATION_MAP: Record<string, TranslationKey> = {
  Food: 'cat_food',
  food: 'cat_food',
  'Food & Dining': 'cat_food',
  식비: 'cat_food',
  Dining: 'cat_dining',
  dining: 'cat_dining',
  외식: 'cat_dining',
  Cafe: 'cat_cafe',
  cafe: 'cat_cafe',
  카페: 'cat_cafe',
  Living: 'cat_living',
  living: 'cat_living',
  'Living & Shopping': 'cat_living',
  '생활/쇼핑': 'cat_living',
  '생활·쇼핑': 'cat_living',
  Shopping: 'cat_living',
  Transport: 'cat_transport',
  transport: 'cat_transport',
  교통: 'cat_transport',
  Fixed: 'cat_fixed',
  fixed: 'cat_fixed',
  고정비: 'cat_fixed',
  고정지출: 'cat_fixed',
  Health: 'cat_health',
  health: 'cat_health',
  '건강·의료': 'cat_health',
  '의료/건강': 'cat_health',
  Leisure: 'cat_leisure',
  leisure: 'cat_leisure',
  '문화·여가': 'cat_leisure',
  '문화/여가': 'cat_leisure',
  Salary: 'cat_salary',
  salary: 'cat_salary',
  Income: 'cat_salary',
  급여: 'cat_salary',
  '급여/수입': 'cat_salary',
  Savings: 'cat_savings',
  savings: 'cat_savings',
  '저축·적금': 'cat_savings',
  Refund: 'cat_refund',
  refund: 'cat_refund',
  환불: 'cat_refund',
  Uncategorized: 'cat_uncategorized',
  uncategorized: 'cat_uncategorized',
  미분류: 'cat_uncategorized',
};

export function resolveLocalizedCategory(catKeyOrName: string, lang: LanguageCode): string {
  const dict: TranslationDictionary = translations[lang] || translations.en;
  if (!catKeyOrName) {
    return dict.cat_uncategorized;
  }
  const clean = catKeyOrName.trim();
  const transKey = CATEGORY_TRANSLATION_MAP[clean];
  if (transKey) {
    return dict[transKey] || clean;
  }
  return clean;
}

export function resolveLocalizedPaymentMethod(
  method?: string,
  transactionType?: string,
  lang: LanguageCode = 'en'
): string {
  const dict: TranslationDictionary = translations[lang] || translations.en;
  if (!method) {
    return transactionType === 'INCOME' ? dict.pay_bank_transfer : '';
  }

  const trimmed = method.trim();
  if (transactionType === 'INCOME') {
    return dict.pay_bank_transfer;
  }

  if (/^(?:credit\s*card|신용카드|card|카드|카드결제)$/i.test(trimmed)) {
    return dict.pay_credit_card;
  }
  if (/^(?:check\s*card|debit\s*card|체크카드)$/i.test(trimmed)) {
    return dict.pay_debit_card;
  }
  if (/^(?:bank\s*transfer|계좌이체|무통장|통장|계좌)$/i.test(trimmed)) {
    return dict.pay_bank_transfer;
  }
  if (/^(?:cash|현금)$/i.test(trimmed)) {
    return dict.pay_cash;
  }
  if (/^(?:fintech|간편결제|toss|pay|페이)$/i.test(trimmed)) {
    return dict.pay_fintech_pay;
  }

  return trimmed;
}

export function resolveLocalizedTransactionType(type: string, lang: LanguageCode): string {
  const dict: TranslationDictionary = translations[lang] || translations.en;
  const upper = (type || '').toUpperCase();
  if (upper === 'EXPENSE') return dict.type_expense;
  if (upper === 'INCOME') return dict.type_income;
  if (upper === 'TRANSFER') return dict.type_transfer;
  if (upper === 'SETTLEMENT') return dict.type_settlement;
  if (upper === 'ALL') return dict.filter_all;
  return type;
}

export interface I18nProviderProps {
  children: ReactNode;
}

export const I18nProvider: React.FC<I18nProviderProps> = ({ children }) => {
  const [language, setLanguageState] = useState<LanguageCode>(() => resolveInitialLanguage());

  // Listen for storage events across tabs or external changes
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === LANGUAGE_STORAGE_KEY && e.newValue) {
        const nextLang = e.newValue as LanguageCode;
        if (nextLang === 'ko' || nextLang === 'en' || nextLang === 'ja' || nextLang === 'eu') {
          setLanguageState(nextLang);
        }
      }
    };

    const handleCustomChange = (e: Event) => {
      const custom = e as CustomEvent<LanguageCode>;
      if (custom.detail) {
        setLanguageState(custom.detail);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('vibe-language-changed', handleCustomChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('vibe-language-changed', handleCustomChange);
    };
  }, []);

  const setLanguage = useCallback((lang: LanguageCode) => {
    setLanguageState(lang);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      } catch (err) {
        console.warn('Failed to save language to localStorage:', err);
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vibe-language-changed', { detail: lang }));
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>): string =>
      translateKey(language, key, params),
    [language]
  );

  const getLocalizedCategory = useCallback(
    (catKeyOrName: string) => resolveLocalizedCategory(catKeyOrName, language),
    [language]
  );

  const getLocalizedPaymentMethod = useCallback(
    (method?: string, transactionType?: string) =>
      resolveLocalizedPaymentMethod(method, transactionType, language),
    [language]
  );

  const getLocalizedTransactionType = useCallback(
    (type: string) => resolveLocalizedTransactionType(type, language),
    [language]
  );

  return (
    <I18nContext.Provider
      value={{
        language,
        setLanguage,
        t,
        getLocalizedCategory,
        getLocalizedPaymentMethod,
        getLocalizedTransactionType,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextType {
  const context = useContext(I18nContext);
  if (!context) {
    // Graceful fallback if invoked outside provider
    const fallbackLang = resolveInitialLanguage();
    return {
      language: fallbackLang,
      setLanguage: () => {},
      t: (key: TranslationKey, params?: Record<string, string | number>) =>
        translateKey(fallbackLang, key, params),
      getLocalizedCategory: (catKeyOrName: string) =>
        resolveLocalizedCategory(catKeyOrName, fallbackLang),
      getLocalizedPaymentMethod: (method?: string, transactionType?: string) =>
        resolveLocalizedPaymentMethod(method, transactionType, fallbackLang),
      getLocalizedTransactionType: (type: string) =>
        resolveLocalizedTransactionType(type, fallbackLang),
    };
  }
  return context;
}
