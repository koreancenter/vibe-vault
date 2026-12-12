import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { DEVELOPED_APPS, FAMILY_SITES, OPERATOR_INFO } from '../siteLinks';
import { useI18n } from '../i18n';
import { BaseModal, Badge, Button, SectionHeader } from './ui';

export interface DeveloperInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DeveloperInfoModal: React.FC<DeveloperInfoModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { language } = useI18n();
  const isKo = language === 'ko';

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      zIndexClass="z-[120]"
      titleId="developer-info-title"
      title={isKo ? '개발자 정보' : 'Developer Info'}
      subtitle={
        isKo
          ? 'Vibe Vault 운영 주체 및 관련 프로젝트 네트워크'
          : 'Vibe Vault operator & ecosystem directory'
      }
      closeLabel={isKo ? '닫기' : 'Close'}
      bodyClassName="space-y-7"
      footer={
        <div className="flex flex-col-reverse gap-3 items-center sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[11px] text-neutral-500 sm:text-neutral-400 text-center sm:text-left whitespace-nowrap">
            © 2026 Vibe Vault ·{' '}
            <a
              href="https://nettodot.org"
              target="_blank"
              rel="noopener noreferrer"
              className="text-neutral-400 sm:text-neutral-300 hover:text-white underline underline-offset-2 decoration-white/20 transition-colors"
            >
              Net-to-Dot Movement
            </a>
          </p>
          <Button variant="primary" size="sm" onClick={onClose} className="w-full sm:w-auto">
            {isKo ? '닫기' : 'Close'}
          </Button>
        </div>
      }
    >
      {/* Operator / Developer */}
      <section className="space-y-3">
        <SectionHeader
          title={isKo ? '운영 및 개발' : 'Operator & Developer'}
          action={<Badge variant="accent">Local-First</Badge>}
        />
        <div className="space-y-1 text-xs leading-relaxed">
          <p className="text-sm font-semibold text-white">
            {OPERATOR_INFO.organization}
          </p>
          <p className="text-neutral-300">{OPERATOR_INFO.partner}</p>
          <p className="pt-0.5">
            <a
              href={`mailto:${OPERATOR_INFO.email}`}
              className="font-mono text-xs text-neutral-300 hover:text-white underline underline-offset-4 decoration-white/25 transition-colors"
            >
              {OPERATOR_INFO.email}
            </a>
          </p>
        </div>
      </section>

      {/* Developed Apps */}
      <section className="pt-6 border-t border-white/10 space-y-3.5">
        <SectionHeader
          title={isKo ? '개발 앱' : 'Developed Apps'}
          action={<Badge variant="default">{DEVELOPED_APPS.length} Apps</Badge>}
        />
        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 text-xs">
          {DEVELOPED_APPS.map((item) => (
            <li key={item.href}>
              <a
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-1 text-neutral-200 hover:text-white font-medium transition-colors"
              >
                <span className="truncate group-hover:underline underline-offset-4 decoration-white/30">
                  {item.label}
                </span>
                <ArrowUpRight
                  size={12}
                  className="text-neutral-500 group-hover:text-white transition-colors shrink-0"
                  aria-hidden="true"
                />
              </a>
            </li>
          ))}
        </ul>
      </section>

      {/* Family Sites */}
      <section className="pt-6 border-t border-white/10 space-y-3.5">
        <SectionHeader
          title={isKo ? '패밀리 사이트' : 'Family Sites'}
          action={<Badge variant="default">{FAMILY_SITES.length} Sites</Badge>}
        />
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
          {FAMILY_SITES.map((item) => (
            <li key={item.href}>
              <a
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-1 text-neutral-200 hover:text-white font-medium transition-colors"
              >
                <span className="truncate group-hover:underline underline-offset-4 decoration-white/30">
                  {item.label}
                </span>
                <ArrowUpRight
                  size={12}
                  className="text-neutral-500 group-hover:text-white transition-colors shrink-0"
                  aria-hidden="true"
                />
              </a>
            </li>
          ))}
        </ul>
      </section>
    </BaseModal>
  );
};

export default DeveloperInfoModal;
