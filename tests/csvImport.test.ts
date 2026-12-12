import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction, VaultSnapshotV3 } from '../src/types';
import {
  buildImportPreview,
  decodeCsvBuffer,
  detectHeaderAndRows,
  parseDelimitedText,
  suggestColumnMapping,
} from '../src/parser/csvImport';
import { mergeVaultSnapshots } from '../src/storage/vaultSnapshot';
import { decryptBackupData, encryptBackupData } from '../src/security/cryptoBackup';

const options = {
  targetAccountId: 'account-1',
  spaceId: 'default',
  defaultCurrency: 'KRW',
  importBatchId: 'batch-1',
  existingTransactions: [] as Transaction[],
};

async function preview(text: string, overrides: Partial<typeof options> = {}) {
  const { headers, rows } = detectHeaderAndRows(parseDelimitedText(text));
  return buildImportPreview({ ...options, ...overrides, rows, mapping: suggestColumnMapping(headers) });
}

function transaction(row: Awaited<ReturnType<typeof preview>>[number], id: string): Transaction {
  if (!row.transaction) throw new Error(row.error);
  return { ...row.transaction, id };
}

describe('offline delimited imports', () => {
  it('decodes UTF-8 BOM and legacy EUC-KR', () => {
    const utf8 = new TextEncoder().encode('\uFEFF날짜,금액');
    expect(decodeCsvBuffer(new Uint8Array(utf8).buffer)).toBe('날짜,금액');
    const eucKr = new Uint8Array([0xb3, 0xaf, 0xc2, 0xa5, 0x2c, 0xb1, 0xdd, 0xbe, 0xd7]);
    expect(decodeCsvBuffer(eucKr.buffer)).toBe('날짜,금액');
  });

  it('parses quoted delimiters, escaped quotes, line breaks and TSV', () => {
    expect(parseDelimitedText('Date,Description,Amount\r\n2026-01-02,"Cafe, ""Blue""\r\nSeoul",-12\r\n')).toEqual([
      ['Date', 'Description', 'Amount'],
      ['2026-01-02', 'Cafe, "Blue"\r\nSeoul', '-12'],
    ]);
    expect(parseDelimitedText('Date\tDescription\tAmount\n2026/01/02\tCoffee, tea\t-5')).toEqual([
      ['Date', 'Description', 'Amount'], ['2026/01/02', 'Coffee, tea', '-5'],
    ]);
    expect(parseDelimitedText('Date;Description;Amount\n2026-01-02;Cafe;-5')[1]).toEqual(['2026-01-02', 'Cafe', '-5']);
    expect(() => parseDelimitedText('Date,Description,Amount\n2026-01-02,"broken')).toThrow();
  });

  it('finds a Korean header after preamble and parses split outflow/inflow', async () => {
    const text = [
      '계좌번호,123456',
      '조회일,2026-01-31',
      '은행,테스트',
      '요약,2건',
      '거래일시,거래내용,출금,입금',
      '2026.01.02,커피,"12,000",',
      '2026/01/03,급여,,"2,000,000"',
    ].join('\n');
    const parsed = detectHeaderAndRows(parseDelimitedText(text));
    expect(parsed.headerIndex).toBe(4);
    const rows = await preview(text);
    expect(rows).toHaveLength(2);
    expect(rows[0].transaction).toMatchObject({ date: '2026-01-02', type: 'EXPENSE', amount: 12000, category: 'Food' });
    expect(rows[1].transaction).toMatchObject({ date: '2026-01-03', type: 'INCOME', amount: 2000000 });
  });

  it('handles signed international amounts, timestamps, categories and sanitization', async () => {
    const rows = await preview([
      'Date,Description,Amount,Currency,Category',
      '01/02/2026,"Cafe 010-1234-5678","($1,200.50)",USD,Food',
      '2026-01-03T15:40:00Z,Salary,+$2500,USD,Income',
      '2026-02-30,Invalid,-10,USD,Food',
      '2026-01-04,Invalid,not money,USD,Food',
      '2026-01-05,Invalid,1-2,USD,Food',
    ].join('\n'));
    expect(rows[0].transaction).toMatchObject({ date: '2026-01-02', amount: 1200.5, type: 'EXPENSE', currency: 'USD', category: 'Food' });
    expect(rows[0].transaction?.description).not.toContain('010-1234-5678');
    expect(rows[1].transaction).toMatchObject({ date: '2026-01-03', amount: 2500, type: 'INCOME' });
    expect(rows[2].error).toBeTruthy();
    expect(rows[3].error).toBeTruthy();
    expect(rows[4].error).toBeTruthy();
  });

  it('distinguishes repeated purchases and detects reimports only in the target account and space', async () => {
    const text = 'Date,Description,Amount\n2026-01-02,Coffee,-5\n2026-01-02,Coffee,-5\n2026-01-03,Tea,-3';
    const first = await preview(text);
    const existing = first.map((row, i) => transaction(row, `id-${i}`));
    expect(new Set(existing.map(t => t.importHash)).size).toBe(3);
    expect(first.map(row => row.isDuplicate)).toEqual([false, false, false]);
    expect((await preview(text, { existingTransactions: existing })).map(row => row.isDuplicate)).toEqual([true, true, true]);
    expect((await preview(text, { existingTransactions: existing, targetAccountId: 'other' })).map(row => row.isDuplicate)).toEqual([false, false, false]);
    expect((await preview(text, { existingTransactions: existing, spaceId: 'other' })).map(row => row.isDuplicate)).toEqual([false, false, false]);
    expect((await preview('Date,Description,Amount\n2026-01-03,Tea,-3', { existingTransactions: existing }))[0].isDuplicate).toBe(true);
  });

  it('reports invalid split amounts instead of silently importing them', async () => {
    const rows = await preview('Date,Description,Debit,Credit\n2026-01-01,Cafe,10,20\n2026-01-02,Cafe,broken,20');
    expect(rows.every(row => !!row.error)).toBe(true);
  });
});

