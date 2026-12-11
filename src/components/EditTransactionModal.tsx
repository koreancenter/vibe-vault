import React, { useState, useEffect } from 'react';
import { Check } from 'lucide-react';
import { Transaction, Asset } from '../types';
import { getUserAssets, STANDARD_CATEGORIES } from '../utils';
import { useI18n } from '../i18n';
import { BaseModal, Button } from './ui';

interface EditTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction: Transaction | null;
  onSave: (tx: Transaction) => void;
  theme?: 'light' | 'dark';
}

const FIELD_CLASS =
  'w-full border rounded-xl px-3.5 py-2.5 text-xs outline-none focus:border-white/30 transition-colors bg-white/[0.03] border-white/10 text-white placeholder:text-neutral-500';

export const EditTransactionModal: React.FC<EditTransactionModalProps> = ({
  isOpen,
  onClose,
  transaction,
  onSave,
}) => {
  const { t, getLocalizedCategory } = useI18n();
  const [formData, setFormData] = useState<Partial<Transaction>>({});
  const [activeAssets, setActiveAssets] = useState<Asset[]>([]);

  useEffect(() => {
    if (isOpen && transaction) {
      setFormData(transaction);
      try {
        const assets = getUserAssets().filter((a) => a.enabled);
        setActiveAssets(assets);
      } catch {
        // Ignore storage read errors
      }
    }
  }, [isOpen, transaction]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: name === 'amount' ? Number(value) : value,
    }));
  };

  const handleSave = () => {
    if (formData.id) {
      onSave(formData as Transaction);
      onClose();
    }
  };

  return (
    <BaseModal
      isOpen={isOpen && Boolean(transaction)}
      onClose={onClose}
      title={t('edit_transaction_title')}
      subtitle={t('edit_transaction_desc')}
      closeLabel={t('close')}
      size="md"
      panelClassName="max-w-md"
      bodyClassName="flex flex-col gap-4 text-sm"
      footer={
        <Button
          variant="primary"
          size="md"
          fullWidth
          onClick={handleSave}
          leftIcon={<Check size={15} />}
        >
          {t('save_changes')}
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-neutral-400">
            {t('label_transaction_type')}
          </label>
          <select
            name="type"
            value={formData.type || ''}
            onChange={handleChange}
            className={`${FIELD_CLASS} font-medium cursor-pointer`}
          >
            <option value="EXPENSE" className="bg-[#090A0D]">{t('type_expense')}</option>
            <option value="INCOME" className="bg-[#090A0D]">{t('type_income')}</option>
            <option value="TRANSFER" className="bg-[#090A0D]">{t('type_transfer')}</option>
            <option value="SETTLEMENT" className="bg-[#090A0D]">{t('type_settlement')}</option>
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-neutral-400">
            {t('label_amount')}
          </label>
          <input
            type="number"
            name="amount"
            value={formData.amount ?? ''}
            onChange={handleChange}
            className={`${FIELD_CLASS} font-semibold tabular-nums`}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-neutral-400">
          {t('label_description')}
        </label>
        <input
          type="text"
          name="description"
          value={formData.description || ''}
          onChange={handleChange}
          className={FIELD_CLASS}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-neutral-400">
            {t('label_category')}
          </label>
          <input
            type="text"
            name="category"
            value={formData.category || ''}
            onChange={handleChange}
            placeholder={t('placeholder_category')}
            className={FIELD_CLASS}
          />
          <div className="flex flex-wrap gap-1 mt-0.5">
            {STANDARD_CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => setFormData((prev) => ({ ...prev, category: cat.key }))}
                className={`text-[10px] px-2 py-0.5 rounded-lg border transition-colors cursor-pointer ${
                  formData.category === cat.key || formData.category === cat.nameKo
                    ? 'bg-white text-[#090A0D] font-semibold border-white'
                    : 'bg-white/[0.03] border-white/10 text-neutral-300 hover:text-white'
                }`}
              >
                {getLocalizedCategory(cat.key)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-neutral-400">
            {t('label_payment_method')}
          </label>
          <input
            type="text"
            name="paymentMethod"
            value={formData.paymentMethod || ''}
            onChange={handleChange}
            placeholder={t('placeholder_payment_method')}
            className={FIELD_CLASS}
          />
          {activeAssets.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-0.5">
              {activeAssets.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => setFormData((prev) => ({ ...prev, paymentMethod: asset.name }))}
                  className={`text-[10px] px-2 py-0.5 rounded-lg border transition-colors cursor-pointer ${
                    formData.paymentMethod === asset.name
                      ? 'bg-white text-[#090A0D] font-semibold border-white'
                      : 'bg-white/[0.03] border-white/10 text-neutral-300 hover:text-white'
                  }`}
                >
                  {asset.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-neutral-400">
          {t('label_note')}
        </label>
        <input
          type="text"
          name="note"
          value={formData.note || ''}
          onChange={handleChange}
          placeholder={t('placeholder_note')}
          className={FIELD_CLASS}
        />
      </div>
    </BaseModal>
  );
};
