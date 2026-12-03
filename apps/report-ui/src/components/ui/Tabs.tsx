import React from 'react';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
}

interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  variant?: 'underline' | 'pills';
  className?: string;
}

export function Tabs({ items, activeId, onChange, variant = 'underline', className = '' }: TabsProps) {
  return (
    <div
      role="tablist"
      className={`flex items-center gap-1 overflow-x-auto scrollbar-hide ${
        variant === 'underline' ? 'border-b border-border' : 'bg-muted p-1 rounded-lg border border-border'
      } ${className}`}
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        const Icon = item.icon;
        const base =
          'inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:pointer-events-none';

        const variantClass =
          variant === 'underline'
            ? `border-b-2 -mb-px ${
                isActive
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
              }`
            : `rounded-md ${
                isActive
                  ? 'bg-card text-foreground font-semibold border border-primary/40 shadow-sm ring-1 ring-primary/20'
                  : 'border border-transparent text-muted-foreground hover:text-foreground hover:bg-background/60'
              }`;

        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={`${base} ${variantClass}`}
          >
            {Icon && (
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  variant === 'pills' && isActive ? 'text-primary' : ''
                }`}
                aria-hidden="true"
              />
            )}
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-xs ${
                  isActive
                    ? 'bg-primary/15 text-emerald-800 dark:text-emerald-300 font-semibold'
                    : 'bg-background/80 text-muted-foreground'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
