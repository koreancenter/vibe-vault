import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, translateKey, type LanguageCode } from '../src/i18n';
import { detectBuiltInAI } from '../src/ai/builtInAI';
import { testGeminiApiKeyOnline } from '../src/ai/geminiKeyManager';
import { getVaultSecurityErrorKey } from '../src/security/vaultSecurity';
import { IOSInstallModal } from '../src/components/PWAInstallButton';
import { SettingsAITab } from '../src/components/settings/SettingsAITab';
import { SettingsDataTab } from '../src/components/settings/SettingsDataTab';
import { SettingsPreferencesTab } from '../src/components/settings/SettingsPreferencesTab';
import { SmartAssetSetup } from '../src/components/SmartAssetSetup';
import { parseAssetsWithLocalRules } from '../src/server/localAssetParser';
import { translations } from '../src/i18n';
import { fetchAiEndpoint, LocalizedAiRequestError } from '../src/ai/aiRequest';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setLanguage(language: LanguageCode) {
  const values = new Map([
    ['vibe_user_language', language],
    ['vibe_user_preferences', JSON.stringify({ currencySymbol: 'KRW' })],
    ['vibe_active_currencies', JSON.stringify(['KRW', 'USD'])],
  ]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
}

function renderSettings(language: LanguageCode) {
  setLanguage(language);
  return renderToStaticMarkup(
    <I18nProvider>
      <SettingsPreferencesTab />
      <SettingsAITab
        initialDraft={{
          engineType: 'byok', provider: 'gemini', modelTier: 'gemini-3.8-flash',
          apiKey: '', localSubMode: 'ollama', ollamaEndpoint: 'http://localhost:11434',
          ollamaModel: 'gemma2:9b',
        }}
        onDraftChange={vi.fn()}
      />
      <SettingsDataTab onClose={vi.fn()} isPinSet={false} onPinChanged={vi.fn()} setLegalOpen={vi.fn()} />
      <IOSInstallModal isOpen onClose={vi.fn()} />
    </I18nProvider>
  );
}

describe('settings localization', () => {
  it.each(['en', 'ja', 'eu'] as const)('renders %s settings without Korean UI leaks', async (language) => {
    vi.stubGlobal('LanguageModel', {
      availability: async () => 'available',
      create: async () => ({}),
    });

    await detectBuiltInAI(true);
    const html = renderSettings(language);
    expect(html.replace('한국어 (KO)', '')).not.toMatch(/[가-힣]/);
    expect(html).toContain(translateKey(language, 'settings_season_spring_subtitle'));
    expect(html).toContain(translateKey(language, 'settings_builtin_available_label'));
    expect(html).toContain(renderToStaticMarkup(<>{translateKey(language, 'settings_security_title')}</>));
    expect(html).toContain(renderToStaticMarkup(<>{translateKey(language, 'settings_backup_title')}</>));
    expect(html).toContain(renderToStaticMarkup(<>{translateKey(language, 'settings_data_utilities')}</>));
    expect(html).toContain('load-sample-data-btn');
    expect(html).toContain('reset-all-data-btn');
    expect(html).toContain('legal-notice-btn');
    expect(html).toContain(translateKey(language, 'settings_ios_title'));
    expect(html).toContain('AIza... / AQ....');
    expect(html).toMatch(/<details class="[^"]*">/);
    expect(html).not.toContain('WebLLM');
  });

  it('localizes currency names and preserves Korean copy in Korean mode', () => {
    expect(renderSettings('en')).toContain('South Korean Won (₩)');
    const korean = renderSettings('ko');
    expect(korean).toContain('밤벚꽃 · 청자');
    expect(korean).toContain('금고 보안 &amp; 자동 잠금');
  });

  it('localizes Gemini test failures while accepting opaque key prefixes', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 429 }));
    for (const key of ['AIza-test-opaque-key-123456', 'AQ.test-opaque-key-123456']) {
      const result = await testGeminiApiKeyOnline(key);
      expect(result.valid).toBe(false);
      expect(translateKey('ja', result.messageKey, result.messageParams)).toContain('HTTP 429');
      expect(translateKey('en', result.messageKey, result.messageParams)).toContain('quota');
    }
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('maps vault security failures without hiding unknown errors', () => {
    const key = getVaultSecurityErrorKey(new Error('VAULT_KEY_UNAVAILABLE: PIN 인증 키를 불러오지 못했습니다.'));
    expect(key).toBe('settings_vault_key_unavailable');
    expect(translateKey('ja', key!)).not.toMatch(/[가-힣]/);
    expect(getVaultSecurityErrorKey(new Error('Unexpected storage failure'))).toBeUndefined();
  });
});

describe('asset setup localization', () => {
  it.each(['en', 'ja', 'eu'] as const)('renders all three %s tabs without hardcoded Korean', (language) => {
    setLanguage(language);
    for (const section of ['assets', 'budget', 'subscriptions'] as const) {
      const html = renderToStaticMarkup(
        <I18nProvider><SmartAssetSetup initialSubTab={section} /></I18nProvider>
      );
      expect(html).not.toMatch(/[가-힣]/);
      expect(html).not.toContain('✨');
      expect(html).not.toContain('WebLLM');
      if (section === 'assets') {
        expect(html).toContain(translateKey(language, 'asset_input_placeholder'));
        expect(html).toContain(translateKey(language, 'asset_empty'));
        expect(html).toContain('id="smart-asset-input"');
        expect(html).not.toContain('id="monthly-budget-section"');
        expect(html).not.toContain('id="add-subscription-btn"');
      } else if (section === 'budget') {
        expect(html).toContain(translateKey(language, 'asset_budget_empty'));
        expect(html).toContain('id="monthly-budget-section"');
        expect(html).not.toContain('id="smart-asset-input"');
        expect(html).not.toContain('id="add-subscription-btn"');
      } else {
        expect(html).toContain(translateKey(language, 'subscription_empty'));
        expect(html).toContain('id="add-subscription-btn"');
        expect(html).not.toContain('id="smart-asset-input"');
        expect(html).not.toContain('id="monthly-budget-section"');
      }
    }
  });

  it('keeps the Korean asset guidance', () => {
    setLanguage('ko');
    const html = renderToStaticMarkup(<I18nProvider><SmartAssetSetup /></I18nProvider>);
    expect(html).toContain('보유 자산');
    expect(html).toContain('신한은행');
  });

  it.each(['ko', 'en', 'ja', 'eu'] as const)('parses the %s input example with local rules', (language) => {
    const assets = parseAssetsWithLocalRules(translations[language].asset_input_placeholder);
    expect(assets.some((asset) => asset.type === 'BANK')).toBe(true);
    expect(assets.some((asset) => asset.type === 'CARD' && asset.billingDay === 14)).toBe(true);
  });

  it('exposes localizable Gemini failures without exposing the API key', async () => {
    const key = 'AQ.test-opaque-key-123456';
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error(`network ${key}`));
    const request = fetchAiEndpoint('/api/parse-assets', {
      method: 'POST',
      body: JSON.stringify({ text: 'Chase Bank', engineConfig: { engineType: 'byok', provider: 'gemini', apiKey: key } }),
    });
    const error = await request.catch((err: unknown) => err);
    expect(error).toBeInstanceOf(LocalizedAiRequestError);
    if (!(error instanceof LocalizedAiRequestError)) throw new Error('Expected a localizable request error');
    expect(translateKey('ja', error.translationKey, error.translationParams)).not.toContain(key);
    expect(translateKey('ja', error.translationKey, error.translationParams)).not.toMatch(/[가-힣]/);
  });
});
