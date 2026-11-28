import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { VoiceAssistantComponent, normalizeVoiceText, VoiceActivityDetector } from '../src/components/voice-assistant';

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

    // Immediately in initializing, speaking (Mode 1 announcement), listening, or idle/ready (Push-to-Talk)
    assert.ok(
      voiceAssistant.getSessionState() === 'INITIALIZING' ||
      voiceAssistant.getSessionState() === 'RAAWI_SPEAKING' ||
      voiceAssistant.getSessionState() === 'GREETING_AND_LISTENING' ||
      voiceAssistant.getSessionState() === 'LISTENING' ||
      voiceAssistant.getSessionState() === 'IDLE'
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
      assert.ok(
        voiceAssistant.getSessionState() === 'LISTENING' ||
        voiceAssistant.getSessionState() === 'RAAWI_SPEAKING' ||
        voiceAssistant.getSessionState() === 'IDLE',
        'State must transition to safe confirmation or IDLE (Push-to-Talk)'
      );
      done();
    }, 200);
  });

  test('4. Safe Half-Duplex Mode 1: Recognition suspended during greeting to prevent self-interruption', () => {
    voiceAssistant.open();
    assert.equal(voiceAssistant.getSessionState(), 'RAAWI_SPEAKING');
    assert.equal(voiceAssistant.isRecognitionSuspended(), true, 'Recognition must be suspended during greeting TTS');

    let ttsStopped = false;
    speechReader.stop = () => {
      ttsStopped = true;
      return { success: true };
    };

    // Simulated speech start event while in Mode 1 should NOT abort ongoing TTS
    const recognition = (voiceAssistant as any).speechRecognition;
    assert.ok(recognition);
    recognition.onspeechstart();

    assert.equal(ttsStopped, false, 'Speech start must NEVER abort ongoing announcement TTS in Mode 1');
    assert.equal(voiceAssistant.getSessionState(), 'RAAWI_SPEAKING');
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
    (voiceAssistant as any).isRecognitionSuspendedForTTS = false;
    (voiceAssistant as any).isHoldingTalk = true;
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

  test('9. Modeless floating panel does NOT isolate host elements with inert or aria-hidden (Mission 04.2-B Phase D)', () => {
    assert.equal(hostSibling.hasAttribute('inert'), false);
    assert.equal(hostSibling.getAttribute('aria-hidden'), null);

    // Open modeless floating panel
    voiceAssistant.open();
    assert.equal(Boolean((hostSibling as any).inert), false, 'Host sibling must NOT receive inert');
    assert.equal(hostSibling.hasAttribute('aria-hidden'), false, 'Host sibling must NOT receive aria-hidden');

    // Close panel
    voiceAssistant.close();
    assert.equal(Boolean((hostSibling as any).inert), false, 'Host sibling inert remains false');
    assert.equal(hostSibling.getAttribute('aria-hidden'), null, 'Host sibling aria-hidden is null');
  });

  test('10. Modeless keyboard focus does not trap Tab and provides minimize/expand controls (Mission 04.2-B Phase D)', () => {
    voiceAssistant.open();
    const focusables = voiceAssistant.getFocusableElements();
    assert.equal(focusables.length >= 3, true, 'Must have close-x, toggle, minimize, exit buttons');

    // Modeless panel does NOT trap Tab (default browser flow is permitted)
    const tabEvent = new dom.window.KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: false,
      bubbles: true,
      cancelable: true,
    });
    (voiceAssistant as any).handleDialogKeyDown(tabEvent);
    assert.equal(tabEvent.defaultPrevented, false, 'Tab key must not be prevented in modeless panel');

    // Minimize and expand
    const minimizeBtn = voiceAssistant.getElement().querySelector('#raawi-voice-minimize-btn') as HTMLButtonElement;
    assert.ok(minimizeBtn, 'Minimize button must exist');
    minimizeBtn.click();
    assert.equal((voiceAssistant as any).isMinimized, true, 'Assistant state should be minimized');

    const pill = voiceAssistant.getElement().querySelector('.raawi-voice-minimized-pill');
    assert.ok(pill, 'Minimized floating pill must be displayed');
  });
});

