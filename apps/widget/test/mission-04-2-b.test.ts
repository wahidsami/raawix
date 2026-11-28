/**
 * Mission 04.2-B Comprehensive Acceptance Suite
 * Reader UX, Accessible Activation, Modeless Voice Panel & Arabic TTS Quality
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
import { LauncherComponent } from '../src/components/launcher';
import { ShortcutManager } from '../src/core/shortcut-manager';
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { PanelComponent } from '../src/components/panel';
import { GuidedFormAssistant } from '../src/components/guided-form-assistant';
import {
  prepareArabicTextForSpeech,
  normalizeArabicNumerals,
  normalizeArabicCurrencies,
  normalizePercentages,
  normalizeArabicPunctuation,
  isArabicText,
  resolveContentLanguage,
} from '../src/core/arabic-text-normalizer';
import { buildSemanticPageModel, isWidgetElement } from '../src/core/semantic-page-model';

describe('Mission 04.2-B: Comprehensive Test Suite', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;
  let state: StateManager;
  let i18n: I18nManager;
  let speechReader: SpeechReader;
  let spokenUtterances: any[] = [];

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="ar" dir="rtl">
         <head><title>اختبار راوي إكس</title></head>
         <body>
           <main id="host-content">
             <h1>العنوان الرئيسي</h1>
             <p id="p-content" lang="en">English paragraph inside Arabic document.</p>
             <button id="host-action-btn">إرسال الطلب</button>
             <input type="text" id="host-text-input" aria-label="اسم المستخدم" />
           </main>
           <div id="widget-host-container"></div>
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

    spokenUtterances = [];

    // Mock Web Speech APIs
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
        }, 10);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [
        { voiceURI: 'voice-naayf', name: 'Microsoft Naayf - Arabic (Saudi Arabia)', lang: 'ar-SA', default: false },
        { voiceURI: 'voice-david', name: 'Microsoft David - English (United States)', lang: 'en-US', default: true },
      ],
      onvoiceschanged: null,
    };
    (globalThis as any).speechSynthesis = win.speechSynthesis;

    win.SpeechRecognition = function (this: any) {
      this.continuous = true;
      this.interimResults = true;
      this.lang = 'ar-SA';
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.start = function () {
        if (this.onstart) this.onstart();
      };
      this.stop = function () {
        if (this.onend) this.onend();
      };
    };

    state = new StateManager('ar');
    i18n = new I18nManager('ar');
    speechReader = new SpeechReader({ locale: 'ar' });
  });

  afterEach(() => {
    speechReader.destroy();
  });

  // =========================================================================
  // Phase A: Reader Mode UI Layout Tests
  // =========================================================================
  describe('Phase A: Reader Mode UI Layout', () => {
    test('Reader Mode card separates titles/description header from segmented control row', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const panelEl = panel.getElement();

      const readerCard = panelEl.querySelector('.raawi-reader-mode-card');
      assert.ok(readerCard, 'Reader card must exist in Assist tab');

      const header = readerCard.querySelector('.raawi-reader-card-header');
      assert.ok(header, 'Header container must exist');

      const titles = header.querySelector('.raawi-reader-card-titles');
      assert.ok(titles, 'Titles wrap must be inside header');
      const title = titles.querySelector('.raawi-control-title');
      const desc = titles.querySelector('.raawi-control-desc');
      assert.ok(title && desc, 'Both title and description must be rendered');

      const selectorWrap = readerCard.querySelector('.raawi-reader-mode-selector-wrap');
      assert.ok(selectorWrap, 'Segmented control wrapper must occupy an independent row');

      const segmented = selectorWrap.querySelector('.raawi-reader-segmented-control');
      assert.ok(segmented, 'Segmented control must exist');
      assert.equal(segmented.getAttribute('role'), 'group');

      const buttons = segmented.querySelectorAll('button[data-reader-mode]');
      assert.equal(buttons.length, 3, 'Must have 3 options: off, reader, companion');

      // Verify accessible radio checked state
      const offBtn = segmented.querySelector('button[data-reader-mode="off"]');
      assert.ok(offBtn);
      assert.equal(offBtn.getAttribute('aria-pressed'), 'true');
    });
  });

  // =========================================================================
  // Phase B: Reader Session Lifecycle & Shadow DOM Protection
  // =========================================================================
  describe('Phase B: Reader Session Lifecycle & Shadow DOM Protection', () => {
    test('Reader Mode persists across panel open/close and announces host focus transitions', () => {
      const hostEl = doc.getElementById('widget-host-container') as HTMLElement;
      const shadowRoot = hostEl.attachShadow({ mode: 'open' });
      const widgetContainer = doc.createElement('div');
      shadowRoot.appendChild(widgetContainer);

      const readerManager = new ReaderModeManager(speechReader, state);
      readerManager.attachListeners();

      // Set to reader mode
      readerManager.setMode('reader');
      assert.equal(readerManager.getMode(), 'reader');

      // Simulate closing the widget panel (state.setOpen(false))
      state.setOpen(false);
      assert.equal(readerManager.getMode(), 'reader', 'Reader mode must remain active when panel is closed');

      // Focus host element
      const hostBtn = doc.getElementById('host-action-btn') as HTMLElement;
      hostBtn.focus();
      hostBtn.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));

      // Announcement should have been spoken
      assert.ok(spokenUtterances.length >= 1, 'Spoken announcement should occur on host focus');

      // Now set mode to off
      readerManager.setMode('off');
      const spokenCount = spokenUtterances.length;

      // Focus another host element
      const hostInput = doc.getElementById('host-text-input') as HTMLElement;
      hostInput.focus();
      hostInput.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));

      assert.equal(spokenUtterances.length, spokenCount, 'Focus must NOT be spoken when reader mode is off');

      readerManager.detachListeners();
    });

    test('isWidgetElement protects against announcing internal Shadow DOM widget controls', () => {
      const hostEl = doc.createElement('raawi-accessibility-widget');
      doc.body.appendChild(hostEl);
      const shadowRoot = hostEl.attachShadow({ mode: 'open' });
      const internalButton = doc.createElement('button');
      internalButton.id = 'internal-raawi-btn';
      shadowRoot.appendChild(internalButton);

      assert.equal(isWidgetElement(internalButton), true, 'Element in widget shadow root must be identified as widget element');
      assert.equal(isWidgetElement(hostEl), true, 'Widget host container must be identified as widget element');

      const hostBtn = doc.getElementById('host-action-btn') as HTMLElement;
      assert.equal(isWidgetElement(hostBtn), false, 'Host page button must NOT be identified as widget element');
    });
  });

  // =========================================================================
  // Phase C: Independent Accessible Widget Activation
  // =========================================================================
  describe('Phase C: Independent Accessible Widget Activation', () => {
    test('Launcher button accessible name, description and keyboard shortcut', () => {
      let voiceTriggered = false;
      const launcher = new LauncherComponent(state, i18n, () => {
        voiceTriggered = true;
      });
      const el = launcher.getElement();

      // English
      state.setLocale('en');
      i18n.setLocale('en');
      assert.equal(el.getAttribute('aria-label'), 'Raawi X. Open accessibility tools.');
      assert.ok(el.getAttribute('aria-description')?.includes('Ctrl + F9'));

      // Arabic
      state.setLocale('ar');
      i18n.setLocale('ar');
      assert.equal(el.getAttribute('aria-label'), 'راوي إكس. فتح أدوات إمكانية الوصول.');
      assert.ok(el.getAttribute('aria-description')?.includes('Ctrl + F9'));
    });

    test('ShortcutManager triggers Ctrl + F9 for reader and Ctrl + F10 for voice independently', () => {
      let readerTriggered = false;
      let voiceTriggered = false;

      const shortcutManager = new ShortcutManager(
        state,
        i18n,
        () => { voiceTriggered = true; },
        () => { readerTriggered = true; }
      );

      // Ctrl + F9 event
      const f9Event = {
        code: 'F9',
        key: 'F9',
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
        repeat: false,
        preventDefault: () => {},
        stopPropagation: () => {},
      } as unknown as KeyboardEvent;

      shortcutManager.handleKeyDown(f9Event);
      assert.equal(readerTriggered, true, 'Ctrl + F9 must trigger reader callback');
      assert.equal(voiceTriggered, false, 'Ctrl + F9 must not trigger voice callback');

      // Ctrl + F10 event
      const f10Event = {
        code: 'F10',
        key: 'F10',
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
        repeat: false,
        preventDefault: () => {},
        stopPropagation: () => {},
      } as unknown as KeyboardEvent;

      shortcutManager.handleKeyDown(f10Event);
      assert.equal(voiceTriggered, true, 'Ctrl + F10 must trigger voice callback');
    });
  });

  // =========================================================================
  // Phase D: Modeless Floating Voice Assistant Panel
  // =========================================================================
  describe('Phase D: Modeless Floating Voice Assistant Panel', () => {
    test('Voice Assistant is modeless (no aria-modal="true", role="region", no inert backdrop)', () => {
      const hostEl = doc.getElementById('widget-host-container') as HTMLElement;
      const shadowRoot = hostEl.attachShadow({ mode: 'open' });
      const voiceAssistant = new VoiceAssistantComponent(state, i18n, shadowRoot, speechReader);

      voiceAssistant.open();
      const el = voiceAssistant.getElement();

      assert.notEqual(el.getAttribute('aria-modal'), 'true', 'Must NOT have aria-modal="true"');
      assert.equal(el.getAttribute('role'), 'region', 'Must have role="region"');

      const hostMain = doc.getElementById('host-content') as HTMLElement;
      assert.equal(Boolean((hostMain as any).inert), false, 'Host main must NOT be marked inert');
      assert.equal(hostMain.hasAttribute('aria-hidden'), false, 'Host main must NOT have aria-hidden');

      voiceAssistant.close();
    });

    test('Voice Assistant minimize and expand lifecycle', () => {
      const hostEl = doc.getElementById('widget-host-container') as HTMLElement;
      const shadowRoot = hostEl.attachShadow({ mode: 'open' });
      const voiceAssistant = new VoiceAssistantComponent(state, i18n, shadowRoot, speechReader);

      voiceAssistant.open();
      const minimizeBtn = voiceAssistant.getElement().querySelector('#raawi-voice-minimize-btn') as HTMLButtonElement;
      assert.ok(minimizeBtn, 'Minimize button must exist');

      minimizeBtn.click();
      assert.equal((voiceAssistant as any).isMinimized, true, 'Voice assistant should be minimized');

      const pill = voiceAssistant.getElement().querySelector('.raawi-voice-minimized-pill') as HTMLElement;
      assert.ok(pill, 'Floating minimized pill must be rendered');

      const expandBtn = pill.querySelector('#raawi-voice-expand-btn') as HTMLButtonElement;
      assert.ok(expandBtn, 'Expand button must exist in pill');
      expandBtn.click();

      assert.equal((voiceAssistant as any).isMinimized, false, 'Voice assistant should be restored');
      voiceAssistant.close();
    });

    test('Microphone pause and resume controls', () => {
      const hostEl = doc.getElementById('widget-host-container') as HTMLElement;
      const shadowRoot = hostEl.attachShadow({ mode: 'open' });
      const voiceAssistant = new VoiceAssistantComponent(state, i18n, shadowRoot, speechReader);

      voiceAssistant.open();
      const pauseBtn = voiceAssistant.getElement().querySelector('[data-testid="raawi-voice-mic-toggle"]') as HTMLButtonElement;
      assert.ok(pauseBtn, 'Pause microphone button must exist');

      pauseBtn.click();
      assert.equal(voiceAssistant.getSessionState(), 'PAUSED');

      // Click resume
      pauseBtn.click();
      assert.notEqual(voiceAssistant.getSessionState(), 'PAUSED');

      voiceAssistant.close();
    });
  });

  // =========================================================================
  // Phase E & F: Arabic TTS Normalization, Language Hierarchy & Voice Selection
  // =========================================================================
  describe('Phase E & F: Arabic TTS Normalization & Voice Selection', () => {
    test('Arabic numerals are normalized to speech-friendly format', () => {
      assert.equal(normalizeArabicNumerals('١٢٣'), '123');
      assert.equal(normalizeArabicNumerals('العدد ٤٥٦'), 'العدد 456');
    });

    test('Currencies and percentages are normalized to Arabic spoken words', () => {
      const currencyText = normalizeArabicCurrencies('المبلغ 100 ر.س');
      assert.ok(currencyText.includes('ريال سعودي'));

      const dollarText = normalizeArabicCurrencies('السعر $50');
      assert.ok(dollarText.includes('دولار'));

      const percentText = normalizePercentages('نسبة الخصم 50% أو ٥٠٪');
      assert.ok(percentText.includes('بالمئة'));
    });

    test('Tatweel and punctuation are normalized cleanly', () => {
      const text = prepareArabicTextForSpeech('مــــرحـــبـــاً بكم! كيف حالكم؟');
      assert.ok(!text.includes('ـ'), 'Tatweel must be stripped');
      assert.ok(text.includes('مرحباً بكم'), 'Word text preserved');
    });

    test('Language hierarchy resolves element lang first, then document lang, then user preference', () => {
      const pEl = doc.getElementById('p-content') as HTMLElement;
      const res = resolveContentLanguage(pEl, 'ar');
      assert.equal(res.lang, 'en', 'Element lang="en" must override document lang');
      assert.equal(res.source, 'element');

      const h1El = doc.querySelector('h1') as HTMLElement;
      const resDoc = resolveContentLanguage(h1El, 'en');
      assert.equal(resDoc.lang, 'ar', 'Document lang="ar" must override user preference "en"');
      assert.equal(resDoc.source, 'document');
    });

    test('SpeechReader strictly refuses to fallback to English voice for Arabic utterances', () => {
      const voice = (speechReader as any).resolveVoice('ar-SA');
      assert.ok(voice, 'Should find Naayf Arabic voice');
      assert.equal(voice.lang.startsWith('ar'), true, 'Resolved voice must be Arabic');

      // If no Arabic voice exists in mock, it must return null rather than English David
      win.speechSynthesis.getVoices = () => [
        { voiceURI: 'voice-david', name: 'Microsoft David - English (United States)', lang: 'en-US', default: true },
      ];

      const noArVoice = (speechReader as any).resolveVoice('ar-SA');
      assert.equal(noArVoice, null, 'Must NOT fallback to English voice for Arabic');
    });
  });
});
