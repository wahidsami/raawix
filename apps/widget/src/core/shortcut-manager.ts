/**
 * Desktop Quick Activation Shortcut Manager for Raawi X Widget (Mission 05.3-A)
 * 
 * Provides accessible, conflict-free desktop keyboard shortcut detection (Alt + R)
 * to open the Raawi Voice Assistant directly, even when the widget is minimized.
 * 
 * Technical Design & Accessibility Guarantees:
 * - Two-key ergonomic combination: Alt + R is shorter, faster, and avoids the Windows OS
 *   input-language switching conflict associated with Alt + Shift.
 * - Physical key matching: uses 'e.code === KeyR' so the shortcut operates identically
 *   regardless of whether the active OS keyboard layout is English, Arabic (101/102), or AZERTY.
 * - Secondary key character matching: supports 'r', 'R', and Arabic 'ق' as fallbacks.
 * - Hardware key repeat suppression: ignores repeated events ('e.repeat === true') when a key is held down.
 * - Modifier exclusivity: strictly enforces Alt without Shift, Ctrl or Meta (Win/Cmd), avoiding
 *   clashes with browser refresh (Ctrl+R / Ctrl+Shift+R), system commands, or OS language switching.
 * - Screen reader friendly: avoids reserved NVDA and JAWS modifier keys (NVDA / Insert / CapsLock).
 * - Form field safety: prevents default and stops propagation so no character insertion or menu activation occurs.
 * - Touch-only suppression: gracefully no-ops on touch-only mobile devices where physical keys do not exist.
 */

import type { StateManager } from './state';
import type { I18nManager } from './i18n';

export interface ShortcutConfig {
  code: string; // e.g. 'KeyR'
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  displayEn: string;
  displayAr: string;
}

export const DEFAULT_SHORTCUT: ShortcutConfig = {
  code: 'KeyR',
  altKey: true,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  displayEn: 'Alt + R',
  displayAr: 'Alt + R',
};

export function isDesktopPlatform(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
  // If device reports fine pointer (mouse/trackpad), treat as desktop/laptop
  const hasFinePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
  if (hasFinePointer) return true;
  // If touch-only device without fine pointer
  const isTouchOnly = 'ontouchstart' in window && navigator.maxTouchPoints && navigator.maxTouchPoints > 1 && !hasFinePointer;
  return !isTouchOnly;
}

export class ShortcutManager {
  private state: StateManager;
  private i18n: I18nManager;
  private onTrigger: (autoListen: boolean) => void;
  private config: ShortcutConfig = DEFAULT_SHORTCUT;

  constructor(
    state: StateManager,
    i18n: I18nManager,
    onTrigger: (autoListen: boolean) => void
  ) {
    this.state = state;
    this.i18n = i18n;
    this.onTrigger = onTrigger;
  }

  /**
   * Evaluates whether the given keyboard event matches the configured quick activation shortcut.
   */
  public matches(e: KeyboardEvent): boolean {
    const settings = this.state.getSettings();
    if (!settings.quickVoiceActivation) return false;

    // Suppress hardware key repeats when key is held down
    if (e.repeat) return false;

    // Reject standalone modifier key presses
    if (e.key === 'Alt' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') {
      return false;
    }

    // Strict modifier checking: Alt required; Shift, Ctrl & Meta strictly forbidden
    if (!e.altKey || e.shiftKey || e.ctrlKey || e.metaKey) {
      return false;
    }

    // Physical key code check (works identically on Arabic and English layouts)
    if (e.code === this.config.code) {
      return true;
    }

    // Secondary fallback character check (English 'r'/'R' or Arabic 'ق' on standard 101/102 Arabic layout)
    if (e.key) {
      const k = e.key.toLowerCase();
      if (k === 'r' || k === 'ق') {
        return true;
      }
    }

    return false;
  }

  /**
   * Processes a document-level keydown event.
   * If the shortcut matches, halts default browser behaviour and triggers the voice assistant.
   */
  public handleKeyDown(e: KeyboardEvent): boolean {
    if (this.matches(e)) {
      e.preventDefault();
      e.stopPropagation();

      const settings = this.state.getSettings();
      this.onTrigger(settings.quickVoiceAutoListen);
      return true;
    }
    return false;
  }

  public getShortcutDisplay(locale?: string): string {
    const isAr = (locale || this.state.getLocale()) === 'ar';
    return isAr ? this.config.displayAr : this.config.displayEn;
  }
}
