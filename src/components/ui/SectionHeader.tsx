import React from 'react';

export interface SectionHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  as?: 'h2' | 'h3' | 'h4';
  className?: string;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  description,
  action,
  as: Heading = 'h3',
  className = '',
}) => {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        <Heading className="text-xs font-semibold tracking-tight text-white">
          {title}
        </Heading>
        {description && (
          <p className="text-xs text-neutral-400 leading-relaxed mt-1">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};
