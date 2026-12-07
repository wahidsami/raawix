import React from 'react';
import { Breadcrumbs, type BreadcrumbItem } from './Breadcrumbs';

interface PageHeaderProps {
  title: string;
  description?: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: React.ReactNode;
  secondaryActions?: React.ReactNode;
  filters?: React.ReactNode;
  tabs?: React.ReactNode;
  badge?: React.ReactNode;
  as?: 'h1' | 'h2';
  className?: string;
}

/**
 * Reusable standardized page header for Dashboard workspaces.
 */
export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  secondaryActions,
  filters,
  tabs,
  badge,
  as = 'h1',
  className = '',
}: PageHeaderProps) {
  const HeadingTag = as;
  return (
    <div className={`space-y-4 ${className}`}>
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <HeadingTag
              tabIndex={HeadingTag === 'h1' ? -1 : undefined}
              className={`text-2xl font-bold tracking-tight text-foreground truncate focus:outline-none ${
                HeadingTag === 'h1'
                  ? 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:rounded-sm'
                  : ''
              }`}
            >
              {title}
            </HeadingTag>
            {badge}
          </div>
          {description && (
            <p className="text-sm text-muted-foreground max-w-3xl">{description}</p>
          )}
        </div>

        {(secondaryActions || actions) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {secondaryActions}
            {actions}
          </div>
        )}
      </div>

      {filters && <div className="pt-1">{filters}</div>}
      {tabs && <div className="border-b border-border">{tabs}</div>}
    </div>
  );
}
