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
  className = '',
}: PageHeaderProps) {
  return (
    <div className={`space-y-4 ${className}`}>
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-bold tracking-tight text-foreground truncate">{title}</h2>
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
