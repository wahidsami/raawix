/**
 * Reader Mode & Screen Reader Companion Mode Manager for Raawi X Widget (Mission 03)
 * 
 * Supports two distinct modes:
 * 1. Raawi Reader Mode ('reader'):
 *    - Designed for blind visitors not running native screen readers.
 *    - Speaks meaningful, natural focus transitions on Tab / Shift+Tab.
 *    - Announces form control state changes (checkbox, radio, select).
 *    - Strict Privacy: Never speaks passwords, OTPs, or credit cards; does not speak raw character typing.
 * 
 * 2. Screen Reader Companion Mode ('companion'):
 *    - Designed for users running NVDA, JAWS, VoiceOver, or TalkBack.
 *    - Silent on focus transitions to prevent audio collision with the native screen reader.
 *    - Does not hijack native screen-reader shortcuts or OS cursors.
 *    - Provides on-demand page overviews, structural summaries, and contextual explanations.
 */

import { computeAccessibleName, computeAccessibleDescription } from './accessible-name';
import { isSensitiveFormField } from './speech-capability';
import { isWidgetElement } from './semantic-page-model';
import type { SpeechReader } from './speech-reader';
import type { StateManager } from './state';
import type { Locale } from './types';

export type NavigationMode = 'off' | 'reader' | 'companion';

export class ReaderModeManager {
  private speechReader: SpeechReader;
  private stateManager: StateManager;
  private lastAnnouncedElement: HTMLElement | null = null;
  private lastSpokenAnnouncement: string = '';
  private boundOnFocusIn: ((e: FocusEvent) => void) | null = null;
  private boundOnChange: ((e: Event) => void) | null = null;

  constructor(speechReader: SpeechReader, stateManager: StateManager) {
    this.speechReader = speechReader;
    this.stateManager = stateManager;
    this.attachListeners();
  }

  public getMode(): NavigationMode {
    const settings = this.stateManager.getSettings();
    return settings.readerMode || 'off';
  }

  public setMode(mode: NavigationMode): void {
    this.stateManager.updateSetting('readerMode', mode);
    this.resetLastAnnounced();
    const isAr = this.stateManager.getLocale() === 'ar';

    if (mode === 'reader') {
      const msg = isAr
        ? 'تم تفعيل نمط القارئ المساعد. تحرك باستخدام مفتاح Tab لسماع العناصر.'
        : 'Reader Mode activated. Move using Tab key to hear element announcements.';
      this.speechReader.speak(msg);
    } else if (mode === 'companion') {
      const msg = isAr
        ? 'تم تفعيل نمط قارئ الشاشة المصاحب. لن يتم مقاطعة قارئ الشاشة الخاص بك.'
        : 'Screen Reader Companion Mode activated. Your screen reader will not be interrupted.';
      this.speechReader.speak(msg);
    } else {
      const msg = isAr ? 'تم إيقاف نمط القارئ.' : 'Reader Mode turned off.';
      this.speechReader.speak(msg);
    }
  }

  public attachListeners(): void {
    if (typeof document === 'undefined') return;
    this.detachListeners(); // Ensure idempotent listener binding without duplicates

    this.boundOnFocusIn = (e: FocusEvent) => {
      this.handleFocusIn(e.target as HTMLElement);
    };

    this.boundOnChange = (e: Event) => {
      this.handleChange(e.target as HTMLElement);
    };

    document.addEventListener('focusin', this.boundOnFocusIn, { capture: true });
    document.addEventListener('change', this.boundOnChange, { capture: true });
  }

  public resetLastAnnounced(): void {
    this.lastAnnouncedElement = null;
  }

  public detachListeners(): void {
    if (typeof document === 'undefined') return;
    if (this.boundOnFocusIn) {
      document.removeEventListener('focusin', this.boundOnFocusIn, { capture: true });
      this.boundOnFocusIn = null;
    }
    if (this.boundOnChange) {
      document.removeEventListener('change', this.boundOnChange, { capture: true });
      this.boundOnChange = null;
    }
  }

  /**
   * Handles keyboard focus transitions in Reader Mode.
   */
  private handleFocusIn(el: HTMLElement | null): void {
    if (!el || this.getMode() !== 'reader') return;
    if (isWidgetElement(el) || el === document.body || el === document.documentElement) return;
    if (el === this.lastAnnouncedElement) return;

    this.lastAnnouncedElement = el;
    const isAr = this.stateManager.getLocale() === 'ar';
    const announcement = this.formatElementAnnouncement(el, isAr);

    if (announcement) {
      this.lastSpokenAnnouncement = announcement;
      this.speechReader.speak(announcement);
    }
  }

