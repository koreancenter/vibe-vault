import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { translations, interpolateTranslation } from '../src/i18n';
import { ko } from '../src/locales/ko';
import { en } from '../src/locales/en';
import { ja } from '../src/locales/ja';
import { eu } from '../src/locales/eu';
import { getCategoryLabel, getPaymentMethodLabel } from '../src/utils';
import { APP_VERSION } from '../src/version';
import {
  getOnboardingProgress,
  getActiveContextNudge,
  getQuickTryPrompts,
  getQuickTryInsightQuery,
  type OnboardingSnapshot,
} from '../src/onboardingGuide';

const HANGUL_RE = /[가-힣]/;
const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;

const extractPlaceholders = (text: string): string[] =>
  Array.from(new Set(Array.from(text.matchAll(PLACEHOLDER_RE), (m) => m[1]))).sort();

function stripComments(source: string): string {
  const file = ts.createSourceFile('guard.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const nodes: ts.Node[] = [];
  const protectedRanges: Array<{ start: number; end: number }> = [];
  const visit = (node: ts.Node) => {
    nodes.push(node);
    if (ts.isStringLiteralLike(node) || ts.isRegularExpressionLiteral(node) || ts.isJsxText(node)
      || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      protectedRanges.push({ start: node.getStart(file), end: node.end });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);

  const ranges: ts.CommentRange[] = [];
  for (const node of nodes) {
    const positions = [node.pos, node.end];
    if (ts.isJsxExpression(node)) positions.push(node.getStart(file) + 1);
    for (const position of positions) {
      for (const range of [
        ...(ts.getLeadingCommentRanges(source, position) || []),
        ...(ts.getTrailingCommentRanges(source, position) || []),
      ]) {
        if (!protectedRanges.some(({ start, end }) => range.pos >= start && range.pos < end)) {
          ranges.push(range);
        }
      }
    }
  }
  const chars = source.split('');
  for (const range of ranges) {
    for (let i = range.pos; i < range.end; i++) {
      if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
    }
  }
  return chars.join('');
}

describe('KO + EN i18n coverage & Hangul leak guard', () => {
  it('keeps the release version and latest notes consistent across locales', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
    expect(APP_VERSION).toBe('0.2.0');
    expect(pkg.version).toBe(APP_VERSION);
    expect(lock.version).toBe(APP_VERSION);
    expect(lock.packages[''].version).toBe(APP_VERSION);
    for (const locale of [ko, en, ja, eu]) {
      expect(locale.changelog_latest).toBe('LATEST RELEASE');
      expect(locale.changelog_020_title.length).toBeGreaterThan(0);
      expect(locale.changelog_020_note.length).toBeGreaterThan(0);
      for (const key of ['changelog_020_backup', 'changelog_020_design', 'changelog_020_engines', 'changelog_020_reliability'] as const) {
        expect(locale[key].length).toBeGreaterThan(0);
      }
    }
  });

  it('strips comments without hiding Hangul in TSX strings, regexes, templates, or JSX text', () => {
    const source = [
      '// 주석',
      'const url = "https://example.com/한국"; // 설명',
      'const regex = /한국\\/\\//;',
      'const template = `/*한국*/`;',
      'const jsx = <div>//한국{/* 여러',
      '줄 주석 */}</div>;',
    ].join('\n');
    const result = stripComments(source);
    expect(result.split('\n')).toHaveLength(6);
    expect(result).not.toContain('주석');
    expect(result).not.toContain('설명');
    expect(result.match(/한국/g)).toHaveLength(4);
  });

  it('contains no raw Hangul in guarded settings and asset setup code', () => {
    const dataSectionFiles = readdirSync(new URL('../src/components/settings/data/', import.meta.url))
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => `src/components/settings/data/${name}`);
    const assetPanelFiles = readdirSync(new URL('../src/components/assets/', import.meta.url))
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => `src/components/assets/${name}`);
    expect(dataSectionFiles).not.toEqual([]);
    expect(assetPanelFiles).not.toEqual([]);
    const paths = [
      'src/components/CsvImportModal.tsx',
      'src/components/settings/SettingsPreferencesTab.tsx',
      'src/components/settings/SettingsAITab.tsx',
      'src/components/settings/SettingsDataTab.tsx',
      ...dataSectionFiles,
      'src/components/SmartAssetSetup.tsx',
      ...assetPanelFiles,
      'src/components/SubscriptionManagerSection.tsx',
    ];
    const leaks: string[] = [];
    for (const path of paths) {
      const source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
      stripComments(source).split('\n').forEach((line, index) => {
        if (/[\uAC00-\uD7A3]/.test(line)) leaks.push(`${path}:${index + 1}`);
      });
    }
    expect(leaks, `Raw Hangul found:\n${leaks.join('\n')}`).toEqual([]);
  });

  it('maintains key and placeholder parity across all four locales', () => {
    for (const locale of [ja, eu]) {
      expect(Object.keys(locale).sort()).toEqual(Object.keys(en).sort());
      for (const key of Object.keys(en) as Array<keyof typeof en>) {
        expect(locale[key].trim().length, `Empty translation for "${key}"`).toBeGreaterThan(0);
        expect(extractPlaceholders(locale[key])).toEqual(extractPlaceholders(en[key]));
      }
    }
  });

  it('maintains 100% key and placeholder parity between src/locales/ko.ts and src/locales/en.ts', () => {
    const koKeys = Object.keys(ko).sort();
    const enKeys = Object.keys(en).sort();
    expect(koKeys).toEqual(enKeys);

    for (const key of enKeys as Array<keyof typeof en>) {
      expect(ko[key].trim().length, `Empty ko value for "${key}"`).toBeGreaterThan(0);
      expect(en[key].trim().length, `Empty en value for "${key}"`).toBeGreaterThan(0);
      expect(
        extractPlaceholders(ko[key]),
        `Placeholder mismatch for "${key}" between ko and en`
      ).toEqual(extractPlaceholders(en[key]));
    }

    expect(interpolateTranslation('Item {current} of {total}', { current: 2, total: 5 })).toBe(
      'Item 2 of 5'
    );
  });

  it('translations.en contains no stray Hangul except the native Korean language option label', () => {
    const enEntries = Object.entries(translations.en);
    const leaked = enEntries.filter(([key, value]) => {
      if (key === 'lang_ko') return false;
      return HANGUL_RE.test(value);
    });
    expect(leaked).toEqual([]);
  });

  it('getCategoryLabel returns clean English without Hangul when language is en', () => {
    const categories = [
      'Food',
      'Transport',
      'Shopping',
      'Health',
      'Fixed',
      'Investment',
      'Leisure',
      'Education',
      'Other',
      'Uncategorized',
    ];
    for (const cat of categories) {
      const label = getCategoryLabel(cat, undefined, 'en');
      expect(label.length).toBeGreaterThan(0);
      expect(HANGUL_RE.test(label)).toBe(false);
    }

    const subCategories = ['급여', '식비', '외식', '교통', '쇼핑', '주거', '통신', '구독'];
    for (const sub of subCategories) {
      const label = getCategoryLabel('Food', sub, 'en');
      expect(HANGUL_RE.test(label)).toBe(false);
    }
  });

  it('getPaymentMethodLabel returns clean English without Hangul when language is en', () => {
    const methods = ['카드', '신용카드', '체크카드', '통장', '계좌', '계좌이체', '현금', '토스', '카카오페이', '카드/현금'];
    for (const m of methods) {
      const label = getPaymentMethodLabel(m, 'EXPENSE', 'en');
      expect(label.length).toBeGreaterThan(0);
      expect(HANGUL_RE.test(label)).toBe(false);
    }
    expect(getPaymentMethodLabel(undefined, 'INCOME', 'en')).toBe('Bank Account');
  });

  it('onboarding nudges and quick-try prompts contain no Hangul in English mode', () => {
    const promptsEn = getQuickTryPrompts('en');
    expect(promptsEn.length).toBeGreaterThan(0);
    for (const p of promptsEn) {
      expect(HANGUL_RE.test(p.label)).toBe(false);
      expect(HANGUL_RE.test(p.text)).toBe(false);
    }
    expect(HANGUL_RE.test(getQuickTryInsightQuery('en'))).toBe(false);

    const makeSnapshot = (overrides: Partial<OnboardingSnapshot>): OnboardingSnapshot => ({
      accountCount: 0,
      transactionCount: 2,
      hasRunQuery: false,
      isGuestMode: false,
      activeTab: 'vault',
      checklistDismissed: true,
      dismissedNudges: [],
      language: 'en',
      ...overrides,
    });

    const snapVault = makeSnapshot({ activeTab: 'vault', accountCount: 0, transactionCount: 2 });
    const nudgeVault = getActiveContextNudge(snapVault, getOnboardingProgress(snapVault));
    expect(nudgeVault).not.toBeNull();
    expect(HANGUL_RE.test(nudgeVault!.message)).toBe(false);
    expect(HANGUL_RE.test(nudgeVault!.actionLabel)).toBe(false);

    const snapInsights = makeSnapshot({ activeTab: 'insights', accountCount: 0, transactionCount: 2 });
    const nudgeInsights = getActiveContextNudge(snapInsights, getOnboardingProgress(snapInsights));
    expect(nudgeInsights).not.toBeNull();
    expect(HANGUL_RE.test(nudgeInsights!.message)).toBe(false);
    expect(HANGUL_RE.test(nudgeInsights!.actionLabel)).toBe(false);

    const snapLedger = makeSnapshot({ activeTab: 'ledger', accountCount: 1, transactionCount: 0 });
    const nudgeLedger = getActiveContextNudge(snapLedger, getOnboardingProgress(snapLedger));
    expect(nudgeLedger).not.toBeNull();
    expect(HANGUL_RE.test(nudgeLedger!.message)).toBe(false);
    expect(HANGUL_RE.test(nudgeLedger!.actionLabel)).toBe(false);

    const snapGuest = makeSnapshot({
      activeTab: 'vault',
      accountCount: 1,
      transactionCount: 2,
      isGuestMode: true,
    });
    const nudgeGuest = getActiveContextNudge(snapGuest, getOnboardingProgress(snapGuest));
    expect(nudgeGuest).not.toBeNull();
    expect(HANGUL_RE.test(nudgeGuest!.message)).toBe(false);
    expect(HANGUL_RE.test(nudgeGuest!.actionLabel)).toBe(false);
  });
});
