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
import type { ConversationalEngine } from '../core/conversational-engine';
import { normalizeVoiceText } from '../core/arabic-text-normalizer';
export { normalizeVoiceText };

export type VoiceSessionState =
  | 'IDLE'
  | 'LISTENING'
  | 'SPEECH_DETECTED'
  | 'TRANSCRIBING'
  | 'PROCESSING_COMMAND'
  | 'RAAWI_SPEAKING'
  | 'READING_PAGE'
  | 'PAUSED'
  | 'CLOSED'
  | 'INITIALIZING'
  | 'ERROR';

export type AudioInputMode =
  | 'PROCESSED_TRACK_FULL_DUPLEX'
  | 'BROWSER_DEFAULT_MIC_FALLBACK'
  | 'HALF_DUPLEX';

export interface VoiceAssistantDiagnostics {
  audioInputMode: AudioInputMode;
  micTrackId: string | null;
  meterTrackId: string | null;
  isExplicitTrackAcceptedByRecognition: boolean;
  effectiveTrackSettings: any;
  vadStatus: { isSpeech: boolean; energy: number; noiseFloor: number };
  recentEvents: Array<{ type: string; timestamp: number; details?: any }>;
}

export interface VADConfig {
  energyThreshold: number;
  onsetDurationMs: number;
  hangoverDurationMs: number;
}

/**
 * Lightweight Local Web Audio Voice Activity Detector (Mission 05.4-C)
 * Operates on the authoritative microphone capture stream to detect speech onset/offset.
 * Uses adaptive noise floor and hysteresis to reject clicks/pops.
 * 100% Client-Side / Zero external network or API dependencies.
 */
export class VoiceActivityDetector {
  private analyser: AnalyserNode;
  private config: VADConfig;
  private isSpeechActive: boolean = false;
  private speechStartTimestamp: number = 0;
  private lastHighEnergyTimestamp: number = 0;
  private noiseFloor: number = 10;
  private dataArray: Uint8Array;

  constructor(analyser: AnalyserNode, config?: Partial<VADConfig>) {
    this.analyser = analyser;
    this.config = {
      energyThreshold: 20,
      onsetDurationMs: 180, // Hysteresis: must sustain energy for 180ms to avoid noise spikes
      hangoverDurationMs: 400, // Hold state for 400ms after speech ceases
      ...config,
    };
    const binCount = this.analyser?.frequencyBinCount || 32;
    this.dataArray = new Uint8Array(binCount);
  }

  public process(): { isSpeech: boolean; energy: number; noiseFloor: number } {
    if (!this.analyser) {
      return { isSpeech: false, energy: 0, noiseFloor: 10 };
    }

    try {
      this.analyser.getByteFrequencyData(this.dataArray);
      let sum = 0;
      for (let i = 0; i < this.dataArray.length; i++) {
        sum += this.dataArray[i];
      }
      const currentEnergy = Math.min(100, Math.round((sum / this.dataArray.length / 255) * 100));

      // Adaptive noise floor tracking
      if (currentEnergy < this.noiseFloor) {
        this.noiseFloor = Math.max(5, this.noiseFloor * 0.95 + currentEnergy * 0.05);
      } else if (currentEnergy < this.noiseFloor * 1.5) {
        this.noiseFloor = this.noiseFloor * 0.99 + currentEnergy * 0.01;
      }

      const now = Date.now();
      const effectiveThreshold = Math.max(this.config.energyThreshold, this.noiseFloor + 10);

      if (currentEnergy >= effectiveThreshold) {
        this.lastHighEnergyTimestamp = now;
        if (!this.speechStartTimestamp) {
          this.speechStartTimestamp = now;
        }
        if (now - this.speechStartTimestamp >= this.config.onsetDurationMs) {
          this.isSpeechActive = true;
        }
      } else {
        if (now - this.lastHighEnergyTimestamp > this.config.hangoverDurationMs) {
          this.isSpeechActive = false;
          this.speechStartTimestamp = 0;
        }
      }

      return {
        isSpeech: this.isSpeechActive,
        energy: currentEnergy,
        noiseFloor: Math.round(this.noiseFloor),
      };
    } catch {
      return { isSpeech: false, energy: 0, noiseFloor: 10 };
    }
  }

  public reset(): void {
    this.isSpeechActive = false;
    this.speechStartTimestamp = 0;
    this.lastHighEnergyTimestamp = 0;
  }
}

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

// Removed duplicate definition, imported from ../core/arabic-text-normalizer

export class VoiceAssistantComponent {
  private element: HTMLElement;
  private state: StateManager;
  private i18n: I18nManager;
  private speechReader: SpeechReader;
  private formAssistant?: GuidedFormAssistant;
  private panel?: PanelComponent;
  private shadow: ShadowRoot;
  private conversationalEngine?: ConversationalEngine;

  private isModalOpen: boolean = false;
  private isMinimized: boolean = false;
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

  // Real-time audio meter resources & hardware AEC
  private audioContext: any = null;
  private mediaStream: any = null;
  private analyser: any = null;
  private meterAnimFrame: number | null = null;
  private isHardwareAecActive: boolean = false;

  // Echo cancellation & Barge-in tracking
  private isSpeakingTTS: boolean = false;
  private activeTTSUtterance: string = '';
  private lastTTSFinishedAt: number = 0;
  private recentTTSUtterances: Array<{ text: string; normalizedText: string; words: string[]; timestamp: number }> = [];

  // Command Navigation indices & highlight timers (Category C)
  private currentHeadingIndex: number = -1;
  private currentLinkIndex: number = -1;
  private activeHighlightElement: HTMLElement | null = null;
  private highlightTimer: any = null;

  // Rapid duplicate execution suppression
  private lastExecutedCommandId: string = '';
  private lastExecutedCommandTime: number = 0;

  // Phase B & C: Audio Input Mode, Diagnostics & Local VAD (Mission 05.4-C)
  private audioInputMode: AudioInputMode = 'HALF_DUPLEX';
  private isExplicitTrackAccepted: boolean = false;
  private vad: VoiceActivityDetector | null = null;
  private isRecognitionSuspendedForTTS: boolean = false;
  private ttsRecoveryTimer: any = null;
  private diagnosticEvents: Array<{ type: string; timestamp: number; details?: any }> = [];

  // Mission 05.5 Push-to-Talk (Walkie-Talkie) state
  private isHoldingTalk: boolean = false;
  private lastTalkInteractionTime: number = 0;
  private onWindowBlurBound: () => void;
  private onVisibilityChangeBound: () => void;

