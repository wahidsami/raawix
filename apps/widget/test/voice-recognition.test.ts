import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { VoiceAssistantComponent, normalizeVoiceText } from '../src/components/voice-assistant';

describe('Mission 05.4-A: Continuous Hands-Free Voice Assistant — Remove Push-to-Talk Dependency', () => {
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
            <h2>خدمات الموقع</h2>
            <p>محتوى الموقع الرئيسي لاختبار إمكانية الوصول والتنقل الصوتي.</p>
            <button id="host-btn">زر في الموقع</button>
            <a href="/service1" id="host-link1">الخدمة الأولى</a>
            <a href="/service2" id="host-link2">الخدمة الثانية</a>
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
      cancel: () => {
        this.speaking = false;
      },
      speak: (utt: any) => {
        spokenUtterances.push({ text: utt.text, lang: utt.lang });
        setTimeout(() => {
          if (utt.onend) utt.onend();
        }, 10);
      },
      getVoices: () => [],
    };

    // Mock Web Speech Recognition (with continuous support)
    (dom.window as any).SpeechRecognition = class {
      public continuous: boolean = true;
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

  test('2. Hands-Free: Activation automatically starts recognition without requiring Start Listening button click', () => {
    voiceAssistant.open();
    assert.equal(voiceAssistant.isOpen(), true);

    // Immediately in initializing or greeting & listening state
    assert.ok(
      voiceAssistant.getSessionState() === 'INITIALIZING' ||
      voiceAssistant.getSessionState() === 'GREETING_AND_LISTENING' ||
      voiceAssistant.getSessionState() === 'LISTENING'
    );

    // Recognition instance is automatically instantiated
    const recognition = (voiceAssistant as any).speechRecognition;
    assert.ok(recognition, 'SpeechRecognition must automatically be initialized upon open()');
    assert.equal(recognition.continuous, true, 'Continuous listening must be enabled');
    assert.equal(recognition.interimResults, true, 'Interim results must be enabled');
  });

  test('3. Continuous page reading: "اقرأ الصفحة" keeps voice assistant session alive and active for interruptions', (t, done) => {
    voiceAssistant.open();

    // Verify initial spoken greeting was sent
    assert.equal(spokenUtterances.length >= 1, true);

    // Speak command in varied Arabic spellings (with tashkeel, with hamza, with taa marbuta)
    voiceAssistant.processVoiceCommand('اقْرَأْ الصَّفْحَةَ');

    // Hands-Free Guarantee: The Voice Assistant session remains ALIVE while page is being read!
    assert.equal(voiceAssistant.isOpen(), true, 'Voice Assistant must remain open during page reading');
    assert.equal(voiceAssistant.getSessionState(), 'READING_PAGE');

    // Spoken confirmation should announce reading
    const lastSpoken = spokenUtterances[spokenUtterances.length - 1];
    assert.match(lastSpoken.text, /قراءة|Reading/i);

    // Once confirmation completes, speechReader.read() must commence smoothly
    setTimeout(() => {
      assert.equal(readPageCalled, true, 'speechReader.read() must be called after confirmation');
      assert.equal(voiceAssistant.isOpen(), true, 'Session remains open');

      // Now simulate user interrupting during page reading: "أوقف القراءة"
      let stopCalled = false;
      speechReader.stop = () => {
        stopCalled = true;
        return { success: true };
      };

      voiceAssistant.processVoiceCommand('أوقف القراءة');
      assert.equal(stopCalled, true, 'Speaking "أوقف القراءة" must interrupt and stop page reading');
      assert.equal(voiceAssistant.isOpen(), true, 'Session remains open after stopping reading');
      assert.equal(voiceAssistant.getSessionState(), 'LISTENING', 'State must return to LISTENING');
      done();
    }, 50);
  });

  test('4. Hands-Free Barge-In: User speech during greeting immediately interrupts welcome TTS', () => {
    voiceAssistant.open();
    assert.equal(voiceAssistant.getSessionState(), 'GREETING_AND_LISTENING');

    let ttsStopped = false;
    speechReader.stop = () => {
      ttsStopped = true;
      return { success: true };
    };

    // User speaks before greeting ends
    const recognition = (voiceAssistant as any).speechRecognition;
    assert.ok(recognition);

    // Speech start event triggered
    recognition.onspeechstart();

    assert.equal(ttsStopped, true, 'Barge-in speech must immediately cancel ongoing TTS output');
    assert.equal(voiceAssistant.getSessionState(), 'SPEECH_DETECTED');
  });

  test('5. Self-Echo Filtering: Assistant synthesized text is not misinterpreted as user command', () => {
    voiceAssistant.open();
    (voiceAssistant as any).activeTTSUtterance = normalizeVoiceText('مرحباً أنا راوي مساعدك لإمكانية الوصول');
    (voiceAssistant as any).isSpeakingTTS = true;

    const initialTextSize = state.getSettings().textSize;
    const recognition = (voiceAssistant as any).speechRecognition;

    // Simulate recognition picking up speaker sound of the greeting itself
    recognition.onresult({
      resultIndex: 0,
      results: [
        {
          0: { transcript: 'أنا راوي مساعدك' },
          isFinal: true,
          length: 1,
        },
      ],
    });

    // Transcript should be discarded as self-echo, no command executed
    assert.equal(state.getSettings().textSize, initialTextSize);

    // But if user speaks a valid command like "كبر الخط", it must execute even during speech
    recognition.onresult({
      resultIndex: 0,
      results: [
        {
          0: { transcript: 'كبر الخط' },
          isFinal: true,
          length: 1,
        },
      ],
    });

    assert.equal(state.getSettings().textSize > initialTextSize, true, 'Intentional command must execute');
  });

  test('6. Extended voice commands: "اقرأ العناوين", "اقرأ الروابط", "كرر الكلام", "ما هي الخيارات المتاحة"', () => {
    voiceAssistant.open();

    // 1. Read Headings
    voiceAssistant.processVoiceCommand('اقرأ العناوين');
    const lastSpoken = spokenUtterances[spokenUtterances.length - 1];
    assert.match(lastSpoken.text, /مرحباً بكم في الموقع/);

    // 2. Read Links
    voiceAssistant.processVoiceCommand('اقرأ الروابط');
    const linksSpoken = spokenUtterances[spokenUtterances.length - 1];
    assert.match(linksSpoken.text, /الخدمة الأولى/);

    // 3. What options are available
    voiceAssistant.processVoiceCommand('ما هي الخيارات المتاحة');
    const optionsSpoken = spokenUtterances[spokenUtterances.length - 1];
    assert.match(optionsSpoken.text, /الأوامر المتاحة/);
  });

  test('7. Secondary Pause/Resume toggle pauses recognition and releases hardware resources', () => {
    voiceAssistant.open();

    const toggleBtn = voiceAssistant.getElement().querySelector<HTMLButtonElement>('#raawi-voice-start-btn');
    assert.ok(toggleBtn, 'Toggle button exists');

    // Click to pause
    toggleBtn.click();
    assert.equal(voiceAssistant.getSessionState(), 'PAUSED');
    assert.equal(voiceAssistant.getStatus(), 'paused');
    assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false');

    // Paused notice is rendered
    const pausedNotice = voiceAssistant.getElement().querySelector('#raawi-voice-paused-notice');
    assert.match(pausedNotice?.textContent || '', /متوقف مؤقتاً/);

    // Click to resume
    toggleBtn.click();
    assert.ok(
      voiceAssistant.getSessionState() === 'INITIALIZING' ||
      voiceAssistant.getSessionState() === 'LISTENING'
    );
  });

  test('8. Unexpected recognition disconnect triggers bounded recovery backoff without endless loops', () => {
    voiceAssistant.open();
    (voiceAssistant as any).setSessionState('LISTENING');

    const recognition = (voiceAssistant as any).speechRecognition;
    assert.ok(recognition);

    // Simulate unexpected disconnection
    recognition.onend();
    assert.equal(voiceAssistant.getSessionState(), 'RECOVERING_RECOGNITION');
    assert.equal((voiceAssistant as any).reconnectAttempts, 1);

    // If intentional close occurs, reconnect timer is cleared
    voiceAssistant.close();
    assert.equal((voiceAssistant as any).reconnectTimer, null);
    assert.equal(voiceAssistant.getSessionState(), 'CLOSED');
  });

  test('9. Modal background isolation sets inert and aria-hidden on host elements and restores them on close', () => {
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

  test('10. Keyboard focus containment traps Tab and Shift+Tab within modal focusables', () => {
    voiceAssistant.open();
    const focusables = voiceAssistant.getFocusableElements();
    assert.equal(focusables.length >= 3, true, 'Must have close-x, toggle, exit buttons');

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
  });
});
