import React from 'react';
import { BaseModal, Button } from '../../ui';

export interface DeleteAccountModalProps {
  deletingAccount: { id: string; name: string } | null;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const DeleteAccountModal: React.FC<DeleteAccountModalProps> = ({
  deletingAccount,
  onClose,
  onConfirm,
}) => {
  return (
    <BaseModal
      isOpen={Boolean(deletingAccount)}
      onClose={onClose}
      title="자산 계좌 삭제"
      subtitle="계좌 잔고 및 연결 데이터 제거"
      closeLabel="닫기"
      size="sm"
      footer={
        <div className="flex items-center gap-2.5">
          <Button variant="secondary" size="md" fullWidth onClick={onClose}>
            취소
          </Button>
          <Button variant="danger" size="md" fullWidth onClick={onConfirm}>
            삭제하기
          </Button>
        </div>
      }
    >
      {deletingAccount && (
        <p className="text-xs leading-relaxed text-neutral-300">
          <span className="font-semibold text-white">&apos;{deletingAccount.name}&apos;</span> 계좌를
          삭제하시겠습니까? 계좌 잔고 및 연결 데이터가 목록에서 완전히 제외됩니다.
        </p>
      )}
    </BaseModal>
  );
};
