import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Check, Loader2, UploadCloud } from 'lucide-react';
import { AssetAccount, SupportedCurrency } from '../../../types';
import { formatCurrency, getAIEngineConfig, getAssetCategoryKo } from '../../../utils';
import { assertCloudScanSource } from '../../../scanValidation';
import { generateSecureId } from '../../../identifiers';
import { BaseModal, Badge, Button } from '../../ui';
import { fetchAiEndpoint } from '../../../ai/aiRequest';

export interface AssetScreenshotScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: AssetAccount[];
  currentCurrency: SupportedCurrency;
  onSaveScannedAsset: (account: AssetAccount, isNew: boolean) => Promise<void>;
  showToast: (message: string, type?: 'success' | 'error') => void;
}

export const AssetScreenshotScanModal: React.FC<AssetScreenshotScanModalProps> = ({
  isOpen,
  onClose,
  accounts,
  currentCurrency,
  onSaveScannedAsset,
  showToast,
}) => {
  const [isScanning, setIsScanning] = useState(false);
  const [scannedResult, setScannedResult] = useState<any | null>(null);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanTargetAccountId, setScanTargetAccountId] = useState<string>('new');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounterRef = useRef<number>(0);

  const handleResetAndClose = useCallback(() => {
    onClose();
    setScannedResult(null);
    setScanPreviewUrl(null);
  }, [onClose]);

  const processScreenshotFile = useCallback(
    async (file: File) => {
      setIsScanning(true);
      setScannedResult(null);

      const { sanitizeAndProcessImage, ImageSanitizationError } = await import('../../../security/imageSanitizer');

      try {
        const sanitized = await sanitizeAndProcessImage(file, {
          maxDimension: 1280,
          quality: 0.8,
          preferredMime: 'image/webp',
        });

        setScanPreviewUrl(sanitized.dataUrl);

        const engineConfig = getAIEngineConfig();
        const res = await fetchAiEndpoint('/api/parse-asset-screenshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image: sanitized.dataUrl,
            mimeType: sanitized.mimeType,
            engineConfig,
          }),
        });

        if (!res.ok) {
          throw new Error('자산 스크린샷 분석에 실패했습니다.');
        }

        const data = await res.json();
        assertCloudScanSource(
          data.source,
          '이미지에서 확인된 잔고가 없습니다. 잔고를 직접 입력해주세요.'
        );
        if (data?.asset) {
          setScannedResult(data.asset);
          const match = accounts.find(
            (a) =>
              a.institution.toLowerCase().includes(data.asset.institution.toLowerCase()) ||
              data.asset.institution.toLowerCase().includes(a.institution.toLowerCase())
          );
          setScanTargetAccountId(match ? match.id : 'new');
        }
      } catch (err: unknown) {
        console.error('Scan error:', err);
        if (err instanceof ImageSanitizationError) {
          let msg = err.message;
          if (err.code === 'SVG_XSS_DETECTED') {
            msg =
              'SVG 및 스크립트 벡터 형식은 XSS 보안 방지를 위해 차단되었습니다. 안전한 JPG, PNG, WebP 사진을 사용해주세요.';
          } else if (err.code === 'FILE_TOO_LARGE') {
            msg = '파일 용량이 너무 큽니다 (최대 15MB 제한).';
          }
          showToast(msg, 'error');
        } else {
          showToast(
            err instanceof Error ? err.message : '스크린샷 OCR 분석 중 오류가 발생했습니다.',
            'error'
          );
        }
      } finally {
        setIsScanning(false);
      }
    },
    [accounts, showToast]
  );

  useEffect(() => {
    if (!isOpen) return;

    const handlePaste = async (e: ClipboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;
      const hasImageItem = Array.from(items).some((it) => it.type.startsWith('image/'));
      if (hasImageItem) {
        e.preventDefault();
      }
      const { extractImageFileFromClipboard } = await import('../../../security/imageSanitizer');
      const file = extractImageFileFromClipboard(e);
      if (file) {
        processScreenshotFile(file);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [isOpen, processScreenshotFile]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processScreenshotFile(file);
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDraggingOver(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingOver) {
      setIsDraggingOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDraggingOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    dragCounterRef.current = 0;

    const { extractImageFileFromDataTransfer } = await import('../../../security/imageSanitizer');
    const file = extractImageFileFromDataTransfer(e.dataTransfer);
    if (file) {
      processScreenshotFile(file);
    } else {
      showToast('유효한 이미지 파일(JPG, PNG, WebP)만 업로드할 수 있습니다.', 'error');
    }
  };

  const handleConfirm = async () => {
    if (!scannedResult) return;

    if (scanTargetAccountId === 'new') {
      const newAcc: AssetAccount = {
        id: generateSecureId('acc'),
        institution: scannedResult.institution || '기타 금융기관',
        accountName: scannedResult.accountName || '스캔된 자산 계좌',
        assetType: scannedResult.assetType || 'BROKERAGE',
        currentBalance: scannedResult.currentBalance || 0,
        cashBalance: scannedResult.cashBalance,
        investedAssets: scannedResult.investedAssets,
        currency: scannedResult.currency || currentCurrency,
        lastUpdated: new Date().toISOString(),
        holdings: scannedResult.holdings,
        note: scannedResult.notes || 'AI 스크린샷 자동 파싱',
      };
      await onSaveScannedAsset(newAcc, true);
    } else {
      const target = accounts.find((a) => a.id === scanTargetAccountId);
      if (target) {
        const updatedTarget: AssetAccount = {
          ...target,
          currentBalance: scannedResult.currentBalance,
          cashBalance:
            scannedResult.cashBalance !== undefined ? scannedResult.cashBalance : target.cashBalance,
          investedAssets:
            scannedResult.investedAssets !== undefined
              ? scannedResult.investedAssets
              : target.investedAssets,
          holdings:
            scannedResult.holdings && scannedResult.holdings.length > 0
              ? scannedResult.holdings
              : target.holdings,
          lastUpdated: new Date().toISOString(),
        };
        await onSaveScannedAsset(updatedTarget, false);
      }
    }

    handleResetAndClose();
  };

  const footer = !scannedResult ? (
    <Button variant="secondary" size="md" fullWidth onClick={handleResetAndClose}>
      취소
    </Button>
  ) : (
    <div className="flex items-center gap-2.5">
      <Button variant="secondary" size="md" fullWidth onClick={() => setScannedResult(null)}>
        다시 스캔
      </Button>
      <Button variant="primary" size="md" fullWidth onClick={handleConfirm}>
        잔고 반영 확정
      </Button>
    </div>
  );

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={handleResetAndClose}
      title="계좌/증권 잔고 캡처 스캔"
      subtitle="Gemini 멀티모달 AI가 스크린샷에서 잔고를 자동 추출합니다."
      closeLabel="닫기"
      size="md"
      panelClassName="max-w-md"
      footer={footer}
    >
      {!scannedResult ? (
        <div className="space-y-4">
          <div
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border border-white/10 bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/25 rounded-2xl p-6 text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
              isDraggingOver ? 'border-white/40 bg-white/[0.06] scale-[1.01]' : ''
            }`}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImageUpload}
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              className="hidden"
            />

            {isScanning ? (
              <div className="py-6 flex flex-col items-center gap-3">
                <Loader2 size={28} className="animate-spin text-white" />
                <span className="text-sm font-semibold text-white">
                  Gemini 3.8 Flash가 계좌 잔고를 분석하고 있습니다...
                </span>
                <span className="text-xs text-neutral-400">
                  (1280px 자동 압축 · 메타데이터 자동 제거 완료)
                </span>
              </div>
            ) : scanPreviewUrl ? (
              <div className="relative w-full max-h-48 overflow-hidden rounded-xl">
                <img src={scanPreviewUrl} alt="Preview" className="w-full object-cover" />
              </div>
            ) : (
              <>
                <div
                  className={`w-12 h-12 rounded-full bg-white/[0.04] border border-white/10 text-neutral-300 flex items-center justify-center mx-auto mb-3 transition-transform ${
                    isDraggingOver ? 'scale-110' : ''
                  }`}
                >
                  <UploadCloud size={20} className={isDraggingOver ? 'animate-bounce' : ''} />
                </div>
                <p className="text-sm font-semibold text-white">
                  {isDraggingOver
                    ? '여기에 스크린샷을 놓으세요'
                    : '토스증권, 카카오페이증권, 은행 앱 캡처 업로드'}
                </p>
                <p className="text-xs text-neutral-400 mt-1">
                  드래그 앤 드롭 · 파일 선택 · 클립보드 붙여넣기(Cmd+V) 지원 (최대 15MB)
                </p>
              </>
            )}
          </div>

          <p className="text-[11px] text-neutral-500 text-center">
            이미지에 보이는 개인정보는 자동 마스킹되지 않습니다. 클라우드 OCR 사용 전 직접 가려주세요.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-white/10 bg-white/[0.02]">
            <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-white/10">
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                <Check size={14} /> AI 잔고 감지 완료
              </span>
              <Badge variant="default">
                정확도 {Math.round(scannedResult.confidenceScore * 100)}%
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[10px] text-neutral-400 block">금융기관</span>
                <span className="text-xs font-semibold text-white">{scannedResult.institution}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-400 block">계좌명</span>
                <span className="text-xs font-semibold text-white">{scannedResult.accountName}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-400 block">자산 유형</span>
                <span className="text-xs font-semibold text-white">
                  {getAssetCategoryKo(scannedResult.assetType)}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-400 block">추출된 총 잔고</span>
                <span className="text-sm font-semibold text-white tabular-nums">
                  {formatCurrency(
                    scannedResult.currentBalance,
                    scannedResult.currency || currentCurrency
                  )}
                </span>
              </div>
            </div>

            {(scannedResult.cashBalance !== undefined ||
              scannedResult.investedAssets !== undefined) && (
              <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-white/10 text-xs">
                {scannedResult.investedAssets !== undefined && (
                  <div>
                    <span className="text-[10px] text-neutral-400 block">투자 자산 평가액</span>
                    <span className="font-semibold text-emerald-400 tabular-nums">
                      {formatCurrency(
                        scannedResult.investedAssets,
                        scannedResult.currency || currentCurrency
                      )}
                    </span>
                  </div>
                )}
                {scannedResult.cashBalance !== undefined && (
                  <div>
                    <span className="text-[10px] text-neutral-400 block">예수금 / 현금</span>
                    <span className="font-semibold text-sky-400 tabular-nums">
                      {formatCurrency(
                        scannedResult.cashBalance,
                        scannedResult.currency || currentCurrency
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}

            {scannedResult.holdings && scannedResult.holdings.length > 0 && (
              <div className="mt-3 pt-3 border-t border-white/10">
                <span className="text-[10px] text-neutral-400 block mb-1.5">
                  인식된 보유 종목 ({scannedResult.holdings.length})
                </span>
                <div className="text-[11px] space-y-1 text-neutral-300">
                  {scannedResult.holdings.slice(0, 3).map((h: any, i: number) => (
                    <div key={i} className="flex justify-between">
                      <span>{h.name}</span>
                      <span className="font-medium text-white tabular-nums">
                        {formatCurrency(h.valuation, currentCurrency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="text-xs font-medium text-neutral-400 mb-1.5 block">
              반영할 대상 계좌 선택
            </label>
            <select
              value={scanTargetAccountId}
              onChange={(e) => setScanTargetAccountId(e.target.value)}
              className="w-full h-11 bg-white/[0.03] border border-white/10 rounded-xl px-3.5 text-sm text-white focus:border-white/30 focus:ring-0 outline-none transition-colors cursor-pointer"
            >
              <option value="new" className="bg-[#090A0D] text-white">
                + 신규 계좌로 등록하기
              </option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id} className="bg-[#090A0D] text-white">
                  {acc.institution} - {acc.accountName} (기존 ₩{acc.currentBalance.toLocaleString()})
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </BaseModal>
  );
};
