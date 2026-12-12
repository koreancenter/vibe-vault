import React, { useState, useEffect } from 'react';
import { ArrowLeftRight, AlertCircle } from 'lucide-react';
import { AssetAccount, SupportedCurrency } from '../types';
import { executeAccountTransfer } from '../storage/db';
import { BaseModal, Button } from './ui';

export interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: AssetAccount[];
  currentCurrency: SupportedCurrency;
  onTransferComplete?: () => void;
  onOpenAddAccount?: () => void;
  theme?: 'light' | 'dark' | 'system';
}

const INPUT_CLASS =
  'w-full h-11 bg-white/[0.03] border border-white/10 rounded-xl px-3.5 text-sm text-white placeholder:text-neutral-500 focus:border-white/30 focus:ring-0 outline-none transition-colors';

export const TransferModal: React.FC<TransferModalProps> = ({
  isOpen,
  onClose,
  accounts,
  currentCurrency,
  onTransferComplete,
  onOpenAddAccount,
}) => {
  const [sourceId, setSourceId] = useState<string>('');
  const [targetId, setTargetId] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      if (accounts.length >= 2) {
        setSourceId(accounts[0].id);
        setTargetId(accounts[1].id);
      } else if (accounts.length === 1) {
        setSourceId(accounts[0].id);
        setTargetId('');
      } else {
        setSourceId('');
        setTargetId('');
      }
      setAmount('');
      setNote('');
      setError(null);
    }
  }, [isOpen, accounts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceId || !targetId) {
      setError('출금 계좌와 입금 계좌를 선택해주세요.');
      return;
    }
    if (sourceId === targetId) {
      setError('출금 계좌와 입금 계좌는 서로 달라야 합니다.');
      return;
    }
    const transferAmount = parseFloat(amount.replace(/,/g, ''));
    if (isNaN(transferAmount) || transferAmount <= 0) {
      setError('유효한 이체 금액을 입력해주세요.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      await executeAccountTransfer(sourceId, targetId, transferAmount, note.trim() || undefined);
      onTransferComplete?.();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '이체 처리에 실패했습니다.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasEnoughAccounts = accounts.length >= 2;

  const footer = !hasEnoughAccounts ? (
    <div className="flex items-center gap-2.5">
      <Button variant="secondary" size="md" fullWidth onClick={onClose}>
        닫기
      </Button>
      {onOpenAddAccount && (
        <Button
          variant="primary"
          size="md"
          fullWidth
          onClick={() => {
            onClose();
            onOpenAddAccount();
          }}
        >
          자산 계좌 추가
        </Button>
      )}
    </div>
  ) : (
    <div className="flex items-center gap-2.5">
      <Button variant="secondary" size="md" fullWidth onClick={onClose} disabled={isSubmitting}>
        취소
      </Button>
      <Button
        type="submit"
        form="vault-transfer-form"
        variant="primary"
        size="md"
        fullWidth
        isLoading={isSubmitting}
        leftIcon={<ArrowLeftRight size={15} />}
      >
        {isSubmitting ? '처리 중...' : '이체 실행'}
      </Button>
    </div>
  );

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title="계좌 간 자산 이체"
      subtitle="내 계좌 간 이체는 가계부 소비 지출에서 제외됩니다."
      closeLabel="닫기"
      size="md"
      panelClassName="max-w-md"
      footer={footer}
    >
      {!hasEnoughAccounts ? (
        <div className="py-4 space-y-4 text-center">
          <div className="w-12 h-12 rounded-full bg-white/[0.04] border border-white/10 text-neutral-300 flex items-center justify-center mx-auto">
            <ArrowLeftRight size={20} className="text-neutral-400" />
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-white">2개 이상의 계좌가 필요합니다</p>
            <p className="text-xs text-neutral-400 leading-relaxed">
              계좌 간 이체를 진행하려면 최소 2개 이상의 등록된 자산 계좌가 필요합니다. 상단의 &apos;자산 추가&apos;로 계좌를 등록해 주세요.
            </p>
          </div>
        </div>
      ) : (
        <form id="vault-transfer-form" onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-amber-500/[0.08] border border-amber-400/25 text-amber-200 text-xs flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0 text-amber-400" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
              출금 계좌 (보내는 곳)
            </label>
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              className={`${INPUT_CLASS} cursor-pointer`}
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id} className="bg-[#090A0D] text-white">
                  {acc.institution} - {acc.accountName} (잔고 ₩{acc.currentBalance.toLocaleString()})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
              입금 계좌 (받는 곳)
            </label>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className={`${INPUT_CLASS} cursor-pointer`}
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id} className="bg-[#090A0D] text-white">
                  {acc.institution} - {acc.accountName} (잔고 ₩{acc.currentBalance.toLocaleString()})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
              이체 금액 ({currentCurrency})
            </label>
            <input
              type="number"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="1000000"
              required
              className={`${INPUT_CLASS} tabular-nums`}
            />
          </div>

          <div>
            <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
              이체 메모 (선택)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="예: 미국주식 매수용 예수금 이체"
              className={INPUT_CLASS}
            />
          </div>
        </form>
      )}
    </BaseModal>
  );
};

export default TransferModal;
