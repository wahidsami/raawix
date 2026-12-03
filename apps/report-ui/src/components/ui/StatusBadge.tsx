import { useTranslation } from 'react-i18next';

export type BadgeStatus =
  | 'completed'
  | 'running'
  | 'queued'
  | 'discovering'
  | 'paused'
  | 'failed'
  | 'canceled'
  | 'active'
  | 'inactive'
  | 'archived'
  | 'pass'
  | 'fail'
  | 'needs_review'
  | 'na'
  | string;

interface StatusBadgeProps {
  status: BadgeStatus;
  label?: string;
  className?: string;
}

const STATUS_STYLES: Record<string, string> = {
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/30',
  active: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/30',
  pass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/30',
  running: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-sky-500/30',
  discovering: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-sky-500/30',
  queued: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-amber-500/30',
  paused: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-amber-500/30',
  needs_review: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-amber-500/30',
  failed: 'bg-red-500/15 text-red-700 dark:text-red-300 ring-1 ring-red-500/30',
  fail: 'bg-red-500/15 text-red-700 dark:text-red-300 ring-1 ring-red-500/30',
  canceled: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 ring-1 ring-slate-500/30',
  archived: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 ring-1 ring-slate-500/30',
  inactive: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 ring-1 ring-slate-500/30',
  na: 'bg-muted text-muted-foreground ring-1 ring-border',
};

export function StatusBadge({ status, label, className = '' }: StatusBadgeProps) {
  const { t } = useTranslation();
  const normalized = (status || 'na').toLowerCase();
  const style = STATUS_STYLES[normalized] || STATUS_STYLES.na;

  const fallbackLabel = (() => {
    const scanKey = `scans.statusMap.${normalized}`;
    const translatedScan = t(scanKey);
    if (translatedScan && translatedScan !== scanKey) return translatedScan;
    if (normalized === 'needs_review') return t('common.needsReview');
    if (normalized === 'pass') return t('common.working');
    if (normalized === 'fail') return t('common.notWorking');
    if (normalized === 'na') return t('common.notApplicable');
    return status;
  })();

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${style} ${className}`}
    >
      {label || fallbackLabel}
    </span>
  );
}