  /**
   * Handles state changes (e.g. checkbox toggled, radio selected, select option picked).
   */
  private handleChange(el: HTMLElement | null): void {
    if (!el || this.getMode() !== 'reader') return;
    if (isWidgetElement(el)) return;

    const isAr = this.stateManager.getLocale() === 'ar';
    const tagName = el.tagName.toUpperCase();

    if (tagName === 'INPUT') {
      const inputEl = el as HTMLInputElement;
      const type = (inputEl.type || 'text').toLowerCase();
      const name = computeAccessibleName(el).name || (isAr ? 'عنصر' : 'Item');

      if (type === 'checkbox') {
        const stateStr = inputEl.checked
          ? isAr ? 'محدد' : 'Checked'
          : isAr ? 'غير محدد' : 'Not checked';
        const msg = `${name}. ${stateStr}.`;
        this.lastSpokenAnnouncement = msg;
        this.speechReader.speak(msg);
        return;
      }

      if (type === 'radio' && inputEl.checked) {
        const msg = isAr ? `${name}. محدد.` : `${name}. Selected.`;
        this.lastSpokenAnnouncement = msg;
        this.speechReader.speak(msg);
        return;
      }
    }

    if (tagName === 'SELECT') {
      const selectEl = el as HTMLSelectElement;
      const name = computeAccessibleName(el).name || (isAr ? 'قائمة منسدلة' : 'Dropdown');
      const selectedOptionText = selectEl.selectedOptions[0]?.text || selectEl.value;
      const msg = isAr
        ? `${name}. تم اختيار: ${selectedOptionText}.`
        : `${name}. Selected: ${selectedOptionText}.`;
      this.lastSpokenAnnouncement = msg;
      this.speechReader.speak(msg);
    }
  }

  /**
   * Builds meaningful natural spoken focus announcement.
   */
  public formatElementAnnouncement(el: HTMLElement, isAr: boolean): string {
    const tagName = el.tagName.toUpperCase();
    const roleAttr = el.getAttribute('role') || '';
    const nameRes = computeAccessibleName(el);
    const descRes = computeAccessibleDescription(el, document, nameRes.source);
    const name = nameRes.name;

    // 1. Password & Sensitive Field Protection
    const inputType = tagName === 'INPUT' ? ((el as HTMLInputElement).type || 'text').toLowerCase() : '';
    const isSensitive =
      inputType === 'password' ||
      isSensitiveFormField({
        type: inputType,
        name: el.getAttribute('name') || '',
        id: el.id,
        label: name,
        autocomplete: el.getAttribute('autocomplete') || '',
      });

    if (isSensitive) {
      const isRequired = el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';
      const labelText = name || (isAr ? 'كلمة المرور' : 'Password');
      let out = isAr ? `${labelText}. حقل سري آمن.` : `${labelText}. Secure password field.`;
      if (isRequired) out += isAr ? ' مطلوب.' : ' Required.';
      return out;
    }

    // 2. Buttons
    if (tagName === 'BUTTON' || roleAttr === 'button') {
      const btnName = name || (isAr ? 'زر غير معنون' : 'Button');
      let out = isAr ? `${btnName}. زر.` : `${btnName}. Button.`;
      if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
        out += isAr ? ' معطل.' : ' Disabled.';
      }
      if (el.hasAttribute('aria-expanded')) {
        const expanded = el.getAttribute('aria-expanded') === 'true';
        out += isAr ? (expanded ? ' موسع.' : ' مطوي.') : (expanded ? ' Expanded.' : ' Collapsed.');
      }
      return out;
    }

    // 3. Links
    if (tagName === 'A' && el.hasAttribute('href')) {
      const linkName = name || (isAr ? 'رابط غير معنون' : 'Link');
      return isAr ? `${linkName}. رابط.` : `${linkName}. Link.`;
    }

    // 4. Form Controls (input, textarea, select)
    if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
      const fieldName = name || (isAr ? 'حقل إدخال' : 'Input field');
      let out = `${fieldName}. `;

