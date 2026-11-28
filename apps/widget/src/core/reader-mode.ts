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
import { DropdownNavigator } from './dropdown-navigator';
import type { SpeechReader } from './speech-reader';
import type { StateManager } from './state';
import type { Locale } from './types';

export type NavigationMode = 'off' | 'reader' | 'companion';

export class ReaderModeManager {
  private speechReader: SpeechReader;
  private stateManager: StateManager;
  private dropdownNavigator: DropdownNavigator;
  private lastAnnouncedElement: HTMLElement | null = null;
  private lastSpokenAnnouncement: string = '';
  private boundOnFocusIn: ((e: FocusEvent) => void) | null = null;
  private boundOnChange: ((e: Event) => void) | null = null;
  private boundOnKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private boundOnInput: ((e: Event) => void) | null = null;
  private isBrowsingActive: boolean = false;

  constructor(speechReader: SpeechReader, stateManager: StateManager) {
    this.speechReader = speechReader;
    this.stateManager = stateManager;
    this.dropdownNavigator = new DropdownNavigator({
      speechReader: this.speechReader,
      stateManager: this.stateManager,
    });
    this.attachListeners();
  }

  public getDropdownNavigator(): DropdownNavigator {
    return this.dropdownNavigator;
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
        ? 'تم تفعيل نمط القارئ المساعد. تحرك باستخدام مفاتيح الأسهم أو N و P لسماع المحتوى، و Tab للعناصر التفاعلية.'
        : 'Reader Mode activated. Move using arrow keys or N and P to hear content, and Tab for controls.';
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

    this.boundOnKeyDown = (e: KeyboardEvent) => {
      this.handleKeyDown(e);
    };

    this.boundOnInput = (e: Event) => {
      this.handleInput(e.target as HTMLElement);
    };

    document.addEventListener('focusin', this.boundOnFocusIn, { capture: true });
    document.addEventListener('change', this.boundOnChange, { capture: true });
    document.addEventListener('keydown', this.boundOnKeyDown, { capture: true });
    document.addEventListener('input', this.boundOnInput, { capture: true });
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
    if (this.boundOnKeyDown) {
      document.removeEventListener('keydown', this.boundOnKeyDown, { capture: true });
      this.boundOnKeyDown = null;
    }
    if (this.boundOnInput) {
      document.removeEventListener('input', this.boundOnInput, { capture: true });
      this.boundOnInput = null;
    }
    if (this.dropdownNavigator) {
      this.dropdownNavigator.detach();
    }
  }

  private handleInput(el: HTMLElement | null): void {
    if (!el || this.getMode() !== 'reader') return;
    this.dropdownNavigator.handleInput(el);
  }

  /**
   * Scoped Keyboard Navigation for Semantic Browse Mode (Mission 04.2-D & Mission 05.6)
   * Strictly avoids hijacking keys when focus is inside forms, inputs, contenteditable,
   * or any active widget dialog (Voice Assistant, Panel, Guided Form Assistant).
   */
  private handleKeyDown(e: KeyboardEvent): void {
    if (this.getMode() !== 'reader') return;

    // Strict Safeguard 1: Form, Input & Widget Dialog Isolation (Mission 05.6)
    // Check pathTarget (piercing shadow boundaries), directTarget, and document.activeElement
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const pathTarget = (path.length > 0 ? path[0] : null) as Node | null;
    const directTarget = (e.target || null) as Node | null;
    const activeTarget = (typeof document !== 'undefined' ? document.activeElement : null) as Node | null;

    const candidates = [pathTarget, directTarget, activeTarget];
    for (const raw of candidates) {
      if (!raw) continue;
      const target = (raw.nodeType === 3 ? raw.parentElement : raw) as HTMLElement | null;
      if (!target || !target.tagName) continue;

      const tagName = target.tagName.toUpperCase();
      const role = (target.getAttribute('role') || '').toLowerCase();

      // Mission 05.8: Dropdown & Option Navigation (Preserve native keys, speak explored choices)
      if (tagName === 'SELECT' || role === 'combobox' || role === 'listbox') {
        this.dropdownNavigator.handleKeyDown(e);
        return; // NEVER intercept further inside dropdowns!
      }

      if (['INPUT', 'TEXTAREA', 'OPTION'].includes(tagName)) {
        return; // NEVER intercept when user is typing in forms!
      }
      if (
        target.isContentEditable ||
        (typeof target.getAttribute === 'function' && target.getAttribute('contenteditable') === 'true') ||
        (typeof target.closest === 'function' && target.closest('[contenteditable="true"]'))
      ) {
        return; // NEVER intercept in contenteditable!
      }

      // Check if target is inside any widget dialog or input control
      if (typeof target.closest === 'function') {
        if (target.closest('input, textarea, select, [contenteditable="true"]')) {
          return;
        }
        if (
          target.closest('#raawi-voice-assistant') ||
          target.closest('#raawi-voice-text-form') ||
          target.closest('#raawi-form-assistant')
        ) {
          return; // Let Voice Assistant and Form Assistant handle all their own keyboard interactions
        }
        const panel = target.closest('#raawi-accessibility-panel');
        if (panel && panel.classList.contains('open')) {
          return;
        }
      }

      if (isWidgetElement(target)) {
        // If target is inside an open widget panel dialog, let widget panel handle its own tabs/controls
        const panel = typeof target.closest === 'function' ? target.closest('#raawi-accessibility-panel') : null;
        if (panel && panel.classList.contains('open')) {
          return;
        }
      }
    }

    // Additional safeguard: check shadowRoot.activeElement if document.activeElement is widget host
    if (typeof document !== 'undefined' && document.activeElement) {
      const activeEl = document.activeElement as HTMLElement;
      const shadowActive = (activeEl as any)?.shadowRoot?.activeElement as HTMLElement | null;
      if (shadowActive) {
        const shadowTagName = shadowActive.tagName ? shadowActive.tagName.toUpperCase() : '';
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(shadowTagName) || shadowActive.isContentEditable) {
          return;
        }
        if (typeof shadowActive.closest === 'function') {
          if (
            shadowActive.closest('#raawi-voice-assistant') ||
            shadowActive.closest('#raawi-voice-text-form') ||
            shadowActive.closest('#raawi-form-assistant')
          ) {
            return;
          }
        }
      }
    }