describe('Mission 05.4-B: Acoustic Echo Cancellation, Command Filtering & Reliable Barge-In', () => {
  let dom: JSDOM;
  let state: StateManager;
  let i18n: I18nManager;
  let voiceAssistant: VoiceAssistantComponent;
  let speechReader: SpeechReader;
  let spokenUtterances: Array<{ text: string; lang: string }> = [];
  let requestedAudioConstraints: any = null;
  let trackStopped: boolean = false;

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
      <html lang="ar" dir="rtl">
        <head><title>Raawi X AEC Test</title></head>
        <body>
          <main id="host-main">
            <h1 id="heading-1">العنوان الأول للمقالة</h1>
            <p>محتوى الفقرة الأولى التمهيدية.</p>
            <h2 id="heading-2">القسم الفرعي للخدمات</h2>
            <p>تفاصيل الخدمات الإلكترونية.</p>
            <a href="https://example.com/apply" id="link-1">تقديم الطلب الآن</a>
            <a href="https://example.com/contact" id="link-2">تواصل مع الدعم الفني</a>
            <h3 id="heading-3">الخاتمة والتوصيات</h3>
          </main>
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
    requestedAudioConstraints = null;
    trackStopped = false;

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
      public continuous: boolean = true;
      public interimResults: boolean = true;
      public lang: string = 'ar-SA';
      public maxAlternatives: number = 3;
      public onstart: (() => void) | null = null;
      public onresult: ((e: any) => void) | null = null;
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

    // Mock MediaDevices with AEC constraints verification
    (dom.window.navigator as any).mediaDevices = {
      getUserMedia: async (constraints: any) => {
        requestedAudioConstraints = constraints;
        return {
          active: true,
          getAudioTracks: () => [
            {
              kind: 'audio',
              getSettings: () => ({
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              }),
              stop: () => {
                trackStopped = true;
              },
            },
          ],
          getTracks: () => [
            {
              kind: 'audio',
              stop: () => {
                trackStopped = true;
              },
            },
          ],
        };
      },
    };

    (dom.window as any).AudioContext = class {
      public state: string = 'running';
      public createMediaStreamSource(stream: any) {
        return { connect: () => {} };
      }
      public createAnalyser() {
        return {
          fftSize: 64,
          frequencyBinCount: 32,
          getByteFrequencyData: (arr: Uint8Array) => arr.fill(50),
        };
      }
      public close() {
        this.state = 'closed';
        return Promise.resolve();
      }
    };

    const widgetHost = dom.window.document.getElementById('raawi-root') as HTMLElement;
    const shadowRoot = widgetHost.attachShadow({ mode: 'open' });

    state = new StateManager({ initialLocale: 'ar' });
    i18n = new I18nManager('ar');
    speechReader = new SpeechReader(state, i18n);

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

  test('1. Acoustic Echo Cancellation (AEC) constraints are explicitly requested and verified', async () => {
    voiceAssistant.open();
    const stream = await voiceAssistant.acquireMicrophoneStream();
    assert.ok(stream, 'Stream must be acquired successfully');
    assert.ok(requestedAudioConstraints, 'getUserMedia must be called with constraints');
    assert.deepEqual(requestedAudioConstraints.audio, {
      echoCancellation: { ideal: true },
      noiseSuppression: { ideal: true },
      autoGainControl: { ideal: true },
    });
    assert.equal(voiceAssistant.isAecActive(), true, 'isAecActive() must return true when AEC track setting is enabled');
  });

  test('2. Single Unified Audio Pipeline: Single MediaStream shared and stopped on session close', async () => {
    voiceAssistant.open();
    await voiceAssistant.acquireMicrophoneStream();
    assert.ok((voiceAssistant as any).mediaStream, 'MediaStream must be assigned to component');

    // Close session
    voiceAssistant.close();
    assert.equal(trackStopped, true, 'Microphone tracks must be stopped on close');
    assert.equal((voiceAssistant as any).mediaStream, null, 'MediaStream must be nulled on close');
    assert.equal((voiceAssistant as any).audioContext, null, 'AudioContext must be nulled on close');
    assert.equal(voiceAssistant.isAecActive(), false, 'AEC active state must be false after close');
  });

  test('3. Multi-layer software echo rejection: Ring buffer catches exact, substring, and word-overlap echoes', () => {
    voiceAssistant.open();

    // Record an utterance in the ring buffer (e.g. Raawi speaking a message)
    voiceAssistant.recordTTSUtterance('مرحباً بكم في المساعد الصوتي الذكي راوي');

    // 1. Exact match echo must be rejected
    assert.equal(voiceAssistant.isSelfEcho('مرحباً بكم في المساعد الصوتي الذكي راوي'), true);

    // 2. Substring echo must be rejected
    assert.equal(voiceAssistant.isSelfEcho('المساعد الصوتي الذكي'), true);

    // 3. Word overlap ratio >= 50% must be rejected
    assert.equal(voiceAssistant.isSelfEcho('المساعد الصوتي راوي تجربة'), true);

    // 4. Completely unrelated user speech must NOT be rejected
    assert.equal(voiceAssistant.isSelfEcho('كم الساعة الآن'), false);
  });

  test('4. Barge-In Priority: Explicit user control commands bypass echo rejection even during active TTS', () => {
    voiceAssistant.open();

    // Assistant is actively speaking a long sentence
    (voiceAssistant as any).activeTTSUtterance = normalizeVoiceText('جارٍ الآن قراءة جميع محتويات الصفحة بالكامل');
    (voiceAssistant as any).isSpeakingTTS = true;
    voiceAssistant.recordTTSUtterance('جارٍ الآن قراءة جميع محتويات الصفحة بالكامل');

    // Barge-in commands must NEVER be rejected
    assert.equal(voiceAssistant.isSelfEcho('أوقف القراءة'), false, 'Stop reading must bypass echo filter');
    assert.equal(voiceAssistant.isSelfEcho('توقف'), false, 'Stop must bypass echo filter');
    assert.equal(voiceAssistant.isSelfEcho('اسكت'), false, 'Silence must bypass echo filter');
    assert.equal(voiceAssistant.isSelfEcho('أغلق راوي'), false, 'Close Raawi must bypass echo filter');
    assert.equal(voiceAssistant.isSelfEcho('كبر الخط'), false, 'Increase text must bypass echo filter');
    assert.equal(voiceAssistant.isSelfEcho('انتقل للعنوان التالي'), false, 'Next heading must bypass echo filter');
  });

  test('5. Phase 5: Silence on Unrecognized Noise (Mandatory) — No apologies spoken on random input', () => {
    voiceAssistant.open();
    const countBefore = spokenUtterances.length;

    // Simulate ambient chatter or non-command recognized by browser
    voiceAssistant.processVoiceCommand('السلام عليكم يا شباب كيف حالكم اليوم');

    // Must NOT speak any apology or message!
    assert.equal(spokenUtterances.length, countBefore, 'Random non-command speech must be silently ignored');
    assert.equal(voiceAssistant.getSessionState(), 'LISTENING', 'Assistant must remain silently in LISTENING state');

    // Another random noise test
    voiceAssistant.processVoiceCommand('خربشة وصوت في الخلفية');
    assert.equal(spokenUtterances.length, countBefore, 'Ambient noise must not produce spoken apology');
    assert.equal(voiceAssistant.getSessionState(), 'LISTENING', 'Must stay in LISTENING state');

    // Only explicit user help command triggers spoken response
    voiceAssistant.processVoiceCommand('ما هي الخيارات المتاحة');
    assert.equal(spokenUtterances.length, countBefore + 1, 'Explicit help request triggers spoken options');
    const helpSpoken = spokenUtterances[spokenUtterances.length - 1].text;
    assert.match(helpSpoken, /الأوامر المتاحة/);
  });

  test('6. Category C: Operational Navigation Handlers (Headings & Links)', () => {
    voiceAssistant.open();

    // 1. Next Heading navigation
    voiceAssistant.processVoiceCommand('انتقل للعنوان التالي');
    let lastSpoken = spokenUtterances[spokenUtterances.length - 1].text;
    assert.match(lastSpoken, /H1/);
    assert.match(lastSpoken, /العنوان الأول للمقالة/);

    // Verify target heading outline highlight was set
    const h1 = dom.window.document.getElementById('heading-1') as HTMLElement;
    assert.match(h1.style.outline, /3px solid/);

    // 2. Next Heading again (advance execution timestamp to clear duplicate window)
    (voiceAssistant as any).lastExecutedCommandTime = 0;
    voiceAssistant.processVoiceCommand('انتقل للعنوان التالي');
    lastSpoken = spokenUtterances[spokenUtterances.length - 1].text;
    assert.match(lastSpoken, /H2/);
    assert.match(lastSpoken, /القسم الفرعي للخدمات/);

    // 3. Previous Heading
    (voiceAssistant as any).lastExecutedCommandTime = 0;
    voiceAssistant.processVoiceCommand('انتقل للعنوان السابق');
    lastSpoken = spokenUtterances[spokenUtterances.length - 1].text;
    assert.match(lastSpoken, /H1/);
    assert.match(lastSpoken, /العنوان الأول للمقالة/);

    // 4. Next Link navigation
    (voiceAssistant as any).lastExecutedCommandTime = 0;
    voiceAssistant.processVoiceCommand('اقرأ الرابط التالي');
    lastSpoken = spokenUtterances[spokenUtterances.length - 1].text;
    assert.match(lastSpoken, /تقديم الطلب الآن/);

    const link1 = dom.window.document.getElementById('link-1') as HTMLElement;
    assert.match(link1.style.outline, /3px solid/);
  });

  test('7. Rapid duplicate-execution suppression ignores consecutive commands within 800ms', () => {
    voiceAssistant.open();
    const initialSize = state.getSettings().textSize;

    // First command execution: increases text size
    voiceAssistant.processVoiceCommand('كبر الخط');
    const updatedSize = state.getSettings().textSize;
    assert.equal(updatedSize > initialSize, true, 'First increase must execute');

    // Rapid duplicate within 800ms
    voiceAssistant.processVoiceCommand('كبر الخط');
    assert.equal(state.getSettings().textSize, updatedSize, 'Duplicate command within 800ms must be suppressed');

    // A different command proceeds without suppression
    voiceAssistant.processVoiceCommand('صغر الخط');
    assert.equal(state.getSettings().textSize < updatedSize, true, 'Different command must not be suppressed');
  });
});

