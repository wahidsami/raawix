import { useTranslation } from 'react-i18next';

interface LoadingSkeletonProps {
  variant?: 'table' | 'cards' | 'detail';
  rows?: number;
  className?: string;
}

export function LoadingSkeleton({ variant = 'table', rows = 5, className = '' }: LoadingSkeletonProps) {
  const { t } = useTranslation();

  if (variant === 'cards') {
    return (
      <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 ${className}`} aria-busy="true">
        <span className="sr-only">{t('common.loading')}</span>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="bg-card border border-border rounded-lg p-5 space-y-3 animate-pulse">
            <div className="h-4 w-24 bg-muted rounded" />
            <div className="h-8 w-16 bg-muted rounded" />
            <div className="h-3 w-32 bg-muted rounded" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'detail') {
    return (
      <div className={`space-y-4 animate-pulse ${className}`} aria-busy="true">
        <span className="sr-only">{t('common.loading')}</span>
        <div className="h-8 w-64 bg-muted rounded" />
        <div className="h-4 w-96 max-w-full bg-muted rounded" />
        <div className="bg-card border border-border rounded-lg p-6 space-y-3">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="h-4 bg-muted rounded w-full" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={`bg-card border border-border rounded-lg overflow-hidden animate-pulse ${className}`} aria-busy="true">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="h-11 bg-muted/60 border-b border-border" />
      <div className="divide-y divide-border">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="px-6 py-4 flex items-center gap-4">
            <div className="h-4 bg-muted rounded flex-1 max-w-[220px]" />
            <div className="h-4 bg-muted rounded w-24" />
            <div className="h-4 bg-muted rounded w-20 hidden sm:block" />
            <div className="h-4 bg-muted rounded w-28 hidden md:block" />
            <div className="h-6 bg-muted rounded-full w-20 ms-auto" />
          </div>
        ))}
      </div>
    </div>
  );
}
