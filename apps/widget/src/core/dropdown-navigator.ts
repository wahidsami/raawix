/**
 * Dropdown & Option Navigator for Raawi X (Mission 05.8)
 *
 * Provides natural-language spoken feedback and keyboard exploration for:
 * 1. Native HTML <select>, <option>, <optgroup> controls.
 * 2. Custom ARIA comboboxes and listboxes (role="combobox", role="listbox", role="option",
 *    aria-activedescendant, aria-selected, aria-expanded).
 * 3. Autocomplete suggestions and live result filtering.
 *
 * Strict Compliance:
 * - NEVER calls e.preventDefault() on native keyboard events.
 * - Respects Companion Mode: completely silent when readerMode === 'companion' (NVDA/JAWS/VoiceOver handle native popups).
 * - Respects Spoken Feedback: completely silent when spokenFeedbackEnabled === false.
 * - Rapid navigation: cancels outdated utterances and speaks only the latest active choice.
 */

import type { Locale } from './types';
import type { StateManager } from './state';
import type { SpeechReader } from './speech-reader';
import { computeAccessibleName } from './accessible-name';

export interface DropdownNavigatorOptions {
  speechReader: SpeechReader;
  stateManager: StateManager;
  rootDoc?: Document;
}

export class DropdownNavigator {
  private speechReader: SpeechReader;
  private stateManager: StateManager;
  private rootDoc: Document;

  private activeControl: HTMLElement | null = null;
  private candidateIndex: number | null = null;
  private lastSpokenOptionText: string | null = null;
  private lastConfirmedValue: string | null = null;
  private lastSuggestionCount: number | null = null;

  private mutationObserver: MutationObserver | null = null;
  private debounceTimer: any = null;

  private boundOnFocusIn: ((e: FocusEvent) => void) | null = null;
  private boundOnFocusOut: ((e: FocusEvent) => void) | null = null;
  private boundOnKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private boundOnInput: ((e: Event) => void) | null = null;
  private boundOnChange: ((e: Event) => void) | null = null;

  constructor(options: DropdownNavigatorOptions) {
    this.speechReader = options.speechReader;
    this.stateManager = options.stateManager;
    this.rootDoc = options.rootDoc || (typeof document !== 'undefined' ? document : (null as any));
  }

  /**
   * Attaches document-level listeners for dropdown interaction.
   */
  public attach(): void {
    if (!this.rootDoc) return;
    this.detach();

    this.boundOnFocusIn = (e: FocusEvent) => this.handleFocusIn(e.target as HTMLElement);
    this.boundOnFocusOut = (e: FocusEvent) => this.handleFocusOut(e.target as HTMLElement);
    this.boundOnKeyDown = (e: KeyboardEvent) => this.handleKeyDown(e);
    this.boundOnInput = (e: Event) => this.handleInput(e.target as HTMLElement);
    this.boundOnChange = (e: Event) => this.handleChange(e.target as HTMLElement);

    this.rootDoc.addEventListener('focusin', this.boundOnFocusIn, { capture: true });
    this.rootDoc.addEventListener('focusout', this.boundOnFocusOut, { capture: true });
    this.rootDoc.addEventListener('keydown', this.boundOnKeyDown, { capture: true });
    this.rootDoc.addEventListener('input', this.boundOnInput, { capture: true });
    this.rootDoc.addEventListener('change', this.boundOnChange, { capture: true });
  }

  /**
   * Detaches document listeners and cleans up state.
   */
  public detach(): void {
    if (!this.rootDoc) return;
    if (this.boundOnFocusIn) {
      this.rootDoc.removeEventListener('focusin', this.boundOnFocusIn, { capture: true });
      this.boundOnFocusIn = null;
    }
    if (this.boundOnFocusOut) {
      this.rootDoc.removeEventListener('focusout', this.boundOnFocusOut, { capture: true });
      this.boundOnFocusOut = null;
    }
    if (this.boundOnKeyDown) {
      this.rootDoc.removeEventListener('keydown', this.boundOnKeyDown, { capture: true });
      this.boundOnKeyDown = null;
    }
    if (this.boundOnInput) {
      this.rootDoc.removeEventListener('input', this.boundOnInput, { capture: true });
      this.boundOnInput = null;
    }
    if (this.boundOnChange) {
      this.rootDoc.removeEventListener('change', this.boundOnChange, { capture: true });
      this.boundOnChange = null;
    }
    this.disconnectObserver();
    this.clearDebounce();
    this.activeControl = null;
    this.candidateIndex = null;
    this.lastSpokenOptionText = null;
    this.lastConfirmedValue = null;
    this.lastSuggestionCount = null;
  }

