import React, { useState, useId } from 'react';
import { LedgerSpace } from '../types';
import { createSpace } from '../storage/db';
import { generateSecureId } from '../identifiers';
import { useI18n } from '../i18n';
import { BaseModal, Badge, Button } from './ui';

interface NewSpaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (space: LedgerSpace) => void;
  theme?: 'light' | 'dark';
}

const PRESET_CURRENCIES = [
  { code: 'KRW', label: 'KRW (₩)', symbol: '₩' },
  { code: 'EUR', label: 'EUR (€)', symbol: '€' },
  { code: 'USD', label: 'USD ($)', symbol: '$' },
  { code: 'IDR', label: 'IDR (Rp)', symbol: 'Rp' },
  { code: 'JPY', label: 'JPY (¥)', symbol: '¥' },
];

const INPUT_CLASS =
  'w-full h-10 bg-white/[0.03] border border-white/10 rounded-xl px-3.5 text-xs text-white placeholder:text-neutral-500 outline-none focus:border-white/35 transition-colors';

export const NewSpaceModal: React.FC<NewSpaceModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const { t } = useI18n();
  const formId = useId();

  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('KRW');
  const [budget, setBudget] = useState('');
  const [memberCount, setMemberCount] = useState<string>('4');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t('space_name_placeholder'));
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const parsedBudget = budget ? Number(budget.replace(/[^0-9]/g, '')) : undefined;
      const parsedMembers = memberCount ? Math.max(1, parseInt(memberCount, 10)) : undefined;

      const newSpace: LedgerSpace = {
        id: generateSecureId('space'),
        name: trimmedName,
        currency: currency.trim().toUpperCase() || 'KRW',
        budget: parsedBudget && !isNaN(parsedBudget) ? parsedBudget : undefined,
        memberCount: parsedMembers && !isNaN(parsedMembers) ? parsedMembers : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        createdAt: new Date().toISOString(),
      };

      await createSpace(newSpace);
      onCreated(newSpace);
      onClose();
    } catch (err: any) {
      console.error('[NewSpaceModal] Failed to create space:', err);
      setError(err?.message || 'Failed to create ledger space');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title={t('new_space_title')}
      closeLabel={t('close')}
      footer={
        <div className="flex items-center gap-2.5">
          <Button variant="secondary" size="md" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            size="md"
            type="submit"
            form={formId}
            isLoading={isSubmitting}
            disabled={!name.trim()}
            className="flex-1"
          >
            {t('create_and_switch_space')}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div role="alert" className="flex items-center gap-2 text-xs text-rose-300">
            <Badge variant="danger">Error</Badge>
            <span>{error}</span>
          </div>
        )}

        {/* 1. Project Name (Required) */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-neutral-300 flex items-center justify-between">
            <span>
              {t('space_name')} <span className="text-neutral-400 font-normal">*</span>
            </span>
            <Badge variant="default">{t('required')}</Badge>
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            placeholder={t('space_name_placeholder')}
            className={INPUT_CLASS}
            autoFocus
          />
        </div>

        {/* 2. Base Currency */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-neutral-300 flex items-center justify-between gap-2">
            <span>{t('base_currency')}</span>
            <span className="text-[11px] text-neutral-400 font-normal truncate">
              {t('settlement_base_currency_desc')}
            </span>
          </label>
          <div className="grid grid-cols-5 gap-1.5">
            {PRESET_CURRENCIES.map((cur) => (
              <button
                key={cur.code}
                type="button"
                onClick={() => setCurrency(cur.code)}
                className={`h-9 px-1 rounded-xl text-xs transition-all border text-center cursor-pointer ${
                  currency === cur.code
                    ? 'bg-white text-[#090A0D] font-semibold border-white shadow-xs'
                    : 'bg-white/[0.03] border-white/10 text-neutral-400 hover:text-white hover:bg-white/[0.07]'
                }`}
              >
                <span className="tracking-tight font-mono">{cur.code}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 3. Budget / Total Dues & 4. Member Count */}
        <div className="space-y-2.5 pt-1 border-t border-white/10">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-300 block">
                {t('target_budget_total_dues')}
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={budget}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9]/g, '');
                    setBudget(raw ? Number(raw).toLocaleString() : '');
                  }}
                  placeholder="2,000,000"
                  className={`${INPUT_CLASS} pr-12 tabular-nums font-medium`}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono text-neutral-400 pointer-events-none">
                  {currency}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-300 block">
                {t('member_count')}
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={memberCount}
                    onChange={(e) => setMemberCount(e.target.value)}
                    placeholder="4"
                    className={`${INPUT_CLASS} pr-8 tabular-nums font-medium`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-neutral-400 pointer-events-none">
                    {t('member_count_unit')}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {[2, 4, 8].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMemberCount(String(n))}
                      className={`h-10 text-xs px-2.5 rounded-xl border transition-all cursor-pointer tabular-nums ${
                        memberCount === String(n)
                          ? 'bg-white text-[#090A0D] font-semibold border-white'
                          : 'bg-white/[0.03] border-white/10 text-neutral-400 hover:text-white hover:bg-white/[0.07]'
                      }`}
                    >
                      {n}
                      {t('member_count_unit')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <p className="text-[11px] font-normal leading-relaxed text-neutral-400">
            {t('member_count_explanation')}
          </p>
        </div>

        {/* 5. Date Range (Optional) */}
        <div className="space-y-2 pt-4 border-t border-white/10">
          <label className="text-xs font-medium text-neutral-300 block">
            {t('event_duration_optional')}
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400 block mb-1">
                {t('start_date')}
              </span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`${INPUT_CLASS} font-medium`}
              />
            </div>
            <div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400 block mb-1">
                {t('end_date')}
              </span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={`${INPUT_CLASS} font-medium`}
              />
            </div>
          </div>
        </div>
      </form>
    </BaseModal>
  );
};
