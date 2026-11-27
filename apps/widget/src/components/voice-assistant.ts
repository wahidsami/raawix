/**
 * Accessible Voice Assistant Mode Component for Raawi X Widget
 * 
 * Provides accessible, voice-driven interaction for blind and low-vision users
 * using standard browser Web Speech APIs (SpeechSynthesis & SpeechRecognition).
 * 
 * Strict Guarantees:
 * - 100% Client-Side / Zero External Network or AI API Calls
 * - Deterministic, allowlisted voice command registry (English & Arabic)
 * - Symmetrical Arabic text normalization (tashkeel, alefs, taa marbuta, punctuation)
 * - Comprehensive SpeechRecognition lifecycle and non-destructive DOM updates
 * - Live real-time microphone input volume meter with safe hardware release
 * - Strict modal background isolation (inert + aria-hidden) and keyboard focus containment
 * - Collision-free command execution (voice stops before page reading commences)
 */

import type { StateManager } from '../core/state';
import type { I18nManager } from '../core/i18n';
import { SpeechReader } from '../core/speech-reader';
import { detectSpeechCapabilities } from '../core/speech-capability';
import type { GuidedFormAssistant } from './guided-form-assistant';
import type { PanelComponent } from './panel';

export type VoiceStatus =
  | 'ready'
  | 'requesting'
  | 'listening'
  | 'sound-detected'
  | 'speech-detected'
  | 'recognizing'
  | 'command-received'
  | 'speaking'
  | 'completed'
  | 'no-speech'
  | 'waiting'
  | 'paused'
  | 'unavailable';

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

/**
 * Normalizes speech transcript and command patterns symmetrically
 * Strips diacritics, tatweel, and punctuation, and normalizes Arabic letters.
 */
