import type { Transaction } from '../types';
import { anonymizeFinancialInput } from '../security/piiSanitizer';
import { cleanMerchantTitle } from '../security/merchantSanitizer';
import { inferCategoryAndMerchant } from './categoryAndPayer';
import { detectCurrency, extractExplicitDate } from './dateAndAmount';

export type ImportColumn = 'date' | 'description' | 'amount' | 'outflow' | 'inflow' | 'currency' | 'category';
export type ColumnMapping = Partial<Record<ImportColumn, number>>;

export interface ImportPreviewOptions {
  rows: string[][];
  mapping: ColumnMapping;
  targetAccountId?: string;
  spaceId: string;
  defaultCurrency: string;
  importBatchId: string;
  existingTransactions: Transaction[];
}

export type ImportPreviewRow =
  | { rowIndex: number; transaction: Omit<Transaction, 'id'>; isDuplicate: boolean; error?: never }
  | { rowIndex: number; error: string; transaction?: never; isDuplicate?: never };

export function decodeCsvBuffer(buffer: ArrayBuffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder('euc-kr').decode(buffer);
  }
  return text.replace(/^\uFEFF/, '');
}

const HEADER_RULES: Record<ImportColumn, RegExp> = {
  date: /^(?:거래일시|거래일자|거래일|일시|날짜|일자|date|transactiondate|posteddate|postingdate|取引日|取引日時|日付|年月日)$/,
  description: /^(?:거래내용|거래내역|적요|내용|가맹점|가맹점명|거래처|상호|상호명|메모|description|merchant|merchantname|memo|details|payee|narrative|摘要|内容|取引内容|加盟店)$/,
  amount: /^(?:거래금액|금액|amount|transactionamount|金額|取引金額)$/,
  outflow: /^(?:출금|출금액|출금금액|지출|지출액|지출금액|debit|debitamount|withdrawal|withdrawalamount|支出|出金|出金額|お支払金額)$/,
  inflow: /^(?:입금|입금액|입금금액|수입|수입액|수입금액|credit|creditamount|deposit|depositamount|收入|入金|入金額|お預り金額)$/,
  currency: /^(?:통화|통화코드|currency|currencycode|通貨|通貨コード)$/,
  category: /^(?:분류|카테고리|category|分類|カテゴリ)$/,
};

function normalizeHeader(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\s_\-()[\]（）:：]/g, '');
}

export function suggestColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  headers.forEach((header, index) => {
    const normalized = normalizeHeader(header);
    for (const column of Object.keys(HEADER_RULES) as ImportColumn[]) {
      if (mapping[column] === undefined && HEADER_RULES[column].test(normalized)) {
        mapping[column] = index;
        break;
      }
    }
  });
  return mapping;
}

function headerScore(row: string[]): number {
  const mapping = suggestColumnMapping(row);
  return Object.keys(mapping).length + (mapping.date !== undefined ? 2 : 0)
    + (mapping.description !== undefined ? 2 : 0)
    + (mapping.amount !== undefined || mapping.outflow !== undefined || mapping.inflow !== undefined ? 2 : 0);
}

function parseWithDelimiter(text: string, delimiter: string): string[][] {
  const grid: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;
  let fieldStarted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closedQuote = true; }
      } else {
        field += char;
      }
    } else if (char === delimiter || char === '\r' || char === '\n') {
      row.push(field);
      field = '';
      closedQuote = false;
      fieldStarted = false;
      if (char !== delimiter) {
        grid.push(row);
        row = [];
        if (char === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (char === '"' && !fieldStarted) {
      quoted = true;
      fieldStarted = true;
    } else {
      if (closedQuote || char === '"') throw new Error('Invalid quote in delimited text.');
      field += char;
      fieldStarted = true;
    }
  }
  if (quoted) throw new Error('Unclosed quoted field in delimited text.');
  if (row.length || fieldStarted || field) grid.push([...row, field]);
  return grid;
}

export function parseDelimitedText(text: string): string[][] {
  const candidates: { grid: string[][]; score: number }[] = [];
  for (const delimiter of [',', '\t', ';']) {
    try {
      const grid = parseWithDelimiter(text.replace(/^\uFEFF/, ''), delimiter);
      const widths = new Map<number, number>();
      for (const row of grid) if (row.length > 1) widths.set(row.length, (widths.get(row.length) || 0) + 1);
      let consistency = 0;
      let bestHeaderScore = 0;
      for (const [width, count] of widths) consistency = Math.max(consistency, width * count);
      for (const row of grid) bestHeaderScore = Math.max(bestHeaderScore, headerScore(row));
      const score = bestHeaderScore * 100 + consistency;
      candidates.push({ grid, score });
    } catch {
      // Other delimiters may make valid quoted fields look malformed.
    }
  }
  if (!candidates.length) throw new Error('Invalid delimited text.');
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].grid;
}

export function detectHeaderAndRows(grid: string[][]): { headers: string[]; rows: string[][]; headerIndex: number } {
  let headerIndex = -1;
  let bestScore = 0;
  grid.forEach((row, index) => {
    const mapping = suggestColumnMapping(row);
    const score = headerScore(row);
    if (mapping.date !== undefined && mapping.description !== undefined
      && (mapping.amount !== undefined || mapping.outflow !== undefined || mapping.inflow !== undefined)
      && score > bestScore) {
      headerIndex = index;
      bestScore = score;
    }
  });
  if (headerIndex < 0) throw new Error('Could not identify a transaction header row.');
  return { headers: grid[headerIndex], rows: grid.slice(headerIndex + 1), headerIndex };
}

