import React from 'react';
import { AlertTriangle, KeyRound, LogOut } from 'lucide-react';
import { useI18n } from '../i18n';
import { BaseModal, Badge, Button } from './ui';

export interface GuestExitConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmExit: () => void;
  onSetupPin?: () => void;
  setupPinLabel?: string;
}

/**
 * In-app confirmation modal shown when exiting Guest Mode (no local PIN configured).
 * Prevents accidental wipe of temporary IndexedDB & session data and offers a direct
 * shortcut to protect data with a local security PIN.
 */
export const GuestExitConfirmModal: React.FC<GuestExitConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirmExit,
  onSetupPin,
  setupPinLabel,
}) => {
  const { language } = useI18n();
  const isKo = language === 'ko';

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      zIndexClass="z-[120]"
      titleId="guest-exit-modal-title"
      headerIcon={<AlertTriangle size={18} className="text-amber-300" aria-hidden="true" />}
      title={isKo ? '게스트 모드를 종료할까요?' : 'Exit Guest Mode?'}
      subtitle={
        isKo
          ? '임시 세션 데이터 초기화 안내'
          : 'Temporary session data will be cleared'
      }
      closeLabel={isKo ? '닫기' : 'Close'}
      bodyClassName="space-y-4"
      footer={
        <div className="space-y-2.5">
          {onSetupPin && (
            <Button
              variant="primary"
              size="md"
              fullWidth
              leftIcon={<KeyRound size={14} />}
              onClick={onSetupPin}
            >
              {setupPinLabel ||
                (isKo
                  ? '보안 PIN 설정하고 데이터 보관'
                  : 'Set Security PIN & Keep Data')}
            </Button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" fullWidth onClick={onClose}>
              {isKo ? '계속 사용하기' : 'Stay'}
            </Button>
            <Button
              variant="danger"
              size="sm"
              fullWidth
              leftIcon={<LogOut size={13} />}
              onClick={onConfirmExit}
            >
              {isKo ? '게스트 종료' : 'Exit Guest'}
            </Button>
          </div>
        </div>
      }
    >
      <Badge variant="warning">
        {isKo ? '임시 게스트 세션' : 'Temporary Session'}
      </Badge>

      <p className="text-xs text-neutral-200 leading-relaxed">
        {isKo
          ? '게스트 모드를 종료하면 시작 화면으로 돌아가며, 이번 세션에서 입력한 계좌·거래·설정 데이터가 모두 즉시 초기화됩니다.'
          : 'Exiting Guest Mode returns to the welcome screen and immediately clears all temporary accounts, transactions, and settings entered in this session.'}
      </p>

      {onSetupPin && (
        <p className="pt-4 border-t border-white/10 text-xs text-neutral-400 leading-relaxed">
          {isKo
            ? '데이터를 기기에 암호화해 계속 보관하려면 보안 PIN(로컬 계정)을 먼저 설정하세요.'
            : 'To keep your data encrypted on this device, set up a Security PIN (Local Account) first.'}
        </p>
      )}
    </BaseModal>
  );
};
