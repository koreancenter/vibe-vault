import React, { useState, useEffect } from 'react';
import { SupportedCurrency } from '../../../types';
import { formatCurrency } from '../../../utils';
import { TrackedCreditCard } from '../VaultAccountList';
import { BaseModal, Button } from '../../ui';

export interface CreditCardReconcileModalProps {
  card: TrackedCreditCard | null;
  currentCurrency: SupportedCurrency;
  onClose: () => void;
  onApply: (card: TrackedCreditCard, targetAmount: number) => Promise<void>;
  showToast: (message: string, type?: 'success' | 'error') => void;
}

export const CreditCardReconcileModal: React.FC<CreditCardReconcileModalProps> = ({
  card,
  currentCurrency,
  onClose,
  onApply,
  showToast,
}) => {
  const [targetInput, setTargetInput] = useState<string>('');

  useEffect(() => {
    if (card) {
      setTargetInput(card.unpaidLiability.toString());
    }
  }, [card]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!card) return;
    const targetNum = parseFloat(targetInput.replace(/,/g, ''));
    if (isNaN(targetNum) || targetNum < 0) {
      showToast('올바른 조정 금액을 입력해주세요.', 'error');
      return;
    }
    await onApply(card, targetNum);
  };

  return (
    <BaseModal
      isOpen={Boolean(card)}
      onClose={onClose}
      title={card ? `${card.name} 차액 조정 (Reconcile)` : ''}
      subtitle="청구할인 · 해외수수료 · 할부 차액 정산"
      closeLabel="닫기"
      size="sm"
      footer={
        <div className="flex items-center gap-2.5">
          <Button variant="secondary" size="md" fullWidth onClick={onClose}>
            취소
          </Button>
          <Button type="submit" form="credit-card-reconcile-form" variant="primary" size="md" fullWidth>
            조정 반영 확정
          </Button>
        </div>
      }
    >
      {card && (
        <form id="credit-card-reconcile-form" onSubmit={handleSubmit} className="space-y-4">
          <dl className="border-y border-white/10 divide-y divide-white/[0.06] text-xs">
            <div className="py-2.5 flex justify-between text-neutral-400">
              <dt>누적 카드 지출 합계</dt>
              <dd className="font-mono tabular-nums text-neutral-200">
                +{formatCurrency(card.totalExpenses, currentCurrency)}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between text-neutral-400">
              <dt>카드대금 납부(출금) 합계</dt>
              <dd className="font-mono tabular-nums text-neutral-200">
                -{formatCurrency(card.totalPayments, currentCurrency)}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between font-medium">
              <dt className="text-neutral-200">현재 계산된 장부 잔액</dt>
              <dd className="font-mono tabular-nums text-white">
                {formatCurrency(card.unpaidLiability, currentCurrency)}
              </dd>
            </div>
          </dl>

          <div>
            <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
              조정 후 맞출 미결제 잔액 ({currentCurrency})
            </label>
            <input
              type="number"
              step="any"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              className="w-full h-11 bg-white/[0.03] border border-white/10 rounded-xl px-3.5 text-sm text-white placeholder:text-neutral-500 focus:border-white/30 focus:ring-0 outline-none transition-colors tabular-nums font-mono"
              placeholder="0"
              autoFocus
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTargetInput('0')}
              className="flex-1 py-2 px-2.5 rounded-xl text-xs font-medium bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 transition-colors text-center cursor-pointer"
            >
              0원으로 맞춤 (완납/청구할인)
            </button>
            <button
              type="button"
              onClick={() => setTargetInput(card.rawRunningBalance.toString())}
              className="py-2 px-3 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.09] text-neutral-300 border border-white/10 transition-colors cursor-pointer"
            >
              원래 계산값
            </button>
          </div>
        </form>
      )}
    </BaseModal>
  );
};
