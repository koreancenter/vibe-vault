import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileText, Lock, Share2, Upload } from 'lucide-react';
import { getAllTransactions } from '../../../storage/db';
import {
  exportEncryptedBackup, decryptBackupData, isBinaryEnvelope, CryptoBackupError,
  recordLastBackupTimestamp, formatLastBackupDate, shouldShowBackupReminder,
} from '../../../security/cryptoBackup';
import {
  buildVaultSnapshot, applyVaultSnapshot, normalizeBackupPayload, summarizeBackupPayload,
  canShareBackupFile, triggerEncryptedBackupDownload, shareEncryptedBackupFile, VaultSnapshotSummary,
} from '../../../storage/vaultSnapshot';
import { UnencryptedBackupPayloadV2 } from '../../../types';
import { useI18n } from '../../../i18n';
import type { SettingsDataTabProps } from '../SettingsDataTab';

type Props = Pick<SettingsDataTabProps, 'onDataChanged' | 'onStatusMessage' | 'onOpenCsvImport'> & {
  errorMessage: (error: unknown) => string;
  lastBackupAt: string | null;
  setLastBackupAt: React.Dispatch<React.SetStateAction<string | null>>;
  lastExportedDate: string | null;
  setLastExportedDate: React.Dispatch<React.SetStateAction<string | null>>;
};

export const EncryptedBackupSection: React.FC<Props> = ({
  onDataChanged, onStatusMessage, onOpenCsvImport, errorMessage, lastBackupAt, setLastBackupAt,
  lastExportedDate, setLastExportedDate,
}) => {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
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

  const [transactionCount, setTransactionCount] = useState(0);

  const supportsFileShare = useMemo(() => canShareBackupFile(), []);
  const supportsWebShare = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return 'share' in navigator && 'canShare' in navigator && supportsFileShare;
  }, [supportsFileShare]);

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

  return (
    <>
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
              ref={fileInputRef}
              type="file"
              accept=".vvlt,.vibe.enc,.enc,.json"
              className="hidden"
              onChange={handleRestoreFile}
            />
          </div>

          {onOpenCsvImport && (
            <button
              type="button"
              id="import-csv-settings-btn"
              onClick={onOpenCsvImport}
              className="w-full py-2.5 px-3 rounded-xl text-xs font-medium bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.1] text-neutral-100 hover:text-white flex items-center justify-center gap-1.5 transition-all active:scale-98 cursor-pointer"
            >
              <FileText size={13} className="shrink-0 text-neutral-200" />
              <span className="truncate">{t('csv_import_open')}</span>
            </button>
          )}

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

    </>
  );
};
