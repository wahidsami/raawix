/**
 * Widget Self-Voicing Engine for Raawi X (Mission 04.2-C)
 * 
 * Provides an audible, screen-reader-independent spoken interface for the
 * Raawi widget controls themselves:
 * - First-activation spoken introduction (without auto-mic activation)
 * - Granular internal focus announcements (Name, Role, State, Value, Instruction)
 * - Strict isolation: only speaks when focus is within widget Shadow DOM
 * - Coordinates through unified SpeechReader queue
 */

import { StateManager } from './state';
import { SpeechReader } from './speech-reader';
import { prepareArabicTextForSpeech } from './arabic-text-normalizer';

export class WidgetSelfVoicing {
  private speechReader: SpeechReader;
  private stateManager: StateManager;
  private shadow: ShadowRoot;
  private hasSpokenWelcome: boolean = false;
  private lastAnnouncedElement: HTMLElement | null = null;
  private boundOnFocusIn: ((e: FocusEvent) => void) | null = null;
  private boundOnChange: ((e: Event) => void) | null = null;
  private debounceTimer: any = null;
  private lastSpokenText: string = '';
  private lastSpokenTime: number = 0;
  private minRepeatIntervalMs: number = 350;

  constructor(speechReader: SpeechReader, stateManager: StateManager, shadow: ShadowRoot) {
    this.speechReader = speechReader;
    this.stateManager = stateManager;
    this.shadow = shadow;
    this.attachListeners();
  }

  public attachListeners(): void {
    if (this.boundOnFocusIn) return;
    this.boundOnFocusIn = (e: FocusEvent) => this.handleWidgetFocusIn(e);
    if (this.shadow && typeof this.shadow.addEventListener === 'function') {
      this.shadow.addEventListener('focusin', this.boundOnFocusIn as EventListener, true);
    }

    this.boundOnChange = (e: Event) => this.handleWidgetChange(e);
    if (this.shadow && typeof this.shadow.addEventListener === 'function') {
      this.shadow.addEventListener('change', this.boundOnChange as EventListener, true);
    }
  }

  public detachListeners(): void {
    if (this.boundOnFocusIn) {
      if (this.shadow && typeof this.shadow.removeEventListener === 'function') {
        this.shadow.removeEventListener('focusin', this.boundOnFocusIn as EventListener, true);
      }
      this.boundOnFocusIn = null;
    }
    if (this.boundOnChange) {
      if (this.shadow && typeof this.shadow.removeEventListener === 'function') {
        this.shadow.removeEventListener('change', this.boundOnChange as EventListener, true);
      }
      this.boundOnChange = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  /**
   * Delivers the initial welcome introduction on first opening or explicit replay.
   * STRICT GUARANTEE: Does NOT activate microphone.
   */
  public speakIntroduction(forceReplay: boolean = false): void {
    if (this.hasSpokenWelcome && !forceReplay) return;
    this.hasSpokenWelcome = true;

    const isAr = this.stateManager.getLocale() === 'ar';
    const introText = isAr
      ? 'مرحباً بك في راوي إكس. أنا مساعدك لإمكانية الوصول إلى المواقع الإلكترونية. يمكنك استخدام لوحة المفاتيح أو الأوامر الصوتية للتحكم في إعداداتي وقراءة الموقع. تحتوي أدوات راوي على أربعة أقسام: المساعدة، الرؤية، القراءة، والأدوات. يمكنك أن تطلب مني شرح أي قسم أو تغيير إعدادات القراءة.'
      : 'Welcome to Raawi X. I am your web accessibility assistant. You can use your keyboard or voice commands to adjust settings and read the website. Raawi includes four sections: Assist, Vision, Reading, and Tools. You can ask me to explain any section or change reading settings.';

    this.speechReader.speak(introText, isAr ? 'ar-SA' : 'en-US');
  }

  public resetIntroductionFlag(): void {
    this.hasSpokenWelcome = false;
  }

  /**
   * Internal widget focus listener: extracts control semantics and announces them.
   */
  private handleWidgetFocusIn(e: FocusEvent): void {
    const settings = this.stateManager.getSettings();
    if (!settings.selfVoicingEnabled) return;

    const target = e.target as HTMLElement | null;
    if (!target) return;

    // Ignore container elements that are not interactive
    if (
      target.tagName === 'HEADER' ||
      target.tagName === 'NAV' ||
      target.tagName === 'SECTION'
    ) {
      if (!target.hasAttribute('tabindex') && !target.getAttribute('role')) {
        return;
      }
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.lastAnnouncedElement = target;
      const announcement = this.computeElementAnnouncement(target, true);
      if (announcement) {
        this.speakAnnouncement(announcement);
      }
    }, 60);
  }

  /**
   * Internal widget change listener: speaks the new state of checkboxes/toggles upon activation.
   */
  private handleWidgetChange(e: Event): void {
    const settings = this.stateManager.getSettings();
    if (!settings.selfVoicingEnabled) return;

    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.tagName === 'INPUT') {
      const announcement = this.computeElementAnnouncement(target, true);
      if (announcement) {
        this.speakAnnouncement(announcement);
      }
    }
  }

