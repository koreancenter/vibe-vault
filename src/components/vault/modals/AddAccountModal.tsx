import React, { useState, useEffect } from 'react';
import { Check } from 'lucide-react';
import { AssetAccount, AssetCategoryType, SupportedCurrency } from '../../../types';
import { generateSecureId } from '../../../identifiers';
import { VaultAssetCategoryMeta } from '../VaultAccountList';
import { BaseModal, Button } from '../../ui';

export interface AddAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentCurrency: SupportedCurrency;
  assetCategories: VaultAssetCategoryMeta[];
  onCreateAccount: (account: AssetAccount) => Promise<void>;
  showToast: (message: string, type?: 'success' | 'error') => void;
}

interface NewAccountFormState {
  institution: string;
  accountName: string;
  assetType: AssetCategoryType;
  balance: string;
  currency: SupportedCurrency;
  note: string;
  isOverdraft: boolean;
  overdraftLimit: string;
}

const createInitialAccountForm = (currency: SupportedCurrency): NewAccountFormState => ({
  institution: '토스증권',
  accountName: '',
  assetType: 'BROKERAGE',
  balance: '',
  currency,
  note: '',
  isOverdraft: false,
  overdraftLimit: '',
});

const INPUT_CLASS =
  'w-full h-11 bg-white/[0.03] border border-white/10 rounded-xl px-3.5 text-sm text-white placeholder:text-neutral-500 focus:border-white/30 focus:ring-0 outline-none transition-colors';

export const AddAccountModal: React.FC<AddAccountModalProps> = ({
  isOpen,
  onClose,
  currentCurrency,
  assetCategories,
  onCreateAccount,
  showToast,
}) => {
  const [form, setForm] = useState<NewAccountFormState>(() =>
    createInitialAccountForm(currentCurrency)
  );

  useEffect(() => {
    if (isOpen) {
      setForm((prev) => ({ ...prev, currency: currentCurrency }));
    }
  }, [isOpen, currentCurrency]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.accountName.trim() || !form.institution.trim()) {
      showToast('기관명과 계좌명을 입력해주세요.', 'error');
      return;
    }

    const balanceNum = parseFloat(form.balance.replace(/,/g, '')) || 0;
    const rawLimit = form.overdraftLimit
      ? parseFloat(form.overdraftLimit.replace(/,/g, ''))
      : undefined;
    const overdraftLimitNum = rawLimit !== undefined && !isNaN(rawLimit) ? rawLimit : undefined;
    const isOverdraftAccount =
      form.isOverdraft ||
      balanceNum < 0 ||
      /(?:마통|마이너스|한도대출)/i.test(form.accountName);

    const newAcc: AssetAccount = {
      id: generateSecureId('acc'),
      institution: form.institution.trim(),
      accountName: form.accountName.trim(),
      assetType: form.assetType,
      currentBalance: balanceNum,
      currency: form.currency,
      lastUpdated: new Date().toISOString(),
      note: form.note.trim() || undefined,
      isOverdraft: isOverdraftAccount,
      overdraftLimit: overdraftLimitNum,
    };

    await onCreateAccount(newAcc);
    setForm(createInitialAccountForm(currentCurrency));
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title="새 자산 계좌 추가"
      subtitle="증권, 은행, 가상자산, 부동산 등"
      closeLabel="닫기"
      size="md"
      panelClassName="max-w-md"
      footer={
        <div className="flex items-center gap-2.5">
          <Button variant="secondary" size="md" fullWidth onClick={onClose}>
            취소
          </Button>
          <Button
            type="submit"
            form="add-account-form"
            variant="primary"
            size="md"
            fullWidth
            leftIcon={<Check size={15} />}
          >
            계좌 추가
          </Button>
        </div>
      }
    >
      <form id="add-account-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="text-xs font-medium text-neutral-400 mb-1.5 block">자산 유형</label>
          <select
            value={form.assetType}
            onChange={(e) =>
              setForm({
                ...form,
                assetType: e.target.value as AssetCategoryType,
              })
            }
            className={`${INPUT_CLASS} cursor-pointer`}
          >
            {assetCategories.map((c) => (
              <option key={c.type} value={c.type} className="bg-[#090A0D] text-white">
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-xs font-medium text-neutral-400 mb-1.5 block">기관명</label>
          <input
            type="text"
            value={form.institution}
            onChange={(e) => setForm({ ...form, institution: e.target.value })}
            placeholder="토스증권, 카카오페이증권, 업비트 등"
            required
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
            계좌명 / 포트폴리오 별칭
          </label>
          <input
            type="text"
            value={form.accountName}
            onChange={(e) => {
              const val = e.target.value;
              const isOver = /(?:마통|마이너스|한도대출)/i.test(val);
              setForm({
                ...form,
                accountName: val,
                isOverdraft: isOver || form.isOverdraft,
              });
            }}
            placeholder="해외주식 종합계좌, 마이너스 통장 등"
            required
            className={INPUT_CLASS}
          />
        </div>

        <div className="pt-0.5 space-y-2.5">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.isOverdraft}
              onChange={(e) => setForm({ ...form, isOverdraft: e.target.checked })}
              className="rounded border-white/20 bg-white/5 text-sky-400 focus:ring-0 cursor-pointer"
            />
            <span className="text-xs text-neutral-300 font-medium">
              마이너스 통장 (한도대출 계좌)
            </span>
          </label>

          {form.isOverdraft && (
            <div>
              <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
                마이너스 대출 한도액 ({currentCurrency}, 선택)
              </label>
              <input
                type="number"
                step="any"
                value={form.overdraftLimit}
                onChange={(e) => setForm({ ...form, overdraftLimit: e.target.value })}
                placeholder="예: 30000000"
                className={`${INPUT_CLASS} tabular-nums font-mono`}
              />
            </div>
          )}
        </div>

        <div>
          <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
            현재 잔고 / 평가액 ({currentCurrency})
          </label>
          <input
            type="number"
            step="any"
            value={form.balance}
            onChange={(e) => {
              const val = e.target.value;
              const num = parseFloat(val);
              setForm({
                ...form,
                balance: val,
                isOverdraft: (!isNaN(num) && num < 0) || form.isOverdraft,
              });
            }}
            placeholder="10000000 (마통 대출 잔액은 -3500000 처럼 음수 입력 가능)"
            required
            className={`${INPUT_CLASS} tabular-nums font-mono`}
          />
        </div>

        <div>
          <label className="text-xs font-medium text-neutral-400 mb-1.5 block">메모 (선택)</label>
          <input
            type="text"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            placeholder="S&P 500, 배당주 위주"
            className={INPUT_CLASS}
          />
        </div>
      </form>
    </BaseModal>
  );
};
