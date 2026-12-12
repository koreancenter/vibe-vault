import React from 'react';
import { Check, X, ArrowRight, Compass } from 'lucide-react';
import {
  OnboardingProgress,
  getQuickTryInsightQuery, getQuickTryPrompts,
} from '../onboardingGuide';
import { useI18n } from '../i18n';

interface OnboardingGuideStripProps {
  progress: OnboardingProgress;
  isGuestMode: boolean;
  onTryTransaction: (promptText: string) => void;
  onAddAccount: () => void;
  onLoadSampleData: () => void;
  onTryInsightQuery: (queryText: string) => void;
  onOpenWelcome: () => void;
  onDismissChecklist: () => void;
}

const ACTION_BTN = 'h-8 px-3 rounded-lg border border-white/[0.16] bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-medium text-white transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95';

export const OnboardingGuideStrip: React.FC<OnboardingGuideStripProps> = ({
  progress, isGuestMode,
  onTryTransaction, onAddAccount, onLoadSampleData, onTryInsightQuery,
  onOpenWelcome, onDismissChecklist,
}) => {
  const { language } = useI18n();
  const isKo = language === 'ko';
  const tryPrompts = getQuickTryPrompts(language);
  const tryInsightQuery = getQuickTryInsightQuery(language);

  if (progress.shouldShowChecklist) {
    const hint = isGuestMode
      ? (isKo ? '게스트 모드 체험 중 · 아래 3단계로 핵심 흐름을 바로 확인하세요.' : 'Guest Mode · Try the 3 steps below to explore the workflow.')
      : (isKo ? '거래(현금흐름)와 계좌(순자산)는 분리 집계됩니다. 아래 순서로 시작하세요.' : 'Cashflow and net worth are tracked separately. Start with these 3 steps.');

    const stepCopy = {
      first_transaction: isKo ? '첫 지출·수입 한 줄 기록하기' : 'Log your first expense or income',
      first_account: isKo ? '첫 자산 계좌 등록하기' : 'Add your first asset account',
      first_insight_query: isKo ? '지출 흐름에 대해 질문하기' : 'Ask about your spending',
    } as const;

    return (
      <section
        id="onboarding-quickstart-card"
        aria-label={isKo ? '시작 체크리스트' : 'Quick Start Checklist'}
        className="mb-4 border border-white/10 bg-[#090A0D] text-white overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-white/10 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs">
              <Compass size={14} className="shrink-0 text-neutral-400" />
              <h2 className="font-semibold text-white tracking-tight">{isKo ? '시작 체크리스트' : 'Quick Start'}</h2>
              <span className="font-mono text-[11px] text-neutral-300 tabular-nums">
                {progress.completedCount}/{progress.totalCount}
              </span>
            </div>
            <p className="mt-1 text-xs text-neutral-200 leading-relaxed">{hint}</p>
          </div>

          <div className="flex items-center gap-1 shrink-0 -mr-1">
            <button type="button" onClick={onOpenWelcome} className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer whitespace-nowrap">
              {isKo ? '안내' : 'About'}
            </button>
            <button type="button" onClick={onDismissChecklist} aria-label={isKo ? '체크리스트 닫기' : 'Dismiss checklist'} className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer">
              <X size={14} />
            </button>
          </div>
        </div>

        <ol className="divide-y divide-white/[0.08]">
          {progress.steps.map((step) => (
            <li key={step.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={`w-6 h-5 rounded-md flex items-center justify-center text-[11px] font-mono font-semibold tabular-nums shrink-0 border ${
                  step.completed ? 'border-white/10 text-neutral-400' : 'border-white/10 text-neutral-300'
                }`}>
                  {step.completed ? <Check size={12} aria-label={isKo ? '완료' : 'Done'} /> : step.indexLabel}
                </span>
                <p className={`text-xs font-medium ${step.completed ? 'text-neutral-400 line-through' : 'text-white'}`}>
                  {stepCopy[step.id]}
                </p>
              </div>

              {step.completed ? (
                <span className="text-[11px] text-neutral-400 font-medium shrink-0">{isKo ? '완료' : 'Done'}</span>
              ) : step.id === 'first_transaction' ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {tryPrompts.slice(0, 2).map((item) => (
                    <button key={item.label} type="button" onClick={() => onTryTransaction(item.text)} className={ACTION_BTN}>
                      <span>{item.label}</span>
                      <ArrowRight size={11} className="opacity-70" />
                    </button>
                  ))}
                </div>
              ) : step.id === 'first_account' ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" onClick={onLoadSampleData} className={ACTION_BTN}>
                    {isKo ? '샘플 체험' : 'Sample'}
                  </button>
                  <button type="button" onClick={onAddAccount} className={ACTION_BTN}>
                    {isKo ? '계좌 등록' : 'Add Account'}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => onTryInsightQuery(tryInsightQuery)} className={ACTION_BTN}>
                  {isKo ? '질문 해보기' : 'Try Query'}
                </button>
              )}
            </li>
          ))}
        </ol>
      </section>
    );
  }

  return null;
};
