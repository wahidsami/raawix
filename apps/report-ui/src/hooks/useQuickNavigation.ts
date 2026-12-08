import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useLanguage } from './useLanguage';
import { useOptionalOperationalEvents } from '../context/OperationalEventContext';

export type QuickNavigationTarget = 'sidebar' | 'main' | 'reader';

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('[contenteditable="true"]'))));
}

function hasModalDialog(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

function isVisible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
}

function focusWithoutDuplicateGuidance(element: HTMLElement): void {
  element.setAttribute('data-voice-guidance', 'ignore');
  if (element.getAttribute('tabindex') === null && !element.matches('a[href], button, input, select, textarea')) {
    element.setAttribute('tabindex', '-1');
  }
  element.focus({ preventScroll: false });
  window.setTimeout(() => element.removeAttribute('data-voice-guidance'), 250);
}

function visibleSidebarLink(pathname: string, search: string): HTMLElement | null {
  const sidebars = Array.from(document.querySelectorAll<HTMLElement>('aside'));
  for (const aside of sidebars) {
    if (!isVisible(aside)) continue;
    const exact = Array.from(aside.querySelectorAll<HTMLElement>('nav a[href]')).find(
      (link) => link.getAttribute('href') === `${pathname}${search}`
    );
    const active = exact || aside.querySelector<HTMLElement>('nav a[aria-current="page"]');
    if (active && isVisible(active)) return active;
    const first = aside.querySelector<HTMLElement>('nav a[href]');
    if (first && isVisible(first)) return first;
  }
  return null;
}

export function useQuickNavigation(openMobileSidebar: () => void) {
  const { t } = useTranslation();
  const location = useLocation();
  const { language } = useLanguage();
  const op = useOptionalOperationalEvents();
  const locale: 'en' | 'ar' = language === 'ar' ? 'ar' : 'en';

  const announce = useCallback((target: QuickNavigationTarget, label: string) => {
    const message = target === 'sidebar'
      ? t('quickNav.sidebarAnnouncement', { section: label })
      : target === 'main'
        ? t('quickNav.mainAnnouncement', { title: label })
        : t('quickNav.readerAnnouncement');
    op?.announceFocusGuidance(`quick-nav:${target}:${Date.now()}`, message, locale);
  }, [locale, op, t]);

  const jump = useCallback((target: QuickNavigationTarget) => {
    if (target === 'sidebar') {
      let destination = visibleSidebarLink(location.pathname, location.search);
      if (!destination) {
        openMobileSidebar();
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            destination = visibleSidebarLink(location.pathname, location.search);
            if (!destination) return;
            focusWithoutDuplicateGuidance(destination);
            announce('sidebar', destination.getAttribute('aria-label') || destination.textContent?.trim() || t('quickNav.navigation'));
          });
        });
        return;
      }
      focusWithoutDuplicateGuidance(destination);
      announce('sidebar', destination.getAttribute('aria-label') || destination.textContent?.trim() || t('quickNav.navigation'));
      return;
    }

    if (target === 'main') {
      const main = document.querySelector<HTMLElement>('#main-content');
      const heading = main?.querySelector<HTMLElement>('h1');
      const destination = heading || main;
      if (!destination) return;
      focusWithoutDuplicateGuidance(destination);
      announce('main', heading?.textContent?.trim() || main?.getAttribute('aria-label') || t('quickNav.mainContent'));
      return;
    }

    const reader = document.querySelector<HTMLElement>('[data-content-reader-toolbar]');
    const destination = reader?.querySelector<HTMLElement>('[data-reader-primary], button:not([disabled])') || reader;
    if (!destination) return;
    focusWithoutDuplicateGuidance(destination);
    announce('reader', t('quickNav.readerControls'));
  }, [announce, location.pathname, location.search, openMobileSidebar, t]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.altKey || !event.shiftKey || event.metaKey || event.defaultPrevented || event.repeat) return;
      if (isEditableTarget(event.target) || hasModalDialog()) return;
      const target: QuickNavigationTarget | null = event.key === '1'
        ? 'sidebar'
        : event.key === '2'
          ? 'main'
          : event.key === '3'
            ? 'reader'
            : null;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      jump(target);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [jump]);

  return { jump };
}
