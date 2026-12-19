import type { AssetAccount, DebtItem, LedgerSpace, Transaction } from '../types';

export const DEFAULT_SPACE: LedgerSpace = {
  id: 'default',
  name: '일상 장부',
  currency: 'KRW',
  createdAt: new Date().toISOString(),
};

export const SAMPLE_DEBT_ITEMS: DebtItem[] = [
  {
    id: 'debt-kakao-loan',
    name: '카카오뱅크 직장인 신용대출',
    type: 'LOAN_PAYABLE',
    counterpartyOrBank: '카카오뱅크',
    originalPrincipal: 30000000,
    remainingPrincipal: 24500000,
    currency: 'KRW',
    interestRateAnnual: 4.8,
    monthlyPaymentDay: 25,
    monthlyEstimatedPayment: 1000000,
    startDate: '2025-01-25',
    dueDate: '2028-01-25',
    notes: '원리금 균등 분할 상환',
    lastUpdated: new Date().toISOString(),
    isActive: true,
  },
  {
    id: 'debt-minsu-receivable',
    name: '김민수 빌려준 돈',
    type: 'LOAN_RECEIVABLE',
    counterpartyOrBank: '김민수',
    originalPrincipal: 300000,
    remainingPrincipal: 200000,
    currency: 'KRW',
    notes: '여행 경비 대납 정산 잔액',
    lastUpdated: new Date().toISOString(),
    isActive: true,
  }
];

export const SAMPLE_ASSET_ACCOUNTS: AssetAccount[] = [
  {
    id: 'account-toss-sec',
    institution: '토스증권',
    accountName: '토스 해외/국내 종합주식',
    assetType: 'BROKERAGE',
    currentBalance: 12500000,
    currency: 'KRW',
    lastUpdated: new Date().toISOString(),
    accountNumberMasked: '토스 ***-***-1234',
    note: 'S&P 500 ETF, 테크주 포트폴리오'
  },
  {
    id: 'account-kakao-sec',
    institution: '카카오페이증권',
    accountName: '카카오 국내 배당 ISA',
    assetType: 'BROKERAGE',
    currentBalance: 4800000,
    currency: 'KRW',
    lastUpdated: new Date().toISOString(),
    accountNumberMasked: '카카오증권 ***-**-5678',
    note: '국내 고배당주 및 미국 배당다우존스'
  },
  {
    id: 'account-kakaobank',
    institution: '카카오뱅크',
    accountName: '주거래 급여/생활비 통장',
    assetType: 'BANK',
    currentBalance: 3200000,
    currency: 'KRW',
    lastUpdated: new Date().toISOString(),
    accountNumberMasked: '카카오뱅크 3333-**-****',
    note: '급여 및 자동이체 계좌'
  },
  {
    id: 'account-upbit-crypto',
    institution: '업비트',
    accountName: '가상자산 포트폴리오',
    assetType: 'CRYPTO',
    currentBalance: 2150000,
    currency: 'KRW',
    lastUpdated: new Date().toISOString(),
    note: '비트코인, 이더리움 적립식'
  },
  {
    id: 'account-cash',
    institution: '현금/비상금',
    accountName: '자택 비상금 금고',
    assetType: 'CASH',
    currentBalance: 500000,
    currency: 'KRW',
    lastUpdated: new Date().toISOString(),
    note: '비상용 현금'
  }
];

// Backwards compatibility aliases
export const INITIAL_DEBT_ITEMS = SAMPLE_DEBT_ITEMS;
export const INITIAL_ASSET_ACCOUNTS = SAMPLE_ASSET_ACCOUNTS;

/**
 * Rich realistic sample transactions for previewing charts and analytics
 */
export function generateSampleTransactions(): Transaction[] {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  const getDate = (day: number, hour: number = 12): string => {
    return new Date(year, month, Math.min(day, 28), hour, 30).toISOString();
  };

  return [
    {
      id: 'tx-sample-salary',
      type: 'INCOME',
      amount: 3600000,
      currency: 'KRW',
      category: 'Fixed',
      subCategory: 'Salary',
      description: '주거래 급여 입금',
      date: getDate(5, 9),
      paymentMethod: '통장'
    },
    {
      id: 'tx-sample-dining-1',
      type: 'EXPENSE',
      amount: 48000,
      currency: 'KRW',
      category: 'Food',
      subCategory: 'Dining',
      description: '파스타 & 피자 외식',
      date: getDate(6, 19),
      paymentMethod: '현대카드'
    },
    {
      id: 'tx-sample-starbucks',
      type: 'EXPENSE',
      amount: 5500,
      currency: 'KRW',
      category: 'Food',
      subCategory: 'Coffee',
      description: '스타벅스 아메리카노',
      date: getDate(7, 14),
      paymentMethod: '토스카드'
    },
    {
      id: 'tx-sample-groceries',
      type: 'EXPENSE',
      amount: 67200,
      currency: 'KRW',
      category: 'Living',
      subCategory: 'Groceries',
      description: '이마트 주말 장보기',
      date: getDate(10, 16),
      paymentMethod: '현대카드'
    },
    {
      id: 'tx-sample-sub-netflix',
      type: 'EXPENSE',
      amount: 17000,
      currency: 'KRW',
      category: 'Fixed',
      subCategory: '구독',
      description: '넷플릭스 프리미엄 월정액',
      date: getDate(12, 10),
      paymentMethod: '신용카드'
    },
    {
      id: 'tx-sample-transit',
      type: 'EXPENSE',
      amount: 14500,
      currency: 'KRW',
      category: 'Living',
      subCategory: 'Transit',
      description: '카카오택시 심야 귀가',
      date: getDate(14, 23),
      paymentMethod: '카카오페이'
    },
    {
      id: 'tx-sample-shopping',
      type: 'EXPENSE',
      amount: 32000,
      currency: 'KRW',
      category: 'Culture',
      subCategory: 'Shopping',
      description: '교보문고 재테크 서적',
      date: getDate(16, 15),
      paymentMethod: '체크카드'
    },
    {
      id: 'tx-sample-dutch-settle',
      type: 'SETTLEMENT',
      amount: 24000,
      currency: 'KRW',
      category: 'Fixed',
      subCategory: '더치페이',
      description: '주말 저녁 모임 정산 입금',
      date: getDate(18, 20),
      paymentMethod: '카카오뱅크',
      originalTotal: 48000,
      isInternalTransfer: true
    },
    {
      id: 'tx-sample-invest-transfer',
      type: 'TRANSFER',
      amount: 500000,
      currency: 'KRW',
      category: 'Fixed',
      subCategory: '자산이체',
      description: '카카오뱅크 ➔ 토스증권 주식 예수금 이체',
      date: getDate(20, 11),
      paymentMethod: '계좌이체',
      isInternalTransfer: true
    },
    {
      id: 'tx-sample-loan-interest',
      type: 'EXPENSE',
      amount: 98000,
      currency: 'KRW',
      category: 'Fixed',
      subCategory: '대출이자',
      description: '카카오뱅크 신용대출 정기 이자',
      date: getDate(25, 9),
      paymentMethod: '카카오뱅크'
    }
  ];
}
