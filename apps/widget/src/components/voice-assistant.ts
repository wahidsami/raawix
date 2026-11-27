/**
 * Accessible Voice Assistant Mode Component for Raawi X Widget
 * 
 * Provides accessible, voice-driven interaction for blind and low-vision users
 * using standard browser Web Speech APIs (SpeechSynthesis & SpeechRecognition).
 * 
 * Strict Guarantees:
 * - 100% Client-Side / Zero External Network or AI API Calls
 * - Deterministic, allowlisted voice command registry (English & Arabic)
 * - Explicit user activation, microphone permission disclosure and controls
 * - Visual and accessible status indicators (Speaking, Listening, Processing, Waiting, Paused, Unavailable)
 * - Immediate microphone cutoff on exit, cancellation, or error
 */

import type { StateManager } from '../core/state';
import type { I18nManager } from '../core/i18n';
import { SpeechReader } from '../core/speech-reader';
import { detectSpeechCapabilities } from '../core/speech-capability';
import type { GuidedFormAssistant } from './guided-form-assistant';
import type { PanelComponent } from './panel';

export type VoiceStatus = 'speaking' | 'listening' | 'processing' | 'waiting' | 'paused' | 'unavailable';

export interface VoiceCommandMatch {
  id: string;
  action: () => void;
  confirmation: { ar: string; en: string };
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

function normalizeVoiceText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()؟?]/g, '')
    // Normalize Arabic alefs, yaa, taa marbuta
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export class VoiceAssistantComponent {
  private element: HTMLElement;
  private state: StateManager;
  private i18n: I18nManager;
  private speechReader: SpeechReader;
  private formAssistant: GuidedFormAssistant;
  private panel: PanelComponent;
  private shadow: ShadowRoot;

  private isModalOpen: boolean = false;
  private status: VoiceStatus = 'waiting';
  private speechRecognition: any = null;
  private lastTranscript: string = '';
  private lastResponse: string = '';
  private errorMessage: string | null = null;
  private previouslyFocusedElement: HTMLElement | null = null;

  constructor(
    state: StateManager,
    i18n: I18nManager,
    shadow: ShadowRoot,
    speechReader?: SpeechReader,
    formAssistant?: GuidedFormAssistant,
    panel?: PanelComponent
  ) {
    this.state = state;
    this.i18n = i18n;
    this.shadow = shadow;
    this.speechReader = speechReader || new SpeechReader(state, i18n);
    this.formAssistant = formAssistant;
    this.panel = panel;

    this.element = document.createElement('div');
    this.element.id = 'raawi-voice-assistant-dialog';
    this.element.className = 'raawi-voice-assistant-dialog';
    this.element.setAttribute('data-testid', 'raawi-voice-assistant-dialog');
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-modal', 'true');
    this.element.setAttribute('aria-labelledby', 'raawi-voice-title');
    this.element.style.position = 'fixed';
    this.element.style.inset = '0';
    this.element.style.width = '100vw';
    this.element.style.height = '100vh';
    this.element.style.zIndex = '2147483646';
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

  public isOpen(): boolean {
    return this.isModalOpen && this.element.style.display !== 'none';
  }

  public getStatus(): VoiceStatus {
    return this.status;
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
      if (el.hasAttribute('disabled')) return false;
      if (el.getAttribute('aria-hidden') === 'true') return false;
      if (el.style.display === 'none') return false;
      return true;
    });
  }

  public focusFirstElement(): void {
    // Prioritize start listening button for immediate voice/spacebar interaction
    const startBtn = this.element.querySelector<HTMLElement>('#raawi-voice-start-btn');
    if (startBtn && !startBtn.hasAttribute('disabled')) {
      startBtn.focus();
      return;
    }
    const focusables = this.getFocusableElements();
    if (focusables.length > 0) {
      focusables[0].focus();
    }
  }

  public static isRecognitionSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)
    );
  }

  public static isSynthesisSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.speechSynthesis === 'object' &&
      window.speechSynthesis !== null &&
      'SpeechSynthesisUtterance' in window
    );
  }

  public open(autoListenOverride?: boolean): void {
    this.isModalOpen = true;
    this.errorMessage = null;
    this.lastTranscript = '';
    this.lastResponse = '';
    this.previouslyFocusedElement = (this.shadow.activeElement || document.activeElement) as HTMLElement;

    this.element.style.display = 'flex';

    // Move initial focus into dialog
    setTimeout(() => {
      this.focusFirstElement();
    }, 50);

    if (!VoiceAssistantComponent.isSynthesisSupported() && !VoiceAssistantComponent.isRecognitionSupported()) {
      this.status = 'unavailable';
      this.errorMessage = this.i18n.t().voiceStatusUnavailable || 'Speech services are not supported in this browser.';
      this.render();
      this.announce(this.errorMessage);
      return;
    }

    const t = this.i18n.t();
    const isAr = this.state.getLocale() === 'ar';
    const welcomeText = isAr
      ? (t.voiceAssistantWelcome || 'مرحباً! أنا راوي، مساعدك لإمكانية الوصول. كيف يمكنني مساعدتك اليوم؟')
      : (t.voiceAssistantWelcome || "Hello! I'm Raawi, your accessibility assistant. What would you like me to help you with today?");

    this.lastResponse = welcomeText;
    this.status = 'speaking';
    this.render();
    this.announce(welcomeText);

    const shouldAutoListen =
      typeof autoListenOverride === 'boolean'
        ? autoListenOverride
        : this.state.getSettings().quickVoiceAutoListen;

    // Speak welcome message
    this.speechReader.speak(welcomeText, this.state.getLocale(), () => {
      if (!this.isModalOpen) return;
      if (shouldAutoListen) {
        this.startListening();
      } else {
        this.status = 'waiting';
        this.render();
        const hintText =
          t.quickVoiceWaitingNotice ||
          (isAr
            ? 'المساعد في الانتظار. اضغط زر بدء الاستماع أو مفتاح المسافة للتحدث.'
            : 'Voice assistant is ready. Press Start Listening or press Space to speak a command.');
        this.announce(hintText);
      }
    });
  }

  public close(): void {
    this.stopListening();
    if (this.speechReader) {
      try {
        this.speechReader.stop();
      } catch (e) {}
    }
    this.isModalOpen = false;
    this.status = 'waiting';
    this.element.style.display = 'none';

    if (this.previouslyFocusedElement && typeof this.previouslyFocusedElement.focus === 'function') {
      try {
        this.previouslyFocusedElement.focus();
      } catch (e) {}
    }
  }

  public startListening(): void {
    if (!VoiceAssistantComponent.isRecognitionSupported()) {
      this.status = 'unavailable';
      this.errorMessage = this.i18n.t().micUnsupported || 'Speech recognition is not supported in this browser.';
      this.render();
      this.announce(this.errorMessage);
      return;
    }

    // Cancel any active TTS playback so assistant does not hear itself
    this.speechReader.stop();

    // Immediately reflect active listening state in UI upon explicit user activation
    this.status = 'listening';
    this.errorMessage = null;
    this.render();

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    try {
      if (this.speechRecognition) {
        try {
          this.speechRecognition.stop();
        } catch (e) {}
        this.speechRecognition = null;
      }

      this.speechRecognition = new SpeechRec();
      this.speechRecognition.continuous = false;
      this.speechRecognition.interimResults = false;
      this.speechRecognition.lang = this.state.getLocale() === 'ar' ? 'ar-SA' : 'en-US';

      this.speechRecognition.onstart = () => {
        this.status = 'listening';
        this.errorMessage = null;
        this.render();
        const t = this.i18n.t();
        this.announce(t.voiceStatusListening || 'Listening...');
      };

      this.speechRecognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          this.lastTranscript = transcript.trim();
          this.status = 'processing';
          this.render();
          this.announce(`${this.lastTranscript}`);
          this.processVoiceCommand(this.lastTranscript);
        } else {
          this.status = 'waiting';
          this.render();
        }
      };

      this.speechRecognition.onerror = (event: any) => {
        const errType = (event && event.error) || 'unknown';
        console.warn('[RaawiX VoiceAssistant] Speech recognition error:', errType);
        const t = this.i18n.t();

        if (errType === 'not-allowed' || errType === 'service-not-allowed') {
          this.status = 'unavailable';
          this.errorMessage = t.micPermissionDenied || 'Microphone access denied. Please allow microphone permission.';
        } else if (errType === 'network') {
          this.status = 'waiting';
          this.errorMessage = t.micNetworkError || 'Speech network error occurred.';
        } else if (errType === 'no-speech') {
          this.status = 'waiting';
          this.errorMessage = t.micNoSpeechDetected || 'No speech detected. Please speak clearly.';
        } else {
          this.status = 'waiting';
          this.errorMessage = `${t.micNetworkError || 'Speech error'}: ${errType}`;
        }

        this.render();
        if (this.errorMessage) {
          this.announce(this.errorMessage);
        }
      };

      this.speechRecognition.onend = () => {
        if (this.status === 'listening') {
          this.status = 'waiting';
          this.render();
        }
        this.speechRecognition = null;
      };

      this.speechRecognition.start();
    } catch (err: any) {
      console.error('[RaawiX VoiceAssistant] Failed to start speech recognition:', err);
      this.status = 'unavailable';
      this.errorMessage = err?.message || 'Failed to start speech recognition';
      this.render();
      this.announce(this.errorMessage);
    }
  }

  public stopListening(): void {
    if (this.speechReader) {
      try {
        this.speechReader.stop();
      } catch (e) {}
    }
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
    this.status = 'waiting';
    this.render();
  }

  /**
   * Deterministic allowlisted voice command registry matching
   */
  public processVoiceCommand(rawTranscript: string): void {
    const text = normalizeVoiceText(rawTranscript);
    const locale = this.state.getLocale();
    const t = this.i18n.t();

    // 1. Read Page / Start Reading
    if (
      text.includes('اقرا الصفحة') ||
      text.includes('اقرا هذه الصفحة') ||
      text.includes('قراءة الصفحة') ||
      text.includes('ابدأ القراءة') ||
      text.includes('ابدا القراءة') ||
      text.includes('read this page') ||
      text.includes('read page') ||
      text.includes('start reading') ||
      text.includes('read the page')
    ) {
      const confirmMsg = t.voiceCmdReadPageSuccess || (locale === 'ar' ? 'جارٍ قراءة محتوى الصفحة.' : 'Reading page content.');
      this.respondAndExecute(confirmMsg, () => {
        this.speechReader.read();
      });
      return;
    }

    // 2. Stop Reading
    if (
      text.includes('توقف عن القراءة') ||
      text.includes('وقف القراءة') ||
      text.includes('اسكت') ||
      text.includes('صمت') ||
      text.includes('stop reading') ||
      text.includes('pause reading') ||
      text.includes('silence') ||
      text.includes('be quiet')
    ) {
      const confirmMsg = t.voiceCmdStopReadingSuccess || (locale === 'ar' ? 'تم إيقاف القراءة.' : 'Reading stopped.');
      this.respondAndExecute(confirmMsg, () => {
        this.speechReader.stop();
      });
      return;
    }

    // 3. Increase Text Size
    if (
      text.includes('كبر الخط') ||
      text.includes('تكبير الخط') ||
      text.includes('خط اكبر') ||
      text.includes('زيادة حجم الخط') ||
      text.includes('increase text') ||
      text.includes('increase text size') ||
      text.includes('bigger text') ||
      text.includes('larger text') ||
      text.includes('zoom in')
    ) {
      const confirmMsg = t.voiceCmdIncreaseTextSuccess || (locale === 'ar' ? 'تم تكبير حجم الخط.' : 'Text size increased.');
      this.respondAndExecute(confirmMsg, () => {
        const current = this.state.getSettings().textSize;
        this.state.updateSetting('textSize', Math.min(2.0, Math.round((current + 0.1) * 10) / 10));
      });
      return;
    }

    // 4. Decrease Text Size
    if (
      text.includes('صغر الخط') ||
      text.includes('تصغير الخط') ||
      text.includes('خط اصغر') ||
      text.includes('تقليل حجم الخط') ||
      text.includes('decrease text') ||
      text.includes('decrease text size') ||
      text.includes('smaller text') ||
      text.includes('zoom out')
    ) {
      const confirmMsg = t.voiceCmdDecreaseTextSuccess || (locale === 'ar' ? 'تم تصغير حجم الخط.' : 'Text size decreased.');
      this.respondAndExecute(confirmMsg, () => {
        const current = this.state.getSettings().textSize;
        this.state.updateSetting('textSize', Math.max(0.8, Math.round((current - 0.1) * 10) / 10));
      });
      return;
    }

    // 5. Open Reading Tools
    if (
      text.includes('افتح ادوات القراءة') ||
      text.includes('ادوات القراءة') ||
      text.includes('افتح الادوات') ||
      text.includes('open reading tools') ||
      text.includes('reading tools') ||
      text.includes('open tools')
    ) {
      const confirmMsg = locale === 'ar' ? 'تم فتح أدوات القراءة.' : 'Reading tools opened.';
      this.respondAndExecute(confirmMsg, () => {
        this.state.setOpen(true);
        this.state.setActiveTab('tools');
      });
      return;
    }

    // 6. Open Form Assistant
    if (
      text.includes('افتح مساعد النماذج') ||
      text.includes('مساعد النماذج') ||
      text.includes('مساعد النموذج') ||
      text.includes('تعبئة النموذج') ||
      text.includes('open form assistant') ||
      text.includes('form assistant') ||
      text.includes('fill form')
    ) {
      const confirmMsg = t.voiceCmdFormAssistantOpened || (locale === 'ar' ? 'تم فتح مساعد النماذج.' : 'Guided Form Assistant opened.');
      this.respondAndExecute(confirmMsg, () => {
        this.close();
        this.formAssistant.open();
      });
      return;
    }

    // 7. Next Question
    if (
      text.includes('السؤال التالي') ||
      text.includes('الحقل التالي') ||
      text.includes('الخطوة التالية') ||
      text.includes('التالي') ||
      text.includes('next question') ||
      text.includes('next field') ||
      text.includes('next step') ||
      text.includes('forward')
    ) {
      if (this.formAssistant.isOpen()) {
        const confirmMsg = locale === 'ar' ? 'الانتقال إلى السؤال التالي.' : 'Moving to next question.';
        this.respondAndExecute(confirmMsg, () => {
          this.formAssistant.nextStep();
        });
      } else {
        const notInForm = locale === 'ar' ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.';
        this.respondAndExecute(notInForm, () => {});
      }
      return;
    }

    // 8. Previous Question
    if (
      text.includes('السؤال السابق') ||
      text.includes('الحقل السابق') ||
      text.includes('الخطوة السابقة') ||
      text.includes('السابق') ||
      text.includes('previous question') ||
      text.includes('previous field') ||
      text.includes('previous step') ||
      text.includes('back')
    ) {
      if (this.formAssistant.isOpen()) {
        const confirmMsg = locale === 'ar' ? 'الرجوع إلى السؤال السابق.' : 'Moving to previous question.';
        this.respondAndExecute(confirmMsg, () => {
          this.formAssistant.prevStep();
        });
      } else {
        const notInForm = locale === 'ar' ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.';
        this.respondAndExecute(notInForm, () => {});
      }
      return;
    }

    // 9. Repeat Question
    if (
      text.includes('اعد السؤال') ||
      text.includes('اعد قراءة السؤال') ||
      text.includes('كرر السؤال') ||
      text.includes('ما هو السؤال') ||
      text.includes('repeat question') ||
      text.includes('repeat the question') ||
      text.includes('say again')
    ) {
      if (this.formAssistant.isOpen()) {
        this.formAssistant.repeatQuestion();
      } else {
        const notInForm = locale === 'ar' ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.';
        this.respondAndExecute(notInForm, () => {});
      }
      return;
    }

    // 10. Cancel Form Assistance
    if (
      text.includes('الغاء المساعد') ||
      text.includes('الغاء مساعد النماذج') ||
      text.includes('اغلاق النموذج') ||
      text.includes('الخروج من النموذج') ||
      text.includes('cancel form assistance') ||
      text.includes('cancel form') ||
      text.includes('close form') ||
      text.includes('exit form')
    ) {
      const confirmMsg = locale === 'ar' ? 'تم إغلاق مساعد النماذج.' : 'Form assistant closed.';
      this.respondAndExecute(confirmMsg, () => {
        this.formAssistant.close();
      });
      return;
    }

    // 11. Stop Listening
    if (
      text.includes('توقف عن الاستماع') ||
      text.includes('وقف الاستماع') ||
      text.includes('اغلق الميكروفون') ||
      text.includes('كتم') ||
      text.includes('stop listening') ||
      text.includes('pause listening') ||
      text.includes('mute')
    ) {
      const confirmMsg = locale === 'ar' ? 'تم إيقاف الاستماع الصوتي.' : 'Voice listening stopped.';
      this.respondAndExecute(confirmMsg, () => {
        this.stopListening();
      });
      return;
    }

    // 12. Close Raawi
    if (
      text.includes('اغلاق راوي') ||
      text.includes('اغلق راوي') ||
      text.includes('الخروج من راوي') ||
      text.includes('اغلاق المساعد') ||
      text.includes('close raawi') ||
      text.includes('close widget') ||
      text.includes('exit raawi') ||
      text.includes('close assistant')
    ) {
      const confirmMsg = locale === 'ar' ? 'إغلاق مساعد راوي. مع السلامة.' : 'Closing Raawi accessibility assistant. Goodbye.';
      this.respondAndExecute(confirmMsg, () => {
        this.close();
        this.state.setOpen(false);
      });
      return;
    }

    // Fallback for Unrecognized Command
    const fallbackMsg = t.voiceCommandNotRecognized || (locale === 'ar'
      ? 'عذراً، لم أتعرف على هذا الأمر. يمكنك قول "اقرأ هذه الصفحة"، أو "كبر الخط"، أو "افتح مساعد النماذج"، أو "توقف عن الاستماع".'
      : 'Sorry, I did not recognize that command. You can say "Read this page", "Increase text size", "Open form assistant", or "Stop listening".');

    this.respondAndExecute(fallbackMsg, () => {
      // Re-listen after speaking fallback guidance
      if (this.isModalOpen) {
        this.startListening();
      }
    });
  }

  private respondAndExecute(responseText: string, action: () => void): void {
    this.lastResponse = responseText;
    this.status = 'speaking';
    this.render();
    this.announce(responseText);

    try {
      action();
    } catch (err) {
      console.error('[RaawiX VoiceAssistant] Action execution error:', err);
    }

    this.speechReader.speak(responseText, this.state.getLocale(), () => {
      if (this.isModalOpen && this.status === 'speaking') {
        this.status = 'waiting';
        this.render();
      }
    });
  }

  private announce(msg: string): void {
    if (!msg) return;
    const inModalLive = this.element.querySelector('#raawi-voice-live-region');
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

  private render(): void {
    const t = this.i18n.t();
    const isRtl = this.state.getDirection() === 'rtl';

    let statusBadgeText = t.voiceStatusWaiting || 'Waiting';
    let statusBadgeClass = 'raawi-badge-neutral';
    let statusIcon = '⏳';

    switch (this.status) {
      case 'speaking':
        statusBadgeText = t.voiceStatusSpeaking || 'Speaking';
        statusBadgeClass = 'raawi-badge-primary';
        statusIcon = '🔊';
        break;
      case 'listening':
        statusBadgeText = t.voiceStatusListening || 'Listening...';
        statusBadgeClass = 'raawi-badge-danger';
        statusIcon = '🔴';
        break;
      case 'processing':
        statusBadgeText = t.voiceStatusProcessing || 'Processing...';
        statusBadgeClass = 'raawi-badge-warning';
        statusIcon = '⚡';
        break;
      case 'paused':
        statusBadgeText = t.voiceStatusPaused || 'Paused';
        statusBadgeClass = 'raawi-badge-neutral';
        statusIcon = '⏸️';
        break;
      case 'unavailable':
        statusBadgeText = t.voiceStatusUnavailable || 'Unavailable';
        statusBadgeClass = 'raawi-badge-danger';
        statusIcon = '⚠️';
        break;
      default:
        statusBadgeText = t.voiceStatusWaiting || 'Waiting';
        statusBadgeClass = 'raawi-badge-neutral';
        statusIcon = '⏳';
    }

    const speechCaps = detectSpeechCapabilities();
    let privacyNoticeText = t.voicePrivacyBrowserManaged;
    if (speechCaps.recognitionMode === 'on-device') {
      privacyNoticeText = t.voicePrivacyOnDevice;
    } else if (speechCaps.recognitionMode === 'unavailable') {
      privacyNoticeText = t.voicePrivacyUnavailable;
    }

    this.element.innerHTML = `
      <div class="raawi-voice-assistant-modal" style="direction: ${isRtl ? 'rtl' : 'ltr'};">
        <!-- In-dialog ARIA Live Region -->
        <div class="raawi-sr-only" role="status" aria-live="polite" aria-atomic="true" id="raawi-voice-live-region"></div>

        <!-- Modal Header -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 16px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 1.3rem;">🎙️</span>
            <h3 id="raawi-voice-title" style="margin: 0; font-size: 1.15rem; color: #0f172a; font-weight: 700;">
              ${escapeHtml(t.voiceAssistantTitle || 'Raawi Voice Assistant')}
            </h3>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span id="raawi-voice-status-badge" class="raawi-badge ${statusBadgeClass}" style="font-size: 0.85rem; font-weight: 600;">
              ${statusIcon} ${escapeHtml(statusBadgeText)}
            </span>
            <button type="button" id="raawi-voice-close-x" style="background: none; border: none; font-size: 1.4rem; color: #64748b; cursor: pointer; padding: 0 4px;" aria-label="${escapeHtml(t.closeOptions || 'Close')}">
              ×
            </button>
          </div>
        </div>

        <!-- Live Voice Box / Transcript -->
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 16px;">
          <div style="font-size: 0.8rem; font-weight: 600; color: #64748b; margin-bottom: 6px;">
            ${isRtl ? 'آخر رد من راوي:' : 'Raawi Response:'}
          </div>
          <div id="raawi-voice-response" style="font-size: 1rem; color: #0f172a; line-height: 1.5; margin-bottom: 10px; font-weight: 500;">
            ${escapeHtml(this.lastResponse || (t.voiceAssistantWelcome || ''))}
          </div>

          ${
            this.lastTranscript
              ? `<div style="font-size: 0.8rem; font-weight: 600; color: #0d9488; margin-top: 8px; border-top: 1px dashed #cbd5e1; padding-top: 8px;">
                  ${isRtl ? 'أنت قلت:' : 'You said:'} <span style="color: #0f172a; font-weight: 400;">"${escapeHtml(this.lastTranscript)}"</span>
                </div>`
              : ''
          }
        </div>

        <!-- Error Feedback -->
        ${
          this.errorMessage
            ? `<div style="background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 10px 14px; border-radius: 8px; font-size: 0.85rem; margin-bottom: 16px;" role="alert">
                ⚠️ ${escapeHtml(this.errorMessage)}
              </div>`
            : ''
        }

        <!-- Voice Commands Cheatsheet -->
        <div style="margin-bottom: 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px;">
          <div style="font-size: 0.85rem; font-weight: 600; color: #334155; margin-bottom: 6px;">
            💡 ${isRtl ? 'الأوامر الصوتية المتاحة:' : 'Available Voice Commands:'}
          </div>
          <div style="font-size: 0.8rem; color: #475569; line-height: 1.6;">
            ${escapeHtml(t.voiceCommandsList || 'Available commands: Read page, Stop reading, Increase/Decrease text size, Open reading tools, Open form assistant, Next/Previous question, Repeat question, Cancel, Close Raawi.')}
          </div>
        </div>

        <!-- Control Buttons -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #e2e8f0; padding-top: 14px; gap: 8px; flex-wrap: wrap;">
          <div style="display: flex; gap: 8px;">
            <button
              type="button"
              id="raawi-voice-start-btn"
              class="btn ${this.status === 'listening' ? 'raawi-btn-danger' : 'raawi-btn-primary'}"
              style="padding: 8px 16px; font-size: 0.9rem; background: ${this.status === 'listening' ? '#dc2626' : '#0d9488'}; color: #ffffff;"
            >
              ${this.status === 'listening' ? '🔴 ' + escapeHtml(t.stopListening || 'Stop Listening') : '🎙️ ' + escapeHtml(t.startListening || 'Start Listening')}
            </button>
            <button
              type="button"
              id="raawi-voice-stop-btn"
              class="btn raawi-btn-secondary"
              style="padding: 8px 14px; font-size: 0.9rem;"
            >
              ⏸️ ${escapeHtml(t.stopListening || 'Stop')}
            </button>
          </div>
          <button
            type="button"
            id="raawi-voice-exit-btn"
            class="btn raawi-btn-secondary"
            style="padding: 8px 16px; font-size: 0.9rem;"
          >
            ${escapeHtml(t.exitVoiceAssistant || 'Exit')}
          </button>
        </div>

        <!-- Privacy & Honest Processing Notice -->
        <div id="raawi-voice-privacy-notice" style="margin-top: 14px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 0.75rem; color: #64748b; text-align: center;">
          🔒 ${escapeHtml(privacyNoticeText)}
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    // Close / Exit
    this.element.querySelector('#raawi-voice-close-x')?.addEventListener('click', () => this.close());
    this.element.querySelector('#raawi-voice-exit-btn')?.addEventListener('click', () => this.close());

    // Backdrop click dismisses modal
    this.element.onclick = (e: MouseEvent) => {
      if (e.target === this.element) {
        this.close();
      }
    };

    // Start / Stop Listening toggle
    this.element.querySelector('#raawi-voice-start-btn')?.addEventListener('click', () => {
      if (this.status === 'listening') {
        this.stopListening();
      } else {
        this.startListening();
      }
    });

    this.element.querySelector('#raawi-voice-stop-btn')?.addEventListener('click', () => {
      this.stopListening();
    });
  }
}