  private speakAnnouncement(text: string): void {
    const now = Date.now();
    if (text === this.lastSpokenText && (now - this.lastSpokenTime < this.minRepeatIntervalMs)) {
      return;
    }
    this.lastSpokenText = text;
    this.lastSpokenTime = now;
    const isAr = this.stateManager.getLocale() === 'ar';
    this.speechReader.speak(text, isAr ? 'ar-SA' : 'en-US');
  }

  /**
   * Robust accessible name computation:
   * Resolves aria-label, aria-labelledby, associated <label>, enclosing label, or control card title.
   */
  public computeAccessibleName(el: HTMLElement): string {
    let raw = el.getAttribute('aria-label') || '';

    if (!raw) {
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const parts = labelledBy.split(/\s+/).map((id) => {
          const ref = this.shadow.getElementById(id) || document.getElementById(id);
          return ref ? this.cleanElementText(ref) : '';
        }).filter(Boolean);
        if (parts.length > 0) raw = parts.join(' ');
      }
    }

    if (!raw && el.tagName === 'INPUT') {
      const input = el as HTMLInputElement;
      if (input.id) {
        const labelEl = this.shadow.querySelector(`label[for="${input.id}"]`) ||
          document.querySelector(`label[for="${input.id}"]`);
        if (labelEl) {
          raw = this.cleanElementText(labelEl as HTMLElement);
        }
      }
      if (!raw) {
        const parentLabel = input.closest('label');
        if (parentLabel) {
          const clone = parentLabel.cloneNode(true) as HTMLElement;
          const inputs = clone.querySelectorAll('input, select, textarea');
          inputs.forEach((i) => i.remove());
          raw = clone.textContent?.trim() || '';
        }
      }
      if (!raw) {
        const card = input.closest('.raawi-control-card') || input.closest('.raawi-control-header');
        const titleEl = card?.querySelector('.raawi-control-title');
        if (titleEl) {
          raw = this.cleanElementText(titleEl as HTMLElement);
        }
      }
    }

    if (!raw) {
      raw = el.title || this.cleanElementText(el);
    }

    if (!raw) return '';

    // Strip leading "Toggle " or "تبديل " from control name
    let clean = raw.replace(/^(toggle|تبديل)\s+/i, '').trim();

