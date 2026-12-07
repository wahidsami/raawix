import { useState, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../hooks/useLanguage';
import { getRouteTitle } from '../../utils/route-titles';
import Header from './Header';
import Sidebar from './Sidebar';
import ErrorBoundary from '../ErrorBoundary';
import { OperationalEventProvider } from '../../context/OperationalEventContext';
import { DashboardVoiceGuidanceProvider } from '../../context/DashboardVoiceGuidanceContext';

const SIDEBAR_STORAGE_KEY = 'raawix_sidebar_collapsed';

/**
 * AppShell - Enterprise Dashboard layout with collapsible sidebar,
 * responsive mobile drawer, standardized header, and skip-to-content support.
 */
export default function AdminLayout() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const previousPathnameRef = useRef<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const sectionTitle = getRouteTitle(location.pathname, language === 'ar' ? 'ar' : 'en');

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [sidebarCollapsed]);

  // Move focus to the destination page's primary heading (or <main> fallback) on genuine route transitions
  useEffect(() => {
    if (previousPathnameRef.current === null) {
      previousPathnameRef.current = location.pathname;
      return;
    }
    if (previousPathnameRef.current === location.pathname) {
      return;
    }
    previousPathnameRef.current = location.pathname;

    const mainEl = mainRef.current;
    if (!mainEl) return;

    mainEl.scrollTop = 0;

    if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
      return;
    }

    const heading = mainEl.querySelector<HTMLElement>('h1');
    const target = heading ?? mainEl;

    if (heading && !heading.hasAttribute('tabindex')) {
      heading.setAttribute('tabindex', '-1');
    }
    target.focus({ preventScroll: true });
  }, [location.pathname]);

  return (
    <OperationalEventProvider>
      <DashboardVoiceGuidanceProvider>
    <div className="min-h-screen bg-background flex overflow-x-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-md focus:bg-primary focus:text-primary-foreground focus:shadow-lg"
      >
        {t('common.skipToContent')}
      </a>

      {/* Sidebar - Desktop collapsible + Mobile drawer */}
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <Header
          mobileMenuOpen={mobileMenuOpen}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        {/* Content area */}
        <main
          ref={mainRef}
          id="main-content"
          tabIndex={-1}
          aria-label={sectionTitle}
          className="flex-1 overflow-x-hidden overflow-y-auto focus:outline-none"
        >
          <div className="p-4 sm:p-6 max-w-[1600px] mx-auto w-full min-w-0">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
      </DashboardVoiceGuidanceProvider>
    </OperationalEventProvider>
  );
}
