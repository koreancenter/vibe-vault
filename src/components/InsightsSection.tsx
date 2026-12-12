import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Transaction, 
  SupportedCurrency, 
  FxRates, 
  AssetAccount, 
  DebtItem, 
  FinancialQueryResult 
} from '../types';
import { 
  format, 
  subMonths, 
  addMonths, 
  isSameMonth, 
  isSameYear, 
  parseISO, 
  startOfMonth, 
  endOfMonth, 
  eachDayOfInterval, 
  getDate, 
  isSameDay 
} from 'date-fns';
import { 
  ChevronLeft, 
  ChevronRight, 
  Sparkles, 
  X
} from 'lucide-react';
import { 
  calculateCashflowForecast, 
  detectSubscriptions 
} from '../autonomousFinance';
import { 
  getCurrencySymbol, 
  getCategoryLabel, 
  convertCurrency,
  computeFinancialAggregates,
  LUXURY_CATEGORY_COLORS
} from '../utils';
import { getAllAssetAccounts, getAllDebts, loadSampleData } from '../storage/db';
import { useI18n } from '../i18n';

import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine
} from 'recharts';

export interface InsightsSectionProps {
  transactions: Transaction[];
  currentCurrency: SupportedCurrency;
  fxRates: FxRates;
  isStealth?: boolean;
  theme?: string;
  onOpenThemeSettings?: () => void;
  onNavigateToVault?: () => void;
  onNavigateToLedger?: () => void;
  queryResult?: FinancialQueryResult | null;
  onDismissQueryResult?: () => void;
}

