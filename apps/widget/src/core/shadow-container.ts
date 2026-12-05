/**
 * RaawiAccessibilityWidget Custom Element with Shadow DOM Encapsulation
 * 
 * Implements complete WAI-ARIA Dialog (Modal) interaction pattern:
 * - Proper modal semantics: aria-modal="true" while active
 * - Strict focus containment: Tab forward wrap and Shift+Tab reverse wrap
 * - Initial focus handoff and clean focus restoration on close
 * - Backdrop dismissal without false triggers from inner clicks
 * - Localized polite ARIA live announcements (zero unprompted TTS)
 */

import { I18nManager } from './i18n';
import { StateManager } from './state';
import { DisplayManager } from './display-manager';
import { MapApiClient } from './api-client';
import { DomRemediator } from './dom-remediator';
import { PageTracker } from './page-tracker';
import { LauncherComponent } from '../components/launcher';
import { PanelComponent } from '../components/panel';
import { LiveAnnouncerComponent } from '../components/live-announcer';
import { SpeechReader } from './speech-reader';
import { GeminiCloudSpeechProvider } from './gemini-tts-provider';
import { ReadingFocusOverlay } from '../components/reading-focus-overlay';
import { ReadingStripComponent } from '../components/reading-strip';
import { GuidedFormAssistant } from '../components/guided-form-assistant';
import { VoiceAssistantComponent } from '../components/voice-assistant';
import { ShortcutManager } from './shortcut-manager';
import { ReaderModeManager } from './reader-mode';
import { SemanticDomObserver } from './dom-observer';
import { WidgetSelfVoicing } from './widget-self-voicing';
import { GuidedOnboarding } from '../components/guided-onboarding';
import { ConversationalEngine } from './conversational-engine';
import { SafeActionDispatcher } from './conversational-actions';
import { TelemetryDispatcher } from './telemetry';
import { WIDGET_CSS } from '../styles/widget-styles';
import type { Locale } from './types';

export class RaawiAccessibilityWidget extends HTMLElement {
  public static readonly TAG_NAME = 'raawi-accessibility-widget';

  private shadow: ShadowRoot;
  private state: StateManager;
  private i18n: I18nManager;
  private launcher: LauncherComponent;
  private panel: PanelComponent;
  private formAssistant: GuidedFormAssistant;
  private voiceAssistant: VoiceAssistantComponent;
  private conversationalEngine: ConversationalEngine;
  private shortcutManager: ShortcutManager;
  private announcer: LiveAnnouncerComponent;
  private displayManager: DisplayManager;
  private apiClient: MapApiClient;
  private remediator: DomRemediator;
  private pageTracker: PageTracker;
  private speechReader: SpeechReader;
  private readerModeManager: ReaderModeManager;
  private domObserver: SemanticDomObserver;
  private readingStrip: ReadingStripComponent;
  public readingFocusOverlay: ReadingFocusOverlay;
  private widgetSelfVoicing: WidgetSelfVoicing;
  private guidedOnboarding: GuidedOnboarding;
  private backdrop: HTMLElement;
  private telemetry: TelemetryDispatcher;

  private onDocumentKeyDown: (e: KeyboardEvent) => void;
  private onDocumentFocusIn: (e: FocusEvent) => void;
  private wasOpen: boolean = false;
  private skipNextFocusRestore: boolean = false;

