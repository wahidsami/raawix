/**
 * Mission 04.2-C Comprehensive Acceptance Suite
 * Self-Voicing Widget, Guided Onboarding & Voice-Controlled Accessibility Preferences
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { ReaderModeManager } from '../src/core/reader-mode';
import { PanelComponent } from '../src/components/panel';
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { WidgetSelfVoicing } from '../src/core/widget-self-voicing';
import { GuidedOnboarding } from '../src/components/guided-onboarding';

let RaawiAccessibilityWidget: any;

describe('Mission 04.2-C: Comprehensive Acceptance Suite', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;
  let state: StateManager;
  let i18n: I18nManager;
  let speechReader: SpeechReader;
  let spokenUtterances: any[] = [];
  let localStorageStore: Record<string, string> = {};

  beforeEach(async () => {
    localStorageStore = {};
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="ar" dir="rtl">
         <head><title>اختبار راوي إكس - المهمة 04.2-C</title></head>
         <body>
           <main id="host-content">
             <h1>العنوان الرئيسي في الصفحة</h1>
             <h2>قسم المقالات والتقارير</h2>
             <p id="p-content">هذا نص تجريبي للمحتوى المستضاف.</p>
             <button id="host-action-btn">إرسال الطلب</button>
             <input type="text" id="host-text-input" aria-label="اسم المستخدم" />
           </main>
           <div id="widget-container"></div>
         </body>
       </html>`,
      { url: 'https://example.com' }
    );

    win = dom.window;
    doc = win.document;
    (globalThis as any).window = win;
    (globalThis as any).document = doc;
    (globalThis as any).HTMLElement = win.HTMLElement;
    (globalThis as any).HTMLButtonElement = win.HTMLButtonElement;
    (globalThis as any).HTMLInputElement = win.HTMLInputElement;
    (globalThis as any).CustomEvent = win.CustomEvent;

    // Mock localStorage
    const mockStorage = {
      getItem: (key: string) => localStorageStore[key] || null,
      setItem: (key: string, value: string) => {
        localStorageStore[key] = value;
      },
      removeItem: (key: string) => {
        delete localStorageStore[key];
      },
      clear: () => {
        localStorageStore = {};
      },
    };
    Object.defineProperty(win, 'localStorage', {
      value: mockStorage,
      writable: true,
      configurable: true,
    });
    (globalThis as any).localStorage = mockStorage;

    spokenUtterances = [];

    // Mock Web Speech Synthesis
    win.SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.rate = 1.0;
      this.pitch = 1.0;
      this.lang = 'ar-SA';
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    };
    (globalThis as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    win.speechSynthesis = {
      speak: (utt: any) => {
        spokenUtterances.push(utt);
        if (utt.onstart) utt.onstart();
        setTimeout(() => {
          if (utt.onend) utt.onend();
        }, 5);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [
        { voiceURI: 'voice-naayf', name: 'Microsoft Naayf - Arabic (Saudi Arabia)', lang: 'ar-SA', default: false },
        { voiceURI: 'voice-hoda', name: 'Microsoft Hoda - Arabic (Egypt)', lang: 'ar-EG', default: false },
        { voiceURI: 'voice-david', name: 'Microsoft David - English (United States)', lang: 'en-US', default: true },
      ],
      onvoiceschanged: null,
    };
    (globalThis as any).speechSynthesis = win.speechSynthesis;

    // Mock Web Speech Recognition
    win.SpeechRecognition = function (this: any) {
      this.continuous = false;
      this.interimResults = false;
      this.lang = 'ar-SA';
      this.start = () => {};
      this.stop = () => {};
      this.abort = () => {};
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
    };
    win.webkitSpeechRecognition = win.SpeechRecognition;
    (globalThis as any).SpeechRecognition = win.SpeechRecognition;
    (globalThis as any).webkitSpeechRecognition = win.webkitSpeechRecognition;

    // Dynamically import shadow container after DOM globals are ready
    const shadowMod = await import('../src/core/shadow-container');
    RaawiAccessibilityWidget = shadowMod.RaawiAccessibilityWidget;

    // Define Custom Element if not registered
    if (!win.customElements.get('raawi-accessibility-widget')) {
      win.customElements.define('raawi-accessibility-widget', RaawiAccessibilityWidget);
    }
    (globalThis as any).customElements = win.customElements;

    state = new StateManager('ar');
    i18n = new I18nManager('ar');
    speechReader = new SpeechReader({ locale: 'ar', stateManager: state });
  });

  afterEach(() => {
    delete (globalThis as any).window;
    delete (globalThis as any).document;
    delete (globalThis as any).localStorage;
    delete (globalThis as any).HTMLElement;
    delete (globalThis as any).HTMLButtonElement;
    delete (globalThis as any).HTMLInputElement;
    delete (globalThis as any).CustomEvent;
    delete (globalThis as any).speechSynthesis;
    delete (globalThis as any).SpeechSynthesisUtterance;
    delete (globalThis as any).SpeechRecognition;
    delete (globalThis as any).webkitSpeechRecognition;
    delete (globalThis as any).customElements;
  });

  // =========================================================================
  // SCENARIO A: First Activation without Screen Reader
  // =========================================================================
  describe('Scenario A: First Activation & Control Announcements', () => {
    test('A1: Initial welcome introduction speaks on first open without activating microphone', () => {
      const widget = new RaawiAccessibilityWidget();
      doc.body.appendChild(widget);

      const stateMgr = widget.getStateManager();
      stateMgr.updateSetting('onboardingCompleted', true);
      stateMgr.updateSetting('selfVoicingEnabled', true);

      let micRequested = false;
      win.navigator.mediaDevices = {
        getUserMedia: async () => {
          micRequested = true;
          return {} as any;
        },
      };

      // Open widget (e.g. via Ctrl + F9 or launcher)
      widget.open();

      assert.strictEqual(widget.getStateManager().getIsOpen(), true);
      assert.strictEqual(micRequested, false, 'Initial widget open must NOT request microphone');

      // Check that welcome introduction was queued
      const welcome = spokenUtterances.find((u) => u.text.includes('مرحباً بك في راوي إكس'));
      assert.ok(welcome, 'Spoken welcome introduction must be delivered on first open');

      widget.remove();
    });

    test('A2: Granular focus announcements compute Name, Role, State, and Instruction', () => {
      const mockShadow = doc.createElement('div') as any;
      const selfVoicing = new WidgetSelfVoicing(speechReader, state, mockShadow);

      // 1. Tab element
      const tabEl = doc.createElement('button');
      tabEl.setAttribute('role', 'tab');
      tabEl.setAttribute('data-tab', 'reading');
      tabEl.textContent = 'القراءة';
      tabEl.setAttribute('aria-selected', 'true');
      const tabAnnounce = selfVoicing.computeElementAnnouncement(tabEl);
      assert.ok(tabAnnounce.includes('القراءة'), 'Includes tab name');
      assert.ok(tabAnnounce.includes('تبويب'), 'Includes tab role');
      assert.ok(tabAnnounce.includes('محدد'), 'Includes selected state');
      assert.ok(tabAnnounce.includes('3 من 4'), 'Includes position');
      assert.ok(tabAnnounce.includes('الأسهم'), 'Includes arrow keys instruction');

      // 2. Segmented control
      const segBtn = doc.createElement('button');
      segBtn.classList.add('raawi-segmented-btn');
      segBtn.setAttribute('data-reader-mode', 'reader');
      segBtn.textContent = 'القارئ المساعد';
      segBtn.setAttribute('aria-pressed', 'true');
      const segAnnounce = selfVoicing.computeElementAnnouncement(segBtn);
      assert.ok(segAnnounce.includes('القارئ المساعد'));
      assert.ok(segAnnounce.includes('زر خيار'));
      assert.ok(segAnnounce.includes('مفعل'));

      // 3. Stepper control
      const stepInc = doc.createElement('button');
      stepInc.id = 'raawi-btn-text-inc';
      stepInc.classList.add('raawi-stepper-btn');
      stepInc.setAttribute('aria-label', 'تكبير حجم النص');
      stepInc.textContent = '+';
      const stepAnnounce = selfVoicing.computeElementAnnouncement(stepInc);
      assert.ok(stepAnnounce.includes('تكبير حجم النص'));
      assert.ok(stepAnnounce.includes('زر ضبط القيمة'));

      // 4. Toggle switch
      const switchEl = doc.createElement('input');
      switchEl.type = 'checkbox';
      switchEl.id = 'raawi-toggle-contrast';
      switchEl.setAttribute('aria-label', 'نمط التباين العالي');
      switchEl.checked = true;
      const switchAnnounce = selfVoicing.computeElementAnnouncement(switchEl);
      assert.ok(switchAnnounce.includes('نمط التباين العالي'));
      assert.ok(switchAnnounce.includes('مفتاح تبديل'));
      assert.ok(switchAnnounce.includes('مفعل'));

      selfVoicing.detachListeners();
    });
  });

  // =========================================================================
  // SCENARIO B: Navigation Between Tabs & Roving Tabindex
  // =========================================================================
  describe('Scenario B: Tab Navigation & WAI-ARIA Tablist Pattern', () => {
    test('B1: Roving tabindex maintains tabindex=0 only on active tab', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const el = panel.getElement();

      const assistTab = el.querySelector('#raawi-tab-assist') as HTMLButtonElement;
      const visionTab = el.querySelector('#raawi-tab-vision') as HTMLButtonElement;
      const readingTab = el.querySelector('#raawi-tab-reading') as HTMLButtonElement;
      const toolsTab = el.querySelector('#raawi-tab-tools') as HTMLButtonElement;

      // Active tab initially is 'assist'
      assert.strictEqual(assistTab.getAttribute('tabindex'), '0');
      assert.strictEqual(assistTab.getAttribute('aria-selected'), 'true');
      assert.strictEqual(visionTab.getAttribute('tabindex'), '-1');
      assert.strictEqual(visionTab.getAttribute('aria-selected'), 'false');
      assert.strictEqual(readingTab.getAttribute('tabindex'), '-1');
      assert.strictEqual(toolsTab.getAttribute('tabindex'), '-1');

      // Switch to vision
      state.setActiveTab('vision');
      const updatedAssist = el.querySelector('#raawi-tab-assist') as HTMLButtonElement;
      const updatedVision = el.querySelector('#raawi-tab-vision') as HTMLButtonElement;
      assert.strictEqual(updatedAssist.getAttribute('tabindex'), '-1');
      assert.strictEqual(updatedVision.getAttribute('tabindex'), '0');
      assert.strictEqual(updatedVision.getAttribute('aria-selected'), 'true');
    });

    test('B2: Arrow keys navigate tabs with RTL/LTR directional awareness', () => {
      // In RTL: ArrowLeft advances to next tab, ArrowRight goes to previous tab
      state.setLocale('ar');
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const tabList = panel.getElement().querySelector('.raawi-tab-bar') as HTMLElement;

      assert.strictEqual(state.getActiveTab(), 'assist');

      // Dispatch ArrowLeft keydown in RTL -> should move to 'vision'
      const leftEvent = new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true });
      tabList.dispatchEvent(leftEvent);
      assert.strictEqual(state.getActiveTab(), 'vision', 'ArrowLeft in RTL must navigate to next tab');

      // Dispatch ArrowRight keydown in RTL -> should return to 'assist'
      const rightEvent = new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true });
      tabList.dispatchEvent(rightEvent);
      assert.strictEqual(state.getActiveTab(), 'assist', 'ArrowRight in RTL must navigate to previous tab');

      // Dispatch End key -> should jump to last tab 'tools'
      const endEvent = new win.KeyboardEvent('keydown', { key: 'End', bubbles: true });
      tabList.dispatchEvent(endEvent);
      assert.strictEqual(state.getActiveTab(), 'tools', 'End key must jump to last tab');

      // Dispatch Home key -> should jump to first tab 'assist'
      const homeEvent = new win.KeyboardEvent('keydown', { key: 'Home', bubbles: true });
      tabList.dispatchEvent(homeEvent);
      assert.strictEqual(state.getActiveTab(), 'assist', 'Home key must jump to first tab');
    });
  });

  // =========================================================================
  // SCENARIO C: Voice Configuration of Accessibility Settings
  // =========================================================================
  describe('Scenario C: Voice Commands for Widget & Preferences', () => {
    let voiceAssistant: VoiceAssistantComponent;
    let readerModeManager: ReaderModeManager;
    let panel: PanelComponent;

    beforeEach(() => {
      readerModeManager = new ReaderModeManager(speechReader, state);
      panel = new PanelComponent(state, i18n, undefined, undefined, speechReader, undefined, undefined, readerModeManager);
      voiceAssistant = new VoiceAssistantComponent(state, i18n, doc.createElement('div') as any, speechReader, undefined, panel);
      voiceAssistant.setReaderModeManager(readerModeManager);
    });

    test('C1: Spoken command navigates to Reading tab', () => {
      state.setActiveTab('assist');
      voiceAssistant.processVoiceCommand('افتح إعدادات القراءة');
      assert.strictEqual(state.getActiveTab(), 'reading', 'Must navigate to reading tab on Arabic command');

      voiceAssistant.processVoiceCommand('open vision tab');
      assert.strictEqual(state.getActiveTab(), 'vision', 'Must navigate to vision tab on English command');
    });

    test('C2: Spoken command adjusts speech rate and confirms audibly', () => {
      state.updateSetting('speechRate', 1.0);
      spokenUtterances = [];

      voiceAssistant.processVoiceCommand('أسرع سرعة الصوت');
      assert.strictEqual(state.getSettings().speechRate, 1.1, 'Speech rate must increase');
      assert.ok(spokenUtterances.some((u) => u.text.includes('1.1')), 'Must speak rate confirmation');

      spokenUtterances = [];
      voiceAssistant.processVoiceCommand('أبطئ سرعة الصوت');
      assert.strictEqual(state.getSettings().speechRate, 1.0, 'Speech rate must decrease');
    });

    test('C3: Spoken command activates Reader Mode', () => {
      state.updateSetting('readerMode', 'off');
      voiceAssistant.processVoiceCommand('تفعيل نمط القارئ المساعد');
      assert.strictEqual(state.getSettings().readerMode, 'reader');
      assert.strictEqual(readerModeManager.getMode(), 'reader');
    });

    test('C4: Spoken command toggles high contrast', () => {
      state.updateSetting('contrastMode', false);
      voiceAssistant.processVoiceCommand('تفعيل التباين العالي');
      assert.strictEqual(state.getSettings().contrastMode, true);

      voiceAssistant.processVoiceCommand('إيقاف التباين العالي');
      assert.strictEqual(state.getSettings().contrastMode, false);
    });
  });

  // =========================================================================
  // SCENARIO D: Preference Persistence & Restoration
  // =========================================================================
  describe('Scenario D: Saving and Restoring Preferences', () => {
    test('D1: savePreferences persists settings to localStorage', () => {
      state.updateSetting('speechRate', 1.3);
      state.updateSetting('contrastMode', true);
      state.updateSetting('selfVoicingEnabled', true);
      state.setLocale('ar');

      const saved = state.savePreferences();
      assert.strictEqual(saved, true);

      const storedRaw = localStorageStore['raawi_user_preferences'];
      assert.ok(storedRaw, 'Preferences key must exist in localStorage');

      const parsed = JSON.parse(storedRaw);
      assert.strictEqual(parsed.locale, 'ar');
      assert.strictEqual(parsed.settings.speechRate, 1.3);
      assert.strictEqual(parsed.settings.contrastMode, true);
      assert.strictEqual(parsed.settings.selfVoicingEnabled, true);
    });

    test('D2: New StateManager instance restores saved preferences', () => {
      localStorageStore['raawi_user_preferences'] = JSON.stringify({
        locale: 'en',
        settings: {
          speechRate: 1.2,
          contrastMode: true,
          selfVoicingEnabled: true,
          readerMode: 'reader',
        },
      });

      const restoredState = new StateManager('ar');
      assert.strictEqual(restoredState.getLocale(), 'en', 'Must restore saved locale');
      assert.strictEqual(restoredState.getSettings().speechRate, 1.2, 'Must restore speechRate');
      assert.strictEqual(restoredState.getSettings().contrastMode, true, 'Must restore contrastMode');
      assert.strictEqual(restoredState.getSettings().readerMode, 'reader', 'Must restore readerMode');
    });

    test('D3: Voice command "احفظ إعداداتي" triggers save and audible confirmation', () => {
      const voiceAssistant = new VoiceAssistantComponent(state, i18n, doc.createElement('div') as any, speechReader);
      spokenUtterances = [];

      voiceAssistant.processVoiceCommand('احفظ إعداداتي');
      assert.ok(localStorageStore['raawi_user_preferences'], 'Must persist to storage');
      assert.ok(spokenUtterances.some((u) => u.text.includes('حفظ') && (u.text.includes('إعداداتك') || u.text.includes('بنجاح'))), 'Must confirm save audibly');
    });

    test('D4: Voice command "ما هي إعداداتي" summarizes preferences', () => {
      const voiceAssistant = new VoiceAssistantComponent(state, i18n, doc.createElement('div') as any, speechReader);
      state.updateSetting('speechRate', 1.2);
      state.updateSetting('contrastMode', true);
      spokenUtterances = [];

      voiceAssistant.processVoiceCommand('ما هي إعداداتي');
      assert.ok(spokenUtterances.some((u) => u.text.includes('إعداداتك الحالية')));
    });
  });

  // =========================================================================
  // SCENARIO E: Combined Voice and Website Control
  // =========================================================================
  describe('Scenario E: Combined Voice and Website Control', () => {
    test('E1: Commands for website reading and widget navigation coexist cleanly', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader, undefined, undefined, readerModeManager);
      const voiceAssistant = new VoiceAssistantComponent(state, i18n, doc.createElement('div') as any, speechReader, undefined, panel);
      voiceAssistant.setReaderModeManager(readerModeManager);

      spokenUtterances = [];

      // 1. Widget Navigation
      voiceAssistant.processVoiceCommand('افتح أدوات الرؤية');
      assert.strictEqual(state.getActiveTab(), 'vision');

      // 2. Website Reading command
      voiceAssistant.processVoiceCommand('اقرأ العناوين');
      assert.ok(spokenUtterances.length > 0, 'Headings read command must execute');

      // 3. Page overview command
      voiceAssistant.processVoiceCommand('ملخص الصفحة');
      assert.ok(spokenUtterances.some((u) => u.text.includes('ملخص الصفحة') || u.text.includes('عنوان') || u.text.includes('رابط')));
    });
  });

  // =========================================================================
  // SCENARIO F: Safety and Confirmation Flow
  // =========================================================================
  describe('Scenario F: Safety & Confirmation Architecture', () => {
    test('F1: Reset settings command requires explicit confirmation before executing', () => {
      const voiceAssistant = new VoiceAssistantComponent(state, i18n, doc.createElement('div') as any, speechReader);
      state.updateSetting('speechRate', 1.5);
      state.updateSetting('contrastMode', true);
      spokenUtterances = [];

      // User says reset command
      voiceAssistant.processVoiceCommand('استرجع الإعدادات الافتراضية');

      // Settings must NOT be reset yet!
      assert.strictEqual(state.getSettings().speechRate, 1.5, 'Must not reset without confirmation');
      assert.strictEqual(state.getSettings().contrastMode, true);
      assert.ok(spokenUtterances.some((u) => u.text.includes('هل أنت متأكد')));

      // User says "لا" (cancel)
      spokenUtterances = [];
      voiceAssistant.processVoiceCommand('لا');
      assert.strictEqual(state.getSettings().speechRate, 1.5, 'Must stay unchanged after cancel');
      assert.ok(spokenUtterances.some((u) => u.text.includes('إلغاء') || u.text.includes('الغاء')), 'Must confirm cancel audibly');

      // User says reset command again, then says "نعم" (confirm)
      voiceAssistant.processVoiceCommand('استرجع الإعدادات الافتراضية');
      voiceAssistant.processVoiceCommand('نعم');
      assert.strictEqual(state.getSettings().speechRate, 1.0, 'Settings must reset to default after confirmation');
      assert.strictEqual(state.getSettings().contrastMode, false);
    });

    test('F2: Random unmatched speech is safely ignored without accidental mutations', () => {
      const voiceAssistant = new VoiceAssistantComponent(state, i18n, doc.createElement('div') as any, speechReader);
      state.updateSetting('speechRate', 1.0);
      state.updateSetting('contrastMode', false);
      spokenUtterances = [];

      voiceAssistant.processVoiceCommand('مرحبا يا صديقي الطقس لطيف اليوم بالرياض');
      assert.strictEqual(state.getSettings().speechRate, 1.0);
      assert.strictEqual(state.getSettings().contrastMode, false);
      assert.strictEqual(spokenUtterances.length, 0, 'Unmatched speech must remain silent to prevent feedback loops');
    });
  });

  // =========================================================================
  // SCENARIO G: Screen-Reader Companion Mode & Guided Onboarding
  // =========================================================================
  describe('Scenario G: Screen-Reader Companion Mode & Guided Onboarding', () => {
    test('G1: Companion Mode remains silent on host page focus changes', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      readerModeManager.attachListeners();

      // Set to companion mode
      readerModeManager.setMode('companion');
      state.updateSetting('readerMode', 'companion');
      spokenUtterances = [];

      // Focus an element in host page
      const hostBtn = doc.querySelector('#host-action-btn') as HTMLElement;
      hostBtn.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));

      assert.strictEqual(spokenUtterances.length, 0, 'Companion mode must NOT speak host-page focus changes');

      // Now switch to reader mode
      readerModeManager.setMode('reader');
      state.updateSetting('readerMode', 'reader');
      hostBtn.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));

      assert.ok(spokenUtterances.length > 0, 'Reader mode must speak host-page focus changes');
      assert.ok(spokenUtterances.some((u) => u.text.includes('إرسال الطلب')));

      readerModeManager.destroy();
    });

    test('G2: Guided Onboarding guides user and lets them choose Reader vs Companion Mode', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      let handoffCalled = false;
      const onboarding = new GuidedOnboarding(state, i18n, speechReader, readerModeManager, () => {
        handoffCalled = true;
      });

      doc.body.appendChild(onboarding.getElement());

      // Start onboarding
      onboarding.start();
      assert.strictEqual(onboarding.isOpen(), true);

      // Verify Step 1 is rendered
      const step1Text = onboarding.getElement().querySelector('.raawi-onboarding-text')?.textContent;
      assert.ok(step1Text?.includes('راوي إكس'), 'Step 1 introduces Raawi');

      // Navigate to Step 2 (Screen Reader choice)
      onboarding.nextStep();
      const card = onboarding.getElement();
      const btnOptionA = card.querySelector('#raawi-btn-choose-reader') as HTMLButtonElement;
      const btnOptionB = card.querySelector('#raawi-btn-choose-companion') as HTMLButtonElement;
      assert.ok(btnOptionA, 'Option A (Reader Mode) must exist');
      assert.ok(btnOptionB, 'Option B (Companion Mode) must exist');

      // User chooses Option A (No screen reader -> Reader Mode)
      btnOptionA.click();
      assert.strictEqual(state.getSettings().readerMode, 'reader');
      assert.strictEqual(readerModeManager.getMode(), 'reader');

      // Now on Step 3 (Shortcuts & Finish)
      const finishBtn = card.querySelector('#raawi-onboarding-finish-btn') as HTMLButtonElement;
      assert.ok(finishBtn, 'Finish button must exist on Step 3');
      finishBtn.click();

      assert.strictEqual(state.getSettings().onboardingCompleted, true);
      assert.strictEqual(onboarding.isOpen(), false);
      assert.strictEqual(handoffCalled, true);

      onboarding.destroy();
      readerModeManager.destroy();
    });
  });
});
