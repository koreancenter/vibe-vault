import { SupportedCurrency } from '../../types';
import { getCurrencySymbol, getUserActiveCurrencies, saveUserActiveCurrencies } from '../../utils';
import { INSTITUTION_CURRENCY_PATTERNS } from '../../assetDetection';

/**
 * Automatically detects currency from account / institution keyword
 */
export function detectCurrencyFromInstitution(text: string): SupportedCurrency | null {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  for (const item of INSTITUTION_CURRENCY_PATTERNS) {
    if (item.pattern.test(trimmed)) {
      return item.currency;
    }
  }
  return null;
}

/**
 * Visual balance prefix for currency display
 */
export function getBalancePrefix(currency: SupportedCurrency): string {
  return getCurrencySymbol(currency);
}

/**
 * Visual balance placeholder adapted to detected currency
 * e.g., 'Rp 0' for BNI, '₩0' for KRW, '$0' for Chase
 */
export function getBalancePlaceholder(currency: SupportedCurrency): string {
  if (currency === 'IDR') return 'Rp 0';
  if (currency === 'KRW') return '₩0';
  if (currency === 'USD') return '$0';
  const sym = getCurrencySymbol(currency);
  return `${sym}0`;
}

/**
 * Auto-registers currency into the user's active currencies list (userCurrencies)
 * if not already present. This seamlessly unlocks progressive multi-currency mode.
 */
export function ensureCurrencyRegistered(currency: SupportedCurrency): void {
  try {
    const upper = currency.toUpperCase();
    const currentList = getUserActiveCurrencies();
    if (!currentList.includes(upper)) {
      const updated = [...currentList, upper];
      saveUserActiveCurrencies(updated);
    }
  } catch (err) {
    console.error('Failed to register active currency:', err);
  }
}

