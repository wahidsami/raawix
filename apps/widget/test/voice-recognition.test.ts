import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { VoiceAssistantComponent, normalizeVoiceText } from '../src/components/voice-assistant';

describe('Mission 05.4: Voice Recognition Reliability, Live Microphone Feedback & Modal Focus Remediation', () => {
  let dom: JSDOM;
  let state: StateManager;
  let i18n: I18nManager;
  let voiceAssistant: VoiceAssistantComponent;
  let speechReader: SpeechReader;
  let spokenUtterances: Array<{ text: string; lang: string }> = [];
  let readPageCalled: boolean = false;
  let hostSibling: HTMLElement;
  let widgetHost: HTMLElement;

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
      <html lang="ar" dir="rtl">
        <head><title>Raawi X Accessibility Test</title></head>
        <body>
          <main id="host-main">
            <h1>مرحباً بكم في الموقع</h1>
            <p>محتوى الموقع الرئيسي لاختبار إمكانية الوصول والتنقل الصوتي.</p>
            <button id="host-btn">زر في الموقع</button>
            <a href="#" id="host-link">رابط تجريبي</a>
          </main>
          <div id="host-footer">
            <p>تذييل الصفحة</p>
          </div>
          <raawi-accessibility-widget id="raawi-root"></raawi-accessibility-widget>
        </body>
      </html>`,
      { url: 'https://example.com/demo' }
    );

    (globalThis as any).window = dom.window;
    (globalThis as any).document = dom.window.document;
    (globalThis as any).HTMLElement = dom.window.HTMLElement;
    (globalThis as any).navigator = dom.window.navigator;
    (globalThis as any).CustomEvent = dom.window.CustomEvent;

    spokenUtterances = [];
    readPageCalled = false;

    // Mock Web Speech Synthesis
    (dom.window as any).SpeechSynthesisUtterance = class {
      public text: string;
      public lang: string = 'ar-SA';
      public rate: number = 1.0;
      public pitch: number = 1.0;
      public onstart: (() => void) | null = null;
      public onend: (() => void) | null = null;
      public onerror: ((e: any) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    };

    (dom.window as any).speechSynthesis = {
      speaking: false,
      paused: false,
      cancel: () => {},
      speak: (utt: any) => {
        spokenUtterances.push({ text: utt.text, lang: utt.lang });
        setTimeout(() => {
          if (utt.onend) utt.onend();
        }, 10);
      },
      getVoices: () => [],
    };

    // Mock Web Speech Recognition
    (dom.window as any).SpeechRecognition = class {
      public continuous: boolean = false;
      public interimResults: boolean = true;
      public lang: string = 'ar-SA';
      public maxAlternatives: number = 3;
      public onstart: (() => void) | null = null;
      public onaudiostart: (() => void) | null = null;
      public onsoundstart: (() => void) | null = null;
      public onspeechstart: (() => void) | null = null;
      public onspeechend: (() => void) | null = null;
      public onresult: ((e: any) => void) | null = null;
      public onnomatch: (() => void) | null = null;
      public onerror: ((e: any) => void) | null = null;
      public onend: (() => void) | null = null;

      public start(): void {
        if (this.onstart) this.onstart();
      }
      public stop(): void {
        if (this.onend) this.onend();
      }
      public abort(): void {
        if (this.onend) this.onend();
      }
    };

    // Mock MediaDevices & AudioContext for Audio Meter
    (dom.window.navigator as any).mediaDevices = {
      getUserMedia: async (constraints: any) => {
        return {
          getTracks: () => [
            {
              stop: () => {},
            },
          ],
        };
      },
    };

    (dom.window as any).AudioContext = class {
      public createMediaStreamSource(stream: any) {
        return { connect: (target: any) => {} };
      }
      public createAnalyser() {
        return {
          fftSize: 64,
          frequencyBinCount: 32,
          getByteFrequencyData: (arr: Uint8Array) => {
            arr.fill(40);
          },
        };
      }
      public close() {
        return Promise.resolve();
      }
    };

    widgetHost = dom.window.document.getElementById('raawi-root') as HTMLElement;
    hostSibling = dom.window.document.getElementById('host-main') as HTMLElement;
    const shadowRoot = widgetHost.attachShadow({ mode: 'open' });

    state = new StateManager({ initialLocale: 'ar' });
    i18n = new I18nManager('ar');
    speechReader = new SpeechReader(state, i18n);

    // Track read() invocation
    speechReader.read = () => {
      readPageCalled = true;
      return { success: true, count: 1 };
    };

    voiceAssistant = new VoiceAssistantComponent(
      state,
      i18n,
      shadowRoot,
      speechReader
    );

    shadowRoot.appendChild(voiceAssistant.getElement());
  });

  afterEach(() => {
    if (voiceAssistant) {
      voiceAssistant.close();
    }
  });

  test('1. Symmetrical Arabic Normalization strips diacritics, tatweel, and normalizes letters symmetrically', () => {
    // 1. Tashkeel / diacritics stripping
    assert.equal(normalizeVoiceText('اقْرَأْ الصَّفْحَةَ'), 'اقرا الصفحه');
    assert.equal(normalizeVoiceText('قِرَاءَةُ الصَّفْحَةِ'), 'قراه الصفحه');

    // 2. Tatweel / kashida stripping
    assert.equal(normalizeVoiceText('اقــــرأ الـــصـفـحـة'), 'اقرا الصفحه');

    // 3. Hamza & Alef variants (أ, إ, آ, ٱ, ء)
    assert.equal(normalizeVoiceText('أحمد إبراهيم آمن ٱسم'), 'احمد ابراهيم امن اسم');

    // 4. Taa marbuta (ة -> ه) and Alef maksura (ى -> ي)
    assert.equal(normalizeVoiceText('قراءة هادفة إلى الصفحة الأولى'), 'قراه هادفه الي الصفحه الاولي');

    // 5. Punctuation removal
    assert.equal(normalizeVoiceText('اقرأ الصفحة، الآن! هل يمكنك؟'), 'اقرا الصفحه الان هل يمكنك');

    // 6. English casing and whitespace collapse
    assert.equal(normalizeVoiceText('  Read   This   PAGE!  '), 'read this page');
  });

  test('2. Symmetrical matching executes "اقرأ الصفحة" command cleanly and calls speechReader.read() without collision', (t, done) => {
    voiceAssistant.open();

    // Verify initial spoken greeting was sent
    assert.equal(spokenUtterances.length >= 1, true);

    // Speak command in varied Arabic spellings (with tashkeel, with hamza, with taa marbuta)
    voiceAssistant.processVoiceCommand('اقْرَأْ الصَّفْحَةَ');

    // Voice assistant should set response and close modal to expose page
    assert.equal(voiceAssistant.isOpen(), false);

    // Spoken confirmation should announce reading
    const lastSpoken = spokenUtterances[spokenUtterances.length - 1];
    assert.match(lastSpoken.text, /قراءة|Reading/i);

    // Once confirmation ends, speechReader.read() must have been called
    setTimeout(() => {
      assert.equal(readPageCalled, true, 'speechReader.read() must be called after confirmation');
      done();
    }, 50);
  });

  test('3. Symmetrical matching executes English "read this page" command cleanly', (t, done) => {
    state.setLocale('en');
    i18n.setLocale('en');
    voiceAssistant.open();

    voiceAssistant.processVoiceCommand('Read This Page Please');
    assert.equal(voiceAssistant.isOpen(), false);

    setTimeout(() => {
      assert.equal(readPageCalled, true);
      done();
    }, 50);
  });

  test('4. Full SpeechRecognition lifecycle transitions update UI in-place without destroying DOM elements', () => {
    voiceAssistant.open();

    const startBtnBefore = voiceAssistant.getElement().querySelector('#raawi-voice-start-btn');
    const badgeBefore = voiceAssistant.getElement().querySelector('#raawi-voice-status-badge');
    assert.ok(startBtnBefore, 'Start button exists');
    assert.ok(badgeBefore, 'Status badge exists');

    // Start listening
    voiceAssistant.startListening();
    assert.equal(voiceAssistant.getStatus(), 'listening');

    // Verify button and badge DOM references are preserved (NOT wiped by innerHTML)
    const startBtnAfter = voiceAssistant.getElement().querySelector('#raawi-voice-start-btn');
    const badgeAfter = voiceAssistant.getElement().querySelector('#raawi-voice-status-badge');
    assert.strictEqual(startBtnBefore, startBtnAfter, 'DOM element identity preserved during status change');
    assert.strictEqual(badgeBefore, badgeAfter, 'DOM badge identity preserved during status change');

    // Verify listening badge styling and button pulse class
    assert.equal(badgeAfter?.className.includes('raawi-badge-danger'), true);
    assert.equal(startBtnAfter?.className.includes('raawi-mic-pulsing'), true);
    assert.equal(startBtnAfter?.getAttribute('aria-pressed'), 'true');

    // Stop listening
    voiceAssistant.stopListening();
    assert.equal(voiceAssistant.getStatus(), 'waiting');
    assert.equal(startBtnAfter?.className.includes('raawi-mic-pulsing'), false);
    assert.equal(startBtnAfter?.getAttribute('aria-pressed'), 'false');
  });

  test('5. Real-time interim speech transcripts display live in #raawi-voice-transcript-container', () => {
    voiceAssistant.open();
    voiceAssistant.startListening();

    const recognition = (voiceAssistant as any).speechRecognition;
    assert.ok(recognition, 'SpeechRecognition instance created');

    // Simulate interim speech results
    recognition.onresult({
      resultIndex: 0,
      results: [
        {
          0: { transcript: 'اقرأ' },
          isFinal: false,
          length: 1,
        },
      ],
    });

    const interimEl = voiceAssistant.getElement().querySelector('.raawi-voice-interim');
    assert.ok(interimEl, 'Interim transcript element is rendered');
    assert.match(interimEl.textContent || '', /اقرأ/);

    const initialTextSize = state.getSettings().textSize;

    // Simulate final speech results
    recognition.onresult({
      resultIndex: 0,
      results: [
        {
          0: { transcript: 'تكبير الخط' },
          isFinal: true,
          length: 1,
        },
      ],
    });

    // Command executed
    assert.equal(state.getSettings().textSize > initialTextSize, true);
  });

  test('6. Modal background isolation sets inert and aria-hidden on host elements and restores them on close', () => {
    assert.equal(hostSibling.hasAttribute('inert'), false);
    assert.equal(hostSibling.getAttribute('aria-hidden'), null);

    // Open modal
    voiceAssistant.open();
    assert.equal((hostSibling as any).inert, true, 'Host sibling must receive inert=true');
    assert.equal(hostSibling.getAttribute('aria-hidden'), 'true', 'Host sibling must receive aria-hidden=true');

    // Close modal
    voiceAssistant.close();
    assert.equal((hostSibling as any).inert, false, 'Host sibling inert must be restored to false');
    assert.equal(hostSibling.getAttribute('aria-hidden'), null, 'Host sibling aria-hidden must be removed');
  });

  test('7. Keyboard focus containment traps Tab and Shift+Tab within modal focusables', () => {
    voiceAssistant.open();
    const focusables = voiceAssistant.getFocusableElements();
    assert.equal(focusables.length >= 4, true, 'Must have at least close-x, start, stop, exit buttons');

    const firstEl = focusables[0];
    const lastEl = focusables[focusables.length - 1];

    let lastFocused: HTMLElement | null = null;
    firstEl.focus = () => { lastFocused = firstEl; };
    lastEl.focus = () => { lastFocused = lastEl; };

    // Shift + Tab on first element should wrap to last element
    const shiftTabEvent = new dom.window.KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    (voiceAssistant as any).handleDialogKeyDown(shiftTabEvent);
    assert.strictEqual(lastFocused, lastEl, 'Shift+Tab should wrap to last focusable');

    // Tab on last element should wrap to first element
    // Mock active element as lastEl via Object.defineProperty
    Object.defineProperty((voiceAssistant as any).shadow, 'activeElement', {
      get: () => lastEl,
      configurable: true,
    });
    const tabEvent = new dom.window.KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: false,
      bubbles: true,
      cancelable: true,
    });
    (voiceAssistant as any).handleDialogKeyDown(tabEvent);
    assert.strictEqual(lastFocused, firstEl, 'Tab should wrap to first focusable');

    // Escape key dismisses modal
    const escapeEvent = new dom.window.KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    (voiceAssistant as any).handleDialogKeyDown(escapeEvent);
    assert.equal(voiceAssistant.isOpen(), false, 'Escape key should close modal');
  });

  test('8. Real-time microphone audio meter elements exist and reset smoothly', () => {
    voiceAssistant.open();

    const meterBar = voiceAssistant.getElement().querySelector('#raawi-mic-meter-bar');
    const meterFill = voiceAssistant.getElement().querySelector<HTMLElement>('#raawi-mic-meter-fill');

    assert.ok(meterBar, 'Microphone meter bar exists');
    assert.ok(meterFill, 'Microphone meter fill exists');
    assert.equal(meterFill.style.width, '0%');
    assert.equal(meterFill.getAttribute('aria-valuenow'), '0');

    // Start listening activates audio meter
    voiceAssistant.startListening();

    // Close releases all hardware resources and resets meter fill
    voiceAssistant.close();
    assert.equal(meterFill.style.width, '0%');
    assert.equal((voiceAssistant as any).mediaStream, null, 'Media stream must be null after close');
    assert.equal((voiceAssistant as any).audioContext, null, 'AudioContext must be closed and null after close');
  });
});
