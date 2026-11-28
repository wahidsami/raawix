/**
 * Mission 04.2-D Acceptance Test Suite
 * Semantic Browse Mode & Intelligent Content Navigation (RAAWI-04.2-D-SEMANTIC-BROWSE)
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { buildSemanticPageModel, isWidgetElement, type SemanticPageModel } from '../src/core/semantic-page-model';
import { NavigationCoordinator } from '../src/core/navigation-coordinator';
import { SpeechReader } from '../src/core/speech-reader';
import { ReaderModeManager } from '../src/core/reader-mode';
import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { SemanticDomObserver } from '../src/core/dom-observer';

describe('Mission 04.2-D: Semantic Browse Mode & Intelligent Content Navigation', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;
  let state: StateManager;
  let i18n: I18nManager;
  let speechReader: SpeechReader;
  let readerMode: ReaderModeManager;
  let spokenTexts: string[] = [];
  let localStorageStore: Record<string, string> = {};

  const setupTestEnvironment = (html: string, options: { url?: string; locale?: 'ar' | 'en' } = {}) => {
    localStorageStore = {};
    dom = new JSDOM(html, { url: options.url || 'https://example.com' });
    win = dom.window;
    doc = win.document;

    (globalThis as any).window = win;
    (globalThis as any).document = doc;
    (globalThis as any).HTMLElement = win.HTMLElement;
    (globalThis as any).HTMLButtonElement = win.HTMLButtonElement;
    (globalThis as any).HTMLInputElement = win.HTMLInputElement;
    (globalThis as any).HTMLSelectElement = win.HTMLSelectElement;
    (globalThis as any).HTMLTextAreaElement = win.HTMLTextAreaElement;
    (globalThis as any).CustomEvent = win.CustomEvent;
    (globalThis as any).Event = win.Event;
    (globalThis as any).KeyboardEvent = win.KeyboardEvent;
    (globalThis as any).FocusEvent = win.FocusEvent;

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

    spokenTexts = [];

    win.SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.rate = 1.0;
      this.pitch = 1.0;
      this.lang = options.locale === 'en' ? 'en-US' : 'ar-SA';
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    };
    (globalThis as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    win.speechSynthesis = {
      speak: (utt: any) => {
        spokenTexts.push(utt.text);
        if (utt.onstart) utt.onstart();
        setTimeout(() => {
          if (utt.onend) utt.onend();
        }, 2);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [
        { voiceURI: 'voice-ar', name: 'Arabic Voice', lang: 'ar-SA', default: false },
        { voiceURI: 'voice-en', name: 'English Voice', lang: 'en-US', default: true },
      ],
      onvoiceschanged: null,
    };
    (globalThis as any).speechSynthesis = win.speechSynthesis;

    win.SpeechRecognition = function (this: any) {
      this.continuous = false;
      this.interimResults = false;
      this.lang = options.locale === 'en' ? 'en-US' : 'ar-SA';
      this.start = () => {};
      this.stop = () => {};
      this.abort = () => {};
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
    };
    win.webkitSpeechRecognition = win.SpeechRecognition;

    state = new StateManager({ initialLocale: options.locale || 'ar' });
    i18n = new I18nManager({ state });
    const model = buildSemanticPageModel(doc);
    speechReader = new SpeechReader({ locale: options.locale || 'ar', model });
    readerMode = new ReaderModeManager(speechReader, state);
  };

  afterEach(() => {
    readerMode?.destroy();
    speechReader?.stop();
  });

  // =========================================================================
  // Test Suite A: Generic Service-Card Fixture (div/span without p tags)
  // =========================================================================
  describe('A. Generic Service-Card Fixture', () => {
    const cardHtml = `<!DOCTYPE html>
      <html lang="en" dir="ltr">
        <head><title>Service Cards Test</title></head>
        <body>
          <main>
            <h1>Our Services</h1>
            <div class="services-container">
              <div class="service-card" id="card-1">
                <div class="card-title">Cloud Infrastructure</div>
                <div class="card-desc">High performance scalable cloud servers.</div>
                <button class="card-btn">Deploy Now</button>
              </div>
              <div class="service-card" id="card-2">
                <div class="card-title">Cybersecurity Suite</div>
                <div class="card-desc">Enterprise grade zero trust security monitoring.</div>
                <button class="card-btn">Get Protected</button>
              </div>
              <div class="service-card" id="card-3">
                <div class="card-title">AI Automation</div>
                <div class="card-desc">Intelligent autonomous workflow orchestration.</div>
                <button class="card-btn">Start Trial</button>
              </div>
            </div>
          </main>
        </body>
      </html>`;

    beforeEach(() => {
      setupTestEnvironment(cardHtml, { locale: 'en' });
    });

    test('1. Discovers 3 cards and sets role to "card"', () => {
      const model = speechReader.getSemanticModel();
      assert.ok(model.cards, 'Cards list should exist on model');
      assert.strictEqual(model.cards.length, 3, 'Should discover exactly 3 cards');
      assert.strictEqual(model.stats.cardsCount, 3, 'Stats should record 3 cards');

      const cardSegments = model.readingSegments.filter((s) => s.role === 'card');
      assert.strictEqual(cardSegments.length, 3, 'Should generate 3 card reading segments');
    });

    test('2. Card 1 announcement preserves Title, Description, and Action Button relationship', () => {
      const model = speechReader.getSemanticModel();
      const firstCard = model.readingSegments.find((s) => s.role === 'card');
      assert.ok(firstCard, 'First card segment must exist');
      assert.strictEqual(firstCard.cardData?.title, 'Cloud Infrastructure');
      assert.strictEqual(firstCard.cardData?.description, 'High performance scalable cloud servers.');
      assert.strictEqual(firstCard.cardData?.actionText, 'Deploy Now');
      assert.strictEqual(firstCard.cardData?.index, 1);
      assert.strictEqual(firstCard.cardData?.total, 3);

      assert.ok(
        firstCard.spokenText.en.includes('Card 1 of 3: Cloud Infrastructure'),
        `Expected spokenText to include card prefix and title, got: ${firstCard.spokenText.en}`
      );
      assert.ok(
        firstCard.spokenText.en.includes('Action: Deploy Now'),
        `Expected spokenText to include action, got: ${firstCard.spokenText.en}`
      );
    });

    test('3. Deduplication: Inner elements are not duplicated as standalone disjoint segments', () => {
      const model = speechReader.getSemanticModel();
      // Ensure "Cloud Infrastructure" is not emitted again as a heading or paragraph
      const duplicates = model.readingSegments.filter(
        (s) => s.text === 'Cloud Infrastructure' && s.role !== 'card'
      );
      assert.strictEqual(duplicates.length, 0, 'Card title must not be duplicated as separate segment');

      const descDuplicates = model.readingSegments.filter(
        (s) => s.text === 'High performance scalable cloud servers.' && s.role !== 'card'
      );
      assert.strictEqual(descDuplicates.length, 0, 'Card description must not be duplicated as separate segment');

      const btnDuplicates = model.readingSegments.filter(
        (s) => s.text === 'Deploy Now' && s.role !== 'card'
      );
      assert.strictEqual(btnDuplicates.length, 0, 'Card button must not be duplicated as standalone button segment');
    });

    test('4. Sequential navigation: nextContent() traverses cards in order without repeating', () => {
      spokenTexts = [];
      readerMode.setMode('reader');
      spokenTexts = [];

      // Navigate to first content segment
      readerMode.nextContent();
      // First is H1 "Our Services"
      assert.ok(spokenTexts.length > 0);

      // Next content -> Card 1
      spokenTexts = [];
      readerMode.nextContent();
      assert.ok(spokenTexts[0].includes('Card 1 of 3'));
      assert.ok(spokenTexts[0].includes('Cloud Infrastructure'));

      // Next content -> Card 2
      spokenTexts = [];
      readerMode.nextContent();
      assert.ok(spokenTexts[0].includes('Card 2 of 3'));
      assert.ok(spokenTexts[0].includes('Cybersecurity Suite'));

      // Next content -> Card 3
      spokenTexts = [];
      readerMode.nextContent();
      assert.ok(spokenTexts[0].includes('Card 3 of 3'));
      assert.ok(spokenTexts[0].includes('AI Automation'));
    });

    test('5. Backward navigation: prevContent() returns to previous cards', () => {
      readerMode.setMode('reader');
      // Advance to Card 3
      readerMode.nextContent(); // H1
      readerMode.nextContent(); // Card 1
      readerMode.nextContent(); // Card 2
      readerMode.nextContent(); // Card 3

      spokenTexts = [];
      readerMode.prevContent();
      assert.ok(spokenTexts[0].includes('Card 2 of 3'));
      assert.ok(spokenTexts[0].includes('Cybersecurity Suite'));

      spokenTexts = [];
      readerMode.prevContent();
      assert.ok(spokenTexts[0].includes('Card 1 of 3'));
      assert.ok(spokenTexts[0].includes('Cloud Infrastructure'));
    });

    test('6. repeatCurrent() repeats the active content item', () => {
      readerMode.setMode('reader');
      readerMode.nextContent(); // H1
      readerMode.nextContent(); // Card 1

      spokenTexts = [];
      readerMode.repeatCurrent();
      assert.ok(spokenTexts.length > 0);
      assert.ok(spokenTexts[0].includes('Cloud Infrastructure'));
    });

    test('7. readCurrentCard() announces the full meaningful content of the card', () => {
      readerMode.setMode('reader');
      readerMode.nextContent(); // H1
      readerMode.nextContent(); // Card 1

      spokenTexts = [];
      readerMode.readCurrentCard();
      assert.ok(spokenTexts.length > 0);
      assert.ok(spokenTexts[0].includes('Card 1 of 3'));
      assert.ok(spokenTexts[0].includes('High performance scalable cloud servers.'));
      assert.ok(spokenTexts[0].includes('Action: Deploy Now'));
    });

    test('8. readDescription() announces only the description part of the card', () => {
      readerMode.setMode('reader');
      readerMode.nextContent(); // H1
      readerMode.nextContent(); // Card 1

      spokenTexts = [];
      readerMode.readDescription();
      assert.ok(spokenTexts.length > 0);
      assert.ok(
        spokenTexts[0].includes('High performance scalable cloud servers.'),
        `Expected card description, got: ${spokenTexts[0]}`
      );
    });
  });

  // =========================================================================
  // Test Suite B: Good Website Regression
  // =========================================================================
  describe('B. Good Website Regression', () => {
    const goodHtml = `<!DOCTYPE html>
      <html lang="en" dir="ltr">
        <head><title>Good DOM Test</title></head>
        <body>
          <header role="banner"><nav role="navigation"><a href="#main">Skip</a><a href="/home">Home</a></nav></header>
          <main id="main" role="main">
            <h1>National Digital Portal</h1>
            <h2>Available Services</h2>
            <p>Welcome to our accessible online portal.</p>
            <ul>
              <li>Licensing</li>
              <li>Permits</li>
            </ul>
            <table>
              <caption>Service Fees</caption>
              <tr><th>Service</th><th>Fee</th></tr>
              <tr><td>Permit</td><td>$50</td></tr>
            </table>
            <button id="submit-btn">Submit Application</button>
          </main>
          <footer role="contentinfo"><p>Copyright 2026</p></footer>
        </body>
      </html>`;

    beforeEach(() => {
      setupTestEnvironment(goodHtml, { locale: 'en' });
    });

    test('Preserves native semantics: landmarks, headings, tables, lists, links, buttons', () => {
      const model = speechReader.getSemanticModel();
      assert.ok(model.headings.length >= 2, 'Headings preserved');
      assert.ok(model.landmarks.length >= 3, 'Landmarks preserved');
      assert.ok(model.links.length >= 2, 'Links preserved');
      assert.ok(model.buttons.length >= 1, 'Buttons preserved');
      assert.ok(model.tables.length >= 1, 'Tables preserved');
      assert.ok(model.lists.length >= 1, 'Lists preserved');
    });

    test('Heading navigation moves across headings without skipping', () => {
      readerMode.setMode('reader');
      spokenTexts = [];

      readerMode.nextHeading();
      assert.ok(spokenTexts[0].includes('National Digital Portal'));

      spokenTexts = [];
      readerMode.nextHeading();
      assert.ok(spokenTexts[0].includes('Available Services'));
    });

    test('Link navigation navigates links in order', () => {
      readerMode.setMode('reader');
      spokenTexts = [];

      readerMode.nextLink();
      assert.ok(spokenTexts[0].includes('Skip') || spokenTexts[0].includes('Home'));
    });
  });

  // =========================================================================
  // Test Suite C: Bad Website Regression
  // =========================================================================
  describe('C. Bad Website Regression', () => {
    const badHtml = `<!DOCTYPE html>
      <html lang="ar" dir="rtl">
        <head><title>Bad DOM Test</title></head>
        <body>
          <div class="site-header">
            <div class="fake-h1">البوابة الرقمية غير المهيأة</div>
          </div>
          <div class="content-wrapper">
            <div class="generic-notice">تنبيه هام للمستخدمين بخصوص التحديث الجديد.</div>
            <img src="banner.jpg" id="bad-img" data-raawi-remediated-alt="true" alt="صورة الشعار الوطني" />
            <input type="text" id="unlabeled-input" data-raawi-remediated-label="true" aria-label="رقم الهوية" />
          </div>
        </body>
      </html>`;

    beforeEach(() => {
      setupTestEnvironment(badHtml, { locale: 'ar' });
    });

    test('Meaningful generic content in div and span is discoverable as paragraph', () => {
      const model = speechReader.getSemanticModel();
      const noticeSeg = model.readingSegments.find((s) =>
        s.text.includes('تنبيه هام للمستخدمين')
      );
      assert.ok(noticeSeg, 'Generic div notice should be captured in reading segments');
    });

    test('Preserves remediated accessible name and alt attributes', () => {
      const model = speechReader.getSemanticModel();
      const imgSeg = model.readingSegments.find((s) => s.role === 'image');
      assert.ok(imgSeg, 'Image segment must exist');
      assert.ok(imgSeg.text.includes('صورة الشعار الوطني'));

      const inputCtrl = model.formControls.find((c) => c.element?.id === 'unlabeled-input');
      assert.ok(inputCtrl, 'Remediated input must exist in formControls');
      assert.strictEqual(inputCtrl.name, 'رقم الهوية');
    });
  });

  // =========================================================================
  // Test Suite D: Keyboard Safety & Isolation
  // =========================================================================
  describe('D. Keyboard Safety & Form Isolation', () => {
    const formHtml = `<!DOCTYPE html>
      <html lang="en">
        <body>
          <form id="test-form">
            <input type="text" id="name-input" value="" />
            <textarea id="comment-area"></textarea>
            <select id="country-select"><option value="sa">Saudi Arabia</option></select>
            <div id="editable-div" contenteditable="true">Editable content</div>
          </form>
          <div class="card" id="card-sample">
            <div class="card-title">Sample Card</div>
            <div class="card-desc">Card description here.</div>
          </div>
        </body>
      </html>`;

    beforeEach(() => {
      setupTestEnvironment(formHtml, { locale: 'en' });
      readerMode.setMode('reader');
    });

    test('Does NOT intercept ArrowDown or N when focused in input', () => {
      const input = doc.getElementById('name-input') as HTMLInputElement;
      input.focus();

      const eventDown = new win.KeyboardEvent('keydown', {
        key: 'ArrowDown',
        code: 'ArrowDown',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(eventDown, 'target', { value: input });
      doc.dispatchEvent(eventDown);

      assert.strictEqual(eventDown.defaultPrevented, false, 'ArrowDown must NOT be prevented in INPUT');

      const eventN = new win.KeyboardEvent('keydown', {
        key: 'n',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(eventN, 'target', { value: input });
      doc.dispatchEvent(eventN);

      assert.strictEqual(eventN.defaultPrevented, false, 'Key N must NOT be prevented in INPUT');
    });

    test('Does NOT intercept keys in textarea or select', () => {
      const textarea = doc.getElementById('comment-area') as HTMLTextAreaElement;
      textarea.focus();

      const eventH = new win.KeyboardEvent('keydown', {
        key: 'h',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(eventH, 'target', { value: textarea });
      doc.dispatchEvent(eventH);

      assert.strictEqual(eventH.defaultPrevented, false, 'Key H must NOT be prevented in TEXTAREA');
    });

    test('Does NOT intercept keys in contenteditable element', () => {
      const editable = doc.getElementById('editable-div') as HTMLElement;
      editable.focus();

      const eventR = new win.KeyboardEvent('keydown', {
        key: 'r',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(eventR, 'target', { value: editable });
      doc.dispatchEvent(eventR);

      assert.strictEqual(eventR.defaultPrevented, false, 'Key R must NOT be prevented in contenteditable');
    });

    test('Intercepts keys when focus is on non-input host body in Reader Mode', () => {
      const eventDown = new win.KeyboardEvent('keydown', {
        key: 'ArrowDown',
        code: 'ArrowDown',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(eventDown, 'target', { value: doc.body });
      doc.dispatchEvent(eventDown);

      assert.strictEqual(eventDown.defaultPrevented, true, 'ArrowDown must be intercepted in Reader Mode on host page');
    });
  });

  // =========================================================================
  // Test Suite E: Reader vs Companion Mode Isolation
  // =========================================================================
  describe('E. Reader vs Companion Mode Isolation', () => {
    const pageHtml = `<!DOCTYPE html>
      <html><body><h1>Heading</h1><button id="btn">Click</button></body></html>`;

    beforeEach(() => {
      setupTestEnvironment(pageHtml, { locale: 'en' });
    });

    test('Companion Mode does NOT intercept keyboard navigation', () => {
      readerMode.setMode('companion');

      const eventDown = new win.KeyboardEvent('keydown', {
        key: 'ArrowDown',
        code: 'ArrowDown',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(eventDown, 'target', { value: doc.body });
      doc.dispatchEvent(eventDown);

      assert.strictEqual(eventDown.defaultPrevented, false, 'Companion Mode must NOT intercept keys');
    });

    test('Reader Mode OFF does NOT intercept keyboard navigation', () => {
      readerMode.setMode('off');

      const eventDown = new win.KeyboardEvent('keydown', {
        key: 'ArrowDown',
        code: 'ArrowDown',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(eventDown, 'target', { value: doc.body });
      doc.dispatchEvent(eventDown);

      assert.strictEqual(eventDown.defaultPrevented, false, 'Reader Mode OFF must NOT intercept keys');
    });

    test('Widget Shadow DOM is not indexed as host page content', () => {
      const widgetEl = doc.createElement('raawi-accessibility-widget');
      widgetEl.innerHTML = '<div class="card"><div class="card-title">Widget Card</div><div class="card-desc">Internal</div></div>';
      doc.body.appendChild(widgetEl);

      const model = buildSemanticPageModel(doc);
      const widgetSegments = model.readingSegments.filter((s) => s.text.includes('Widget Card'));
      assert.strictEqual(widgetSegments.length, 0, 'Widget internal elements must never be in host page model');
    });
  });

  // =========================================================================
  // Test Suite F: Spoken Voice Commands Regression
  // =========================================================================
  describe('F. Spoken Voice Commands Regression', () => {
    let voiceAssistant: VoiceAssistantComponent;
    const voiceHtml = `<!DOCTYPE html>
      <html lang="ar" dir="rtl">
        <body>
          <div class="service-card">
            <div class="title">استشارات الأعمال</div>
            <div class="desc">نقدم استشارات استراتيجية متقدمة.</div>
            <button>طلب استشارة</button>
          </div>
          <div id="voice-container"></div>
        </body>
      </html>`;

    beforeEach(() => {
      setupTestEnvironment(voiceHtml, { locale: 'ar' });
      const hostContainer = doc.getElementById('voice-container')!;
      const shadow = hostContainer.attachShadow({ mode: 'open' });
      voiceAssistant = new VoiceAssistantComponent(
        state,
        i18n,
        shadow,
        speechReader,
        undefined,
        undefined,
        readerMode
      );
    });

    afterEach(() => {
      voiceAssistant.destroy();
    });

    test('Next content command "انتقل إلى المحتوى التالي" navigates via ReaderModeManager', () => {
      readerMode.setMode('reader');
      let called = false;
      readerMode.nextContent = () => {
        called = true;
      };

      voiceAssistant.processVoiceCommand('انتقل إلى المحتوى التالي');
      assert.strictEqual(called, true, 'Next content voice command must invoke readerMode.nextContent()');
    });

    test('Previous content command "ارجع للمحتوى السابق" navigates via ReaderModeManager', () => {
      readerMode.setMode('reader');
      let called = false;
      readerMode.prevContent = () => {
        called = true;
      };

      voiceAssistant.processVoiceCommand('ارجع للمحتوى السابق');
      assert.strictEqual(called, true, 'Previous content voice command must invoke readerMode.prevContent()');
    });

    test('Read current card command "اقرأ البطاقة الحالية" invokes readerMode.readCurrentCard()', () => {
      readerMode.setMode('reader');
      let called = false;
      readerMode.readCurrentCard = () => {
        called = true;
      };

      voiceAssistant.processVoiceCommand('اقرأ البطاقة الحالية');
      assert.strictEqual(called, true, 'Read card voice command must invoke readerMode.readCurrentCard()');
    });

    test('Read description command "اقرأ الوصف" invokes readerMode.readDescription()', () => {
      readerMode.setMode('reader');
      let called = false;
      readerMode.readDescription = () => {
        called = true;
      };

      voiceAssistant.processVoiceCommand('اقرأ الوصف');
      assert.strictEqual(called, true, 'Read description command must invoke readerMode.readDescription()');
    });
  });

  // =========================================================================
  // Test Suite G: RTL and LTR Localization
  // =========================================================================
  describe('G. RTL and LTR Localization', () => {
    test('Arabic card formatting includes Arabic labels', () => {
      const arHtml = `<!DOCTYPE html><html lang="ar" dir="rtl"><body>
        <div class="service-card">
          <div class="title">تطوير الويب</div>
          <div class="desc">بناء مواقع سريعة ومتجاوبة.</div>
          <button>تفاصيل</button>
        </div>
      </body></html>`;
      setupTestEnvironment(arHtml, { locale: 'ar' });
      const model = speechReader.getSemanticModel();
      const card = model.readingSegments.find((s) => s.role === 'card');
      assert.ok(card, 'Card segment must exist');
      assert.ok(card.spokenText.ar.includes('بطاقة: تطوير الويب'));
      assert.ok(card.spokenText.ar.includes('زر: تفاصيل'));
    });

    test('English card formatting includes English labels', () => {
      const enHtml = `<!DOCTYPE html><html lang="en" dir="ltr"><body>
        <div class="service-card">
          <div class="title">Web Development</div>
          <div class="desc">Building responsive applications.</div>
          <button>Details</button>
        </div>
      </body></html>`;
      setupTestEnvironment(enHtml, { locale: 'en' });
      const model = speechReader.getSemanticModel();
      const card = model.readingSegments.find((s) => s.role === 'card');
      assert.ok(card, 'Card segment must exist');
      assert.ok(card.spokenText.en.includes('Card: Web Development'));
      assert.ok(card.spokenText.en.includes('Action: Details'));
    });
  });

  // =========================================================================
  // Test Suite H: Dynamic DOM & Observer Integration
  // =========================================================================
  describe('H. Dynamic DOM & Observer Integration', () => {
    const dynHtml = `<!DOCTYPE html><html><body><div id="container"><div class="card"><div class="title">Card 1</div><div class="desc">Desc 1</div></div></div></body></html>`;

    beforeEach(() => {
      setupTestEnvironment(dynHtml, { locale: 'en' });
    });

    test('SemanticDomObserver updates model dynamically when new card is added', (t, done) => {
      const observer = new SemanticDomObserver(speechReader);
      observer.start(doc.body);

      const newCard = doc.createElement('div');
      newCard.className = 'card';
      newCard.innerHTML = '<div class="title">Dynamic Card 2</div><div class="desc">Desc 2</div><button>Action</button>';
      doc.getElementById('container')!.appendChild(newCard);

      // Force immediate rebuild to verify observer synchronization
      observer.triggerImmediateRebuild();

      const model = speechReader.getSemanticModel();
      const dynamicSeg = model.readingSegments.find((s) => s.text.includes('Dynamic Card 2'));
      assert.ok(dynamicSeg, 'Newly added dynamic card must be discovered in updated model');
      assert.strictEqual(dynamicSeg.role, 'card');

      observer.stop();
      done();
    });
  });
});
