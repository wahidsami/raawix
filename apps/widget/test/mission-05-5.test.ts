/**
 * Mission 05.5 Acceptance Test Suite:
 * Blind User Experience, Semantic Page Browsing & Push-to-Talk Voice Assistant
 * 
 * Verifies:
 * - Workstream A: Semantic Page Browsing (cards, paragraphs, headings, lists, tables)
 * - Navigation shortcuts: Down/Up Arrow, N/P, H/Shift+H, K, D, R (repeat segment), Escape
 * - Form input isolation & Companion mode isolation
 * - Workstream B & C: Push-to-Talk Walkie-Talkie Assistant (Mic OFF by default, hold to talk, release to send, cancellations)
 * - Workstream D: Unified 4-step Accessible Onboarding (Zero AI cost local practice)
 * - Workstream E: Shortcut consolidation & conflict prevention
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');
import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { ReaderModeManager } from '../src/core/reader-mode';
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { GuidedOnboarding } from '../src/components/guided-onboarding';
import { PanelComponent } from '../src/components/panel';
import { ConversationalEngine } from '../src/core/conversational-engine';

describe('Mission 05.5: Blind User Experience & Push-to-Talk Voice Assistant', () => {
  let dom: JSDOM;
  let doc: Document;
  let win: any;
  let state: StateManager;
  let i18n: I18nManager;
  let speechReader: SpeechReader;
  let spokenUtterances: string[] = [];

  beforeEach(() => {
    spokenUtterances = [];
    dom = new JSDOM(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><title>منصة خدمات راوي التجريبية</title></head>
<body>
  <header>
    <h1>بوابة الخدمات الإلكترونية</h1>
    <nav aria-label="الرئيسية">
      <a href="/home" id="link-home">الرئيسية</a>
      <a href="/services" id="link-services">الخدمات</a>
      <a href="/contact" id="link-contact">اتصل بنا</a>
    </nav>
  </header>
  <main id="main-content">
    <h2>الخدمات المتاحة</h2>
    <p id="p-intro">نقدم باقة متكاملة من الخدمات الرقمية لتسهيل إجراءاتكم الحكومية والخاصة بكل يسر وسهولة.</p>
    
    <!-- Service Cards built from div/span elements -->
    <div class="service-cards-container" id="cards-container">
      <div class="service-card" id="card-1" tabindex="0">
        <h3 class="card-title">خدمة تجديد الإقامة</h3>
        <p class="card-desc">تتيح هذه الخدمة تجديد إقامة المقيمين آلياً عبر المنصة الموحدة دون الحاجة لزيارة الفرع.</p>
        <button type="button" class="card-action" id="btn-card-1">بدء الخدمة الآن</button>
      </div>
      <div class="service-card" id="card-2" tabindex="0">
        <h3 class="card-title">خدمة الاستعلام عن المخالفات</h3>
        <p class="card-desc">استعرض كافة المخالفات المرورية المسجلة مع تفاصيل السداد وطرق الاعتراض النظامية.</p>
        <a href="/violations" class="card-action" id="link-card-2">استعلام الآن</a>
      </div>
      <div class="service-card" id="card-3" tabindex="0">
        <h3 class="card-title">خدمة تصريح السفر الاستثنائي</h3>
        <p class="card-desc">إصدار تصاريح السفر الرسمية للفئات المعتمدة وفق الأنظمة واللوائح المعتمدة.</p>
        <button type="button" class="card-action" id="btn-card-3">تقديم الطلب</button>
      </div>
    </div>

    <!-- Application Form -->
    <section id="form-section">
      <h2>نموذج التسجيل السريع</h2>
      <form id="app-form">
        <label for="input-name">الاسم الكامل:</label>
        <input type="text" id="input-name" name="fullName" value="" />
        <label for="input-notes">الملاحظات:</label>
        <textarea id="input-notes" name="notes"></textarea>
      </form>
    </section>
  </main>
  <footer>
    <p>جميع الحقوق محفوظة لمنصة راوي 2026</p>
  </footer>
  <div id="raawi-widget-container"></div>
</body>
</html>`, {
      url: 'https://raawi-demo.example.com/services',
      runScripts: 'outside-only',
    });

    doc = dom.window.document;
    win = dom.window;

    // Mock Web Speech APIs
    win.speechSynthesis = {
      speak: (utterance: any) => {
        spokenUtterances.push(utterance.text);
        if (utterance.onstart) utterance.onstart();
        setTimeout(() => {
          if (utterance.onend) utterance.onend();
        }, 10);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [
        { name: 'Microsoft Naayf - Arabic (Saudi Arabia)', lang: 'ar-SA', default: true },
        { name: 'Microsoft David - English (United States)', lang: 'en-US', default: false },
      ],
      speaking: false,
      paused: false,
      pending: false,
    };

    win.SpeechSynthesisUtterance = class {
      text: string;
      lang: string = 'ar-SA';
      rate: number = 1.0;
      pitch: number = 1.0;
      onend: any = null;
      onstart: any = null;
      onerror: any = null;
      constructor(text: string) {
        this.text = text;
      }
    };

    win.webkitSpeechRecognition = class {
      continuous: boolean = false;
      interimResults: boolean = true;
      lang: string = 'ar-SA';
      onstart: any = null;
      onend: any = null;
      onerror: any = null;
      onresult: any = null;
      start() {
        if (this.onstart) this.onstart();
      }
      stop() {
        if (this.onend) this.onend();
      }
      abort() {
        if (this.onend) this.onend();
      }
    };
    win.SpeechRecognition = win.webkitSpeechRecognition;

    (globalThis as any).window = win;
    (globalThis as any).document = doc;
    (globalThis as any).HTMLElement = win.HTMLElement;
    (globalThis as any).customElements = win.customElements;

    state = new StateManager({
      locale: 'ar',
      direction: 'rtl',
      readerMode: 'off',
      onboardingCompleted: true,
    });
    i18n = new I18nManager(state);
    speechReader = new SpeechReader(state, i18n);
  });

  afterEach(() => {
    delete (globalThis as any).window;
    delete (globalThis as any).document;
  });

  // =========================================================================
  // WORKSTREAM A: Semantic Page Browsing & Accessible Controls
  // =========================================================================
  describe('Workstream A: Semantic Page Browsing', () => {
    test('A1: Start Reading Page sets reader mode and speaks navigation guidance', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      assert.strictEqual(readerModeManager.isBrowsing(), false);

      readerModeManager.startPageBrowsing(true);
      assert.strictEqual(readerModeManager.isBrowsing(), true);
      assert.strictEqual(readerModeManager.getMode(), 'reader');

      // Verify spoken instruction
      assert.ok(spokenUtterances.length > 0, 'Guidance must be spoken');
      assert.ok(
        spokenUtterances.some((u) => u.includes('بدء قراءة محتوى الصفحة') || u.includes('الأسهم')),
        'Must speak Arabic browsing guidance'
      );
    });

    test('A2: Down Arrow and Up Arrow navigate through unified semantic segments (cards and paragraphs)', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      readerModeManager.startPageBrowsing(true);
      spokenUtterances = [];

      // Navigate with Down Arrow
      const eventDown = new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true });
      doc.dispatchEvent(eventDown);

      assert.ok(spokenUtterances.length > 0, 'ArrowDown must speak the next segment');
      const firstSpoken = spokenUtterances[spokenUtterances.length - 1];
      assert.ok(firstSpoken.length > 0, 'Must have spoken segment text');

      // Navigate to next segment with 'n' key
      const eventN = new win.KeyboardEvent('keydown', { key: 'n', bubbles: true });
      doc.dispatchEvent(eventN);
      assert.ok(spokenUtterances.length >= 2, "'n' key must speak the subsequent segment");

      // Navigate backwards with Up Arrow
      const eventUp = new win.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true });
      doc.dispatchEvent(eventUp);
      assert.ok(spokenUtterances.length >= 3, 'ArrowUp must speak previous segment');

      // Repeat current segment with 'r' key (must NOT toggle reader mode)
      const prevMode = readerModeManager.getMode();
      const countBeforeR = spokenUtterances.length;
      const eventR = new win.KeyboardEvent('keydown', { key: 'r', bubbles: true });
      doc.dispatchEvent(eventR);

      assert.strictEqual(readerModeManager.getMode(), prevMode, "'r' key must NOT change reading mode");
      assert.strictEqual(spokenUtterances.length, countBeforeR + 1, "'r' key must repeat the current segment");
    });

    test('A3: H and K keys jump to headings and links directly', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      readerModeManager.startPageBrowsing(true);
      spokenUtterances = [];

      // Press 'h' to jump to heading
      const eventH = new win.KeyboardEvent('keydown', { key: 'h', bubbles: true });
      doc.dispatchEvent(eventH);
      assert.ok(spokenUtterances.length > 0, "'h' key must announce heading");

      // Press 'k' to jump to link
      const eventK = new win.KeyboardEvent('keydown', { key: 'k', bubbles: true });
      doc.dispatchEvent(eventK);
      assert.ok(spokenUtterances.length >= 2, "'k' key must announce link");
    });

    test('A4: Escape key exits active page browsing mode', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      readerModeManager.startPageBrowsing(true);
      assert.strictEqual(readerModeManager.isBrowsing(), true);

      // Press Escape
      const eventEsc = new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
      doc.dispatchEvent(eventEsc);

      assert.strictEqual(readerModeManager.isBrowsing(), false, 'Escape key must exit browsing');
      assert.ok(
        spokenUtterances.some((u) => u.includes('إيقاف') || u.includes('توقف')),
        'Must speak exit confirmation'
      );
    });

    test('A5: Form input isolation — typing inside text inputs never triggers browsing shortcuts', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      readerModeManager.startPageBrowsing(true);

      const nameInput = doc.getElementById('input-name') as HTMLInputElement;
      nameInput.focus();
      spokenUtterances = [];

      // Press ArrowDown inside input
      const eventDown = new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true });
      nameInput.dispatchEvent(eventDown);

      // Press 'n' inside input
      const eventN = new win.KeyboardEvent('keydown', { key: 'n', bubbles: true });
      nameInput.dispatchEvent(eventN);

      // Press 'h' inside input
      const eventH = new win.KeyboardEvent('keydown', { key: 'h', bubbles: true });
      nameInput.dispatchEvent(eventH);

      assert.strictEqual(spokenUtterances.length, 0, 'No browsing announcements may occur while typing in form inputs');
    });

    test('A6: Companion mode isolation — ReaderModeManager remains completely silent when in companion mode', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      readerModeManager.setMode('companion');
      spokenUtterances = [];

      // Dispatch ArrowDown
      const eventDown = new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true });
      doc.dispatchEvent(eventDown);

      assert.strictEqual(spokenUtterances.length, 0, 'Companion mode must not intercept arrows or speak');
      assert.strictEqual(readerModeManager.isBrowsing(), false);
    });

    test('A7: Panel explicit reading card controls start, pause, resume, and stop browsing', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      const panel = new PanelComponent(
        state,
        i18n,
        undefined,
        undefined,
        speechReader,
        undefined,
        undefined,
        readerModeManager
      );

      const panelEl = panel.getElement();
      doc.body.appendChild(panelEl);

      // Verify the card and buttons exist in DOM
      const card = panelEl.querySelector('#raawi-page-reading-card');
      assert.ok(card, '#raawi-page-reading-card must exist in reading tab');

      const btnStart = panelEl.querySelector('#raawi-btn-start-reading') as HTMLButtonElement;
      const btnPause = panelEl.querySelector('#raawi-btn-pause-reading') as HTMLButtonElement;
      const btnResume = panelEl.querySelector('#raawi-btn-resume-reading') as HTMLButtonElement;
      const btnStop = panelEl.querySelector('#raawi-btn-stop-reading') as HTMLButtonElement;

      assert.ok(btnStart, '#raawi-btn-start-reading must exist');
      assert.ok(btnPause, '#raawi-btn-pause-reading must exist');
      assert.ok(btnResume, '#raawi-btn-resume-reading must exist');
      assert.ok(btnStop, '#raawi-btn-stop-reading must exist');

      // Click Start Reading: must start browsing and close panel dialog
      state.setOpen(true);
      btnStart.click();

      assert.strictEqual(readerModeManager.isBrowsing(), true);
      assert.strictEqual(state.getIsOpen(), false, 'Panel dialog must close to return focus to page');

      // Click Pause
      btnPause.click();
      assert.strictEqual(speechReader.isPaused(), true);

      // Click Resume
      btnResume.click();
      assert.strictEqual(speechReader.isPaused(), false);

      // Click Stop
      btnStop.click();
      assert.strictEqual(readerModeManager.isBrowsing(), false);

      panelEl.remove();
    });
  });

  // =========================================================================
  // WORKSTREAM B & C: Push-to-Talk Walkie-Talkie Voice Assistant
  // =========================================================================
  describe('Workstream B & C: Push-to-Talk Voice Assistant', () => {
    let voiceAssistant: VoiceAssistantComponent;
    let shadowContainer: HTMLElement;

    beforeEach(() => {
      shadowContainer = doc.createElement('div');
      const shadow = shadowContainer.attachShadow({ mode: 'open' });
      voiceAssistant = new VoiceAssistantComponent(state, i18n, shadow, speechReader);
      shadow.appendChild(voiceAssistant.getElement());
      doc.body.appendChild(shadowContainer);
    });

    afterEach(() => {
      voiceAssistant.destroy();
      shadowContainer.remove();
    });

    test('B1: Mic is strictly OFF by default when opening Voice Assistant', async () => {
      spokenUtterances = [];
      voiceAssistant.open();

      assert.strictEqual(voiceAssistant.isOpen(), true);
      assert.strictEqual((voiceAssistant as any).isRecognitionActive, false, 'Microphone must be strictly OFF');

      // Spoken greeting must provide Push-to-Talk instructions
      assert.ok(spokenUtterances.length > 0, 'Must speak greeting on open');
      assert.ok(
        spokenUtterances.some((u) => u.includes('راوي جاهز') || u.includes('اضغط باستمرار')),
        'Greeting must advise user to press and hold to talk'
      );

      // Once greeting finishes, session transitions to IDLE (ready)
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.strictEqual(voiceAssistant.getSessionState(), 'IDLE');
      assert.strictEqual(voiceAssistant.getStatus(), 'ready');
    });

    test('B2: Prominent Walkie-Talkie Talk button exists and has accessible status pill', async () => {
      voiceAssistant.open();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const el = voiceAssistant.getElement();

      const talkBtn = el.querySelector('#raawi-voice-talk-btn') as HTMLButtonElement;
      assert.ok(talkBtn, '#raawi-voice-talk-btn must exist prominently');
      assert.ok(talkBtn.getAttribute('aria-label')?.includes('اضغط باستمرار'), 'Must have descriptive aria-label');

      // Status pill must display Ready state
      const statusPill = el.querySelector('#raawi-voice-status-badge');
      assert.ok(statusPill, '#raawi-voice-status-badge must exist');
      assert.ok(statusPill.textContent?.includes('جاهز') || statusPill.textContent?.includes('Ready'));

      // Technical diagnostic badge (#raawi-vad-badge) must be hidden from view
      const vadBadge = el.querySelector('#raawi-vad-badge') as HTMLElement;
      assert.ok(vadBadge, '#raawi-vad-badge present in DOM for test query stability');
      assert.strictEqual(vadBadge.style.display, 'none', 'Technical VAD badge must be hidden');
    });

    test('B3: Push-to-Talk lifecycle: Hold Talk activates LISTENING, Release transitions to PROCESSING_COMMAND', () => {
      voiceAssistant.open();

      // Hold Talk button (pointerdown / Space / handleTalkStart)
      voiceAssistant.handleTalkStart();
      assert.strictEqual(voiceAssistant.getSessionState(), 'LISTENING');
      assert.strictEqual(voiceAssistant.getStatus(), 'listening');

      // Status pill updates to Listening
      const el = voiceAssistant.getElement();
      const statusPill = el.querySelector('#raawi-voice-status-badge');
      assert.ok(statusPill?.textContent?.includes('أستمع') || statusPill?.textContent?.includes('يستمع') || statusPill?.textContent?.includes('Listening'));

      // Release Talk button (pointerup / Space up / handleTalkEnd)
      voiceAssistant.handleTalkEnd();
      assert.strictEqual(voiceAssistant.getSessionState(), 'PROCESSING_COMMAND');
      assert.strictEqual(voiceAssistant.getStatus(), 'recognizing');
    });

    test('B4: Safety cancellations: Window blur or Escape cancel talk and return mic to OFF', () => {
      voiceAssistant.open();
      voiceAssistant.handleTalkStart();
      assert.strictEqual(voiceAssistant.getSessionState(), 'LISTENING');

      // Cancel talk via blur/cancel
      voiceAssistant.handleTalkCancel();
      assert.strictEqual(voiceAssistant.getSessionState(), 'IDLE');
      assert.strictEqual(voiceAssistant.getStatus(), 'ready');
    });

    test('B5: Conversational intelligence routing: answers question and returns to IDLE with mic OFF', async () => {
      const convEngine = new ConversationalEngine(state, i18n, speechReader);
      voiceAssistant.setConversationalEngine(convEngine);
      voiceAssistant.open();

      spokenUtterances = [];

      // Submit query via subordinate text form
      const textInput = voiceAssistant.getElement().querySelector('#raawi-voice-text-input') as HTMLInputElement;
      const textForm = voiceAssistant.getElement().querySelector('#raawi-voice-text-form') as HTMLFormElement;

      textInput.value = 'أين خدمة تجديد الإقامة؟';
      const submitEvt = new win.Event('submit', { bubbles: true, cancelable: true });
      textForm.dispatchEvent(submitEvt);

      // Wait for engine processing and response TTS
      await new Promise((resolve) => setTimeout(resolve, 80));

      assert.ok(spokenUtterances.length > 0, 'Must have spoken conversational answer');
      // After speech synthesis finishes, session returns to IDLE (mic remains OFF)
      voiceAssistant.resumeRecognitionAfterTTS();
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.strictEqual(voiceAssistant.getSessionState(), 'IDLE');
      assert.strictEqual(voiceAssistant.getStatus(), 'ready');
    });
  });

  // =========================================================================
  // WORKSTREAM D: Unified 4-Step Accessible Onboarding
  // =========================================================================
  describe('Workstream D: Unified 4-Step Accessible Onboarding', () => {
    test('D1: Tour has 4 progressive steps with local zero-cost practice button', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      let completed = false;
      const onboarding = new GuidedOnboarding(state, i18n, speechReader, readerModeManager, () => {
        completed = true;
      });

      doc.body.appendChild(onboarding.getElement());
      onboarding.start();

      assert.strictEqual(onboarding.isOpen(), true);

      // Step 1: Welcome & Overview
      const card = onboarding.getElement();
      assert.ok(card.textContent?.includes('الخطوة 1 من 4') || card.textContent?.includes('Step 1 of 4'));
      assert.ok(card.querySelector('.raawi-onboarding-text')?.textContent?.includes('راوي إكس'));

      // Advance to Step 2: Screen Reader Setup
      onboarding.nextStep();
      assert.ok(card.textContent?.includes('الخطوة 2 من 4') || card.textContent?.includes('Step 2 of 4'));
      const btnOptA = card.querySelector('#raawi-btn-choose-reader') as HTMLButtonElement;
      assert.ok(btnOptA, 'Option A must exist');

      // Click Option A -> Advances to Step 3
      btnOptA.click();
      assert.strictEqual(state.getSettings().readerMode, 'reader');
      assert.ok(card.textContent?.includes('الخطوة 3 من 4') || card.textContent?.includes('Step 3 of 4'));

      // Step 3: Walkie-Talkie Practice Button
      const practiceBtn = card.querySelector('#raawi-onboarding-practice-talk-btn') as HTMLButtonElement;
      assert.ok(practiceBtn, 'Step 3 must feature interactive Push-to-Talk practice button');

      spokenUtterances = [];
      practiceBtn.click();
      assert.ok(
        spokenUtterances.some((u) => u.includes('تم التدريب بنجاح') || u.includes('Practice successful')),
        'Practice button must provide instant local auditory confirmation'
      );

      // Advance to Step 4: Conversational Web Intelligence
      onboarding.nextStep();
      assert.ok(card.textContent?.includes('الخطوة 4 من 4') || card.textContent?.includes('Step 4 of 4'));
      assert.ok(card.textContent?.includes('الأسئلة') || card.textContent?.includes('Conversational'));

      // Finish button on Step 4 completes the tour
      const finishBtn = card.querySelector('#raawi-onboarding-finish-btn') as HTMLButtonElement;
      assert.ok(finishBtn, 'Finish button must exist on Step 4');
      finishBtn.click();

      assert.strictEqual(state.getSettings().onboardingCompleted, true);
      assert.strictEqual(onboarding.isOpen(), false);
      assert.strictEqual(completed, true);

      onboarding.destroy();
      readerModeManager.destroy();
    });
  });

  // =========================================================================
  // WORKSTREAM E: Authoritative Shortcut Consolidation
  // =========================================================================
  describe('Workstream E: Authoritative Shortcuts', () => {
    test('E1: Reader mode shortcuts do not conflict with widget or voice activation', () => {
      const readerModeManager = new ReaderModeManager(speechReader, state);
      readerModeManager.startPageBrowsing(true);

      // Ctrl + F9 must be reserved for widget toggle
      const evtF9 = new win.KeyboardEvent('keydown', { key: 'F9', ctrlKey: true, bubbles: true });
      doc.dispatchEvent(evtF9);
      // ReaderModeManager must not crash or intercept Ctrl+F9 as a reading letter
      assert.strictEqual(readerModeManager.isBrowsing(), true);

      // 'r' key must repeat reading segment, NOT toggle reader mode off
      const evtR = new win.KeyboardEvent('keydown', { key: 'r', bubbles: true });
      doc.dispatchEvent(evtR);
      assert.strictEqual(readerModeManager.isBrowsing(), true, "'r' must repeat segment");

      readerModeManager.destroy();
    });
  });
});
