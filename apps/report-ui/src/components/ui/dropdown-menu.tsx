import { useState, useRef, useEffect, useId, createContext, useContext } from 'react';

interface DropdownMenuContextValue {
  closeMenu: (restoreFocus?: boolean) => void;
}

const DropdownMenuContext = createContext<DropdownMenuContextValue>({
  closeMenu: () => {},
});

interface DropdownMenuProps {
  trigger: React.ReactNode;
  triggerLabel?: string;
  children: React.ReactNode;
  align?: 'left' | 'right';
}

export function DropdownMenu({ trigger, triggerLabel, children, align = 'right' }: DropdownMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus) {
      window.setTimeout(() => triggerRef.current?.focus(), 0);
    }
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const focusTimer = window.setTimeout(() => {
      const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])');
      if (items && items.length > 0) {
        items[0].focus();
      }
    }, 0);

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
        return;
      }

      if (!menuRef.current) return;
      const items = Array.from(
        menuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
      );
      if (items.length === 0) return;

      const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[(currentIdx + 1) % items.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[(currentIdx - 1 + items.length) % items.length].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1].focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setIsOpen(true);
    }
  };

  return (
    <DropdownMenuContext.Provider value={{ closeMenu }}>
      <div className="relative" ref={dropdownRef}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          onKeyDown={handleTriggerKeyDown}
          className="focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 rounded-md"
          aria-label={triggerLabel}
          aria-expanded={isOpen}
          aria-haspopup="menu"
          aria-controls={isOpen ? menuId : undefined}
        >
          {trigger}
        </button>
        {isOpen && (
          <div
            id={menuId}
            ref={menuRef}
            className={`absolute z-50 mt-2 w-56 rounded-md bg-card border border-border shadow-md ${
              align === 'right' ? 'end-0' : 'start-0'
            }`}
            role="menu"
          >
            {children}
          </div>
        )}
      </div>
    </DropdownMenuContext.Provider>
  );
}

interface DropdownMenuItemProps {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
}

export function DropdownMenuItem({ children, onClick, className = '', disabled }: DropdownMenuItemProps) {
  const { closeMenu } = useContext(DropdownMenuContext);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        onClick?.();
        closeMenu(true);
      }}
      className={`w-full text-start px-4 py-2 text-sm text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none transition-colors first:rounded-t-md last:rounded-b-md ${className}`}
      role="menuitem"
    >
      {children}
    </button>
  );
}

interface DropdownMenuSeparatorProps {
  className?: string;
}

export function DropdownMenuSeparator({ className = '' }: DropdownMenuSeparatorProps) {
  return <div className={`h-px bg-border my-1 ${className}`} />;
}

interface DropdownMenuHeaderProps {
  children: React.ReactNode;
  className?: string;
}

export function DropdownMenuHeader({ children, className = '' }: DropdownMenuHeaderProps) {
  return (
    <div className={`px-4 py-2 text-xs font-semibold text-muted-foreground border-b border-border ${className}`}>
      {children}
    </div>
  );
}

