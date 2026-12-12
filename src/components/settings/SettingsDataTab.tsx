import React, { useState, useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Download, Lock, Share2, Upload } from 'lucide-react';
import { CustomDarkSelect } from './CustomDarkSelect';
import {
  VaultLockConfig,
  getAutoLockConfig,
  saveAutoLockConfig,
  setVaultPin,
  removeVaultPin,
  lockVault,
  registerBiometricUnlock,
  disableBiometricUnlock,
  isBiometricUnlockEnabled,
  isBiometricAvailable as checkBiometricAvailable,
  getVaultSecurityErrorKey,
} from '../../security/vaultSecurity';
import {
  getAllTransactions,
  clearAllTransactions,
  loadSampleData,
  resetAllDataToZero,
} from '../../storage/db';
import {
  exportEncryptedBackup,
  decryptBackupData,
  isBinaryEnvelope,
  CryptoBackupError,
  recordLastBackupTimestamp,
  getLastBackupTimestamp,
  formatLastBackupDate,
  shouldShowBackupReminder,
  LEGACY_NO_BACKUP_DATE,
} from '../../security/cryptoBackup';
import {
  buildVaultSnapshot,
  applyVaultSnapshot,
  normalizeBackupPayload,
  summarizeBackupPayload,
  canShareBackupFile,
  triggerEncryptedBackupDownload,
  shareEncryptedBackupFile,
  VaultSnapshotSummary,
} from '../../storage/vaultSnapshot';
import { applyTheme } from '../../utils';
import { evictAllServiceWorkerCaches } from '../../hooks/usePWAInstall';
import { UnencryptedBackupPayloadV2 } from '../../types';
import { useI18n } from '../../i18n';

