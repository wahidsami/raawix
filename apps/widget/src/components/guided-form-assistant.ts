/**
 * Guided Form Assistant Component for Raawi X Widget (Mission 05)
 *
 * Implements accessible, one-question-at-a-time form completion:
 * - Dynamic form discovery from real DOM and validated AssistiveMap
 * - Strict refusal to invent field names when unassociated/untrustworthy
 * - Clear bilingual (Arabic / English) prompts
 * - Spoken question prompts via browser-native SpeechReader
 * - Optional user-initiated microphone input (Web Speech API) with browser fallback
 * - Client-side validation and confirmation review
 * - Strict sensitive-data safeguards (browser-memory only, masking, zero external AI calls)
 * - Screen-reader live announcements and keyboard focus trapping
 * - Zero automatic form submission
 */

import type { I18nManager } from '../core/i18n';
import type { StateManager } from '../core/state';
import type { MapApiClient } from '../core/api-client';
import type { SpeechReader } from '../core/speech-reader';
import { detectSpeechCapabilities, isSensitiveFormField } from '../core/speech-capability';

export interface DiscoveredFormField {
  id: string;
  selector: string;
  name: string;
  label: string;
  type: 'text' | 'email' | 'tel' | 'number' | 'date' | 'select' | 'checkbox' | 'radio' | 'textarea' | 'password';
  required: boolean;
  value: string;
  options?: Array<{ value: string; label: string }>;
  isSensitive: boolean;
  element: HTMLElement;
  source: 'semantic-dom' | 'assistive-map' | 'unnamed-fallback';
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m] || m));
}

export class GuidedFormAssistant {
  private element: HTMLElement;
  private state: StateManager;
  private i18n: I18nManager;
  private apiClient?: MapApiClient;
  private speechReader?: SpeechReader;
  private shadow: ShadowRoot;

  private isModalOpen: boolean = false;
  private fields: DiscoveredFormField[] = [];
  private currentStepIndex: number = 0;
  private answers: Record<string, string> = {};
  private isListening: boolean = false;
  private speechRecognition: any = null;
  private stepError: string | null = null;
  private micNotice: string | null = null;
  private sensitiveConsent: boolean = false;
  private previouslyFocusedElement: HTMLElement | null = null;

  constructor(
    state: StateManager,
    i18n: I18nManager,
    shadow: ShadowRoot,
    apiClient?: MapApiClient,
    speechReader?: SpeechReader
  ) {
    this.state = state;
    this.i18n = i18n;
    this.shadow = shadow;
    this.apiClient = apiClient;
    this.speechReader = speechReader;

    this.element = document.createElement('div');
    this.element.id = 'raawi-form-assistant-dialog';
    this.element.className = 'raawi-assistant-dialog raawi-assistant-overlay';
    this.element.setAttribute('data-testid', 'raawi-form-assistant-dialog');
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-modal', 'true');
    this.element.setAttribute('aria-labelledby', 'raawi-assistant-title');
    this.element.style.position = 'fixed';
    this.element.style.inset = '0';
    this.element.style.width = '100vw';
    this.element.style.height = '100vh';
    this.element.style.zIndex = '2147483645';
    this.element.style.display = 'none';
    this.element.style.alignItems = 'center';
    this.element.style.justifyContent = 'center';
    this.element.style.padding = '16px';
    this.element.style.boxSizing = 'border-box';
    this.element.style.background = 'rgba(15, 23, 42, 0.65)';
    this.element.style.pointerEvents = 'auto';

    this.i18n.subscribe(() => {
      if (this.isModalOpen) {
        this.render();
      }
    });
  }

  public getElement(): HTMLElement {
    return this.element;
  }

  public getFocusableElements(): HTMLElement[] {
    const selector = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');
    return Array.from(this.element.querySelectorAll<HTMLElement>(selector)).filter((el) => {
      return !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true';
    });
  }

  public getDiscoveredFieldsCount(): number {
    return this.discoverFields().length;
  }

