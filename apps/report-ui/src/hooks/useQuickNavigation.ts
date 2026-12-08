import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [modeActive, setModeActive] = useState(false);
  const modeActiveRef = useRef(false);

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

  const exitMode = useCallback(() => {
    modeActiveRef.current = false;
    setModeActive(false);
  }, []);

  useEffect(() => {
    if (!op?.accessibilityModeEnabled) {
      exitMode();
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isEditableTarget(event.target) || hasModalDialog()) return;

      const activating = event.ctrlKey && event.shiftKey &&
        !event.altKey && !event.metaKey && event.code === 'Space' &&
        !event.getModifierState?.('AltGraph');
      if (activating) {
        event.preventDefault();
        event.stopPropagation();
        modeActiveRef.current = true;
        setModeActive(true);
        op?.announceFocusGuidance(`quick-nav:activated:${Date.now()}`, t('quickNav.activated'), locale);
        return;
      }

      if (!modeActiveRef.current) return;
      if (event.key === 'Escape' || event.code === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        exitMode();
        op?.announceFocusGuidance(`quick-nav:closed:${Date.now()}`, t('quickNav.closed'), locale);
        return;
      }

      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      const target: QuickNavigationTarget | null = event.code === 'Digit1' || event.code === 'Numpad1'
        ? 'sidebar'
        : event.code === 'Digit2' || event.code === 'Numpad2'
          ? 'main'
          : event.code === 'Digit3' || event.code === 'Numpad3'
            ? 'reader'
            : null;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      exitMode();
      jump(target);
    };
    const onVoiceCommand = (event: Event) => {
      const target = (event as CustomEvent<{ type?: string; target?: QuickNavigationTarget }>).detail?.target;
      if (target === 'sidebar' || target === 'main' || target === 'reader') jump(target);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('raawix:voice-command', onVoiceCommand);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('raawix:voice-command', onVoiceCommand);
    };
  }, [exitMode, jump, locale, op, t]);

  return { jump, modeActive };
}