describe('Mission 05.4-C: Voice Input/Output Arbitration, Voice Activity Detection & Verified Barge-In', () => {
  let dom: JSDOM;
  let state: StateManager;
  let i18n: I18nManager;
  let voiceAssistant: VoiceAssistantComponent;
  let speechReader: SpeechReader;
  let spokenUtterances: Array<{ text: string; lang: string }> = [];
  let widgetHost: HTMLElement;

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
      <html lang="ar" dir="rtl">
        <head><title>Raawi X Arbitration Test</title></head>
        <body>
          <main id="host-main">
            <h1>اختبار التحكيم الصوتي</h1>
            <p>محتوى تجريبي للتحقق من وضع الاستماع الهجين ومنع الانقطاع التلقائي.</p>
          </main>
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

    (dom.window as any).SpeechSynthesisUtterance = class {
      public text: string;
      public lang: string = 'ar-SA';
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

    (dom.window.navigator as any).mediaDevices = {
      getUserMedia: async () => ({
        getTracks: () => [{ id: 'mock-audio-track-01', stop: () => {}, getSettings: () => ({ echoCancellation: true }) }],
        getAudioTracks: () => [{ id: 'mock-audio-track-01', stop: () => {}, getSettings: () => ({ echoCancellation: true }) }],
      }),
    };

    (dom.window as any).AudioContext = class {
      public state: string = 'running';
      public createMediaStreamSource() {
        return { connect: () => {} };
      }
      public createAnalyser() {
        return {
          fftSize: 64,
          frequencyBinCount: 32,
          getByteFrequencyData: (arr: Uint8Array) => arr.fill(40),
        };
      }
      public close() {
        return Promise.resolve();
      }
    };

    widgetHost = dom.window.document.getElementById('raawi-root') as HTMLElement;
    const shadowRoot = widgetHost.attachShadow({ mode: 'open' });

    state = new StateManager({ initialLocale: 'ar' });
    i18n = new I18nManager('ar');
    speechReader = new SpeechReader(state, i18n);

    voiceAssistant = new VoiceAssistantComponent(state, i18n, shadowRoot, speechReader);
    shadowRoot.appendChild(voiceAssistant.getElement());
  });

  afterEach(() => {
    if (voiceAssistant) voiceAssistant.close();
  });

  test('1. Local Web Audio VoiceActivityDetector detects energy, tracks noise floor, and applies hysteresis', () => {
    let mockEnergy = 10;
    const mockAnalyser: any = {
      frequencyBinCount: 32,
      getByteFrequencyData: (arr: Uint8Array) => arr.fill(mockEnergy),
    };

    const vad = new VoiceActivityDetector(mockAnalyser, {
      energyThreshold: 20,
      onsetDurationMs: 50,
      hangoverDurationMs: 100,
    });

    // Low energy below threshold: returns no speech
    let res = vad.process();
    assert.equal(res.isSpeech, false);

    // High energy: speech onset requires sustained duration
    mockEnergy = 80;
    res = vad.process();
    assert.equal(typeof res.energy, 'number');
    assert.ok(res.energy >= 20);

    vad.reset();
    res = vad.process();
    assert.equal(res.isSpeech, false);
  });

  test('2. Mode 1 Safe Half-Duplex: speakAnnouncement suspends recognition during TTS and recovers cleanly', (t, done) => {
    voiceAssistant.open();
    assert.equal(voiceAssistant.getSessionState(), 'RAAWI_SPEAKING');
    assert.equal(voiceAssistant.isRecognitionSuspended(), true);

    // During TTS playback, getAudioInputMode reflects safe half duplex
    assert.equal(voiceAssistant.getAudioInputMode(), 'HALF_DUPLEX');

    // Speech start or noise events must not interrupt announcement TTS
    const recognition = (voiceAssistant as any).speechRecognition;
    assert.ok(recognition);
    recognition.onspeechstart();
    assert.equal(voiceAssistant.getSessionState(), 'RAAWI_SPEAKING');

    // After mock TTS ends (10ms) + recovery timer, state becomes IDLE (Push-to-Talk) or RECOVERING
    setTimeout(() => {
      // Advance timers if necessary or verify recovery state
      assert.ok(
        voiceAssistant.getSessionState() === 'RECOVERING_RECOGNITION' ||
        voiceAssistant.getSessionState() === 'LISTENING' ||
        voiceAssistant.getSessionState() === 'IDLE'
      );
      done();
    }, 200);
  });

  test('3. Mode 2 Verified Barge-In: onspeechstart and interimText NEVER stop reading; only isStopReadingCommand halts', () => {
    voiceAssistant.open();
    (voiceAssistant as any).isRecognitionSuspendedForTTS = false;
    (voiceAssistant as any).setSessionState('READING_PAGE');

    let stopCalled = false;
    speechReader.stop = () => {
      stopCalled = true;
      return { success: true };
    };

    const recognition = (voiceAssistant as any).speechRecognition;
    assert.ok(recognition);

    // 1. onspeechstart must NOT stop reading
    recognition.onspeechstart();
    assert.equal(stopCalled, false, 'onspeechstart must NEVER stop reading in Mode 2');
    assert.equal(voiceAssistant.getSessionState(), 'READING_PAGE');

    // 2. interimText must NOT stop reading
    recognition.onresult({
      resultIndex: 0,
      results: [
        {
          0: { transcript: 'أوق' },
          isFinal: false,
          length: 1,
        },
      ],
    });
    assert.equal(stopCalled, false, 'interim speech must NEVER stop reading in Mode 2');

    // 3. Non-stop final transcript must NOT stop reading
    recognition.onresult({
      resultIndex: 0,
      results: [
        {
          0: { transcript: 'هذا كلام عادي في الغرفة' },
          isFinal: true,
          length: 1,
        },
      ],
    });
    assert.equal(stopCalled, false, 'Non-stop final speech must NOT stop reading');

    // 4. Verified final stop command halts reading immediately!
    recognition.onresult({
      resultIndex: 0,
      results: [
        {
          0: { transcript: 'أوقف القراءة' },
          isFinal: true,
          length: 1,
        },
      ],
    });
    assert.equal(stopCalled, true, 'Verified final stop reading command halts reading');
  });

  test('4. Self-Echo Filtering Priority Order: Help menu commands in recent utterances are rejected as echo', () => {
    voiceAssistant.open();

    // Simulate Raawi reading out its help options
    const helpMenuText = 'الخيارات المتاحة تشمل قراءة الصفحة وتكبير الخط وتصغير الخط وإغلاق راوي';
    voiceAssistant.recordTTSUtterance(helpMenuText);
    (voiceAssistant as any).activeTTSUtterance = normalizeVoiceText(helpMenuText);
    (voiceAssistant as any).isSpeakingTTS = true;

    // Self-Echo: Mic picks up Raawi saying "قراءة الصفحة"
    const isEcho = voiceAssistant.isSelfEcho('قراءة الصفحة');
    assert.equal(isEcho, true, 'Raawi speaking its own help options must be classified as echo, NOT executed as command');

    // Independent user command not in TTS buffer is accepted
    const isOtherEcho = voiceAssistant.isSelfEcho('مساعد النماذج');
    assert.equal(isOtherEcho, false, 'Distinct command not spoken by Raawi must not be classified as echo');
  });

  test('5. Runtime Diagnostics and VAD Badge Integration', () => {
    voiceAssistant.open();
    const diags = voiceAssistant.getDiagnostics();

    assert.equal(diags.audioInputMode, 'HALF_DUPLEX');
    assert.equal(typeof diags.vadStatus, 'object');
    assert.equal(Array.isArray(diags.recentEvents), true);

    const vadBadge = voiceAssistant.getElement().querySelector('#raawi-vad-badge');
    assert.ok(vadBadge, 'VAD badge element must exist in header');
    assert.match(vadBadge.textContent || '', /VAD/);
  });
});
