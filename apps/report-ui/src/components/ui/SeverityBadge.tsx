import { useTranslation } from 'react-i18next';

export type SeverityLevel = 'critical' | 'serious' | 'important' | 'moderate' | 'minor' | 'low' | 'info' | string;

interface SeverityBadgeProps {
  severity: SeverityLevel;
  label?: string;
  className?: string;
}

const SEVERITY_STYLES: Record<string, string> = {
  critical: 'bg-red-500/15 text-red-700 dark:text-red-300 ring-1 ring-red-500/30',
  serious: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 ring-1 ring-orange-500/30',
  important: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 ring-1 ring-orange-500/30',
  moderate: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-amber-500/30',
  minor: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-sky-500/30',
  low: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-sky-500/30',
  info: 'bg-muted text-muted-foreground ring-1 ring-border',
};

export function SeverityBadge({ severity, label, className = '' }: SeverityBadgeProps) {
  const { t } = useTranslation();
  const normalized = (severity || 'info').toLowerCase();
  const style = SEVERITY_STYLES[normalized] || SEVERITY_STYLES.info;

  const translated = t(`severity.${normalized}`);
  const displayLabel = label || (translated !== `severity.${normalized}` ? translated : severity);

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium capitalize whitespace-nowrap ${style} ${className}`}
    >
      {displayLabel}
    </span>
  );
}