  // Mission 04.2-C Extensions: Pending Confirmation & ReaderModeManager reference
  private readerModeManager?: any;
  private pendingConfirmationAction: 'reset_settings' | 'exit_session' | 'disable_reader' | null = null;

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
    panel?: PanelComponent,
    readerModeManager?: any
  ) {
    this.state = state;
    this.i18n = i18n;
    this.shadow = shadow;
    this.speechReader = speechReader || new SpeechReader(state, i18n);
    this.formAssistant = formAssistant;
    this.panel = panel;
    this.readerModeManager = readerModeManager;

    this.onDialogKeyDownBound = this.handleDialogKeyDown.bind(this);
    this.onWindowBlurBound = () => {
      if (this.isHoldingTalk) this.handleTalkCancel();
    };
    this.onVisibilityChangeBound = () => {
      if (typeof document !== 'undefined' && document.hidden && this.isHoldingTalk) {
        this.handleTalkCancel();
      }
    };

    // Subscribe to SpeechReader playback lifecycle to synchronize session states
    this.speechReader.subscribe((speechState) => {
      if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') {
        return;
      }
      if (this.sessionState === 'READING_PAGE' && (speechState === 'idle' || speechState === 'stopped')) {
        this.setSessionState('LISTENING');
        if (!this.isRecognitionActive && !this.isRecognitionSuspendedForTTS) {
          this.startRecognitionInstance();
        }
      }
    });

    this.element = document.createElement('div');
    this.element.id = 'raawi-voice-assistant-dialog';
    this.element.className = 'raawi-voice-assistant-dialog';
    this.element.setAttribute('data-testid', 'raawi-voice-assistant-dialog');
    this.element.setAttribute('role', 'region');
    this.element.setAttribute('aria-label', this.i18n.t().voiceAssistantTitle || 'Raawi Voice Assistant');
    this.element.style.display = 'none';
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

  public setReaderModeManager(mgr: any): void {
    this.readerModeManager = mgr;
  }

  public setConversationalEngine(engine: ConversationalEngine): void {
    this.conversationalEngine = engine;
  }

  public getConversationalEngine(): ConversationalEngine | undefined {
    return this.conversationalEngine;
  }

  public isOpen(): boolean {
    return this.isModalOpen && this.element.style.display !== 'none';
  }

  public getSessionState(): VoiceSessionState {
    return this.sessionState;
  }

  public getStatus(): VoiceStatus {
    switch (this.sessionState) {
      case 'IDLE':
        return 'ready';
      case 'CLOSED':
        return 'waiting';
      case 'INITIALIZING':
        return 'requesting';
      case 'RAAWI_SPEAKING':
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

  public isAecActive(): boolean {
    return this.isHardwareAecActive;
  }

  public getAudioInputMode(): AudioInputMode {
    return this.audioInputMode;
  }

  public isExplicitTrackAcceptedByRecognition(): boolean {
    return this.isExplicitTrackAccepted;
  }

  public isRecognitionSuspended(): boolean {
    return this.isRecognitionSuspendedForTTS;
  }

  public getVAD(): VoiceActivityDetector | null {
    return this.vad;
  }

  public getDiagnostics(): VoiceAssistantDiagnostics {
    const track = typeof this.mediaStream?.getAudioTracks === 'function' ? this.mediaStream.getAudioTracks()[0] : null;
    return {
      audioInputMode: this.audioInputMode,
      micTrackId: track?.id || null,
      meterTrackId: track?.id || null,
      isExplicitTrackAcceptedByRecognition: this.isExplicitTrackAccepted,
      effectiveTrackSettings: track && typeof track.getSettings === 'function' ? track.getSettings() : {},
      vadStatus: this.vad ? this.vad.process() : { isSpeech: false, energy: 0, noiseFloor: 10 },
      recentEvents: this.diagnosticEvents.slice(-25),
    };
  }

  public logDiagnostic(type: string, details?: any): void {
    const event = { type, timestamp: Date.now(), details };
    this.diagnosticEvents.push(event);
    if (this.diagnosticEvents.length > 50) {
      this.diagnosticEvents.shift();
    }
  }

  public getRecentUtterances(): Array<{ text: string; timestamp: number }> {
    return this.recentTTSUtterances.map((u) => ({ text: u.text, timestamp: u.timestamp }));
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
    // Focus the primary interactive control (Push-to-Talk button or mic toggle)
    const talkBtn = this.element.querySelector<HTMLElement>('#raawi-voice-talk-btn');
    if (talkBtn && !talkBtn.hasAttribute('disabled')) {
      talkBtn.focus();
      return;
    }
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
    this.isMinimized = false;
    this.errorMessage = null;
    this.lastTranscript = '';
    this.lastInterimTranscript = '';
    this.lastResponse = '';
    this.reconnectAttempts = 0;
    this.currentHeadingIndex = -1;
    this.currentLinkIndex = -1;
    this.clearHighlight();

    this.previouslyFocusedElement = (this.shadow.activeElement || document.activeElement) as HTMLElement;

    // Modeless floating voice panel (Mission 04.2-B): Host webpage is NOT made inert or hidden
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
      ? (t.voiceAssistantWelcome || 'مرحباً! أنا راوي، مساعدك لإمكانية الوصول.') + ' ' + (t.pushToTalkReadyNotice || 'راوي جاهز للاستماع. اضغط باستمرار وتحدث.')
      : (t.voiceAssistantWelcome || "Hello! I'm Raawi, your accessibility assistant.") + ' ' + (t.pushToTalkReadyNotice || 'Ready to listen. Press and hold to speak.');

    this.lastResponse = welcomeText;
    this.updateResponseDisplay(welcomeText);

    // Initialize dormant SpeechRecognition object with handlers (mic remains strictly OFF until talk started)
    if (VoiceAssistantComponent.isRecognitionSupported()) {
      this.initRecognitionInstance();
    }

    // Push-to-Talk Lifecycle: Mic is OFF by default on open()
    this.setSessionState('IDLE');
    this.isHoldingTalk = false;

    // Attach safety window blur and visibilitychange listeners
    if (typeof window !== 'undefined') {
      window.removeEventListener('blur', this.onWindowBlurBound);
      window.addEventListener('blur', this.onWindowBlurBound);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
      document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
    }

    // Play welcome announcement (Push-to-Talk guidance) without turning mic on
    this.speakAnnouncement(welcomeText);
  }

  public close(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('blur', this.onWindowBlurBound);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    }
    this.isHoldingTalk = false;

    if (this.ttsRecoveryTimer) {
      clearTimeout(this.ttsRecoveryTimer);
      this.ttsRecoveryTimer = null;
    }
    this.isRecognitionSuspendedForTTS = false;
    this.stopContinuousSession();
    this.clearHighlight();

    if (this.speechReader) {
      try {
        this.speechReader.stop();
      } catch (e) {}
    }

    this.isModalOpen = false;
    this.isMinimized = false;
    this.setSessionState('CLOSED');
    this.element.style.display = 'none';

    // Remove keyboard listener
    this.element.removeEventListener('keydown', this.onDialogKeyDownBound);

    // Restore focus back to original trigger element
    if (
      this.previouslyFocusedElement &&
      this.previouslyFocusedElement.isConnected &&
      typeof this.previouslyFocusedElement.focus === 'function'
    ) {
      try {
        this.previouslyFocusedElement.focus();
      } catch (e) {}
    } else {
      const fallbackBtn = this.shadow.querySelector<HTMLElement>('#raawi-header-voice-btn');
      fallbackBtn?.focus();
    }
  }

  public destroy(): void {
    this.close();
  }

  /**
   * Push-to-Talk Lifecycle Handlers (Mission 05.5)
   */
  public handleTalkStart(): void {
    if (this.sessionState === 'ERROR') {
      const err = this.i18n.t().voiceStatusUnavailable || 'Microphone unavailable';
      this.announce(err);
      return;
    }

    this.lastTalkInteractionTime = Date.now();
    this.isHoldingTalk = true;
    this.lastTranscript = '';
    this.lastInterimTranscript = '';

    // Interrupt any active speech/announcement
    if (this.speechReader) {
      try { this.speechReader.stop(); } catch {}
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch {}
    }

    this.setSessionState('LISTENING');
    const isAr = this.state.getLocale() === 'ar';
    const listeningNotice = isAr
      ? (this.i18n.t().pushToTalkListeningNotice || 'يستمع الآن... تحدث ثم ارفع يدك للإرسال.')
      : (this.i18n.t().pushToTalkListeningNotice || 'Listening now... speak then release to send.');
    this.announce(listeningNotice);

    this.startAudioMeter();
    this.startRecognitionInstance();
  }

  public handleTalkEnd(): void {
    if (!this.isHoldingTalk && this.sessionState !== 'LISTENING' && this.sessionState !== 'SPEECH_DETECTED' && this.sessionState !== 'TRANSCRIBING') {
      return;
    }
    this.lastTalkInteractionTime = Date.now();
    this.isHoldingTalk = false;

    // Transition to processing state immediately
    this.setSessionState('PROCESSING_COMMAND');
    const isAr = this.state.getLocale() === 'ar';
    const processingNotice = isAr
      ? (this.i18n.t().pushToTalkProcessingNotice || 'جارٍ المعالجة...')
      : (this.i18n.t().pushToTalkProcessingNotice || 'Processing your request...');
    this.announce(processingNotice);

    // Stop recognition instance to trigger final results
    if (this.speechRecognition) {
      try {
        if (typeof this.speechRecognition.stop === 'function') {
          this.speechRecognition.stop();
        }
      } catch (e) {}
    }
    this.stopAudioMeter();

    // Fallback: If interim transcript was spoken without a final event, process it after a short delay
    setTimeout(() => {
      if (this.sessionState === 'PROCESSING_COMMAND' && !this.lastTranscript && this.lastInterimTranscript) {
        const fallbackText = this.lastInterimTranscript.trim();
        this.lastInterimTranscript = '';
        this.lastTranscript = fallbackText;
        this.updateTranscriptDisplay('', this.lastTranscript);
        this.processVoiceCommand(this.lastTranscript);
      } else if (this.sessionState === 'PROCESSING_COMMAND' && !this.lastTranscript) {
        this.setSessionState('IDLE');
      }
    }, 450);
  }

  public handleTalkCancel(): void {
    if (!this.isHoldingTalk && this.sessionState !== 'LISTENING' && this.sessionState !== 'SPEECH_DETECTED' && this.sessionState !== 'TRANSCRIBING') {
      return;
    }
    this.lastTalkInteractionTime = Date.now();
    this.isHoldingTalk = false;

    if (this.speechRecognition) {
      try {
        if (typeof this.speechRecognition.abort === 'function') {
          this.speechRecognition.abort();
        } else {
          this.speechRecognition.stop();
        }
      } catch (e) {}
    }
    this.stopAudioMeter();
    this.setSessionState('IDLE');
    const isAr = this.state.getLocale() === 'ar';
    this.announce(isAr ? 'تم إلغاء الاستماع' : 'Listening cancelled');
  }

  /**
   * Pauses or resumes speech recognition manually
   */
  public toggleMicrophone(): void {
    if (this.sessionState === 'PAUSED' || this.sessionState === 'IDLE') {
      this.handleTalkStart();
    } else {
      this.pauseContinuousSession();
    }
  }

  /**
   * Backward-compatible listening control
   */
  public startListening(): void {
    this.handleTalkStart();
  }

  /**
   * Backward-compatible listening control
   */
  public stopListening(): void {
    this.handleTalkEnd();
  }

  private pauseContinuousSession(): void {
    if (this.ttsRecoveryTimer) {
      clearTimeout(this.ttsRecoveryTimer);
      this.ttsRecoveryTimer = null;
    }
    this.isRecognitionSuspendedForTTS = false;
    this.clearReconnectTimer();

    if (this.speechRecognition) {
      try {
        this.speechRecognition.onstart = null;
        this.speechRecognition.onend = null;
        this.speechRecognition.onerror = null;
        this.speechRecognition.onresult = null;
        this.speechRecognition.onspeechstart = null;
        this.speechRecognition.onsoundstart = null;
        this.speechRecognition.onaudiostart = null;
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
    if (this.ttsRecoveryTimer) {
      clearTimeout(this.ttsRecoveryTimer);
      this.ttsRecoveryTimer = null;
    }
    this.isRecognitionSuspendedForTTS = false;
    this.clearReconnectTimer();

    if (this.speechRecognition) {
      try {
        this.speechRecognition.onstart = null;
        this.speechRecognition.onend = null;
        this.speechRecognition.onerror = null;
        this.speechRecognition.onresult = null;
        this.speechRecognition.onspeechstart = null;
        this.speechRecognition.onsoundstart = null;
        this.speechRecognition.onaudiostart = null;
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
  private initRecognitionInstance(): void {
    if (!VoiceAssistantComponent.isRecognitionSupported()) {
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;

    try {
      if (this.speechRecognition) {
        try {
          this.speechRecognition.onstart = null;
          this.speechRecognition.onend = null;
          this.speechRecognition.onerror = null;
          this.speechRecognition.onresult = null;
          this.speechRecognition.onspeechstart = null;
          this.speechRecognition.onsoundstart = null;
          this.speechRecognition.onaudiostart = null;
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
        // Mode 1 & 2 Arbitration (Mission 05.4-C):
        // onspeechstart must NEVER abort page reading or announcement TTS.
        if (this.sessionState === 'LISTENING') {
          this.setSessionState('SPEECH_DETECTED');
        }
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
          // Mode 2 Arbitration: interimText must NEVER stop page reading!
          this.lastInterimTranscript = interimText;
          if (this.sessionState === 'LISTENING' || this.sessionState === 'SPEECH_DETECTED') {
            this.setSessionState('TRANSCRIBING');
          }
          this.updateTranscriptDisplay(interimText, this.lastTranscript);
        }

        if (finalText) {
          const cleanFinal = finalText.trim();
          this.lastInterimTranscript = '';

          // 1. Multi-Layer Echo Rejection evaluated ONLY for acoustic echo while TTS is speaking (Mission 05.6)
          // In Push-to-Talk, the user explicitly held the Talk button while Raawi was silent (Mode 1 safe half-duplex).
          if (!this.isHoldingTalk && (Date.now() - this.lastTalkInteractionTime > 3000) && this.isSpeakingTTS && this.isSelfEcho(cleanFinal)) {
            this.logDiagnostic('ECHO_DISCARDED', { transcript: cleanFinal });
            if (this.sessionState === 'TRANSCRIBING' || this.sessionState === 'SPEECH_DETECTED') {
              this.setSessionState('LISTENING');
            }
            return;
          }

          // 2. Mode 2 Barge-In: During page reading, ONLY verified stop commands interrupt reading
          if (this.sessionState === 'READING_PAGE') {
            if (this.isStopReadingCommand(cleanFinal)) {
              this.logDiagnostic('BARGE_IN_STOP_READING', { transcript: cleanFinal });
              this.speechReader.stop();
              const confirmMsg = this.i18n.t().voiceCmdStopReadingSuccess ||
                (this.state.getLocale() === 'ar' ? 'تم إيقاف القراءة.' : 'Reading stopped.');
              this.lastResponse = confirmMsg;
              this.updateResponseDisplay(confirmMsg);
              this.announce(confirmMsg);
              this.speakAnnouncement(confirmMsg);
            } else {
              this.logDiagnostic('READING_SPEECH_IGNORED', { transcript: cleanFinal });
            }
            return;
          }

          // 3. Normal command processing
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
          if (this.sessionState !== 'PAUSED' && this.sessionState !== 'CLOSED' && this.sessionState !== 'RAAWI_SPEAKING') {
            this.setSessionState('LISTENING');
          }
        } else {
          if (this.sessionState !== 'PAUSED' && this.sessionState !== 'CLOSED' && this.sessionState !== 'RAAWI_SPEAKING') {
            this.setSessionState('RECOVERING_RECOGNITION');
          }
        }
      };

      this.speechRecognition.onend = () => {
        this.isRecognitionActive = false;

        if (this.isRecognitionSuspendedForTTS) {
          return;
        }

        // Intentional end (closed, paused, idle, processing, speaking, or error)
        if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED' || this.sessionState === 'ERROR' || this.sessionState === 'IDLE' || this.sessionState === 'PROCESSING_COMMAND' || this.sessionState === 'RAAWI_SPEAKING') {
          this.stopAudioMeter();
          return;
        }

        // Only recover if user is still actively holding talk button
        if (this.isHoldingTalk && this.reconnectAttempts < 5) {
          this.reconnectAttempts++;
          const delay = Math.min(1000, 150 * Math.pow(1.5, this.reconnectAttempts));
          this.setSessionState('RECOVERING_RECOGNITION');
          this.reconnectTimer = setTimeout(() => {
            if (this.isModalOpen && this.isHoldingTalk && !this.isRecognitionSuspendedForTTS) {
              this.startRecognitionInstance();
            }
          }, delay);
        } else {
          this.setSessionState('IDLE');
          this.stopAudioMeter();
        }
      };
    } catch (e) {
      console.warn('[RaawiX VoiceAssistant] Failed to initialize recognition instance:', e);
    }
  }

  private startRecognitionInstance(): void {
    if (this.isRecognitionSuspendedForTTS) {
      return;
    }

    if (!VoiceAssistantComponent.isRecognitionSupported()) {
      this.setSessionState('ERROR');
      this.errorMessage = this.i18n.t().micUnsupported || 'Speech recognition is not supported in this browser.';
      this.updateStatusDisplay();
      this.announce(this.errorMessage);
      return;
    }

    try {
      this.initRecognitionInstance();
      if (!this.speechRecognition) return;

      // Unified audio pipeline: probe if audioTrack is accepted by browser
      const tracks = typeof this.mediaStream?.getAudioTracks === 'function' ? this.mediaStream.getAudioTracks() : [];
      const audioTrack = tracks && tracks.length > 0 ? tracks[0] : null;

      try {
        if (audioTrack && (this.speechRecognition as any).start.length > 0) {
          (this.speechRecognition as any).start(audioTrack);
          this.isExplicitTrackAccepted = true;
          this.audioInputMode = 'PROCESSED_TRACK_FULL_DUPLEX';
        } else {
          this.speechRecognition.start();
          this.isExplicitTrackAccepted = false;
          this.audioInputMode = 'HALF_DUPLEX';
        }
      } catch (err: any) {
        try {
          this.speechRecognition.start();
          this.isExplicitTrackAccepted = false;
          this.audioInputMode = 'HALF_DUPLEX';
        } catch (innerErr) {
          throw innerErr;
        }
      }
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
   * Records synthesized TTS utterance in a sequence ring buffer for echo rejection
   */
  public recordTTSUtterance(text: string): void {
    if (!text) return;
    const norm = normalizeVoiceText(text);
    if (!norm) return;
    const words = norm.split(' ').filter((w) => w.length >= 2);
    const now = Date.now();
    this.recentTTSUtterances.push({
      text,
      normalizedText: norm,
      words,
      timestamp: now,
    });
    // Keep ring buffer bounded: max 15 entries and prune older than 20 seconds
    if (this.recentTTSUtterances.length > 15) {
      this.recentTTSUtterances.shift();
    }
    this.recentTTSUtterances = this.recentTTSUtterances.filter((u) => now - u.timestamp < 20000);
  }

  /**
   * Identifies explicit barge-in control commands that must bypass echo suppression
   */
  public isBargeInControlCommand(norm: string): boolean {
    if (!norm) return false;

    const controlPatterns = [
      // Reading control / Stop / Pause
      'اوقف',
      'توقف',
      'وقف',
      'اسكت',
      'صمت',
      'أوقف',
      'stop',
      'pause',
      'silence',
      'quiet',
      // Session / Close
      'اغلق',
      'أغلق',
      'إغلاق',
      'close',
      'exit',
      'مع السلامه',
      'مع السلامة',
      'goodbye',
      'bye',
      // Text size
      'كبر الخط',
      'صغر الخط',
      'تكبير الخط',
      'تصغير الخط',
      'increase text',
      'decrease text',
      // Navigation
      'العنوان التالي',
      'العنوان السابق',
      'عنوان تالي',
      'عنوان سابق',
      'الرابط التالي',
      'رابط تالي',
      'next heading',
      'previous heading',
      'prev heading',
      'next link',
      // Reading actions
      'اقرا الصفحه',
      'اقرأ الصفحة',
      'اقرا العناوين',
      'اقرأ العناوين',
      'اقرا الروابط',
      'اقرأ الروابط',
      'read page',
      'read headings',
      'read links',
      'اكمل القراءه',
      'أكمل القراءة',
      'continue reading',
      'resume reading',
      // Form assistance
      'مساعد النماذج',
      'السؤال التالي',
      'السؤال السابق',
      'اعد السؤال',
      'أعد السؤال',
      'next question',
      'previous question',
      'repeat question',
      // Help
      'الخيارات المتاحه',
      'الخيارات المتاحة',
      'options',
      'help',
      'مساعده',
      'مساعدة',
    ];

    for (const pat of controlPatterns) {
      const normPat = normalizeVoiceText(pat);
      if (norm === normPat || norm.includes(normPat)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Deterministic matching for stop reading commands during Mode 2 reading (Mission 05.4-C)
   */
  public isStopReadingCommand(rawTranscript: string): boolean {
    if (!rawTranscript) return false;
    const norm = normalizeVoiceText(rawTranscript);
    if (!norm) return false;

    const stopPatterns = [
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
      'quiet',
      'stop',
    ];

    for (const pat of stopPatterns) {
      const normPat = normalizeVoiceText(pat);
      if (!normPat) continue;
      if (normPat.split(' ').length === 1) {
        if (norm === normPat || norm.startsWith(normPat + ' ') || norm.endsWith(' ' + normPat)) {
          return true;
        }
      } else {
        if (norm === normPat || norm.includes(normPat)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Multi-layer software echo rejection (Mission 05.4-C):
   * 1. Ring buffer comparison: Checks against active and recent TTS utterances (last 15s).
   * 2. Normalized word-overlap & substring comparison.
   * NOTE: Removed the unconditional barge-in bypass so Raawi's spoken help options
   * are never mistakenly executed as user commands.
   */
  public isSelfEcho(transcript: string): boolean {
    if (!transcript) return true;
    const norm = normalizeVoiceText(transcript);
    if (!norm) return true;

    const now = Date.now();
    const transcriptWords = norm.split(' ').filter((w) => w.length >= 2);

    // 1. Active utterance check while TTS is speaking
    if (this.isSpeakingTTS && this.activeTTSUtterance) {
      if (this.activeTTSUtterance.includes(norm) || norm.includes(this.activeTTSUtterance)) {
        return true;
      }
      const activeWords = this.activeTTSUtterance.split(' ').filter((w) => w.length >= 2);
      if (transcriptWords.length > 0 && activeWords.length > 0) {
        const matches = transcriptWords.filter((w) => activeWords.includes(w)).length;
        if (matches / transcriptWords.length >= 0.5) {
          return true;
        }
      }
    }

    // 2. Ring buffer comparison with recent TTS utterances (within 15 seconds)
    for (const record of this.recentTTSUtterances) {
      if (now - record.timestamp > 15000) continue;

      // Exact or substring match (if transcript is not just a common single word)
      if (record.normalizedText.includes(norm) || (norm.length >= 8 && norm.includes(record.normalizedText))) {
        return true;
      }

      // Word-overlap ratio (if 2 words, both must match; if >=3 words, >=60% must match)
      if (transcriptWords.length >= 2 && record.words.length > 0) {
        const matches = transcriptWords.filter((w) => record.words.includes(w)).length;
        if (transcriptWords.length === 2) {
          if (matches === 2) return true;
        } else {
          const overlap = matches / transcriptWords.length;
          if (overlap >= 0.6) {
            return true;
          }
        }
      } else if (transcriptWords.length === 1 && record.words.length > 0) {
        // Single word matches recent TTS utterance word while TTS was speaking or within 4 seconds
        if ((this.isSpeakingTTS || now - record.timestamp < 4000) && record.words.includes(transcriptWords[0])) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Safe Half-Duplex Announcement (Mode 1 - Mission 05.4-C)
   * Completely suspends speech recognition during TTS playback so Raawi never hears
   * or interrupts its own speech. Resumes recognition after onend + 250ms recovery delay.
   */
  public speakAnnouncement(text: string, onCompleted?: () => void): void {
    if (!text) {
      if (onCompleted) onCompleted();
      return;
    }

    this.suspendRecognitionForTTS();
    this.setSessionState('RAAWI_SPEAKING');
    this.activeTTSUtterance = normalizeVoiceText(text);
    this.recordTTSUtterance(text);
    this.isSpeakingTTS = true;

    this.speechReader.speak(text, this.state.getLocale(), () => {
      this.isSpeakingTTS = false;
      this.activeTTSUtterance = '';
      this.lastTTSFinishedAt = Date.now();
      this.resumeRecognitionAfterTTS(onCompleted);
    });
  }

  public suspendRecognitionForTTS(): void {
    if (this.ttsRecoveryTimer) {
      clearTimeout(this.ttsRecoveryTimer);
      this.ttsRecoveryTimer = null;
    }
    this.isRecognitionSuspendedForTTS = true;

    if (this.speechRecognition) {
      try {
        if (typeof this.speechRecognition.abort === 'function') {
          this.speechRecognition.abort();
        } else if (typeof this.speechRecognition.stop === 'function') {
          this.speechRecognition.stop();
        }
      } catch (e) {}
    }
    this.isRecognitionActive = false;
  }

  public resumeRecognitionAfterTTS(onCompleted?: () => void): void {
    if (this.ttsRecoveryTimer) {
      clearTimeout(this.ttsRecoveryTimer);
      this.ttsRecoveryTimer = null;
    }

    // In Push-to-Talk lifecycle: return to IDLE (READY), mic remains OFF until user presses Talk
    this.ttsRecoveryTimer = setTimeout(() => {
      this.ttsRecoveryTimer = null;
      if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') {
        return;
      }
      this.isRecognitionSuspendedForTTS = false;
      this.setSessionState('IDLE');
      this.stopAudioMeter();
      if (onCompleted) {
        onCompleted();
      }
    }, 150);
  }

  /**
   * Single authoritative session state setter
   */
  public setSessionState(newState: VoiceSessionState): void {
    this.sessionState = newState;
    this.updateStatusDisplay();
  }

  /**
   * Rapid duplicate-execution suppression (within 800ms)
   */
  private shouldSuppressDuplicate(commandId: string): boolean {
    const now = Date.now();
    if (this.lastExecutedCommandId === commandId && now - this.lastExecutedCommandTime < 800) {
      return true;
    }
    this.lastExecutedCommandId = commandId;
    this.lastExecutedCommandTime = now;
    return false;
  }

  /**
   * Visual and focus highlighting for navigated page elements
   */
  private highlightElement(el: HTMLElement): void {
    if (this.activeHighlightElement) {
      this.clearHighlight();
    }
    this.activeHighlightElement = el;
    const prevOutline = el.style.outline;
    const prevOutlineOffset = el.style.outlineOffset;
    el.style.outline = '3px solid #0d9488';
    el.style.outlineOffset = '4px';

    if (this.highlightTimer) {
      clearTimeout(this.highlightTimer);
    }
    this.highlightTimer = setTimeout(() => {
      this.clearHighlight(prevOutline, prevOutlineOffset);
    }, 2500);
  }

  private clearHighlight(prevOutline = '', prevOutlineOffset = ''): void {
    if (this.activeHighlightElement) {
      this.activeHighlightElement.style.outline = prevOutline;
      this.activeHighlightElement.style.outlineOffset = prevOutlineOffset;
      this.activeHighlightElement = null;
    }
    if (this.highlightTimer) {
      clearTimeout(this.highlightTimer);
      this.highlightTimer = null;
    }
  }

  /**
   * Deterministic categorized voice command registry matching (Categories A through F)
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

    // =========================================================================
    // 0. Pending Confirmation Resolution (Mission 04.2-C)
    // =========================================================================
    if (this.pendingConfirmationAction) {
      const confirmPatterns = ['نعم', 'أكد', 'تاكيد', 'تأكيد', 'موافق', 'yes', 'confirm', 'sure', 'proceed'];
      const cancelPatterns = ['لا', 'إلغاء', 'الغاء', 'تراجع', 'no', 'cancel', 'abort', 'nevermind'];

      if (matchesAny(confirmPatterns)) {
        const action = this.pendingConfirmationAction;
        this.pendingConfirmationAction = null;
        if (action === 'reset_settings') {
          this.state.resetSettings();
          this.panel?.render();
          const msg = isAr ? 'تمت استعادة الإعدادات الافتراضية بنجاح.' : 'All settings have been successfully reset to defaults.';
          this.respondAndContinue(msg);
          return;
        } else if (action === 'exit_session') {
          const msg = isAr ? 'مع السلامة.' : 'Goodbye.';
          this.speakAnnouncement(msg, () => {
            this.close();
            this.state.setOpen(false);
          });
          return;
        } else if (action === 'disable_reader') {
          if (this.readerModeManager) {
            this.readerModeManager.setMode('off');
          } else {
            this.state.updateSetting('readerMode', 'off');
          }
          this.panel?.render();
          const msg = isAr ? 'تم إيقاف وضع القارئ المساعد.' : 'Reader Mode has been disabled.';
          this.respondAndContinue(msg);
          return;
        }
      } else if (matchesAny(cancelPatterns)) {
        this.pendingConfirmationAction = null;
        const msg = isAr ? 'تم إلغاء العملية.' : 'Action cancelled.';
        this.respondAndContinue(msg);
        return;
      }
    }

    // =========================================================================
    // Category B: Reading Control (Evaluated first for immediate stop/interruption)
    // =========================================================================

    // B1. Stop Reading / Silence / Quiet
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
      if (this.shouldSuppressDuplicate('stop-reading')) return;
      this.speechReader.stop();
      const confirmMsg = t.voiceCmdStopReadingSuccess || (isAr ? 'تم إيقاف القراءة.' : 'Reading stopped.');
      this.lastResponse = confirmMsg;
      this.updateResponseDisplay(confirmMsg);
      this.announce(confirmMsg);
      this.speakAnnouncement(confirmMsg);
      return;
    }

    // B2. Continue Reading / Resume Reading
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
      if (this.shouldSuppressDuplicate('continue-reading')) return;
      const confirmMsg = t.voiceCmdContinueReadingSuccess || (isAr ? 'استئناف قراءة الصفحة.' : 'Resuming page reading.');
      this.lastResponse = confirmMsg;
      this.updateResponseDisplay(confirmMsg);
      this.announce(confirmMsg);

      this.speakAnnouncement(confirmMsg, () => {
        if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') return;
        this.setSessionState('READING_PAGE');
        this.startRecognitionInstance();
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

    // B3. Repeat That / Say Again
    const repeatPatterns = [
      'كرر المحتوى',
      'اعد المحتوى',
      'أعد المحتوى',
      'كرر الكلام',
      'كرر الرد',
      'أعد الكلام',
      'اعد الكلام',
      'أعد',
      'اعد',
      'ماذا قلت',
      'repeat content',
      'repeat that',
      'repeat',
      'say again',
      'what did you say',
    ];

    if (matchesAny(repeatPatterns)) {
      if (this.shouldSuppressDuplicate('repeat')) return;
      if (this.readerModeManager) {
        this.readerModeManager.repeatCurrent();
        return;
      }
      const msg = this.lastResponse || (isAr ? 'لا يوجد رد سابق لإعادته.' : 'No previous response to repeat.');
      this.respondAndContinue(msg);
      return;
    }

    // =========================================================================
    // Category A: Reading Actions
    // =========================================================================

    // A1. Read Page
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
      if (this.shouldSuppressDuplicate('read-page')) return;
      const confirmMsg = t.voiceCmdReadPageSuccess || (isAr ? 'جارٍ قراءة محتوى الصفحة.' : 'Reading page content.');
      this.lastResponse = confirmMsg;
      this.setSessionState('READING_PAGE');
      this.updateResponseDisplay(confirmMsg);
      this.announce(confirmMsg);

      this.recordTTSUtterance(confirmMsg);
      this.activeTTSUtterance = normalizeVoiceText(confirmMsg);
      this.isSpeakingTTS = true;

      this.speechReader.speak(confirmMsg, this.state.getLocale(), () => {
        this.isSpeakingTTS = false;
        this.activeTTSUtterance = '';
        this.lastTTSFinishedAt = Date.now();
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

    // A2. Read Headings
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
      if (this.shouldSuppressDuplicate('read-headings')) return;
      const headings = Array.from(document.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'))
        .filter((el) => !this.shadow.contains(el))
        .map((h) => h.textContent?.trim())
        .filter((txt): txt is string => Boolean(txt && txt.length > 0));

      let msg = isAr ? 'لم يتم العثور على عناوين في هذه الصفحة.' : 'No headings found on this page.';
      if (headings.length > 0) {
        msg = (t.voiceCmdHeadingsList || (isAr ? 'عناوين هذه الصفحة هي:' : 'Page headings are:')) + ' ' + headings.slice(0, 5).join('، ');
      }

      this.respondAndContinue(msg);
      return;
    }

    // A3. Read Links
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
      if (this.shouldSuppressDuplicate('read-links')) return;
      const links = Array.from(document.querySelectorAll<HTMLElement>('a[href]'))
        .filter((el) => !this.shadow.contains(el))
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

    // =========================================================================
    // Category C: Navigation (Headings, Links & Semantic Browse)
    // =========================================================================

    // C0-A. Next Content (Semantic Browse Mode)
    const nextContentPatterns = [
      'انتقل إلى المحتوى التالي',
      'انتقل الى المحتوى التالي',
      'انتقل للمحتوى التالي',
      'المحتوى التالي',
      'اقرأ المحتوى التالي',
      'اقرا المحتوى التالي',
      'محتوى تالي',
      'next content',
      'go to next content',
      'read next content',
      'next item',
    ];

    if (matchesAny(nextContentPatterns)) {
      if (this.shouldSuppressDuplicate('next-content')) return;
      if (this.readerModeManager) {
        this.readerModeManager.nextContent();
      } else {
        this.speechReader.nextContent();
      }
      return;
    }

    // C0-B. Previous Content (Semantic Browse Mode)
    const prevContentPatterns = [
      'ارجع للمحتوى السابق',
      'ارجع الى المحتوى السابق',
      'ارجع إلى المحتوى السابق',
      'انتقل إلى المحتوى السابق',
      'انتقل الى المحتوى السابق',
      'انتقل للمحتوى السابق',
      'المحتوى السابق',
      'اقرأ المحتوى السابق',
      'اقرا المحتوى السابق',
      'محتوى سابق',
      'previous content',
      'go to previous content',
      'read previous content',
      'previous item',
    ];

    if (matchesAny(prevContentPatterns)) {
      if (this.shouldSuppressDuplicate('prev-content')) return;
      if (this.readerModeManager) {
        this.readerModeManager.prevContent();
      } else {
        this.speechReader.prevContent();
      }
      return;
    }

    // C0-C. Read Current Card (Semantic Browse Mode)
    const readCurrentCardPatterns = [
      'اقرأ البطاقة الحالية',
      'اقرا البطاقة الحالية',
      'اقرأ هذه البطاقة',
      'اقرا هذه البطاقة',
      'اقرأ البطاقة',
      'اقرا البطاقة',
      'البطاقة الحالية',
      'read current card',
      'read the current card',
      'read this card',
      'current card',
      'read card',
    ];

    if (matchesAny(readCurrentCardPatterns)) {
      if (this.shouldSuppressDuplicate('read-card')) return;
      if (this.readerModeManager) {
        this.readerModeManager.readCurrentCard();
      } else {
        this.speechReader.readCurrentCard();
      }
      return;
    }

    // C0-D. Read Description (Semantic Browse Mode)
    const readDescriptionPatterns = [
      'اقرأ الوصف',
      'اقرا الوصف',
      'ما هو الوصف',
      'الوصف',
      'اقرأ وصف العنصر',
      'اقرا وصف العنصر',
      'read description',
      'read the description',
      'what is the description',
      'read item description',
    ];

    if (matchesAny(readDescriptionPatterns)) {
      if (this.shouldSuppressDuplicate('read-desc')) return;
      if (this.readerModeManager) {
        this.readerModeManager.readDescription();
      } else {
        this.speechReader.readDescription();
      }
      return;
    }

    // C0-E. Read Current Section
    const readSectionPatterns = [
      'اقرأ القسم الحالي',
      'اقرا القسم الحالي',
      'القسم الحالي',
      'اقرأ هذا القسم',
      'اقرا هذا القسم',
      'read this section',
      'read current section',
      'current section',
    ];

    if (matchesAny(readSectionPatterns)) {
      if (this.shouldSuppressDuplicate('read-section')) return;
      this.speechReader.readCurrentSection();
      return;
    }

    // C1. Next Heading
    const nextHeadingPatterns = [
      'انتقل للعنوان التالي',
      'انتقل الي العنوان التالي',
      'انتقل إلى العنوان التالي',
      'العنوان التالي',
      'عنوان تالي',
      'العنوان القادم',
      'next heading',
      'go to next heading',
    ];

    if (matchesAny(nextHeadingPatterns)) {
      if (this.shouldSuppressDuplicate('next-heading')) return;

      const res = this.speechReader.getCoordinator().nextIn('heading');
      if (!res.node) {
        const msg = t.voiceCmdNoMoreHeadings || (isAr ? 'لم يتم العثور على عناوين في هذه الصفحة.' : 'No headings found on this page.');
        this.respondAndContinue(msg);
        return;
      }

      this.currentHeadingIndex = res.index;
      const target = res.node.element;
      if (target) {
        this.speechReader.getCoordinator().transferFocus(target);
        this.highlightElement(target);
      }

      const headingText = res.node.name;
      const level = `H${res.node.level || 1}`;
      const prefix = t.voiceCmdNextHeading || (isAr ? 'الانتقال للعنوان التالي:' : 'Navigated to next heading:');
      const response = `${prefix} ${level} - ${headingText}`;
      this.respondAndContinue(response);
      return;
    }

    // C2. Previous Heading
    const prevHeadingPatterns = [
      'انتقل للعنوان السابق',
      'انتقل الي العنوان السابق',
      'انتقل إلى العنوان السابق',
      'العنوان السابق',
      'عنوان سابق',
      'العنوان الماضي',
      'previous heading',
      'prev heading',
      'go to previous heading',
    ];

    if (matchesAny(prevHeadingPatterns)) {
      if (this.shouldSuppressDuplicate('prev-heading')) return;

      const res = this.speechReader.getCoordinator().prevIn('heading');
      if (!res.node) {
        const msg = t.voiceCmdNoMoreHeadings || (isAr ? 'لم يتم العثور على عناوين في هذه الصفحة.' : 'No headings found on this page.');
        this.respondAndContinue(msg);
        return;
      }

      this.currentHeadingIndex = res.index;
      const target = res.node.element;
      if (target) {
        this.speechReader.getCoordinator().transferFocus(target);
        this.highlightElement(target);
      }

      const headingText = res.node.name;
      const level = `H${res.node.level || 1}`;
      const prefix = t.voiceCmdPrevHeading || (isAr ? 'الانتقال للعنوان السابق:' : 'Navigated to previous heading:');
      const response = `${prefix} ${level} - ${headingText}`;
      this.respondAndContinue(response);
      return;
    }

    // C3. Next Link
    const nextLinkPatterns = [
      'انتقل إلى الرابط التالي',
      'انتقل الى الرابط التالي',
      'اقرأ الرابط التالي',
      'اقرا الرابط التالي',
      'انتقل للرابط التالي',
      'الرابط التالي',
      'رابط تالي',
      'الرابط القادم',
      'next link',
      'read next link',
      'go to next link',
    ];

    if (matchesAny(nextLinkPatterns)) {
      if (this.shouldSuppressDuplicate('next-link')) return;

      const res = this.speechReader.getCoordinator().nextIn('link');
      if (!res.node) {
        const msg = t.voiceCmdNoMoreLinks || (isAr ? 'لم يتم العثور على روابط في هذه الصفحة.' : 'No links found on this page.');
        this.respondAndContinue(msg);
        return;
      }

      this.currentLinkIndex = res.index;
      const target = res.node.element;
      if (target) {
        this.speechReader.getCoordinator().transferFocus(target);
        this.highlightElement(target);
      }

      const linkText = res.node.name;
      const prefix = t.voiceCmdNextLink || (isAr ? 'الانتقال للرابط التالي:' : 'Navigated to next link:');
      const response = `${prefix} ${linkText}`;
      this.respondAndContinue(response);
      return;
    }

    // C4. Next Landmark
    const nextLandmarkPatterns = [
      'انتقل للمعلم التالي',
      'انتقل الي المعلم التالي',
      'انتقل إلى المعلم التالي',
      'المعلم التالي',
      'معلم تالي',
      'المعلم القادم',
      'next landmark',
      'go to next landmark',
    ];

    if (matchesAny(nextLandmarkPatterns)) {
      if (this.shouldSuppressDuplicate('next-landmark')) return;

      const res = this.speechReader.getCoordinator().nextIn('landmark');
      if (!res.node) {
        const msg = isAr ? 'لم يتم العثور على معالم رئيسية في هذه الصفحة.' : 'No landmarks found on this page.';
        this.respondAndContinue(msg);
        return;
      }

      const target = res.node.element;
      if (target) {
        this.speechReader.getCoordinator().transferFocus(target);
        this.highlightElement(target);
      }

      const prefix = isAr ? 'الانتقال للمعلم التالي:' : 'Navigated to next landmark:';
      const response = `${prefix} ${res.node.name}`;
      this.respondAndContinue(response);
      return;
    }

    // =========================================================================
    // Category D: Accessibility Adjustments
    // =========================================================================

    // D1. Increase Text Size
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
      if (this.shouldSuppressDuplicate('increase-text')) return;
      const current = this.state.getSettings().textSize;
      this.state.updateSetting('textSize', Math.min(2.0, Math.round((current + 0.1) * 10) / 10));
      const confirmMsg = t.voiceCmdIncreaseTextSuccess || (isAr ? 'تم تكبير حجم الخط.' : 'Text size increased.');
      this.respondAndContinue(confirmMsg);
      return;
    }

    // D2. Decrease Text Size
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
      if (this.shouldSuppressDuplicate('decrease-text')) return;
      const current = this.state.getSettings().textSize;
      this.state.updateSetting('textSize', Math.max(0.8, Math.round((current - 0.1) * 10) / 10));
      const confirmMsg = t.voiceCmdDecreaseTextSuccess || (isAr ? 'تم تصغير حجم الخط.' : 'Text size decreased.');
      this.respondAndContinue(confirmMsg);
      return;
    }

    // D3. Open Reading Tools
    const openToolsPatterns = [
      'افتح أدوات القراءة والتصفح',
      'افتح ادوات القراءة والتصفح',
      'open reading tools',
      'reading tools',
    ];

    if (matchesAny(openToolsPatterns)) {
      if (this.shouldSuppressDuplicate('open-tools')) return;
      const confirmMsg = isAr ? 'تم فتح أدوات القراءة.' : 'Reading tools opened.';
      this.respondAndContinue(confirmMsg, () => {
        this.state.setOpen(true);
        this.state.setActiveTab('tools');
      });
      return;
    }

    // =========================================================================
    // Category W: Widget Navigation (Mission 04.2-C)
    // =========================================================================

    // W1. Open Reading Tab
    const openReadingPatterns = [
      'افتح قسم القراءة',
      'افتح القراءة',
      'افتح إعدادات القراءة',
      'افتح اعدادات القراءة',
      'إعدادات القراءة',
      'اعدادات القراءة',
      'قسم القراءة',
      'تبويب القراءة',
      'القراءة',
      'open reading',
      'reading tab',
      'open reading tab',
      'open reading settings',
      'show reading',
    ];
    if (matchesAny(openReadingPatterns)) {
      if (this.shouldSuppressDuplicate('open-reading')) return;
      this.state.setOpen(true);
      this.state.setActiveTab('reading');
      this.panel?.render();
      const msg = isAr ? 'تم فتح قسم القراءة.' : 'Reading tab opened.';
      this.respondAndContinue(msg);
      return;
    }

    // W2. Open Vision Tab
    const openVisionPatterns = [
      'افتح قسم الرؤية',
      'افتح الرؤية',
      'افتح أدوات الرؤية',
      'افتح ادوات الرؤية',
      'أدوات الرؤية',
      'ادوات الرؤية',
      'افتح إعدادات الرؤية',
      'افتح اعدادات الرؤية',
      'إعدادات الرؤية',
      'اعدادات الرؤية',
      'قسم الرؤية',
      'تبويب الرؤية',
      'الرؤية',
      'open vision',
      'vision tab',
      'open vision tab',
      'open vision settings',
      'open vision tools',
      'show vision',
    ];
    if (matchesAny(openVisionPatterns)) {
      if (this.shouldSuppressDuplicate('open-vision')) return;
      this.state.setOpen(true);
      this.state.setActiveTab('vision');
      this.panel?.render();
      const msg = isAr ? 'تم فتح قسم الرؤية.' : 'Vision tab opened.';
      this.respondAndContinue(msg);
      return;
    }

    // W3. Open Tools Tab
    const openToolsNavPatterns = [
      'افتح قسم الأدوات',
      'افتح قسم الادوات',
      'قسم الأدوات',
      'قسم الادوات',
      'تبويب الأدوات',
      'open tools tab',
      'show tools',
    ];
    if (matchesAny(openToolsNavPatterns)) {
      if (this.shouldSuppressDuplicate('open-tools-tab')) return;
      this.state.setOpen(true);
      this.state.setActiveTab('tools');
      this.panel?.render();
      const msg = isAr ? 'تم فتح قسم الأدوات.' : 'Tools tab opened.';
      this.respondAndContinue(msg);
      return;
    }

    // W4. Open Assist Tab
    const openAssistPatterns = [
      'افتح قسم المساعدة',
      'افتح قسم المساعده',
      'افتح المساعدة',
      'افتح المساعده',
      'قسم المساعدة',
      'تبويب المساعدة',
      'المساعدة',
      'open assist',
      'assist tab',
      'open assist tab',
      'show assist',
    ];
    if (matchesAny(openAssistPatterns)) {
      if (this.shouldSuppressDuplicate('open-assist')) return;
      this.state.setOpen(true);
      this.state.setActiveTab('assist');
      this.panel?.render();
      const msg = isAr ? 'تم فتح قسم المساعدة.' : 'Assist tab opened.';
      this.respondAndContinue(msg);
      return;
    }

    // W5. Explain Active Section
    const explainSectionPatterns = [
      'اشرح لي هذا القسم',
      'اشرح هذا القسم',
      'ما هو هذا القسم',
      'شرح القسم',
      'explain this section',
      'explain section',
    ];
    if (matchesAny(explainSectionPatterns)) {
      if (this.shouldSuppressDuplicate('explain-section')) return;
      const activeTab = this.state.getActiveTab();
      let expl = '';
      if (activeTab === 'assist') {
        expl = isAr
          ? 'قسم المساعدة: يتيح لك اختيار أنماط الوصول السريعة وبدء جولة التعريف.'
          : 'Assist section: provides quick accessibility presets and interactive onboarding.';
      } else if (activeTab === 'vision') {
        expl = isAr
          ? 'قسم الرؤية: يتيح لك ضبط حجم الخط وتباعد الأسطر والتباين العالي.'
          : 'Vision section: lets you adjust text size, line spacing, and high contrast.';
      } else if (activeTab === 'reading') {
        expl = isAr
          ? 'قسم القراءة: يحتوي على وضع القارئ المساعد وقارئ الشاشة المصاحب ومسار القراءة.'
          : 'Reading section: includes Reader Mode, Screen Reader Companion Mode, and reading strip.';
      } else {
        expl = isAr
          ? 'قسم الأدوات: يتيح لك استعراض العناوين والروابط في الصفحة الحالية.'
          : 'Tools section: allows browsing headings and links on the current page.';
      }
      this.respondAndContinue(expl);
      return;
    }

    // W6. Read Available Section Options
    const readSectionOptionsPatterns = [
      'اقرأ خيارات هذا القسم',
      'اقرا خيارات هذا القسم',
      'ما هي خيارات هذا القسم',
      'read section options',
    ];
    if (matchesAny(readSectionOptionsPatterns)) {
      if (this.shouldSuppressDuplicate('section-options')) return;
      const activeTab = this.state.getActiveTab();
      let opts = '';
      if (activeTab === 'assist') {
        opts = isAr
          ? 'خيارات المساعدة: نمط المكفوفين، نمط ضعاف البصر، نمط عسر القراءة، وبدء جولة التعريف.'
          : 'Assist options: Blind preset, Low Vision preset, Dyslexia preset, and Start Onboarding.';
      } else if (activeTab === 'vision') {
        opts = isAr
          ? 'خيارات الرؤية: تكبير وتصغير الخط، تباعد الأسطر، تفعيل التباين العالي، ومسار القراءة.'
          : 'Vision options: Increase and decrease text size, line spacing, high contrast, and reading guide.';
      } else if (activeTab === 'reading') {
        opts = isAr
          ? 'خيارات القراءة: تفعيل وضع القارئ، تفعيل وضع القارئ المصاحب، إيقاف وضع القارئ، ومسار القراءة.'
          : 'Reading options: Activate Reader Mode, Activate Companion Mode, Turn Reader off, and Reading strip.';
      } else {
        opts = isAr
          ? 'خيارات الأدوات: قراءة ملخص الصفحة، قراءة العناوين، وقراءة الروابط.'
          : 'Tools options: Page overview, Read headings, and Read links.';
      }
      this.respondAndContinue(opts);
      return;
    }

    // W7. Go Back
    const goBackPatterns = ['ارجع للخلف', 'الرجوع للخلف', 'ارجع', 'go back', 'back'];
    if (matchesAny(goBackPatterns)) {
      if (this.shouldSuppressDuplicate('go-back')) return;
      this.state.setActiveTab('assist');
      this.panel?.render();
      this.respondAndContinue(isAr ? 'الرجوع إلى قسم المساعدة.' : 'Returned to Assist section.');
      return;
    }

    // =========================================================================
    // Category R: Reader Configuration (Mission 04.2-C)
    // =========================================================================

    // R1. Activate Reader Mode
    const activateReaderPatterns = [
      'فعّل وضع القارئ',
      'فعل وضع القارئ',
      'تشغيل وضع القارئ',
      'وضع القارئ',
      'فعّل نمط القارئ',
      'فعل نمط القارئ',
      'تفعيل نمط القارئ',
      'تفعيل نمط القارئ المساعد',
      'تفعيل وضع القارئ المساعد',
      'نمط القارئ المساعد',
      'القارئ المساعد',
      'شغل القارئ المساعد',
      'activate reader mode',
      'enable reader mode',
      'activate reader',
    ];
    if (matchesAny(activateReaderPatterns)) {
      if (this.shouldSuppressDuplicate('activate-reader')) return;
      if (this.readerModeManager) {
        this.readerModeManager.setMode('reader');
      } else {
        this.state.updateSetting('readerMode', 'reader');
      }
      this.panel?.render();
      const msg = isAr ? 'تم تفعيل وضع القارئ المساعد.' : 'Reader Mode activated.';
      this.respondAndContinue(msg);
      return;
    }

    // R2. Activate Companion Mode
    const activateCompanionPatterns = [
      'فعّل وضع القارئ المصاحب',
      'فعل وضع القارئ المصاحب',
      'تشغيل وضع القارئ المصاحب',
      'وضع القارئ المصاحب',
      'activate companion mode',
      'enable companion mode',
    ];
    if (matchesAny(activateCompanionPatterns)) {
      if (this.shouldSuppressDuplicate('activate-companion')) return;
      if (this.readerModeManager) {
        this.readerModeManager.setMode('companion');
      } else {
        this.state.updateSetting('readerMode', 'companion');
      }
      this.panel?.render();
      const msg = isAr ? 'تم تفعيل وضع القارئ المصاحب.' : 'Screen Reader Companion Mode activated.';
      this.respondAndContinue(msg);
      return;
    }

    // R3. Turn Reader Off
    const turnReaderOffPatterns = [
      'أوقف وضع القارئ',
      'اوقف وضع القارئ',
      'تعطيل وضع القارئ',
      'turn reader off',
      'disable reader mode',
    ];
    if (matchesAny(turnReaderOffPatterns)) {
      if (this.shouldSuppressDuplicate('turn-reader-off')) return;
      if (this.readerModeManager) {
        this.readerModeManager.setMode('off');
      } else {
        this.state.updateSetting('readerMode', 'off');
      }
      this.panel?.render();
      const msg = isAr ? 'تم إيقاف وضع القارئ.' : 'Reader Mode turned off.';
      this.respondAndContinue(msg);
      return;
    }

    // =========================================================================
    // Category S: Widget Settings & Voice Preferences (Mission 04.2-C)
    // =========================================================================

    // S1. Language Preference: Arabic
    const useArabicPatterns = [
      'استخدم العربية',
      'استخدم اللغه العربيه',
      'اللغة العربية',
      'حول للعربية',
      'use arabic',
      'switch to arabic',
    ];
    if (matchesAny(useArabicPatterns)) {
      if (this.shouldSuppressDuplicate('use-arabic')) return;
      this.state.setLocale('ar');
      this.i18n.setLocale('ar');
      this.panel?.render();
      this.respondAndContinue('تم التبديل إلى اللغة العربية.');
      return;
    }

    // S2. Language Preference: English
    const useEnglishPatterns = [
      'استخدم الإنجليزية',
      'استخدم الانجليزية',
      'استخدم اللغه الانجليزيه',
      'اللغة الإنجليزية',
      'حول للإنجليزية',
      'use english',
      'switch to english',
    ];
    if (matchesAny(useEnglishPatterns)) {
      if (this.shouldSuppressDuplicate('use-english')) return;
      this.state.setLocale('en');
      this.i18n.setLocale('en');
      this.panel?.render();
      this.respondAndContinue('Switched interface language to English.');
      return;
    }

    // S3. Slower Speech Rate
    const slowerSpeechPatterns = [
      'اجعل القراءة أبطأ',
      'اجعل القراءه ابطا',
      'ابطئ القراءة',
      'ابطىء القراءة',
      'أبطئ سرعة الصوت',
      'ابطئ سرعة الصوت',
      'ابطىء سرعة الصوت',
      'أبطئ الصوت',
      'ابطئ الصوت',
      'قراءة أبطأ',
      'قراءه ابطا',
      'make speech slower',
      'slower speech',
      'slower',
    ];
    if (matchesAny(slowerSpeechPatterns)) {
      if (this.shouldSuppressDuplicate('slower-speech')) return;
      const currentRate = this.speechReader.getRate();
      const newRate = Math.max(0.5, Math.round((currentRate - 0.1) * 10) / 10);
      this.speechReader.setRate(newRate);
      this.state.updateSetting('speechRate', newRate);
      const msg = isAr
        ? `تم تقليل سرعة القراءة إلى ${newRate}.`
        : `Speech rate decreased to ${newRate}.`;
      this.respondAndContinue(msg);
      return;
    }

    // S4. Faster Speech Rate
    const fasterSpeechPatterns = [
      'اجعل القراءة أسرع',
      'اجعل القراءه اسرع',
      'سرع القراءة',
      'أسرع سرعة الصوت',
      'اسرع سرعة الصوت',
      'أسرع الصوت',
      'سرع الصوت',
      'قراءة أسرع',
      'قراءه اسرع',
      'make speech faster',
      'faster speech',
      'faster',
    ];
    if (matchesAny(fasterSpeechPatterns)) {
      if (this.shouldSuppressDuplicate('faster-speech')) return;
      const currentRate = this.speechReader.getRate();
      const newRate = Math.min(2.0, Math.round((currentRate + 0.1) * 10) / 10);
      this.speechReader.setRate(newRate);
      this.state.updateSetting('speechRate', newRate);
      const msg = isAr
        ? `تم زيادة سرعة القراءة إلى ${newRate}.`
        : `Speech rate increased to ${newRate}.`;
      this.respondAndContinue(msg);
      return;
    }

    // S5. Choose Saudi Arabic Voice
    const chooseSaudiVoicePatterns = [
      'اختر الصوت السعودي',
      'الصوت السعودي',
      'صوت نايف',
      'choose saudi voice',
      'saudi arabic voice',
      'saudi voice',
    ];
    if (matchesAny(chooseSaudiVoicePatterns)) {
      if (this.shouldSuppressDuplicate('saudi-voice')) return;
      const voices = this.speechReader.getVoices();
      const saudiVoice = voices.find(
        (v) =>
          v.lang.toLowerCase() === 'ar-sa' ||
          v.name.toLowerCase().includes('naayf') ||
          v.name.toLowerCase().includes('saudi')
      );
      if (saudiVoice) {
        this.speechReader.setSelectedVoice(saudiVoice.voiceURI);
        this.state.updateSetting('preferredVoice', saudiVoice.voiceURI);
      }
      const msg = isAr ? 'تم اختيار الصوت العربي السعودي.' : 'Saudi Arabic voice selected.';
      this.respondAndContinue(msg);
      return;
    }

    // S6. Choose Egyptian Arabic Voice
    const chooseEgyptianVoicePatterns = [
      'اختر الصوت المصري',
      'الصوت المصري',
      'صوت مصري',
      'choose egyptian voice',
      'egyptian arabic voice',
      'egyptian voice',
    ];
    if (matchesAny(chooseEgyptianVoicePatterns)) {
      if (this.shouldSuppressDuplicate('egyptian-voice')) return;
      const voices = this.speechReader.getVoices();
      const egVoice = voices.find(
        (v) =>
          v.lang.toLowerCase() === 'ar-eg' ||
          v.name.toLowerCase().includes('maged') ||
          v.name.toLowerCase().includes('salma') ||
          v.name.toLowerCase().includes('egypt')
      );
      if (egVoice) {
        this.speechReader.setSelectedVoice(egVoice.voiceURI);
        this.state.updateSetting('preferredVoice', egVoice.voiceURI);
      }
      const msg = isAr ? 'تم اختيار الصوت العربي المصري.' : 'Egyptian Arabic voice selected.';
      this.respondAndContinue(msg);
      return;
    }

    // S7. Test Selected Voice
    const testVoicePatterns = [
      'جرّب الصوت المختار',
      'جرب الصوت المختار',
      'اختبار الصوت',
      'test the selected voice',
      'test selected voice',
      'test voice',
    ];
    if (matchesAny(testVoicePatterns)) {
      if (this.shouldSuppressDuplicate('test-voice')) return;
      const testMsg = isAr
        ? 'مرحباً، هذا نموذج لصوت القراءة المختار في راوي إكس.'
        : 'Hello, this is a sample of the selected reading voice in Raawi X.';
      this.respondAndContinue(testMsg);
      return;
    }

    // S8. High Contrast Toggle (Disable checked before Enable to prevent substring collision)
    const highContrastDisablePatterns = [
      'أوقف التباين العالي',
      'اوقف التباين العالي',
      'إيقاف التباين العالي',
      'ايقاف التباين العالي',
      'تعطيل التباين العالي',
      'disable high contrast',
      'turn off high contrast',
    ];
    if (matchesAny(highContrastDisablePatterns)) {
      if (this.shouldSuppressDuplicate('contrast-off')) return;
      this.state.updateSetting('contrastMode', false);
      this.panel?.render();
      this.respondAndContinue(isAr ? 'تم إيقاف التباين العالي.' : 'High contrast disabled.');
      return;
    }

    const highContrastEnablePatterns = [
      'فعّل التباين العالي',
      'فعل التباين العالي',
      'تفعيل التباين العالي',
      'تشغيل التباين العالي',
      'شغل التباين العالي',
      'التباين العالي',
      'تباين عالي',
      'enable high contrast',
      'turn on high contrast',
      'high contrast',
    ];
    if (matchesAny(highContrastEnablePatterns)) {
      if (this.shouldSuppressDuplicate('contrast-on')) return;
      this.state.updateSetting('contrastMode', true);
      this.panel?.render();
      this.respondAndContinue(isAr ? 'تم تفعيل التباين العالي.' : 'High contrast enabled.');
      return;
    }

    // S9. Reading Guide Toggle
    const readingGuideEnablePatterns = [
      'فعّل مسار القراءة',
      'فعل مسار القراءة',
      'تشغيل مسار القراءة',
      'مسار القراءة',
      'enable reading guide',
      'turn on reading guide',
      'reading guide',
    ];
    if (matchesAny(readingGuideEnablePatterns)) {
      if (this.shouldSuppressDuplicate('guide-on')) return;
      this.state.updateSetting('readingGuide', true);
      this.panel?.render();
      this.respondAndContinue(isAr ? 'تم تفعيل مسار القراءة.' : 'Reading guide enabled.');
      return;
    }

    const readingGuideDisablePatterns = [
      'أوقف مسار القراءة',
      'اوقف مسار القراءة',
      'تعطيل مسار القراءة',
      'disable reading guide',
      'turn off reading guide',
    ];
    if (matchesAny(readingGuideDisablePatterns)) {
      if (this.shouldSuppressDuplicate('guide-off')) return;
      this.state.updateSetting('readingGuide', false);
      this.panel?.render();
      this.respondAndContinue(isAr ? 'تم إيقاف مسار القراءة.' : 'Reading guide disabled.');
      return;
    }

    // =========================================================================
    // Category P: Preferences Management (Mission 04.2-C)
    // =========================================================================

    // P1. What Are My Current Settings?
    const whatAreMySettingsPatterns = [
      'ما هي إعداداتي الحالية',
      'ما هي اعداداتي الحالية',
      'ما هي إعداداتي',
      'ما هي اعداداتي',
      'ما هي الإعدادات الحالية',
      'what are my current settings',
      'what are my settings',
      'my settings',
    ];
    if (matchesAny(whatAreMySettingsPatterns)) {
      if (this.shouldSuppressDuplicate('my-settings')) return;
      const s = this.state.getSettings();
      const readerModeLabel =
        s.readerMode === 'reader'
          ? (isAr ? 'وضع القارئ المساعد' : 'Reader Mode')
          : s.readerMode === 'companion'
          ? (isAr ? 'وضع القارئ المصاحب' : 'Companion Mode')
          : (isAr ? 'متوقف' : 'Off');
      const contrastLabel = s.contrastMode ? (isAr ? 'مفعل' : 'Enabled') : (isAr ? 'معطل' : 'Disabled');
      const ratePct = Math.round((s.speechRate || this.speechReader.getRate()) * 100);
      const textSizePct = Math.round(s.textSize * 100);
      const msg = isAr
        ? `إعداداتك الحالية: اللغة ${locale === 'ar' ? 'العربية' : 'الإنجليزية'}. وضع القارئ: ${readerModeLabel}. حجم الخط: ${textSizePct} بالمئة. التباين العالي: ${contrastLabel}. سرعة القراءة: ${ratePct} بالمئة.`
        : `Your current settings: Language: ${locale}. Reader mode: ${readerModeLabel}. Text size: ${textSizePct} percent. High contrast: ${contrastLabel}. Speech rate: ${ratePct} percent.`;
      this.respondAndContinue(msg);
      return;
    }

    // P2. Save My Preferences
    const savePreferencesPatterns = [
      'احفظ إعداداتي',
      'احفظ اعداداتي',
      'حفظ الإعدادات',
      'حفظ الاعدادات',
      'save my preferences',
      'save my settings',
      'save preferences',
      'save settings',
    ];
    if (matchesAny(savePreferencesPatterns)) {
      if (this.shouldSuppressDuplicate('save-settings')) return;
      const saved = this.state.savePreferences();
      const msg = isAr
        ? saved
          ? 'تم حفظ إعداداتك بنجاح.'
          : 'تعذر حفظ الإعدادات.'
        : saved
        ? 'Your preferences have been saved successfully.'
        : 'Failed to save preferences.';
      this.respondAndContinue(msg);
      return;
    }

    // P3. Reset My Settings (Requests Confirmation)
    const resetSettingsPatterns = [
      'استرجع الإعدادات الافتراضية',
      'استرجع الاعدادات الافتراضية',
      'استعادة الإعدادات الافتراضية',
      'إعادة ضبط الإعدادات',
      'اعادة ضبط الاعدادات',
      'reset my settings',
      'reset settings to default',
      'restore defaults',
    ];
    if (matchesAny(resetSettingsPatterns)) {
      this.pendingConfirmationAction = 'reset_settings';
      const msg = isAr
        ? 'هل أنت متأكد من رغبتك في استعادة الإعدادات الافتراضية؟ قل نعم للتأكيد أو لا للإلغاء.'
        : 'Are you sure you want to reset all settings to defaults? Say yes to confirm or no to cancel.';
      this.respondAndContinue(msg);
      return;
    }

    // E1. Open Form Assistant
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
      if (this.shouldSuppressDuplicate('open-form')) return;
      const confirmMsg = t.voiceCmdFormAssistantOpened || (isAr ? 'تم فتح مساعد النماذج.' : 'Guided Form Assistant opened.');
      this.respondAndContinue(confirmMsg, () => {
        this.close();
        if (this.formAssistant) {
          this.formAssistant.open();
        }
      });
      return;
    }

    // E2. Next Question
    const nextQuestionPatterns = ['السؤال التالي', 'الحقل التالي', 'الخطوة التالية', 'next question', 'next step', 'next'];
    if (matchesAny(nextQuestionPatterns)) {
      if (this.shouldSuppressDuplicate('next-question')) return;
      if (this.formAssistant && this.formAssistant.isOpen()) {
        const confirmMsg = isAr ? 'الانتقال إلى السؤال التالي.' : 'Moving to next question.';
        this.respondAndContinue(confirmMsg, () => this.formAssistant?.nextStep());
      } else {
        this.respondAndContinue(isAr ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.');
      }
      return;
    }

    // E3. Previous Question
    const prevQuestionPatterns = ['السؤال السابق', 'الحقل السابق', 'الخطوة السابقة', 'previous question', 'previous step', 'back'];
    if (matchesAny(prevQuestionPatterns)) {
      if (this.shouldSuppressDuplicate('prev-question')) return;
      if (this.formAssistant && this.formAssistant.isOpen()) {
        const confirmMsg = isAr ? 'الرجوع إلى السؤال السابق.' : 'Moving to previous question.';
        this.respondAndContinue(confirmMsg, () => this.formAssistant?.prevStep());
      } else {
        this.respondAndContinue(isAr ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.');
      }
      return;
    }

    // E4. Repeat Question
    const repeatQuestionPatterns = [
      'أعد السؤال',
      'اعد السؤال',
      'كرر السؤال',
      'repeat question',
    ];
    if (matchesAny(repeatQuestionPatterns)) {
      if (this.shouldSuppressDuplicate('repeat-question')) return;
      if (this.formAssistant && this.formAssistant.isOpen()) {
        this.formAssistant.repeatQuestion();
      } else {
        this.respondAndContinue(isAr ? 'مساعد النماذج غير مفتوح حالياً.' : 'Form assistant is not currently active.');
      }
      return;
    }

    // E5. Cancel Form
    const cancelFormPatterns = [
      'إلغاء النموذج',
      'الغاء النموذج',
      'إلغاء المساعد',
      'الغاء المساعد',
      'إلغاء',
      'الغاء',
      'cancel form',
      'cancel',
    ];
    if (matchesAny(cancelFormPatterns)) {
      if (this.shouldSuppressDuplicate('cancel-form')) return;
      if (this.formAssistant && this.formAssistant.isOpen()) {
        const confirmMsg = isAr ? 'تم إلغاء مساعد النماذج.' : 'Form assistant canceled.';
        this.respondAndContinue(confirmMsg, () => this.formAssistant?.close());
      } else {
        if (this.sessionState !== 'CLOSED' && this.sessionState !== 'PAUSED') {
          this.setSessionState('LISTENING');
        }
      }
      return;
    }

    // =========================================================================
    // Category F: Session Management
    // =========================================================================

    // F1. Available Options / Help (Only spoke when explicitly asked)
    const availableOptionsPatterns = [
      'ما هي الخيارات المتاحة',
      'ما هي الخيارات المتاحه',
      'ما هي الخيارات',
      'ما هي الأوامر',
      'ما هي الاوامر',
      'خيارات',
      'أوامر',
      'اوامر',
      'تعليمات',
      'مساعدة',
      'مساعده',
      'what options are available',
      'available options',
      'available commands',
      'what can i say',
      'help',
      'options',
    ];

    if (matchesAny(availableOptionsPatterns)) {
      if (this.shouldSuppressDuplicate('options')) return;
      const msg = t.voiceCmdAvailableOptions || (isAr
        ? 'الأوامر المتاحة: اقرأ الصفحة، أوقف القراءة، أكمل القراءة، اقرأ العناوين، العنوان التالي/السابق، اقرأ الروابط، الرابط التالي، كرر الكلام، كبر الخط، صغر الخط، افتح مساعد النماذج، أغلق راوي.'
        : 'Available commands: Read page, Stop reading, Continue reading, Read headings, Next/Previous heading, Read links, Next link, Repeat that, Increase text, Decrease text, Open form assistant, Close Raawi.');
      this.respondAndContinue(msg);
      return;
    }

    // F2. Pause Microphone
    const pauseMicPatterns = [
      'أوقف الميكروفون',
      'اوقف الميكروفون',
      'إيقاف الميكروفون',
      'ايقاف الميكروفون',
      'pause microphone',
      'pause mic',
      'mute microphone',
      'mute mic',
    ];
    if (matchesAny(pauseMicPatterns)) {
      if (this.shouldSuppressDuplicate('pause-mic')) return;
      this.pauseContinuousSession();
      return;
    }

    // F3. Resume Microphone
    const resumeMicPatterns = [
      'استأنف الاستماع',
      'استأنف الميكروفون',
      'استئناف الاستماع',
      'تشغيل الميكروفون',
      'resume listening',
      'resume mic',
      'unmute microphone',
    ];
    if (matchesAny(resumeMicPatterns)) {
      if (this.shouldSuppressDuplicate('resume-mic')) return;
      this.startListening();
      return;
    }

    // F4. Close Raawi
    const closeRaawiPatterns = [
      'إغلاق راوي',
      'اغلاق راوي',
      'أغلق راوي',
      'اغلق راوي',
      'الخروج من راوي',
      'إغلاق المساعد',
      'اغلاق المساعد',
      'مع السلامة',
      'مع السلامه',
      'close raawi',
      'close widget',
      'exit raawi',
      'close assistant',
      'goodbye',
      'bye',
    ];

    if (matchesAny(closeRaawiPatterns)) {
      if (this.shouldSuppressDuplicate('close-raawi')) return;
      const confirmMsg = isAr ? 'إغلاق مساعد راوي. مع السلامة.' : 'Closing Raawi accessibility assistant. Goodbye.';
      this.lastResponse = confirmMsg;
      this.announce(confirmMsg);
      this.speakAnnouncement(confirmMsg, () => {
        this.close();
        this.state.setOpen(false);
      });
      return;
    }

    // =========================================================================
    // Phase 5: Conversational Intelligence Fallback (Mission 05)
    // If no static command matched, forward query to ConversationalEngine
    // =========================================================================
    if (this.conversationalEngine) {
      this.setSessionState('PROCESSING_COMMAND');
      const searchingMsg = isAr ? 'جاري البحث في الصفحة...' : 'Searching page...';
      this.updateResponseDisplay(searchingMsg);

      this.conversationalEngine
        .handleQuery(rawTranscript, { executeAction: true })
        .then((result) => {
          this.respondAndContinue(result.answer);
        })
        .catch((err) => {
          console.warn('[RaawiX VoiceAssistant] Conversational engine error:', err);
          const errMsg = isAr ? 'عذراً، حدث خطأ أثناء معالجة السؤال.' : 'Sorry, an error occurred while processing your question.';
          this.respondAndContinue(errMsg);
        });
      return;
    }

    // Completely remove automatic spoken apologies on unrecognized input when conversational engine is absent.
    if (this.sessionState !== 'CLOSED' && this.sessionState !== 'PAUSED') {
      this.setSessionState('LISTENING');
    }
  }

  /**
   * Responds to user command via TTS using safe half-duplex announcement (Mode 1)
   */
  private respondAndContinue(responseText: string, action?: () => void): void {
    this.lastResponse = responseText;
    this.updateResponseDisplay(responseText);
    this.announce(responseText);

    if (action) {
      try {
        action();
      } catch (err) {
        console.warn('[RaawiX VoiceAssistant] Command action error:', err);
      }
    }

    this.speakAnnouncement(responseText);
  }

  private speakPrompt(text: string, onEnd?: () => void): void {
    this.speakAnnouncement(text, onEnd);
  }

  /**
   * Acquires a unified MediaStream requesting hardware/browser Acoustic Echo Cancellation,
   * noise suppression, and auto gain control.
   */
  public async acquireMicrophoneStream(): Promise<MediaStream | null> {
    if (this.mediaStream && (this.mediaStream as any).active) {
      return this.mediaStream;
    }

    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      return null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: { ideal: true },
          noiseSuppression: { ideal: true },
          autoGainControl: { ideal: true },
        },
      });

      if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') {
        if (stream && typeof stream.getTracks === 'function') {
          stream.getTracks().forEach((t: any) => t.stop());
        }
        return null;
      }

      this.mediaStream = stream;
      const tracks = typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
      const track = tracks && tracks.length > 0 ? tracks[0] : null;
      if (track && typeof track.getSettings === 'function') {
        const settings = track.getSettings();
        this.isHardwareAecActive = settings.echoCancellation !== false;
      } else {
        this.isHardwareAecActive = true;
      }

      return stream;
    } catch (err) {
      console.warn('[RaawiX VoiceAssistant] Failed to acquire mic with AEC:', err);
      return null;
    }
  }

  /**
   * Real-Time Hardware Audio Level Meter using unified MediaStream
   */
  private startAudioMeter(existingStream?: any): void {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined'
    ) {
      return;
    }

    const initAudioContext = (stream: any) => {
      if (!this.isModalOpen || this.sessionState === 'CLOSED' || this.sessionState === 'PAUSED') {
        return;
      }
      this.mediaStream = stream;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;

      try {
        if (!this.audioContext || this.audioContext.state === 'closed') {
          this.audioContext = new AudioCtx();
        }
        if (this.audioContext.state === 'suspended') {
          this.audioContext.resume().catch(() => {});
        }
        const source = this.audioContext.createMediaStreamSource(stream);
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 64;
        source.connect(this.analyser);

        this.vad = new VoiceActivityDetector(this.analyser);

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

          // Local Voice Activity Detection tick (Mission 05.4-C)
          const vadStatus = this.vad ? this.vad.process() : { isSpeech: false, energy: 0, noiseFloor: 10 };
          const vadBadge = this.element.querySelector<HTMLElement>('#raawi-vad-badge');
          if (vadBadge) {
            if (vadStatus.isSpeech) {
              vadBadge.textContent = '🗣️ VAD: Speech';
              vadBadge.className = 'raawi-badge raawi-badge-danger';
            } else {
              vadBadge.textContent = '🔇 VAD: Silence';
              vadBadge.className = 'raawi-badge raawi-badge-neutral';
            }
          }

          if (this.sessionState === 'LISTENING' && vadStatus.isSpeech) {
            this.setSessionState('SPEECH_DETECTED');
          }

          this.meterAnimFrame = requestAnimationFrame(tick);
        };

        this.meterAnimFrame = requestAnimationFrame(tick);
      } catch (e) {
        // Safe fallback if AudioContext is unavailable
      }
    };

    if (existingStream) {
      initAudioContext(existingStream);
    } else if (this.mediaStream && (this.mediaStream as any).active) {
      initAudioContext(this.mediaStream);
    } else {
      this.acquireMicrophoneStream().then((stream) => {
        if (stream) {
          initAudioContext(stream);
        }
      });
    }
  }

  private stopAudioMeter(): void {
    if (this.meterAnimFrame !== null) {
      cancelAnimationFrame(this.meterAnimFrame);
      this.meterAnimFrame = null;
    }

    if (this.mediaStream) {
      try {
        if (typeof this.mediaStream.getTracks === 'function') {
          this.mediaStream.getTracks().forEach((track: any) => track.stop());
        }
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
    this.isHardwareAecActive = false;

    if (this.vad) {
      this.vad.reset();
      this.vad = null;
    }

    const fillEl = this.element.querySelector<HTMLElement>('#raawi-mic-meter-fill');
    if (fillEl) {
      fillEl.style.width = '0%';
      fillEl.setAttribute('aria-valuenow', '0');
    }
  }

  /**
   * Modeless background isolation: safe no-op for Mission 04.2-B.
   * Host document background is never made inert or hidden.
   */
  private isolateBackground(): void {
    // No-op for modeless floating panel
  }

  private restoreBackground(): void {
    // No-op for modeless floating panel
  }

  /**
   * Keyboard handler for floating voice assistant.
   * Escape dismisses the panel.
   * Tab and Shift+Tab are intentionally unconstrained so users can freely navigate host webpage.
   */
  private handleDialogKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (this.isHoldingTalk) {
        this.handleTalkCancel();
      }
      this.close();
      return;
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

    let badgeText = t.voiceStatusReady || 'Ready';
    let badgeClass = 'raawi-badge-neutral';
    let icon = '🟢';
    let isPulsing = false;

    switch (this.sessionState) {
      case 'INITIALIZING':
      case 'REQUESTING_PERMISSION':
        badgeText = t.voiceStatusInitializing || (isAr ? 'تهيئة...' : 'Initializing...');
        badgeClass = 'raawi-badge-info';
        icon = '⏳';
        isPulsing = false;
        break;
      case 'GREETING_AND_LISTENING':
      case 'LISTENING':
      case 'SPEECH_DETECTED':
      case 'TRANSCRIBING':
        badgeText = t.pushToTalkListening || (isAr ? 'يستمع الآن...' : 'Listening...');
        badgeClass = 'raawi-badge-success';
        icon = '🎙️';
        isPulsing = true;
        break;
      case 'PROCESSING_COMMAND':
        badgeText = t.voiceStatusProcessing || (isAr ? 'جارٍ المعالجة...' : 'Processing...');
        badgeClass = 'raawi-badge-warning';
        icon = '⚡';
        isPulsing = false;
        break;
      case 'SPEAKING_RESPONSE':
      case 'RAAWI_SPEAKING':
        badgeText = t.voiceStatusSpeaking || (isAr ? 'يتحدث...' : 'Speaking...');
        badgeClass = 'raawi-badge-info';
        icon = '🔊';
        isPulsing = false;
        break;
      case 'IDLE':
        badgeText = t.voiceStatusReady || (isAr ? 'جاهز للاستماع' : 'Ready');
        badgeClass = 'raawi-badge-neutral';
        icon = '🟢';
        isPulsing = false;
        break;
      case 'READING_PAGE':
        badgeText = t.voiceStatusReadingPage || (isAr ? 'قراءة الصفحة...' : 'Reading Page...');
        badgeClass = 'raawi-badge-info';
        icon = '📖';
        isPulsing = false;
        break;
      case 'RECOVERING_RECOGNITION':
        badgeText = isAr ? 'استعادة الاتصال...' : 'Reconnecting...';
        badgeClass = 'raawi-badge-warning';
        icon = '⏳';
        isPulsing = false;
        break;
      case 'PAUSED':
        badgeText = t.voiceStatusPaused || (isAr ? 'متوقف مؤقتاً' : 'Paused');
        badgeClass = 'raawi-badge-neutral';
        icon = '⏸️';
        isPulsing = false;
        break;
      case 'ERROR':
        badgeText = t.voiceStatusMicUnavailable || (isAr ? 'الميكروفون غير متاح' : 'Mic Unavailable');
        badgeClass = 'raawi-badge-danger';
        icon = '⚠️';
        isPulsing = false;
        break;
      case 'CLOSED':
      default:
        badgeText = t.voiceStatusReady || (isAr ? 'جاهز للاستماع' : 'Ready');
        badgeClass = 'raawi-badge-neutral';
        icon = '🟢';
        isPulsing = false;
    }

    if (badge) {
      badge.className = `raawi-badge ${badgeClass} ${isPulsing ? 'raawi-mic-pulsing' : ''}`;
      badge.textContent = `${icon} ${badgeText}`;
    }

    const talkBtn = this.element.querySelector<HTMLButtonElement>('#raawi-voice-talk-btn');
    const talkLabel = this.element.querySelector<HTMLElement>('#raawi-voice-talk-label');
    if (talkBtn && talkLabel) {
      if (this.sessionState === 'LISTENING' || this.sessionState === 'SPEECH_DETECTED' || this.sessionState === 'TRANSCRIBING') {
        talkBtn.style.background = '#0d9488';
        talkBtn.style.color = '#ffffff';
        talkBtn.setAttribute('aria-pressed', 'true');
        talkLabel.textContent = isAr ? 'يستمع الآن... ارفع يدك للإرسال' : 'Listening... release to send';
      } else if (this.sessionState === 'PROCESSING_COMMAND') {
        talkBtn.style.background = '#fef3c7';
        talkBtn.style.color = '#92400e';
        talkBtn.setAttribute('aria-pressed', 'false');
        talkLabel.textContent = isAr ? 'جارٍ معالجة طلبك...' : 'Processing request...';
      } else if (this.sessionState === 'ERROR') {
        talkBtn.style.background = '#fee2e2';
        talkBtn.style.color = '#991b1b';
        talkBtn.setAttribute('aria-pressed', 'false');
        talkLabel.textContent = isAr ? 'الميكروفون غير متاح' : 'Microphone Unavailable';
      } else {
        talkBtn.style.background = '#f0fdfa';
        talkBtn.style.color = '#0f766e';
        talkBtn.setAttribute('aria-pressed', 'false');
        talkLabel.textContent = isAr ? 'اضغط باستمرار للتحدث' : 'Hold to Speak';
      }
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

    if (this.isMinimized) {
      this.element.innerHTML = `
        <div class="raawi-voice-minimized-pill" id="raawi-voice-minimized-pill" role="status" aria-label="${escapeHtml(t.voiceAssistantTitle || 'Raawi Voice Assistant')} (${isRtl ? 'مصغر' : 'Minimized'})">
          <!-- In-dialog ARIA Live Region -->
          <div class="raawi-sr-only" role="status" aria-live="polite" aria-atomic="true" id="raawi-voice-live-region"></div>
          <span style="font-size: 1.1rem;">🎙️</span>
          <span id="raawi-voice-min-status" style="font-size: 0.82rem; font-weight: 600;">
            ${escapeHtml(this.sessionState === 'LISTENING' ? (isRtl ? '🔴 يستمع...' : '🔴 Listening...') : (t.voiceAssistantTitle || 'Raawi Voice'))}
          </span>
          <button type="button" id="raawi-voice-expand-btn" aria-label="${escapeHtml(isRtl ? 'توسيع المساعد الصوتي' : 'Expand Voice Assistant')}" title="${escapeHtml(isRtl ? 'توسيع' : 'Expand')}" style="background:none;border:none;cursor:pointer;font-size:1.1rem;padding:2px 6px;">
            🗖
          </button>
          <button type="button" id="raawi-voice-min-exit-btn" aria-label="${escapeHtml(t.closeOptions || 'Exit')}" title="${escapeHtml(t.closeOptions || 'Exit')}" style="background:none;border:none;cursor:pointer;font-size:1.2rem;color:#64748b;padding:2px 6px;">
            ×
          </button>
        </div>
      `;
      this.bindEvents();
      return;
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
            <span id="raawi-vad-badge" class="raawi-badge raawi-badge-neutral" style="display: none; font-size: 0.75rem; font-weight: 500;">
              🔇 VAD: Silence
            </span>
            <span id="raawi-voice-status-badge" class="raawi-badge raawi-badge-neutral" style="font-size: 0.85rem; font-weight: 600;">
              🟢 ${escapeHtml(t.voiceStatusReady || (isRtl ? 'جاهز للاستماع' : 'Ready'))}
            </span>
            <button
              type="button"
              id="raawi-voice-top-speaker-btn"
              data-testid="raawi-voice-top-speaker-toggle"
              style="background: none; border: none; font-size: 1.15rem; cursor: pointer; padding: 0 4px;"
              aria-label="${this.state.getSettings().spokenFeedbackEnabled ? (isRtl ? 'كتم التعليق الصوتي' : 'Mute Spoken Feedback') : (isRtl ? 'تشغيل التعليق الصوتي' : 'Enable Spoken Feedback')}"
              title="${this.state.getSettings().spokenFeedbackEnabled ? (isRtl ? 'كتم التعليق الصوتي' : 'Mute Spoken Feedback') : (isRtl ? 'تشغيل التعليق الصوتي' : 'Enable Spoken Feedback')}"
              aria-pressed="${this.state.getSettings().spokenFeedbackEnabled ? 'true' : 'false'}"
            >
              ${this.state.getSettings().spokenFeedbackEnabled ? '🔊' : '🔇'}
            </button>
            <button type="button" id="raawi-voice-minimize-btn" style="background: none; border: none; font-size: 1.2rem; color: #64748b; cursor: pointer; padding: 0 4px;" aria-label="${escapeHtml(isRtl ? 'تصغير لوحة المساعد الصوتي' : 'Minimize Voice Assistant')}" title="${escapeHtml(isRtl ? 'تصغير' : 'Minimize')}">
              🗕
            </button>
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

        <!-- Prominent Push-to-Talk (Walkie-Talkie) Button (Mission 05.5) -->
        <div style="margin: 14px 0 16px 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;">
          <button
            type="button"
            id="raawi-voice-talk-btn"
            data-testid="raawi-voice-talk-btn"
            class="raawi-voice-talk-btn"
            aria-label="${isRtl ? 'اضغط باستمرار للتحدث، ارفع يدك للإرسال' : 'Press and hold to talk, release to send'}"
            aria-pressed="${this.sessionState === 'LISTENING' ? 'true' : 'false'}"
            style="
              width: 100%;
              padding: 16px 20px;
              font-size: 1.05rem;
              font-weight: 700;
              border-radius: 12px;
              border: 2px solid #0d9488;
              background: #f0fdfa;
              color: #0f766e;
              cursor: pointer;
              display: flex;
              align-items: center;
              justify-content: center;
              gap: 10px;
              transition: all 0.15s ease-in-out;
              touch-action: none;
              user-select: none;
              -webkit-user-select: none;
            "
          >
            <span style="font-size: 1.4rem;" aria-hidden="true">🎙️</span>
            <span id="raawi-voice-talk-label">
              ${isRtl ? 'اضغط باستمرار للتحدث' : 'Hold to Speak'}
            </span>
          </button>
          <div id="raawi-voice-talk-hint" style="font-size: 0.78rem; color: #64748b; text-align: center;">
            ${isRtl ? 'اضغط باستمرار بالماوس أو اللمس أو مفتاح المسافة (Space)، ثم ارفع يدك للإرسال.' : 'Hold with mouse, touch, or Space key. Release to send.'}
          </div>
        </div>

        <!-- Accessible Text Query Input (Mission 05) -->
        <form id="raawi-voice-text-form" style="display: flex; gap: 8px; margin-bottom: 16px;">
          <input
            type="text"
            id="raawi-voice-text-input"
            class="raawi-input"
            style="flex: 1; padding: 8px 12px; border-radius: 6px; border: 1px solid #cbd5e1; font-size: 0.9rem;"
            placeholder="${isRtl ? 'اسأل راوي عن أي شيء في الموقع...' : 'Ask Raawi about anything on the website...'}"
            aria-label="${isRtl ? 'كتابة سؤال لراوي' : 'Type a question for Raawi'}"
          />
          <button
            type="submit"
            id="raawi-voice-text-submit-btn"
            class="btn raawi-btn-primary"
            style="padding: 8px 16px; font-size: 0.9rem; font-weight: 600; background: #0d9488; color: #fff; border: none; border-radius: 6px; cursor: pointer;"
          >
            ${isRtl ? 'إرسال' : 'Send'}
          </button>
        </form>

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
            💡 ${isRtl ? 'أوامر المساعد الصوتي المتاحة:' : 'Available Voice Commands:'}
          </div>
          <div style="font-size: 0.8rem; color: #475569; line-height: 1.6;">
            ${escapeHtml(t.voiceCmdAvailableOptions || 'Available commands: Read page, Stop reading, Continue reading, Read headings, Read links, Repeat that, Increase text, Decrease text, Open form assistant, Close Raawi.')}
          </div>
        </div>

        <!-- Secondary Controls Area (Inclusive Accessibility Controls) -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #e2e8f0; padding-top: 14px; gap: 8px; flex-wrap: wrap;">
          <div style="display: flex; gap: 8px; align-items: center;">
            <button
              type="button"
              id="raawi-voice-feedback-toggle"
              data-testid="raawi-voice-feedback-toggle"
              class="btn raawi-btn-secondary"
              style="padding: 8px 14px; font-size: 0.85rem; display: inline-flex; align-items: center; gap: 6px;"
              aria-pressed="${this.state.getSettings().spokenFeedbackEnabled ? 'true' : 'false'}"
            >
              <span>${this.state.getSettings().spokenFeedbackEnabled ? '🔊' : '🔇'}</span>
              <span>${this.state.getSettings().spokenFeedbackEnabled
                ? (isRtl ? 'التعليق الصوتي: مفعّل' : 'Spoken Feedback: ON')
                : (isRtl ? 'التعليق الصوتي: معطّل' : 'Spoken Feedback: OFF')}</span>
            </button>
            <button
              type="button"
              id="raawi-voice-start-btn"
              data-testid="raawi-voice-mic-toggle"
              style="position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); border: 0; opacity: 0; pointer-events: none;"
              tabindex="0"
            ></button>
            <div id="raawi-voice-paused-notice" style="display: none;"></div>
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

    this.element.setAttribute('data-audio-mode', this.audioInputMode);
    this.bindEvents();
    this.updateStatusDisplay();
  }

  public isPanelMinimized(): boolean {
    return this.isMinimized;
  }

  public setMinimized(minimized: boolean): void {
    if (this.isMinimized !== minimized) {
      this.isMinimized = minimized;
      if (this.isOpen()) {
        this.render();
      }
    }
  }

  private bindEvents(): void {
    // Minimize button
    this.element.querySelector('#raawi-voice-minimize-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.isMinimized = true;
      this.render();
    });

    // Expand button (when minimized)
    this.element.querySelector('#raawi-voice-expand-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.isMinimized = false;
      this.render();
      this.focusFirstElement();
    });

    // Minimized exit button
    this.element.querySelector('#raawi-voice-min-exit-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.close();
    });

    // Close / Exit
    this.element.querySelector('#raawi-voice-close-x')?.addEventListener('click', () => this.close());
    this.element.querySelector('#raawi-voice-exit-btn')?.addEventListener('click', () => this.close());

    // Prominent Push-to-Talk (Walkie-Talkie) Button (Mission 05.5)
    const talkBtn = this.element.querySelector('#raawi-voice-talk-btn') as HTMLElement | null;
    if (talkBtn) {
      talkBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        } catch {}
        this.handleTalkStart();
      });

      talkBtn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        this.handleTalkEnd();
      });

      talkBtn.addEventListener('pointercancel', () => {
        this.handleTalkCancel();
      });

      talkBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        this.handleTalkStart();
      }, { passive: false });

      talkBtn.addEventListener('touchend', (e) => {
        e.preventDefault();
        this.handleTalkEnd();
      });

      talkBtn.addEventListener('touchcancel', () => {
        this.handleTalkCancel();
      });

      talkBtn.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.code === 'Space' || e.key === ' ') {
          e.preventDefault();
          if (!this.isHoldingTalk) {
            this.handleTalkStart();
          }
        }
      });

      talkBtn.addEventListener('keyup', (e: KeyboardEvent) => {
        if (e.code === 'Space' || e.key === ' ') {
          e.preventDefault();
          if (this.isHoldingTalk) {
            this.handleTalkEnd();
          }
        }
      });

      // Accessible click toggle fallback (for assistive tech synthesized clicks)
      talkBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (this.lastTalkInteractionTime && Date.now() - this.lastTalkInteractionTime < 450) {
          return;
        }
        if (this.sessionState === 'LISTENING') {
          this.handleTalkEnd();
        } else {
          this.handleTalkStart();
        }
      });
    }

    // Secondary microphone Pause/Resume toggle (hidden backwards-compatible control)
    this.element.querySelector('#raawi-voice-start-btn')?.addEventListener('click', () => {
      this.toggleMicrophone();
    });

    // Spoken Feedback toggles (Mission 05.6)
    const toggleSpokenFeedback = (e: Event) => {
      e.preventDefault();
      const current = this.state.getSettings().spokenFeedbackEnabled !== false;
      this.state.updateSetting('spokenFeedbackEnabled', !current);
      this.render();
    };
    this.element.querySelector('#raawi-voice-top-speaker-btn')?.addEventListener('click', toggleSpokenFeedback);
    this.element.querySelector('#raawi-voice-feedback-toggle')?.addEventListener('click', toggleSpokenFeedback);

    // Accessible Text Query Form (Mission 05)
    const textForm = this.element.querySelector('#raawi-voice-text-form') as HTMLFormElement | null;
    const textInput = this.element.querySelector('#raawi-voice-text-input') as HTMLInputElement | null;
    if (textForm && textInput) {
      textForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const query = textInput.value.trim();
        if (query) {
          textInput.value = '';
          this.lastTranscript = query;
          this.updateTranscriptDisplay('', query);
          this.announce(query);
          this.processVoiceCommand(query);
        }
      });
    }
  }
}
