import React from 'react';
import { Transaction } from '../types';
import { format, parseISO } from 'date-fns';
import { getCategoryKo, getCurrencySymbol, getPaymentMethodKo } from '../utils';
import { BaseModal, Button } from './ui';

interface TransactionActionModalProps {
  transaction: Transaction | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (id: string) => void;
  isLight?: boolean;
  isStealth?: boolean;
  currentCurrency?: string;
  convertedAmount?: number;
}

export const TransactionActionModal: React.FC<TransactionActionModalProps> = ({
  transaction,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  isStealth = false,
  currentCurrency = 'KRW',
  convertedAmount,
}) => {
  const isExpense = transaction?.type === 'EXPENSE';
  const isInternalTransfer = Boolean(transaction?.isInternalTransfer);

  const categoryLabel = transaction
    ? isInternalTransfer
      ? transaction.subCategory || '내부이체/원금상환'
      : getCategoryKo(transaction.category, transaction.subCategory)
    : '';

  const txCurrency = transaction?.currency || 'KRW';
  const currSymbol = getCurrencySymbol(txCurrency);

  const formattedDate = (() => {
    if (!transaction) return '';
    try {
      return format(parseISO(transaction.date), 'yyyy년 M월 d일 HH:mm');
    } catch {
      return transaction.date;
    }
  })();

  return (
    <BaseModal
      isOpen={isOpen && Boolean(transaction)}
      onClose={onClose}
      title="거래 상세 정보"
      closeLabel="닫기"
      size="sm"
      footer={
        transaction ? (
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              variant="secondary"
              size="md"
              fullWidth
              onClick={() => {
                onEdit(transaction);
                onClose();
              }}
            >
              수정하기
            </Button>
            <Button
              variant="danger"
              size="md"
              fullWidth
              onClick={() => {
                onDelete(transaction.id);
                onClose();
              }}
            >
              삭제하기
            </Button>
          </div>
        ) : undefined
      }
    >
      {transaction && (
        <div className="space-y-5">
          {/* Main Title & Amount Display */}
          <div className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-base font-semibold truncate flex-1 min-w-0 text-white">
                {transaction.description || '거래 내역'}
              </span>
              <span
                className={`text-lg font-semibold tabular-nums tracking-tight shrink-0 transition-all ${
                  isStealth ? 'blur-sm select-none' : ''
                } ${
                  isInternalTransfer
                    ? 'text-neutral-300'
                    : isExpense
                    ? 'text-white'
                    : 'text-emerald-400'
                }`}
              >
                {isInternalTransfer ? '⇄ ' : isExpense ? '-' : '+'}
                {currSymbol}
                {transaction.amount.toLocaleString()}
              </span>
            </div>

            {txCurrency !== currentCurrency && convertedAmount !== undefined && (
              <div className="flex justify-end">
                <span
                  className={`text-xs font-medium tabular-nums text-neutral-400 ${
                    isStealth ? 'blur-xs select-none' : ''
                  }`}
                >
                  ≈ {isExpense ? '-' : '+'}
                  {getCurrencySymbol(currentCurrency)}
                  {Math.round(convertedAmount).toLocaleString()}
                </span>
              </div>
            )}
          </div>

          {/* Hairline-divided Metadata Rows */}
          <dl className="border-t border-white/10 divide-y divide-white/[0.06] text-xs">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-neutral-400">카테고리</dt>
              <dd className="font-medium text-neutral-100">{categoryLabel}</dd>
            </div>

            {(transaction.paymentMethod || transaction.type === 'INCOME') && (
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-neutral-400">
                  {transaction.type === 'INCOME' ? '입금 계좌/수단' : '결제 수단'}
                </dt>
                <dd className="font-medium text-neutral-100">
                  {getPaymentMethodKo(transaction.paymentMethod, transaction.type)}
                </dd>
              </div>
            )}

            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-neutral-400">일시</dt>
              <dd className="font-medium tabular-nums text-neutral-100">{formattedDate}</dd>
            </div>
          </dl>
        </div>
      )}
    </BaseModal>
  );
};
