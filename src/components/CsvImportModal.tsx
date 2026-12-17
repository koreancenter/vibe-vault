import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, FileText, Undo2, Upload } from 'lucide-react';
import { BaseModal, Badge, Button, SectionHeader } from './ui';
import { useI18n } from '../i18n';
import type { AssetAccount, LedgerSpace, Transaction } from '../types';
import {
  addTransactionsBatch,
  deleteTransactionsByBatchId,
  getAllAssetAccounts,
  getAllTransactions,
} from '../storage/db';
import {
  buildImportPreview,
  decodeCsvBuffer,
  detectHeaderAndRows,
  parseDelimitedText,
  suggestColumnMapping,
  type ColumnMapping,
  type ImportPreviewRow,
} from '../parser/csvImport';
import { dateToIsoTimestamp } from '../parser/dateAndAmount';
import { generateSecureId } from '../identifiers';
import { SUPPORTED_CURRENCIES, getCategoryLabel, getCurrencySymbol } from '../utils';

const MAX_FILE_MB = 10;
const MAX_ROWS = 10000;
const PREVIEW_LIMIT = 200;
const ACCEPTED_EXTENSIONS = ['.csv', '.tsv', '.txt'];

type Step = 'input' | 'mapping' | 'done';
type InputTab = 'file' | 'paste';
type AmountMode = 'signed' | 'split';

interface CsvImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  spaces: LedgerSpace[];
  activeSpaceId: string;
  defaultCurrency: string;
  onImported?: (count: number, undone: boolean) => void;
}

const fieldClass =
  'w-full rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/30';
const labelClass = 'block text-[11px] text-gray-500 mb-1';

function formatTotals(totals: Map<string, number>): string {
  return Array.from(totals.entries())
    .map(([currency, value]) => {
      const digits = currency === 'KRW' || currency === 'JPY' ? 0 : 2;
      return `${getCurrencySymbol(currency)}${value.toLocaleString(undefined, {
        minimumFractionDigits: 0,
        maximumFractionDigits: digits,
      })}`;
    })
    .join(' · ');
}

