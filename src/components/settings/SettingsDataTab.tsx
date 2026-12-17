import React, { useState } from 'react';
import { useI18n } from '../../i18n';
import { getVaultSecurityErrorKey } from '../../security/vaultSecurity';
import { CryptoBackupError, formatLastBackupDate, getLastBackupTimestamp, LEGACY_NO_BACKUP_DATE } from '../../security/cryptoBackup';
import { VaultSecuritySection } from './data/VaultSecuritySection';
import { EncryptedBackupSection } from './data/EncryptedBackupSection';
import { DangerZoneSection } from './data/DangerZoneSection';

export interface SettingsDataTabProps {
  onClose: () => void;
  isPinSet: boolean;
  onPinChanged: (isSet: boolean) => void;
  openPinSetupSignal?: number;
  setLegalOpen: (open: boolean) => void;
  onDataChanged?: () => void;
  onDataReset?: () => void;
  onOpenCsvImport?: () => void;
  onStatusMessage?: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export const SettingsDataTab: React.FC<SettingsDataTabProps> = (props) => {
  const { t } = useI18n();
  const errorMessage = (error: unknown) => {
    const key = getVaultSecurityErrorKey(error);
    if (key) return t(key);
    if (error instanceof CryptoBackupError) {
      if (error.code === 'EMPTY_PASSPHRASE') return t('settings_backup_passphrase_required');
      if (error.code === 'CORRUPTED_PAYLOAD') return t('settings_decrypt_corrupt');
    }
    return error instanceof Error ? error.message : String(error);
  };
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => getLastBackupTimestamp());
  const [lastExportedDate, setLastExportedDate] = useState<string | null>(() => {
    const stored = getLastBackupTimestamp();
    const legacy = typeof localStorage !== 'undefined' ? localStorage.getItem('vibe_last_export_date') : null;
    return formatLastBackupDate(stored) || (legacy === LEGACY_NO_BACKUP_DATE ? null : legacy);
  });
  return (
    <div className="space-y-3.5 animate-in fade-in duration-150">
      <VaultSecuritySection {...props} errorMessage={errorMessage} />
      <EncryptedBackupSection
        onDataChanged={props.onDataChanged}
        onStatusMessage={props.onStatusMessage}
        onOpenCsvImport={props.onOpenCsvImport}
        errorMessage={errorMessage}
        lastBackupAt={lastBackupAt}
        setLastBackupAt={setLastBackupAt}
        lastExportedDate={lastExportedDate}
        setLastExportedDate={setLastExportedDate}
      />
      <DangerZoneSection
        {...props}
        errorMessage={errorMessage}
        onBackupReset={() => {
          setLastBackupAt(null);
          setLastExportedDate(null);
        }}
      />
    </div>
  );
};