function parseDate(value: string): string | null {
  const text = value.trim();
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*|T.*)?$/);
  const iso = us
    ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`
    : extractExplicitDate(text.replace(/^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})T/, '$1 '));
  if (!iso) return null;
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? iso : null;
}

function parseAmount(value: string): number | null {
  const text = value.trim();
  if (!text) return null;
  const parenthesized = /^\([^()]+\)$/.test(text);
  if (/[()]/.test(text) && !parenthesized) return null;
  const numeric = (parenthesized ? text.slice(1, -1) : text)
    .replace(/[$\u20ac£¥₩\s]/g, '')
    .replace(/(?:KRW|USD|EUR|JPY|GBP|CAD|AUD|CNY|SGD|HKD|THB|VND|CHF|TWD|IDR|원|엔|달러)/gi, '');
  if (!/^[+\-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(numeric)) return null;
  if (parenthesized && /^[+\-−]/.test(numeric)) return null;
  const negative = parenthesized || /^[-−]/.test(numeric);
  const amount = Number(numeric.replace(/[,+\-−]/g, ''));
  return Number.isFinite(amount) ? (negative ? -amount : amount) : null;
}

async function fingerprint(parts: (string | number)[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function buildImportPreview(options: ImportPreviewOptions): Promise<ImportPreviewRow[]> {
  const { mapping, rows, spaceId, defaultCurrency, importBatchId, existingTransactions } = options;
  const targetAccountId = options.targetAccountId?.trim() || '';
  if (!spaceId.trim() || !defaultCurrency.trim() || !importBatchId.trim()) {
    throw new Error('Space, default currency and import batch ID are required.');
  }
  if (mapping.date === undefined || mapping.description === undefined
    || (mapping.amount === undefined && mapping.outflow === undefined && mapping.inflow === undefined)) {
    throw new Error('Date, description and amount columns must be mapped.');
  }
  const existingHashes = new Set(existingTransactions
    .filter(t => (t.spaceId || 'default') === spaceId && (t.targetAccountId || '') === targetAccountId && t.importHash)
    .map(t => t.importHash));
  const occurrences = new Map<string, number>();
  const preview: ImportPreviewRow[] = [];
  const cell = (row: string[], column: ImportColumn) => mapping[column] === undefined ? '' : (row[mapping[column]!] || '').trim();
  for (const [rowIndex, row] of rows.entries()) {
    if (row.every(value => !value.trim())) continue;
    const date = parseDate(cell(row, 'date'));
    const rawDescription = cell(row, 'description');
    const amountText = cell(row, 'amount');
    const outText = cell(row, 'outflow');
    const inText = cell(row, 'inflow');
    const out = outText ? parseAmount(outText) : null;
    const incoming = inText ? parseAmount(inText) : null;
    const signedAmount = mapping.amount !== undefined && amountText
      ? parseAmount(amountText)
      : out !== null && out !== 0 && (!inText || incoming === 0)
        ? -Math.abs(out)
        : incoming !== null && incoming !== 0 && (!outText || out === 0) ? Math.abs(incoming) : null;
    if (!date || !rawDescription || signedAmount === null || signedAmount === 0
      || (outText && out === null) || (inText && incoming === null)) {
      preview.push({ rowIndex, error: 'Invalid date, description, or amount.' });
      continue;
    }
    const description = cleanMerchantTitle(anonymizeFinancialInput(rawDescription));
    const rawCurrency = cell(row, 'currency').toUpperCase();
    const amountCurrency = `${amountText} ${outText} ${inText}`;
    const currencyCode = amountCurrency.match(/\b(?:KRW|USD|EUR|JPY|GBP|CAD|AUD|CNY|SGD|HKD|THB|VND|CHF|TWD|IDR)\b/i)?.[0];
    if (rawCurrency && !/^(?:[A-Z]{3}|[$€£¥₩]|원|달러|엔)$/.test(rawCurrency)) {
      preview.push({ rowIndex, error: 'Invalid currency.' });
      continue;
    }
    const mappedCurrency = rawCurrency && (/^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : detectCurrency(rawCurrency));
    const currency = mappedCurrency || currencyCode?.toUpperCase() || (/[₩$€£¥]|(?:원|달러|엔)/i.test(amountCurrency)
      ? detectCurrency(amountCurrency) : defaultCurrency.toUpperCase());
    const category = anonymizeFinancialInput(cell(row, 'category')) || inferCategoryAndMerchant(description).category;
    const normalizedMerchant = anonymizeFinancialInput(rawDescription).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
    const base = JSON.stringify([date, signedAmount, normalizedMerchant, targetAccountId, spaceId, currency]);
    const occurrence = occurrences.get(base) || 0;
    occurrences.set(base, occurrence + 1);
    const importHash = await fingerprint([base, occurrence]);
    preview.push({
      rowIndex,
      transaction: {
        type: signedAmount < 0 ? 'EXPENSE' : 'INCOME',
        amount: Math.abs(signedAmount),
        currency,
        category,
        description,
        date,
        ...(targetAccountId ? { targetAccountId } : {}),
        spaceId,
        importBatchId,
        importHash,
      },
      isDuplicate: existingHashes.has(importHash),
    });
  }
  return preview;
}
