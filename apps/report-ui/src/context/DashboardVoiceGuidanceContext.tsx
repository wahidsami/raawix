import React, { createContext, useContext, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../hooks/useLanguage';
import { useOptionalOperationalEvents } from './OperationalEventContext';
import { resolveFocusContext } from '../services/focus-context-resolver';
import { buildPageEntryGuidance } from '../services/page-guidance-registry';

const FOCUS_DEBOUNCE_MS = 100;
const POINTER_SUPPRESS_MS = 400;
const REPEAT_COOLDOWN_MS = 600;
const ROUTE_FOCUS_SUPPRESS_MS = 250;

export interface DashboardVoiceGuidanceContextValue {
  isVoiceGuidanceActive: boolean;
}

const DashboardVoiceGuidanceContext = createContext<DashboardVoiceGuidanceContextValue>({
  isVoiceGuidanceActive: false,
});

export function DashboardVoiceGuidanceProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { language } = useLanguage();
  const op = useOptionalOperationalEvents();

  const lastPointerDownAtRef = useRef<number>(0);
  const lastKeyDownAtRef = useRef<number>(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpokenRef = useRef<{ element: HTMLElement | null; text: string; at: number }>({
    element: null,
    text: '',
    at: 0,
  });
  const previousPathnameRef = useRef<string | null>(null);
  const suppressFocusUntilRef = useRef<number>(0);

  const preferences = op?.preferences;
  const muted = op?.muted ?? false;
  const isVoiceGuidanceActive = Boolean(
    op?.accessibilityModeEnabled && preferences?.enabled && preferences?.deliveryMode === 'full_guidance' && !muted
  );

  const opRef = useRef(op);
  opRef.current = op;
  const dashboardLocale: 'en' | 'ar' = language === 'ar' ? 'ar' : 'en';
  const localeRef = useRef<'en' | 'ar'>(dashboardLocale);
  localeRef.current =
    preferences?.language === 'en' || preferences?.language === 'ar'
      ? preferences.language
      : dashboardLocale;

  // Cancel pending focus debounce whenever guidance is disabled or muted
  useEffect(() => {
    if (!isVoiceGuidanceActive && debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, [isVoiceGuidanceActive]);

  // Page-entry guidance on genuine SPA route transitions
  useEffect(() => {
    if (previousPathnameRef.current === null) {
      previousPathnameRef.current = location.pathname;
      return;
    }
    if (previousPathnameRef.current === location.pathname) {
      return;
    }
    previousPathnameRef.current = location.pathname;

    const currentOp = opRef.current;
    if (
      !currentOp ||
      !currentOp.preferences.enabled ||
      currentOp.preferences.deliveryMode !== 'full_guidance' ||
      !currentOp.preferences.guidance.pageEntry ||
      currentOp.muted
    ) {
      return;
    }

    // Prevent the programmatic route-heading focus from double-speaking right after page-entry summary
    suppressFocusUntilRef.current = Date.now() + ROUTE_FOCUS_SUPPRESS_MS;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const summary = buildPageEntryGuidance(
      location.pathname,
      localeRef.current,
      currentOp.preferences.detail,
      currentOp.activeOperations
    );
    currentOp.announceFocusGuidance(`page-entry:${location.pathname}:${Date.now()}`, summary, localeRef.current);
  }, [location.pathname]);

  // Centralized document-level focusin, change, pointerdown, and keydown listeners
  useEffect(() => {
    if (!isVoiceGuidanceActive) return;
    const handlePointerDown = () => {
      lastPointerDownAtRef.current = Date.now();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      lastKeyDownAtRef.current = Date.now();
      if (e.key === 'Escape') {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        opRef.current?.stopSpeaking();
      }
    };

    const scheduleFocusAnnouncement = (target: HTMLElement, fromChange = false) => {
      const currentOp = opRef.current;
      if (
        !currentOp ||
        !currentOp.preferences.enabled ||
        currentOp.preferences.deliveryMode !== 'full_guidance' ||
        !currentOp.preferences.guidance.focusedControls ||
        currentOp.muted
      ) {
        return;
      }

      const now = Date.now();
      if (!fromChange && now < suppressFocusUntilRef.current) {
        return;
      }

      // Suppress unsolicited focus speech caused by mouse/touch clicks
      if (!fromChange && now - lastPointerDownAtRef.current < POINTER_SUPPRESS_MS && lastPointerDownAtRef.current > lastKeyDownAtRef.current) {
        return;
      }

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        const latestOp = opRef.current;
        if (
          !latestOp ||
          !latestOp.preferences.enabled ||
          latestOp.preferences.deliveryMode !== 'full_guidance' ||
          !latestOp.preferences.guidance.focusedControls ||
          latestOp.muted
        ) {
          return;
        }

        const resolved = resolveFocusContext(target, {
          locale: localeRef.current,
          detail: latestOp.preferences.detail,
          includeState: latestOp.preferences.guidance.controlState,
          includeInstructions: latestOp.preferences.guidance.formErrors,
          includeErrors: latestOp.preferences.guidance.formErrors,
          includeTableContext: latestOp.preferences.guidance.tableContext,
        });

        if (!resolved) return;

        const ts = Date.now();
        if (
          !fromChange &&
          lastSpokenRef.current.element === target &&
          lastSpokenRef.current.text === resolved.announcement &&
          ts - lastSpokenRef.current.at < REPEAT_COOLDOWN_MS
        ) {
          return;
        }

        lastSpokenRef.current = { element: target, text: resolved.announcement, at: ts };
        latestOp.announceFocusGuidance(
          `focus:${ts}:${resolved.role}`,
          resolved.announcement,
          localeRef.current
        );
      }, fromChange ? 40 : FOCUS_DEBOUNCE_MS);
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      scheduleFocusAnnouncement(target, false);
    };

    const handleChange = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLInputElement && (target.type === 'checkbox' || target.type === 'radio' || target.type === 'range'))
      ) {
        scheduleFocusAnnouncement(target, true);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('change', handleChange, true);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('change', handleChange, true);
    };
  }, [isVoiceGuidanceActive]);

  return (
    <DashboardVoiceGuidanceContext.Provider
      value={{ isVoiceGuidanceActive }}
    >
      {children}
    </DashboardVoiceGuidanceContext.Provider>
  );
}

export function useDashboardVoiceGuidance(): DashboardVoiceGuidanceContextValue {
  return useContext(DashboardVoiceGuidanceContext);
}
