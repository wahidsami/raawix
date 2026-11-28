/**
 * Accessible Continuous Hands-Free Voice Assistant Component for Raawi X Widget (Mission 05.4-A)
 * 
 * Provides continuous, hands-free voice-driven interaction for blind and low-vision users
 * using standard browser Web Speech APIs (SpeechSynthesis & SpeechRecognition).
 * 
 * Strict Guarantees:
 * - 100% Hands-Free Activation: Automatically initializes microphone upon Ctrl + F10 (no push-to-talk)
 * - Continuous Listening Lifecycle Manager: Single authoritative state machine
 * - Hands-Free Barge-In: Immediately interrupts greeting or TTS when user speaks
 * - Self-Echo Protection: Filters out Raawi's synthesized audio to prevent feedback loops
 * - Page Reading Without Session Drop: Keeps voice assistant active and listening while reading
 * - Unexpected Disconnection Recovery: Bounded backoff reconnection without endless loops
 * - 100% Client-Side / Zero External Network or AI API Calls
 * - Immediate hardware track cutoff on intentional pause, close, or exit
 */

import type { StateManager } from '../core/state';
import type { I18nManager } from '../core/i18n';
import { SpeechReader } from '../core/speech-reader';
import { detectSpeechCapabilities } from '../core/speech-capability';
import type { GuidedFormAssistant } from './guided-form-assistant';
import type { PanelComponent } from './panel';

