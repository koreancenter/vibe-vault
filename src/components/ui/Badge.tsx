import React from 'react';

export type BadgeVariant = 'default' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps {
  variant?: BadgeVariant;
  className?: string;
  children: React.ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: 'bg-white/[0.04] text-neutral-300 border-white/10',
  accent: 'bg-sky-500/10 text-sky-300 border-sky-400/25',
  success: 'bg-emerald-500/10 text-emerald-300 border-emerald-400/25',
  warning: 'bg-amber-500/10 text-amber-300 border-amber-400/25',
  danger: 'bg-rose-500/10 text-rose-300 border-rose-400/25',
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'default',
  className = '',
  children,
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-mono uppercase tracking-wider font-medium leading-none whitespace-nowrap shrink-0 ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
};
