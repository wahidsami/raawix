import React from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface AlertBannerProps {
  variant?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  message: string;
  action?: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_STYLES = {
  info: {
    container: 'bg-sky-500/10 border-sky-500/30 text-sky-900 dark:text-sky-200',
    icon: Info,
  },
  success: {
    container: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200',
    icon: CheckCircle2,
  },
  warning: {
    container: 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200',
    icon: AlertTriangle,
  },
  error: {
    container: 'bg-destructive/10 border-destructive/30 text-destructive',
    icon: AlertCircle,
  },
};

export function AlertBanner({
  variant = 'info',
  title,
  message,
  action,
  onDismiss,
  className = '',
}: AlertBannerProps) {
  const { t } = useTranslation();
  const config = VARIANT_STYLES[variant];
  const Icon = config.icon;

  return (
    <div
      role={variant === 'error' || variant === 'warning' ? 'alert' : 'status'}
      className={`border rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${config.container} ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <Icon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 text-sm">
          {title && <p className="font-semibold">{title}</p>}
          <p className={title ? 'mt-0.5 opacity-90' : ''}>{message}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('common.close')}
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
