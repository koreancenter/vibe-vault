import React, { useEffect, useMemo, useState } from 'react';
import { Asset, FxRates, SupportedCurrency, Transaction } from '../types';
import { DEFAULT_FX_RATES, getUserAssets, getUserPreferences, saveUserAssets } from '../utils';
import { getAllTransactions } from '../storage/db';
import { detectSubscriptions } from '../autonomousFinance';
import { useI18n } from '../i18n';
import { AssetHoldingsPanel } from './assets/AssetHoldingsPanel';
import { MonthlyBudgetPanel } from './assets/MonthlyBudgetPanel';
import { FixedSubscriptionsPanel } from './assets/FixedSubscriptionsPanel';

export { INSTITUTION_CURRENCY_PATTERNS } from '../assetDetection';
export { detectCurrencyFromInstitution, getBalancePrefix, getBalancePlaceholder, ensureCurrencyRegistered } from './assets/assetHelpers';
export { MonthlyBudgetPanel as MonthlyBudgetSection } from './assets/MonthlyBudgetPanel';
export type { MonthlyBudgetPanelProps as MonthlyBudgetSectionProps } from './assets/MonthlyBudgetPanel';

interface SmartAssetSetupProps {
  onAssetsUpdated?: (assets: Asset[]) => void;
  theme?: 'dark' | 'light';
  currentCurrency?: SupportedCurrency;
  fxRates?: FxRates;
  initialSubTab?: 'assets' | 'budget' | 'subscriptions';
}

export const SmartAssetSetup: React.FC<SmartAssetSetupProps> = ({
  onAssetsUpdated, theme = 'dark', currentCurrency, fxRates, initialSubTab,
}) => {
  const { t } = useI18n();
  const [activeSection, setActiveSection] = useState<'assets' | 'budget' | 'subscriptions'>(initialSubTab || 'assets');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const effectiveCurrency: SupportedCurrency = useMemo(() => {
    if (currentCurrency) return currentCurrency;
    const prefs = getUserPreferences();
    return (prefs.currencySymbol as SupportedCurrency) || 'KRW';
  }, [currentCurrency]);
  const effectiveFxRates: FxRates = useMemo(() => fxRates || DEFAULT_FX_RATES, [fxRates]);

  useEffect(() => {
    if (initialSubTab) setActiveSection(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setAssets(getUserAssets());
    getAllTransactions()
      .then(txs => setTransactions(txs || []))
      .catch(() => {});
  }, []);

  const subscriptionsCount = useMemo(
    () => detectSubscriptions(transactions, effectiveCurrency, effectiveFxRates).length,
    [transactions, effectiveCurrency, effectiveFxRates],
  );

  const updateAssetsState = (newAssets: Asset[]) => {
    setAssets(newAssets);
    saveUserAssets(newAssets);
    onAssetsUpdated?.(newAssets);
  };

  return (
    <div className="space-y-4">
      {/* Sub-Navigation Switcher: Assets vs Monthly Budget vs Subscriptions */}
      <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3">
        <button
          type="button"
          id="subtab-btn-assets"
          onClick={() => setActiveSection('assets')}
          className={`h-8 px-3 text-xs rounded-full border transition-all whitespace-nowrap flex items-center gap-1.5 active:scale-95 cursor-pointer ${
            activeSection === 'assets'
              ? 'bg-white/[0.08] text-white font-semibold border-white/[0.12] shadow-xs'
              : 'bg-white/[0.02] text-neutral-200 hover:text-white hover:bg-white/[0.05] font-medium border-white/[0.08]'
          }`}
        >
          <span>{t('asset_holdings')}</span>
          <span className={`text-xs px-1.5 py-0.2 rounded-full font-medium ${
            activeSection === 'assets'
              ? 'bg-white/[0.12] text-white'
              : 'bg-white/[0.06] text-neutral-100'
          }`}>
            {assets.length}
          </span>
        </button>

        <button
          type="button"
          id="subtab-btn-monthly-budget"
          onClick={() => setActiveSection('budget')}
          className={`h-8 px-3 text-xs rounded-full border transition-all whitespace-nowrap flex items-center gap-1.5 active:scale-95 cursor-pointer ${
            activeSection === 'budget'
              ? 'bg-white/[0.08] text-white font-semibold border-white/[0.12] shadow-xs'
              : 'bg-white/[0.02] text-neutral-200 hover:text-white hover:bg-white/[0.05] font-medium border-white/[0.08]'
          }`}
        >
          <span>{t('tab_monthly_budget')}</span>
        </button>

        <button
          type="button"
          id="subtab-btn-subscriptions"
          onClick={() => setActiveSection('subscriptions')}
          className={`h-8 px-3 text-xs rounded-full border transition-all whitespace-nowrap flex items-center gap-1.5 active:scale-95 cursor-pointer ${
            activeSection === 'subscriptions'
              ? 'bg-white/[0.08] text-white font-semibold border-white/[0.12] shadow-xs'
              : 'bg-white/[0.02] text-neutral-200 hover:text-white hover:bg-white/[0.05] font-medium border-white/[0.08]'
          }`}
        >
          <span>{t('asset_subscriptions')}</span>
          {subscriptionsCount > 0 && (
            <span className={`text-xs px-1.5 py-0.2 rounded-full font-medium ${
              activeSection === 'subscriptions'
                ? 'bg-white/[0.12] text-white'
                : 'bg-white/[0.06] text-neutral-100'
            }`}>
              {subscriptionsCount}
            </span>
          )}
        </button>
      </div>

      {activeSection === 'budget' && (
        <MonthlyBudgetPanel
          theme={theme}
          onBudgetChanged={() => onAssetsUpdated?.(assets)}
        />
      )}
      {activeSection === 'subscriptions' && (
        <FixedSubscriptionsPanel
          transactions={transactions}
          currentCurrency={effectiveCurrency}
          fxRates={effectiveFxRates}
          theme={theme}
          onTransactionChange={() => {
            getAllTransactions().then(txs => setTransactions(txs || []));
            onAssetsUpdated?.(assets);
          }}
        />
      )}
      <AssetHoldingsPanel
        active={activeSection === 'assets'}
        assets={assets}
        onAssetsChange={updateAssetsState}
        theme={theme}
        effectiveCurrency={effectiveCurrency}
      />
    </div>
  );
};