describe('batch persistence and snapshot merge', () => {
  let db: typeof import('../src/storage/db');

  beforeAll(async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, String(value)),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: Object.assign(globalThis, { addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }),
    });
    db = await import('../src/storage/db');
  });

  beforeEach(async () => {
    await db.replaceAllTransactions([]);
  });

  it('inserts atomically and rolls back only the selected batch', async () => {
    const rows = await preview('Date,Description,Amount\n2026-01-02,Coffee,-5\n2026-01-03,Tea,-3');
    const first = transaction(rows[0], 'one');
    const second = transaction(rows[1], 'two');
    const other = { ...second, id: 'other', importBatchId: 'batch-2' };
    const legacy = { ...second, id: 'legacy', importBatchId: undefined, importHash: undefined };
    await db.addTransactionsBatch([first, other, legacy]);
    await expect(db.addTransactionsBatch([{ ...second, id: 'new' }, first])).rejects.toThrow();
    expect((await db.getAllTransactions()).map(t => t.id).sort()).toEqual(['legacy', 'one', 'other']);
    await db.addTransactionsBatch([second]);
    expect(await db.deleteTransactionsByBatchId('batch-1')).toBe(2);
    expect((await db.getAllTransactions()).map(t => t.id).sort()).toEqual(['legacy', 'other']);
    expect(await db.deleteTransactionsByBatchId('batch-1')).toBe(0);
    await expect(db.deleteTransactionsByBatchId('')).rejects.toThrow();
  });

  it('preserves import metadata and distinct repeated purchases in Smart Merge', async () => {
    const rows = await preview('Date,Description,Amount\n2026-01-02,Coffee,-5\n2026-01-02,Coffee,-5');
    const one = { ...transaction(rows[0], 'one'), updatedAt: 100, deletedAt: null };
    const two = { ...transaction(rows[1], 'two'), updatedAt: 200 };
    const snapshot: VaultSnapshotV3 = {
      version: '3.0', format: 'vibe-backup-v3', createdAt: '2026-01-01T00:00:00Z',
      transactions: [one], assetAccounts: [], debts: [], spaces: [], subscriptions: [], assets: [],
      activeCurrencies: ['KRW'], categoryBudgets: {}, cardReconcileOffsets: {},
    };
    const incoming = {
      ...snapshot,
      transactions: [{ ...one, updatedAt: 300, importHash: undefined, importBatchId: undefined, deletedAt: undefined }, two],
    };
    const merged = mergeVaultSnapshots(snapshot, incoming).snapshot.transactions;
    expect(merged).toHaveLength(2);
    expect(merged.find(t => t.id === 'one')).toMatchObject({
      importHash: one.importHash, importBatchId: 'batch-1', updatedAt: 300, deletedAt: null,
    });
    expect(mergeVaultSnapshots({ ...snapshot, transactions: merged }, { ...snapshot, transactions: [{ ...two, id: 'copy' }] }).snapshot.transactions).toHaveLength(2);
    const stale = mergeVaultSnapshots(
      { ...snapshot, transactions: [{ ...one, updatedAt: '2026-01-02T00:00:00Z', importHash: undefined, importBatchId: undefined }] },
      { ...snapshot, transactions: [one] },
    ).snapshot.transactions[0];
    expect(stale).toMatchObject({ updatedAt: '2026-01-02T00:00:00Z', importHash: one.importHash, importBatchId: 'batch-1' });

    const encrypted = await encryptBackupData({ ...snapshot, transactions: merged }, 'test passphrase');
    const restored = await decryptBackupData(encrypted, 'test passphrase');
    expect(restored.transactions).toEqual(merged);
  });

  it('imports and dedupes without a target account', async () => {
    const csv = 'Date,Description,Amount\n2026-03-01,Cafe,-4.50';
    const first = await preview(csv, { targetAccountId: '' });
    expect(first[0].transaction?.targetAccountId).toBeUndefined();
    const again = await preview(csv, {
      targetAccountId: '',
      existingTransactions: [transaction(first[0], 'x')],
    });
    expect(again[0].isDuplicate).toBe(true);
  });
});
