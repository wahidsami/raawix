import { useState, useEffect, useRef, useCallback } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../hooks/useLanguage';
import { getRouteTitle } from '../../utils/route-titles';
import Header from './Header';
import Sidebar from './Sidebar';
import ErrorBoundary from '../ErrorBoundary';
import { OperationalEventProvider } from '../../context/OperationalEventContext';
import { DashboardVoiceGuidanceProvider } from '../../context/DashboardVoiceGuidanceContext';
import { ContentReadingProvider } from '../../context/ContentReadingContext';
import { VoiceAssistantProvider } from '../../context/VoiceAssistantContext';
import ContentReadingToolbar from '../ContentReadingToolbar';
import QuickNavigation from '../QuickNavigation';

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
  const previousLocationRef = useRef<{ pathname: string; search: string } | null>(null);
  const pendingSidebarFocusRef = useRef(false);
  const pendingSidebarRafRef = useRef<number | null>(null);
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

  const focusMainContent = useCallback(() => {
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
  }, []);

  const handleSidebarNavigate = useCallback(() => {
    pendingSidebarFocusRef.current = true;
    if (pendingSidebarRafRef.current !== null) {
      cancelAnimationFrame(pendingSidebarRafRef.current);
    }
    pendingSidebarRafRef.current = requestAnimationFrame(() => {
      pendingSidebarRafRef.current = null;
      if (pendingSidebarFocusRef.current) {
        pendingSidebarFocusRef.current = false;
        focusMainContent();
      }
    });
  }, [focusMainContent]);

  useEffect(() => {
    return () => {
      if (pendingSidebarRafRef.current !== null) {
        cancelAnimationFrame(pendingSidebarRafRef.current);
      }
    };
  }, []);

  // Move focus to the destination page's primary heading (or <main> fallback) on initial entry,
  // route/query transitions, Back/Forward navigation, and same-route sidebar activation.
  useEffect(() => {
    const prev = previousLocationRef.current;
    previousLocationRef.current = { pathname: location.pathname, search: location.search };

    const fromSidebar = pendingSidebarFocusRef.current;
    if (fromSidebar) {
      pendingSidebarFocusRef.current = false;
      if (pendingSidebarRafRef.current !== null) {
        cancelAnimationFrame(pendingSidebarRafRef.current);
        pendingSidebarRafRef.current = null;
      }
    }

    const mainEl = mainRef.current;
    if (!mainEl) return;

    if (prev === null) {
      // On direct initial page load (location.key === 'default'), keep focus at the document start
      // so the skip-to-content link remains the first Tab stop; on SPA entry (e.g., from /login),
      // establish focus on the destination heading or main landmark.
      if (location.key !== 'default') {
        const active = document.activeElement;
        if (!active || active === document.body || active === document.documentElement || !mainEl.contains(active)) {
          focusMainContent();
        }
      }
      return;
    }

    const pathnameChanged = prev.pathname !== location.pathname;
    const searchChanged = prev.search !== location.search;
    const shouldFocus =
      pathnameChanged ||
      fromSidebar ||
      (searchChanged && !mainEl.contains(document.activeElement));

    if (shouldFocus) {
      focusMainContent();
    }
  }, [location.pathname, location.search, location.key, focusMainContent]);

  return (
    <OperationalEventProvider>
      <DashboardVoiceGuidanceProvider>
        <ContentReadingProvider>
          <VoiceAssistantProvider>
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
                onNavigate={handleSidebarNavigate}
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
                  className="flex-1 overflow-x-hidden overflow-y-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <div className="p-4 sm:p-6 max-w-[1600px] mx-auto w-full min-w-0">
                    <div className="mb-4 space-y-2">
                      <QuickNavigation openMobileSidebar={() => setMobileMenuOpen(true)} />
                      <ContentReadingToolbar />
                    </div>
                    <ErrorBoundary>
                      <Outlet />
                    </ErrorBoundary>
                  </div>
                </main>
              </div>
            </div>
          </VoiceAssistantProvider>
        </ContentReadingProvider>
      </DashboardVoiceGuidanceProvider>
    </OperationalEventProvider>
  );
}