  /**
   * Discover interactive form fields on the host page.
   * Priority:
   * 1. AssistiveMap label overrides (for scanned defective pages)
   * 2. Semantic DOM labels (<label for="...">, aria-label)
   * 3. Fallback: "Unnamed Field" (strictly refuses to hallucinate names)
   */
  public discoverFields(): DiscoveredFormField[] {
    if (typeof document === 'undefined') return [];

    const discovered: DiscoveredFormField[] = [];
    const latestData = (typeof this.apiClient?.getData === 'function')
      ? this.apiClient.getData()
      : (typeof (this.apiClient as any)?.getLatestData === 'function')
      ? (this.apiClient as any).getLatestData()
      : null;
    const labelOverrides = latestData?.assistiveMap?.labelOverrides || {};

    // Find all forms or input containers
    const inputs = Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), select, textarea'
      )
    ).filter((el) => {
      // Exclude widget internal inputs
      return !el.closest('raawi-accessibility-widget') && !el.closest('.raawi-theme');
    });

    inputs.forEach((el, index) => {
      const tag = el.tagName.toLowerCase();
      const rawType = el.getAttribute('type')?.toLowerCase() || (tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : 'text');
      const id = el.id || `raawi-input-${index}`;
      const name = el.getAttribute('name') || id;
      const selector = el.id ? `#${el.id}` : `${tag}[name="${name}"]`;
      const required = el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';

      let label = '';
      let source: 'semantic-dom' | 'assistive-map' | 'unnamed-fallback' = 'unnamed-fallback';

      // 1. Check AssistiveMap Label Overrides first
      if (labelOverrides[selector] && labelOverrides[selector].label) {
        label = labelOverrides[selector].label;
        source = 'assistive-map';
      } else if (labelOverrides[`#${el.id}`] && labelOverrides[`#${el.id}`].label) {
        label = labelOverrides[`#${el.id}`].label;
        source = 'assistive-map';
      } else if (latestData?.assistiveMap?.forms && Array.isArray(latestData.assistiveMap.forms)) {
        for (const f of latestData.assistiveMap.forms) {
          const match = f.fields?.find((field: any) => field.selector === selector || (el.id && field.selector === `#${el.id}`));
          if (match && (match.candidateLabel || match.label?.en)) {
            label = match.candidateLabel || match.label?.en || '';
            source = 'assistive-map';
            break;
          }
        }
      }

      // 2. Check native semantic label association
      if (!label && el.id) {
        const associatedLabel = document.querySelector<HTMLLabelElement>(`label[for="${el.id}"]`);
        if (associatedLabel) {
          label = associatedLabel.textContent?.replace(/\*/g, '').trim() || '';
          source = 'semantic-dom';
        }
      }

      if (!label) {
        const parentLabel = el.closest('label');
        if (parentLabel) {
          const clone = parentLabel.cloneNode(true) as HTMLElement;
          clone.querySelectorAll('input, select, textarea').forEach((c) => c.remove());
          label = clone.textContent?.replace(/\*/g, '').trim() || '';
          if (label) source = 'semantic-dom';
        }
      }

      if (!label) {
        const ariaLabel = el.getAttribute('aria-label');
        if (ariaLabel) {
          label = ariaLabel.trim();
          source = 'semantic-dom';
        }
      }

      // 3. Fallback: STRICTLY refuse to invent missing labels on unassociated Bad DOM!
      if (!label) {
        const t = this.i18n.t();
        label = `${t.unnamedFieldFallback || 'Unnamed field'} (${selector})`;
        source = 'unnamed-fallback';
      }

      // Sensitive data detection across English and Arabic conventions
      const isSensitive = isSensitiveFormField({
        type: rawType,
        name,
        id,
        label: source !== 'unnamed-fallback' ? label : (el.getAttribute('placeholder') || ''),
        autocomplete: el.getAttribute('autocomplete') || '',
      });

      // Determine options if select
      let options: Array<{ value: string; label: string }> | undefined;
      if (tag === 'select') {
        const selectEl = el as HTMLSelectElement;
        options = Array.from(selectEl.options).map((opt) => ({
          value: opt.value,
          label: opt.text.trim(),
        }));
      }

      let normalizedType: DiscoveredFormField['type'] = 'text';
      if (['email', 'tel', 'number', 'date', 'password', 'checkbox', 'radio'].includes(rawType)) {
        normalizedType = rawType as DiscoveredFormField['type'];
      } else if (tag === 'select') {
        normalizedType = 'select';
      } else if (tag === 'textarea') {
        normalizedType = 'textarea';
      }

      discovered.push({
        id,
        selector,
        name,
        label,
        type: normalizedType,
        required,
        value: el.value || ((typeof HTMLInputElement !== 'undefined' ? el instanceof HTMLInputElement : ((el as any).type === 'checkbox' || (el as any).type === 'radio')) && el.checked ? 'true' : ''),
        options,
        isSensitive,
        element: el,
        source,
      });
    });

    return discovered;
  }

  public isOpen(): boolean {
    return this.isModalOpen && this.element.style.display !== 'none';
  }

  public focusFirstElement(): void {
    const focusables = this.getFocusableElements();
    if (focusables.length > 0) {
      focusables[0].focus();
    }
  }

  public open(): void {
    this.fields = this.discoverFields();
    this.currentStepIndex = 0;
    this.stepError = null;
    this.micNotice = null;
    this.sensitiveConsent = false;
    this.isModalOpen = true;

    // Initialize answer buffer from current host DOM values
    this.answers = {};
    this.fields.forEach((f) => {
      this.answers[f.selector] = f.value;
    });

    this.previouslyFocusedElement = (this.shadow.activeElement || document.activeElement) as HTMLElement;
    this.element.style.position = 'fixed';
    this.element.style.inset = '0';
    this.element.style.width = '100vw';
    this.element.style.height = '100vh';
    this.element.style.zIndex = '2147483645';
    this.element.style.display = 'flex';
    this.render();

    // Focus first interactive control inside assistant
    setTimeout(() => {
      const firstInput = this.element.querySelector<HTMLElement>(
        'input, select, textarea, button.raawi-btn-primary'
      );
      if (firstInput) {
        firstInput.focus();
      }
    }, 50);

    const t = this.i18n.t();
    this.announce(t.formAssistantTitle || 'Guided Form Assistant opened');
  }

  public close(): void {
    this.stopListening();
    if (this.speechReader) {
      try {
        this.speechReader.stop();
      } catch (e) {}
    }
    this.isModalOpen = false;
    this.element.style.display = 'none';

    if (
      this.previouslyFocusedElement &&
      this.previouslyFocusedElement.isConnected &&
      typeof this.previouslyFocusedElement.focus === 'function'
    ) {
      try {
        this.previouslyFocusedElement.focus();
      } catch (e) {}
    } else {
      const fallbackBtn = this.shadow.querySelector<HTMLElement>('#raawi-btn-form-assistant');
      fallbackBtn?.focus();
    }
  }

  private announce(msg: string): void {
    if (!msg) return;
    const inModalLive = this.element.querySelector('#raawi-assistant-live-region');
    if (inModalLive) {
      inModalLive.textContent = msg;
    }
    const win = this.shadow.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    const CustomEvt = (win as any)?.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (!CustomEvt) return;
    try {
      this.shadow.dispatchEvent(
        new CustomEvt('raawi-announce', {
          bubbles: true,
          composed: true,
          detail: { message: msg },
        })
      );
    } catch {}
  }

  public speakPrompt(text: string): void {
    if (!this.speechReader) return;
    const locale = this.state.getLocale();
    this.speechReader.speak(text, locale);
    this.announce(text);
  }

  public repeatQuestion(): void {
    if (this.currentStepIndex < this.fields.length) {
      const field = this.fields[this.currentStepIndex];
      const isAr = this.state.getLocale() === 'ar';
      const prompt = isAr
        ? `الحقل ${this.currentStepIndex + 1} من ${this.fields.length}: ${field.label}. ${field.required ? 'هذا الحقل إلزامي.' : 'هذا الحقل اختياري.'}`
        : `Field ${this.currentStepIndex + 1} of ${this.fields.length}: ${field.label}. ${field.required ? 'This field is required.' : 'This field is optional.'}`;
      this.speakPrompt(prompt);
    }
  }

  private toggleMicrophone(field: DiscoveredFormField): void {
    if (this.isListening) {
      this.stopListening();
      return;
    }

    const t = this.i18n.t();
    const capabilities = detectSpeechCapabilities();

    // Sensitive data safeguard: disable voice input on sensitive fields when not verified on-device
    if (field.isSensitive && capabilities.recognitionMode !== 'on-device') {
      this.micNotice = t.sensitiveVoiceDisabledNotice || 'Voice input is disabled for this sensitive field to protect your privacy. Please use the keyboard.';
      this.announce(this.micNotice);
      this.updateMicUi();
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRec) {
      this.micNotice = t.micUnsupported || 'Speech recognition not supported in this browser. Please type.';
      this.announce(this.micNotice);
      this.updateMicUi();
      return;
    }

    try {
      this.speechRecognition = new SpeechRec();
      this.speechRecognition.continuous = false;
      this.speechRecognition.interimResults = false;
      this.speechRecognition.lang = this.state.getLocale() === 'ar' ? 'ar-SA' : 'en-US';

      this.speechRecognition.onstart = () => {
        this.isListening = true;
        this.micNotice = null;
        this.updateMicUi();
      };

      this.speechRecognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          const val = transcript.trim();
          this.answers[field.selector] = val;
          const activeInput = this.element.querySelector<HTMLInputElement | HTMLTextAreaElement>('.raawi-assistant-active-input');
          if (activeInput) {
            activeInput.value = val;
          }
          this.announce(val);
        }
        this.stopListening();
      };

      this.speechRecognition.onerror = (event: any) => {
        const errType = (event && event.error) || 'unknown';
        console.warn('[RaawiX FormAssistant] Speech recognition error:', errType);
        if (errType === 'not-allowed' || errType === 'service-not-allowed') {
          this.micNotice = t.micPermissionDenied || 'Microphone permission was denied. Please allow microphone access.';
        } else if (errType === 'network') {
          this.micNotice = t.micNetworkError || 'Network or speech service error occurred.';
        } else if (errType === 'no-speech') {
          this.micNotice = t.micNoSpeechDetected || 'No speech was detected. Please try again.';
        } else {
          this.micNotice = `${t.micNetworkError || 'Speech error'}: ${errType}`;
        }
        this.announce(this.micNotice);
        this.stopListening();
      };

      this.speechRecognition.onend = () => {
        this.isListening = false;
        this.updateMicUi();
      };

      this.speechRecognition.start();
    } catch (err) {
      console.error('[RaawiX FormAssistant] Failed to start speech recognition:', err);
      this.stopListening();
    }
  }

  public stopListening(): void {
    this.isListening = false;
    if (this.speechRecognition) {
      try {
        if (typeof this.speechRecognition.abort === 'function') {
          this.speechRecognition.abort();
        } else {
          this.speechRecognition.stop();
        }
      } catch (e) {}
      this.speechRecognition = null;
    }
    this.updateMicUi();
  }

  private updateMicUi(): void {
    const micBtn = this.element.querySelector('#raawi-assistant-mic-btn') as HTMLButtonElement | null;
    const micNoticeEl = this.element.querySelector('#raawi-assistant-mic-notice') as HTMLElement | null;
    const t = this.i18n.t();

    if (micBtn) {
      if (this.isListening) {
        micBtn.classList.remove('raawi-btn-secondary');
        micBtn.classList.add('raawi-btn-danger');
        micBtn.setAttribute('aria-pressed', 'true');
        micBtn.innerHTML = `🔴 ${escapeHtml(t.micListening || 'Listening...')}`;
      } else {
        micBtn.classList.remove('raawi-btn-danger');
        micBtn.classList.add('raawi-btn-secondary');
        micBtn.setAttribute('aria-pressed', 'false');
        micBtn.innerHTML = `🎤 ${escapeHtml(t.micStart || 'Voice Input')}`;
      }
    }

    if (micNoticeEl) {
      if (this.micNotice) {
        micNoticeEl.style.display = 'block';
        micNoticeEl.textContent = `ℹ️ ${this.micNotice}`;
      } else {
        micNoticeEl.style.display = 'none';
        micNoticeEl.textContent = '';
      }
    }
  }

  private validateCurrentStep(): boolean {
    if (this.currentStepIndex >= this.fields.length) return true;

    const field = this.fields[this.currentStepIndex];
    const val = (this.answers[field.selector] || '').trim();
    const t = this.i18n.t();

    if (field.required && !val && field.type !== 'checkbox') {
      this.stepError = t.requiredFieldError || 'This field is required.';
      this.announce(this.stepError);
      return false;
    }

    if (field.type === 'email' && val) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(val)) {
        this.stepError = t.emailInvalidError || 'Please enter a valid email address.';
        this.announce(this.stepError);
        return false;
      }
    }

    this.stepError = null;
    return true;
  }

  public nextStep(): void {
    if (!this.validateCurrentStep()) {
      this.render();
      return;
    }

    this.stopListening();
    this.currentStepIndex++;
    this.render();

    // Auto-focus next input
    setTimeout(() => {
      const nextInput = this.element.querySelector<HTMLElement>('.raawi-assistant-active-input');
      if (nextInput) nextInput.focus();
    }, 50);

    const t = this.i18n.t();
    if (this.currentStepIndex < this.fields.length) {
      const field = this.fields[this.currentStepIndex];
      const stepText = (t.formStepOf || 'Field {current} of {total}')
        .replace('{current}', String(this.currentStepIndex + 1))
        .replace('{total}', String(this.fields.length));
      this.announce(`${stepText}: ${field.label}`);
    } else {
      this.announce(t.reviewTitle || 'Review Form Answers');
    }
  }

  public prevStep(): void {
    this.stopListening();
    if (this.currentStepIndex > 0) {
      this.currentStepIndex--;
      this.stepError = null;
      this.render();

      setTimeout(() => {
        const prevInput = this.element.querySelector<HTMLElement>('.raawi-assistant-active-input');
        if (prevInput) prevInput.focus();
      }, 50);
    }
  }

  public skipStep(): void {
    this.stopListening();
    this.stepError = null;
    this.currentStepIndex++;
    this.render();
  }

  private applyAnswersToDom(): void {
    this.fields.forEach((field) => {
      const answerVal = this.answers[field.selector];
      if (answerVal === undefined) return;

      const el = field.element as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      if (!el || !el.isConnected) return;

      const win = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
      const Evt = (win as any)?.Event || (typeof Event !== 'undefined' ? Event : null);

      if (field.type === 'checkbox') {
        (el as HTMLInputElement).checked = answerVal === 'true';
        if (Evt) {
          try {
            el.dispatchEvent(new Evt('change', { bubbles: true }));
          } catch {}
        }
      } else {
        el.value = answerVal;
        if (Evt) {
          try {
            el.dispatchEvent(new Evt('input', { bubbles: true }));
            el.dispatchEvent(new Evt('change', { bubbles: true }));
          } catch {}
        }
      }
    });

    const t = this.i18n.t();
    const successMsg = t.formAppliedSuccess || 'Form filled successfully. Please review and submit manually.';
    this.announce(successMsg);
    if (typeof alert === 'function') {
      try {
        alert(successMsg);
      } catch {}
    }
    this.close();
  }

  public render(): void {
    const t = this.i18n.t();
    const locale = this.state.getLocale();
    const isRtl = locale === 'ar';
    const totalFields = this.fields.length;

    if (totalFields === 0) {
      this.element.innerHTML = `
        <div class="raawi-assistant-card" style="padding: 24px; text-align: center;">
          <div style="font-size: 28px; margin-bottom: 12px;">📋</div>
          <h3 id="raawi-assistant-title" style="margin: 0 0 8px 0; font-size: 1.15rem;">${escapeHtml(t.formAssistantTitle || 'Guided Form Assistant')}</h3>
          <p style="color: var(--raawi-text-muted, #64748b); font-size: 0.95rem; margin-bottom: 20px;">
            ${escapeHtml(t.formAssistantNoForms || 'No interactive form fields found on this page.')}
          </p>
          <button type="button" class="btn raawi-btn-secondary" id="raawi-assistant-close-empty">
            ${escapeHtml(t.closeAssistant || 'Close')}
          </button>
        </div>
      `;
      this.element.querySelector('#raawi-assistant-close-empty')?.addEventListener('click', () => this.close());
      return;
    }

    const isReview = this.currentStepIndex >= totalFields;
    const currentField = !isReview ? this.fields[this.currentStepIndex] : null;

    const capabilities = detectSpeechCapabilities();
    let privacyNoticeText = t.voicePrivacyBrowserManaged;
    if (capabilities.recognitionMode === 'on-device') {
      privacyNoticeText = t.voicePrivacyOnDevice;
    } else if (capabilities.recognitionMode === 'unavailable') {
      privacyNoticeText = t.voicePrivacyUnavailable;
    }

    let contentHtml = '';

    if (isReview) {
      // ----------------------------------------------------
      // REVIEW STEP
      // ----------------------------------------------------
      const fieldsListHtml = this.fields
        .map((f, idx) => {
          const rawVal = this.answers[f.selector] || '';
          let displayVal = rawVal;
          if (f.isSensitive && rawVal && !this.sensitiveConsent) {
            displayVal = '•••••••• (' + (t.sensitiveValueMasked || 'Masked sensitive data') + ')';
          }
          if (f.type === 'checkbox') {
            displayVal = rawVal === 'true' ? '✓ ' + (locale === 'ar' ? 'موافق' : 'Checked') : '✗ ' + (locale === 'ar' ? 'غير موافق' : 'Unchecked');
          }
          if (!displayVal) {
            displayVal = `<em style="color: #94a3b8;">${locale === 'ar' ? 'لم تتم الإجابة' : 'Not answered'}</em>`;
          }

          return `
            <div class="raawi-assistant-review-item" style="display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--raawi-border, #e2e8f0); gap: 12px;">
              <div style="flex: 1;">
                <div style="font-weight: 600; font-size: 0.9rem; color: var(--raawi-text, #0f172a);">
                  ${idx + 1}. ${escapeHtml(f.label)}
                  ${f.required ? `<span style="color: #b91c1c;">*</span>` : ''}
                </div>
                <div style="font-size: 0.85rem; color: var(--raawi-text-muted, #64748b); margin-top: 2px;">
                  ${f.isSensitive && !this.sensitiveConsent ? displayVal : escapeHtml(displayVal)}
                </div>
              </div>
              <button type="button" class="raawi-assistant-edit-btn" data-edit-step="${idx}" style="background: none; border: 1px solid #cbd5e1; border-radius: 4px; padding: 4px 8px; font-size: 0.8rem; cursor: pointer;">
                ${locale === 'ar' ? 'تعديل' : 'Edit'}
              </button>
            </div>
          `;
        })
        .join('');

      contentHtml = `
        <div class="raawi-assistant-review-step">
          <div style="margin-bottom: 16px;">
            <h4 style="margin: 0 0 6px 0; font-size: 1.1rem; color: var(--raawi-text, #0f172a);">${escapeHtml(t.reviewTitle || 'Review Form Answers')}</h4>
            <p style="margin: 0; font-size: 0.85rem; color: var(--raawi-text-muted, #64748b);">${escapeHtml(t.reviewDesc || 'Review before filling host form. Sensitive data is kept safe in browser memory.')}</p>
          </div>

          <div style="max-height: 240px; overflow-y: auto; border: 1px solid var(--raawi-border, #e2e8f0); border-radius: 8px; margin-bottom: 16px;">
            ${fieldsListHtml}
          </div>

          <!-- Sensitive read-back explicit consent toggle -->
          <div style="margin-bottom: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 12px;">
            <label style="display: flex; align-items: center; gap: 8px; font-size: 0.85rem; cursor: pointer;">
              <input type="checkbox" id="raawi-assistant-consent-chk" aria-label="${escapeHtml(t.readSensitiveConsent || 'Allow unmasking and spoken read-back of sensitive fields')}" ${this.sensitiveConsent ? 'checked' : ''} />
              <span>${escapeHtml(t.readSensitiveConsent || 'Allow unmasking and spoken read-back of sensitive fields')}</span>
            </label>
          </div>

          <div style="display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap;">
            <button type="button" class="btn raawi-btn-secondary" id="raawi-assistant-review-cancel-btn">
              ${escapeHtml(t.cancel || 'Cancel')}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-assistant-back-to-last">
              ${escapeHtml(t.prevField || 'Back')}
            </button>
            <button type="button" class="btn raawi-btn-primary" id="raawi-assistant-apply-btn" style="background: #0d9488; color: #ffffff;">
              ✓ ${escapeHtml(t.applyToForm || 'Apply to Form')}
            </button>
          </div>
        </div>
      `;
    } else if (currentField) {
      // ----------------------------------------------------
      // QUESTION STEP
      // ----------------------------------------------------
      const stepText = (t.formStepOf || 'Field {current} of {total}')
        .replace('{current}', String(this.currentStepIndex + 1))
        .replace('{total}', String(totalFields));

      const currentValue = this.answers[currentField.selector] || '';

      let inputControlHtml = '';
      if (currentField.type === 'select' && currentField.options) {
        const optionsHtml = currentField.options
          .map(
            (opt) => `
          <option value="${escapeHtml(opt.value)}" ${opt.value === currentValue ? 'selected' : ''}>
            ${escapeHtml(opt.label)}
          </option>
        `
          )
          .join('');
        inputControlHtml = `
          <select class="raawi-assistant-active-input raawi-control-input" style="width: 100%; padding: 10px 12px; font-size: 1rem; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff;">
            ${optionsHtml}
          </select>
        `;
      } else if (currentField.type === 'checkbox') {
        inputControlHtml = `
          <label style="display: flex; align-items: center; gap: 10px; padding: 12px; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; cursor: pointer;">
            <input type="checkbox" class="raawi-assistant-active-input" ${currentValue === 'true' ? 'checked' : ''} style="width: 20px; height: 20px;" />
            <span style="font-size: 0.95rem; font-weight: 500;">${escapeHtml(currentField.label)}</span>
          </label>
        `;
      } else {
        inputControlHtml = `
          <input
            type="${currentField.type === 'password' ? 'password' : 'text'}"
            class="raawi-assistant-active-input raawi-control-input"
            value="${escapeHtml(currentValue)}"
            placeholder="${escapeHtml(currentField.label)}"
            style="width: 100%; padding: 10px 12px; font-size: 1rem; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box;"
          />
        `;
      }

      contentHtml = `
        <div class="raawi-assistant-step-card">
          <!-- Step Progress -->
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
            <span class="raawi-badge raawi-badge-neutral" style="font-size: 0.85rem; font-weight: 600;">
              ${escapeHtml(stepText)}
            </span>
            <span class="raawi-badge ${currentField.required ? 'raawi-badge-warning' : 'raawi-badge-neutral'}" style="font-size: 0.8rem;">
              ${currentField.required ? '★ ' + escapeHtml(t.formRequiredBadge || 'Required') : escapeHtml(t.formOptionalBadge || 'Optional')}
            </span>
          </div>

          <!-- Prompt Header & Audio Trigger -->
          <div style="margin-bottom: 16px;">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px;">
              <h4 class="raawi-assistant-field-label" style="margin: 0; font-size: 1.15rem; color: var(--raawi-text, #0f172a); line-height: 1.4;">
                ${escapeHtml(currentField.label)}
              </h4>
              <div style="display: flex; gap: 6px;">
                <button
                  type="button"
                  id="raawi-assistant-speak-prompt-btn"
                  class="btn raawi-btn-secondary"
                  style="padding: 6px 10px; font-size: 0.85rem; flex-shrink: 0;"
                  title="${escapeHtml(t.speakQuestion || 'Listen to Question')}"
                  aria-label="${escapeHtml(t.speakQuestion || 'Listen to Question')}"
                >
                  🔊 ${escapeHtml(t.speakQuestion || 'Listen')}
                </button>
                <button
                  type="button"
                  id="raawi-assistant-repeat-prompt-btn"
                  class="btn raawi-btn-secondary"
                  style="padding: 6px 10px; font-size: 0.85rem; flex-shrink: 0;"
                  title="${escapeHtml(t.repeatQuestion || 'Repeat Question')}"
                  aria-label="${escapeHtml(t.repeatQuestion || 'Repeat Question')}"
                >
                  🔁 ${escapeHtml(t.repeatQuestion || 'Repeat')}
                </button>
              </div>
            </div>
            ${
              currentField.source === 'unnamed-fallback'
                ? `<div style="font-size: 0.8rem; color: #b91c1c; margin-top: 4px;">⚠️ ${locale === 'ar' ? 'حقل يفتقر لتسمية برمجية مرتبطة في الصفحة' : 'Control lacks programmatic label association on page'}</div>`
                : ''
            }
          </div>

          <!-- Active Input Control -->
          <div style="margin-bottom: 12px;">
            ${inputControlHtml}
          </div>

          <!-- Voice Dictation Button (Microphone) -->
          <div style="display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <button
                type="button"
                id="raawi-assistant-mic-btn"
                class="btn ${this.isListening ? 'raawi-btn-danger' : 'raawi-btn-secondary'}"
                style="padding: 6px 14px; font-size: 0.85rem; display: inline-flex; align-items: center; gap: 6px;"
                aria-label="${this.isListening ? escapeHtml(t.micStop || 'Stop Listening') : escapeHtml(t.micStart || 'Voice Input')}"
                aria-pressed="${this.isListening ? 'true' : 'false'}"
                ${currentField.isSensitive && capabilities.recognitionMode !== 'on-device' ? 'disabled aria-disabled="true"' : ''}
              >
                🎤 ${this.isListening ? escapeHtml(t.micListening || 'Listening...') : escapeHtml(t.micStart || 'Voice Input')}
              </button>
              <span id="raawi-assistant-mic-indicator" style="font-size: 0.8rem; color: #dc2626; font-weight: 600; display: ${this.isListening ? 'inline' : 'none'}; animation: pulse 1s infinite;">
                ${this.isListening ? (locale === 'ar' ? '● جارٍ تسجيل الصوت...' : '● Recording speech...') : ''}
              </span>
            </div>
            ${
              currentField.isSensitive && capabilities.recognitionMode !== 'on-device'
                ? `<div id="raawi-assistant-sensitive-warning" style="font-size: 0.8rem; color: #b45309; background: #fffbeb; border: 1px solid #fef3c7; border-radius: 6px; padding: 6px 10px;">🛡️ ${escapeHtml(t.sensitiveVoiceDisabledNotice || 'Voice input is disabled for this sensitive field to protect your privacy. Please use the keyboard.')}</div>`
                : ''
            }
          </div>

          <!-- Feedback / Error Notice -->
          ${
            this.stepError
              ? `<div style="background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 8px 12px; border-radius: 6px; font-size: 0.85rem; margin-bottom: 16px;" role="alert">⚠️ ${escapeHtml(this.stepError)}</div>`
              : ''
          }
          <div id="raawi-assistant-mic-notice" style="background: #fffbeb; border: 1px solid #fef3c7; color: #b45309; padding: 8px 12px; border-radius: 6px; font-size: 0.85rem; margin-bottom: 16px; display: ${this.micNotice ? 'block' : 'none'};">
            ${this.micNotice ? 'ℹ️ ' + escapeHtml(this.micNotice) : ''}
          </div>

          <!-- Step Action Buttons -->
          <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #e2e8f0; padding-top: 14px; gap: 8px; flex-wrap: wrap;">
            <div style="display: flex; gap: 8px;">
              <button
                type="button"
                id="raawi-assistant-cancel-btn"
                class="btn raawi-btn-secondary"
                style="padding: 8px 12px; font-size: 0.9rem;"
              >
                ${escapeHtml(t.cancel || 'Cancel')}
              </button>
              <button
                type="button"
                id="raawi-assistant-prev-btn"
                class="btn raawi-btn-secondary"
                ${this.currentStepIndex === 0 ? 'disabled' : ''}
                style="padding: 8px 16px; font-size: 0.9rem;"
              >
                ${isRtl ? '→ ' + escapeHtml(t.prevField || 'Back') : '← ' + escapeHtml(t.prevField || 'Back')}
              </button>
            </div>
            <div style="display: flex; gap: 8px;">
              ${
                !currentField.required
                  ? `<button type="button" id="raawi-assistant-skip-btn" class="btn raawi-btn-secondary" style="padding: 8px 14px; font-size: 0.9rem;">${escapeHtml(t.skipField || 'Skip')}</button>`
                  : ''
              }
              <button
                type="button"
                id="raawi-assistant-next-btn"
                class="btn raawi-btn-primary"
                style="padding: 8px 20px; font-size: 0.9rem; background: #0d9488; color: #ffffff;"
              >
                ${this.currentStepIndex === totalFields - 1 ? escapeHtml(t.reviewTitle || 'Review') + ' →' : isRtl ? '← ' + escapeHtml(t.nextField || 'Next') : escapeHtml(t.nextField || 'Next') + ' →'}
              </button>
            </div>
          </div>
        </div>
      `;
    }

    this.element.innerHTML = `
      <div class="raawi-assistant-modal" style="direction: ${isRtl ? 'rtl' : 'ltr'};">
        <!-- Live region for screen readers inside modal dialog -->
        <div class="raawi-sr-only" role="status" aria-live="polite" aria-atomic="true" id="raawi-assistant-live-region"></div>
        <!-- Modal Header -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 16px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 1.25rem;">✨</span>
            <h3 id="raawi-assistant-title" style="margin: 0; font-size: 1.15rem; color: #0f172a;">${escapeHtml(t.formAssistantTitle || 'Guided Form Assistant')}</h3>
          </div>
          <button type="button" id="raawi-assistant-close-x" style="background: none; border: none; font-size: 1.4rem; color: #64748b; cursor: pointer; padding: 0 4px;" aria-label="${escapeHtml(t.closeAssistant || 'Close')}">
            ×
          </button>
        </div>

        <!-- Body Content -->
        ${contentHtml}

        <!-- Privacy & Honest Processing Notice -->
        <div id="raawi-assistant-privacy-notice" style="margin-top: 14px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 0.75rem; color: #64748b; text-align: center;">
          🔒 ${escapeHtml(privacyNoticeText)}
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    // Close & Cancel buttons
    this.element.querySelector('#raawi-assistant-close-x')?.addEventListener('click', () => this.close());
    this.element.querySelector('#raawi-assistant-cancel-btn')?.addEventListener('click', () => this.close());
    this.element.querySelector('#raawi-assistant-review-cancel-btn')?.addEventListener('click', () => this.close());
    this.element.querySelector('#raawi-assistant-close-btn')?.addEventListener('click', () => this.close());

    // Backdrop click dismisses modal
    this.element.onclick = (e: MouseEvent) => {
      if (e.target === this.element) {
        this.close();
      }
    };

    // Next / Previous / Skip
    this.element.querySelector('#raawi-assistant-next-btn')?.addEventListener('click', () => {
      this.syncActiveInputToAnswer();
      this.nextStep();
    });

    this.element.querySelector('#raawi-assistant-prev-btn')?.addEventListener('click', () => {
      this.syncActiveInputToAnswer();
      this.prevStep();
    });

    this.element.querySelector('#raawi-assistant-skip-btn')?.addEventListener('click', () => {
      this.skipStep();
    });

    // Speak Prompt & Repeat Prompt
    this.element.querySelector('#raawi-assistant-speak-prompt-btn')?.addEventListener('click', () => {
      if (this.currentStepIndex < this.fields.length) {
        const field = this.fields[this.currentStepIndex];
        const isAr = this.state.getLocale() === 'ar';
        const prompt = isAr
          ? `الحقل ${this.currentStepIndex + 1} من ${this.fields.length}: ${field.label}. ${field.required ? 'هذا الحقل إلزامي.' : 'هذا الحقل اختياري.'}`
          : `Field ${this.currentStepIndex + 1} of ${this.fields.length}: ${field.label}. ${field.required ? 'This field is required.' : 'This field is optional.'}`;
        this.speakPrompt(prompt);
      }
    });

    this.element.querySelector('#raawi-assistant-repeat-prompt-btn')?.addEventListener('click', () => {
      this.repeatQuestion();
    });

    // Voice Dictation
    this.element.querySelector('#raawi-assistant-mic-btn')?.addEventListener('click', () => {
      if (this.currentStepIndex < this.fields.length) {
        this.toggleMicrophone(this.fields[this.currentStepIndex]);
      }
    });

    // Input changes
    const activeInput = this.element.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      '.raawi-assistant-active-input'
    );
    if (activeInput && this.currentStepIndex < this.fields.length) {
      const field = this.fields[this.currentStepIndex];
      const handler = () => {
        if (field.type === 'checkbox') {
          this.answers[field.selector] = (activeInput as HTMLInputElement).checked ? 'true' : 'false';
        } else {
          this.answers[field.selector] = activeInput.value;
        }
      };
      activeInput.addEventListener('input', handler);
      activeInput.addEventListener('change', handler);
      activeInput.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Enter' && field.type !== 'textarea') {
          e.preventDefault();
          this.syncActiveInputToAnswer();
          this.nextStep();
        }
      });
    }

    // Review Step interactions
    this.element.querySelectorAll<HTMLButtonElement>('.raawi-assistant-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stepIdx = parseInt(btn.getAttribute('data-edit-step') || '0', 10);
        this.currentStepIndex = stepIdx;
        this.render();
      });
    });

    this.element.querySelector('#raawi-assistant-consent-chk')?.addEventListener('change', (e: Event) => {
      this.sensitiveConsent = (e.target as HTMLInputElement).checked;
      this.render();
    });

    this.element.querySelector('#raawi-assistant-back-to-last')?.addEventListener('click', () => {
      this.currentStepIndex = this.fields.length - 1;
      this.render();
    });

    this.element.querySelector('#raawi-assistant-apply-btn')?.addEventListener('click', () => {
      this.applyAnswersToDom();
    });
  }

  private syncActiveInputToAnswer(): void {
    if (this.currentStepIndex >= this.fields.length) return;
    const field = this.fields[this.currentStepIndex];
    const activeInput = this.element.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      '.raawi-assistant-active-input'
    );
    if (activeInput) {
      if (field.type === 'checkbox') {
        this.answers[field.selector] = (activeInput as HTMLInputElement).checked ? 'true' : 'false';
      } else {
        this.answers[field.selector] = activeInput.value;
      }
    }
  }
}
