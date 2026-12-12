import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/i18n';
import { OnboardingGuideStrip } from '../src/components/OnboardingGuideStrip';
import { SettingsAITab } from '../src/components/settings/SettingsAITab';
import { getOnboardingProgress, type OnboardingSnapshot } from '../src/onboardingGuide';

const snapshot: OnboardingSnapshot = {
  accountCount: 0,
  transactionCount: 0,
  hasRunQuery: false,
  isGuestMode: false,
  activeTab: 'vault',
  checklistDismissed: false,
  dismissedNudges: [],
};

function renderGuide(data: OnboardingSnapshot) {
  return renderToStaticMarkup(
    <I18nProvider>
      <OnboardingGuideStrip
        progress={getOnboardingProgress(data)}
        isGuestMode={data.isGuestMode}
        onTryTransaction={vi.fn()}
        onAddAccount={vi.fn()}
        onLoadSampleData={vi.fn()}
        onTryInsightQuery={vi.fn()}
        onOpenWelcome={vi.fn()}
        onDismissChecklist={vi.fn()}
      />
    </I18nProvider>
  );
}

describe('quiet workspace presentation', () => {
  it('renders the complete checklist only while the workspace is empty', () => {
    const empty = renderGuide(snapshot);
    expect(empty).toContain('onboarding-quickstart-card');
    expect(empty).toContain('Ask about your spending');
    expect(renderGuide({ ...snapshot, accountCount: 1 })).toBe('');
    expect(renderGuide({ ...snapshot, transactionCount: 1 })).toBe('');
    expect(renderGuide({ ...snapshot, checklistDismissed: true })).toBe('');
  });

  it('keeps local runtime controls in a closed details section', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <SettingsAITab
          initialDraft={{
            engineType: 'local',
            provider: 'gemini',
            modelTier: 'gemini-3.8-flash',
            apiKey: '',
            localSubMode: 'ollama',
            ollamaEndpoint: 'http://localhost:11434',
            ollamaModel: 'gemma2:9b',
          }}
          onDraftChange={vi.fn()}
        />
      </I18nProvider>
    );
    expect(html).toMatch(/<details class="[^"]*">/);
    expect(html).toContain('Advanced Local Engine Settings');
    expect(html).toContain('builtin-ai-status-card');
    expect(html).toContain('http://localhost:11434');
  });
});
