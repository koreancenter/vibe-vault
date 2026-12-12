import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { isSameMonth, isSameYear, parseISO } from 'date-fns';
import { Transaction } from '../../types';
import { getUserPreferences, STANDARD_CATEGORIES, getCategoryBudgets, saveCategoryBudgets, RECOMMENDED_CATEGORY_BUDGETS } from '../../utils';
import { getAllTransactions } from '../../storage/db';
import { useI18n } from '../../i18n';

export interface MonthlyBudgetPanelProps {
  theme?: 'dark' | 'light';
  currencySymbol?: string;
  onBudgetChanged?: () => void;
}

export const MonthlyBudgetPanel: React.FC<MonthlyBudgetPanelProps> = ({
  theme = 'dark',
  currencySymbol,
  onBudgetChanged,
}) => {
  const { t, language, getLocalizedCategory } = useI18n();
  const isLight = theme === 'light';
  const effectiveCurrency = currencySymbol || getUserPreferences().currencySymbol || 'KRW';
  const currSymbol = effectiveCurrency === 'KRW' ? '₩' : effectiveCurrency === 'USD' ? '$' : `${effectiveCurrency} `;

  const [budgets, setBudgets] = useState<Record<string, number>>({});
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [editLimitValue, setEditLimitValue] = useState<string>('');
  
  // Add new budget category state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newCategoryKey, setNewCategoryKey] = useState<string>('Food');
  const [newLimitValue, setNewLimitValue] = useState<string>('300000');
  const [banner, setBanner] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);

  const addBudgetFormRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showAddModal && addBudgetFormRef.current) {
      addBudgetFormRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [showAddModal]);

  const now = new Date();
  const locale = language === 'eu' ? 'en-GB' : language;
  const currentMonthName = new Intl.DateTimeFormat(locale, { month: 'long' }).format(now);

  // Load budgets & transactions
  const loadData = () => {
    const loadedBudgets = getCategoryBudgets();
    setBudgets(loadedBudgets);

    getAllTransactions()
      .then((txs) => {
        setTransactions(txs);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  // Compute current month expenses per category
  const spendingPerCategory = useMemo(() => {
    const currentMonthExpenses = transactions.filter((t) => {
      try {
        const d = parseISO(t.date);
        return t.type === 'EXPENSE' && isSameMonth(d, now) && isSameYear(d, now);
      } catch {
        return false;
      }
    });

    const mapping: Record<string, number> = {};
    currentMonthExpenses.forEach((t) => {
      mapping[t.category] = (mapping[t.category] || 0) + t.amount;
    });

    return mapping;
  }, [transactions, now]);

  // Overall totals across all budgeted categories
  const overallStats = useMemo(() => {
    const categoriesWithBudget = Object.keys(budgets);
    const totalBudget = categoriesWithBudget.reduce((sum, cat) => sum + (budgets[cat] || 0), 0);
    
    // Spent in budgeted categories
    const totalSpent = categoriesWithBudget.reduce((sum, cat) => sum + (spendingPerCategory[cat] || 0), 0);
    const remaining = totalBudget - totalSpent;
    const spentPercent = totalBudget > 0 ? Math.min(100, Math.round((totalSpent / totalBudget) * 100)) : 0;
    const remainingPercent = totalBudget > 0 ? Math.max(0, 100 - Math.round((totalSpent / totalBudget) * 100)) : 0;

    return {
      totalBudget,
      totalSpent,
      remaining,
      spentPercent,
      remainingPercent,
      isOver: remaining < 0,
    };
  }, [budgets, spendingPerCategory]);

  const updateBudgetsState = (newBudgets: Record<string, number>) => {
    setBudgets(newBudgets);
    saveCategoryBudgets(newBudgets);
    if (onBudgetChanged) {
      onBudgetChanged();
    }
  };

  // Start inline editing
  const handleStartEdit = (category: string, currentLimit: number) => {
    setEditingCategory(category);
    setEditLimitValue(String(currentLimit));
  };

  // Save inline edit
  const handleSaveEdit = (category: string) => {
    const numeric = parseInt(editLimitValue.replace(/[^0-9]/g, ''), 10);
    if (isNaN(numeric) || numeric < 0) {
      setBanner({ type: 'error', message: t('asset_budget_invalid') });
      return;
    }

    const updated = { ...budgets, [category]: numeric };
    updateBudgetsState(updated);
    setEditingCategory(null);
    setBanner({
      type: 'success',
      message: t('asset_budget_updated', { category: getLocalizedCategory(category), amount: `${currSymbol}${numeric.toLocaleString()}` })
    });
  };

  // Quick adjust during edit
  const handleQuickAdjust = (delta: number) => {
    const current = parseInt(editLimitValue.replace(/[^0-9]/g, ''), 10) || 0;
    const nextVal = Math.max(0, current + delta);
    setEditLimitValue(String(nextVal));
  };

  // Delete category budget
  const handleDeleteBudget = (category: string) => {
    const updated = { ...budgets };
    delete updated[category];
    updateBudgetsState(updated);
    setBanner({
      type: 'info',
      message: t('asset_budget_deleted', { category: getLocalizedCategory(category) })
    });
  };

  // Reset to defaults
  const handleResetDefaults = () => {
    updateBudgetsState(RECOMMENDED_CATEGORY_BUDGETS);
    setBanner({
      type: 'success',
      message: t('asset_budget_reset_done')
    });
  };

  // Add new budget
  const handleAddBudget = () => {
    const numeric = parseInt(newLimitValue.replace(/[^0-9]/g, ''), 10);
    if (isNaN(numeric) || numeric <= 0) {
      setBanner({ type: 'error', message: t('asset_budget_positive') });
      return;
    }

    const updated = { ...budgets, [newCategoryKey]: numeric };
    updateBudgetsState(updated);
    setShowAddModal(false);
    setBanner({
      type: 'success',
      message: t('asset_budget_added', { category: getLocalizedCategory(newCategoryKey), amount: `${currSymbol}${numeric.toLocaleString()}` })
    });
  };

  // Find categories not yet budgeted
  const unbudgetedCategories = STANDARD_CATEGORIES.filter(
    (cat) => budgets[cat.key] === undefined
  );

  // Helper for emoji
  const getCategoryEmoji = (key: string) => {
    const found = STANDARD_CATEGORIES.find((c) => c.key === key);
    if (found) return found.emoji;
    return '📁';
  };

  return (
    <div id="monthly-budget-section" className="space-y-3">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 pb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-xs font-semibold tracking-tight text-white">
                {t('tab_monthly_budget')}
              </h2>
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                isLight ? 'bg-neutral-200 text-neutral-800' : 'bg-white/[0.06] text-neutral-100 border border-white/[0.08]'
              }`}>
                {t('asset_budget_month_status', { month: currentMonthName })}
              </span>
            </div>
            <p className={`text-[11px] truncate ${isLight ? 'text-slate-600' : 'text-neutral-200'}`}>
              {t('asset_budget_desc')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            aria-label={t('asset_budget_reset')}
            className={`p-1.5 rounded-lg text-xs flex items-center gap-1 transition-all active:scale-95 cursor-pointer ${
              isLight 
                ? 'hover:bg-slate-100 text-slate-600 hover:text-slate-900' 
                : 'hover:bg-white/[0.06] text-neutral-200 hover:text-white'
            }`}
            title={t('asset_budget_reset')}
          >
            <RotateCcw size={12} />
            <span className="hidden sm:inline text-[11px]">{t('default')}</span>
          </button>

          <button
            type="button"
            id="btn-add-budget-category"
            onClick={() => {
              if (unbudgetedCategories.length > 0) {
                setNewCategoryKey(unbudgetedCategories[0].key);
              }
              setShowAddModal(!showAddModal);
            }}
            className="h-8 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-white transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={13} />
            <span>{t('asset_add_manual')}</span>
          </button>
        </div>
      </div>

      {/* Action feedback banner */}
      {banner && (
        <div className={`p-2.5 rounded-xl text-xs flex items-center justify-between animate-in fade-in duration-150 ${
          banner.type === 'success' 
            ? 'bg-emerald-500/10 text-emerald-200 border border-emerald-500/20' 
            : banner.type === 'error'
            ? 'bg-white/[0.04] text-neutral-100 border border-white/[0.08]'
            : 'bg-white/[0.06] text-white border border-white/10'
        }`}>
          <span className="truncate">{banner.message}</span>
          <button 
            type="button"
            onClick={() => setBanner(null)} 
            className="ml-2 font-bold hover:opacity-75 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Overall Budget Remaining Summary */}
      <div className="py-2 space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className={`font-medium ${isLight ? 'text-slate-700' : 'text-neutral-100'}`}>
            {t('asset_budget_total_remaining')}
          </span>
          <span className={`font-semibold tabular-nums ${
            overallStats.isOver 
              ? 'text-amber-300' 
              : 'text-white'
          }`}>
            {overallStats.isOver 
              ? t('asset_budget_over', { amount: `${currSymbol}${Math.abs(overallStats.remaining).toLocaleString()}` })
              : t('asset_budget_remaining_percent', { amount: `${currSymbol}${overallStats.remaining.toLocaleString()}`, percent: overallStats.remainingPercent })}
          </span>
        </div>

        {/* Slim 3px Accent Gauge Line */}
        <div className={`w-full h-[3px] rounded-full overflow-hidden ${
          isLight ? 'bg-slate-200' : 'bg-white/[0.08]'
        }`}>
          <div 
            className={`h-full transition-all duration-500 rounded-full ${
              overallStats.isOver 
                ? 'bg-amber-400' 
                : overallStats.spentPercent > 80 
                ? 'bg-amber-400' 
                : isLight ? 'bg-slate-900' : 'bg-white'
            }`}
            style={{ width: `${Math.min(100, overallStats.spentPercent)}%` }}
          />
        </div>

        <div className={`flex items-center justify-between text-xs font-normal ${
          isLight ? 'text-slate-500' : 'text-neutral-200'
        }`}>
          <span>{t('asset_budget_total_spent')}: <strong className={isLight ? 'text-slate-800' : 'text-white'}>{currSymbol}{overallStats.totalSpent.toLocaleString()}</strong></span>
          <span>{t('asset_budget_total_limit')}: <strong className={isLight ? 'text-slate-800' : 'text-white'}>{currSymbol}{overallStats.totalBudget.toLocaleString()}</strong></span>
          <span>{t('asset_budget_spent_percent')}: <strong className={overallStats.isOver ? 'text-amber-300' : 'text-white'}>{overallStats.spentPercent}%</strong></span>
        </div>
      </div>

      {/* Category Budget Items List */}
      <div className="space-y-1">
        {Object.keys(budgets).length === 0 ? (
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] backdrop-blur-sm py-7 px-4 flex flex-col items-center justify-center text-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-white shadow-inner">
              <ArrowRight size={15} className="text-white" strokeWidth={1.5} />
            </div>
            <p className="text-xs text-neutral-200 font-normal">
              {t('asset_budget_empty')}
            </p>
          </div>
        ) : (
          Object.entries(budgets).map(([category, rawLimit]) => {
            const limit = Number(rawLimit) || 0;
            const spent = spendingPerCategory[category] || 0;
            const remaining = limit - spent;
            const isOver = remaining < 0;
            const spentPercent = limit > 0 ? Math.round((spent / limit) * 100) : 0;
            const isEditing = editingCategory === category;

            if (isEditing) {
              return (
                <div 
                  key={category}
                  className={`py-2 px-1 space-y-2 animate-in fade-in duration-100 ${
                    isLight ? 'bg-slate-50/80' : 'bg-white/[0.03] rounded-xl px-2.5'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <div className="flex items-center gap-1.5 font-semibold text-white">
                      <span>{getCategoryEmoji(category)}</span>
                      <span>{t('asset_budget_edit_category', { category: getLocalizedCategory(category) })}</span>
                    </div>
                    <span className="text-[10px] text-neutral-200">{t('asset_escape_cancel')}</span>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-2.5 top-1.5 text-xs text-neutral-200">{currSymbol}</span>
                      <input
                        type="number"
                        value={editLimitValue}
                        onChange={(e) => setEditLimitValue(e.target.value)}
                        className={`w-full pl-6 pr-2 py-1 rounded-md text-xs font-bold outline-none border ${
                          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-white/[0.03] border-white/[0.12] text-white'
                        }`}
                        placeholder={t('asset_example_amount', { amount: '500000' })}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveEdit(category);
                          if (e.key === 'Escape') setEditingCategory(null);
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(category)}
                      className="px-2.5 py-1 bg-white text-black hover:bg-neutral-100 font-semibold text-xs rounded-lg flex items-center gap-1 active:scale-95 transition-all shadow-xs cursor-pointer"
                    >
                      <Check size={12} />
                      <span>{t('asset_confirm')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCategory(null)}
                      aria-label={t('asset_cancel_edit')}
                      className={`p-1 rounded-md text-xs cursor-pointer ${
                        isLight ? 'text-slate-600 hover:bg-slate-200' : 'text-neutral-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <X size={12} />
                    </button>
                  </div>

                  {/* Quick Adjust Buttons */}
                  <div className="flex items-center gap-1 pt-0.5 flex-wrap">
                    <span className="text-[10px] text-neutral-200 mr-0.5">{t('asset_budget_quick_adjust')}</span>
                    {[+50000, +100000, +500000, -50000].map((adj) => (
                      <button
                        key={adj}
                        type="button"
                        onClick={() => handleQuickAdjust(adj)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer ${
                          isLight 
                            ? 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700' 
                            : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-neutral-100'
                        }`}
                      >
                        {adj > 0 ? '+' : ''}{adj.toLocaleString(locale)}
                      </button>
                    ))}
                  </div>
                </div>
              );
            }

            {/* Flat Row Table Item */}
            return (
              <div 
                key={category}
                id={`budget-row-${category}`}
                className={`group py-2 px-1 flex items-center justify-between gap-3 transition-colors rounded-lg ${
                  isLight ? 'hover:bg-slate-50/70' : 'hover:bg-white/[0.03]'
                }`}
              >
                {/* 1. [Icon] + [Category Name] */}
                <div className="flex items-center gap-2 w-28 sm:w-32 shrink-0 min-w-0">
                  <span className="text-sm select-none shrink-0">{getCategoryEmoji(category)}</span>
                  <span className={`text-xs font-semibold truncate ${isLight ? 'text-slate-900' : 'text-white'}`} title={getLocalizedCategory(category)}>
                    {getLocalizedCategory(category)}
                  </span>
                </div>

                {/* 2. [Thin Progress Bar & %] */}
                <div className="flex-1 min-w-[80px] sm:min-w-[120px] flex items-center gap-2">
                  <div className={`flex-1 h-[3px] rounded-full overflow-hidden ${
                    isLight ? 'bg-slate-200' : 'bg-white/[0.08]'
                  }`}>
                    <div 
                      className={`h-full transition-all duration-300 rounded-full ${
                        isOver 
                          ? 'bg-amber-400' 
                          : spentPercent >= 80 
                          ? 'bg-amber-400' 
                          : isLight ? 'bg-slate-900' : 'bg-white'
                      }`}
                      style={{ width: `${Math.min(100, spentPercent)}%` }}
                    />
                  </div>
                  <span className={`text-[10px] font-bold shrink-0 w-8 text-right tabular-nums ${
                    isOver ? 'text-amber-300' : spentPercent >= 80 ? 'text-amber-300' : 'text-neutral-100'
                  }`}>
                    {spentPercent}%
                  </span>
                </div>

                {/* 3. [Spent / Limit Amount] */}
                <div className="text-right shrink-0">
                  <div className="text-xs font-semibold tabular-nums whitespace-nowrap">
                    <span className={isLight ? 'text-slate-900' : 'text-white'}>
                      {currSymbol}{spent.toLocaleString()}
                    </span>
                    <span className={`text-[11px] font-normal mx-1 ${isLight ? 'text-slate-500' : 'text-neutral-300'}`}>/</span>
                    <span className={`text-[11px] font-normal ${isLight ? 'text-slate-600' : 'text-neutral-200'}`}>
                      {currSymbol}{limit.toLocaleString()}
                    </span>
                  </div>
                  <div className={`text-[10px] font-medium tabular-nums ${
                    isOver ? 'text-amber-300' : isLight ? 'text-slate-600' : 'text-neutral-200'
                  }`}>
                    {isOver 
                      ? t('asset_budget_over', { amount: `${currSymbol}${Math.abs(remaining).toLocaleString()}` })
                      : t('asset_budget_remaining', { amount: `${currSymbol}${remaining.toLocaleString()}` })}
                  </div>
                </div>

                {/* 4. [Edit/Delete Icons] */}
                <div className="flex items-center gap-0.5 shrink-0 opacity-85 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => handleStartEdit(category, limit)}
                    className={`p-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      isLight ? 'hover:bg-slate-200 text-slate-500' : 'hover:bg-white/[0.08] text-neutral-200 hover:text-white'
                    }`}
                    title={t('asset_budget_edit_limit')}
                    aria-label={t('asset_budget_edit_category', { category: getLocalizedCategory(category) })}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteBudget(category)}
                    className="p-1.5 rounded-lg text-neutral-200 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                    title={t('asset_budget_delete')}
                    aria-label={t('asset_budget_delete_category', { category: getLocalizedCategory(category) })}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Category Budget Modal / Inline Drawer */}
      {showAddModal && (
        <div ref={addBudgetFormRef} className="p-4 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-2.5 animate-in fade-in duration-200">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
            <h3 className="text-xs font-semibold text-white">
              {t('asset_budget_new_category')}
            </h3>
            <button
              type="button"
              onClick={() => setShowAddModal(false)}
              className="text-neutral-200 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
              aria-label={t('close')}
            >
              <X size={14} />
            </button>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="text-xs font-medium block mb-1 text-neutral-100">
                {t('asset_category_select')}
              </label>
              <select
                value={newCategoryKey}
                onChange={(e) => setNewCategoryKey(e.target.value)}
                className="h-10 bg-white/[0.03] border border-white/[0.08] rounded-xl px-3 text-xs text-white placeholder:text-neutral-300 w-full outline-none focus:border-white/25 transition-colors"
              >
                {STANDARD_CATEGORIES.map((cat) => (
                  <option key={cat.key} value={cat.key} className="bg-[#111217] text-white">
                    {cat.emoji} {getLocalizedCategory(cat.key)} {budgets[cat.key] !== undefined ? ` - ${t('asset_budget_overwrite')}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium block mb-1 text-neutral-100">
                {t('asset_budget_monthly_limit', { currency: currSymbol })}
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-xs font-semibold select-none pointer-events-none text-neutral-200">{currSymbol}</span>
                <input
                  type="number"
                  value={newLimitValue}
                  onChange={(e) => setNewLimitValue(e.target.value)}
                  placeholder={t('asset_example_amount', { amount: '300000' })}
                  className="h-10 bg-white/[0.03] border border-white/[0.08] rounded-xl pl-8 pr-3 text-xs text-white placeholder:text-neutral-300 w-full font-semibold outline-none focus:border-white/25 transition-colors"
                />
              </div>

              {/* Quick Limit Presets */}
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                {[100000, 200000, 300000, 500000, 1000000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setNewLimitValue(String(amt))}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer ${
                      newLimitValue === String(amt)
                        ? 'bg-white text-black border-white font-semibold shadow-xs'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-neutral-100'
                    }`}
                  >
                    {amt.toLocaleString(locale)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="py-2 px-3 rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-100 hover:text-white text-xs font-medium cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleAddBudget}
                className="py-2 px-4 rounded-xl bg-white hover:bg-neutral-100 text-black font-semibold text-xs transition-all shadow-sm cursor-pointer"
              >
                {t('asset_register')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