  constructor() {
    super();

    // 1. Resolve initial locale from document or host environment
    const initialLocale = this.detectInitialLocale();

    this.state = new StateManager(initialLocale);
    this.i18n = new I18nManager(this.state.getLocale());

    // Initialize MapApiClient and DomRemediator
    this.apiClient = new MapApiClient();
    this.telemetry = new TelemetryDispatcher({
      apiUrl: this.apiClient.getApiUrl(),
      entityCode: this.apiClient.getEntityCode(),
    });
    this.remediator = new DomRemediator(this.state);

    // 2. Attach open Shadow Root for complete CSS and DOM isolation
    this.shadow = this.attachShadow({ mode: 'open' });

    // 3. Inject scoped styles into Shadow Root (NO global styles in document.head)
    const styleEl = document.createElement('style');
    styleEl.textContent = WIDGET_CSS;
    this.shadow.appendChild(styleEl);

    // 4. Create backdrop layer inside Shadow Root (intercepts clicks outside modal)
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'raawi-backdrop';
    this.backdrop.setAttribute('aria-hidden', 'true');
    this.shadow.appendChild(this.backdrop);

    // 5. Create root container inside Shadow Root
    const container = document.createElement('div');
    container.className = 'raawi-theme';

    const launcherWrapper = document.createElement('div');
    launcherWrapper.className = 'raawi-launcher-container';

    this.launcher = new LauncherComponent(this.state, this.i18n, () => {
      this.openVoiceAssistant();
    });
    launcherWrapper.appendChild(this.launcher.getVoiceElement());
    launcherWrapper.appendChild(this.launcher.getElement());

    // Initialize standalone speech reader with state manager integration (Mission 05.6)
    this.speechReader = new SpeechReader({ locale: this.state.getLocale(), stateManager: this.state });

    // Initialize Reading Focus Visual Indicator & Guidance Overlay (Mission 05.7)
    this.readingFocusOverlay = new ReadingFocusOverlay(this.state, this.shadow);
    this.speechReader.setReadingFocusOverlay(this.readingFocusOverlay);

    // Initialize Reader Mode Manager and Semantic DOM Observer (Mission 03)
    this.readerModeManager = new ReaderModeManager(this.speechReader, this.state);
    this.domObserver = new SemanticDomObserver(this.speechReader);

    // Initialize Guided Form Assistant (Mission 05)
    this.formAssistant = new GuidedFormAssistant(
      this.state,
      this.i18n,
      this.shadow,
      this.apiClient,
      this.speechReader
    );

    this.panel = new PanelComponent(
      this.state,
      this.i18n,
      this.apiClient,
      this.remediator,
      this.speechReader,
      this.formAssistant,
      () => this.openVoiceAssistant(),
      this.readerModeManager
    );

    // Initialize Voice Assistant Mode (Mission 05.2)
    this.voiceAssistant = new VoiceAssistantComponent(
      this.state,
      this.i18n,
      this.shadow,
      this.speechReader,
      this.formAssistant,
      this.panel
    );
    this.voiceAssistant.setReaderModeManager(this.readerModeManager);

    // Initialize Conversational Website Intelligence Engine (Mission 05)
    const coordinator = this.speechReader.getCoordinator();
    const actionDispatcher = new SafeActionDispatcher({
      coordinator,
      speechReader: this.speechReader,
      readerModeManager: this.readerModeManager,
    });
    this.conversationalEngine = new ConversationalEngine({
      model: this.speechReader.getSemanticModel(),
      coordinator,
      speechReader: this.speechReader,
      actionDispatcher,
      apiUrl: this.apiClient.getApiUrl(),
      entityCode: this.apiClient.getEntityCode(),
      locale: this.state.getLocale(),
    });
    this.voiceAssistant.setConversationalEngine(this.conversationalEngine);
    this.domObserver.setConversationalEngine(this.conversationalEngine);

    // Initialize Widget Self-Voicing and Guided Onboarding (Mission 04.2-C)
    this.widgetSelfVoicing = new WidgetSelfVoicing(this.speechReader, this.state, this.shadow);
    this.guidedOnboarding = new GuidedOnboarding(
      this.state,
      this.i18n,
      this.speechReader,
      this.readerModeManager,
      () => this.panel.focusFirstElement()
    );
    this.panel.setOnboardingCallback(() => this.startOnboarding());

    // Initialize Desktop Quick Activation Shortcut Manager (Mission 05.3-B: Ctrl + F10, Mission 04.2-B: Ctrl + F9)
    this.shortcutManager = new ShortcutManager(
      this.state,
      this.i18n,
      (autoListen) => this.handleQuickVoiceTrigger(autoListen),
      () => this.handleQuickReaderTrigger()
    );

    container.appendChild(launcherWrapper);
    container.appendChild(this.panel.getElement());
    container.appendChild(this.formAssistant.getElement());
    container.appendChild(this.voiceAssistant.getElement());
    container.appendChild(this.guidedOnboarding.getElement());
    this.shadow.appendChild(container);

    // 6. Create polite live announcer inside Shadow Root
    this.announcer = new LiveAnnouncerComponent(this.i18n);
    this.shadow.appendChild(this.announcer.getElement());

    // 7. Initialize Display Manager for non-destructive visual and reading preferences
    this.displayManager = new DisplayManager(this.state, this.shadow);

    // 7b. Initialize Reading Strip Component (Phase 2C)
    this.readingStrip = new ReadingStripComponent(this.state, this.i18n, this.shadow);

    // Wire Gemini Cloud TTS provider (activated dynamically only when backend voiceConfig selects GEMINI)
    const geminiProvider = new GeminiCloudSpeechProvider(
      () => this.apiClient.getApiUrl(),
      () => this.geminiAvailableFromBackend
    );
    this.speechReader.setCloudSpeechProvider(geminiProvider, true);

    // Wire MapApiClient changes to remediator
    this.apiClient.subscribe((status, data) => {
      if (data?.voiceConfig) {
        this.applyVoiceConfig(data.voiceConfig);
      }
      if ((status === 'ready' || status === 'unknown') && data?.assistiveMap) {
        this.remediator.setAssistiveMap(data.assistiveMap);
        this.domObserver.setAssistiveMap(data.assistiveMap);
        if (this.state.getSettings().remediationEnabled) {
          this.remediator.apply();
        }
      } else {
        this.remediator.setAssistiveMap(null);
        this.domObserver.setAssistiveMap(null);
        if (status === 'outdated' && this.state.getSettings().remediationEnabled) {
          this.state.updateSetting('remediationEnabled', false);
        }
      }
    });

    // 8. Initialize PageTracker for SPA navigation and DOM mutation tracking
    this.pageTracker = new PageTracker({
      apiClient: this.apiClient,
      domRemediator: this.remediator,
      onUrlChange: (newUrl) => {
        this.telemetry.dispatch('page_view', undefined, newUrl);
      },
      onStaleDetected: () => {
        this.announcer.announcePolite(this.i18n.t().statusStale || 'Page content changed since last scan');
      },
    });

    // 9. Subscribe to state and i18n changes
    let wasRemediationEnabled = this.state.getSettings().remediationEnabled;
    let prevSettings = { ...this.state.getSettings() };
    this.state.subscribe(() => {
      if (this.isConnected) {
        this.updateHostDirection();
      }
      const currentSettings = this.state.getSettings();
      for (const key of Object.keys(currentSettings) as Array<keyof WidgetSettings>) {
        if (currentSettings[key] !== prevSettings[key]) {
          this.telemetry.dispatch(`command_${String(key)}`, { value: currentSettings[key] });
        }
      }
      prevSettings = { ...currentSettings };

      const isRemediationEnabled = currentSettings.remediationEnabled;
      if (isRemediationEnabled !== wasRemediationEnabled) {
        wasRemediationEnabled = isRemediationEnabled;
        if (isRemediationEnabled) {
          this.remediator.apply();
        } else {
          this.remediator.revert();
        }
      }
      this.handleStateChange();
    });

    this.i18n.subscribe((locale) => {
      this.announcer.announceLanguageChange(locale);
    });

    // 10. Event listener bindings
    this.onDocumentKeyDown = (e: KeyboardEvent) => this.handleKeyDown(e);
    this.onDocumentFocusIn = (e: FocusEvent) => this.handleFocusIn(e);

    // 11. Custom events inside Shadow Root
    this.shadow.addEventListener('raawi-close-dialog', (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail?.skipFocusRestore) {
        this.skipNextFocusRestore = true;
      }
      this.close();
    });

