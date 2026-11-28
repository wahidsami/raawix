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
  private debounceTimer: any = null;

  constructor(speechReader: SpeechReader, stateManager: StateManager, shadow: ShadowRoot) {
    this.speechReader = speechReader;
    this.stateManager = stateManager;
    this.shadow = shadow;
    this.attachListeners();
  }

  public attachListeners(): void {
    if (this.boundOnFocusIn) return;
    this.boundOnFocusIn = (e: FocusEvent) => this.handleWidgetFocusIn(e);
    this.shadow.addEventListener('focusin', this.boundOnFocusIn as EventListener, true);
  }

  public detachListeners(): void {
    if (this.boundOnFocusIn) {
      this.shadow.removeEventListener('focusin', this.boundOnFocusIn as EventListener, true);
      this.boundOnFocusIn = null;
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
    if (!target || target === this.lastAnnouncedElement) return;

    // Ignore container elements that are not interactive
    if (
      target.tagName === 'DIV' ||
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
      const announcement = this.computeElementAnnouncement(target);
      if (announcement) {
        const isAr = this.stateManager.getLocale() === 'ar';
        this.speechReader.speak(announcement, isAr ? 'ar-SA' : 'en-US');
      }
    }, 60);
  }

  /**
   * Computes clean, descriptive Name, Role, State, Value, and Instruction strings.
   */
  public computeElementAnnouncement(el: HTMLElement): string {
    const isAr = this.stateManager.getLocale() === 'ar';
    const role = el.getAttribute('role') || '';

    // 1. Tab buttons
    if (role === 'tab' || el.classList.contains('raawi-tab-btn')) {
      const tabId = el.getAttribute('data-tab') || '';
      const name = this.cleanElementText(el);
      const isSelected = el.getAttribute('aria-selected') === 'true' || el.classList.contains('active');
      const stateStr = isSelected ? (isAr ? 'محدد' : 'Selected') : (isAr ? 'غير محدد' : 'Not selected');
      const roleStr = isAr ? 'تبويب' : 'Tab';

      const tabPositions: Record<string, string> = {
        assist: isAr ? '1 من 4' : '1 of 4',
        vision: isAr ? '2 من 4' : '2 of 4',
        reading: isAr ? '3 من 4' : '3 of 4',
        tools: isAr ? '4 من 4' : '4 of 4',
      };

      const tabDescriptions: Record<string, string> = {
        assist: isAr ? 'الإعدادات المسبقة، نظرة عامة على الصفحة، والجولة التعريفية' : 'Quick presets, screen overview, and onboarding tour',
        vision: isAr ? 'الضبط البصري، حجم النص، تباعد الأسطر، التباين العالي، والمؤشر' : 'Visual adjustments, text size, line spacing, high contrast, cursor, and readable fonts',
        reading: isAr ? 'نمط القارئ المساعد، مسطرة القراءة، قناع التركيز، والشريط المكبر' : 'Reader mode, reading guide ruler, focus mask, magnified strip, and image visibility',
        tools: isAr ? 'إعدادات القراءة الصوتية، سرعة النطق، اختيار الصوت، وملخص الصفحة' : 'Text-to-speech settings, speech rate, voice selection, page summary, headings and links',
      };

      const pos = tabPositions[tabId] || '';
      const desc = tabDescriptions[tabId] || '';
      const instruction = isAr ? 'استخدم الأسهم للتنقل بين الأقسام' : 'Use arrow keys to navigate sections';

      const parts = [
        name,
        pos ? `${roleStr}، ${pos}` : roleStr,
        stateStr,
        desc,
        instruction,
      ].filter(Boolean);

      return parts.join('. ') + '.';
    }

    // 2. Segmented buttons (e.g. Reader Mode options)
    if (el.hasAttribute('data-reader-mode') || el.classList.contains('raawi-segmented-btn')) {
      const name = this.cleanElementText(el);
      const isPressed = el.getAttribute('aria-pressed') === 'true' || el.classList.contains('active');
      const stateStr = isPressed ? (isAr ? 'مفعل' : 'Active') : (isAr ? 'غير مفعل' : 'Inactive');
      const roleStr = isAr ? 'زر خيار' : 'Option';
      return `${name}. ${roleStr}. ${stateStr}.`;
    }

    // 3. Preset buttons
    if (el.classList.contains('raawi-preset-btn') || el.hasAttribute('data-preset')) {
      const nameEl = el.querySelector('.raawi-preset-name');
      const name = nameEl ? nameEl.textContent?.trim() : this.cleanElementText(el);
      const isActive = el.classList.contains('active');
      const stateStr = isActive ? (isAr ? 'مفعل' : 'Active') : (isAr ? 'غير مفعل' : 'Inactive');
      const roleStr = isAr ? 'نمط جاهز' : 'Preset';
      return `${name}. ${roleStr}. ${stateStr}.`;
    }

    // 4. Stepper buttons (Text Size, Line Spacing)
    if (el.classList.contains('raawi-stepper-btn') || el.id.includes('btn-text-') || el.id.includes('btn-line-')) {
      const label = el.getAttribute('aria-label') || el.textContent?.trim() || '';
      const stepperGroup = el.closest('.raawi-stepper-group');
      const valueEl = stepperGroup?.querySelector('.raawi-stepper-value');
      const value = valueEl ? valueEl.textContent?.trim() : '';
      const roleStr = isAr ? 'زر ضبط القيمة' : 'Adjust value button';
      if (value) {
        return `${label}. ${roleStr}. ${isAr ? 'القيمة الحالية' : 'Current value'}: ${value}.`;
      }
      return `${label}. ${roleStr}.`;
    }

    // 5. Language switch buttons
    if (el.classList.contains('raawi-lang-btn') || el.hasAttribute('data-lang')) {
      const name = el.getAttribute('aria-label') || el.textContent?.trim() || '';
      const isActive = el.classList.contains('active');
      const stateStr = isActive ? (isAr ? 'مفعل' : 'Active') : (isAr ? 'غير مفعل' : 'Inactive');
      const roleStr = isAr ? 'زر لغة' : 'Language button';
      return `${name}. ${roleStr}. ${stateStr}.`;
    }

    // 6. Generic buttons
    if (el.tagName === 'BUTTON') {
      const name = el.getAttribute('aria-label') || el.title || this.cleanElementText(el);
      const roleStr = isAr ? 'زر' : 'Button';
      const isPressed = el.getAttribute('aria-pressed');
      if (isPressed !== null) {
        const stateStr = isPressed === 'true' ? (isAr ? 'مفعل' : 'Pressed') : (isAr ? 'غير مفعل' : 'Not pressed');
        return `${name}. ${roleStr}. ${stateStr}.`;
      }
      return `${name}. ${roleStr}.`;
    }

    // 7. Inputs
    if (el.tagName === 'INPUT') {
      const input = el as HTMLInputElement;
      const label = el.getAttribute('aria-label') || '';
      if (input.type === 'checkbox') {
        const isToggle = input.id.includes('toggle') || !!input.closest('.raawi-toggle');
        const roleStr = isToggle
          ? (isAr ? 'مفتاح تبديل' : 'Toggle switch')
          : (isAr ? 'مربع اختيار' : 'Checkbox');
        const stateStr = input.checked
          ? (isAr ? (isToggle ? 'مفعل' : 'محدد') : (isToggle ? 'On' : 'Checked'))
          : (isAr ? (isToggle ? 'معطل' : 'غير محدد') : (isToggle ? 'Off' : 'Unchecked'));
        return `${label}. ${roleStr}. ${stateStr}.`;
      }
    }

    const defaultName = el.getAttribute('aria-label') || this.cleanElementText(el);
    return defaultName;
  }

  private cleanElementText(el: HTMLElement): string {
    // Clone without hidden icons or svg
    const text = el.getAttribute('aria-label') || el.textContent || '';
    return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '').trim();
  }
}
