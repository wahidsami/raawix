/**
 * Desktop Quick Activation Shortcut Manager for Raawi X Widget (Mission 05.3-B & Mission 04.2-B)
 * 
 * Provides accessible, conflict-free desktop keyboard shortcut detection:
 * 1. Ctrl + F10: Direct Voice Assistant Activation (Mission 05.3-B)
 * 2. Ctrl + F9: Independent Reader & Accessibility Widget Activation (Mission 04.2-B)
 * 
 * Technical Design & Accessibility Guarantees:
 * - Two-key ergonomic combinations:
 *   - Ctrl + F10 (Voice): avoids NVIDIA/AMD overlays (Alt+R), Windows language switch (Alt+Shift),
 *     and browser refresh/DevTools.
 *   - Ctrl + F9 (Reader): dedicated hardware function key adjacent to F10, avoids GPU recording (Alt+F9)
 *     and screen-reader cursor keys (NVDA/JAWS), does not conflict with browsers (Chrome/Edge/Firefox).
 * - Physical function key independence: F9 and F10 function identically across all keyboard layouts
 *   (Arabic 101/102, English QWERTY, AZERTY, QWERTZ).
 * - Hardware key repeat suppression: ignores repeated events ('e.repeat === true') when held down.
 * - Modifier exclusivity: strictly enforces Ctrl without Alt, Shift, or Meta (Win/Cmd).
 * - Form field safety: prevents default and stops propagation so no text input or browser action occurs.
 * - Touch-only suppression: gracefully no-ops on touch-only mobile devices where physical keys do not exist.
 */

import type { StateManager } from './state';
import type { I18nManager } from './i18n';

export interface ShortcutConfig {
  code: string; // e.g. 'F10', 'F9'
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  displayEn: string;
  displayAr: string;
}

export const DEFAULT_VOICE_SHORTCUT: ShortcutConfig = {
  code: 'F10',
  altKey: false,
  shiftKey: false,
  ctrlKey: true,
  metaKey: false,
  displayEn: 'Ctrl + F10',
  displayAr: 'Ctrl + F10',
};

export const DEFAULT_READER_SHORTCUT: ShortcutConfig = {
  code: 'F9',
  altKey: false,
  shiftKey: false,
  ctrlKey: true,
  metaKey: false,
  displayEn: 'Ctrl + F9',
  displayAr: 'Ctrl + F9',
};

// Backward-compatible alias
export const DEFAULT_SHORTCUT = DEFAULT_VOICE_SHORTCUT;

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
  private onTriggerVoice: (autoListen: boolean) => void;
  private onTriggerReader?: () => void;
  private voiceConfig: ShortcutConfig = DEFAULT_VOICE_SHORTCUT;
  private readerConfig: ShortcutConfig = DEFAULT_READER_SHORTCUT;

  constructor(
    state: StateManager,
    i18n: I18nManager,
    onTriggerVoice: (autoListen: boolean) => void,
    onTriggerReader?: () => void
  ) {
    this.state = state;
    this.i18n = i18n;
    this.onTriggerVoice = onTriggerVoice;
    this.onTriggerReader = onTriggerReader;
  }

  /**
   * Evaluates whether the given keyboard event matches the voice activation shortcut (Ctrl + F10).
   */
  public matchesVoice(e: KeyboardEvent): boolean {
    const settings = this.state.getSettings();
    if (!settings.quickVoiceActivation) return false;

    if (e.repeat) return false;
    if (e.key === 'Alt' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') {
      return false;
    }
    if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) {
      return false;
    }
    return e.code === this.voiceConfig.code || e.key === 'F10';
  }

  /**
   * Backward-compatible alias for matchesVoice.
   */
  public matches(e: KeyboardEvent): boolean {
    return this.matchesVoice(e);
  }

  /**
   * Evaluates whether the given keyboard event matches the reader/widget activation shortcut (Ctrl + F9).
   */
  public matchesReader(e: KeyboardEvent): boolean {
    const settings = this.state.getSettings();
    if (settings.quickReaderActivation === false) return false;

    if (e.repeat) return false;
    if (e.key === 'Alt' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') {
      return false;
    }
    if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) {
      return false;
    }
    return e.code === this.readerConfig.code || e.key === 'F9';
  }

  /**
   * Processes a document-level keydown event.
   */
  public handleKeyDown(e: KeyboardEvent): boolean {
    if (this.matchesVoice(e)) {
      e.preventDefault();
      e.stopPropagation();
      const settings = this.state.getSettings();
      this.onTriggerVoice(settings.quickVoiceAutoListen);
      return true;
    }

    if (this.matchesReader(e)) {
      e.preventDefault();
      e.stopPropagation();
      if (this.onTriggerReader) {
        this.onTriggerReader();
      }
      return true;
    }

    return false;
  }

  public getShortcutDisplay(locale?: string): string {
    const isAr = (locale || this.state.getLocale()) === 'ar';
    return isAr ? this.voiceConfig.displayAr : this.voiceConfig.displayEn;
  }

  public getReaderShortcutDisplay(locale?: string): string {
    const isAr = (locale || this.state.getLocale()) === 'ar';
    return isAr ? this.readerConfig.displayAr : this.readerConfig.displayEn;
  }
}
