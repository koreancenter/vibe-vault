import React, { useState } from 'react';
import { clearAllTransactions, loadSampleData, resetAllDataToZero } from '../../../storage/db';
import { applyTheme } from '../../../utils';
import { evictAllServiceWorkerCaches } from '../../../hooks/usePWAInstall';
import { useI18n } from '../../../i18n';
import { Button, SectionHeader } from '../../ui';
import type { SettingsDataTabProps } from '../SettingsDataTab';

type Props = Pick<SettingsDataTabProps, 'onPinChanged' | 'setLegalOpen' | 'onDataChanged' | 'onDataReset' | 'onStatusMessage'> & {
  errorMessage: (error: unknown) => string;
  onBackupReset: () => void;
};

export const DangerZoneSection: React.FC<Props> = ({
  onPinChanged, setLegalOpen, onDataChanged, onDataReset, onStatusMessage, errorMessage, onBackupReset,
}) => {
  const { t } = useI18n();
  const [isClearingData, setIsClearingData] = useState(false);

  const handleLoadSampleData = async () => {
    setIsClearingData(true);
    try {
      const res = await loadSampleData();
      onStatusMessage?.({
        type: 'success',
        text: t('settings_sample_success', { accounts: res.accountsCount, debts: res.debtsCount, transactions: res.transactionsCount }),
      });
      onDataChanged?.();
    } catch (err: any) {
      onStatusMessage?.({ type: 'error', text: t('settings_sample_failed', { error: errorMessage(err) }) });
    } finally {
      setIsClearingData(false);
    }
  };

  const handleResetAllData = async () => {
    if (!window.confirm(t('settings_reset_confirm'))) {
      return;
    }
    setIsClearingData(true);
    try {
      await resetAllDataToZero();
      await clearAllTransactions().catch(() => {});
      localStorage.removeItem('vibe_engine_config');
      localStorage.removeItem('vibe_user_preferences');
      localStorage.removeItem('vibe_user_assets');
      localStorage.removeItem('vibe_last_export_date');
      localStorage.removeItem('vibe_saved_subscriptions');
      applyTheme('dark');
      onBackupReset();
      onPinChanged(false);
      await evictAllServiceWorkerCaches().catch(() => false);
      onStatusMessage?.({ type: 'success', text: t('settings_reset_success') });
      onDataReset?.();
      onDataChanged?.();
    } catch (err: any) {
      onStatusMessage?.({ type: 'error', text: t('settings_reset_failed', { error: errorMessage(err) }) });
    } finally {
      setIsClearingData(false);
    }
  };

  return (
    <>
      <div className="space-y-2">
        <SectionHeader title={t('settings_data_utilities')} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Button
            type="button"
            variant="secondary"
            id="load-sample-data-btn"
            onClick={handleLoadSampleData}
            disabled={isClearingData}
            className="py-2.5 px-3 rounded-xl text-xs font-medium flex items-center justify-center transition-all active:scale-98 disabled:opacity-50 bg-white/[0.03] hover:bg-white/[0.07] text-white border border-white/[0.08] cursor-pointer"
          >
            <span>{t('settings_sample_load')}</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            id="reset-all-data-btn"
            onClick={handleResetAllData}
            disabled={isClearingData}
            className="bg-white/[0.03] hover:bg-white/[0.07] text-white border border-white/[0.08] rounded-xl py-2.5 px-3 text-xs font-medium flex items-center justify-center transition-all active:scale-98 disabled:opacity-50 cursor-pointer"
          >
            <span>{t('settings_reset_all')}</span>
          </Button>
        </div>

        <p className="text-xs text-neutral-200 leading-snug mt-1.5 font-normal">
          {t('settings_reset_warning')}
        </p>

        {/* Canonical Legal Notice & Disclaimer Link */}
        <button
          type="button"
          id="legal-notice-btn"
          onClick={() => setLegalOpen(true)}
          className="w-full py-2 mt-1 rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-medium text-neutral-100 hover:text-white transition-all cursor-pointer"
        >
          <span>{t('legal_notice_link')}</span>
        </button>
      </div>

    </>
  );
};
