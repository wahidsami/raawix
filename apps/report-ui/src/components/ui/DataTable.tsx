import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import TablePagination from '../TablePagination';
import { LoadingSkeleton } from './LoadingSkeleton';
import { EmptyState } from './EmptyState';
import { AlertBanner } from './AlertBanner';

export interface DataTableColumn<T> {
  id: string;
  header: string;
  accessor?: (row: T) => React.ReactNode;
  sortable?: boolean;
  sortKey?: string;
  align?: 'start' | 'center' | 'end';
  widthClass?: string;
  hideOnMobile?: boolean;
}

export interface DataTablePaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyState?: {
    icon?: React.ComponentType<{ className?: string }>;
    title: string;
    description?: string;
    action?: React.ReactNode;
  };
  toolbar?: React.ReactNode;
  sortField?: string;
  sortDirection?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  pagination?: DataTablePaginationProps;
  ariaLabel?: string;
  className?: string;
}

export function DataTable<T>({
  data,
  columns,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  emptyState,
  toolbar,
  sortField,
  sortDirection = 'asc',
  onSort,
  pagination,
  ariaLabel,
  className = '',
}: DataTableProps<T>) {
  const { t } = useTranslation();
  const alignClass = (align?: 'start' | 'center' | 'end') => {
    if (align === 'center') return 'text-center';
    if (align === 'end') return 'text-end';
    return 'text-start';
  };

  const renderSortIcon = (key: string) => {
    if (sortField !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 opacity-50 shrink-0" aria-hidden="true" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    );
  };

  return (
    <div className={`space-y-4 min-w-0 ${className}`}>
      {toolbar}

      {error && (
        <AlertBanner
          variant="error"
          message={error}
          action={
            onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="px-3 py-1.5 rounded-md bg-background border border-border text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                {t('common.retry', 'Retry')}
              </button>
            ) : undefined
          }
        />
      )}

      {loading ? (
        <LoadingSkeleton variant="table" rows={5} />
      ) : data.length === 0 ? (
        emptyState ? (
          <EmptyState
            icon={emptyState.icon}
            title={emptyState.title}
            description={emptyState.description}
            action={emptyState.action}
          />
        ) : null
      ) : (
        <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table
              aria-label={ariaLabel}
              className="raawi-data-table w-full divide-y divide-border text-sm"
            >
              <thead className="bg-muted/50">
                <tr>
                  {columns.map((col) => {
                    const key = col.sortKey || col.id;
                    const isSorted = col.sortable && sortField === key;
                    const ariaSort = col.sortable
                      ? isSorted
                        ? sortDirection === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                      : undefined;

                    return (
                      <th
                        key={col.id}
                        scope="col"
                        aria-sort={ariaSort}
                        className={`px-3.5 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap ${alignClass(
                          col.align
                        )} ${col.widthClass || ''} ${col.hideOnMobile ? 'hidden md:table-cell' : ''}`}
                      >
                        {col.sortable && onSort ? (
                          <button
                            type="button"
                            onClick={() => onSort(key)}
                            className={`inline-flex items-center gap-1.5 hover:text-foreground transition-colors ${
                              col.align === 'center' ? 'justify-center' : ''
                            }`}
                          >
                            <span>{col.header}</span>
                            {renderSortIcon(key)}
                          </button>
                        ) : (
                          col.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {data.map((row) => (
                  <tr
                    key={rowKey(row)}
                    data-reader-row-id={rowKey(row)}
                    className="hover:bg-muted/40 transition-colors"
                  >
                    {columns.map((col) => (
                      <td
                        key={col.id}
                        className={`px-3.5 py-3 align-middle ${alignClass(col.align)} ${
                          col.widthClass || ''
                        } ${col.hideOnMobile ? 'hidden md:table-cell' : ''}`}
                      >
                        {col.accessor ? col.accessor(row) : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pagination && pagination.totalItems > 0 && (
            <TablePagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              pageSize={pagination.pageSize}
              onPageChange={pagination.onPageChange}
              onPageSizeChange={pagination.onPageSizeChange}
            />
          )}
        </div>
      )}
    </div>
  );
}
