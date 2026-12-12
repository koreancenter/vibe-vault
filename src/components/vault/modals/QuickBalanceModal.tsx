import React, { useState, useEffect } from 'react';
import { AssetAccount, SupportedCurrency } from '../../../types';
import { BaseModal, Button } from '../../ui';

export interface QuickBalanceModalProps {
  account: AssetAccount | null;
  currentCurrency: SupportedCurrency;
  onClose: () => void;
  onSave: (account: AssetAccount, newBalance: number) => Promise<void>;
  showToast: (message: string, type?: 'success' | 'error') => void;
}

const PRESETS = [100000, 500000, 1000000] as const;

export const QuickBalanceModal: React.FC<QuickBalanceModalProps> = ({
  account,
  currentCurrency,
  onClose,
  onSave,
  showToast,
}) => {
  const [newBalanceInput, setNewBalanceInput] = useState<string>('');

  useEffect(() => {
    if (account) {
      setNewBalanceInput(account.currentBalance.toString());
    }
  }, [account]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!account) return;
    const num = parseFloat(newBalanceInput.replace(/,/g, ''));
    if (isNaN(num)) {
      showToast('올바른 금액을 입력해주세요.', 'error');
      return;
    }
    await onSave(account, num);
  };

  return (
    <BaseModal
      isOpen={Boolean(account)}
      onClose={onClose}
      title={account?.accountName || ''}
      subtitle={account ? `${account.institution} 잔고 수정` : undefined}
      closeLabel="닫기"
      size="sm"
      footer={
        <div className="flex items-center gap-2.5">
          <Button variant="secondary" size="md" fullWidth onClick={onClose}>
            취소
          </Button>
          <Button type="submit" form="quick-balance-form" variant="primary" size="md" fullWidth>
            잔고 저장
          </Button>
        </div>
      }
    >
      {account && (
        <form id="quick-balance-form" onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
              새 잔고 금액 ({account.currency || currentCurrency})
            </label>
            <input
              type="number"
              step="any"
              value={newBalanceInput}
              onChange={(e) => setNewBalanceInput(e.target.value)}
              className="w-full h-11 bg-white/[0.03] border border-white/10 rounded-xl px-3.5 text-sm text-white placeholder:text-neutral-500 focus:border-white/30 focus:ring-0 outline-none transition-colors tabular-nums font-mono"
              placeholder="0"
              autoFocus
            />
          </div>

          <div className="flex items-center gap-1.5">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  const cur = parseFloat(newBalanceInput) || 0;
                  setNewBalanceInput((cur + preset).toString());
                }}
                className="px-2.5 py-1 rounded-lg text-xs font-normal bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-neutral-300 hover:text-white transition-colors cursor-pointer tabular-nums"
              >
                +{preset >= 10000 ? `${preset / 10000}만` : preset}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setNewBalanceInput('0')}
              className="px-2.5 py-1 rounded-lg text-xs font-normal bg-white/[0.04] text-neutral-300 border border-white/10 hover:text-white ml-auto transition-colors cursor-pointer"
            >
              초기화
            </button>
          </div>
        </form>
      )}
    </BaseModal>
  );
};