export const InsightsSection: React.FC<InsightsSectionProps> = ({
  transactions,
  currentCurrency,
  fxRates,
  isStealth = false,
  queryResult: externalQueryResult,
  onDismissQueryResult,
}) => {
  const { t, language } = useI18n();
  const isKo = language === 'ko';
  const currSymbol = getCurrencySymbol(currentCurrency);
  const briefingCardRef = useRef<HTMLDivElement | null>(null);

  // Transient AI Executive Briefing State
  const [internalQueryResult, setInternalQueryResult] = useState<FinancialQueryResult | null>(
    externalQueryResult ?? null
  );

  useEffect(() => {
    setInternalQueryResult(externalQueryResult ?? null);
  }, [externalQueryResult]);

  const queryResult = internalQueryResult;
  const setQueryResult = (res: FinancialQueryResult | null) => {
    setInternalQueryResult(res);
    if (!res && onDismissQueryResult) {
      onDismissQueryResult();
    }
  };

  // 1. Period Control State (Defaults to current month)
  const [selectedMonth, setSelectedMonth] = useState<Date>(new Date());
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  // Contextual Chart Auto-Focus: Synchronize selectedMonth & selectedCategory on queryResult change
  useEffect(() => {
    if (!queryResult) return;

    // 1. Synchronize Month Selector (selectedMonth)
    let targetYear = queryResult.parameters?.year;
    let targetMonth = queryResult.parameters?.month;

    if (!targetMonth && queryResult.parameters?.dateRange) {
      const parts = queryResult.parameters.dateRange.split('-');
      if (parts.length === 2) {
        targetYear = parseInt(parts[0], 10);
        targetMonth = parseInt(parts[1], 10);
      }
    }

    if (!targetMonth && queryResult.query) {
      const monthMatch = queryResult.query.match(/(?:(\d{4})년\s*)?(\d{1,2})월/);
      if (monthMatch) {
        if (monthMatch[1]) targetYear = parseInt(monthMatch[1], 10);
        targetMonth = parseInt(monthMatch[2], 10);
      } else if (/지난달|지난\s*달/i.test(queryResult.query)) {
        const now = new Date();
        targetMonth = now.getMonth() === 0 ? 12 : now.getMonth();
        targetYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
      }
    }

    if (targetMonth !== undefined && targetMonth >= 1 && targetMonth <= 12) {
      setSelectedMonth(prev => {
        const y = targetYear || prev.getFullYear();
        return new Date(y, targetMonth - 1, 1);
      });
    }

    // 2. Synchronize active category highlight
    let targetCategory = queryResult.parameters?.category;
    if (!targetCategory && queryResult.query) {
      const q = queryResult.query;
      if (/식비|카페|커피|외식|음식|배달|점심|저녁|마트|장보기|food/i.test(q)) {
        targetCategory = 'Food';
      } else if (/교통|지하철|버스|택시|주유|주차|transport/i.test(q)) {
        targetCategory = 'Transport';
      } else if (/생활|쇼핑|다이소|쿠팡|올리브영|편의점|living/i.test(q)) {
        targetCategory = 'Living';
      } else if (/고정비|월세|관리비|통신비|보험|공과금|fixed/i.test(q)) {
        targetCategory = 'Fixed';
      } else if (/의료|병원|약국|헬스|운동|health/i.test(q)) {
        targetCategory = 'Health';
      } else if (/여가|문화|영화|여행|숙박|leisure/i.test(q)) {
        targetCategory = 'Leisure';
      }
    }

    if (targetCategory) {
      setSelectedCategory(targetCategory);
    }
  }, [queryResult]);

  // Asset accounts & debts state
  const [accounts, setAccounts] = useState<AssetAccount[]>([]);
  const [debts, setDebts] = useState<DebtItem[]>([]);

  // Load Asset Accounts and Debts for integrated analysis
  useEffect(() => {
    let isMounted = true;
    const loadVaultData = async () => {
      try {
        const [accs, dbs] = await Promise.all([
          getAllAssetAccounts(),
          getAllDebts()
        ]);
        if (isMounted) {
          setAccounts(accs || []);
          setDebts(dbs || []);
        }
      } catch (err) {
        console.error('Failed to load asset & debt data for insights:', err);
      }
    };
    loadVaultData();

    const handleDataChange = () => {
      loadVaultData();
    };

    window.addEventListener('vibe-vault-data-changed', handleDataChange);
    window.addEventListener('vibe-vault-data-reset', handleDataChange);

    return () => {
      isMounted = false;
      window.removeEventListener('vibe-vault-data-changed', handleDataChange);
      window.removeEventListener('vibe-vault-data-reset', handleDataChange);
    };
  }, []);

  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const handleLoadSampleData = async () => {
    try {
      setIsLoadingSample(true);
      await loadSampleData();
    } catch (err) {
      console.error('Failed to load sample data:', err);
    } finally {
      setIsLoadingSample(false);
    }
  };

  const isCurrentMonth = useMemo(() => {
    const now = new Date();
    return isSameMonth(selectedMonth, now) && isSameYear(selectedMonth, now);
  }, [selectedMonth]);

  const handlePrevMonth = () => setSelectedMonth((prev) => subMonths(prev, 1));
  const handleNextMonth = () => setSelectedMonth((prev) => addMonths(prev, 1));
  const handleResetToCurrentMonth = () => setSelectedMonth(new Date());

  // Filter transactions for the selected month
  const monthTransactions = useMemo(() => {
    return transactions.filter((t) => {
      try {
        const d = parseISO(t.date);
        return isSameMonth(d, selectedMonth) && isSameYear(d, selectedMonth);
      } catch {
        return false;
      }
    });
  }, [transactions, selectedMonth]);

  // Monthly income & expense calculations
  const { monthIncome, monthExpense, monthNet, monthExpenseCount } = useMemo(() => {
    let inc = 0;
    let exp = 0;
    let expCount = 0;
    for (const t of monthTransactions) {
      const amt = convertCurrency(t.amount, t.currency || 'KRW', currentCurrency, fxRates);
      if (t.type === 'INCOME' || t.type === 'SETTLEMENT') {
        inc += amt;
      } else if (t.type === 'EXPENSE') {
        exp += amt;
        expCount += 1;
      }
    }
    return {
      monthIncome: inc,
      monthExpense: exp,
      monthNet: inc - exp,
      monthExpenseCount: expCount
    };
  }, [monthTransactions, currentCurrency, fxRates]);

  // Asset calculations (Unified with VaultOverviewSection)
  const { totalAssets, totalLiabilities, netWorth, liquidAssets } = useMemo(() => {
    const aggregates = computeFinancialAggregates(
      accounts,
      debts,
      currentCurrency,
      fxRates,
      transactions
    );

    let liquid = 0;
    for (const acc of accounts) {
      if (acc.assetType === 'BANK' || acc.assetType === 'CASH') {
        liquid += convertCurrency(
          acc.currentBalance,
          acc.currency || 'KRW',
          currentCurrency,
          fxRates
        );
      }
    }

    return {
      totalAssets: aggregates.totalAssets,
      totalLiabilities: aggregates.totalLiabilities,
      netWorth: aggregates.netWorth,
      liquidAssets: liquid
    };
  }, [accounts, debts, currentCurrency, fxRates, transactions]);

  // Net Worth Attribution: Organic Savings (저축 기여분) vs FX Fluctuation (환율 변동분)
  const netWorthAttribution = useMemo(() => {
    let organicBaseAssets = 0;
    let fxFluctuation = 0;
    let hasForeignAssets = false;

    for (const acc of accounts) {
      const accCurr = acc.currency || 'KRW';
      const balance = acc.currentBalance || 0;
      if (accCurr !== 'KRW') {
        hasForeignAssets = true;
        const liveRate = fxRates.rates[accCurr] || 1;
        const entryRate = acc.fxRateAtEntry || liveRate;
        const baseCost = balance * entryRate;
        const liveVal = balance * liveRate;
        const diffInKrw = liveVal - baseCost;

        organicBaseAssets += convertCurrency(baseCost, 'KRW', currentCurrency, fxRates);
        fxFluctuation += convertCurrency(diffInKrw, 'KRW', currentCurrency, fxRates);
      } else {
        organicBaseAssets += convertCurrency(balance, 'KRW', currentCurrency, fxRates);
      }
    }

    return {
      hasForeignAssets,
      organicBaseAssets: Math.round(organicBaseAssets),
      fxFluctuation: Math.round(fxFluctuation)
    };
  }, [accounts, currentCurrency, fxRates]);

  const hasRegisteredAccounts = accounts.length > 0;

  // Integrated Financial Indicators
  const savingsRate = useMemo(() => {
    if (monthIncome <= 0) return 0;
    return Math.max(0, Math.round((monthNet / monthIncome) * 100));
  }, [monthIncome, monthNet]);

  const burnRateToNetWorth = useMemo(() => {
    if (!hasRegisteredAccounts || netWorth <= 0) return null;
    return ((monthExpense / netWorth) * 100).toFixed(1);
  }, [hasRegisteredAccounts, monthExpense, netWorth]);

  const runwayMonths = useMemo(() => {
    if (!hasRegisteredAccounts) return null;
    if (monthExpense <= 0) return '99.0';
    return (liquidAssets / monthExpense).toFixed(1);
  }, [hasRegisteredAccounts, liquidAssets, monthExpense]);

  const debtRatio = useMemo(() => {
    if (totalAssets <= 0) return 0;
    return Math.round((totalLiabilities / totalAssets) * 100);
  }, [totalLiabilities, totalAssets]);

  // Cashflow Forecast & Subscriptions
  const subscriptions = useMemo(() => {
    return detectSubscriptions(transactions, currentCurrency, fxRates);
  }, [transactions, currentCurrency, fxRates]);

  const forecast = useMemo(() => {
    return calculateCashflowForecast(transactions, subscriptions, currentCurrency, fxRates);
  }, [transactions, subscriptions, currentCurrency, fxRates]);

  // AI Integrated Financial Diagnosis
  const integratedDiagnosis = useMemo(() => {
    let status: 'EXCELLENT' | 'HEALTHY' | 'MODERATE' | 'ATTENTION' = 'HEALTHY';
    let statusLabel = isKo ? '안정' : 'Healthy';
    let title = isKo ? '안정적인 자산-소비 균형' : 'Balanced Asset-to-Spending Flow';
    let summary: React.ReactNode = '';
    let recommendation = '';

    if (!hasRegisteredAccounts) {
      if (monthIncome === 0 && monthExpense === 0) {
        status = 'MODERATE';
        statusLabel = isKo ? '대기' : 'Waiting';
        title = isKo ? '자산 계좌 및 거래 기록 대기 중' : 'Waiting for Accounts & Transactions';
        summary = isKo
          ? '아직 등록된 자산 계좌와 이번 달 거래 내역이 없습니다.'
          : 'No asset accounts or transactions have been recorded for this month yet.';
        recommendation = isKo
          ? '자산 탭에서 보유 계좌를 등록하거나 하단 입력창에 첫 거래를 기록해 진단을 시작하세요.'
          : 'Add your accounts in the Vault tab or log your first transaction in the input bar below to start your financial diagnosis.';
      } else if (monthNet >= 0) {
        status = 'HEALTHY';
        statusLabel = isKo ? '현금흐름 양호' : 'Healthy Cashflow';
        title = isKo ? '건전한 월간 현금흐름 (계좌 미등록)' : 'Positive Monthly Cashflow (No Accounts Yet)';
        summary = isKo ? (
          <span>
            이번 달 수입 <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthIncome).toLocaleString()}</span> 대비 지출{' '}
            <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthExpense).toLocaleString()}</span>으로{' '}
            <span className="text-neutral-200 font-medium">순흑자 {currSymbol}{Math.round(monthNet).toLocaleString()}</span>(저축률 {savingsRate}%)을 기록 중입니다. 자산 계좌가 아직 등록되지 않아 순자산·유동성 지표는 집계 대기 상태입니다.
          </span>
        ) : (
          <span>
            You recorded <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthIncome).toLocaleString()}</span> in income vs.{' '}
            <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthExpense).toLocaleString()}</span> in spending for a{' '}
            <span className="text-neutral-200 font-medium">net surplus of {currSymbol}{Math.round(monthNet).toLocaleString()}</span> ({savingsRate}% savings rate). Net worth and runway metrics will activate once you add an account.
          </span>
        );
        recommendation = isKo
          ? '자산 탭에서 주거래 통장이나 투자 계좌를 등록하면 순자산 대비 소비율과 비상 유동성 완충 기간까지 통합 진단해 드립니다.'
          : 'Add your primary checking or brokerage account in the Vault tab to unlock burn rate and emergency liquidity runway analysis.';
      } else {
        status = 'ATTENTION';
        statusLabel = isKo ? '지출 주의' : 'Spending Alert';
        title = isKo ? '월간 현금흐름 적자 (계좌 미등록)' : 'Monthly Cashflow Deficit (No Accounts Yet)';
        summary = isKo ? (
          <span>
            이번 달 지출(<span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthExpense).toLocaleString()}</span>)이 수입(
            <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthIncome).toLocaleString()}</span>)보다{' '}
            <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(Math.abs(monthNet)).toLocaleString()}</span> 많습니다. 자산 계좌가 아직 등록되지 않아 총 자산 대비 비중은 산출되지 않았습니다.
          </span>
        ) : (
          <span>
            Spending this month (<span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthExpense).toLocaleString()}</span>) exceeds income (
            <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthIncome).toLocaleString()}</span>) by{' '}
            <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(Math.abs(monthNet)).toLocaleString()}</span>. Add an asset account to see how this affects your overall liquidity.
          </span>
        );
        recommendation = isKo
          ? '변동 지출 항목을 점검하고, 자산 탭에서 보유 계좌를 등록해 전체 유동성 여력을 함께 확인하세요.'
          : 'Review discretionary spending and add your accounts in the Vault tab to track your overall cash cushion.';
      }
      return { status, statusLabel, title, summary, recommendation };
    }

    const numRunway = runwayMonths !== null ? parseFloat(runwayMonths) : 0;
    const numBurn = burnRateToNetWorth !== null ? parseFloat(String(burnRateToNetWorth)) : 0;

    if (netWorth > 0 && savingsRate >= 40 && numRunway >= 6) {
      status = 'EXCELLENT';
      statusLabel = isKo ? '최상' : 'Excellent';
      title = isKo ? '최상급 재정 건전성 & 자본 축적' : 'Strong Financial Health & Capital Growth';
      summary = isKo ? (
        <span>
          순자산 <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(netWorth).toLocaleString()}</span> 대비 월간 소비율이 {numBurn}%로 매우 낮으며, 저축률({savingsRate}%)이 높아 자본 축적 속도가 탁월합니다.
        </span>
      ) : (
        <span>
          Monthly burn rate is just {numBurn}% of your <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(netWorth).toLocaleString()}</span> net worth, paired with a strong {savingsRate}% savings rate.
        </span>
      );
      recommendation = isKo
        ? `비상금 완충 여력이 ${numRunway}개월로 충분하므로, 월 잉여현금을 연금저축/ISA 또는 적립식 글로벌 ETF로 운용하여 복리 효과를 극대화하세요.`
        : `With ${numRunway} months of liquid runway, consider deploying monthly surplus into tax-advantaged accounts or diversified index ETFs.`;
    } else if (netWorth > 0 && monthNet >= 0 && debtRatio < 40) {
      status = 'HEALTHY';
      statusLabel = isKo ? '안정' : 'Healthy';
      title = isKo ? '건전한 현금흐름 유지 중' : 'Maintaining Healthy Cashflow';
      summary = isKo ? (
        <span>
          이번 달 <span className="text-neutral-200 font-medium">순흑자({currSymbol}{Math.round(monthNet).toLocaleString()})</span>를 기록하며 순자산이 지속 증가하고 있습니다. 부채 비율 또한 {debtRatio}%로 안정적입니다.
        </span>
      ) : (
        <span>
          Your net worth is growing with a <span className="text-neutral-200 font-medium">{currSymbol}{Math.round(monthNet).toLocaleString()} monthly surplus</span>, and your debt ratio remains healthy at {debtRatio}%.
        </span>
      );
      recommendation = isKo
        ? `현재의 저축률(${savingsRate}%)을 유지하면서 정기 고정비(${subscriptions.length}건)를 점검하고 불필요한 지출을 최적화하세요.`
        : `Keep your ${savingsRate}% savings rate on track and audit your ${subscriptions.length} recurring bills for easy savings.`;
    } else if (monthNet < 0 || debtRatio >= 50 || netWorth <= 0) {
      status = 'ATTENTION';
      statusLabel = isKo ? '주의 필요' : 'Needs Attention';
      title = isKo ? '지출 관리 및 유동성 완충 필요' : 'Tighten Spending & Build Cash Cushion';
      summary = isKo ? (
        <span>
          이번 달 지출이 수입을 초과(
          <span className="text-neutral-200 font-medium">
            적자 {currSymbol}{Math.round(Math.abs(monthNet)).toLocaleString()}
          </span>
          )하거나{' '}
          <span className="text-neutral-200 font-medium">
            부채 비율({debtRatio}%)
          </span>
          이 다소 높습니다.
        </span>
      ) : (
        <span>
          Monthly spending exceeded income (
          <span className="text-neutral-200 font-medium">
            deficit {currSymbol}{Math.round(Math.abs(monthNet)).toLocaleString()}
          </span>
          ) or your{' '}
          <span className="text-neutral-200 font-medium">
            debt ratio ({debtRatio}%)
          </span>{' '}
          is elevated.
        </span>
      );
      recommendation = isKo
        ? `현금성 완충 자산(${currSymbol}${Math.round(liquidAssets).toLocaleString()})을 확보하고, 고금리 부채 우선 상환 및 변동성 소비 항목을 우선 조정하십시오.`
        : `Protect your liquid buffer (${currSymbol}${Math.round(liquidAssets).toLocaleString()}), prioritize high-interest debt, and trim discretionary expenses.`;
    } else {
      status = 'MODERATE';
      statusLabel = isKo ? '적정' : 'Moderate';
      title = isKo ? '적정 수준의 재정 밸런스' : 'Steady Financial Balance';
      summary = isKo
        ? '총 자산 대비 지출 흐름이 완만한 균형을 이루고 있습니다.'
        : 'Your spending pace is broadly balanced relative to your total assets.';
      recommendation = isKo
        ? '지속적인 장부 기록과 자산 계좌 동기화를 통해 예측 정확도를 높이세요.'
        : 'Keep logging transactions and updating account balances to sharpen monthly forecasts.';
    }

    return { status, statusLabel, title, summary, recommendation };
  }, [isKo, hasRegisteredAccounts, monthIncome, monthExpense, netWorth, savingsRate, runwayMonths, burnRateToNetWorth, monthNet, debtRatio, subscriptions.length, liquidAssets, currSymbol]);

  const formatMoney = (val: number) => {
    const isNeg = val < 0;
    const absVal = Math.abs(Math.round(val)).toLocaleString();
    return isNeg ? `-${currSymbol}${absVal}` : `${currSymbol}${absVal}`;
  };

  // 4. Spending Category Breakdown Data
  const categoryBreakdownList = useMemo(() => {
    const expenses = monthTransactions.filter((t) => t.type === 'EXPENSE');
    const catMap: Record<string, { total: number; count: number }> = {};
    let totalExpenseSum = 0;

    for (const t of expenses) {
      const cat = t.category || 'Uncategorized';
      const converted = convertCurrency(t.amount, t.currency || 'KRW', currentCurrency, fxRates);
      if (!catMap[cat]) {
        catMap[cat] = { total: 0, count: 0 };
      }
      catMap[cat].total += converted;
      catMap[cat].count += 1;
      totalExpenseSum += converted;
    }

    const totalPos = totalExpenseSum > 0 ? totalExpenseSum : 1;
    return Object.entries(catMap)
      .map(([category, info]) => ({
        category,
        name: getCategoryLabel(category, undefined, language),
        amount: info.total,
        count: info.count,
        percentage: Math.round((info.total / totalPos) * 100),
        color: LUXURY_CATEGORY_COLORS[category] || LUXURY_CATEGORY_COLORS['Uncategorized'] || '#94a3b8'
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [monthTransactions, currentCurrency, fxRates, language]);

  // 5. Daily Spending Trend Data for Selected Month
  const { dailySpendingChartData, dailyAverage, highestSpendingDay, hasDailyData } = useMemo(() => {
    const monthStart = startOfMonth(selectedMonth);
    const monthEnd = endOfMonth(selectedMonth);
    const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
    const now = new Date();

    const currentMonthExpenses = monthTransactions.filter((t) => {
      if (t.type !== 'EXPENSE') return false;
      if (selectedCategory) {
        return t.category === selectedCategory || (selectedCategory === 'Food' && /식비|식당|카페|커피|마트|배민/i.test(t.description || ''));
      }
      return true;
    });

    let maxDaySpend = 0;
    let peakDay = 0;
    let totalSpend = 0;
    let activeDays = 0;

    const data = daysInMonth.map((dayDate) => {
      const dayNumber = getDate(dayDate);
      const dayTransactions = currentMonthExpenses.filter((t) => {
        try {
          return isSameDay(parseISO(t.date), dayDate);
        } catch {
          return false;
        }
      });

      const dayTotal = dayTransactions.reduce((sum, t) => {
        return sum + convertCurrency(t.amount, t.currency || 'KRW', currentCurrency, fxRates);
      }, 0);

      totalSpend += dayTotal;
      if (dayTotal > 0) activeDays += 1;
      if (dayTotal > maxDaySpend) {
        maxDaySpend = dayTotal;
        peakDay = dayNumber;
      }

      return {
        day: dayNumber,
        dateLabel: format(dayDate, isKo ? 'M월 d일' : 'MMM d'),
        shortLabel: `${dayNumber}`,
        amount: Math.round(dayTotal),
        count: dayTransactions.length,
        isToday: isSameMonth(selectedMonth, now) && isSameYear(selectedMonth, now) && dayNumber === getDate(now)
      };
    });

    return {
      dailySpendingChartData: data,
      dailyAverage: activeDays > 0 ? Math.round(totalSpend / activeDays) : 0,
      highestSpendingDay: { day: peakDay, amount: maxDaySpend },
      hasDailyData: currentMonthExpenses.length > 0 && totalSpend > 0
    };
  }, [isKo, selectedMonth, monthTransactions, currentCurrency, fxRates, selectedCategory]);

  // Auto-scroll to Dismissible AI Briefing Card when active query result exists
  useEffect(() => {
    if (queryResult && briefingCardRef.current) {
      briefingCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [queryResult]);

  return (
    <div className="w-full flex flex-col gap-4 pb-24 px-4 pt-2 animate-in fade-in duration-200">
      {/* 1. Month Navigator (< 2026년 10월 >) - Clean Centered Layout without box-in-box card */}
      <div className="w-full relative flex items-center justify-center py-2 text-white">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="w-8 h-8 rounded-full flex items-center justify-center transition-all text-slate-400 hover:text-white hover:bg-white/[0.06] active:scale-95 cursor-pointer"
            aria-label={isKo ? '이전 달' : 'Previous month'}
          >
            <ChevronLeft size={18} />
          </button>

          <span className="text-base sm:text-lg font-medium px-2 tracking-tight text-white tabular-nums select-none">
            {format(selectedMonth, isKo ? 'yyyy년 M월' : 'MMM yyyy')}
          </span>

          <button
            type="button"
            onClick={handleNextMonth}
            className="w-8 h-8 rounded-full flex items-center justify-center transition-all text-slate-400 hover:text-white hover:bg-white/[0.06] active:scale-95 cursor-pointer"
            aria-label={isKo ? '다음 달' : 'Next month'}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {!isCurrentMonth && (
          <button
            type="button"
            onClick={handleResetToCurrentMonth}
            className="absolute right-0 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-full text-xs font-medium transition-all active:scale-95 bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 cursor-pointer shadow-xs"
          >
            {isKo ? '이번 달' : 'This Month'}
          </button>
        )}
      </div>

      {/* Top Quick-Start Prompt Banner when no transactions or accounts exist */}
      {transactions.length === 0 && accounts.length === 0 && (
        <div className="w-full p-5 sm:p-6 rounded-2xl bg-white/[0.04] border border-white/15 backdrop-blur-xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xl">
          <div className="space-y-1 text-center sm:text-left">
            <h3 className="text-sm sm:text-base font-semibold text-white">
              {isKo
                ? '첫 자산 계좌를 등록하거나 샘플 데이터로 체험해보세요'
                : 'Add your first account or try sample data'}
            </h3>
            <p className="text-xs text-neutral-300 font-normal leading-relaxed">
              {isKo
                ? '샘플 데이터를 불러오면 현금흐름 궤적, 지출 카테고리 분석, AI 재정 진단을 즉시 확인할 수 있습니다.'
                : 'Load sample data to immediately preview cashflow forecasts, category breakdowns, and AI financial diagnostics.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadSampleData}
            disabled={isLoadingSample}
            className="px-4 py-2.5 rounded-xl bg-white text-black hover:bg-neutral-200 font-semibold text-xs transition-all shadow-sm shrink-0 cursor-pointer active:scale-95 disabled:opacity-50 flex items-center justify-center whitespace-nowrap"
          >
            <span>
              {isLoadingSample
                ? (isKo ? '불러오는 중...' : 'Loading...')
                : (isKo ? '샘플 데이터로 체험하기' : 'Try Sample Data')}
            </span>
          </button>
        </div>
      )}

      {/* Conditionally Rendered Transient AI Briefing Card */}
      {queryResult && (
        <div 
          ref={briefingCardRef}
          className="w-full p-4 rounded-2xl bg-[var(--surface-card)] border border-white/15 shadow-xl animate-in fade-in slide-in-from-top-2 duration-200 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs text-sky-400 font-semibold">
              <Sparkles className="w-3.5 h-3.5"/>
              <span>{isKo ? 'AI 재정 브리핑' : 'AI Financial Briefing'}</span>
              <span className="text-neutral-300 font-normal">· "{queryResult.query}"</span>
            </div>
            <button 
              onClick={() => setQueryResult(null)} 
              className="p-1 rounded-lg text-neutral-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              aria-label={isKo ? '브리핑 닫기' : 'Close briefing'}
            >
              <X className="w-3.5 h-3.5"/>
            </button>
          </div>

          <div className="text-sm font-semibold text-white leading-snug">
            {queryResult.directAnswer}
          </div>

          <p className="text-xs text-neutral-200 font-normal leading-relaxed">
            {queryResult.summarySentence}
          </p>

          {/* Metric Breakdown Pills */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {queryResult.breakdownPills.map((pill, i) => (
              <div key={i} className="px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/10 text-[11px] tabular-nums">
                <span className="text-neutral-300 mr-1.5">{pill.label}</span>
                <span className="text-white font-medium">{pill.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. 4-Metric KPI Strip */}
      <div className="w-full rounded-2xl border border-white/10 bg-[var(--surface-panel)]/95 backdrop-blur-2xl overflow-hidden flex flex-col divide-y divide-white/[0.06] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]">
        {/* 1. 총 순자산 */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-normal text-neutral-200">{t('net_worth')}</span>
              </div>
              <span className="mt-1 text-[11px] font-normal text-neutral-300">
                {hasRegisteredAccounts ? (
                  <>
                    {t('total_assets')} <span className={isStealth ? 'blur-xs select-none' : ''}>{formatMoney(totalAssets)}</span>
                  </>
                ) : totalLiabilities > 0 ? (
                  <>
                    {language === 'ko' ? '미결제 카드' : language === 'ja' ? '未決済カード' : 'Unpaid card'}{' '}
                    <span className={isStealth ? 'blur-xs select-none' : ''}>{formatMoney(totalLiabilities)}</span>
                    {' · '}
                    {language === 'ko' ? '계좌 등록 후 산출' : language === 'ja' ? '口座登録後に算出' : 'Add account to track'}
                  </>
                ) : (
                  language === 'ko' ? '자산 계좌 등록 후 산출' : language === 'ja' ? '口座登録後に算出' : 'Add account to track'
                )}
              </span>
            </div>
            <div className="text-right shrink-0">
              {hasRegisteredAccounts ? (
                <span className={`text-xl sm:text-2xl font-medium tracking-tight tabular-nums block text-white ${isStealth ? 'blur-sm select-none' : ''}`}>
                  {formatMoney(netWorth)}
                </span>
              ) : (
                <span className="text-base sm:text-lg font-medium tracking-tight block text-neutral-400">
                  {language === 'ko' ? '계좌 미등록' : language === 'ja' ? '口座未登録' : 'No accounts'}
                </span>
              )}
            </div>
          </div>
          {/* Net Worth Attribution: Organic Savings vs FX Fluctuation */}
          {hasRegisteredAccounts && netWorthAttribution.hasForeignAssets && (
            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-neutral-400 font-light flex-wrap gap-1">
              <span className="truncate">
                {isKo ? '저축 기여' : 'Base savings'}{' '}
                <span className="font-mono text-neutral-300 font-medium tabular-nums">{formatMoney(netWorthAttribution.organicBaseAssets)}</span>
              </span>
              <span className={`font-mono font-medium tabular-nums ${netWorthAttribution.fxFluctuation >= 0 ? 'text-sky-400' : 'text-amber-400'}`}>
                {isKo ? '환율 변동' : 'FX impact'} {netWorthAttribution.fxFluctuation >= 0 ? '+' : ''}{formatMoney(netWorthAttribution.fxFluctuation)}
              </span>
            </div>
          )}
        </div>

        {/* 2. 이번 달 저축률 */}
        <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-normal text-neutral-200">{t('savings_rate')}</span>
            </div>
            <div className="mt-1 text-[11px] font-normal text-neutral-300 flex items-center gap-1.5 flex-wrap">
              <span>{language === 'ko' ? '수입' : language === 'ja' ? '収入' : 'Income'} <span className={isStealth ? 'blur-xs select-none' : ''}>{formatMoney(monthIncome)}</span></span>
              <span className="opacity-40">·</span>
              <span>{monthNet >= 0 ? (language === 'ko' ? '순흑자' : language === 'ja' ? '黒字' : 'Surplus') : (language === 'ko' ? '순적자' : language === 'ja' ? '赤字' : 'Deficit')} <span className={isStealth ? 'blur-xs select-none' : ''}>{formatMoney(Math.abs(monthNet))}</span></span>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className={`text-xl sm:text-2xl font-medium tracking-tight tabular-nums block ${
              savingsRate >= 30 ? 'text-sky-400' : 'text-white'
            }`}>
              {savingsRate}%
            </span>
          </div>
        </div>

        {/* 3. 순자산 대비 소비 */}
        <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-normal text-neutral-200">{t('burn_rate')}</span>
            </div>
            <span className="mt-1 text-[11px] font-normal text-neutral-300">
              {language === 'ko' ? '월 지출' : language === 'ja' ? '月支出' : 'Monthly expense'} <span className={isStealth ? 'blur-xs select-none' : ''}>{formatMoney(monthExpense)}</span>
              {!hasRegisteredAccounts && (
                <span className="text-neutral-400"> · {language === 'ko' ? '계좌 미등록' : language === 'ja' ? '口座未登録' : 'No accounts'}</span>
              )}
            </span>
          </div>
          <div className="text-right shrink-0">
            {burnRateToNetWorth === null ? (
              <span className="text-xl sm:text-2xl font-medium tracking-tight block text-neutral-400">
                —
              </span>
            ) : (
              <span className={`text-xl sm:text-2xl font-medium tracking-tight tabular-nums block ${
                parseFloat(burnRateToNetWorth) < 3 
                  ? 'text-sky-400' 
                  : parseFloat(burnRateToNetWorth) < 7 
                  ? 'text-white' 
                  : 'text-amber-400'
              }`}>
                {burnRateToNetWorth}%
              </span>
            )}
          </div>
        </div>

        {/* 4. 비상 유동성 완충 */}
        <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-normal text-neutral-200">{t('runway_months')}</span>
            </div>
            <span className="mt-1 text-[11px] font-normal text-neutral-300">
              {hasRegisteredAccounts ? (
                <>
                  {language === 'ko' ? '현금·예금' : language === 'ja' ? '現預金' : 'Liquid cash'} <span className={isStealth ? 'blur-xs select-none' : ''}>{formatMoney(liquidAssets)}</span>
                </>
              ) : (
                language === 'ko' ? '현금·예금 계좌 미등록' : language === 'ja' ? '現預金口座未登録' : 'No cash accounts'
              )}
            </span>
          </div>
          <div className="text-right shrink-0">
            {runwayMonths === null ? (
              <span className="text-xl sm:text-2xl font-medium tracking-tight block text-neutral-400">
                —
              </span>
            ) : monthExpense === 0 ? (
              <span className="text-xl sm:text-2xl font-medium tracking-tight text-white">
                {liquidAssets > 0 ? (language === 'ko' ? '충분' : language === 'ja' ? '十分' : 'Safe') : '-'}
              </span>
            ) : (
              <div className="flex items-baseline justify-end gap-1">
                <span className={`text-xl sm:text-2xl font-medium tracking-tight tabular-nums ${
                  parseFloat(runwayMonths) >= 6 ? 'text-sky-400' : parseFloat(runwayMonths) >= 3 ? 'text-amber-400' : 'text-neutral-200'
                }`}>
                  {parseFloat(runwayMonths) > 99 ? '99+' : runwayMonths}
                </span>
                <span className="text-xs font-normal text-neutral-300">
                  {language === 'ko' ? '개월' : language === 'ja' ? 'ヶ月' : 'mo'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. AI Executive Diagnosis Card */}
      <div className="w-full rounded-2xl border border-white/10 bg-[var(--surface-panel)]/95 backdrop-blur-2xl p-5 sm:p-6 text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]">
        <div className="space-y-3">
          {/* Unboxed typographic status */}
          <div className="flex items-center gap-2 text-xs">
            <span className={`text-xs font-semibold ${
              integratedDiagnosis.status === 'EXCELLENT'
                ? 'text-sky-400'
                : integratedDiagnosis.status === 'HEALTHY'
                ? 'text-blue-400'
                : integratedDiagnosis.status === 'MODERATE'
                ? 'text-neutral-200'
                : 'text-amber-400'
            }`}>
              {integratedDiagnosis.statusLabel}
            </span>
            <span className="opacity-40">·</span>
            <span className="font-normal text-neutral-300">
              {t('ai_diagnosis')}
            </span>
            <span className="opacity-40">·</span>
            <span className="font-normal text-neutral-300 tabular-nums">
              {format(selectedMonth, language === 'ko' ? 'yyyy년 M월' : language === 'ja' ? 'yyyy年M月' : 'MMM yyyy')}
            </span>
          </div>

          {/* Executive Diagnosis Title */}
          <h2 className="text-base sm:text-lg font-semibold tracking-tight text-white">
            {integratedDiagnosis.title}
          </h2>

          {/* Executive Summary */}
          <div className="text-xs sm:text-sm font-normal leading-relaxed text-neutral-200">
            {integratedDiagnosis.summary}
          </div>

          {/* Recommendation Footer */}
          {integratedDiagnosis.recommendation && (
            <div className="pt-3.5 border-t border-white/[0.08] text-xs font-normal leading-relaxed flex flex-col gap-1.5">
              <span className="font-medium text-sky-400 text-xs tracking-tight">
                {t('action_guide')}
              </span>
              <p className="text-neutral-300 text-xs sm:text-sm font-normal leading-relaxed">
                {integratedDiagnosis.recommendation}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 4. Spending Category Breakdown (Full-width clean horizontal bars) */}
      <div className="w-full rounded-2xl border border-white/10 bg-[var(--surface-panel)]/95 backdrop-blur-2xl p-5 sm:p-6 text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white">
              {t('category_analysis')}
            </h2>
            <p className="text-xs font-normal text-neutral-300 mt-0.5">
              {format(selectedMonth, language === 'ko' ? 'yyyy년 M월' : language === 'ja' ? 'yyyy年M月' : 'MMM yyyy')} {language === 'ko' ? '총 지출' : language === 'ja' ? '総支出' : 'Total spending'}: <span className="font-medium text-white tabular-nums">{formatMoney(monthExpense)}</span>
              {monthExpenseCount > 0 && (
                <span className="text-neutral-400 ml-1">
                  ({monthExpenseCount}{language === 'ko' ? '건' : language === 'ja' ? '件' : ' items'})
                </span>
              )}
            </p>
          </div>
          {selectedCategory && (
            <button
              type="button"
              onClick={() => setSelectedCategory(null)}
              className="text-xs font-medium px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 transition-all cursor-pointer shadow-xs"
            >
              {getCategoryLabel(selectedCategory, undefined, language)} ×
            </button>
          )}
        </div>

        {/* Horizontal Category Ratio Bars with zero-data fallback */}
        <div className="space-y-3">
          {categoryBreakdownList.length === 0 ? (
            <div className="py-8 text-center text-xs font-normal text-neutral-300 flex flex-col items-center justify-center gap-1">
              <span className="text-white font-medium">
                {isKo ? '이 달의 지출 내역이 없습니다' : 'No spending this month'}
              </span>
              <span>
                {isKo
                  ? '선택된 기간에 기록된 지출 거래가 존재하지 않습니다.'
                  : 'No expense transactions were recorded for this period.'}
              </span>
            </div>
          ) : (
            categoryBreakdownList.map((item) => {
              const isSelected = selectedCategory === item.category;
              return (
                <div
                  key={item.category}
                  onClick={() => setSelectedCategory(isSelected ? null : item.category)}
                  className={`p-2.5 rounded-xl transition-all cursor-pointer ${
                    isSelected ? 'bg-sky-500/15 border border-sky-500/30 shadow-[0_0_12px_rgba(56,189,248,0.12)]' : 'border border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className={`font-medium ${isSelected ? 'text-sky-300' : 'text-white'}`}>{item.name}</span>
                      <span className="text-[11px] font-normal text-neutral-300">
                        ({isKo ? `${item.count}건` : `${item.count}`})
                      </span>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className={`font-medium ${isSelected ? 'text-sky-200' : 'text-white'} ${isStealth ? 'blur-sm select-none' : ''}`}>
                        {formatMoney(item.amount)}
                      </span>
                      <span className="text-xs font-mono font-medium text-neutral-200 min-w-[32px] text-right">
                        {item.percentage}%
                      </span>
                    </div>
                  </div>
                  {/* Flat hairline horizontal ratio bar */}
                  <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ 
                        width: `${Math.max(item.percentage, 2)}%`, 
                        backgroundColor: item.color 
                      }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 5. Daily Spending Trend Chart */}
      <div className="w-full rounded-2xl border border-white/10 bg-[var(--surface-panel)]/95 backdrop-blur-2xl p-5 sm:p-6 text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white flex items-center gap-2">
              <span>{isKo ? '일별 지출 추이' : 'Daily Spending Trend'}</span>
              {selectedCategory && (
                <span className="text-[11px] font-medium text-sky-400 bg-sky-500/15 px-2 py-0.5 rounded-full border border-sky-500/25">
                  {getCategoryLabel(selectedCategory, undefined, language)} {isKo ? '포커스' : 'Focus'}
                </span>
              )}
            </h2>
            <p className="text-xs font-normal text-neutral-300 mt-0.5">
              {format(selectedMonth, isKo ? 'yyyy년 M월' : 'MMM yyyy')} · {selectedCategory ? `${getCategoryLabel(selectedCategory, undefined, language)} ` : ''}{isKo ? '일평균' : 'Daily avg'}{' '}
              <span className="text-white font-medium tabular-nums">{formatMoney(dailyAverage)}</span>
            </p>
          </div>
          {highestSpendingDay.amount > 0 && (
            <div className="text-xs font-normal text-neutral-300">
              {isKo ? '최고 지출일:' : 'Peak day:'}{' '}
              <span className="text-white font-medium tabular-nums">
                {isKo ? `${highestSpendingDay.day}일` : `Day ${highestSpendingDay.day}`} ({formatMoney(highestSpendingDay.amount)})
              </span>
            </div>
          )}
        </div>

        {!hasDailyData ? (
          <div className="w-full h-52 min-h-[200px] flex flex-col items-center justify-center text-center text-neutral-300 text-xs font-normal space-y-1">
            <span className="text-white font-medium">
              {isKo ? '일별 지출 데이터 없음' : 'No daily spending data'}
            </span>
            <span>
              {isKo
                ? '선택하신 기간 동안 발생한 지출 내역이 없습니다.'
                : 'No expenses were recorded during the selected month.'}
            </span>
          </div>
        ) : (
          <div className="w-full h-52 min-h-[200px] pt-2">
            <ResponsiveContainer width="100%" height="100%" minHeight={200}>
              <AreaChart
                data={dailySpendingChartData}
                margin={{ top: 12, right: 12, left: -16, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="dailySpendingCurveGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="day"
                  stroke="#94a3b8"
                  fontSize={10}
                  tickLine={false}
                  axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                  tickFormatter={(v) => (isKo ? `${v}일` : `${v}`)}
                  interval={Math.max(1, Math.floor(dailySpendingChartData.length / 8))}
                />
                <YAxis
                  stroke="#94a3b8"
                  fontSize={9}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => {
                    if (v >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
                    if (isKo && v >= 10000) return `${Math.round(v / 10000)}만`;
                    if (!isKo && v >= 1000) return `${Math.round(v / 1000)}k`;
                    return `${v}`;
                  }}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload;
                      return (
                        <div className="p-2.5 rounded-xl border border-white/15 bg-[#090A0D]/95 text-xs shadow-xl backdrop-blur-2xl text-white">
                          <div className="font-medium text-neutral-200 border-b border-white/[0.08] pb-1 mb-1">
                            {data.dateLabel} {data.isToday ? (isKo ? '(오늘)' : '(Today)') : ''}
                          </div>
                          <div className="flex items-center justify-between gap-3 text-sky-400 font-medium tabular-nums">
                            <span>{isKo ? '지출:' : 'Spending:'}</span>
                            <span className={isStealth ? 'blur-xs select-none' : ''}>
                              {formatMoney(data.amount)}
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-300 mt-0.5">
                            {isKo ? `결제 건수: ${data.count}건` : `Transactions: ${data.count}`}
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                {dailyAverage > 0 && (
                  <ReferenceLine 
                    y={dailyAverage} 
                    stroke="#94a3b8" 
                    strokeDasharray="3 3" 
                    strokeOpacity={0.6} 
                  />
                )}
                <Area
                  type="monotone"
                  dataKey="amount"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  fill="url(#dailySpendingCurveGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* 6. Predictive Cashflow & Runway Chart */}
      <div className="w-full rounded-2xl border border-white/10 bg-[var(--surface-panel)]/95 backdrop-blur-2xl p-5 sm:p-6 text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white">
              {isKo ? '월간 현금흐름 궤적 & 유동성 예측' : 'Monthly Cashflow & Liquidity Forecast'}
            </h2>
            <p className="text-xs font-normal text-neutral-300 mt-0.5">
              {isKo
                ? '자율 지출 궤적 분석 및 월말 잔액 시뮬레이션'
                : 'Cumulative cashflow pace and projected month-end balance'}
            </p>
          </div>
          <div className="flex items-center gap-3 text-[10px] text-neutral-300 font-medium">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-sky-400 inline-block" />
              <span>{isKo ? '실제 실적' : 'Actual'}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-sky-400 border-b border-dashed border-sky-400 inline-block" />
              <span>{isKo ? '월말 예측선' : 'Projected'}</span>
            </span>
          </div>
        </div>

        {/* 3-Metric KPI Row */}
        <div className="grid grid-cols-3 gap-2 py-2 border-y border-white/[0.06]">
          <div>
            <span className="text-[11px] font-normal text-neutral-300 block truncate">
              {isKo ? '현재 누적' : 'Current Cumulative'}
            </span>
            <span className={`text-sm sm:text-base font-semibold tracking-tight tabular-nums mt-0.5 block truncate ${
              forecast.currentBalance >= 0 ? 'text-white' : 'text-amber-400'
            } ${isStealth ? 'blur-sm select-none' : ''}`}>
              {formatMoney(forecast.currentBalance)}
            </span>
          </div>
          <div>
            <span className="text-[11px] font-normal text-neutral-300 block truncate">
              {isKo ? '월말 예상 잔액' : 'Projected Month-End'}
            </span>
            <span className={`text-sm sm:text-base font-semibold tracking-tight tabular-nums mt-0.5 block truncate ${
              forecast.projectedMonthEndBalance >= 0 ? 'text-sky-400' : 'text-amber-400'
            } ${isStealth ? 'blur-sm select-none' : ''}`}>
              {formatMoney(forecast.projectedMonthEndBalance)}
            </span>
          </div>
          <div>
            <span className="text-[11px] font-normal text-neutral-300 block truncate">
              {isKo ? '예정 고정비' : 'Upcoming Fixed Bills'}
            </span>
            <span className={`text-sm sm:text-base font-semibold tracking-tight tabular-nums mt-0.5 block truncate text-amber-300 ${
              isStealth ? 'blur-sm select-none' : ''
            }`}>
              {formatMoney(forecast.totalUpcomingSubscriptions)}
            </span>
          </div>
        </div>

        {/* Area Chart with fallback */}
        {!forecast.dataPoints || forecast.dataPoints.length === 0 ? (
          <div className="w-full h-52 min-h-[200px] flex flex-col items-center justify-center text-center text-neutral-300 text-xs font-normal space-y-1">
            <span className="text-white font-medium">
              {isKo ? '예측 데이터 없음' : 'No forecast data yet'}
            </span>
            <span>
              {isKo
                ? '현금흐름 궤적을 예측할 수 있는 거래 데이터가 아직 충분하지 않습니다.'
                : 'Record more transactions this month to generate a cashflow projection.'}
            </span>
          </div>
        ) : (
          <div className="w-full h-52 min-h-[200px] pt-3">
            <ResponsiveContainer width="100%" height="100%" minHeight={200}>
              <ComposedChart 
                data={forecast.dataPoints} 
                margin={{ top: 10, right: 10, left: -15, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="forecastActualAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" vertical={false} />
                <XAxis 
                  dataKey="day" 
                  tickLine={false} 
                  stroke="#64748b" 
                  fontSize={10} 
                  tickFormatter={(v) => (isKo ? `${v}일` : `${v}`)} 
                />
                <YAxis 
                  tickLine={false} 
                  stroke="#64748b" 
                  fontSize={9} 
                  tickFormatter={(v) => {
                    if (isKo) return `${Math.round(v / 10000)}만`;
                    if (Math.abs(v) >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
                    if (Math.abs(v) >= 1000) return `${Math.round(v / 1000)}k`;
                    return `${v}`;
                  }} 
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload;
                      return (
                        <div className="p-2.5 rounded-xl border border-white/[0.08] bg-[#08090D]/95 text-xs shadow-xl backdrop-blur-2xl text-white">
                          <div className="font-medium border-b border-white/[0.06] pb-1 mb-1">
                            {isKo ? `${data.day}일` : `Day ${data.day}`}{' '}
                            {data.isPast
                              ? (isKo ? '(실제 실적)' : '(Actual)')
                              : data.isToday
                              ? (isKo ? '(오늘)' : '(Today)')
                              : (isKo ? '(예측)' : '(Projected)')}
                          </div>
                          {data.actualBalance !== undefined ? (
                            <div className="text-sky-400 font-normal tabular-nums">
                              {isKo ? '실제 누적:' : 'Actual:'} {formatMoney(data.actualBalance)}
                            </div>
                          ) : (
                            <div className="text-blue-400 font-normal tabular-nums">
                              {isKo ? '예상 누적:' : 'Projected:'} {formatMoney(data.projectedBalance)}
                            </div>
                          )}
                          {data.upcomingSubscriptionSum > 0 && (
                            <div className="text-amber-400 text-[10px] mt-0.5 font-light tabular-nums">
                              {isKo ? '고정비 결제:' : 'Fixed bills:'} {formatMoney(data.upcomingSubscriptionSum)}
                            </div>
                          )}
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <ReferenceLine y={0} stroke="#a3a3a3" strokeDasharray="3 3" opacity={0.3} />
                <Area 
                  type="monotone" 
                  dataKey="actualBalance" 
                  stroke="#38bdf8" 
                  strokeWidth={2} 
                  fill="url(#forecastActualAreaGrad)" 
                  connectNulls={false} 
                />
                <Line 
                  type="monotone" 
                  dataKey="projectedBalance" 
                  stroke="#38bdf8" 
                  strokeWidth={2} 
                  strokeDasharray="4 4" 
                  dot={false} 
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};

export default InsightsSection;
