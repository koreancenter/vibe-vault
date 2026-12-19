import React, { useState, useEffect, useRef } from 'react';
import { 
  Eye, 
  EyeOff, 
  Trash2, 
  ExternalLink, 
  Loader2, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle, 
  Download,
  RefreshCw,
  Edit3,
  Circle
} from 'lucide-react';
import { CustomDarkSelect, CustomSelectOption } from './CustomDarkSelect';
import {
  sanitizeApiKey,
  getSecureGeminiApiKey,
  clearSecureGeminiApiKey,
  testGeminiApiKeyOnline,
  listAvailableGeminiModels,
} from '../../ai/geminiKeyManager';
import { DEFAULT_GEMINI_MODEL, FAST_GEMINI_MODEL } from '../../ai/models';
import { getAIEngineConfig } from '../../utils';
import {
  BuiltInAIStatus,
  detectBuiltInAI,
  getCachedBuiltInAIStatus,
  prepareBuiltInAI,
} from '../../ai/builtInAI';
import { useI18n } from '../../i18n';

export interface AIEngineDraft {
  engineType: 'local' | 'byok';
  provider: 'gemini' | 'openai' | 'anthropic';
  modelTier: string;
  apiKey: string;
  localSubMode: 'ollama';
  ollamaEndpoint: string;
  ollamaModel: string;
}

export interface SettingsAITabProps {
  initialDraft?: AIEngineDraft | null;
  onDraftChange: (draft: AIEngineDraft) => void;
  onStatusMessage?: (msg: { type: 'success' | 'error'; text: string }) => void;
}

function loadInitialDraft(initialDraft?: AIEngineDraft | null): AIEngineDraft {
  if (initialDraft) return initialDraft;
  const cfg = getAIEngineConfig();
  return {
    engineType: cfg.engineType || 'byok',
    provider: cfg.provider || 'gemini',
    modelTier: cfg.modelTier || DEFAULT_GEMINI_MODEL,
    apiKey: cfg.apiKey || getSecureGeminiApiKey() || '',
    localSubMode: cfg.localSubMode || 'ollama',
    ollamaEndpoint: cfg.ollamaEndpoint || 'http://localhost:11434',
    ollamaModel: cfg.ollamaModel || 'gemma2:9b',
  };
}

