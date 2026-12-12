import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { CustomDarkSelect } from '../CustomDarkSelect';
import {
  VaultLockConfig, getAutoLockConfig, saveAutoLockConfig, setVaultPin, removeVaultPin,
  lockVault, registerBiometricUnlock, disableBiometricUnlock, isBiometricUnlockEnabled,
  isBiometricAvailable as checkBiometricAvailable,
} from '../../../security/vaultSecurity';
import { useI18n } from '../../../i18n';
import { Badge } from '../../ui';
import type { SettingsDataTabProps } from '../SettingsDataTab';

type Props = Pick<SettingsDataTabProps, 'onClose' | 'isPinSet' | 'onPinChanged' | 'openPinSetupSignal' | 'onStatusMessage'> & {
  errorMessage: (error: unknown) => string;
};

export const VaultSecuritySection: React.FC<Props> = ({
  onClose, isPinSet, onPinChanged, openPinSetupSignal = 0, onStatusMessage, errorMessage,
}) => {
  const { t } = useI18n();
  const [autoLockConfigState, setAutoLockConfigState] = useState<VaultLockConfig>(() => getAutoLockConfig());
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<'set' | 'remove'>('set');
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [isBiometricSupported, setIsBiometricSupported] = useState(false);
  const [isBiometricEnabled, setIsBiometricEnabled] = useState<boolean>(() => isBiometricUnlockEnabled());
  const [showBiometricEnrollModal, setShowBiometricEnrollModal] = useState(false);
  const [biometricPin, setBiometricPin] = useState('');
  const [biometricError, setBiometricError] = useState<string | null>(null);
  const [isEnrollingBiometric, setIsEnrollingBiometric] = useState(false);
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
    <>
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
                <Badge variant="success" className="text-xs font-sans normal-case tracking-normal leading-normal">
                  {t('settings_configured')}
                </Badge>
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
    </>
  );
};
