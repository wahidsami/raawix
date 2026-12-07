import React, { useId } from 'react';
import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../hooks/useLanguage';

interface TableToolbarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchLabel?: string;
  searchDescription?: string;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  activeFilterCount?: number;
  onClearFilters?: () => void;
  className?: string;
}

export function TableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  searchLabel,
  searchDescription,
  filters,
  actions,
  activeFilterCount = 0,
  onClearFilters,
  className = '',
}: TableToolbarProps) {
  const { t } = useTranslation();
  const { isRTL } = useLanguage();
  const searchInputId = useId();
  const searchDescId = useId();
  const effectiveLabel = searchLabel || t('common.search');

  return (
    <div className={`flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between ${className}`}>
      <div className="flex flex-1 flex-wrap items-center gap-3 min-w-0">
        {onSearchChange !== undefined && (
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <label htmlFor={searchInputId} className="sr-only">
              {effectiveLabel}
            </label>
            <Search
              className={`w-4 h-4 text-muted-foreground absolute top-1/2 -translate-y-1/2 pointer-events-none ${
                isRTL ? 'right-3' : 'left-3'
              }`}
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              type="search"
              value={searchValue ?? ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder || t('common.search')}
              aria-describedby={searchDescription ? searchDescId : undefined}
              className={`w-full h-9 rounded-md border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
                isRTL ? 'pr-9 pl-3' : 'pl-9 pr-3'
              }`}
            />
            {searchDescription && (
              <span id={searchDescId} className="sr-only">
                {searchDescription}
              </span>
            )}
          </div>
        )}

        {filters}

        {activeFilterCount > 0 && onClearFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            aria-label={`${t('common.clear')} (${activeFilterCount})`}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-background text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('common.clear')}</span>
            <span aria-hidden="true" className="px-1.5 py-0.2 rounded-full bg-primary/15 text-primary">
              {activeFilterCount}
            </span>
          </button>
        )}
      </div>

      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