export default function CsvImportModal({
  isOpen,
  onClose,
  spaces,
  activeSpaceId,
  defaultCurrency,
  onImported,
}: CsvImportModalProps) {
  const { t, language } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>('input');
  const [tab, setTab] = useState<InputTab>('file');
  const [pasteText, setPasteText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [amountMode, setAmountMode] = useState<AmountMode>('signed');

  const [spaceId, setSpaceId] = useState(activeSpaceId);
  const [accountId, setAccountId] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [accounts, setAccounts] = useState<AssetAccount[]>([]);
  const [existing, setExisting] = useState<Transaction[] | null>(null);

  const [preview, setPreview] = useState<ImportPreviewRow[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  const [batchId, setBatchId] = useState(() => generateSecureId('import'));
  const [importedCount, setImportedCount] = useState(0);
  const [undone, setUndone] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep('input');
    setTab('file');
    setPasteText('');
    setError(null);
    setNotice(null);
    setRows([]);
    setHeaders([]);
    setMapping({});
    setSpaceId(activeSpaceId);
    setAccountId('');
    setCurrency(defaultCurrency);
    setExisting(null);
    setPreview(null);
    setSelected(new Set());
    setBusy(false);
    setImportedCount(0);
    setUndone(false);
    setBatchId(generateSecureId('import'));
    // Reset only when the modal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const loadText = useCallback(
    async (text: string) => {
      setError(null);
      let grid: string[][];
      try {
        grid = parseDelimitedText(text);
      } catch {
        setError(t('csv_import_error_parse'));
        return;
      }
      if (grid.length < 2) {
        setError(t('csv_import_error_empty'));
        return;
      }

      let detected: { headers: string[]; rows: string[][] };
      let fallback = false;
      try {
        detected = detectHeaderAndRows(grid);
      } catch {
        detected = { headers: grid[0], rows: grid.slice(1) };
        fallback = true;
      }
      if (detected.rows.length === 0) {
        setError(t('csv_import_error_empty'));
        return;
      }
      if (detected.rows.length > MAX_ROWS) {
        setError(t('csv_import_error_rows', { max: MAX_ROWS.toLocaleString() }));
        return;
      }

      const suggested = suggestColumnMapping(detected.headers);
      setHeaders(detected.headers);
      setRows(detected.rows);
      setMapping(suggested);
      setAmountMode(
        suggested.amount === undefined && (suggested.outflow !== undefined || suggested.inflow !== undefined)
          ? 'split'
          : 'signed'
      );
      setNotice(fallback ? t('csv_import_header_fallback') : null);
      setPreview(null);
      setStep('mapping');

      try {
        const [accountList, transactions] = await Promise.all([getAllAssetAccounts(), getAllTransactions()]);
        setAccounts(accountList);
        setExisting(transactions);
      } catch {
        setAccounts([]);
        setExisting([]);
      }
    },
    [t]
  );

  const handleFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setError(null);
      const lower = file.name.toLowerCase();
      if (!ACCEPTED_EXTENSIONS.some(ext => lower.endsWith(ext))) {
        setError(t('csv_import_error_type'));
        return;
      }
      if (file.size > MAX_FILE_MB * 1024 * 1024) {
        setError(t('csv_import_error_size', { size: MAX_FILE_MB }));
        return;
      }
      try {
        await loadText(decodeCsvBuffer(await file.arrayBuffer()));
      } catch {
        setError(t('csv_import_error_read'));
      }
    },
    [loadText, t]
  );

  const mappingReady =
    mapping.date !== undefined &&
    mapping.description !== undefined &&
    (amountMode === 'signed'
      ? mapping.amount !== undefined
      : mapping.outflow !== undefined || mapping.inflow !== undefined);

  useEffect(() => {
    if (step !== 'mapping' || !mappingReady || existing === null) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    const effective: ColumnMapping = { ...mapping };
    if (amountMode === 'signed') {
      delete effective.outflow;
      delete effective.inflow;
    } else {
      delete effective.amount;
    }
    buildImportPreview({
      rows,
      mapping: effective,
      targetAccountId: accountId,
      spaceId,
      defaultCurrency: currency,
      importBatchId: batchId,
      existingTransactions: existing,
    })
      .then(result => {
        if (cancelled) return;
        setPreview(result);
        setSelected(new Set(result.filter(r => r.transaction && !r.isDuplicate).map(r => r.rowIndex)));
      })
      .catch(() => {
        if (!cancelled) setPreview([]);
      });
    return () => {
      cancelled = true;
    };
  }, [step, mappingReady, mapping, amountMode, rows, accountId, spaceId, currency, batchId, existing]);

  const stats = useMemo(() => {
    const out = { fresh: 0, duplicates: 0, invalid: 0 };
    const outflow = new Map<string, number>();
    const inflow = new Map<string, number>();
    for (const row of preview ?? []) {
      if (row.error !== undefined) {
        out.invalid += 1;
        continue;
      }
      if (row.isDuplicate) out.duplicates += 1;
      else out.fresh += 1;
      if (!selected.has(row.rowIndex)) continue;
      const bucket = row.transaction.type === 'expense' ? outflow : inflow;
      bucket.set(row.transaction.currency, (bucket.get(row.transaction.currency) ?? 0) + row.transaction.amount);
    }
    return { ...out, outflow, inflow };
  }, [preview, selected]);

  const validRows = useMemo(() => (preview ?? []).filter(r => r.transaction), [preview]);
  const allSelected = validRows.length > 0 && validRows.every(r => selected.has(r.rowIndex));

  const toggleRow = (rowIndex: number) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });

  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(validRows.map(r => r.rowIndex)));

  const setColumn = (key: keyof ColumnMapping, value: string) =>
    setMapping(prev => {
      const next = { ...prev };
      if (value === '') delete next[key];
      else next[key] = Number(value);
      return next;
    });

  const commit = async () => {
    if (!preview || busy) return;
    const now = Date.now();
    const transactions: Transaction[] = [];
    for (const row of preview) {
      if (!row.transaction || !selected.has(row.rowIndex)) continue;
      transactions.push({
        ...row.transaction,
        id: generateSecureId('tx-import'),
        date: dateToIsoTimestamp(row.transaction.date),
        updatedAt: now,
      });
    }
    if (transactions.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await addTransactionsBatch(transactions);
      setImportedCount(transactions.length);
      setUndone(false);
      setStep('done');
      onImported?.(transactions.length, false);
    } catch {
      setError(t('csv_import_error_commit'));
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteTransactionsByBatchId(batchId);
      setUndone(true);
      onImported?.(importedCount, true);
    } catch {
      setError(t('csv_import_error_undo'));
    } finally {
      setBusy(false);
    }
  };

  const columnOptions = (optional: boolean) => (
    <>
      <option value="">{optional ? t('csv_import_col_none') : t('csv_import_col_unset')}</option>
      {headers.map((header, index) => (
        <option key={index} value={index}>
          {header.trim() || t('csv_import_col_n', { n: index + 1 })}
        </option>
      ))}
    </>
  );

  const columnSelect = (key: keyof ColumnMapping, label: string, optional: boolean) => (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <select
        className={fieldClass}
        value={mapping[key] === undefined ? '' : String(mapping[key])}
        onChange={event => setColumn(key, event.target.value)}
      >
        {columnOptions(optional)}
      </select>
    </label>
  );

  const stepNumber = step === 'input' ? 1 : step === 'mapping' ? 2 : 3;
  const spaceName = spaces.find(s => s.id === spaceId)?.name ?? '';
  const selectedCount = selected.size;

  const footer =
    step === 'input' ? (
      <>
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t('close')}
        </Button>
        <Button
          size="sm"
          disabled={tab !== 'paste' || !pasteText.trim()}
          onClick={() => void loadText(pasteText)}
        >
          {t('csv_import_continue')}
        </Button>
      </>
    ) : step === 'mapping' ? (
      <>
        <Button variant="ghost" size="sm" onClick={() => setStep('input')} disabled={busy}>
          {t('csv_import_back')}
        </Button>
        <Button size="sm" disabled={selectedCount === 0} isLoading={busy} onClick={() => void commit()}>
          {t('csv_import_commit', { count: selectedCount })}
        </Button>
      </>
    ) : (
      <>
        {!undone && (
          <Button
            variant="secondary"
            size="sm"
            isLoading={busy}
            leftIcon={<Undo2 className="w-3.5 h-3.5" />}
            onClick={() => void undo()}
          >
            {t('csv_import_undo', { count: importedCount })}
          </Button>
        )}
        <Button size="sm" onClick={onClose} disabled={busy}>
          {t('csv_import_done_close')}
        </Button>
      </>
    );

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title={t('csv_import_title')}
      kicker={t('csv_import_step', { current: stepNumber, total: 3 })}
      size="2xl"
      footer={footer}
      closeDisabled={busy}
      closeLabel={t('close')}
    >
      <div className="space-y-4 text-xs text-gray-300">
        {step === 'input' && (
          <>
            <div role="tablist" className="inline-flex rounded-full border border-white/10 p-0.5">
              {(['file', 'paste'] as const).map(key => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => {
                    setTab(key);
                    setError(null);
                  }}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors ${
                    tab === key ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300'
                  }`}
                >
                  {key === 'file' ? <FileText className="w-3.5 h-3.5" /> : <ClipboardPaste className="w-3.5 h-3.5" />}
                  {key === 'file' ? t('csv_import_tab_file') : t('csv_import_tab_paste')}
                </button>
              ))}
            </div>

            {tab === 'file' ? (
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={event => {
                  event.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={event => {
                  event.preventDefault();
                  setIsDragging(false);
                  void handleFile(event.dataTransfer.files?.[0]);
                }}
                className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
                  isDragging ? 'border-white/40 bg-white/[0.06]' : 'border-white/15 bg-white/[0.02] hover:border-white/30'
                }`}
              >
                <Upload className="w-5 h-5 text-gray-400" />
                <span className="text-sm text-white">{t('csv_import_drop_title')}</span>
                <span className="text-gray-500">{t('csv_import_drop_hint', { size: MAX_FILE_MB })}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_EXTENSIONS.join(',')}
                  className="hidden"
                  onChange={event => {
                    void handleFile(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </div>
            ) : (
              <label className="block">
                <span className={labelClass}>{t('csv_import_paste_label')}</span>
                <textarea
                  value={pasteText}
                  onChange={event => setPasteText(event.target.value)}
                  placeholder={t('csv_import_paste_placeholder')}
                  rows={9}
                  spellCheck={false}
                  className={`${fieldClass} resize-none font-mono`}
                />
                <span className="mt-1.5 block text-gray-500">{t('csv_import_paste_hint')}</span>
              </label>
            )}

            {error && (
              <p role="alert" className="text-rose-300">
                {error}
              </p>
            )}
            <p className="text-gray-500">{t('csv_import_local_note')}</p>
          </>
        )}

        {step === 'mapping' && (
          <>
            {notice && <p className="text-amber-300/90">{notice}</p>}

            <section className="space-y-2">
              <SectionHeader title={t('csv_import_destination')} />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="block">
                  <span className={labelClass}>{t('csv_import_space')}</span>
                  <select className={fieldClass} value={spaceId} onChange={event => setSpaceId(event.target.value)}>
                    {spaces.map(space => (
                      <option key={space.id} value={space.id}>
                        {space.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>{t('csv_import_account')}</span>
                  <select className={fieldClass} value={accountId} onChange={event => setAccountId(event.target.value)}>
                    <option value="">{t('csv_import_account_none')}</option>
                    {accounts.map(account => (
                      <option key={account.id} value={account.id}>
                        {account.institution} · {account.accountName}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>{t('csv_import_currency')}</span>
                  <select className={fieldClass} value={currency} onChange={event => setCurrency(event.target.value)}>
                    {SUPPORTED_CURRENCIES.map(item => (
                      <option key={item.code} value={item.code}>
                        {item.code} {item.symbol}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            <section className="space-y-2">
              <SectionHeader
                title={t('csv_import_columns')}
                action={
                  <div className="inline-flex rounded-full border border-white/10 p-0.5">
                    {(['signed', 'split'] as const).map(mode => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={amountMode === mode}
                        onClick={() => setAmountMode(mode)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] ${
                          amountMode === mode ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300'
                        }`}
                      >
                        {mode === 'signed' ? t('csv_import_mode_signed') : t('csv_import_mode_split')}
                      </button>
                    ))}
                  </div>
                }
              />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {columnSelect('date', t('csv_import_col_date'), false)}
                {columnSelect('description', t('csv_import_col_description'), false)}
                {amountMode === 'signed' ? (
                  columnSelect('amount', t('csv_import_col_amount'), false)
                ) : (
                  <>
                    {columnSelect('outflow', t('csv_import_col_outflow'), true)}
                    {columnSelect('inflow', t('csv_import_col_inflow'), true)}
                  </>
                )}
                {columnSelect('currency', t('csv_import_col_currency'), true)}
                {columnSelect('category', t('csv_import_col_category'), true)}
              </div>
            </section>

            <section className="space-y-2">
              <SectionHeader title={t('csv_import_preview')} />
              {!mappingReady ? (
                <p className="text-gray-500">{t('csv_import_mapping_incomplete')}</p>
              ) : preview === null ? (
                <p className="text-gray-500">{t('csv_import_preview_loading')}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-gray-400">
                    <span>{t('csv_import_new', { count: stats.fresh })}</span>
                    <span>{t('csv_import_duplicates', { count: stats.duplicates })}</span>
                    {stats.invalid > 0 && <span>{t('csv_import_invalid', { count: stats.invalid })}</span>}
                    {stats.outflow.size > 0 && (
                      <span>
                        {t('csv_import_total_outflow')} {formatTotals(stats.outflow)}
                      </span>
                    )}
                    {stats.inflow.size > 0 && (
                      <span>
                        {t('csv_import_total_inflow')} {formatTotals(stats.inflow)}
                      </span>
                    )}
                  </div>
                  <div className="max-h-72 overflow-auto rounded-xl border border-white/10">
                    <table className="w-full text-left">
                      <thead className="sticky top-0 bg-[#0d0f14] text-[11px] text-gray-500">
                        <tr>
                          <th className="w-8 px-2 py-1.5">
                            <input
                              type="checkbox"
                              aria-label={t('csv_import_select_all')}
                              checked={allSelected}
                              onChange={toggleAll}
                            />
                          </th>
                          <th className="px-2 py-1.5 font-medium">{t('csv_import_col_date')}</th>
                          <th className="px-2 py-1.5 font-medium">{t('csv_import_th_merchant')}</th>
                          <th className="px-2 py-1.5 font-medium">{t('csv_import_col_category')}</th>
                          <th className="px-2 py-1.5 text-right font-medium">{t('csv_import_col_amount')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {preview.slice(0, PREVIEW_LIMIT).map(row => {
                          const tx = row.transaction;
                          const rowNumber = row.rowIndex + 1;
                          if (!tx) {
                            return (
                              <tr key={row.rowIndex} className="text-gray-500">
                                <td className="px-2 py-1.5">
                                  <input type="checkbox" disabled checked={false} readOnly />
                                </td>
                                <td className="px-2 py-1.5" colSpan={4}>
                                  <Badge variant="danger">{t('csv_import_invalid_row', { row: rowNumber })}</Badge>
                                </td>
                              </tr>
                            );
                          }
                          return (
                            <tr key={row.rowIndex} className={selected.has(row.rowIndex) ? '' : 'text-gray-500'}>
                              <td className="px-2 py-1.5">
                                <input
                                  type="checkbox"
                                  aria-label={t('csv_import_select_row', { row: rowNumber })}
                                  checked={selected.has(row.rowIndex)}
                                  onChange={() => toggleRow(row.rowIndex)}
                                />
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5">{tx.date}</td>
                              <td className="max-w-[14rem] truncate px-2 py-1.5">
                                <span className="mr-2">{tx.description}</span>
                                {row.isDuplicate && <Badge>{t('csv_import_duplicate_badge')}</Badge>}
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5">
                                {getCategoryLabel(tx.category, undefined, language)}
                              </td>
                              <td
                                className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${
                                  tx.type === 'expense' ? '' : 'text-emerald-300'
                                }`}
                              >
                                {tx.type === 'expense' ? '-' : '+'}
                                {getCurrencySymbol(tx.currency)}
                                {tx.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {preview.length > PREVIEW_LIMIT && (
                    <p className="text-gray-500">
                      {t('csv_import_preview_limit', { shown: PREVIEW_LIMIT, total: preview.length })}
                    </p>
                  )}
                </>
              )}
              {error && (
                <p role="alert" className="text-rose-300">
                  {error}
                </p>
              )}
            </section>
          </>
        )}

        {step === 'done' && (
          <div className="space-y-2 py-4">
            <p className="text-sm text-white">{t('csv_import_done_title')}</p>
            <p>
              {undone
                ? t('csv_import_undone', { count: importedCount })
                : t('csv_import_done_summary', { count: importedCount, space: spaceName })}
            </p>
            {!undone && <p className="text-gray-500">{t('csv_import_undo_note')}</p>}
            {error && (
              <p role="alert" className="text-rose-300">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </BaseModal>
  );
}
