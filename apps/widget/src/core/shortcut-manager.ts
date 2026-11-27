/**
 * Desktop Quick Activation Shortcut Manager for Raawi X Widget (Mission 05.3-B)
 * 
 * Provides accessible, conflict-free desktop keyboard shortcut detection (Ctrl + F10)
 * to open the Raawi Voice Assistant directly, even when the widget is minimized.
 * 
 * Technical Design & Accessibility Guarantees:
 * - Two-key ergonomic combination: Ctrl + F10 avoids:
 *   1. NVIDIA & AMD GPU performance overlays (which bind Alt + R).
 *   2. Windows OS language switching (which binds Alt + Shift).
 *   3. Windows OS reserved system hotkeys (Win+R, Win+G, Alt+F4).
 *   4. Screen reader reserved reading keys (NVDA uses NVDA+..., JAWS uses Insert+...).
 * - Physical function key independence: F10 is a dedicated hardware function key (e.code === 'F10',
 *   e.key === 'F10') that functions identically across all keyboard layouts in the world
 *   (Arabic 101/102, English QWERTY, AZERTY, QWERTZ).
 * - Hardware key repeat suppression: ignores repeated events ('e.repeat === true') when held down.
 * - Modifier exclusivity: strictly enforces Ctrl without Alt, Shift or Meta (Win/Cmd), avoiding
 *   clashes with browser refresh (Ctrl+R / Ctrl+Shift+R), system commands, or DevTools.
 * - Form field safety: prevents default and stops propagation so no menu activation or character entry occurs.
 * - Touch-only suppression: gracefully no-ops on touch-only mobile devices where physical keys do not exist.
 */

import type { StateManager } from './state';
import type { I18nManager } from './i18n';

export interface ShortcutConfig {
  code: string; // e.g. 'F10'
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  displayEn: string;
  displayAr: string;
}

export const DEFAULT_SHORTCUT: ShortcutConfig = {
  code: 'F10',
  altKey: false,
  shiftKey: false,
  ctrlKey: true,
  metaKey: false,
  displayEn: 'Ctrl + F10',
  displayAr: 'Ctrl + F10',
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

    // Strict modifier checking: Ctrl required; Alt, Shift & Meta strictly forbidden
    if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) {
      return false;
    }

    // Physical key code or key name check for F10 (layout independent across Arabic and English)
    if (e.code === this.config.code || e.key === 'F10') {
      return true;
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
