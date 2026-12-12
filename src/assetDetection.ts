import type { SupportedCurrency } from './types';

export const INSTITUTION_CURRENCY_PATTERNS: Array<{
  currency: SupportedCurrency;
  pattern: RegExp;
  label: string;
}> = [
  {
    currency: 'IDR',
    pattern: /(bni|bca|mandiri|bri|cimb niaga|jenius|permata|gopay|ovo|dana)/i,
    label: '인도네시아 루피아 (IDR)',
  },
  {
    currency: 'USD',
    pattern: /(schwab|chase|boa|bank of america|robinhood|fidelity|wise|paypal)/i,
    label: '미국 달러 (USD)',
  },
  {
    currency: 'JPY',
    pattern: /(三菱UFJ|楽天カード)/i,
    label: '日本円 (JPY)',
  },
  {
    currency: 'KRW',
    pattern: /(국민|신한|우리|하나|농협|카카오|토스|케이뱅크|기업|우체국|현대|삼성)/i,
    label: '대한민국 원 (KRW)',
  },
];

export const ASSET_OVERDRAFT_NAME_PATTERN = /(?:마통|마이너스|한도대출)/i;