export interface SettingsDataTabProps {
  onClose: () => void;
  isPinSet: boolean;
  onPinChanged: (isSet: boolean) => void;
  openPinSetupSignal?: number;
  setLegalOpen: (open: boolean) => void;
  onDataChanged?: () => void;
  onDataReset?: () => void;
  onStatusMessage?: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export const SettingsDataTab: React.FC<SettingsDataTabProps> = ({
  onClose,
  isPinSet,
  onPinChanged,
  openPinSetupSignal = 0,
  setLegalOpen,
  onDataChanged,
  onDataReset,
  onStatusMessage,
}) => {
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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [autoLockConfigState, setAutoLockConfigState] = useState<VaultLockConfig>(() => getAutoLockConfig());
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<'set' | 'remove'>('set');
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => getLastBackupTimestamp());
  const [lastExportedDate, setLastExportedDate] = useState<string | null>(() => {
    const stored = getLastBackupTimestamp();
    const legacy = typeof localStorage !== 'undefined' ? localStorage.getItem('vibe_last_export_date') : null;
    return formatLastBackupDate(stored) || (legacy === LEGACY_NO_BACKUP_DATE ? null : legacy);
  });
  const [isClearingData, setIsClearingData] = useState(false);

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [preferredExportDelivery, setPreferredExportDelivery] = useState<'download' | 'share'>('download');
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exportPreview, setExportPreview] = useState<VaultSnapshotSummary | null>(null);
  const [isExportingBackup, setIsExportingBackup] = useState(false);

  const [isDecryptModalOpen, setIsDecryptModalOpen] = useState(false);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [isDecryptingBackup, setIsDecryptingBackup] = useState(false);
  const [pendingEncryptedData, setPendingEncryptedData] = useState<any>(null);

  const [pendingRestorePayload, setPendingRestorePayload] = useState<UnencryptedBackupPayloadV2 | null>(null);
  const [pendingRestoreSummary, setPendingRestoreSummary] = useState<VaultSnapshotSummary | null>(null);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);

  const [isBiometricSupported, setIsBiometricSupported] = useState(false);
  const [isBiometricEnabled, setIsBiometricEnabled] = useState<boolean>(() => isBiometricUnlockEnabled());
  const [showBiometricEnrollModal, setShowBiometricEnrollModal] = useState(false);
  const [biometricPin, setBiometricPin] = useState('');
  const [biometricError, setBiometricError] = useState<string | null>(null);
  const [isEnrollingBiometric, setIsEnrollingBiometric] = useState(false);
  const [transactionCount, setTransactionCount] = useState(0);

  const supportsFileShare = useMemo(() => canShareBackupFile(), []);
  const supportsWebShare = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return 'share' in navigator && 'canShare' in navigator && supportsFileShare;
  }, [supportsFileShare]);

  useEffect(() => {
    if (openPinSetupSignal > 0) {
      setPinModalMode('set');
      setPinInput('');
      setPinConfirmInput('');
      setPinError(null);
      setShowPinModal(true);
    }
  }, [openPinSetupSignal]);

  useEffect(() => {
    checkBiometricAvailable()
      .then((available) => setIsBiometricSupported(available))
      .catch(() => setIsBiometricSupported(false));
    setIsBiometricEnabled(isBiometricUnlockEnabled());
  }, [isPinSet]);

  useEffect(() => {
    let cancelled = false;
    getAllTransactions()
      .then((list) => {
        if (!cancelled) setTransactionCount(list.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [lastBackupAt]);

  const formattedLastBackupDate = useMemo(() => {
    const isoDate = formatLastBackupDate(lastBackupAt);
    if (isoDate) return isoDate;
    if (lastExportedDate) return lastExportedDate;
    return null;
  }, [lastBackupAt, lastExportedDate]);

  const showQuietBackupReminder = useMemo(
    () => shouldShowBackupReminder(lastBackupAt, transactionCount),
    [lastBackupAt, transactionCount]
  );

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    try {
      if (pinModalMode === 'set') {
        if (pinInput.length < 4) {
          setPinError(t('settings_pin_minimum'));
          return;
        }
        if (pinInput !== pinConfirmInput) {
          setPinError(t('settings_pin_mismatch'));
          return;
        }
        await setVaultPin(pinInput);
        onPinChanged(true);
        setShowPinModal(false);
        setPinInput('');
        setPinConfirmInput('');
        onStatusMessage?.({ type: 'success', text: t('settings_pin_set_success') });
      } else {
        const removed = await removeVaultPin(currentPinInput);
        if (!removed) {
          setPinError(t('settings_pin_wrong'));
          return;
        }
        onPinChanged(false);
        setShowPinModal(false);
        setCurrentPinInput('');
        onStatusMessage?.({ type: 'success', text: t('settings_pin_removed') });
      }
    } catch (err: any) {
      setPinError(errorMessage(err) || t('settings_pin_error'));
    }
  };

  const handleOpenExportModal = (delivery: 'download' | 'share' = 'download') => {
    setPreferredExportDelivery(delivery);
    setExportPassphrase('');
    setExportPreview(null);
    setIsExportModalOpen(true);
    buildVaultSnapshot()
      .then((snap) => setExportPreview(summarizeBackupPayload(snap)))
      .catch(() => {});
  };

  const handlePerformExport = async (delivery: 'download' | 'share' = preferredExportDelivery) => {
    if (!exportPassphrase.trim()) {
      onStatusMessage?.({
        type: 'error',
        text: t('settings_backup_passphrase_required'),
      });
      return;
    }

    setIsExportingBackup(true);
    try {
      const snapshot = await buildVaultSnapshot();
      const summary = summarizeBackupPayload(snapshot);
      const { filename: baseFilename, encryptedPayload } = await exportEncryptedBackup(
        snapshot,
        exportPassphrase.trim(),
        { appName: 'Vibe Vault Pro' }
      );
      const vvltFilename = baseFilename.replace(/\.vibe\.enc$/i, '.vvlt');

      let deliveryStatus: 'downloaded' | 'shared' | 'cancelled' = 'downloaded';
      if (delivery === 'share') {
        const shareResult = await shareEncryptedBackupFile(vvltFilename, encryptedPayload, {
          title: 'Vibe Vault Encrypted Backup',
          text: t('settings_backup_share_text'),
        });
        if (shareResult === 'shared') {
          deliveryStatus = 'shared';
        } else if (shareResult === 'cancelled') {
          deliveryStatus = 'cancelled';
        } else {
          triggerEncryptedBackupDownload(vvltFilename, encryptedPayload);
        }
      } else {
        triggerEncryptedBackupDownload(vvltFilename, encryptedPayload);
      }

      if (deliveryStatus === 'cancelled') return;

      const savedIso = recordLastBackupTimestamp();
      setLastBackupAt(savedIso);
      setLastExportedDate(formatLastBackupDate(savedIso));
      setIsExportModalOpen(false);
      setExportPassphrase('');
      onStatusMessage?.({
        type: 'success',
        text: t(deliveryStatus === 'shared' ? 'settings_backup_shared' : 'settings_backup_saved', {
          accounts: summary.accountCount, debts: summary.debtCount, transactions: summary.transactionCount, ledgers: summary.spaceCount,
        }),
      });
    } catch (err: any) {
      onStatusMessage?.({
        type: 'error',
        text: t('settings_backup_export_failed', { error: errorMessage(err) }),
      });
    } finally {
      setIsExportingBackup(false);
    }
  };

  const prepareRestore = (payload: any) => {
    const normalized = normalizeBackupPayload(payload);
    const summary = summarizeBackupPayload(normalized);
    if (!normalized || !summary.hasAnyData) {
      onStatusMessage?.({
        type: 'error',
        text: t('settings_restore_no_data'),
      });
      return;
    }
    setPendingRestorePayload(normalized);
    setPendingRestoreSummary(summary);
    setIsMergeModalOpen(true);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const uint8 = new Uint8Array(await file.arrayBuffer());
      if (isBinaryEnvelope(uint8)) {
        setPendingEncryptedData(uint8);
        setDecryptPassphrase('');
        setIsDecryptModalOpen(true);
        return;
      }

      let json: any;
      try {
        json = JSON.parse(new TextDecoder('utf-8').decode(uint8));
      } catch {
        onStatusMessage?.({
          type: 'error',
          text: t('settings_restore_invalid_file'),
        });
        return;
      }

      if (
        json.cipher === 'AES-GCM-256' ||
        json.format === 'vibe-vault-encrypted-v1' ||
        json.format === 'vibe-encrypted-v2' ||
        json.version === 'VVLT_V1' ||
        json.magic === 'VVLT_V1'
      ) {
        setPendingEncryptedData(json);
        setDecryptPassphrase('');
        setIsDecryptModalOpen(true);
        return;
      }

      prepareRestore(json);
    } catch (err: any) {
      onStatusMessage?.({
        type: 'error',
        text: t('settings_restore_read_failed', { error: errorMessage(err) }),
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePerformDecryption = async () => {
    if (!decryptPassphrase.trim() || !pendingEncryptedData || isDecryptingBackup) return;
    setIsDecryptingBackup(true);
    try {
      const decrypted = await decryptBackupData(pendingEncryptedData, decryptPassphrase.trim());
      setIsDecryptModalOpen(false);
      setPendingEncryptedData(null);
      setDecryptPassphrase('');
      prepareRestore(decrypted);
    } catch (err: any) {
      let errorText = t('settings_decrypt_failed');
      if (err instanceof CryptoBackupError) {
        if (err.code === 'INVALID_PASSPHRASE') {
          errorText = t('settings_decrypt_invalid_passphrase');
        } else if (err.code === 'TAMPERED_PAYLOAD') {
          errorText = t('settings_decrypt_tampered');
        } else if (err.code === 'CORRUPTED_PAYLOAD') {
          errorText = t('settings_decrypt_corrupt');
        } else if (err.code === 'UNSUPPORTED_VERSION') {
          errorText = t('settings_decrypt_version');
        } else {
          errorText = errorMessage(err);
        }
      } else if (err?.message) {
        errorText = err.message;
      }
      onStatusMessage?.({ type: 'error', text: errorText });
    } finally {
      setIsDecryptingBackup(false);
    }
  };

  const handleExecuteRestore = async (mode: 'merge' | 'overwrite') => {
    if (!pendingRestorePayload || isRestoringBackup) return;
    setIsRestoringBackup(true);
    try {
      const { stats } = await applyVaultSnapshot(pendingRestorePayload, mode);
      setIsMergeModalOpen(false);
      setPendingRestorePayload(null);
      setPendingRestoreSummary(null);

      const msg = t(mode === 'merge' ? 'settings_restore_merge_success' : 'settings_restore_overwrite_success', {
        accounts: stats.assetAccounts.total, added: stats.assetAccounts.added, updated: stats.assetAccounts.updated,
        debts: stats.debts.total, transactions: mode === 'merge' ? stats.transactions.added : stats.transactions.total,
        skipped: stats.transactions.skipped, ledgers: stats.spaces.total,
      });

      onStatusMessage?.({ type: 'success', text: msg });
      onDataChanged?.();
    } catch (err: any) {
      onStatusMessage?.({
        type: 'error',
        text: t('settings_restore_failed', { error: errorMessage(err) }),
      });
    } finally {
      setIsRestoringBackup(false);
    }
  };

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
      setLastBackupAt(null);
      setLastExportedDate(null);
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


  const handleEnrollBiometric = async (e: React.FormEvent) => {
    e.preventDefault();
    setBiometricError(null);
    setIsEnrollingBiometric(true);
    try {
      const res = await registerBiometricUnlock(biometricPin);
      if (res.success) {
        setIsBiometricEnabled(true);
        setShowBiometricEnrollModal(false);
        setBiometricPin('');
        if (onStatusMessage) {
          onStatusMessage({ type: 'success', text: t('settings_biometric_enabled') });
        }
      } else {
        setBiometricError(res.errorKey ? t(res.errorKey) : res.error || t('settings_biometric_failed'));
      }
    } catch (err: any) {
      setBiometricError(errorMessage(err) || t('settings_biometric_failed'));
    } finally {
      setIsEnrollingBiometric(false);
    }
  };

  const handleDisableBiometric = async () => {
    await disableBiometricUnlock();
    setIsBiometricEnabled(false);
    if (onStatusMessage) {
      onStatusMessage({ type: 'success', text: t('settings_biometric_disabled') });
    }
  };

  return (
    <div className="space-y-3.5 animate-in fade-in duration-150">
      {/* Group 1: 금고 보안 & 자동 잠금 */}
      <div className="space-y-2.5 border-b border-white/[0.06] pb-3.5">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-white">
            <span>{t('settings_security_title')}</span>
          </div>
          {isPinSet && (
            <button
              type="button"
              onClick={() => {
                onClose();
                lockVault();
              }}
              className="text-xs px-2.5 py-1 rounded-full font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-white transition-colors cursor-pointer"
            >
              {t('settings_lock_now')}
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {/* PIN 설정 상태 & 버튼 */}
          <div className="flex items-center justify-between gap-2 py-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs text-neutral-100 font-medium">{t('settings_security_pin')}</span>
              {isPinSet ? (
                <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                  {t('settings_configured')}
                </span>
              ) : (
                <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-white/[0.03] text-neutral-100 border border-white/[0.08]">
                  {t('settings_not_configured')}
                </span>
              )}
            </div>

            {isPinSet ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPinModalMode('set');
                    setPinInput('');
                    setPinConfirmInput('');
                    setPinError(null);
                    setShowPinModal(true);
                  }}
                  className="h-10 px-3.5 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-white transition-all active:scale-95 flex items-center justify-center cursor-pointer"
                >
                  {t('settings_pin_change')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinModalMode('remove');
                    setCurrentPinInput('');
                    setPinError(null);
                    setShowPinModal(true);
                  }}
                  className="h-10 px-3.5 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-neutral-100 hover:text-white transition-all active:scale-95 flex items-center justify-center cursor-pointer"
                >
                  {t('settings_pin_remove')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPinModalMode('set');
                  setPinInput('');
                  setPinConfirmInput('');
                  setPinError(null);
                  setShowPinModal(true);
                }}
                className="h-10 px-4 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-white transition-all active:scale-95 flex items-center justify-center cursor-pointer"
              >
                {t('settings_pin_set')}
              </button>
            )}
          </div>

          {/* 자동 잠금 드롭다운 */}
          <div className="flex items-center justify-between gap-2 py-1.5 border-t border-white/[0.06]">
            <span className="text-xs text-neutral-100 font-medium">{t('settings_auto_lock')}</span>
            <div className="w-28">
              <CustomDarkSelect
                value={!autoLockConfigState.enabled ? 'disabled' : String(autoLockConfigState.timeoutMinutes)}
                options={[
                  { value: '0', label: t('settings_immediately') },
                  { value: '5', label: t('settings_minutes', { count: 5 }) },
                  { value: '15', label: t('settings_minutes', { count: 15 }) },
                  { value: '30', label: t('settings_minutes', { count: 30 }) },
                  { value: '60', label: t('settings_one_hour') },
                  { value: 'disabled', label: t('settings_disabled') },
                ]}
                onChange={(val) => {
                  const isDisabled = val === 'disabled';
                  const mins = isDisabled ? 0 : parseInt(val, 10);
                  const updated = { 
                    ...autoLockConfigState, 
                    timeoutMinutes: mins, 
                    enabled: !isDisabled,
                    lockOnVisibilityHidden: !isDisabled && mins === 0
                  };
                  setAutoLockConfigState(updated);
                  saveAutoLockConfig(updated);
                }}
                theme="dark"
                size="sm"
              />
            </div>
          </div>

          {/* 생체인증 잠금 해제 (WebAuthn / Passkey) */}
          <div className="flex items-center justify-between gap-2 py-1.5 border-t border-white/[0.06]">
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <span className="text-xs text-neutral-100 font-medium">{t('settings_biometric')}</span>
                {isBiometricEnabled ? (
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                    {t('settings_enabled')}
                  </span>
                ) : !isBiometricSupported ? (
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-white/[0.03] text-neutral-100 border border-white/[0.08]">
                    {t('settings_device_unsupported')}
                  </span>
                ) : (
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-white/[0.03] text-neutral-100 border border-white/[0.08]">
                    {t(isPinSet ? 'settings_not_configured' : 'settings_pin_needed')}
                  </span>
                )}
              </div>
              <span className="text-xs text-neutral-200 font-normal mt-0.5">
                {t('settings_biometric_desc')}
              </span>
            </div>

            {isBiometricEnabled ? (
              <button
                type="button"
                onClick={handleDisableBiometric}
                className="h-10 px-3.5 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-white transition-all active:scale-95 flex items-center justify-center cursor-pointer"
              >
                {t('settings_disable')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBiometricPin('');
                  setBiometricError(null);
                  setShowBiometricEnrollModal(true);
                }}
                disabled={!isPinSet || !isBiometricSupported}
                className="h-10 px-4 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-white transition-all active:scale-95 flex items-center justify-center disabled:bg-white/[0.02] disabled:text-neutral-300 disabled:border-white/[0.06] disabled:pointer-events-none cursor-pointer"
              >
                {t('settings_register')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Group 2: 100% 로컬 암호화 백업 및 기기 간 스마트 병합 */}
      <div className="space-y-2.5 border-b border-white/[0.06] pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-white">
            <span>{t('settings_backup_title')}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {showQuietBackupReminder && (
              <span
                id="quiet-backup-reminder"
                className="inline-flex items-center gap-1.5 text-[11px] text-amber-300/85 font-normal"
              >
                <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-amber-400/80" />
                <span>{t('settings_backup_suggested')}</span>
              </span>
            )}
            <span className="text-xs text-neutral-300 font-normal">
              {t('settings_backup_last')}{' '}
              <span className="font-mono text-white tabular-nums">
                {formattedLastBackupDate || t('settings_backup_none')}
              </span>
            </span>
          </div>
        </div>

        <p className="text-xs text-neutral-300 leading-relaxed font-normal">
          {t('settings_backup_desc')}
        </p>

        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleOpenExportModal('download')}
              className="py-2.5 px-3 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-white flex items-center justify-center gap-1.5 transition-all active:scale-98 cursor-pointer"
            >
              <Download size={13} className="shrink-0 text-neutral-200" />
              <span className="truncate">{t('settings_backup_download')}</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="py-2.5 px-3 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-white flex items-center justify-center gap-1.5 transition-all active:scale-98 cursor-pointer"
            >
              <Upload size={13} className="shrink-0 text-neutral-200" />
              <span className="truncate">{t('settings_backup_restore')}</span>
            </button>
            <input
              ref={fileInputRef as any}
              type="file"
              accept=".vvlt,.vibe.enc,.enc,.json"
              className="hidden"
              onChange={handleRestoreFile}
            />
          </div>

          {supportsWebShare && (
            <button
              type="button"
              id="share-backup-btn"
              onClick={() => handleOpenExportModal('share')}
              className="w-full py-2.5 px-3 rounded-xl text-xs font-medium bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.1] text-neutral-100 hover:text-white flex items-center justify-center gap-1.5 transition-all active:scale-98 cursor-pointer"
            >
              <Share2 size={13} className="shrink-0 text-sky-300" />
              <span>{t('settings_backup_share')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Group 3: 데이터 유틸리티 */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-white">
          <span>{t('settings_data_utilities')}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            id="load-sample-data-btn"
            onClick={handleLoadSampleData}
            disabled={isClearingData}
            className="py-2.5 px-3 rounded-xl text-xs font-medium flex items-center justify-center transition-all active:scale-98 disabled:opacity-50 bg-white/[0.03] hover:bg-white/[0.07] text-white border border-white/[0.08] cursor-pointer"
          >
            <span>{t('settings_sample_load')}</span>
          </button>

          <button
            type="button"
            id="reset-all-data-btn"
            onClick={handleResetAllData}
            disabled={isClearingData}
            className="bg-white/[0.03] hover:bg-white/[0.07] text-white border border-white/[0.08] rounded-xl py-2.5 px-3 text-xs font-medium flex items-center justify-center transition-all active:scale-98 disabled:opacity-50 cursor-pointer"
          >
            <span>{t('settings_reset_all')}</span>
          </button>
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

      {/* WebAuthn Biometric Enrollment Modal */}
      {showBiometricEnrollModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150"
          onClick={() => setShowBiometricEnrollModal(false)}
        >
          <div
            className="w-full max-w-xs border border-white/[0.08] rounded-2xl p-6 space-y-4 shadow-2xl animate-in zoom-in-95 duration-150 bg-[#0E1015] backdrop-blur-2xl text-white antialiased"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold tracking-tight text-white">{t('settings_biometric_register_title')}</h3>
              <p className="text-xs text-neutral-200 font-normal mt-0.5">
                {t('settings_biometric_register_desc')}
              </p>
            </div>

            <form onSubmit={handleEnrollBiometric} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-100 block">
                  {t('settings_pin_current')}
                </label>
                <input
                  type="password"
                  maxLength={12}
                  value={biometricPin}
                  onChange={(e) => setBiometricPin(e.target.value)}
                  placeholder={t('settings_pin_enter')}
                  className="w-full px-3 py-2 rounded-xl text-xs border outline-none font-mono tracking-widest text-center bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
                  autoFocus
                />
              </div>

              {biometricError && (
                <div className="text-xs text-amber-200 font-medium flex items-center gap-1">
                  <span>{biometricError}</span>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBiometricEnrollModal(false)}
                  className="flex-1 py-2 rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-100 hover:text-white hover:bg-white/[0.07] text-xs font-medium transition-colors"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={biometricPin.length < 4 || isEnrollingBiometric}
                  className="flex-1 py-2 rounded-xl bg-white text-black hover:bg-neutral-100 font-semibold text-xs transition-all active:scale-95 shadow-sm disabled:bg-white/35 disabled:text-black"
                >
                  {t(isEnrollingBiometric ? 'settings_registering' : 'settings_biometric_register')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Encrypted Full Vault Backup Export Modal */}
      {isExportModalOpen && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150"
          onClick={() => !isExportingBackup && setIsExportModalOpen(false)}
        >
          <div
            className="w-full max-w-sm border border-white/[0.08] rounded-2xl p-6 space-y-4 shadow-2xl animate-in zoom-in-95 duration-150 bg-[#0E1015] backdrop-blur-2xl text-white antialiased"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold tracking-tight text-white">
                {t('settings_backup_modal_title')}
              </h3>
              <p className="text-xs text-neutral-200 font-normal mt-0.5">
                {t('settings_backup_contents')}
              </p>
            </div>

            {exportPreview && (
              <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-2.5 text-center">
                {[
                  { count: exportPreview.accountCount, label: t('settings_backup_accounts') },
                  { count: exportPreview.debtCount, label: t('settings_backup_debts') },
                  { count: exportPreview.transactionCount, label: t('settings_backup_transactions') },
                  { count: exportPreview.spaceCount, label: t('settings_backup_ledgers') },
                ].map((item) => (
                  <div key={item.label}>
                    <div className="text-xs font-semibold text-white tabular-nums">{item.count}</div>
                    <div className="text-[11px] text-neutral-300">{item.label}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="p-3 rounded-xl border border-sky-500/20 bg-sky-500/[0.04] flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-medium text-sky-200 flex items-center gap-1.5">
                  <Lock size={12} className="text-sky-300 shrink-0" />
                  {t('settings_backup_encryption')}
                </span>
                <span className="text-xs text-neutral-200 font-normal block mt-0.5">
                  {t('settings_backup_encryption_desc')}
                </span>
              </div>
              <span className="text-xs text-sky-200 font-mono font-medium shrink-0">E2EE</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-100 block">
                {t('settings_backup_passphrase')}
              </label>
              <input
                type="password"
                value={exportPassphrase}
                onChange={(e) => setExportPassphrase(e.target.value)}
                disabled={isExportingBackup}
                placeholder={t('settings_backup_passphrase_placeholder')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && exportPassphrase.trim() && !isExportingBackup) {
                    void handlePerformExport(preferredExportDelivery);
                  }
                }}
                className="w-full px-3 py-2 rounded-xl text-xs border outline-none bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
              />
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isExportingBackup}
                  onClick={() => setIsExportModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-100 hover:text-white hover:bg-white/[0.07] text-xs font-medium transition-colors disabled:opacity-50"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={isExportingBackup || !exportPassphrase.trim()}
                  onClick={() => void handlePerformExport(preferredExportDelivery === 'share' && supportsFileShare ? 'share' : 'download')}
                  className="flex-1 py-2.5 rounded-xl bg-white text-black hover:bg-neutral-100 disabled:bg-white/35 disabled:text-black font-semibold text-xs transition-all active:scale-95 shadow-sm flex items-center justify-center gap-1.5"
                >
                  {preferredExportDelivery === 'share' && supportsFileShare ? <Share2 size={13} /> : <Download size={13} />}
                  <span>
                    {isExportingBackup
                      ? t('settings_backup_encrypting')
                      : preferredExportDelivery === 'share' && supportsFileShare
                        ? t('settings_backup_share_action')
                        : t('settings_backup_save_file')}
                  </span>
                </button>
              </div>

              {supportsFileShare && preferredExportDelivery === 'download' && (
                <button
                  type="button"
                  disabled={isExportingBackup || !exportPassphrase.trim()}
                  onClick={() => void handlePerformExport('share')}
                  className="w-full py-2.5 rounded-xl border border-sky-400/25 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-40 text-sky-100 font-medium text-xs transition-all flex items-center justify-center gap-1.5"
                >
                  <Share2 size={13} />
                  <span>
                    {t('settings_backup_share_cloud')}
                  </span>
                </button>
              )}

              {preferredExportDelivery === 'share' && (
                <button
                  type="button"
                  disabled={isExportingBackup || !exportPassphrase.trim()}
                  onClick={() => void handlePerformExport('download')}
                  className="w-full py-2 rounded-xl border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06] disabled:opacity-40 text-neutral-200 hover:text-white font-medium text-xs transition-all flex items-center justify-center gap-1.5"
                >
                  <Download size={13} />
                  <span>{t('settings_backup_download_instead')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Decrypt Password Prompt Modal */}
      {isDecryptModalOpen && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150"
          onClick={() => !isDecryptingBackup && setIsDecryptModalOpen(false)}
        >
          <div
            className="w-full max-w-sm border border-white/[0.08] rounded-2xl p-6 space-y-4 shadow-2xl animate-in zoom-in-95 duration-150 bg-[#0E1015] backdrop-blur-2xl text-white antialiased"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold tracking-tight text-white">
                {t('settings_decrypt_title')}
              </h3>
              <p className="text-xs text-neutral-200 font-normal mt-0.5">
                {t('settings_decrypt_protected')}
              </p>
            </div>

            <p className="text-xs text-neutral-200 leading-relaxed font-normal">
              {t('settings_decrypt_desc')}
            </p>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-100 block">
                {t('settings_decrypt_passphrase')}
              </label>
              <input
                type="password"
                value={decryptPassphrase}
                onChange={(e) => setDecryptPassphrase(e.target.value)}
                disabled={isDecryptingBackup}
                placeholder={t('settings_decrypt_placeholder')}
                autoFocus
                className="w-full px-3 py-2 rounded-xl text-xs border outline-none bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && decryptPassphrase.trim() && !isDecryptingBackup) {
                    void handlePerformDecryption();
                  }
                }}
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={isDecryptingBackup}
                onClick={() => {
                  setIsDecryptModalOpen(false);
                  setPendingEncryptedData(null);
                }}
                className="flex-1 py-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-100 hover:text-white hover:bg-white/[0.07] text-xs font-medium transition-colors disabled:opacity-50"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={!decryptPassphrase.trim() || isDecryptingBackup}
                onClick={() => void handlePerformDecryption()}
                className="flex-1 py-2.5 rounded-xl bg-white text-black hover:bg-neutral-100 disabled:bg-white/35 disabled:text-black font-semibold text-xs transition-all active:scale-95 shadow-sm"
              >
                {isDecryptingBackup
                  ? t('settings_decrypting')
                  : t('settings_decrypt_continue')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Smart Deduplicated Merge / Overwrite Modal */}
      {isMergeModalOpen && pendingRestorePayload && pendingRestoreSummary && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150"
          onClick={() => !isRestoringBackup && setIsMergeModalOpen(false)}
        >
          <div
            className="w-full max-w-sm border border-white/[0.08] rounded-2xl p-6 space-y-4 shadow-2xl animate-in zoom-in-95 duration-150 bg-[#0E1015] backdrop-blur-2xl text-white antialiased"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold tracking-tight text-white">
                {t('settings_restore_title')}
              </h3>
              <p className="text-xs text-neutral-200 font-normal mt-0.5">
                {t('settings_restore_snapshot', { version: pendingRestoreSummary.version })}
              </p>
            </div>

            <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-2.5 text-center">
              {[
                { count: pendingRestoreSummary.accountCount, label: t('settings_backup_accounts') },
                { count: pendingRestoreSummary.debtCount, label: t('settings_backup_debts') },
                { count: pendingRestoreSummary.transactionCount, label: t('settings_backup_transactions') },
                { count: pendingRestoreSummary.spaceCount, label: t('settings_backup_ledgers') },
              ].map((item) => (
                <div key={item.label}>
                  <div className="text-xs font-semibold text-white tabular-nums">{item.count}</div>
                  <div className="text-[11px] text-neutral-300">{item.label}</div>
                </div>
              ))}
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => void handleExecuteRestore('merge')}
                className="w-full p-3 rounded-xl border border-white/15 bg-white/[0.05] hover:bg-white/[0.09] disabled:opacity-50 text-white text-left transition-all flex flex-col gap-1"
              >
                <div className="flex items-center gap-1.5 font-semibold text-xs text-white">
                  <CheckCircle2 size={14} />
                  <span>{t('settings_restore_merge')}</span>
                </div>
                <span className="text-xs text-neutral-200 font-normal">
                  {t('settings_restore_merge_desc')}
                </span>
              </button>

              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => void handleExecuteRestore('overwrite')}
                className="w-full p-3 rounded-xl border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06] disabled:opacity-50 text-white text-left transition-all flex flex-col gap-1"
              >
                <div className="flex items-center gap-1.5 font-semibold text-xs text-amber-300">
                  <AlertTriangle size={14} />
                  <span>{t('settings_restore_overwrite')}</span>
                </div>
                <span className="text-xs text-neutral-200 font-normal">
                  {t('settings_restore_overwrite_desc')}
                </span>
              </button>
            </div>

            <button
              type="button"
              disabled={isRestoringBackup}
              onClick={() => {
                setIsMergeModalOpen(false);
                setPendingRestorePayload(null);
                setPendingRestoreSummary(null);
              }}
              className="w-full py-2 rounded-xl text-xs font-medium text-neutral-200 hover:text-white transition-colors disabled:opacity-50"
            >
              {isRestoringBackup
                ? t('settings_restoring')
                : t('settings_restore_cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Vault PIN Setup / Remove Modal */}
      {showPinModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150"
          onClick={() => setShowPinModal(false)}
        >
          <div
            className="w-full max-w-xs border border-white/[0.08] rounded-2xl p-6 space-y-4 shadow-2xl animate-in zoom-in-95 duration-150 bg-[#0E1015] backdrop-blur-2xl text-white antialiased"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold tracking-tight text-white">
                {t(pinModalMode === 'set' ? 'settings_pin_set_title' : 'settings_pin_remove_title')}
              </h3>
              <p className="text-xs text-neutral-200 font-normal mt-0.5">
                {t(pinModalMode === 'set' ? 'settings_pin_set_desc' : 'settings_pin_remove_desc')}
              </p>
            </div>

            <form onSubmit={handlePinSubmit} className="space-y-3">
              {pinModalMode === 'set' ? (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-100 block">{t('settings_pin_new')}</label>
                    <input
                      type="password"
                      maxLength={12}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder={t('settings_pin_new')}
                      className="w-full px-3 py-2 rounded-xl text-xs border outline-none font-mono tracking-widest text-center bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
                      autoFocus
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-neutral-100 block">{t('settings_pin_confirm')}</label>
                    <input
                      type="password"
                      maxLength={12}
                      value={pinConfirmInput}
                      onChange={(e) => setPinConfirmInput(e.target.value)}
                      placeholder={t('settings_pin_confirm')}
                      className="w-full px-3 py-2 rounded-xl text-xs border outline-none font-mono tracking-widest text-center bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-neutral-100 block">{t('settings_pin_current')}</label>
                  <input
                    type="password"
                    maxLength={12}
                    value={currentPinInput}
                    onChange={(e) => setCurrentPinInput(e.target.value)}
                    placeholder={t('settings_pin_current')}
                    className="w-full px-3 py-2 rounded-xl text-xs border outline-none font-mono tracking-widest text-center bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
                    autoFocus
                  />
                </div>
              )}

              {pinError && (
                <div className="text-xs text-amber-200 font-medium flex items-center gap-1">
                  <AlertTriangle size={12} className="text-amber-300 shrink-0" />
                  <span>{pinError}</span>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPinModal(false)}
                  className="flex-1 py-2 rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-100 hover:text-white hover:bg-white/[0.07] text-xs font-medium transition-colors"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl bg-white text-black hover:bg-neutral-100 font-semibold text-xs transition-all active:scale-95 shadow-sm"
                >
                  {t(pinModalMode === 'set' ? 'settings_pin_save' : 'settings_pin_remove')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