export type VoiceSessionState =
  | 'CLOSED'
  | 'REQUESTING_PERMISSION'
  | 'INITIALIZING'
  | 'GREETING_AND_LISTENING'
  | 'LISTENING'
  | 'SPEECH_DETECTED'
  | 'TRANSCRIBING'
  | 'PROCESSING_COMMAND'
  | 'SPEAKING_RESPONSE'
  | 'READING_PAGE'
  | 'RECOVERING_RECOGNITION'
  | 'PAUSED'
  | 'ERROR';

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
  private formAssistant?: GuidedFormAssistant;
  private panel?: PanelComponent;
  private shadow: ShadowRoot;

  private isModalOpen: boolean = false;
  private sessionState: VoiceSessionState = 'CLOSED';
  private speechRecognition: any = null;
  private isRecognitionActive: boolean = false;
  private reconnectAttempts: number = 0;
  private reconnectTimer: any = null;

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

  // Echo cancellation & Barge-in tracking
  private isSpeakingTTS: boolean = false;
  private activeTTSUtterance: string = '';
  private lastTTSFinishedAt: number = 0;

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

  public getSessionState(): VoiceSessionState {
    return this.sessionState;
  }

  public getStatus(): VoiceStatus {
    switch (this.sessionState) {
      case 'CLOSED':
        return 'waiting';
      case 'REQUESTING_PERMISSION':
      case 'INITIALIZING':
      case 'RECOVERING_RECOGNITION':
        return 'requesting';
      case 'GREETING_AND_LISTENING':
      case 'SPEAKING_RESPONSE':
      case 'READING_PAGE':
        return 'speaking';
      case 'LISTENING':
        return 'listening';
      case 'SPEECH_DETECTED':
      case 'TRANSCRIBING':
        return 'speech-detected';
      case 'PROCESSING_COMMAND':
        return 'recognizing';
      case 'PAUSED':
        return 'paused';
      case 'ERROR':
        return 'unavailable';
      default:
        return 'waiting';
    }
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
    // Focus the primary interactive control (microphone pause/resume toggle)
    const toggleBtn = this.element.querySelector<HTMLElement>('#raawi-voice-start-btn');
    if (toggleBtn && !toggleBtn.hasAttribute('disabled')) {
      toggleBtn.focus();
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

  /**
   * Opens the Voice Assistant and automatically initiates continuous hands-free listening
   */
  public open(autoListenOverride?: boolean): void {
    this.isModalOpen = true;
    this.errorMessage = null;
    this.lastTranscript = '';
    this.lastInterimTranscript = '';
    this.lastResponse = '';
    this.reconnectAttempts = 0;

    this.previouslyFocusedElement = (this.shadow.activeElement || document.activeElement) as HTMLElement;

    // Apply strict inert and aria-hidden to all host DOM background siblings
    this.isolateBackground();

    this.element.style.display = 'flex';
    this.render();

    // Attach keyboard containment listener
    this.element.removeEventListener('keydown', this.onDialogKeyDownBound);
    this.element.addEventListener('keydown', this.onDialogKeyDownBound);

    // Initial focus handoff
    setTimeout(() => {
      this.focusFirstElement();
    }, 50);

    if (!VoiceAssistantComponent.isSynthesisSupported() && !VoiceAssistantComponent.isRecognitionSupported()) {
      this.setSessionState('ERROR');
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
    this.updateResponseDisplay(welcomeText);

    // 1. Hands-Free: Automatically initialize continuous speech recognition and audio meter
    this.setSessionState('INITIALIZING');
    this.startAudioMeter();
    this.startRecognitionInstance();

    // 2. Play welcome greeting concurrently (with barge-in detection)
    this.setSessionState('GREETING_AND_LISTENING');
    this.activeTTSUtterance = normalizeVoiceText(welcomeText);
    this.isSpeakingTTS = true;

    this.speechReader.speak(welcomeText, this.state.getLocale(), () => {
      this.isSpeakingTTS = false;
      this.activeTTSUtterance = '';
      this.lastTTSFinishedAt = Date.now();

      if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') {
        return;
      }

      // If user did not interrupt during greeting, transition smoothly to LISTENING
      if (this.sessionState === 'GREETING_AND_LISTENING') {
        this.setSessionState('LISTENING');
      }
    });
  }

  public close(): void {
    this.stopContinuousSession();

    if (this.speechReader) {
      try {
        this.speechReader.stop();
      } catch (e) {}
    }

    this.isModalOpen = false;
    this.setSessionState('CLOSED');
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
   * Pauses or resumes continuous speech recognition manually
   */
  public toggleMicrophone(): void {
    if (this.sessionState === 'PAUSED') {
      // Resume listening
      this.setSessionState('INITIALIZING');
      this.startAudioMeter();
      this.startRecognitionInstance();
      this.announce(this.i18n.t().voiceStatusListening || 'Listening resumed');
    } else {
      // Pause listening
      this.pauseContinuousSession();
    }
  }

  /**
   * Primary continuous listening toggle method (keeps backward-compatibility with startListening)
   */
  public startListening(): void {
    if (this.sessionState === 'PAUSED' || this.sessionState === 'CLOSED') {
      this.toggleMicrophone();
    }
  }

  /**
   * Pauses continuous listening (keeps backward-compatibility with stopListening)
   */
  public stopListening(): void {
    if (this.sessionState !== 'PAUSED' && this.sessionState !== 'CLOSED') {
      this.pauseContinuousSession();
    }
  }

  private pauseContinuousSession(): void {
    this.clearReconnectTimer();

    if (this.speechRecognition) {
      try {
        this.speechRecognition.onstart = null;
        this.speechRecognition.onend = null;
        this.speechRecognition.onerror = null;
        this.speechRecognition.onresult = null;
        this.speechRecognition.abort();
      } catch (e) {}
      this.speechRecognition = null;
    }
    this.isRecognitionActive = false;
    this.stopAudioMeter();

    this.setSessionState('PAUSED');
    this.announce(this.i18n.t().voiceStatusPaused || 'Microphone paused');
  }

  private stopContinuousSession(): void {
    this.clearReconnectTimer();

    if (this.speechRecognition) {
      try {
        this.speechRecognition.onstart = null;
        this.speechRecognition.onend = null;
        this.speechRecognition.onerror = null;
        this.speechRecognition.onresult = null;
        if (typeof this.speechRecognition.abort === 'function') {
          this.speechRecognition.abort();
        } else {
          this.speechRecognition.stop();
        }
      } catch (e) {}
      this.speechRecognition = null;
    }
    this.isRecognitionActive = false;
    this.stopAudioMeter();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  /**
   * Instantiates and starts the continuous Web Speech Recognition instance
   */
  private startRecognitionInstance(): void {
    if (!VoiceAssistantComponent.isRecognitionSupported()) {
      this.setSessionState('ERROR');
      this.errorMessage = this.i18n.t().micUnsupported || 'Speech recognition is not supported in this browser.';
      this.updateStatusDisplay();
      this.announce(this.errorMessage);
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    try {
      if (this.speechRecognition) {
        try {
          this.speechRecognition.onstart = null;
          this.speechRecognition.onend = null;
          this.speechRecognition.onerror = null;
          this.speechRecognition.onresult = null;
          this.speechRecognition.abort();
        } catch (e) {}
        this.speechRecognition = null;
      }

      this.speechRecognition = new SpeechRec();
      this.speechRecognition.continuous = true;
      this.speechRecognition.interimResults = true;
      this.speechRecognition.maxAlternatives = 3;
      this.speechRecognition.lang = this.state.getLocale() === 'ar' ? 'ar-SA' : 'en-US';

      this.speechRecognition.onstart = () => {
        this.isRecognitionActive = true;
        this.reconnectAttempts = 0;
        this.errorMessage = null;

        if (this.sessionState === 'INITIALIZING' || this.sessionState === 'RECOVERING_RECOGNITION') {
          this.setSessionState('LISTENING');
        }
      };

      this.speechRecognition.onaudiostart = () => {
        if (this.sessionState === 'INITIALIZING' || this.sessionState === 'RECOVERING_RECOGNITION') {
          this.setSessionState('LISTENING');
        }
      };

      this.speechRecognition.onsoundstart = () => {
        if (this.sessionState === 'LISTENING') {
          this.setSessionState('SPEECH_DETECTED');
        }
      };

      this.speechRecognition.onspeechstart = () => {
        // BARGE-IN: If Raawi is currently speaking or reading, interrupt TTS immediately!
        if (this.isSpeakingTTS || this.sessionState === 'GREETING_AND_LISTENING' || this.sessionState === 'READING_PAGE') {
          this.speechReader.stop();
          this.isSpeakingTTS = false;
        }
        this.setSessionState('SPEECH_DETECTED');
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
          // Live barge-in: If assistant is still speaking, cancel TTS immediately so user has the floor
          if (this.isSpeakingTTS || this.sessionState === 'READING_PAGE') {
            this.speechReader.stop();
            this.isSpeakingTTS = false;
          }
          this.lastInterimTranscript = interimText;
          this.setSessionState('TRANSCRIBING');
          this.updateTranscriptDisplay(interimText, this.lastTranscript);
        }

        if (finalText) {
          const cleanFinal = finalText.trim();
          this.lastInterimTranscript = '';

          // Filter out acoustic feedback / self-echo from laptop speakers
          if (this.isSelfEcho(cleanFinal)) {
            if (this.sessionState === 'TRANSCRIBING' || this.sessionState === 'SPEECH_DETECTED') {
              this.setSessionState('LISTENING');
            }
            return;
          }

          this.lastTranscript = cleanFinal;
          this.setSessionState('PROCESSING_COMMAND');
          this.updateTranscriptDisplay('', this.lastTranscript);
          this.announce(this.lastTranscript);

          this.processVoiceCommand(this.lastTranscript);
        }
      };

      this.speechRecognition.onnomatch = () => {
        if (this.sessionState === 'TRANSCRIBING' || this.sessionState === 'SPEECH_DETECTED') {
          this.setSessionState('LISTENING');
        }
      };

      this.speechRecognition.onerror = (event: any) => {
        const errType = (event && event.error) || 'unknown';
        const t = this.i18n.t();

        if (errType === 'aborted') {
          return;
        }

        if (errType === 'not-allowed' || errType === 'service-not-allowed') {
          this.setSessionState('ERROR');
          this.errorMessage = t.micPermissionDenied || 'Microphone access denied. Please allow microphone permission in browser settings.';
          this.stopAudioMeter();
          this.updateStatusDisplay();
          this.announce(this.errorMessage);
        } else if (errType === 'no-speech') {
          // Bounded no-speech event in continuous mode: simply stay in or return to LISTENING
          if (this.sessionState !== 'PAUSED' && this.sessionState !== 'CLOSED') {
            this.setSessionState('LISTENING');
          }
        } else {
          // Network or transient error
          if (this.sessionState !== 'PAUSED' && this.sessionState !== 'CLOSED') {
            this.setSessionState('RECOVERING_RECOGNITION');
          }
        }
      };

      this.speechRecognition.onend = () => {
        this.isRecognitionActive = false;

        // Intentional end (closed, paused, or error)
        if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED' || this.sessionState === 'ERROR') {
          this.stopAudioMeter();
          return;
        }

        // Unexpected disconnect: recover recognition with bounded exponential backoff
        if (this.reconnectAttempts < 5) {
          this.reconnectAttempts++;
          const delay = Math.min(1000, 150 * Math.pow(1.5, this.reconnectAttempts));
          this.setSessionState('RECOVERING_RECOGNITION');
          this.reconnectTimer = setTimeout(() => {
            if (this.isModalOpen && this.sessionState !== 'CLOSED' && this.sessionState !== 'PAUSED') {
              this.startRecognitionInstance();
            }
          }, delay);
        } else {
          this.setSessionState('ERROR');
          this.errorMessage = 'Speech recognition disconnected. Please try resuming microphone.';
          this.updateStatusDisplay();
          this.announce(this.errorMessage);
        }
      };

      this.speechRecognition.start();
    } catch (err: any) {
      console.warn('[RaawiX VoiceAssistant] Failed to start speech recognition:', err);
      this.setSessionState('ERROR');
      this.errorMessage = err?.message || 'Failed to start speech recognition';
      this.stopAudioMeter();
      this.updateStatusDisplay();
      this.announce(this.errorMessage);
    }
  }

  /**
   * Filters out assistant self-speech echoes to prevent recognition loops
   */
  private isSelfEcho(transcript: string): boolean {
    if (!transcript) return true;
    const norm = normalizeVoiceText(transcript);
    if (!norm) return true;

    // If assistant was speaking within the last 1.2s and transcript matches active TTS output
    const isRecentTTS = this.isSpeakingTTS || Date.now() - this.lastTTSFinishedAt < 1200;
    if (isRecentTTS && this.activeTTSUtterance && this.activeTTSUtterance.includes(norm)) {
      // Check if it's an intentional command like "أوقف القراءة" / "stop"
      const isCommand =
        norm.includes('اوقف') ||
        norm.includes('توقف') ||
        norm.includes('stop') ||
        norm.includes('pause') ||
        norm.includes('صمت') ||
        norm.includes('اسكت');

      if (!isCommand) {
        return true;
      }
    }
    return false;
  }

  /**
   * Single authoritative session state setter
   */
  public setSessionState(newState: VoiceSessionState): void {
    this.sessionState = newState;
    this.updateStatusDisplay();
  }

  /**
   * Deterministic allowlisted voice command registry matching
   */
  public processVoiceCommand(rawTranscript: string): void {
    const text = normalizeVoiceText(rawTranscript);
    const locale = this.state.getLocale();
    const t = this.i18n.t();
    const isAr = locale === 'ar';

    // Helper to test if any pattern matches normalized text
    const matchesAny = (patterns: string[]): boolean => {
      for (const p of patterns) {
        const normP = normalizeVoiceText(p);
        if (!normP) continue;
        if (normP.split(' ').length === 1) {
          if (text === normP) return true;
        } else {
          if (text === normP || text.includes(normP)) return true;
        }
      }
      return false;
    };

    // 1. Stop Reading / Interrupt Page Reading (Evaluated first to support immediate interruption)
    const stopReadingPatterns = [
      'أوقف القراءة',
      'اوقف القراءه',
      'توقف عن القراءة',
      'توقف عن القراءه',
      'وقف القراءة',
      'وقف القراءه',
      'توقف',
      'اسكت',
      'صمت',
      'أوقف',
      'اوقف',
      'stop reading',
      'pause reading',
      'silence',
      'be quiet',
      'stop',
    ];

    if (matchesAny(stopReadingPatterns)) {
      this.speechReader.stop();
      const confirmMsg = t.voiceCmdStopReadingSuccess || (isAr ? 'تم إيقاف القراءة.' : 'Reading stopped.');
      this.lastResponse = confirmMsg;
      this.setSessionState('LISTENING');
      this.updateResponseDisplay(confirmMsg);
      this.announce(confirmMsg);
      this.speakPrompt(confirmMsg, () => {
        if (this.sessionState !== 'CLOSED' && this.sessionState !== 'PAUSED') {
          this.setSessionState('LISTENING');
        }
      });
      return;
    }

    // 2. Read Page / Start Reading (Hands-Free: session stays alive and listening)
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
      this.setSessionState('READING_PAGE');
      this.updateResponseDisplay(confirmMsg);
      this.announce(confirmMsg);

      this.speakPrompt(confirmMsg, () => {
        if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') return;
        this.setSessionState('READING_PAGE');
        try {
          this.speechReader.read();
        } catch (err) {
          console.warn('[RaawiX VoiceAssistant] Failed to read page:', err);
        }
      });
      return;
    }

    // 3. Continue Reading / Resume Reading
    const continueReadingPatterns = [
      'أكمل القراءة',
      'اكمل القراءه',
      'استئناف القراءة',
      'استئناف القراءه',
      'أكمل',
      'اكمل',
      'استمر',
      'تابع القراءة',
      'continue reading',
      'resume reading',
      'continue',
      'resume',
    ];

    if (matchesAny(continueReadingPatterns)) {
      const confirmMsg = t.voiceCmdContinueReadingSuccess || (isAr ? 'استئناف قراءة الصفحة.' : 'Resuming page reading.');
      this.lastResponse = confirmMsg;
      this.setSessionState('READING_PAGE');
      this.updateResponseDisplay(confirmMsg);
      this.announce(confirmMsg);

      this.speakPrompt(confirmMsg, () => {
        if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') return;
        this.setSessionState('READING_PAGE');
        try {
          const res = this.speechReader.resume();
          if (!res.success) {
            this.speechReader.read();
          }
        } catch (err) {
          console.warn('[RaawiX VoiceAssistant] Failed to resume reading:', err);
        }
      });
      return;
    }

    // 4. Read Headings
    const readHeadingsPatterns = [
      'اقرأ العناوين',
      'اقرا العناوين',
      'قراءة العناوين',
      'قراءه العناوين',
      'العناوين',
      'ما هي العناوين',
      'read headings',
      'read the headings',
      'headings',
    ];

    if (matchesAny(readHeadingsPatterns)) {
      const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
        .map((h) => h.textContent?.trim())
        .filter((txt): txt is string => Boolean(txt && txt.length > 0));

      let msg = isAr ? 'لم يتم العثور على عناوين في هذه الصفحة.' : 'No headings found on this page.';
      if (headings.length > 0) {
        msg = (t.voiceCmdHeadingsList || (isAr ? 'عناوين هذه الصفحة هي:' : 'Page headings are:')) + ' ' + headings.slice(0, 5).join('، ');
      }

      this.respondAndContinue(msg);
      return;
    }

    // 5. Read Links
    const readLinksPatterns = [
      'اقرأ الروابط',
      'اقرا الروابط',
      'قراءة الروابط',
      'قراءه الروابط',
      'الروابط',
      'كم رابط في الصفحة',
      'read links',
      'read the links',
      'links',
    ];

    if (matchesAny(readLinksPatterns)) {
      const links = Array.from(document.querySelectorAll('a[href]'))
        .map((a) => a.textContent?.trim() || a.getAttribute('aria-label')?.trim())
        .filter((txt): txt is string => Boolean(txt && txt.length > 0));

      const count = links.length;
      let msg = isAr ? 'لم يتم العثور على روابط في هذه الصفحة.' : 'No links found on this page.';
      if (count > 0) {
        const sample = links.slice(0, 4).join('، ');
        msg = (isAr ? `توجد ${count} روابط في هذه الصفحة، منها:` : `Found ${count} links on this page, including:`) + ' ' + sample;
      }

      this.respondAndContinue(msg);
      return;
    }

    // 6. Repeat That / Say Again
    const repeatPatterns = [
      'كرر الكلام',
      'كرر الرد',
      'أعد الكلام',
      'اعد الكلام',
      'أعد',
      'اعد',
      'ماذا قلت',
      'repeat that',
      'repeat',
      'say again',
      'what did you say',
    ];

    if (matchesAny(repeatPatterns)) {
      const msg = this.lastResponse || (isAr ? 'لا يوجد رد سابق لإعادته.' : 'No previous response to repeat.');
      this.respondAndContinue(msg);
      return;
    }

    // 7. What Options Are Available / Help
    const availableOptionsPatterns = [
      'ما هي الخيارات المتاحة',
      'ما هي الخيارات',
      'ما هي الأوامر',
      'ما هي الاوامر',
      'خيارات',
      'أوامر',
      'اوامر',
      'تعليمات',
      'مساعدة',
      'what options are available',
      'available options',
      'available commands',
      'what can i say',
      'help',
      'options',
    ];

    if (matchesAny(availableOptionsPatterns)) {
      const msg = t.voiceCmdAvailableOptions || (isAr
        ? 'الأوامر المتاحة: اقرأ الصفحة، أوقف القراءة، أكمل القراءة، اقرأ العناوين، اقرأ الروابط، كرر الكلام، كبر الخط، صغر الخط، افتح مساعد النماذج، أغلق راوي.'
        : 'Available commands: Read page, Stop reading, Continue reading, Read headings, Read links, Repeat that, Increase text, Decrease text, Open form assistant, Close Raawi.');
      this.respondAndContinue(msg);
      return;
    }

    // 8. Increase Text Size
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
      const current = this.state.getSettings().textSize;
      this.state.updateSetting('textSize', Math.min(2.0, Math.round((current + 0.1) * 10) / 10));
      const confirmMsg = t.voiceCmdIncreaseTextSuccess || (isAr ? 'تم تكبير حجم الخط.' : 'Text size increased.');
      this.respondAndContinue(confirmMsg);
      return;
    }

    // 9. Decrease Text Size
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
      const current = this.state.getSettings().textSize;
      this.state.updateSetting('textSize', Math.max(0.8, Math.round((current - 0.1) * 10) / 10));
      const confirmMsg = t.voiceCmdDecreaseTextSuccess || (isAr ? 'تم تصغير حجم الخط.' : 'Text size decreased.');
      this.respondAndContinue(confirmMsg);
      return;
    }

    // 10. Open Reading Tools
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
      this.respondAndContinue(confirmMsg, () => {
        this.state.setOpen(true);
        this.state.setActiveTab('tools');
      });
      return;
    }

    // 11. Open Form Assistant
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
      this.respondAndContinue(confirmMsg, () => {
        this.close();
        if (this.formAssistant) {
          this.formAssistant.open();
        }
      });
      return;
    }

    // 12. Next Question / Previous Question / Cancel Form
    const nextQuestionPatterns = ['السؤال التالي', 'الحقل التالي', 'الخطوة التالية', 'next question', 'next step', 'next'];
    if (matchesAny(nextQuestionPatterns)) {
      if (this.formAssistant && this.formAssistant.isOpen()) {
        const confirmMsg = isAr ? 'الانتقال إلى السؤال التالي.' : 'Moving to next question.';
        this.respondAndContinue(confirmMsg, () => this.formAssistant?.nextStep());
      } else {
        this.respondAndContinue(isAr ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.');
      }
      return;
    }

    const prevQuestionPatterns = ['السؤال السابق', 'الحقل السابق', 'الخطوة السابقة', 'previous question', 'previous step', 'back'];
    if (matchesAny(prevQuestionPatterns)) {
      if (this.formAssistant && this.formAssistant.isOpen()) {
        const confirmMsg = isAr ? 'الرجوع إلى السؤال السابق.' : 'Moving to previous question.';
        this.respondAndContinue(confirmMsg, () => this.formAssistant?.prevStep());
      } else {
        this.respondAndContinue(isAr ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.');
      }
      return;
    }

    // 13. Close Raawi
    const closeRaawiPatterns = [
      'إغلاق راوي',
      'اغلاق راوي',
      'أغلق راوي',
      'اغلق راوي',
      'الخروج من راوي',
      'إغلاق المساعد',
      'اغلاق المساعد',
      'مع السلامة',
      'close raawi',
      'close widget',
      'exit raawi',
      'close assistant',
      'goodbye',
    ];

    if (matchesAny(closeRaawiPatterns)) {
      const confirmMsg = isAr ? 'إغلاق مساعد راوي. مع السلامة.' : 'Closing Raawi accessibility assistant. Goodbye.';
      this.lastResponse = confirmMsg;
      this.announce(confirmMsg);
      this.speakPrompt(confirmMsg, () => {
        this.close();
        this.state.setOpen(false);
      });
      return;
    }

    // Fallback for Unrecognized Command
    const fallbackMsg = t.voiceCommandNotRecognized || (isAr
      ? 'عذراً، لم أتعرف على هذا الأمر. يمكنك قول "اقرأ الصفحة"، أو "أوقف القراءة"، أو "اقرأ العناوين"، أو "كبر الخط".'
      : 'Sorry, I did not recognize that command. You can say "Read page", "Stop reading", "Read headings", or "Increase text".');

    this.respondAndContinue(fallbackMsg);
  }

  /**
   * Responds to user command via TTS while keeping continuous session listening
   */
  private respondAndContinue(responseText: string, action?: () => void): void {
    this.lastResponse = responseText;
    this.setSessionState('SPEAKING_RESPONSE');
    this.updateResponseDisplay(responseText);
    this.announce(responseText);

    if (action) {
      try {
        action();
      } catch (err) {
        console.warn('[RaawiX VoiceAssistant] Command action error:', err);
      }
    }

    this.speakPrompt(responseText, () => {
      if (this.sessionState !== 'CLOSED' && this.sessionState !== 'PAUSED') {
        this.setSessionState('LISTENING');
      }
    });
  }

  private speakPrompt(text: string, onEnd?: () => void): void {
    this.activeTTSUtterance = normalizeVoiceText(text);
    this.isSpeakingTTS = true;

    this.speechReader.speak(text, this.state.getLocale(), () => {
      this.isSpeakingTTS = false;
      this.activeTTSUtterance = '';
      this.lastTTSFinishedAt = Date.now();
      if (onEnd) {
        onEnd();
      }
    });
  }

  /**
   * Real-Time Hardware Audio Level Meter
   */
  private startAudioMeter(): void {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      return;
    }

    try {
      navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') {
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
          const pct = Math.min(100, Math.round((avg / 100) * 100));

          const fillEl = this.element.querySelector<HTMLElement>('#raawi-mic-meter-fill');
          if (fillEl) {
            fillEl.style.width = `${pct}%`;
            fillEl.setAttribute('aria-valuenow', pct.toString());
          }

          this.meterAnimFrame = requestAnimationFrame(tick);
        };

        this.meterAnimFrame = requestAnimationFrame(tick);
      }).catch(() => {
        // Safe fallback if audio permission already granted or simulated
      });
    } catch {}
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
   * Modal background isolation: sets inert and aria-hidden on all host DOM body children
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
   * Non-destructive in-place status badge and secondary control update
   */
  private updateStatusDisplay(): void {
    const t = this.i18n.t();
    const isAr = this.state.getLocale() === 'ar';
    const badge = this.element.querySelector('#raawi-voice-status-badge');
    const micToggleBtn = this.element.querySelector<HTMLButtonElement>('#raawi-voice-start-btn');
    const errorContainer = this.element.querySelector('#raawi-voice-error-container');
    const pausedNotice = this.element.querySelector('#raawi-voice-paused-notice');

    let badgeText = t.voiceStatusListening || 'Listening continuously...';
    let badgeClass = 'raawi-badge-danger';
    let icon = '🔴';
    let isPulsing = true;

    switch (this.sessionState) {
      case 'INITIALIZING':
      case 'REQUESTING_PERMISSION':
        badgeText = t.voiceStatusInitializing || (isAr ? 'تهيئة الميكروفون...' : 'Initializing Microphone...');
        badgeClass = 'raawi-badge-info';
        icon = '⏳';
        isPulsing = false;
        break;
      case 'GREETING_AND_LISTENING':
      case 'LISTENING':
        badgeText = t.voiceStatusListening || (isAr ? 'يستمع تلقائياً...' : 'Listening continuously...');
        badgeClass = 'raawi-badge-danger';
        icon = '🔴';
        isPulsing = true;
        break;
      case 'SPEECH_DETECTED':
        badgeText = t.voiceStatusSpeechDetected || (isAr ? 'تم رصد كلام...' : 'Speech Detected...');
        badgeClass = 'raawi-badge-danger';
        icon = '🗣️';
        isPulsing = true;
        break;
      case 'TRANSCRIBING':
        badgeText = t.voiceStatusRecognizing || (isAr ? 'جارٍ الاستماع...' : 'Transcribing Speech...');
        badgeClass = 'raawi-badge-warning';
        icon = '🗣️';
        isPulsing = true;
        break;
      case 'PROCESSING_COMMAND':
        badgeText = t.voiceStatusMatch || (isAr ? 'معالجة الأمر...' : 'Processing Command...');
        badgeClass = 'raawi-badge-success';
        icon = '⚡';
        isPulsing = false;
        break;
      case 'SPEAKING_RESPONSE':
        badgeText = t.voiceStatusSpeaking || (isAr ? 'يتحدث (الميكروفون نشط)' : 'Speaking (Listening...)');
        badgeClass = 'raawi-badge-info';
        icon = '🔊';
        isPulsing = false;
        break;
      case 'READING_PAGE':
        badgeText = t.voiceStatusReadingPage || (isAr ? 'قراءة الصفحة (الميكروفون نشط)' : 'Reading Page (Listening...)');
        badgeClass = 'raawi-badge-info';
        icon = '📖';
        isPulsing = true;
        break;
      case 'RECOVERING_RECOGNITION':
        badgeText = isAr ? 'استعادة الاتصال بالميكروفون...' : 'Reconnecting Microphone...';
        badgeClass = 'raawi-badge-warning';
        icon = '⏳';
        isPulsing = false;
        break;
      case 'PAUSED':
        badgeText = t.voiceStatusPaused || (isAr ? 'الميكروفون متوقف مؤقتاً' : 'Microphone Paused');
        badgeClass = 'raawi-badge-neutral';
        icon = '⏸️';
        isPulsing = false;
        break;
      case 'ERROR':
        badgeText = t.voiceStatusUnavailable || (isAr ? 'الخدمة الصوتية غير متاحة' : 'Speech Unavailable');
        badgeClass = 'raawi-badge-danger';
        icon = '⚠️';
        isPulsing = false;
        break;
      case 'CLOSED':
      default:
        badgeText = t.voiceStatusReady || 'Ready';
        badgeClass = 'raawi-badge-neutral';
        icon = '🎙️';
        isPulsing = false;
    }

    if (badge) {
      badge.className = `raawi-badge ${badgeClass} ${isPulsing ? 'raawi-mic-pulsing' : ''}`;
      badge.textContent = `${icon} ${badgeText}`;
    }

    // Update single secondary Pause/Resume control
    if (micToggleBtn) {
      if (this.sessionState === 'PAUSED') {
        micToggleBtn.className = 'btn raawi-btn-primary';
        micToggleBtn.style.background = '#0d9488';
        micToggleBtn.style.color = '#ffffff';
        micToggleBtn.innerHTML = `🎙️ ${escapeHtml(t.resumeMicrophone || (isAr ? 'استئناف الاستماع' : 'Resume Listening'))}`;
        micToggleBtn.setAttribute('aria-pressed', 'false');
      } else {
        micToggleBtn.className = 'btn raawi-btn-secondary';
        micToggleBtn.style.background = '#f1f5f9';
        micToggleBtn.style.color = '#334155';
        micToggleBtn.innerHTML = `⏸️ ${escapeHtml(t.pauseMicrophone || (isAr ? 'إيقاف الميكروفون مؤقتاً' : 'Pause Microphone'))}`;
        micToggleBtn.setAttribute('aria-pressed', 'true');
      }
    }

    if (pausedNotice) {
      if (this.sessionState === 'PAUSED') {
        pausedNotice.innerHTML = `
          <div style="background: #f8fafc; border: 1px dashed #cbd5e1; color: #475569; padding: 8px 12px; border-radius: 6px; font-size: 0.8rem; margin-top: 8px;">
            🔒 ${escapeHtml(t.micPausedNotice || (isAr ? 'الميكروفون متوقف مؤقتاً لحماية خصوصيتك. اضغط استئناف الاستماع للتحدث.' : 'Microphone is paused. Press Resume Listening or Space to speak.'))}
          </div>`;
      } else {
        pausedNotice.innerHTML = '';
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
            <span id="raawi-voice-status-badge" class="raawi-badge raawi-badge-danger raawi-mic-pulsing" style="font-size: 0.85rem; font-weight: 600;">
              🔴 ${escapeHtml(t.voiceStatusListening || 'Listening continuously...')}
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
            💡 ${isRtl ? 'الأوامر الصوتية المستمرة:' : 'Continuous Voice Commands:'}
          </div>
          <div style="font-size: 0.8rem; color: #475569; line-height: 1.6;">
            ${escapeHtml(t.voiceCmdAvailableOptions || 'Available commands: Read page, Stop reading, Continue reading, Read headings, Read links, Repeat that, Increase text, Decrease text, Open form assistant, Close Raawi.')}
          </div>
        </div>

        <!-- Secondary Controls Area (Eliminated duplicate stop buttons) -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #e2e8f0; padding-top: 14px; gap: 8px; flex-wrap: wrap;">
          <div>
            <button
              type="button"
              id="raawi-voice-start-btn"
              data-testid="raawi-voice-mic-toggle"
              class="btn raawi-btn-secondary"
              style="padding: 8px 16px; font-size: 0.9rem;"
              aria-pressed="true"
            >
              ⏸️ ${escapeHtml(t.pauseMicrophone || (isRtl ? 'إيقاف الميكروفون مؤقتاً' : 'Pause Microphone'))}
            </button>
            <div id="raawi-voice-paused-notice"></div>
          </div>
          <button
            type="button"
            id="raawi-voice-exit-btn"
            class="btn raawi-btn-secondary"
            style="padding: 8px 16px; font-size: 0.9rem;"
          >
            🚪 ${escapeHtml(t.exitVoiceAssistant || (isRtl ? 'الخروج من المساعد الصوتي' : 'Exit Voice Assistant'))}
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

    // Secondary microphone Pause/Resume toggle
    this.element.querySelector('#raawi-voice-start-btn')?.addEventListener('click', () => {
      this.toggleMicrophone();
    });
  }
}