    // Strict Safeguard 2: Never hijack Alt, Ctrl, Meta combinations
    if (e.altKey || e.ctrlKey || e.metaKey) return;

    const key = (e.key || '').toLowerCase();
    const code = e.code || '';

    // Escape -> Exit active Browse Mode safely
    if (key === 'escape') {
      if (this.isBrowsing()) {
        e.preventDefault();
        e.stopPropagation();
        this.stopBrowsing();
        return;
      }
    }

    // Down Arrow or N -> Next Content
    if (key === 'arrowdown' || code === 'ArrowDown' || (key === 'n' && !e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      this.nextContent();
      return;
    }

    // Up Arrow or P -> Previous Content
    if (key === 'arrowup' || code === 'ArrowUp' || (key === 'p' && !e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      this.prevContent();
      return;
    }

    // H -> Heading Navigation (Shift+H for prev, H for next)
    if (key === 'h') {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        this.prevHeading();
      } else {
        this.nextHeading();
      }
      return;
    }

    // K -> Next Link
    if (key === 'k' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      this.nextLink();
      return;
    }

    // D -> Next Landmark
    if (key === 'd' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      this.nextLandmark();
      return;
    }

    // R -> Repeat
    if (key === 'r' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      this.repeatCurrent();
      return;
    }
  }

  // =========================================================================
  // Semantic Browse Mode Public API (Mission 04.2-D & Mission 05.5)
  // =========================================================================

  /**
   * Explicitly starts semantic page reading from the beginning or nearest position.
   */
  public startPageBrowsing(fromBeginning: boolean = false): { success: boolean; message?: string } {
    this.setMode('reader');
    this.isBrowsingActive = true;
    const isAr = this.stateManager.getLocale() === 'ar';
    const instruction = isAr
      ? 'بدء قراءة الصفحة. استخدم السهم لأسفل للانتقال للأمام، والسهم لأعلى للرجوع للخلف، أو R لإعادة قراءة العنصر الحالي.'
      : 'Started reading page. Use Down Arrow to move forward, Up Arrow to move backward, or R to repeat the current item.';
    this.speechReader.speak(instruction, isAr ? 'ar-SA' : 'en-US');
    return this.speechReader.readPage(fromBeginning);
  }

  public pauseBrowsing(): void {
    this.speechReader.pause();
  }

  public resumeBrowsing(): void {
    this.speechReader.resume();
  }

  public stopBrowsing(): void {
    this.isBrowsingActive = false;
    this.speechReader.stop();
    const isAr = this.stateManager.getLocale() === 'ar';
    const msg = isAr ? 'تم إيقاف قراءة الصفحة.' : 'Page reading stopped.';
    this.speechReader.speak(msg, isAr ? 'ar-SA' : 'en-US');
  }