    // Strip parenthetical shortcuts like (Ctrl + F10) from control name
    clean = clean.replace(/\s*\([^)]*\)/g, '').trim();

    // If name is generic like "Toggle button", fall back to parent card title
    if (/^(toggle button|زر تبديل)$/i.test(clean)) {
      const card = el.closest('.raawi-control-card') || el.closest('.raawi-control-header');
      const titleEl = card?.querySelector('.raawi-control-title');
      if (titleEl) {
        clean = this.cleanElementText(titleEl as HTMLElement).replace(/^(toggle|تبديل)\s+/i, '').trim();
      }
    }

    return clean;
  }

  /**
   * Computes clean, descriptive Name, Role, State, Value strings.
   * Mission 05.4: Concise, non-repetitive announcements (Name, Role, State).
   */
  public computeElementAnnouncement(el: HTMLElement, concise: boolean = false): string {
    const isAr = this.stateManager.getLocale() === 'ar';
    const role = el.getAttribute('role') || '';
    const sep = isAr ? '، ' : ', ';

    // 0. Ignore hidden or decorative elements
    if (
      el.getAttribute('aria-hidden') === 'true' ||
      el.style.display === 'none' ||
      el.style.visibility === 'hidden'
    ) {
      return '';
    }

    // 1. Tab buttons
    if (role === 'tab' || el.classList.contains('raawi-tab-btn')) {
      const tabId = el.getAttribute('data-tab') || '';
      const name = this.cleanElementText(el);
      const isSelected = el.getAttribute('aria-selected') === 'true' || el.classList.contains('active');
      const stateStr = isSelected ? (isAr ? 'محدد' : 'selected') : (isAr ? 'غير محدد' : 'not selected');
      const roleStr = isAr ? 'تبويب' : 'tab';

      const tabPositions: Record<string, string> = {
        assist: isAr ? '1 من 4' : '1 of 4',
        vision: isAr ? '2 من 4' : '2 of 4',
        reading: isAr ? '3 من 4' : '3 of 4',
        tools: isAr ? '4 من 4' : '4 of 4',
      };

      const pos = tabPositions[tabId] || '';

      if (concise) {
        // Concise mode (Mission 05.4): "Assist, tab, selected, 1 of 4."
        const parts = [name, roleStr, isSelected ? stateStr : '', pos].filter(Boolean);
        return parts.join(sep) + '.';
      }

      // Legacy/non-concise mode: include arrow instruction for legacy acceptance suite
      const instruction = isAr ? 'استخدم الأسهم للتنقل بين الأقسام' : 'Use arrow keys to navigate sections';
      const parts = [name, pos ? `${roleStr}، ${pos}` : roleStr, stateStr, instruction].filter(Boolean);
      return parts.join('. ') + '.';
    }

    // 2. Tab panels (Prevent reading entire panel contents!)
    if (role === 'tabpanel' || el.classList.contains('raawi-tab-body')) {
      const labelledBy = el.getAttribute('aria-labelledby');
      const labelEl = labelledBy ? this.shadow.getElementById(labelledBy) : null;
      const tabName = labelEl ? this.cleanElementText(labelEl) : (el.getAttribute('aria-label') || '');
      const panelStr = isAr ? 'لوحة' : 'panel';
      return [tabName, panelStr].filter(Boolean).join(sep) + '.';
    }

    // 3. Segmented buttons & Radio Options (Reader Mode, Big Cursor, Guide Thickness, etc.)
    if (el.hasAttribute('data-reader-mode') || el.classList.contains('raawi-segmented-btn')) {
      let name = this.cleanElementText(el);
      const isSelected = el.getAttribute('aria-pressed') === 'true' || el.classList.contains('active');
      const stateStr = isSelected ? (isAr ? 'مفعل' : 'selected') : (isAr ? 'غير مفعل' : 'not selected');
      const roleStr = isAr ? 'زر خيار' : 'option';

      const group = el.closest('[role="group"]');
      const groupName = group?.getAttribute('aria-label');
      if (groupName && !name.toLowerCase().includes(groupName.toLowerCase())) {
        name = `${groupName}: ${name}`;
      }

      return [name, roleStr, stateStr].join(sep) + '.';
    }

    // 4. Preset buttons (Blind, Low Vision)
    if (el.classList.contains('raawi-preset-btn') || el.hasAttribute('data-preset')) {
      const nameEl = el.querySelector('.raawi-preset-name');
      const name = nameEl ? nameEl.textContent?.trim() : this.cleanElementText(el);
      const isActive = el.classList.contains('active');
      const stateStr = isActive ? (isAr ? 'مفعل' : 'selected') : (isAr ? 'غير مفعل' : 'not selected');
      const roleStr = isAr ? 'نمط جاهز' : 'preset button';
      return [name, roleStr, stateStr].filter(Boolean).join(sep) + '.';
    }

    // 5. Stepper buttons (Text Size, Line Spacing)
    if (el.classList.contains('raawi-stepper-btn') || el.id.includes('btn-text-') || el.id.includes('btn-line-')) {
      const label = el.getAttribute('aria-label') || el.textContent?.trim() || '';
      const stepperGroup = el.closest('.raawi-stepper-group');
      const valueEl = stepperGroup?.querySelector('.raawi-stepper-value');
      const value = valueEl ? valueEl.textContent?.trim() : '';
      const roleStr = isAr ? (concise ? 'زر' : 'زر ضبط القيمة') : 'button';
      if (value) {
        const valStr = isAr ? `القيمة الحالية: ${value}` : `current value: ${value}`;
        return [label, roleStr, valStr].join(sep) + '.';
      }
      return [label, roleStr].join(sep) + '.';
    }

    // 6. Language switch buttons
    if (el.classList.contains('raawi-lang-btn') || el.hasAttribute('data-lang')) {
      const name = el.getAttribute('aria-label') || el.textContent?.trim() || '';
      const isActive = el.classList.contains('active');
      const stateStr = isActive ? (isAr ? 'محدد' : 'selected') : (isAr ? 'غير محدد' : 'not selected');
      const roleStr = isAr ? 'زر لغة' : 'language button';
      return [name, roleStr, stateStr].join(sep) + '.';
    }

    // 7. Switches & Toggles (role="switch", inside .raawi-toggle, or toggle controls)
    const isSwitch = role === 'switch' ||
      !!el.closest('.raawi-toggle') ||
      el.classList.contains('raawi-switch') ||
      (el.id.includes('toggle') && !el.id.includes('quick-voice'));

    if (isSwitch && (el.tagName === 'INPUT' || role === 'switch')) {
      const input = el as HTMLInputElement;
      const isChecked = input.checked ?? (el.getAttribute('aria-checked') === 'true');
      const roleStr = isAr ? 'مفتاح تبديل' : 'switch';
      const stateStr = isChecked
        ? (isAr ? 'مفعل' : 'on')
        : (isAr ? 'معطل' : 'off');
      const name = this.computeAccessibleName(el);
      return [name, roleStr, stateStr].filter(Boolean).join(sep) + '.';
    }

    // 8. Checkboxes
    if ((el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'checkbox') || role === 'checkbox') {
      const input = el as HTMLInputElement;
      const isChecked = input.checked ?? (el.getAttribute('aria-checked') === 'true');
      const roleStr = isAr ? 'مربع اختيار' : 'checkbox';
      const stateStr = isChecked
        ? (isAr ? 'محدد' : 'checked')
        : (isAr ? 'غير محدد' : 'not checked');
      const name = this.computeAccessibleName(el);
      return [name, roleStr, stateStr].filter(Boolean).join(sep) + '.';
    }

    // 9. Generic buttons
    if (el.tagName === 'BUTTON' || role === 'button') {
      const name = this.computeAccessibleName(el);
      const roleStr = isAr ? 'زر' : 'button';
      const isPressed = el.getAttribute('aria-pressed');
      if (isPressed !== null) {
        const stateStr = isPressed === 'true' ? (isAr ? 'مفعل' : 'pressed') : (isAr ? 'غير مفعل' : 'not pressed');
        return [name, roleStr, stateStr].join(sep) + '.';
      }
      return [name, roleStr].join(sep) + '.';
    }

    // 10. Default fallback
    const defaultName = this.computeAccessibleName(el);
    return defaultName;
  }

  private cleanElementText(el: HTMLElement): string {
    const text = el.getAttribute('aria-label') || el.textContent || '';
    return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '').trim();
  }
}