export const SettingsAITab: React.FC<SettingsAITabProps> = ({
  initialDraft,
  onDraftChange,
  onStatusMessage,
}) => {
  const { t } = useI18n();
  const initial = loadInitialDraft(initialDraft);
  const [engineType, setEngineType] = useState<'local' | 'byok'>(initial.engineType);
  const [provider, setProvider] = useState<'gemini' | 'openai' | 'anthropic'>(initial.provider);
  const [modelTier, setModelTier] = useState<string>(initial.modelTier);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [apiKey, setApiKey] = useState<string>(initial.apiKey);

  const cloudModelOptions: CustomSelectOption[] = (() => {
    const options: CustomSelectOption[] = [
      { value: DEFAULT_GEMINI_MODEL, label: DEFAULT_GEMINI_MODEL, sublabel: t('settings_ai_model_fastest') },
      { value: FAST_GEMINI_MODEL, label: FAST_GEMINI_MODEL, sublabel: t('settings_ai_model_fast') },
    ];
    const seen = new Set(options.map((opt) => opt.value));
    for (const modelId of discoveredModels) {
      if (!seen.has(modelId)) {
        seen.add(modelId);
        options.push({ value: modelId, label: modelId });
      }
    }
    if (modelTier && !seen.has(modelTier)) {
      options.push({ value: modelTier, label: modelTier });
    }
    return options;
  })();
  const [showKey, setShowKey] = useState(false);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const keyTestRevision = useRef(0);
  const [testResult, setTestResult] = useState<{ status: 'valid' | 'invalid' | null; message: string }>({
    status: null,
    message: '',
  });

  const localSubMode = 'ollama';
  const [ollamaEndpoint, setOllamaEndpoint] = useState<string>(initial.ollamaEndpoint);
  const [ollamaModel, setOllamaModel] = useState<string>(initial.ollamaModel);
  const [ollamaModelsList, setOllamaModelsList] = useState<string[]>([]);
  const [isTestingOllama, setIsTestingOllama] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<{ status: 'connected' | 'error' | null; message: string }>({
    status: null,
    message: '',
  });
  const [isManualOllamaInput, setIsManualOllamaInput] = useState(false);

  const [builtInStatus, setBuiltInStatus] = useState<BuiltInAIStatus | null>(() => getCachedBuiltInAIStatus());
  const [isCheckingBuiltIn, setIsCheckingBuiltIn] = useState(false);
  const [isPreparingBuiltIn, setIsPreparingBuiltIn] = useState(false);
  const [builtInProgress, setBuiltInProgress] = useState(0);

  useEffect(() => {
    onDraftChange({
      engineType,
      provider,
      modelTier,
      apiKey,
      localSubMode,
      ollamaEndpoint,
      ollamaModel,
    });
  }, [engineType, provider, modelTier, apiKey, localSubMode, ollamaEndpoint, ollamaModel, onDraftChange]);

  useEffect(() => {
    let cancelled = false;
    setIsCheckingBuiltIn(true);
    detectBuiltInAI(true)
      .then((res) => {
        if (!cancelled) setBuiltInStatus(res);
      })
      .finally(() => {
        if (!cancelled) setIsCheckingBuiltIn(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleActivateBuiltInAI = async () => {
    if (isPreparingBuiltIn) return;
    setIsPreparingBuiltIn(true);
    setBuiltInProgress(0);
    try {
      const updated = await prepareBuiltInAI((pct) => setBuiltInProgress(pct));
      setBuiltInStatus(updated);
    } finally {
      setIsPreparingBuiltIn(false);
    }
  };

  const handleClearKey = () => {
    keyTestRevision.current++;
    setApiKey('');
    setDiscoveredModels([]);
    clearSecureGeminiApiKey();
    setTestResult({ status: null, message: '' });
    onStatusMessage?.({ type: 'success', text: t('settings_ai_key_deleted') });
  };

  const handleTestKey = async () => {
    const cleanKey = sanitizeApiKey(apiKey);
    if (!cleanKey) {
      setTestResult({ status: 'invalid', message: t('settings_ai_key_required') });
      return;
    }
    setIsTestingKey(true);
    setTestResult({ status: null, message: '' });
    const revision = ++keyTestRevision.current;
    try {
      if (provider === 'gemini') {
        const testRes = await testGeminiApiKeyOnline(cleanKey, modelTier);
        if (revision === keyTestRevision.current) {
          setTestResult({ status: testRes.valid ? 'valid' : 'invalid', message: t(testRes.messageKey, testRes.messageParams) });
          if (testRes.valid) {
            const models = await listAvailableGeminiModels(cleanKey);
            if (revision === keyTestRevision.current && models.length > 0) {
              setDiscoveredModels(models);
            }
          }
        }
      } else {
        setTestResult({ status: 'invalid', message: t('settings_ai_gemini_only') });
      }
    } catch (err: unknown) {
      if (revision === keyTestRevision.current) {
        setTestResult({ status: 'invalid', message: err instanceof Error ? err.message : t('settings_ai_test_failed') });
      }
    } finally {
      setIsTestingKey(false);
    }
  };

  const handleTestOllamaConnection = async () => {
    const ep = ollamaEndpoint.trim().replace(/\/+$/, '');
    if (!ep) {
      setOllamaStatus({ status: 'error', message: t('settings_ollama_url_required') });
      return;
    }

    let safeOrigin: string;
    try {
      const parsed = new URL(ep);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('INVALID_PROTOCOL');
      if (parsed.username || parsed.password) throw new Error('CREDENTIALS_NOT_ALLOWED');
      safeOrigin = parsed.origin;
    } catch {
      setOllamaStatus({ status: 'error', message: t('settings_ollama_url_invalid') });
      return;
    }

    setIsTestingOllama(true);
    setOllamaStatus({ status: null, message: '' });
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`${safeOrigin}/api/tags`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        const models: string[] = Array.isArray(data?.models)
          ? data.models.map((m: any) => m.name || m.model).filter(Boolean)
          : [];
        setOllamaModelsList(models);
        if (models.length > 0 && (!ollamaModel || !models.includes(ollamaModel))) {
          setOllamaModel(models[0]);
        }
        setOllamaStatus({
          status: 'connected',
          message: models.length > 0
            ? t('settings_ollama_connected_models', { count: models.length })
            : t('settings_ollama_connected_empty'),
        });
      } else {
        setOllamaStatus({ status: 'error', message: t('settings_ollama_http_error', { status: res.status }) });
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setOllamaStatus({ status: 'error', message: t('settings_ollama_timeout') });
      } else {
        const isHttpsMixedLocalhost =
          typeof window !== 'undefined'
          && window.location.protocol === 'https:'
          && /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(ep);
        setOllamaStatus({
          status: 'error',
          message: isHttpsMixedLocalhost
            ? t('settings_ollama_mixed_error')
            : t('settings_ollama_connection_error'),
        });
      }
    } finally {
      setIsTestingOllama(false);
    }
  };

  const ollamaSelectOptions: CustomSelectOption[] = ollamaModelsList.map((name) => ({
    value: name,
    label: name,
    badge: 'LOCAL',
  }));
  const builtInLabel = (status: BuiltInAIStatus) => t(`settings_builtin_${status.state}_label`);
  const builtInDetail = (status: BuiltInAIStatus) => t(`settings_builtin_${status.state}_detail`);

  const builtInCard = (
      <div
        id="builtin-ai-status-card"
        className={`rounded-2xl border p-3.5 space-y-2.5 transition-colors ${
          builtInStatus?.state === 'available'
            ? 'border-emerald-400/25 bg-emerald-500/[0.07]'
            : builtInStatus?.state === 'downloadable' || builtInStatus?.state === 'downloading'
              ? 'border-sky-400/25 bg-sky-500/[0.07]'
              : 'border-white/[0.08] bg-white/[0.025]'
        }`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <Circle
              size={14}
              className={`shrink-0 mt-0.5 ${
                builtInStatus?.state === 'available'
                  ? 'text-emerald-300'
                  : builtInStatus?.state === 'downloadable' || builtInStatus?.state === 'downloading'
                    ? 'text-sky-300'
                    : 'text-neutral-300'
              }`}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-white">
                  {t('settings_builtin_title')}
                </span>
                {isCheckingBuiltIn && !builtInStatus ? (
                  <span className="text-[11px] text-neutral-300 inline-flex items-center gap-1">
                    <Loader2 size={10} className="animate-spin" />
                    {t('settings_builtin_detecting')}
                  </span>
                ) : builtInStatus ? (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${
                      builtInStatus.state === 'available'
                        ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                        : builtInStatus.state === 'downloadable' || builtInStatus.state === 'downloading'
                          ? 'bg-sky-500/15 border-sky-400/30 text-sky-200'
                          : 'bg-white/[0.05] border-white/[0.1] text-neutral-300'
                    }`}
                  >
                    {builtInLabel(builtInStatus)}
                  </span>
                ) : null}
              </div>
              {builtInStatus && (
                <p className="text-[11px] text-neutral-200 leading-relaxed mt-1">
                  {builtInDetail(builtInStatus)}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsCheckingBuiltIn(true);
              detectBuiltInAI(true)
                .then(setBuiltInStatus)
                .finally(() => setIsCheckingBuiltIn(false));
            }}
            disabled={isCheckingBuiltIn || isPreparingBuiltIn}
            title={t('settings_builtin_recheck')}
            aria-label={t('settings_builtin_recheck')}
            className="p-1.5 rounded-lg text-neutral-300 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer disabled:opacity-40"
          >
            <RefreshCw size={12} className={isCheckingBuiltIn ? 'animate-spin' : ''} />
          </button>
        </div>

        {builtInStatus?.state === 'downloadable' && (
          <div className="pt-1 space-y-2">
            {isPreparingBuiltIn ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-sky-200">
                  <span>{t('settings_builtin_preparing')}</span>
                  <span className="font-mono tabular-nums">{builtInProgress}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-sky-300 transition-all duration-200"
                    style={{ width: `${Math.max(4, builtInProgress)}%` }}
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleActivateBuiltInAI}
                className="w-full h-8 rounded-xl bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/30 text-sky-100 text-xs font-semibold transition-all active:scale-[0.99] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download size={12} />
                <span>{t('settings_builtin_enable')}</span>
              </button>
            )}
          </div>
        )}
      </div>
  );

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      <p className="text-xs text-neutral-300">
        {t('settings_ai_selected')} ·{' '}
        <span className="text-white">
          {engineType === 'byok'
            ? (apiKey.trim() ? 'Gemini BYOK' : t('settings_ai_key_needed'))
            : t('settings_ai_local_rules')}
        </span>
      </p>

      {/* 1. Master Engine Segmented Toggle */}
      <div className="p-1 rounded-xl bg-white/[0.02] border border-white/[0.08] grid grid-cols-2 gap-1 mb-4">
        <button
          type="button"
          onClick={() => {
            setEngineType('byok');
            setProvider('gemini');
          }}
          className={`py-2 px-2 rounded-lg text-xs font-medium transition-all flex items-center justify-center active:scale-[0.99] cursor-pointer ${
            engineType === 'byok'
              ? 'bg-white/[0.08] text-white shadow-xs font-semibold'
              : 'text-neutral-200 hover:text-white'
          }`}
        >
          <span className="truncate">Gemini BYOK</span>
        </button>

        <button
          type="button"
          onClick={() => setEngineType('local')}
          className={`py-2 px-2 rounded-lg text-xs font-medium transition-all flex items-center justify-center active:scale-[0.99] cursor-pointer ${
            engineType === 'local'
              ? 'bg-white/[0.08] text-white shadow-xs font-semibold'
              : 'text-neutral-200 hover:text-white'
          }`}
        >
          <span className="truncate">{t('settings_ai_local_rules')}</span>
        </button>
      </div>

      {/* 2. CLOUD AI (GEMINI) CONFIGURATION */}
      {engineType === 'byok' && (
        <div className="space-y-4 pb-5 mb-5 border-b border-white/[0.06] animate-in fade-in duration-150">
          {/* Model Tier Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-white">
                {t('settings_ai_select_model')}
              </label>
              <span className="text-xs text-neutral-200 font-normal">
                Google AI Studio API
              </span>
            </div>
            <CustomDarkSelect
              value={modelTier || DEFAULT_GEMINI_MODEL}
              options={cloudModelOptions}
              onChange={(val) => {
                keyTestRevision.current++;
                setModelTier(val);
                setTestResult({ status: null, message: '' });
              }}
              theme="dark"
              size="md"
              showSublabelInTrigger={true}
            />
          </div>

          {/* API Key Input & Verification */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-white">
                {t('settings_ai_key_label')}
              </label>
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-sky-300 hover:text-sky-200 flex items-center gap-1 transition-colors"
              >
                <span>{t('settings_ai_get_key')}</span>
                <ExternalLink size={11} />
              </a>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => { 
                    keyTestRevision.current++;
                    setApiKey(e.target.value);
                    setTestResult({ status: null, message: '' }); 
                  }}
                  placeholder="AIza... / AQ...."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-xl pl-3 pr-8 py-2 text-xs outline-none font-mono transition-colors border bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  title={t(showKey ? 'settings_ai_hide_key' : 'settings_ai_show_key')}
                  className="absolute right-2.5 top-2.5 text-neutral-200 hover:text-white transition-colors cursor-pointer"
                >
                  {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>

              {apiKey.trim() && (
                <button
                  type="button"
                  onClick={handleClearKey}
                  title={t('settings_ai_delete_key')}
                  className="p-2 rounded-xl text-xs font-medium border shrink-0 transition-all active:scale-95 bg-white/[0.03] hover:bg-white/[0.07] text-neutral-100 hover:text-white border-white/[0.08] cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>
              )}

              <button
                type="button"
                onClick={handleTestKey}
                disabled={isTestingKey || !apiKey.trim()}
                className="px-3 py-2 rounded-xl text-xs font-medium border shrink-0 transition-all active:scale-95 bg-white/[0.04] hover:bg-white/[0.08] text-white border-white/[0.08] disabled:bg-white/[0.02] disabled:text-neutral-300 disabled:border-white/[0.06] cursor-pointer flex items-center gap-1.5"
              >
                {isTestingKey ? <Loader2 size={13} className="animate-spin" /> : t('settings_ai_verify_key')}
              </button>
            </div>
          </div>

          {/* Inline Validation Status Badge */}
          {testResult.status && (
            <div className={`text-xs px-3 py-2 rounded-xl flex items-center gap-2 border ${
              testResult.status === 'valid' 
                ? 'bg-emerald-500/10 text-emerald-200 border-emerald-500/20' 
                : 'bg-rose-500/10 text-rose-200 border-rose-500/20'
            }`}>
              {testResult.status === 'valid' ? (
                <CheckCircle2 size={14} className="shrink-0 text-emerald-300" />
              ) : (
                <XCircle size={14} className="shrink-0 text-rose-300" />
              )}
              <span className="leading-tight font-normal">{testResult.message}</span>
            </div>
          )}

          {/* Security Guarantee Note */}
          <p className="text-xs leading-relaxed text-neutral-200 font-normal flex items-center gap-1.5 pt-1">
            <span>{t('settings_ai_key_security')}</span>
          </p>
        </div>
      )}

      <details className="border-t border-white/10 pt-4">
        <summary className="text-xs font-medium text-neutral-300 hover:text-white cursor-pointer">
          {t('settings_advanced_local')}
        </summary>
        <div className="space-y-4 pt-4">
          {builtInCard}
        <div className="space-y-4 pb-5 mb-5 border-b border-white/[0.06] animate-in fade-in duration-150">
          {/* Ollama connection settings */}
            <div className="space-y-3.5 pt-1 animate-in fade-in duration-150">
              {/* Dynamic Helper Text for currently selected engine */}
              <p className="text-xs text-neutral-200 font-normal leading-snug">
                {t('settings_ollama_desc')}
              </p>

              {/* Ollama Endpoint Input & Test Connection Button */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-white">
                  {t('settings_ollama_url')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={ollamaEndpoint}
                    onChange={(e) => setOllamaEndpoint(e.target.value)}
                    placeholder="http://localhost:11434"
                    autoComplete="off"
                    spellCheck={false}
                    className="flex-1 rounded-xl px-3 py-2 text-xs font-mono outline-none transition-colors border bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
                  />
                  <button
                    type="button"
                    onClick={handleTestOllamaConnection}
                    disabled={isTestingOllama || !ollamaEndpoint.trim()}
                    className="px-3 py-2 rounded-xl text-xs font-medium border shrink-0 transition-all active:scale-95 bg-white/[0.04] hover:bg-white/[0.08] text-white border-white/[0.08] disabled:bg-white/[0.02] disabled:text-neutral-300 disabled:border-white/[0.06] cursor-pointer flex items-center gap-1.5"
                  >
                    {isTestingOllama ? (
                      <Loader2 size={13} className="animate-spin text-sky-300" />
                    ) : (
                      <RefreshCw size={13} className="text-neutral-100" />
                    )}
                    <span>{t('settings_ollama_test')}</span>
                  </button>
                </div>
              </div>

              {/* Installed Model Dropdown / Manual Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-white">
                    {t('settings_ollama_model')}
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsManualOllamaInput(!isManualOllamaInput)}
                    className="text-xs font-medium text-neutral-200 hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Edit3 size={11} />
                    <span>{t(isManualOllamaInput ? 'settings_ollama_select_list' : 'settings_ollama_manual')}</span>
                  </button>
                </div>

                {!isManualOllamaInput && ollamaSelectOptions.length > 0 ? (
                  <CustomDarkSelect
                    value={ollamaModel || (ollamaSelectOptions[0]?.value ?? 'gemma2:9b')}
                    options={ollamaSelectOptions}
                    onChange={(val) => setOllamaModel(val)}
                    theme="dark"
                    size="md"
                    showSublabelInTrigger={false}
                  />
                ) : (
                  <div className="space-y-1">
                    <input
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      placeholder={t('settings_ollama_placeholder')}
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded-xl px-3 py-2 text-xs font-mono outline-none transition-colors border bg-white/[0.03] border-white/[0.08] text-white placeholder:text-neutral-300 focus:border-white/25"
                    />
                    {ollamaSelectOptions.length === 0 && (
                      <p className="text-xs text-neutral-200 font-normal">
                        {t('settings_ollama_hint')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Ollama Connection Status Badge & CORS / Mixed Content Help */}
              {ollamaStatus.status && (
                <div className={`text-xs px-3 py-2.5 rounded-xl border space-y-2 ${
                  ollamaStatus.status === 'connected'
                    ? 'bg-emerald-500/[0.06] text-emerald-200 border-emerald-500/20'
                    : 'bg-amber-500/[0.04] text-neutral-100 border-amber-500/25'
                }`}>
                  <div className="flex items-center gap-2 font-medium">
                    {ollamaStatus.status === 'connected' ? (
                      <CheckCircle2 size={13} className="shrink-0 text-emerald-300" />
                    ) : (
                      <AlertTriangle size={13} className="shrink-0 text-amber-300" />
                    )}
                    <span className="text-xs font-medium">{ollamaStatus.message}</span>
                  </div>

                  {ollamaStatus.status === 'error' && (
                    <div className="pt-2 border-t border-amber-500/20 text-xs leading-relaxed space-y-2 font-normal">
                      <div className="space-y-1">
                        <div className="text-neutral-100">
                          {t('settings_ollama_cors')}
                        </div>
                        <div className="px-2 py-1 rounded bg-white/[0.03] border border-white/[0.08] text-white font-mono text-xs select-all">
                          OLLAMA_ORIGINS="*" ollama serve
                        </div>
                      </div>
                      <p className="text-neutral-100 leading-relaxed pt-1.5 border-t border-white/[0.06]">
                        {t('settings_ollama_mixed_before')}{' '}
                        <code className="px-1 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-white font-mono text-xs select-all">
                          chrome://flags/#allow-insecure-localhost
                        </code>
                        {' '}{t('settings_ollama_mixed_after')}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Proactive HTTPS Mixed Content Advisory (Quiet Obsidian Style) */}
              {ollamaStatus.status !== 'error' &&
                ollamaStatus.status !== 'connected' &&
                typeof window !== 'undefined' &&
                window.location.protocol === 'https:' &&
                /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(ollamaEndpoint.trim()) && (
                  <div className="px-3 py-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.04] flex items-start gap-2">
                    <AlertTriangle size={13} className="shrink-0 text-amber-300 mt-0.5" />
                    <p className="text-xs text-neutral-100 font-normal leading-relaxed">
                      {t('settings_ollama_mixed_before')}{' '}
                      <code className="px-1 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-white font-mono text-xs select-all">
                        chrome://flags/#allow-insecure-localhost
                      </code>
                      {' '}{t('settings_ollama_mixed_after')}
                    </p>
                  </div>
                )}
            </div>
        </div>
        </div>
      </details>
    </div>
  );
};