  public isBrowsing(): boolean {
    return this.isBrowsingActive || this.speechReader.isQueueActive();
  }

  public nextContent(): void {
    this.speechReader.nextContent();
  }

  public prevContent(): void {
    this.speechReader.prevContent();
  }

  public nextHeading(): void {
    this.speechReader.nextHeading();
  }

  public prevHeading(): void {
    this.speechReader.previousHeading();
  }

  public nextLink(): void {
    this.speechReader.nextLink();
  }

  public nextLandmark(): void {
    this.speechReader.nextLandmark();
  }

  public readCurrentCard(): void {
    this.speechReader.readCurrentCard();
  }

  public readDescription(): void {
    this.speechReader.readDescription();
  }

  public repeatCurrent(): void {
    this.speechReader.repeat();
  }

  /**
   * Handles keyboard focus transitions in Reader Mode.
   */
  private handleFocusIn(el: HTMLElement | null): void {
    if (!el || this.getMode() !== 'reader') return;
    if (isWidgetElement(el) || el === document.body || el === document.documentElement) return;
    if (el === this.lastAnnouncedElement) return;

    this.lastAnnouncedElement = el;
    this.dropdownNavigator.handleFocusIn(el);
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
    const roleAttr = (el.getAttribute('role') || '').toLowerCase();

    // Mission 05.8: Dropdowns and Comboboxes delegation
    if (tagName === 'SELECT' || roleAttr === 'combobox' || roleAttr === 'listbox') {
      this.dropdownNavigator.handleChange(el);
      return;
    }

    // Switch state change
    if (roleAttr === 'switch') {
      const isChecked = el.getAttribute('aria-checked') === 'true' || (el as HTMLInputElement).checked;
      const name = computeAccessibleName(el).name || (isAr ? 'مفتاح تبديل' : 'Switch');
      const stateStr = isChecked ? (isAr ? 'مفعّل' : 'On') : (isAr ? 'معطّل' : 'Off');
      const msg = `${name}. ${stateStr}.`;
      this.lastSpokenAnnouncement = msg;
      this.speechReader.speak(msg);
      return;
    }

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
        let posStr = '';
        if (inputEl.name) {
          const form = inputEl.form || (typeof document !== 'undefined' ? document : null);
          if (form) {
            const group = Array.from(form.querySelectorAll(`input[type="radio"][name="${inputEl.name}"]`));
            if (group.length > 1) {
              const pos = group.indexOf(inputEl) + 1;
              posStr = isAr ? ` الخيار ${pos} من ${group.length}.` : ` Option ${pos} of ${group.length}.`;
            }
          }
        }
        const msg = isAr ? `${name}. محدد.${posStr}` : `${name}. Selected.${posStr}`;
        this.lastSpokenAnnouncement = msg;
        this.speechReader.speak(msg);
        return;
      }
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

    // 0. Switches (role="switch")
    if (roleAttr === 'switch') {
      const switchName = name || (isAr ? 'مفتاح تبديل' : 'Switch');
      const isChecked = el.getAttribute('aria-checked') === 'true' || (el as HTMLInputElement).checked;
      let out = `${switchName}. `;
      out += isAr
        ? `مفتاح تبديل. ${isChecked ? 'مفعّل.' : 'معطّل.'}`
        : `Switch. ${isChecked ? 'On.' : 'Off.'}`;
      if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
        out += isAr ? ' معطل.' : ' Disabled.';
      }
      return out;
    }

    // 0.1 Dropdowns & Comboboxes (Mission 05.8)
    if (tagName === 'SELECT' || roleAttr === 'combobox' || roleAttr === 'listbox') {
      let out = this.dropdownNavigator.formatDropdownFocusAnnouncement(el, isAr);
      if (descRes.description) {
        out += ` ${descRes.description}.`;
      }
      return out;
    }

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
        const inputEl = el as HTMLInputElement;
        const checked = inputEl.checked;
        out += isAr
          ? `زر اختيار. ${checked ? 'محدد.' : 'غير محدد.'} `
          : `Radio button. ${checked ? 'Selected.' : 'Not selected.'} `;
        if (inputEl.name) {
          const form = inputEl.form || (typeof document !== 'undefined' ? document : null);
          if (form) {
            const group = Array.from(form.querySelectorAll(`input[type="radio"][name="${inputEl.name}"]`));
            if (group.length > 1) {
              const pos = group.indexOf(inputEl) + 1;
              out += isAr
                ? `الخيار ${pos} من ${group.length}. `
                : `Option ${pos} of ${group.length}. `;
            }
          }
        }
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