  // =========================================================================
  // Eligibility & Safety Checks
  // =========================================================================

  private isActive(): boolean {
    const settings = this.stateManager.getSettings();
    if (settings.readerMode !== 'reader') return false; // Strictly off or companion mode
    if (settings.spokenFeedbackEnabled === false) return false;
    return true;
  }

  private isDropdownElement(el: HTMLElement | null): boolean {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SELECT') return true;
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'combobox' || role === 'listbox') return true;
    return false;
  }

  private isWidgetElement(el: HTMLElement | null): boolean {
    if (!el) return false;
    if (typeof (el as any).closest === 'function') {
      if ((el as any).closest('#raawi-widget-root') || (el as any).closest('#raawi-accessibility-panel')) {
        return true;
      }
    }
    return false;
  }

  // =========================================================================
  // Focus Tracking
  // =========================================================================

  public handleFocusIn(el: HTMLElement | null): void {
    if (!this.isActive() || !el || this.isWidgetElement(el)) return;

    if (this.isDropdownElement(el)) {
      this.activeControl = el;
      this.lastSpokenOptionText = null;
      this.lastConfirmedValue = null;
      this.lastSuggestionCount = null;

      if (el.tagName.toUpperCase() === 'SELECT') {
        const select = el as HTMLSelectElement;
        this.candidateIndex = select.selectedIndex >= 0 ? select.selectedIndex : 0;
      } else {
        this.candidateIndex = null;
        this.observeCustomCombobox(el);
      }
      return;
    }

    // Direct focus on custom option (e.g. role="option")
    if (el.getAttribute('role') === 'option') {
      const isAr = this.stateManager.getLocale() === 'ar';
      const announcement = this.formatCustomOptionAnnouncement(el, isAr);
      if (announcement && announcement !== this.lastSpokenOptionText) {
        this.lastSpokenOptionText = announcement;
        this.speakRapid(announcement);
      }
    }
  }

  private handleFocusOut(el: HTMLElement | null): void {
    if (el === this.activeControl) {
      this.activeControl = null;
      this.candidateIndex = null;
      this.disconnectObserver();
    }
  }

  // =========================================================================
  // Keyboard Navigation
  // =========================================================================

  public handleKeyDown(e: KeyboardEvent): void {
    if (!this.isActive()) return;

    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const target = ((path.length > 0 ? path[0] : e.target) || null) as HTMLElement | null;
    if (!target || this.isWidgetElement(target)) return;

    const tag = (target.tagName || '').toUpperCase();
    const role = (target.getAttribute('role') || '').toLowerCase();

    // 1. Native <select> Keyboard Navigation
    if (tag === 'SELECT') {
      this.handleSelectKeyDown(e, target as HTMLSelectElement);
      return;
    }

    // 2. Custom Combobox or Listbox Keyboard Navigation
    if (role === 'combobox' || role === 'listbox') {
      this.handleCustomComboboxKeyDown(e, target);
      return;
    }
  }

  /**
   * Handles keyboard navigation on native <select>.
   * Never calls preventDefault.
   */
  private handleSelectKeyDown(e: KeyboardEvent, select: HTMLSelectElement): void {
    const key = e.key;
    const navKeys = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'];
    if (!navKeys.includes(key)) {
      if (key === 'Escape') {
        // Restore candidate index to actual committed selectedIndex
        this.candidateIndex = select.selectedIndex >= 0 ? select.selectedIndex : 0;
      }
      return;
    }

    const options = Array.from(select.options);
    if (options.length === 0) return;

    const initialSelectedIndex = select.selectedIndex;
    let currentIndex = this.candidateIndex !== null && this.candidateIndex >= 0 ? this.candidateIndex : initialSelectedIndex;
    if (currentIndex < 0) currentIndex = 0;

    let targetIndex = currentIndex;
    if (key === 'ArrowDown') {
      targetIndex = this.findNextEnabledOptionIndex(options, currentIndex, 1);
    } else if (key === 'ArrowUp') {
      targetIndex = this.findNextEnabledOptionIndex(options, currentIndex, -1);
    } else if (key === 'Home') {
      targetIndex = this.findNextEnabledOptionIndex(options, -1, 1);
    } else if (key === 'End') {
      targetIndex = this.findNextEnabledOptionIndex(options, options.length, -1);
    } else if (key === 'PageDown') {
      targetIndex = Math.min(options.length - 1, currentIndex + 5);
      if (options[targetIndex]?.disabled) {
        targetIndex = this.findNextEnabledOptionIndex(options, targetIndex, 1);
      }
    } else if (key === 'PageUp') {
      targetIndex = Math.max(0, currentIndex - 5);
      if (options[targetIndex]?.disabled) {
        targetIndex = this.findNextEnabledOptionIndex(options, targetIndex, -1);
      }
    }

    // Update candidate tracking
    this.candidateIndex = targetIndex;

    // Evaluate in next tick to allow browser native action to update select.selectedIndex if supported
    setTimeout(() => {
      // If browser synchronously updated selectedIndex to a new index, prioritize browser's value
      let effectiveIndex = targetIndex;
      if (select.selectedIndex !== initialSelectedIndex && select.selectedIndex >= 0) {
        effectiveIndex = select.selectedIndex;
        this.candidateIndex = effectiveIndex;
      }

      const opt = options[effectiveIndex];
      if (!opt) return;

      const isAr = this.stateManager.getLocale() === 'ar';
      const announcement = this.formatNativeOptionAnnouncement(opt, effectiveIndex, options.length, isAr);
      if (announcement && announcement !== this.lastSpokenOptionText) {
        this.lastSpokenOptionText = announcement;
        this.speakRapid(announcement);
      }
    }, 0);
  }

  /**
   * Handles keyboard navigation on custom combobox or listbox.
   * Never calls preventDefault.
   */
  private handleCustomComboboxKeyDown(e: KeyboardEvent, control: HTMLElement): void {
    const navKeys = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'];
    if (!navKeys.includes(e.key)) return;

    // Check custom combobox active descendant in next tick
    setTimeout(() => {
      this.checkCustomActiveDescendant(control);
    }, 0);
  }

  // =========================================================================
  // Input & Change Events (Commitment & Exploration)
  // =========================================================================

  public handleInput(el: HTMLElement | null): void {
    if (!this.isActive() || !el || this.isWidgetElement(el)) return;

    // 1. Native <select> input event (fired by some browsers during keyboard exploration)
    if (el.tagName.toUpperCase() === 'SELECT') {
      const select = el as HTMLSelectElement;
      const idx = select.selectedIndex;
      if (idx >= 0 && idx < select.options.length) {
        this.candidateIndex = idx;
        const opt = select.options[idx];
        const isAr = this.stateManager.getLocale() === 'ar';
        const announcement = this.formatNativeOptionAnnouncement(opt, idx, select.options.length, isAr);
        if (announcement && announcement !== this.lastSpokenOptionText) {
          this.lastSpokenOptionText = announcement;
          this.speakRapid(announcement);
        }
      }
      return;
    }

    // 2. Custom Combobox input event (Autocomplete typing)
    if (el.getAttribute('role') === 'combobox') {
      setTimeout(() => {
        this.checkAutocompleteSuggestions(el);
      }, 50);
    }
  }

  public handleChange(el: HTMLElement | null): void {
    if (!this.isActive() || !el || this.isWidgetElement(el)) return;

    const isAr = this.stateManager.getLocale() === 'ar';

    // 1. Native <select> commitment
    if (el.tagName.toUpperCase() === 'SELECT') {
      const select = el as HTMLSelectElement;
      const selectedOption = (select.selectedIndex >= 0 && select.options[select.selectedIndex]) || select.selectedOptions[0];
      const selectedText = selectedOption ? (selectedOption.text || selectedOption.value) : select.value;
      if (!selectedText) return;

      const name = computeAccessibleName(select, this.rootDoc).name || (isAr ? 'قائمة منسدلة' : 'Dropdown');
      const confirmation = isAr
        ? `${name}. تم اختيار: ${selectedText}.`
        : `${name}. Selected: ${selectedText}.`;

      if (this.lastConfirmedValue === confirmation) return;
      this.lastConfirmedValue = confirmation;
      this.lastSpokenOptionText = confirmation;
      this.candidateIndex = select.selectedIndex;
      this.speechReader.speak(confirmation);
      return;
    }

    // 2. Custom Combobox / Listbox commitment
    if (el.getAttribute('role') === 'combobox' || el.getAttribute('role') === 'listbox') {
      const name = computeAccessibleName(el, this.rootDoc).name || (isAr ? 'قائمة منسدلة' : 'Dropdown');
      const val = (el as HTMLInputElement).value || el.textContent || '';
      if (!val) return;

      const confirmation = isAr
        ? `${name}. تم اختيار: ${val.trim()}.`
        : `${name}. Selected: ${val.trim()}.`;

      if (this.lastConfirmedValue === confirmation) return;
      this.lastConfirmedValue = confirmation;
      this.speechReader.speak(confirmation);
    }
  }

  // =========================================================================
  // Custom Dropdown & Combobox Observers
  // =========================================================================

  private observeCustomCombobox(control: HTMLElement): void {
    this.disconnectObserver();

    // Check current active descendant immediately
    this.checkCustomActiveDescendant(control);

    const ObserverCtor =
      typeof MutationObserver !== 'undefined'
        ? MutationObserver
        : typeof window !== 'undefined' && (window as any).MutationObserver
        ? (window as any).MutationObserver
        : null;

    if (!ObserverCtor) return;

    // Observe active-descendant and expanded mutations
    this.mutationObserver = new ObserverCtor(() => {
      this.checkCustomActiveDescendant(control);
      this.checkAutocompleteSuggestions(control);
    });

    this.mutationObserver.observe(control, {
      attributes: true,
      attributeFilter: ['aria-activedescendant', 'aria-expanded', 'aria-selected'],
    });

    // Also observe associated listbox if referenced via aria-controls or aria-owns
    const controlsId = control.getAttribute('aria-controls') || control.getAttribute('aria-owns');
    if (controlsId) {
      const listbox = this.rootDoc.getElementById(controlsId);
      if (listbox) {
        this.mutationObserver.observe(listbox, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['aria-selected', 'aria-activedescendant'],
        });
      }
    }
  }

  private disconnectObserver(): void {
    if (this.mutationObserver) {
      this.mutationObserver.disconnect();
      this.mutationObserver = null;
    }
  }

  private checkCustomActiveDescendant(control: HTMLElement): void {
    const activeId = control.getAttribute('aria-activedescendant');
    if (!activeId) return;

    const optEl = this.rootDoc.getElementById(activeId);
    if (!optEl) return;

    const isAr = this.stateManager.getLocale() === 'ar';
    const announcement = this.formatCustomOptionAnnouncement(optEl, isAr);
    if (announcement && announcement !== this.lastSpokenOptionText) {
      this.lastSpokenOptionText = announcement;
      this.speakRapid(announcement);
    }
  }

  private checkAutocompleteSuggestions(control: HTMLElement): void {
    const controlsId = control.getAttribute('aria-controls') || control.getAttribute('aria-owns');
    let listbox: HTMLElement | null = null;
    if (controlsId) {
      listbox = this.rootDoc.getElementById(controlsId);
    }
    if (!listbox) {
      listbox = control.querySelector('[role="listbox"]') || control.parentElement?.querySelector('[role="listbox"]') || null;
    }

    if (!listbox) return;

    const isExpanded = control.getAttribute('aria-expanded') === 'true';
    if (!isExpanded) {
      this.lastSuggestionCount = null;
      return;
    }

    const options = Array.from(listbox.querySelectorAll('[role="option"]')).filter(
      (o) => (o as HTMLElement).style.display !== 'none'
    );
    const count = options.length;

    if (this.lastSuggestionCount === count) return;
    this.lastSuggestionCount = count;

    const isAr = this.stateManager.getLocale() === 'ar';
    const msg = count > 0
      ? (isAr ? `${count} اقتراحات متاحة.` : `${count} suggestions available.`)
      : (isAr ? 'لا توجد اقتراحات.' : 'No suggestions found.');

    this.speechReader.speak(msg);
  }

  // =========================================================================
  // Natural-Language Speech Formatting
  // =========================================================================

  /**
   * Formats initial focus announcement for a dropdown/combobox control.
   */
  public formatDropdownFocusAnnouncement(el: HTMLElement, isAr: boolean): string {
    const nameRes = computeAccessibleName(el, this.rootDoc);
    const name = nameRes.name || (isAr ? 'حقل اختيار' : 'Selection field');

    const tag = el.tagName.toUpperCase();
    const roleAttr = (el.getAttribute('role') || '').toLowerCase();
    const isCombobox = tag === 'SELECT' || roleAttr === 'combobox' || roleAttr === 'listbox';

    let currentVal = '';
    if (tag === 'SELECT') {
      const select = el as HTMLSelectElement;
      const opt = select.selectedOptions[0] || select.options[select.selectedIndex];
      currentVal = opt ? (opt.text || opt.value) : '';
    } else {
      const activeId = el.getAttribute('aria-activedescendant');
      if (activeId) {
        const activeEl = this.rootDoc.getElementById(activeId);
        if (activeEl) currentVal = (activeEl.textContent || '').trim();
      }
      if (!currentVal) {
        const selEl = el.querySelector('[aria-selected="true"], [role="option"].selected');
        if (selEl) currentVal = (selEl.textContent || '').trim();
      }
      if (!currentVal && 'value' in el) {
        currentVal = (el as HTMLInputElement).value || '';
      }
    }

    let out = `${name}. `;
    out += isAr ? 'قائمة منسدلة. ' : 'Combo box. ';

    if (currentVal) {
      out += isAr ? `الخيار الحالي: ${currentVal}. ` : `Currently selected: ${currentVal}. `;
    }

    // Mission 05.8 Focus Guidance Instruction (Workstream B1)
    out += isAr
      ? 'استخدم مفاتيح الأسهم لاستكشاف الخيارات.'
      : 'Use the arrow keys to explore options.';

    if (el.hasAttribute('required') || el.getAttribute('aria-required') === 'true') {
      out += isAr ? ' مطلوب.' : ' Required.';
    }
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      out += isAr ? ' معطل.' : ' Disabled.';
    }

    return out.trim();
  }

  /**
   * Formats spoken announcement for a native <option>.
   * Example: "Option 3 of 4: Healthcare and mobility assistance."
   * Arabic: "مسار الخدمة. الخيار الثاني من أربعة: منحة الدعم السكني الميسر."
   */
  public formatNativeOptionAnnouncement(
    opt: HTMLOptionElement,
    index: number,
    total: number,
    isAr: boolean
  ): string {
    const text = (opt.text || opt.label || opt.value || '').trim();
    const humanIndex = index + 1;

    let groupPrefix = '';
    const parent = opt.parentElement;
    if (parent && parent.tagName.toUpperCase() === 'OPTGROUP') {
      const grp = parent as HTMLOptGroupElement;
      if (grp.label) {
        groupPrefix = isAr ? `مجموعة ${grp.label}، ` : `Group ${grp.label}, `;
      }
    }

    let posStr = '';
    if (isAr) {
      posStr = this.formatArabicPosition(humanIndex, total);
    } else {
      posStr = `Option ${humanIndex} of ${total}`;
    }

    let out = `${groupPrefix}${posStr}: ${text}.`;

    if (opt.disabled || (parent && parent.tagName.toUpperCase() === 'OPTGROUP' && (parent as HTMLOptGroupElement).disabled)) {
      out += isAr ? ' معطل.' : ' Disabled.';
    }

    return out;
  }

  /**
   * Formats spoken announcement for a custom ARIA option.
   */
  public formatCustomOptionAnnouncement(optEl: HTMLElement, isAr: boolean): string {
    const text = (optEl.textContent || optEl.getAttribute('aria-label') || '').trim();

    // Determine position
    let index = 1;
    let total = 1;

    if (optEl.hasAttribute('aria-posinset') && optEl.hasAttribute('aria-setsize')) {
      index = parseInt(optEl.getAttribute('aria-posinset')!, 10) || 1;
      total = parseInt(optEl.getAttribute('aria-setsize')!, 10) || 1;
    } else {
      const container = optEl.closest('[role="listbox"]') || optEl.parentElement;
      if (container) {
        const options = Array.from(container.querySelectorAll('[role="option"]'));
        index = options.indexOf(optEl) + 1;
        total = options.length;
      }
    }

    // Determine group context
    let groupPrefix = '';
    const groupEl = optEl.closest('[role="group"]');
    if (groupEl) {
      const gName = groupEl.getAttribute('aria-label') || computeAccessibleName(groupEl as HTMLElement, this.rootDoc).name;
      if (gName) {
        groupPrefix = isAr ? `مجموعة ${gName}، ` : `Group ${gName}, `;
      }
    }

    let posStr = isAr ? this.formatArabicPosition(index, total) : `Option ${index} of ${total}`;
    let out = `${groupPrefix}${posStr}: ${text}.`;

    if (optEl.getAttribute('aria-disabled') === 'true' || optEl.hasAttribute('disabled')) {
      out += isAr ? ' معطل.' : ' Disabled.';
    }

    return out;
  }

  /**
   * Natural Arabic ordinal and cardinal wording for option positions.
   * e.g. "الخيار الثاني من أربعة"
   */
  private formatArabicPosition(index: number, total: number): string {
    const ordinals = [
      '',
      'الأول',
      'الثاني',
      'الثالث',
      'الرابع',
      'الخامس',
      'السادس',
      'السابع',
      'الثامن',
      'التاسع',
      'العاشر',
    ];
    const cardinals = [
      '',
      'واحد',
      'اثنين',
      'ثلاثة',
      'أربعة',
      'خمسة',
      'ستة',
      'سبعة',
      'ثمانية',
      'تسعة',
      'عشرة',
    ];

    if (index >= 1 && index <= 10 && total >= 1 && total <= 10) {
      return `الخيار ${ordinals[index]} من ${cardinals[total]}`;
    }
    return `الخيار ${index} من ${total}`;
  }

  /**
   * Rapid navigation debouncer: immediately cancels previous speech and speaks new option.
   */
  private speakRapid(announcement: string): void {
    this.clearDebounce();
    this.debounceTimer = setTimeout(() => {
      this.speechReader.speak(announcement);
    }, 25);
  }

  private clearDebounce(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  public getCandidateIndex(): number | null {
    return this.candidateIndex;
  }

  public setCandidateIndex(index: number | null): void {
    this.candidateIndex = index;
  }

  public getLastSpokenOptionText(): string | null {
    return this.lastSpokenOptionText;
  }

  public getLastConfirmedValue(): string | null {
    return this.lastConfirmedValue;
  }

  public getActiveControl(): HTMLElement | null {
    return this.activeControl;
  }

  private findNextEnabledOptionIndex(
    options: HTMLOptionElement[],
    currentIndex: number,
    direction: 1 | -1
  ): number {
    let idx = currentIndex + direction;
    while (idx >= 0 && idx < options.length) {
      const opt = options[idx];
      const parentDisabled = opt.parentElement?.tagName.toUpperCase() === 'OPTGROUP' && (opt.parentElement as HTMLOptGroupElement).disabled;
      if (!opt.disabled && !parentDisabled) {
        return idx;
      }
      idx += direction;
    }
    return Math.max(0, Math.min(options.length - 1, currentIndex));
  }
}
