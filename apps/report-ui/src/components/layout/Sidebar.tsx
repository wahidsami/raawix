import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../hooks/useLanguage';
import { useAuth } from '../../hooks/useAuth';
import {
  LayoutDashboard,
  ScanSearch,
  AlertTriangle,
  Map,
  BarChart3,
  Settings,
  Building2,
  Globe,
  Users,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  X,
  PlusCircle,
  Clock,
  FileSpreadsheet,
  Mail,
} from 'lucide-react';

export interface SidebarItem {
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  labelKey: string;
  adminOnly?: boolean;
  end?: boolean;
}

export interface NavSection {
  labelKey: string;
  items: SidebarItem[];
}

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNavigate?: () => void;
  enableNewScanNav?: boolean;
  enableReportsNav?: boolean;
}

export default function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onNavigate,
}: SidebarProps) {
  const { t } = useTranslation();
  const { isRTL } = useLanguage();
  const { user } = useAuth();
  const location = useLocation();
  const isAdmin = user?.role === 'admin';
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const navigatingFromDrawerRef = useRef(false);

  // Close mobile drawer on Escape, trap Tab focus, and restore focus on close (unless navigating)
  useEffect(() => {
    if (!mobileOpen) {
      if (navigatingFromDrawerRef.current) {
        navigatingFromDrawerRef.current = false;
        previousFocusRef.current = null;
      } else if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
      return;
    }

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseMobile();
        return;
      }
      if (e.key === 'Tab' && mobileDrawerRef.current) {
        const focusables = Array.from(
          mobileDrawerRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const filterItems = (items: SidebarItem[]) =>
    items.filter((item) => !item.adminOnly || isAdmin);

  // Working baseline navigation architecture (only genuinely functional routes)
  const sections: NavSection[] = [
    {
      labelKey: 'nav.sectionCore',
      items: filterItems([
        { path: '/', icon: LayoutDashboard, labelKey: 'nav.overview', end: true },
      ]),
    },
    {
      labelKey: 'nav.sectionWorkspace',
      items: filterItems([
        { path: '/sites', icon: Globe, labelKey: 'nav.websites' },
      ]),
    },
    {
      labelKey: 'nav.sectionScanning',
      items: filterItems([
        { path: '/scans', icon: ScanSearch, labelKey: 'nav.scans', end: true },
        { path: '/scans/new', icon: PlusCircle, labelKey: 'nav.newScan' },
        { path: '/public-assessments', icon: Mail, labelKey: 'nav.publicAssessments' },
      ]),
    },
    {
      labelKey: 'nav.sectionAccessibility',
      items: filterItems([
        { path: '/findings', icon: AlertTriangle, labelKey: 'nav.findings', end: true },
        { path: '/findings?status=needs_review', icon: Clock, labelKey: 'nav.needsReview' },
      ]),
    },
    {
      labelKey: 'nav.sectionDeliverables',
      items: filterItems([
        { path: '/reports', icon: FileSpreadsheet, labelKey: 'nav.reportsCenter' },
      ]),
    },
    {
      labelKey: 'nav.sectionInsightsTools',
      items: filterItems([
        { path: '/widget-analytics', icon: BarChart3, labelKey: 'nav.widgetAnalytics' },
        { path: '/assistive-maps', icon: Map, labelKey: 'nav.assistiveMaps' },
      ]),
    },
    {
      labelKey: 'nav.sectionAdministration',
      items: filterItems([
        { path: '/entities', icon: Building2, labelKey: 'nav.entities', adminOnly: true },
        { path: '/users', icon: Users, labelKey: 'nav.users', adminOnly: true },
        { path: '/settings', icon: Settings, labelKey: 'nav.settings' },
      ]),
    },
  ];

  const CollapseIcon = collapsed
    ? isRTL
      ? PanelRightOpen
      : PanelLeftOpen
    : isRTL
      ? PanelRightClose
      : PanelLeftClose;

  const isItemActive = (item: SidebarItem, routerIsActive: boolean) => {
    if (item.path === '/findings?status=needs_review') {
      return location.pathname === '/findings' && location.search.includes('status=needs_review');
    }
    if (item.path === '/findings') {
      return location.pathname === '/findings' && !location.search.includes('status=needs_review');
    }
    return routerIsActive;
  };

  const renderNavLinks = (isCollapsedMode: boolean, isMobileDrawer: boolean) => (
    <nav
      aria-label={isRTL ? 'التنقل الرئيسي' : 'Primary navigation'}
      className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 space-y-5"
    >
      {sections.map((section) => {
        if (section.items.length === 0) return null;
        return (
          <div key={section.labelKey}>
            {!isCollapsedMode ? (
              <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground truncate">
                {t(section.labelKey)}
              </p>
            ) : (
              <div className="my-2 mx-2 border-t border-border/60" aria-hidden="true" />
            )}
            <ul className="space-y-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                const label = t(item.labelKey);
                return (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      end={item.end}
                      onClick={() => {
                        if (isMobileDrawer) {
                          navigatingFromDrawerRef.current = true;
                          onCloseMobile();
                        }
                        onNavigate?.();
                      }}
                      title={isCollapsedMode ? label : undefined}
                      aria-label={label}
                      className={({ isActive }) => {
                        const active = isItemActive(item, isActive);
                        return `group relative flex items-center ${
                          isCollapsedMode ? 'justify-center px-2' : 'gap-3 px-3'
                        } py-2.5 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          active
                            ? 'bg-primary text-primary-foreground shadow-sm'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        }`;
                      }}
                    >
                      {({ isActive }) => {
                        const active = isItemActive(item, isActive);
                        return (
                          <>
                            <Icon className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                            {!isCollapsedMode && <span className="truncate">{label}</span>}
                            {isCollapsedMode && (
                              <span
                                role="tooltip"
                                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-50 whitespace-nowrap rounded-md bg-popover px-2.5 py-1 text-xs font-medium text-popover-foreground shadow-md border border-border opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity ${
                                  isRTL ? 'right-full mr-2' : 'left-full ml-2'
                                }`}
                              >
                                {label}
                              </span>
                            )}
                            {active && <span className="sr-only"> ({isRTL ? 'الصفحة الحالية' : 'current page'})</span>}
                          </>
                        );
                      }}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Desktop / Tablet Collapsible Sidebar */}
      <aside
        data-sidebar-desktop
        aria-label={isRTL ? 'الشريط الجانبي' : 'Sidebar'}
        className={`hidden md:flex flex-col shrink-0 h-screen sticky top-0 bg-card border-border ${
          isRTL ? 'border-l' : 'border-r'
        } transition-all duration-200 ease-in-out z-30 ${collapsed ? 'w-[72px]' : 'w-64'}`}
      >
        <div className="app-header-h flex items-center justify-between px-3 border-b border-border shrink-0">
          {!collapsed ? (
            <NavLink to="/" onClick={() => onNavigate?.()} className="flex items-center gap-2 min-w-0 px-1">
              <img src="/dashboardlogo.svg" alt={t('auth.logoAlt')} className="h-9 w-auto" />
            </NavLink>
          ) : (
            <NavLink
              to="/"
              onClick={() => onNavigate?.()}
              title="Raawi X"
              aria-label="Raawi X"
              className="mx-auto flex items-center justify-center w-9 h-9 rounded-lg bg-primary/10 text-primary font-bold text-sm"
            >
              RX
            </NavLink>
          )}

          {!collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={t('shell.collapseSidebar')}
              title={t('shell.collapseSidebar')}
              className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <CollapseIcon className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={t('shell.expandSidebar')}
              title={t('shell.expandSidebar')}
              className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <CollapseIcon className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {renderNavLinks(collapsed, false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          id="mobile-sidebar-drawer"
          className="fixed inset-0 z-50 md:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label={t('shell.openNavigation')}
        >
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/50 transition-opacity"
            onClick={onCloseMobile}
            aria-hidden="true"
          />

          {/* Drawer Panel (hugs inline-start: left in LTR, right in RTL) */}
          <aside
            data-sidebar-mobile
            ref={mobileDrawerRef}
            aria-label={t('shell.openNavigation')}
            className={`relative z-10 flex flex-col w-72 max-w-[85vw] h-full bg-card border-border shadow-xl me-auto ${
              isRTL ? 'border-l' : 'border-r'
            }`}
          >
            <div className="app-header-h flex items-center justify-between px-4 border-b border-border shrink-0">
              <NavLink
                to="/"
                onClick={() => {
                  navigatingFromDrawerRef.current = true;
                  onCloseMobile();
                  onNavigate?.();
                }}
                className="flex items-center gap-2 min-w-0"
              >
                <img src="/dashboardlogo.svg" alt={t('auth.logoAlt')} className="h-9 w-auto" />
              </NavLink>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={onCloseMobile}
                aria-label={t('shell.closeNavigation')}
                className="p-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {renderNavLinks(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