    this.shadow.addEventListener('raawi-announce', (e: any) => {
      if (e.detail?.message) {
        this.announcer.announcePolite(e.detail.message);
      }
    });

    this.shadow.addEventListener('raawi-start-onboarding', () => {
      this.startOnboarding();
    });

    // 12. Backdrop click dismissal
    this.backdrop.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    });
  }

  private geminiAvailableFromBackend = false;

  private applyVoiceConfig(voiceConfig?: { ttsProvider?: 'CURRENT' | 'GEMINI'; geminiAvailable?: boolean } | null): void {
    if (!voiceConfig) return;
    this.geminiAvailableFromBackend = Boolean(voiceConfig.geminiAvailable);
    if (voiceConfig.ttsProvider === 'GEMINI' && this.geminiAvailableFromBackend) {
      this.speechReader.setPreferredProvider('GEMINI');
    } else {
      this.speechReader.setPreferredProvider('CURRENT');
    }
  }

  public connectedCallback(): void {
    document.addEventListener('keydown', this.onDocumentKeyDown, true);
    document.addEventListener('focusin', this.onDocumentFocusIn, true);
    this.updateHostDirection();
    this.domObserver.start();
    if (this.readerModeManager) {
      this.readerModeManager.attachListeners();
    }
    this.telemetry.dispatch('session_start');
    this.telemetry.dispatch('page_view');
    this.apiClient
      .fetchPagePackage()
      .then((pkg) => {
        if (!pkg?.voiceConfig) {
          const base = this.apiClient.getApiUrl().replace(/\/+$/, '');
          if (base) {
            fetch(`${base}/api/widget/config`)
              .then((r) => (r.ok ? r.json() : null))
              .then((cfg) => {
                if (cfg?.voiceConfig) {
                  this.applyVoiceConfig(cfg.voiceConfig);
                }
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {
        // Graceful error fallback
      });
  }

  public disconnectedCallback(): void {
    document.removeEventListener('keydown', this.onDocumentKeyDown, true);
    document.removeEventListener('focusin', this.onDocumentFocusIn, true);
    if (this.domObserver) {
      this.domObserver.stop();
    }
    if (this.readerModeManager) {
      this.readerModeManager.destroy();
    }
    if (this.pageTracker) {
      this.pageTracker.destroy();
    }
    if (this.displayManager) {
      this.displayManager.destroy();
    }
    if (this.remediator) {
      this.remediator.destroy();
    }
    if (this.readingFocusOverlay) {
      this.readingFocusOverlay.destroy();
    }
    if (this.apiClient) {
      this.apiClient.destroy();
    }
    if (this.speechReader) {
      this.speechReader.destroy();
    }
    if (this.readingStrip) {
      this.readingStrip.destroy();
    }
    if (this.widgetSelfVoicing) {
      this.widgetSelfVoicing.detachListeners();
    }
    if (this.guidedOnboarding) {
      this.guidedOnboarding.destroy();
    }
  }

  public open(): void {
    this.state.setOpen(true);
  }

  public isOpen(): boolean {
    return this.state.getIsOpen();
  }

  public close(): void {
    if (this.speechReader) {
      this.speechReader.stop();
    }
    this.state.setOpen(false);
    if (this.readerModeManager) {
      this.readerModeManager.resetLastAnnounced();
    }
  }

  public toggle(): void {
    this.state.toggleOpen();
  }

  public setLocale(locale: Locale): void {
    this.state.setLocale(locale);
    this.i18n.setLocale(locale);
    if (this.speechReader) {
      this.speechReader.setLocale(locale);
    }
    if (this.conversationalEngine) {
      this.conversationalEngine.setLocale(locale);
    }
  }

  public getStateManager(): StateManager {
    return this.state;
  }

  public getI18nManager(): I18nManager {
    return this.i18n;
  }

  public getAnnouncer(): LiveAnnouncerComponent {
    return this.announcer;
  }

  public getDisplayManager(): DisplayManager {
    return this.displayManager;
  }

  public getApiClient(): MapApiClient {
    return this.apiClient;
  }

  public getDomRemediator(): DomRemediator {
    return this.remediator;
  }

  public getRemediator(): DomRemediator {
    return this.remediator;
  }

  public getPageTracker(): PageTracker {
    return this.pageTracker;
  }

  public getSpeechReader(): SpeechReader {
    return this.speechReader;
  }

  public getReaderModeManager(): ReaderModeManager {
    return this.readerModeManager;
  }

  public getSemanticDomObserver(): SemanticDomObserver {
    return this.domObserver;
  }

  public getReadingStrip(): ReadingStripComponent {
    return this.readingStrip;
  }

  public getTelemetry(): TelemetryDispatcher {
    return this.telemetry;
  }

  public getShadowRoot(): ShadowRoot {
    return this.shadow;
  }

  public getPanelComponent(): PanelComponent {
    return this.panel;
  }

  public getFormAssistant(): GuidedFormAssistant {
    return this.formAssistant;
  }

  public getLauncherComponent(): LauncherComponent {
    return this.launcher;
  }

  public getVoiceAssistant(): VoiceAssistantComponent {
    return this.voiceAssistant;
  }

  public getConversationalEngine(): ConversationalEngine {
    return this.conversationalEngine;
  }

  public getReadingFocusOverlay(): ReadingFocusOverlay {
    return this.readingFocusOverlay;
  }

  public getWidgetSelfVoicing(): WidgetSelfVoicing {
    return this.widgetSelfVoicing;
  }

  public getGuidedOnboarding(): GuidedOnboarding {
    return this.guidedOnboarding;
  }

  public startOnboarding(): void {
    this.guidedOnboarding.start();
  }

  public openVoiceAssistant(autoListen?: boolean): void {
    this.telemetry.dispatch('voice_enabled');
    this.voiceAssistant.open(autoListen);
  }

  /**
   * Handles desktop quick voice activation (Mission 05.3-B: Ctrl + F10)
   */
  public handleQuickVoiceTrigger(autoListen?: boolean): void {
    const t = this.i18n.t();
    const isVoiceOpen = this.voiceAssistant && this.voiceAssistant.isOpen();

    // If Voice Assistant is already open, simply refocus its primary control to avoid duplicate sessions
    if (isVoiceOpen) {
      this.voiceAssistant.focusFirstElement();
      return;
    }

    // Dismiss active Guided Form Assistant if open
    if (this.formAssistant && this.formAssistant.isOpen()) {
      this.formAssistant.close();
    }

    // Close settings panel if open to avoid modal stacking
    if (this.state.getIsOpen()) {
      this.close();
    }

    // Polite live region announcement for blind users / screen readers
    const announceMsg = t.quickVoiceActivatedAnnouncement || 'Raawi Voice Assistant activated';
    this.announcer.announcePolite(announceMsg);

    // Open Voice Assistant dialog (passing autoListen setting preference)
    const shouldAutoListen = typeof autoListen === 'boolean'
      ? autoListen
      : this.state.getSettings().quickVoiceAutoListen;

    this.telemetry.dispatch('voice_enabled');
    this.voiceAssistant.open(shouldAutoListen);
  }

  /**
   * Handles desktop quick reader / widget activation (Mission 04.2-B: Ctrl + F9)
   */
  public handleQuickReaderTrigger(): void {
    const currentMode = this.readerModeManager ? this.readerModeManager.getMode() : 'off';

    // If Reader Mode is off, directly activate Reader Mode
    if (currentMode === 'off') {
      this.readerModeManager?.setMode('reader');
      this.state.updateSetting('readerMode', 'reader');
      const announceMsg = this.state.getLocale() === 'ar'
        ? 'تم تفعيل نمط القارئ المساعد عبر الاختصار Ctrl + F9.'
        : 'Raawi Reader Mode activated via Ctrl + F9.';
      this.announcer.announcePolite(announceMsg);
      return;
    }

    // If already in Reader Mode, toggle the visual accessibility panel
    this.toggle();
  }

  private detectInitialLocale(): Locale {
    if (typeof document !== 'undefined') {
      const docLang = document.documentElement.lang?.toLowerCase() || '';
      const docDir = document.documentElement.dir?.toLowerCase() || '';
      const hostname = (typeof window !== 'undefined' ? window.location.hostname : '').toLowerCase();

      if (docDir === 'rtl' || docLang.startsWith('ar') || hostname.endsWith('.sa')) {
        return 'ar';
      }
    }
    return 'en';
  }

  private updateHostDirection(): void {
    const dir = this.state.getDirection();
    const locale = this.state.getLocale();
    this.setAttribute('dir', dir);
    this.setAttribute('lang', locale);
  }

  private handleStateChange(): void {
    const isOpen = this.state.getIsOpen();

    if (isOpen) {
      // Backdrop activation
      this.backdrop.classList.add('open');

      if (!this.wasOpen) {
        this.wasOpen = true;
        this.telemetry.dispatch('widget_open');
        this.announcer.announceOpen();

        const settings = this.state.getSettings();
        if (!settings.onboardingCompleted) {
          setTimeout(() => {
            this.startOnboarding();
          }, 80);
        } else if (settings.selfVoicingEnabled) {
          this.widgetSelfVoicing.speakIntroduction();
          setTimeout(() => {
            this.panel.focusFirstElement();
          }, 50);
        } else {
          // Initial focus handoff into modal dialog
          setTimeout(() => {
            this.panel.focusFirstElement();
          }, 50);
        }
      }
    } else {
      // Backdrop deactivation
      this.backdrop.classList.remove('open');

      if (this.wasOpen) {
        this.wasOpen = false;
        this.announcer.announceClose();

        // Focus restoration to launcher button (unless explicitly skipped for landmark navigation)
        if (this.skipNextFocusRestore) {
          this.skipNextFocusRestore = false;
        } else if (this.launcher && this.launcher.getElement() && this.launcher.getElement().isConnected) {
          this.launcher.focus();
        }
      }
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    // 0. Desktop Quick Activation Shortcut (Mission 05.3-B: Ctrl + F10)
    if (this.shortcutManager && this.shortcutManager.handleKeyDown(e)) {
      return;
    }

    const isVoiceOpen = this.voiceAssistant && this.voiceAssistant.isOpen();
    const isFormOpen = this.formAssistant && this.formAssistant.isOpen();
    const isOnboardingOpen = this.guidedOnboarding && this.guidedOnboarding.isOpen();
    const isWidgetOpen = this.state.getIsOpen();

    // 1. Escape key dismissal (prioritizes active overlay modal)
    if (e.key === 'Escape') {
      if (isOnboardingOpen) {
        e.preventDefault();
        e.stopPropagation();
        this.guidedOnboarding.close();
        return;
      }
      if (isVoiceOpen) {
        e.preventDefault();
        e.stopPropagation();
        this.voiceAssistant.close();
        return;
      }
      if (isFormOpen) {
        e.preventDefault();
        e.stopPropagation();
        this.formAssistant.close();
        return;
      }
      if (isWidgetOpen) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        return;
      }
    }

    if (!isWidgetOpen && !isFormOpen) return;

    // 2. Modal Keyboard Containment (Focus Trap) for modal panels
    // Voice Assistant is modeless (Mission 04.2-B) and does not trap Tab focus.
    if (e.key === 'Tab') {
      this.trapTabKey(e);
    }
  }

  /**
   * Bidirectional Tab key focus containment for modal panels (Panel and Form Assistant).
   * Voice Assistant is modeless and allows free navigation to host page controls.
   */
  private trapTabKey(e: KeyboardEvent): void {
    const isFormOpen = this.formAssistant && this.formAssistant.isOpen();
    const isWidgetOpen = this.state.getIsOpen();

    if (!isWidgetOpen && !isFormOpen) return;

    const focusables = isFormOpen
      ? this.formAssistant.getFocusableElements()
      : this.panel.getFocusableElements();

    if (focusables.length === 0) {
      e.preventDefault();
      if (isFormOpen) {
        this.formAssistant.focusFirstElement();
      } else {
        this.panel.focusFirstElement();
      }
      return;
    }

    const firstElement = focusables[0];
    const lastElement = focusables[focusables.length - 1];

    // Determine currently focused element within Shadow Root or activeElement
    const active = (this.shadow.activeElement || document.activeElement) as HTMLElement | null;

    if (e.shiftKey) {
      // Reverse Tab: Wrap from first to last
      if (!active || active === firstElement || !focusables.includes(active)) {
        e.preventDefault();
        lastElement.focus();
      }
    } else {
      // Forward Tab: Wrap from last to first
      if (!active || active === lastElement || !focusables.includes(active)) {
        e.preventDefault();
        firstElement.focus();
      }
    }
  }

  /**
   * Prevents focus from escaping to host page while modal panel is active.
   * Voice Assistant is modeless and allows free navigation on host webpage.
   */
  private handleFocusIn(e: FocusEvent): void {
    const isFormOpen = this.formAssistant && this.formAssistant.isOpen();
    const isWidgetOpen = this.state.getIsOpen();

    if (!isWidgetOpen && !isFormOpen) return;

    // Check if target is outside this custom element (i.e. inside host document)
    const target = e.target as HTMLElement | null;
    if (target && target !== this && !this.contains(target)) {
      // Starting reading and programmatic cursor traversal must NEVER collapse the panel or jerk focus
      const isElement = target && typeof (target as any).hasAttribute === 'function';
      if (
        this.speechReader?.isQueueActive() ||
        (isElement && target.hasAttribute('data-raawi-temp-focus')) ||
        (isElement && target.hasAttribute('data-raawi-reading-highlight'))
      ) {
        return;
      }

      if (isFormOpen) {
        this.formAssistant.focusFirstElement();
      } else {
        this.panel.focusFirstElement();
      }
    }
  }
}

export function registerRaawiWidget(registry?: CustomElementRegistry): void {
  const targetRegistry = registry || (typeof customElements !== 'undefined' ? customElements : null);
  if (targetRegistry && !targetRegistry.get(RaawiAccessibilityWidget.TAG_NAME)) {
    targetRegistry.define(RaawiAccessibilityWidget.TAG_NAME, RaawiAccessibilityWidget);
  }
}

// Auto-register custom element in current global registry
registerRaawiWidget();
