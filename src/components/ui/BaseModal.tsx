import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type BaseModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl';

export interface BaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  kicker?: React.ReactNode;
  headerIcon?: React.ReactNode;
  headerActions?: React.ReactNode;
  subHeader?: React.ReactNode;
  footer?: React.ReactNode;
  size?: BaseModalSize;
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  closeDisabled?: boolean;
  closeLabel?: string;
  closeButtonId?: string;
  titleId?: string;
  panelId?: string;
  zIndexClass?: string;
  panelClassName?: string;
  headerClassName?: string;
  bodyClassName?: string;
  footerClassName?: string;
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<BaseModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-xl',
  xl: 'max-w-2xl',
  '2xl': 'max-w-4xl',
};

// Reference-counted body scroll lock to support nested modals safely
let activeModalLocks = 0;
let previousBodyOverflow = '';

function lockBodyScroll() {
  if (typeof document === 'undefined') return;
  if (activeModalLocks === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeModalLocks += 1;
}

function unlockBodyScroll() {
  if (typeof document === 'undefined') return;
  activeModalLocks = Math.max(0, activeModalLocks - 1);
  if (activeModalLocks === 0) {
    document.body.style.overflow = previousBodyOverflow;
  }
}

export const BaseModal: React.FC<BaseModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  kicker,
  headerIcon,
  headerActions,
  subHeader,
  footer,
  size = 'md',
  closeOnBackdropClick = true,
  closeOnEscape = true,
  closeDisabled = false,
  closeLabel = '닫기',
  closeButtonId,
  titleId,
  panelId,
  zIndexClass = 'z-[110]',
  panelClassName = '',
  headerClassName = '',
  bodyClassName = '',
  footerClassName = '',
  children,
}) => {
  const generatedId = useId();
  const resolvedTitleId = titleId || generatedId;

  useEffect(() => {
    if (!isOpen) return;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !closeOnEscape || closeDisabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeOnEscape, closeDisabled, onClose]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-4 animate-in fade-in duration-150`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={resolvedTitleId}
      onClick={closeOnBackdropClick && !closeDisabled ? onClose : undefined}
    >
      <div
        id={panelId}
        className={`w-full ${SIZE_CLASSES[size]} max-h-[88dvh] flex flex-col bg-[#090A0D] border border-white/10 rounded-2xl overflow-hidden text-neutral-100 antialiased shadow-2xl animate-in fade-in zoom-in-95 duration-150 ${panelClassName}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header
          className={`flex items-start justify-between gap-4 px-6 py-5 border-b border-white/10 shrink-0 ${headerClassName}`}
        >
          <div className="flex items-start gap-3 min-w-0">
            {headerIcon && <div className="shrink-0 mt-0.5">{headerIcon}</div>}
            <div className="min-w-0">
              {kicker && (
                <div className="font-mono text-[10px] tracking-[0.18em] uppercase text-sky-300 mb-1">
                  {kicker}
                </div>
              )}
              <h2
                id={resolvedTitleId}
                className="text-base font-semibold text-white tracking-tight leading-snug"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs text-neutral-400 leading-relaxed mt-1">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              id={closeButtonId}
              type="button"
              onClick={onClose}
              disabled={closeDisabled}
              aria-label={closeLabel}
              className="w-9 h-9 -mr-1.5 -mt-1 rounded-lg border border-transparent hover:border-white/10 hover:bg-white/[0.06] text-neutral-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Optional Sub-Header (sticky tabs, banners, progress bars) */}
        {subHeader && <div className="shrink-0">{subHeader}</div>}

        {/* Scrollable Body */}
        <div
          className={`flex-1 overflow-y-auto overscroll-contain px-6 py-5 scrollbar-none [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${bodyClassName}`}
        >
          {children}
        </div>

        {/* Optional Sticky Footer */}
        {footer && (
          <footer
            className={`px-6 py-4 border-t border-white/10 shrink-0 bg-[#090A0D] ${footerClassName}`}
          >
            {footer}
          </footer>
        )}
      </div>
    </div>
  );

  return typeof document === 'undefined'
    ? modalContent
    : createPortal(modalContent, document.body);
};
