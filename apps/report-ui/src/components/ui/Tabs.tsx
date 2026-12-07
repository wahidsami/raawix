import React, { useId, useRef } from 'react';
import { useLanguage } from '../../hooks/useLanguage';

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
  orientation?: 'horizontal' | 'vertical';
  ariaLabel?: string;
  idPrefix?: string;
  className?: string;
}

export function Tabs({
  items,
  activeId,
  onChange,
  variant = 'underline',
  orientation = 'horizontal',
  ariaLabel,
  idPrefix,
  className = '',
}: TabsProps) {
  const { isRTL } = useLanguage();
  const autoId = useId();
  const effectiveIdPrefix = idPrefix || `tabs-${autoId.replace(/:/g, '')}`;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabledItems = items.filter((item) => !item.disabled);

  const handleKeyDown = (e: React.KeyboardEvent, currentIndex: number) => {
    const enabledIndices = items
      .map((item, idx) => (!item.disabled ? idx : -1))
      .filter((idx) => idx !== -1);
    if (enabledIndices.length === 0) return;

    const currentEnabledPos = enabledIndices.indexOf(currentIndex);
    let targetIndex: number | null = null;

    const nextKey = orientation === 'vertical' ? 'ArrowDown' : isRTL ? 'ArrowLeft' : 'ArrowRight';
    const prevKey = orientation === 'vertical' ? 'ArrowUp' : isRTL ? 'ArrowRight' : 'ArrowLeft';

    if (e.key === nextKey) {
      targetIndex = enabledIndices[(currentEnabledPos + 1) % enabledIndices.length];
    } else if (e.key === prevKey) {
      targetIndex = enabledIndices[(currentEnabledPos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (e.key === 'Home') {
      targetIndex = enabledIndices[0];
    } else if (e.key === 'End') {
      targetIndex = enabledIndices[enabledIndices.length - 1];
    }

    if (targetIndex !== null) {
      e.preventDefault();
      const targetItem = items[targetIndex];
      tabRefs.current[targetIndex]?.focus();
      onChange(targetItem.id);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation={orientation}
      className={`flex ${orientation === 'vertical' ? 'flex-col' : 'items-center'} gap-1 overflow-x-auto scrollbar-hide ${
        variant === 'underline' ? 'border-b border-border' : 'bg-muted p-1 rounded-lg border border-border'
      } ${className}`}
    >
      {items.map((item, idx) => {
        const isActive = item.id === activeId;
        const isFocusable = isActive || (!enabledItems.some((e) => e.id === activeId) && enabledItems[0]?.id === item.id);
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
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            id={`${effectiveIdPrefix}-tab-${item.id}`}
            type="button"
            role="tab"
            tabIndex={isFocusable && !item.disabled ? 0 : -1}
            aria-selected={isActive}
            aria-controls={`${effectiveIdPrefix}-panel-${item.id}`}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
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
              <>
                <span className="sr-only"> ({item.count})</span>
                <span
                  aria-hidden="true"
                  className={`px-1.5 py-0.5 rounded-full text-xs ${
                    isActive
                      ? 'bg-primary/15 text-emerald-800 dark:text-emerald-300 font-semibold'
                      : 'bg-background/80 text-muted-foreground'
                  }`}
                >
                  {item.count}
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
