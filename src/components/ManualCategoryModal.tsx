import React, { useState, useEffect } from 'react';
import { Check, Layers, ChevronRight, ChevronLeft } from 'lucide-react';
import { Transaction } from '../types';
import { STANDARD_CATEGORIES } from '../utils';
import { useI18n } from '../i18n';
import { BaseModal, Badge, Button } from './ui';

interface ManualCategoryModalProps {
  isOpen: boolean;
  pendingTransactions: Transaction[];
  onConfirm: (finalTransactions: Transaction[]) => void;
  onCancel: () => void;
  theme?: 'light' | 'dark';
  currencySymbol?: string;
}

export const ManualCategoryModal: React.FC<ManualCategoryModalProps> = ({
  isOpen,
  pendingTransactions,
  onConfirm,
  onCancel,
  currencySymbol = '₩',
}) => {
  const { t, getLocalizedCategory, getLocalizedPaymentMethod, getLocalizedTransactionType } = useI18n();
  const [items, setItems] = useState<Transaction[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [customCategoryInput, setCustomCategoryInput] = useState('');

  useEffect(() => {
    if (isOpen && pendingTransactions.length > 0) {
      setItems(
        pendingTransactions.map((tx) => ({
          ...tx,
          category: tx.category === 'Uncategorized' ? '' : tx.category,
        }))
      );
      setCurrentIndex(0);
      setCustomCategoryInput('');
    }
  }, [isOpen, pendingTransactions]);

  const currentTx = items[currentIndex];
  const totalCount = items.length;
  const isLast = currentIndex === totalCount - 1;
  const selectedCategory = currentTx?.category || '';

  const handleSelectCategory = (catKey: string) => {
    setItems((prev) => {
      const updated = [...prev];
      updated[currentIndex] = {
        ...updated[currentIndex],
        category: catKey,
      };
      return updated;
    });
    setCustomCategoryInput('');
  };

  const handleCustomCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customCategoryInput.trim()) return;
    const cat = customCategoryInput.trim();
    setItems((prev) => {
      const updated = [...prev];
      updated[currentIndex] = {
        ...updated[currentIndex],
        category: cat,
      };
      return updated;
    });
  };

  const handleNextOrSave = () => {
    const finalItems = items.map((item) => ({
      ...item,
      category: item.category.trim() ? item.category : 'Uncategorized',
    }));

    if (isLast) {
      onConfirm(finalItems);
    } else {
      setCurrentIndex((prev) => prev + 1);
      setCustomCategoryInput('');
    }
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
      setCustomCategoryInput('');
    }
  };

  const subHeader =
    totalCount > 1 ? (
      <div className="px-6 py-2.5 border-b border-white/10 flex items-center justify-between text-xs font-medium bg-white/[0.02] text-neutral-300">
        <span className="flex items-center gap-1.5">
          <Layers size={13} className="text-sky-400" />
          <span>{t('item_progress', { current: currentIndex + 1, total: totalCount })}</span>
        </span>
        <div className="flex gap-1">
          {items.map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all ${
                idx === currentIndex
                  ? 'bg-sky-400 w-4'
                  : idx < currentIndex
                  ? 'bg-sky-400/40 w-1.5'
                  : 'bg-white/15 w-1.5'
              }`}
            />
          ))}
        </div>
      </div>
    ) : undefined;

  const footer = (
    <div className="flex items-center justify-between gap-2.5">
      {totalCount > 1 && currentIndex > 0 ? (
        <Button variant="secondary" size="md" onClick={handlePrev} leftIcon={<ChevronLeft size={15} />}>
          {t('previous')}
        </Button>
      ) : (
        <Button variant="secondary" size="md" onClick={onCancel}>
          {t('cancel')}
        </Button>
      )}

      <Button
        id="manual-category-confirm-btn"
        variant="primary"
        size="md"
        className="flex-1"
        onClick={handleNextOrSave}
        leftIcon={isLast ? <Check size={15} /> : undefined}
        rightIcon={!isLast ? <ChevronRight size={15} /> : undefined}
      >
        {isLast
          ? totalCount > 1
            ? t('save_all_transactions', { total: totalCount })
            : t('save_with_selected_category')
          : t('next_item', { current: currentIndex + 2, total: totalCount })}
      </Button>
    </div>
  );

  return (
    <BaseModal
      isOpen={isOpen && Boolean(currentTx)}
      onClose={onCancel}
      title={t('manual_category_title')}
      subtitle={t('manual_category_desc')}
      closeLabel={t('cancel')}
      closeButtonId="manual-category-cancel-btn"
      size="md"
      panelClassName="max-w-md"
      subHeader={subHeader}
      footer={footer}
      bodyClassName="space-y-5"
    >
      {currentTx && (
        <>
          {/* Transaction Summary */}
          <div className="pb-4 border-b border-white/10 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <Badge
                  variant={
                    currentTx.type === 'INCOME'
                      ? 'accent'
                      : currentTx.type === 'SETTLEMENT'
                      ? 'success'
                      : 'default'
                  }
                >
                  {getLocalizedTransactionType(currentTx.type)}
                </Badge>
                <h3 className="text-base font-semibold truncate text-white">
                  {currentTx.description || '-'}
                </h3>
                {(currentTx.paymentMethod || currentTx.type === 'INCOME') && (
                  <p className="text-xs text-neutral-400">
                    {getLocalizedPaymentMethod(currentTx.paymentMethod, currentTx.type)}
                  </p>
                )}
              </div>
              <div className="text-right shrink-0">
                <span
                  className={`text-lg font-semibold tabular-nums tracking-tight ${
                    currentTx.type === 'INCOME' ? 'text-sky-400' : 'text-white'
                  }`}
                >
                  {currentTx.type === 'EXPENSE' && currentTx.amount >= 0 ? '-' : '+'}
                  {currencySymbol}
                  {Math.abs(currentTx.amount ?? 0).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs pt-2 border-t border-white/[0.06]">
              <span className="text-neutral-400">{t('selected_category_label')}</span>
              <Badge variant={selectedCategory ? 'accent' : 'warning'}>
                {selectedCategory ? getLocalizedCategory(selectedCategory) : t('please_select_category')}
              </Badge>
            </div>
          </div>

          {/* Standard Categories Picker */}
          <div>
            <label className="text-xs font-medium block mb-2.5 text-neutral-300">
              {t('standard_categories_select')}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {STANDARD_CATEGORIES.map((cat) => {
                const isSelected = selectedCategory === cat.key || selectedCategory === cat.nameKo;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => handleSelectCategory(cat.key)}
                    className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all active:scale-[0.98] cursor-pointer ${
                      isSelected
                        ? 'bg-sky-400/15 border-sky-400/60 text-white font-semibold'
                        : 'bg-white/[0.02] border-white/10 text-neutral-300 hover:border-white/25 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="text-lg shrink-0">{cat.emoji}</span>
                    <div className="min-w-0">
                      <span className="text-xs font-medium block truncate">
                        {getLocalizedCategory(cat.key)}
                      </span>
                      <span className="text-[10px] block truncate text-neutral-500">
                        {cat.key}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Category Input */}
          <div className="pt-4 border-t border-white/10">
            <span className="text-xs font-medium block mb-2 text-neutral-300">
              {t('custom_category_input')}
            </span>
            <form onSubmit={handleCustomCategorySubmit} className="flex gap-2">
              <input
                type="text"
                value={customCategoryInput}
                onChange={(e) => setCustomCategoryInput(e.target.value)}
                placeholder={t('placeholder_custom_category')}
                className="flex-1 h-9 border rounded-xl px-3 text-xs outline-none focus:border-white/30 transition-colors bg-white/[0.03] border-white/10 text-white placeholder:text-neutral-500"
              />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                disabled={!customCategoryInput.trim()}
              >
                {t('apply')}
              </Button>
            </form>
          </div>
        </>
      )}
    </BaseModal>
  );
};