export function normalizeVoiceText(text: string): string {
  if (!text) return '';
  return text
    // Remove Arabic diacritics / tashkeel (fatha, damma, kasra, sukun, tanween, dagger alif, tatweel)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Remove punctuation, quotes and symbols
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()؟?،؛»«"'\u201c\u201d\u2018\u2019\[\]{}]/g, ' ')
    // Normalize Arabic alef variants (أ, إ, آ, ٱ) to plain alef
    .replace(/[أإآٱ]/g, 'ا')
    // Remove isolated hamza
    .replace(/ء/g, '')
    // Normalize taa marbuta to haa
    .replace(/ة/g, 'ه')
    // Normalize alef maksura and yaa to yaa
    .replace(/[ىي]/g, 'ي')
    // Normalize waw with hamza to waw
    .replace(/ؤ/g, 'و')
    // Normalize nabrah / yaa with hamza to yaa
    .replace(/ئ/g, 'ي')
    // English lowercase
    .toLowerCase()
    // Collapse multi-spaces and trim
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
  private status: VoiceStatus = 'ready';
  private speechRecognition: any = null;
  private lastTranscript: string = '';
  private lastInterimTranscript: string = '';
  private lastResponse: string = '';
  private errorMessage: string | null = null;
  private previouslyFocusedElement: HTMLElement | null = null;

  // Real-time audio meter resources
  private audioContext: any = null;
  private mediaStream: any = null;
  private analyser: any = null;
  private meterAnimFrame: number | null = null;

  // Background isolation tracking for host document elements
  private isolatedSiblings: Array<{ el: HTMLElement; inert: boolean; ariaHidden: string | null }> = [];

  // Bound event handlers for clean removal
  private onDialogKeyDownBound: (e: KeyboardEvent) => void;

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

    this.onDialogKeyDownBound = this.handleDialogKeyDown.bind(this);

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
    this.lastInterimTranscript = '';
    this.lastResponse = '';
    this.status = 'waiting';

    this.previouslyFocusedElement = (this.shadow.activeElement || document.activeElement) as HTMLElement;

    // Apply strict inert and aria-hidden to all host DOM background siblings
    this.isolateBackground();

    this.element.style.display = 'flex';
    this.render();

    // Attach keyboard containment listener
    this.element.removeEventListener('keydown', this.onDialogKeyDownBound);
    this.element.addEventListener('keydown', this.onDialogKeyDownBound);

    // Initial focus placement on primary interactive button
    setTimeout(() => {
      this.focusFirstElement();
    }, 50);

    if (!VoiceAssistantComponent.isSynthesisSupported() && !VoiceAssistantComponent.isRecognitionSupported()) {
      this.status = 'unavailable';
      this.errorMessage = this.i18n.t().voiceStatusUnavailable || 'Speech services are not supported in this browser.';
      this.updateStatusDisplay();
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
    this.updateStatusDisplay();
    this.updateResponseDisplay(welcomeText);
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
        this.updateStatusDisplay();
        const hintText =
          t.quickVoiceWaitingNotice ||
          (isAr
            ? 'المساعد جاهز. اضغط زر بدء الاستماع أو مفتاح المسافة للتحدث.'
            : 'Voice assistant is ready. Press Start Listening or press Space to speak a command.');
        this.announce(hintText);
      }
    });
  }

  public close(): void {
    this.stopListeningInternal();
    if (this.speechReader) {
      try {
        this.speechReader.stop();
      } catch (e) {}
    }

    this.isModalOpen = false;
    this.status = 'waiting';
    this.element.style.display = 'none';

    // Remove keyboard containment listener
    this.element.removeEventListener('keydown', this.onDialogKeyDownBound);

    // Restore background elements to their original state
    this.restoreBackground();

    // Restore focus back to original trigger element
    if (this.previouslyFocusedElement && typeof this.previouslyFocusedElement.focus === 'function') {
      try {
        this.previouslyFocusedElement.focus();
      } catch (e) {}
    }
  }

  /**
   * Starts speech recognition and hardware audio level meter
   */
  public startListening(): void {
    if (!VoiceAssistantComponent.isRecognitionSupported()) {
      this.status = 'unavailable';
      this.errorMessage = this.i18n.t().micUnsupported || 'Speech recognition is not supported in this browser.';
      this.updateStatusDisplay();
      this.announce(this.errorMessage);
      return;
    }

    // Cancel any active TTS playback so assistant does not recognize its own speech
    this.speechReader.stop();

    this.status = 'requesting';
    this.errorMessage = null;
    this.lastInterimTranscript = '';
    this.updateStatusDisplay();
    this.updateTranscriptDisplay();

    // Start hardware audio volume meter
    this.startAudioMeter();

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    try {
      if (this.speechRecognition) {
        try {
          this.speechRecognition.abort();
        } catch (e) {}
        this.speechRecognition = null;
      }

      this.speechRecognition = new SpeechRec();
      this.speechRecognition.continuous = false;
      this.speechRecognition.interimResults = true;
      this.speechRecognition.maxAlternatives = 3;
      this.speechRecognition.lang = this.state.getLocale() === 'ar' ? 'ar-SA' : 'en-US';

      this.speechRecognition.onstart = () => {
        this.status = 'listening';
        this.errorMessage = null;
        this.updateStatusDisplay();
        const t = this.i18n.t();
        this.announce(t.voiceStatusListening || 'Listening...');
      };

      this.speechRecognition.onaudiostart = () => {
        if (this.status === 'requesting') {
          this.status = 'listening';
          this.updateStatusDisplay();
        }
      };

      this.speechRecognition.onsoundstart = () => {
        this.status = 'sound-detected';
        this.updateStatusDisplay();
      };

      this.speechRecognition.onspeechstart = () => {
        this.status = 'speech-detected';
        this.updateStatusDisplay();
      };

      this.speechRecognition.onspeechend = () => {
        this.status = 'recognizing';
        this.updateStatusDisplay();
      };

      this.speechRecognition.onresult = (event: any) => {
        let interimText = '';
        let finalText = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const item = event.results[i];
          if (item.isFinal) {
            finalText += item[0].transcript;
          } else {
            interimText += item[0].transcript;
          }
        }

        if (interimText) {
          this.lastInterimTranscript = interimText;
          this.updateTranscriptDisplay(interimText, this.lastTranscript);
        }

        if (finalText) {
          this.lastTranscript = finalText.trim();
          this.lastInterimTranscript = '';
          this.status = 'command-received';
          this.updateStatusDisplay();
          this.updateTranscriptDisplay('', this.lastTranscript);
          this.announce(this.lastTranscript);

          // Stop listening hardware before executing command
          this.stopAudioMeter();

          this.processVoiceCommand(this.lastTranscript);
        }
      };

      this.speechRecognition.onnomatch = () => {
        this.status = 'no-speech';
        this.errorMessage = this.i18n.t().micNoSpeechDetected || 'No speech was recognized. Please try again.';
        this.updateStatusDisplay();
        this.announce(this.errorMessage);
        this.stopAudioMeter();
      };

      this.speechRecognition.onerror = (event: any) => {
        const errType = (event && event.error) || 'unknown';
        const t = this.i18n.t();

        // Aborted errors caused by user stop should not show as fatal errors
        if (errType === 'aborted') {
          this.status = 'ready';
          this.stopAudioMeter();
          this.updateStatusDisplay();
          return;
        }

        if (errType === 'not-allowed' || errType === 'service-not-allowed') {
          this.status = 'unavailable';
          this.errorMessage = t.micPermissionDenied || 'Microphone access denied. Please allow microphone permission in browser settings.';
        } else if (errType === 'network') {
          this.status = 'ready';
          this.errorMessage = t.micNetworkError || 'Speech network error occurred.';
        } else if (errType === 'no-speech') {
          this.status = 'no-speech';
          this.errorMessage = t.micNoSpeechDetected || 'No speech detected. Please speak clearly.';
        } else {
          this.status = 'ready';
          this.errorMessage = `${t.micNetworkError || 'Speech error'}: ${errType}`;
        }

        this.stopAudioMeter();
        this.updateStatusDisplay();
        if (this.errorMessage) {
          this.announce(this.errorMessage);
        }
      };

      this.speechRecognition.onend = () => {
        this.stopAudioMeter();
        if (this.status === 'listening' || this.status === 'sound-detected' || this.status === 'speech-detected') {
          this.status = 'waiting';
          this.updateStatusDisplay();
        }
        this.speechRecognition = null;
      };

      this.speechRecognition.start();
    } catch (err: any) {
      console.warn('[RaawiX VoiceAssistant] Failed to start speech recognition:', err);
      this.status = 'unavailable';
      this.errorMessage = err?.message || 'Failed to start speech recognition';
      this.stopAudioMeter();
      this.updateStatusDisplay();
      this.announce(this.errorMessage);
    }
  }

  public stopListening(): void {
    this.stopListeningInternal();
    this.status = 'waiting';
    this.updateStatusDisplay();
  }

  private stopListeningInternal(): void {
    this.stopAudioMeter();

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
  }

  /**
   * Deterministic allowlisted voice command registry matching
   */
  public processVoiceCommand(rawTranscript: string): void {
    const text = normalizeVoiceText(rawTranscript);
    const locale = this.state.getLocale();
    const t = this.i18n.t();
    const isAr = locale === 'ar';

    // Helper to check if any variant is present in normalized text
    const matchesAny = (patterns: string[]): boolean => {
      for (const p of patterns) {
        const normP = normalizeVoiceText(p);
        if (normP && (text === normP || text.includes(normP))) {
          return true;
        }
      }
      return false;
    };

    // 1. Read Page / Start Reading
    const readPagePatterns = [
      'اقرأ الصفحة',
      'اقرأ الصفحه',
      'اقرا الصفحة',
      'اقرا الصفحه',
      'اقرا هذه الصفحة',
      'اقرا هذه الصفحه',
      'قراءة الصفحة',
      'قراءه الصفحه',
      'ابدأ القراءة',
      'ابدا القراءه',
      'اقرأ المحتوى',
      'اقرا المحتوي',
      'اقرأ',
      'اقرا',
      'قراءة',
      'قراءه',
      'read this page',
      'read page',
      'read the page',
      'start reading',
      'read content',
      'read',
    ];

    if (matchesAny(readPagePatterns)) {
      const confirmMsg = t.voiceCmdReadPageSuccess || (isAr ? 'جارٍ قراءة محتوى الصفحة.' : 'Reading page content.');
      this.lastResponse = confirmMsg;
      this.status = 'speaking';
      this.updateStatusDisplay();
      this.updateResponseDisplay(confirmMsg);
      this.announce(confirmMsg);

      // Stop recognition before starting speech
      this.stopListeningInternal();

      // Close voice assistant modal so user can view highlighted page content
      this.close();

      // Speak confirmation first; once finished, commence page reading smoothly
      this.speechReader.speak(confirmMsg, locale, () => {
        try {
          this.speechReader.read();
        } catch (err) {
          console.warn('[RaawiX VoiceAssistant] Failed to read page:', err);
        }
      });
      return;
    }

    // 2. Stop Reading
    const stopReadingPatterns = [
      'توقف عن القراءة',
      'توقف عن القراءه',
      'وقف القراءة',
      'وقف القراءه',
      'توقف',
      'اسكت',
      'صمت',
      'stop reading',
      'pause reading',
      'silence',
      'be quiet',
      'stop',
    ];

    if (matchesAny(stopReadingPatterns)) {
      const confirmMsg = t.voiceCmdStopReadingSuccess || (isAr ? 'تم إيقاف القراءة.' : 'Reading stopped.');
      this.respondAndExecute(confirmMsg, () => {
        this.speechReader.stop();
      });
      return;
    }

    // 3. Increase Text Size
    const increaseTextPatterns = [
      'كبر الخط',
      'تكبير الخط',
      'خط اكبر',
      'خط أكبر',
      'زيادة حجم الخط',
      'زياده حجم الخط',
      'كبر النص',
      'تكبير النص',
      'increase text',
      'increase text size',
      'bigger text',
      'larger text',
      'zoom in',
    ];

    if (matchesAny(increaseTextPatterns)) {
      const confirmMsg = t.voiceCmdIncreaseTextSuccess || (isAr ? 'تم تكبير حجم الخط.' : 'Text size increased.');
      this.respondAndExecute(confirmMsg, () => {
        const current = this.state.getSettings().textSize;
        this.state.updateSetting('textSize', Math.min(2.0, Math.round((current + 0.1) * 10) / 10));
      });
      return;
    }

    // 4. Decrease Text Size
    const decreaseTextPatterns = [
      'صغر الخط',
      'تصغير الخط',
      'خط اصغر',
      'خط أصغر',
      'تقليل حجم الخط',
      'صغر النص',
      'تصغير النص',
      'decrease text',
      'decrease text size',
      'smaller text',
      'zoom out',
    ];

    if (matchesAny(decreaseTextPatterns)) {
      const confirmMsg = t.voiceCmdDecreaseTextSuccess || (isAr ? 'تم تصغير حجم الخط.' : 'Text size decreased.');
      this.respondAndExecute(confirmMsg, () => {
        const current = this.state.getSettings().textSize;
        this.state.updateSetting('textSize', Math.max(0.8, Math.round((current - 0.1) * 10) / 10));
      });
      return;
    }

    // 5. Open Reading Tools
    const openToolsPatterns = [
      'افتح ادوات القراءة',
      'افتح أدوات القراءة',
      'ادوات القراءة',
      'أدوات القراءة',
      'افتح الادوات',
      'افتح الأدوات',
      'open reading tools',
      'reading tools',
      'open tools',
    ];

    if (matchesAny(openToolsPatterns)) {
      const confirmMsg = isAr ? 'تم فتح أدوات القراءة.' : 'Reading tools opened.';
      this.respondAndExecute(confirmMsg, () => {
        this.close();
        this.state.setOpen(true);
        this.state.setActiveTab('tools');
      });
      return;
    }

    // 6. Open Form Assistant
    const openFormPatterns = [
      'افتح مساعد النماذج',
      'مساعد النماذج',
      'مساعد النموذج',
      'تعبئة النموذج',
      'تعبئه النموذج',
      'النموذج',
      'open form assistant',
      'form assistant',
      'fill form',
    ];

    if (matchesAny(openFormPatterns)) {
      const confirmMsg = t.voiceCmdFormAssistantOpened || (isAr ? 'تم فتح مساعد النماذج.' : 'Guided Form Assistant opened.');
      this.respondAndExecute(confirmMsg, () => {
        this.close();
        if (this.formAssistant) {
          this.formAssistant.open();
        }
      });
      return;
    }

    // 7. Next Question
    const nextQuestionPatterns = [
      'السؤال التالي',
      'الحقل التالي',
      'الخطوة التالية',
      'الخطوه التاليه',
      'التالي',
      'next question',
      'next field',
      'next step',
      'next',
    ];

    if (matchesAny(nextQuestionPatterns)) {
      if (this.formAssistant && this.formAssistant.isOpen()) {
        const confirmMsg = isAr ? 'الانتقال إلى السؤال التالي.' : 'Moving to next question.';
        this.respondAndExecute(confirmMsg, () => {
          this.formAssistant.nextStep();
        });
      } else {
        const notInForm = isAr ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.';
        this.respondAndExecute(notInForm, () => {});
      }
      return;
    }

    // 8. Previous Question
    const prevQuestionPatterns = [
      'السؤال السابق',
      'الحقل السابق',
      'الخطوة السابقة',
      'الخطوه السابقه',
      'السابق',
      'previous question',
      'previous field',
      'previous step',
      'back',
    ];

    if (matchesAny(prevQuestionPatterns)) {
      if (this.formAssistant && this.formAssistant.isOpen()) {
        const confirmMsg = isAr ? 'الرجوع إلى السؤال السابق.' : 'Moving to previous question.';
        this.respondAndExecute(confirmMsg, () => {
          this.formAssistant.prevStep();
        });
      } else {
        const notInForm = isAr ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.';
        this.respondAndExecute(notInForm, () => {});
      }
      return;
    }

    // 9. Repeat Question
    const repeatQuestionPatterns = [
      'أعد السؤال',
      'اعد السؤال',
      'أعد قراءة السؤال',
      'اعد قراءه السؤال',
      'كرر السؤال',
      'ما هو السؤال',
      'repeat question',
      'repeat the question',
      'say again',
    ];

    if (matchesAny(repeatQuestionPatterns)) {
      if (this.formAssistant && this.formAssistant.isOpen()) {
        this.formAssistant.repeatQuestion();
      } else {
        const notInForm = isAr ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.';
        this.respondAndExecute(notInForm, () => {});
      }
      return;
    }

    // 10. Cancel Form Assistance
    const cancelFormPatterns = [
      'إلغاء المساعد',
      'الغاء المساعد',
      'إلغاء مساعد النماذج',
      'الغاء مساعد النماذج',
      'إغلاق النموذج',
      'اغلاق النموذج',
      'الخروج من النموذج',
      'cancel form assistance',
      'cancel form',
      'close form',
      'exit form',
    ];

    if (matchesAny(cancelFormPatterns)) {
      const confirmMsg = isAr ? 'تم إغلاق مساعد النماذج.' : 'Form assistant closed.';
      this.respondAndExecute(confirmMsg, () => {
        if (this.formAssistant) {
          this.formAssistant.close();
        }
      });
      return;
    }

    // 11. Stop Listening
    const stopListeningPatterns = [
      'توقف عن الاستماع',
      'وقف الاستماع',
      'أغلق الميكروفون',
      'اغلق الميكروفون',
      'كتم',
      'stop listening',
      'pause listening',
      'mute',
    ];

    if (matchesAny(stopListeningPatterns)) {
      const confirmMsg = isAr ? 'تم إيقاف الاستماع الصوتي.' : 'Voice listening stopped.';
      this.respondAndExecute(confirmMsg, () => {
        this.stopListening();
      });
      return;
    }

    // 12. Close Raawi
    const closeRaawiPatterns = [
      'إغلاق راوي',
      'اغلاق راوي',
      'أغلق راوي',
      'اغلق راوي',
      'الخروج من راوي',
      'إغلاق المساعد',
      'اغلاق المساعد',
      'close raawi',
      'close widget',
      'exit raawi',
      'close assistant',
    ];

    if (matchesAny(closeRaawiPatterns)) {
      const confirmMsg = isAr ? 'إغلاق مساعد راوي. مع السلامة.' : 'Closing Raawi accessibility assistant. Goodbye.';
      this.respondAndExecute(confirmMsg, () => {
        this.close();
        this.state.setOpen(false);
      });
      return;
    }

    // Fallback for Unrecognized Command
    const fallbackMsg = t.voiceCommandNotRecognized || (isAr
      ? 'عذراً، لم أتعرف على هذا الأمر. يمكنك قول "اقرأ الصفحة"، أو "كبر الخط"، أو "افتح مساعد النماذج"، أو "توقف عن الاستماع".'
      : 'Sorry, I did not recognize that command. You can say "Read this page", "Increase text size", "Open form assistant", or "Stop listening".');

    this.respondAndExecute(fallbackMsg, () => {
      this.status = 'waiting';
      this.updateStatusDisplay();
    });
  }

  private respondAndExecute(responseText: string, action: () => void): void {
    this.lastResponse = responseText;
    this.status = 'speaking';
    this.updateStatusDisplay();
    this.updateResponseDisplay(responseText);
    this.announce(responseText);

    try {
      action();
    } catch (err) {
      console.warn('[RaawiX VoiceAssistant] Command action error:', err);
    }

    this.speechReader.speak(responseText, this.state.getLocale(), () => {
      if (this.isModalOpen && this.status === 'speaking') {
        this.status = 'ready';
        this.updateStatusDisplay();
      }
    });
  }

  /**
   * Hardware Audio Level Meter
   */
  private startAudioMeter(): void {
    if (typeof window === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return;
    }

    try {
      navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        if (!this.isModalOpen || this.status === 'ready' || this.status === 'unavailable') {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        this.mediaStream = stream;
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;

        this.audioContext = new AudioCtx();
        const source = this.audioContext.createMediaStreamSource(stream);
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 64;
        source.connect(this.analyser);

        const dataArray = new Uint8Array(this.analyser.frequencyBinCount);

        const tick = () => {
          if (!this.analyser || !this.mediaStream) return;
          this.analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            sum += dataArray[i];
          }
          const avg = sum / dataArray.length;
          // Scale smoothly from 0% to 100%
          const pct = Math.min(100, Math.round((avg / 100) * 100));

          const fillEl = this.element.querySelector<HTMLElement>('#raawi-mic-meter-fill');
          if (fillEl) {
            fillEl.style.width = `${pct}%`;
            fillEl.setAttribute('aria-valuenow', pct.toString());
          }

          this.meterAnimFrame = requestAnimationFrame(tick);
        };

        this.meterAnimFrame = requestAnimationFrame(tick);
      }).catch((err) => {
        // Fall back gracefully if mic permission was already denied or mocked
      });
    } catch (err) {}
  }

  private stopAudioMeter(): void {
    if (this.meterAnimFrame !== null) {
      cancelAnimationFrame(this.meterAnimFrame);
      this.meterAnimFrame = null;
    }

    if (this.mediaStream) {
      try {
        this.mediaStream.getTracks().forEach((track: any) => track.stop());
      } catch (e) {}
      this.mediaStream = null;
    }

    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch (e) {}
      this.audioContext = null;
    }

    this.analyser = null;

    const fillEl = this.element.querySelector<HTMLElement>('#raawi-mic-meter-fill');
    if (fillEl) {
      fillEl.style.width = '0%';
      fillEl.setAttribute('aria-valuenow', '0');
    }
  }

  /**
   * Modal background isolation: applies inert and aria-hidden to all host DOM siblings
   */
  private isolateBackground(): void {
    if (typeof document === 'undefined') return;
    this.isolatedSiblings = [];

    const widgetHost = this.shadow.host as HTMLElement;
    const bodyChildren = Array.from(document.body.children);

    for (const child of bodyChildren) {
      if (child === widgetHost || child.contains(widgetHost)) {
        continue;
      }
      if (child instanceof HTMLElement) {
        this.isolatedSiblings.push({
          el: child,
          inert: (child as any).inert || false,
          ariaHidden: child.getAttribute('aria-hidden'),
        });
        (child as any).inert = true;
        child.setAttribute('aria-hidden', 'true');
      }
    }
  }

  private restoreBackground(): void {
    for (const item of this.isolatedSiblings) {
      try {
        (item.el as any).inert = item.inert;
        if (item.ariaHidden !== null) {
          item.el.setAttribute('aria-hidden', item.ariaHidden);
        } else {
          item.el.removeAttribute('aria-hidden');
        }
      } catch (e) {}
    }
    this.isolatedSiblings = [];
  }

  /**
   * Traps Tab and Shift+Tab navigation strictly inside the modal dialog
   */
  private handleDialogKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }

    if (e.key === 'Tab') {
      const focusables = this.getFocusableElements();
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      const active = (this.shadow.activeElement || document.activeElement) as HTMLElement | null;

      if (e.shiftKey) {
        // Shift + Tab: Wrap from first to last
        if (!active || active === firstEl || !focusables.includes(active)) {
          e.preventDefault();
          lastEl.focus();
        }
      } else {
        // Tab: Wrap from last to first
        if (!active || active === lastEl || !focusables.includes(active)) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    }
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

  /**
   * Non-destructive in-place status badge and button update
   */
  private updateStatusDisplay(): void {
    const t = this.i18n.t();
    const badge = this.element.querySelector('#raawi-voice-status-badge');
    const startBtn = this.element.querySelector<HTMLButtonElement>('#raawi-voice-start-btn');
    const errorContainer = this.element.querySelector('#raawi-voice-error-container');

    let badgeText = t.voiceStatusReady || 'Ready';
    let badgeClass = 'raawi-badge-neutral';
    let icon = '🎙️';
    let isPulsing = false;

    switch (this.status) {
      case 'requesting':
        badgeText = t.voiceStatusRequesting || 'Requesting Mic...';
        badgeClass = 'raawi-badge-info';
        icon = '⏳';
        break;
      case 'listening':
        badgeText = t.voiceStatusListening || 'Listening...';
        badgeClass = 'raawi-badge-danger';
        icon = '🔴';
        isPulsing = true;
        break;
      case 'sound-detected':
        badgeText = t.voiceStatusSoundDetected || 'Sound Detected...';
        badgeClass = 'raawi-badge-danger';
        icon = '🔊';
        isPulsing = true;
        break;
      case 'speech-detected':
        badgeText = t.voiceStatusSpeechDetected || 'Speech Detected...';
        badgeClass = 'raawi-badge-danger';
        icon = '🗣️';
        isPulsing = true;
        break;
      case 'recognizing':
        badgeText = t.voiceStatusRecognizing || 'Recognizing...';
        badgeClass = 'raawi-badge-warning';
        icon = '⚡';
        break;
      case 'command-received':
        badgeText = t.voiceStatusMatch || 'Command Recognized';
        badgeClass = 'raawi-badge-success';
        icon = '✓';
        break;
      case 'speaking':
        badgeText = t.voiceStatusSpeaking || 'Speaking';
        badgeClass = 'raawi-badge-info';
        icon = '🔊';
        break;
      case 'completed':
        badgeText = t.voiceStatusCompleted || 'Completed';
        badgeClass = 'raawi-badge-success';
        icon = '✓';
        break;
      case 'no-speech':
        badgeText = t.voiceStatusNoSpeech || 'No Speech Detected';
        badgeClass = 'raawi-badge-warning';
        icon = '❓';
        break;
      case 'unavailable':
        badgeText = t.voiceStatusUnavailable || 'Unavailable';
        badgeClass = 'raawi-badge-danger';
        icon = '⚠️';
        break;
      case 'ready':
      default:
        badgeText = t.voiceStatusReady || 'Ready';
        badgeClass = 'raawi-badge-neutral';
        icon = '🎙️';
    }

    if (badge) {
      badge.className = `raawi-badge ${badgeClass}`;
      badge.textContent = `${icon} ${badgeText}`;
    }

    if (startBtn) {
      const isListeningState =
        this.status === 'listening' ||
        this.status === 'sound-detected' ||
        this.status === 'speech-detected' ||
        this.status === 'recognizing';

      if (isListeningState) {
        startBtn.className = 'btn raawi-btn-danger raawi-mic-pulsing';
        startBtn.style.background = '#dc2626';
        startBtn.style.color = '#ffffff';
        startBtn.innerHTML = `🔴 ${escapeHtml(t.stopListening || 'Stop Listening')}`;
        startBtn.setAttribute('aria-pressed', 'true');
      } else {
        startBtn.className = 'btn raawi-btn-primary';
        startBtn.style.background = '#0d9488';
        startBtn.style.color = '#ffffff';
        startBtn.innerHTML = `🎙️ ${escapeHtml(t.startListening || 'Start Listening')}`;
        startBtn.setAttribute('aria-pressed', 'false');
      }
    }

    if (errorContainer) {
      if (this.errorMessage) {
        errorContainer.innerHTML = `
          <div style="background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 10px 14px; border-radius: 8px; font-size: 0.85rem; margin-bottom: 16px;" role="alert">
            ⚠️ ${escapeHtml(this.errorMessage)}
          </div>`;
      } else {
        errorContainer.innerHTML = '';
      }
    }
  }

  /**
   * Non-destructive in-place transcript update (preserves focus and interim text)
   */
  private updateTranscriptDisplay(interim?: string, final?: string): void {
    const t = this.i18n.t();
    const isRtl = this.state.getDirection() === 'rtl';
    const container = this.element.querySelector('#raawi-voice-transcript-container');
    if (!container) return;

    const displayFinal = final !== undefined ? final : this.lastTranscript;
    const displayInterim = interim !== undefined ? interim : this.lastInterimTranscript;

    if (!displayFinal && !displayInterim) {
      container.innerHTML = '';
      return;
    }

    let html = '';
    if (displayFinal) {
      html += `
        <div style="font-size: 0.85rem; font-weight: 600; color: #0d9488; margin-top: 8px; border-top: 1px dashed #cbd5e1; padding-top: 8px;">
          ${escapeHtml(t.voiceHeardPrefix || (isRtl ? 'أنت قلت:' : 'You said:'))}
          <span style="color: #0f172a; font-weight: 400;"> "${escapeHtml(displayFinal)}"</span>
        </div>`;
    }

    if (displayInterim) {
      html += `
        <div class="raawi-voice-interim" style="font-size: 0.85rem; margin-top: 6px;">
          ${escapeHtml(t.voiceInterimPrefix || (isRtl ? 'جارٍ الاستماع:' : 'Listening:'))}
          <span> "${escapeHtml(displayInterim)}"</span>
        </div>`;
    }

    container.innerHTML = html;
  }

  /**
   * Non-destructive in-place response text update
   */
  private updateResponseDisplay(response: string): void {
    const respEl = this.element.querySelector('#raawi-voice-response');
    if (respEl) {
      respEl.textContent = response;
    }
  }

  /**
   * Renders the modal structure once on initialization or locale change
   */
  private render(): void {
    const t = this.i18n.t();
    const isRtl = this.state.getDirection() === 'rtl';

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
            <span id="raawi-voice-status-badge" class="raawi-badge raawi-badge-neutral" style="font-size: 0.85rem; font-weight: 600;">
              🎙️ ${escapeHtml(t.voiceStatusReady || 'Ready')}
            </span>
            <button type="button" id="raawi-voice-close-x" style="background: none; border: none; font-size: 1.4rem; color: #64748b; cursor: pointer; padding: 0 4px;" aria-label="${escapeHtml(t.closeOptions || 'Close')}">
              ×
            </button>
          </div>
        </div>

        <!-- Live Voice Box / Transcript -->
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 16px;">
          <div style="font-size: 0.8rem; font-weight: 600; color: #64748b; margin-bottom: 6px;">
            ${escapeHtml(t.voiceResponseTitle || (isRtl ? 'رد راوي:' : 'Raawi Response:'))}
          </div>
          <div id="raawi-voice-response" style="font-size: 1rem; color: #0f172a; line-height: 1.5; margin-bottom: 10px; font-weight: 500;">
            ${escapeHtml(this.lastResponse || (t.voiceAssistantWelcome || ''))}
          </div>

          <div id="raawi-voice-transcript-container">
            ${
              this.lastTranscript
                ? `<div style="font-size: 0.85rem; font-weight: 600; color: #0d9488; margin-top: 8px; border-top: 1px dashed #cbd5e1; padding-top: 8px;">
                    ${escapeHtml(t.voiceHeardPrefix || (isRtl ? 'أنت قلت:' : 'You said:'))}
                    <span style="color: #0f172a; font-weight: 400;"> "${escapeHtml(this.lastTranscript)}"</span>
                  </div>`
                : ''
            }
          </div>

          <!-- Real-Time Microphone Input Level Meter -->
          <div class="raawi-mic-meter-container" aria-label="${escapeHtml(t.micLevelLabel || 'Microphone Input Level')}">
            <div style="display: flex; justify-content: space-between; font-size: 0.72rem; color: #64748b; margin-bottom: 4px;">
              <span>🎤 ${escapeHtml(t.micLevelLabel || 'Microphone Input')}</span>
            </div>
            <div class="raawi-mic-meter-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="raawi-mic-meter-bar">
              <div class="raawi-mic-meter-fill" id="raawi-mic-meter-fill" style="width: 0%;" aria-valuenow="0"></div>
            </div>
          </div>
        </div>

        <!-- Error Feedback Container -->
        <div id="raawi-voice-error-container">
          ${
            this.errorMessage
              ? `<div style="background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 10px 14px; border-radius: 8px; font-size: 0.85rem; margin-bottom: 16px;" role="alert">
                  ⚠️ ${escapeHtml(this.errorMessage)}
                </div>`
              : ''
          }
        </div>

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
              class="btn raawi-btn-primary"
              style="padding: 8px 16px; font-size: 0.9rem; background: #0d9488; color: #ffffff;"
              aria-pressed="false"
            >
              🎙️ ${escapeHtml(t.startListening || 'Start Listening')}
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
    this.updateStatusDisplay();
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
      const isListeningState =
        this.status === 'listening' ||
        this.status === 'sound-detected' ||
        this.status === 'speech-detected' ||
        this.status === 'recognizing';

      if (isListeningState) {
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