      if (tagName === 'SELECT') {
        const selectEl = el as HTMLSelectElement;
        const currentOpt = selectEl.selectedOptions[0]?.text;
        out += isAr ? 'قائمة منسدلة. ' : 'Combo box. ';
        if (currentOpt) out += isAr ? `الخيار الحالي: ${currentOpt}. ` : `Currently selected: ${currentOpt}. `;
      } else if (inputType === 'checkbox') {
        const checked = (el as HTMLInputElement).checked;
        out += isAr
          ? `مربع اختيار. ${checked ? 'محدد.' : 'غير محدد.'} `
          : `Checkbox. ${checked ? 'Checked.' : 'Not checked.'} `;
      } else if (inputType === 'radio') {
        const checked = (el as HTMLInputElement).checked;
        out += isAr
          ? `زر اختيار. ${checked ? 'محدد.' : 'غير محدد.'} `
          : `Radio button. ${checked ? 'Selected.' : 'Not selected.'} `;
      } else {
        out += isAr ? 'حقل إدخال نصي. ' : 'Text field. ';
        const placeholder = (el as HTMLInputElement).placeholder;
        if (placeholder && placeholder !== name) {
          out += `${placeholder}. `;
        }
      }

      if (el.hasAttribute('required') || el.getAttribute('aria-required') === 'true') {
        out += isAr ? 'مطلوب. ' : 'Required. ';
      }
      if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
        out += isAr ? 'معطل. ' : 'Disabled. ';
      }
      if (el.getAttribute('aria-invalid') === 'true') {
        out += isAr ? 'قيمة غير صالحة. ' : 'Invalid. ';
      }
      if (descRes.description) {
        out += `${descRes.description}.`;
      }
      return out.trim();
    }

    // 5. Headings
    if (/^H[1-6]$/.test(tagName)) {
      const level = tagName.substring(1);
      return isAr ? `عنوان المستوى ${level}: ${name}.` : `Heading level ${level}: ${name}.`;
    }

    // 6. Generic focusable element
    if (name) {
      return `${name}.`;
    }

    return '';
  }

  // =========================================================================
  // Companion Mode Features (On-Demand Summaries)
  // =========================================================================

  /**
   * Spoken Page Orientation: provides on-demand structural summary of the host page.
   */
  public speakPageSummary(): void {
    const isAr = this.stateManager.getLocale() === 'ar';
    const model = this.speechReader.getSemanticModel();

    const title = model.title || document.title || (isAr ? 'الصفحة الحالية' : 'Current page');
    const hCount = model.headings.length;
    const lCount = model.landmarks.length;
    const linkCount = model.links.length;
    const formCount = model.formControls.length;
    const tableCount = model.tables.length;

    let msg = isAr
      ? `ملخص الصفحة: "${title}". تحتوي على ${hCount} عناوين، ${lCount} معالم رئيسية، ${linkCount} روابط، و ${formCount} حقول نموذج.`
      : `Page summary: "${title}". Contains ${hCount} headings, ${lCount} landmarks, ${linkCount} links, and ${formCount} form controls.`;

    if (tableCount > 0) {
      msg += isAr ? ` و ${tableCount} جداول بيانات.` : ` and ${tableCount} data tables.`;
    }

    this.lastSpokenAnnouncement = msg;
    this.speechReader.speak(msg);
  }

  /**
   * Spoken Context Explanation: explains the current element's hierarchical context.
   */
  public speakElementContext(el: HTMLElement | null): void {
    const target = el || document.activeElement as HTMLElement;
    if (!target) return;

    const isAr = this.stateManager.getLocale() === 'ar';
    const closestLandmark = target.closest('main, nav, header, footer, aside, section[aria-label]');
    const closestForm = target.closest('form');
    const closestTable = target.closest('table');

    let contextParts: string[] = [];
    if (closestLandmark) {
      const lName = computeAccessibleName(closestLandmark as HTMLElement).name || closestLandmark.tagName.toLowerCase();
      contextParts.push(isAr ? `داخل منطقة: ${lName}` : `Inside landmark: ${lName}`);
    }
    if (closestForm) {
      const fName = computeAccessibleName(closestForm as HTMLElement).name || (isAr ? 'نموذج إدخال' : 'Form');
      contextParts.push(isAr ? `في نموذج: ${fName}` : `In form: ${fName}`);
    }
    if (closestTable) {
      const tName = computeAccessibleName(closestTable as HTMLElement).name || (isAr ? 'جدول' : 'Table');
      contextParts.push(isAr ? `في جدول: ${tName}` : `In table: ${tName}`);
    }

    const msg = contextParts.length > 0
      ? contextParts.join('، ')
      : isAr ? 'عنصر في المحتوى العام للصفحة.' : 'Element in general page content.';

    this.lastSpokenAnnouncement = msg;
    this.speechReader.speak(msg);
  }

  public repeatLastAnnouncement(): void {
    if (this.lastSpokenAnnouncement) {
      this.speechReader.speak(this.lastSpokenAnnouncement);
    }
  }

  public destroy(): void {
    this.detachListeners();
  }
}
