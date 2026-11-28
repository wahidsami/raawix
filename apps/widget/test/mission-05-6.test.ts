/**
 * Dedicated Acceptance Tests for Mission 05.6:
 * Voice Interaction Reliability & Inclusive Speech Output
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
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { PanelComponent } from '../src/components/panel';
import { buildSemanticPageModel } from '../src/core/semantic-page-model';

describe('Mission 05.6: Voice Interaction Reliability & Inclusive Speech Output', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;

  let state: StateManager;
  let i18n: I18nManager;
  let speechReader: SpeechReader;
  let readerMode: ReaderModeManager;
  let shadowRoot: ShadowRoot;
  let voiceAssistant: VoiceAssistantComponent;
  let panel: PanelComponent;

  let spokenUtterances: any[] = [];
  let cancelledCount = 0;

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="en">
         <body>
           <header>
             <nav><a href="#content">Skip</a></nav>
           </header>
           <main id="content">
             <h1>Main Heading</h1>
             <p>This is standard webpage content for reading tests.</p>
             <h2>Services Section</h2>
             <p>We provide comprehensive accessibility testing services.</p>
             <form id="host-form">
               <label for="host-input">Your name</label>
               <input type="text" id="host-input" value="" />
             </form>
           </main>
           <raawi-accessibility-widget id="raawi-host"></raawi-accessibility-widget>
         </body>
       </html>`,
      { url: 'https://example.com' }
    );

    win = dom.window;
    doc = win.document;
    (global as any).window = win;
    (global as any).document = doc;
    (global as any).HTMLElement = win.HTMLElement;
    (global as any).KeyboardEvent = win.KeyboardEvent;
    (global as any).CustomEvent = win.CustomEvent;

    spokenUtterances = [];
    cancelledCount = 0;

    class MockSpeechSynthesisUtterance {
      text: string;
      lang: string = 'en-US';
      rate: number = 1.0;
      voice: any = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: any) => void) | null = null;
      onpause: (() => void) | null = null;
      onresume: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    win.SpeechSynthesisUtterance = MockSpeechSynthesisUtterance;
    win.speechSynthesis = {
      speak: (utterance: any) => {
        spokenUtterances.push(utterance);
        if (utterance.onstart) utterance.onstart();
        if (utterance.onend) {
          setTimeout(() => {
            if (utterance.onend) utterance.onend();
          }, 0);
        }
      },
      cancel: () => {
        cancelledCount++;
        spokenUtterances = [];
      },
      pause: () => {},
      resume: () => {},
      getVoices: () => [{ name: 'Native English', lang: 'en-US', default: true }],
      onvoiceschanged: null,
    };

    class MockSpeechRecognition {
      continuous: boolean = false;
      interimResults: boolean = false;
      maxAlternatives: number = 1;
      lang: string = 'en-US';
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: any) => void) | null = null;
      onresult: ((e: any) => void) | null = null;
      start() {
        if (this.onstart) this.onstart();
      }
      stop() {
        if (this.onend) this.onend();
      }
      abort() {
        if (this.onend) this.onend();
      }
    }

    win.SpeechRecognition = MockSpeechRecognition;
    win.webkitSpeechRecognition = MockSpeechRecognition;

    const host = doc.getElementById('raawi-host')!;
    shadowRoot = host.attachShadow({ mode: 'open' });

    state = new StateManager('en');
    i18n = new I18nManager(state);
    speechReader = new SpeechReader({ locale: 'en', stateManager: state });

    const model = buildSemanticPageModel(doc.body, { locale: 'en' });
    speechReader.setSemanticModel(model);

    readerMode = new ReaderModeManager(speechReader, state);
    readerMode.attachListeners();

    panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
    shadowRoot.appendChild(panel.getElement());

    voiceAssistant = new VoiceAssistantComponent(state, i18n, shadowRoot, undefined, panel, readerMode, speechReader);
    shadowRoot.appendChild(voiceAssistant.getElement());
  });

  afterEach(() => {
    readerMode.detachListeners();
    speechReader.destroy();
    delete (global as any).window;
    delete (global as any).document;
  });

  // =========================================================================
  // Workstream C: Keyboard Event Conflict Remediation
  // =========================================================================
  describe('Workstream C: Keyboard Conflict Remediation', () => {
    test('1. Typing "H" in conversational input is NOT intercepted by reader mode', () => {
      voiceAssistant.open();
      readerMode.setMode('reader');

      const textInput = voiceAssistant.getElement().querySelector('#raawi-voice-text-input') as HTMLInputElement;
      assert.ok(textInput, '#raawi-voice-text-input exists');

      let defaultPrevented = false;
      let propagationStopped = false;

      const event = new win.KeyboardEvent('keydown', {
        key: 'h',
        code: 'KeyH',
        bubbles: true,
        cancelable: true,
        composed: true,
      });

      Object.defineProperty(event, 'preventDefault', {
        value: () => { defaultPrevented = true; },
      });
      Object.defineProperty(event, 'stopPropagation', {
        value: () => { propagationStopped = true; },
      });
      Object.defineProperty(event, 'composedPath', {
        value: () => [textInput, voiceAssistant.getElement(), shadowRoot, doc.getElementById('raawi-host'), doc.body, doc.documentElement, doc, win],
      });

      doc.dispatchEvent(event);

      // Must NOT prevent default or stop propagation
      assert.equal(defaultPrevented, false, 'Keydown "h" in voice text input must not be intercepted');
      assert.equal(propagationStopped, false, 'Keydown "h" must not have propagation stopped');
    });

    test('2. Typing in host webpage input is NOT intercepted by reader mode', () => {
      readerMode.setMode('reader');
      const hostInput = doc.getElementById('host-input') as HTMLInputElement;

      let defaultPrevented = false;
      const event = new win.KeyboardEvent('keydown', {
        key: 'h',
        code: 'KeyH',
        bubbles: true,
        cancelable: true,
        composed: true,
      });

      Object.defineProperty(event, 'preventDefault', {
        value: () => { defaultPrevented = true; },
      });
      Object.defineProperty(event, 'target', {
        value: hostInput,
      });
      Object.defineProperty(event, 'composedPath', {
        value: () => [hostInput, hostInput.parentElement, doc.body, doc],
      });

      doc.dispatchEvent(event);
      assert.equal(defaultPrevented, false, 'Host form input keydown must not be intercepted');
    });

    test('3. Pressing "H" when navigating webpage content advances to next heading', () => {
      readerMode.setMode('reader');

      let defaultPrevented = false;
      const event = new win.KeyboardEvent('keydown', {
        key: 'h',
        code: 'KeyH',
        bubbles: true,
        cancelable: true,
        composed: true,
      });

      Object.defineProperty(event, 'preventDefault', {
        value: () => { defaultPrevented = true; },
      });
      Object.defineProperty(event, 'target', {
        value: doc.body,
      });
      Object.defineProperty(event, 'composedPath', {
        value: () => [doc.body, doc.documentElement, doc, win],
      });

      doc.dispatchEvent(event);
      assert.equal(defaultPrevented, true, 'Pressing "h" on document body must navigate to heading');
    });
  });

  // =========================================================================
  // Workstream D: Independent Persistent Spoken Feedback Setting
  // =========================================================================
  describe('Workstream D: Independent Spoken Feedback Setting', () => {
    test('1. spokenFeedbackEnabled defaults to true and persists across state changes', () => {
      assert.equal(state.getSettings().spokenFeedbackEnabled, true);

      state.updateSetting('spokenFeedbackEnabled', false);
      assert.equal(state.getSettings().spokenFeedbackEnabled, false);

      state.updateSetting('spokenFeedbackEnabled', true);
      assert.equal(state.getSettings().spokenFeedbackEnabled, true);
    });

    test('2. Disabling spoken feedback immediately halts active speech without replay', () => {
      speechReader.speak('This is an active sentence being spoken.');
      assert.equal(spokenUtterances.length, 1);

      // Disable spoken feedback
      state.updateSetting('spokenFeedbackEnabled', false);

      // Must cancel speech synthesis immediately
      assert.ok(cancelledCount >= 1, 'speechSynthesis.cancel() must be called immediately');
      assert.equal(speechReader.getState(), 'stopped' || 'idle');
    });

    test('3. When spoken feedback is disabled, speak() does NOT speak but fires onEnd callback', (t, done) => {
      state.updateSetting('spokenFeedbackEnabled', false);
      spokenUtterances = [];

      let callbackCalled = false;
      const res = speechReader.speak('Prompt with callback', () => {
        callbackCalled = true;
        assert.equal(spokenUtterances.length, 0, 'No utterance sent to speechSynthesis when disabled');
        assert.equal(callbackCalled, true, 'onEnd callback must still fire asynchronously');
        done();
      });

      assert.equal(res.success, true);
    });

    test('4. Header and Panel Spoken Feedback controls toggle the setting', () => {
      panel.render();

      const headerSpeechBtn = panel.getElement().querySelector('#raawi-header-speech-btn') as HTMLButtonElement;
      assert.ok(headerSpeechBtn, 'Header speech button exists');
      assert.equal(headerSpeechBtn.getAttribute('aria-pressed'), 'true');

      // Click header toggle button
      headerSpeechBtn.click();
      assert.equal(state.getSettings().spokenFeedbackEnabled, false);
      const updatedHeaderBtn = panel.getElement().querySelector('#raawi-header-speech-btn') as HTMLButtonElement;
      assert.equal(updatedHeaderBtn.getAttribute('aria-pressed'), 'false');

      // Switch tab to reading to access panel toggle
      state.setActiveTab('reading');
      panel.render();

      const panelToggle = panel.getElement().querySelector('#raawi-toggle-spoken-feedback') as HTMLInputElement;
      assert.ok(panelToggle, 'Panel spoken feedback toggle switch exists');
      assert.equal(panelToggle.checked, false);

      // Toggle switch in panel
      panelToggle.checked = true;
      panelToggle.dispatchEvent(new win.Event('change'));
      assert.equal(state.getSettings().spokenFeedbackEnabled, true);
    });
  });

  // =========================================================================
  // Workstream A & B: Push-to-Talk Lifecycle & Reliability
  // =========================================================================
  describe('Workstream A & B: Push-to-Talk Lifecycle & Dispatch', () => {
    test('1. Push-to-Talk lifecycle cleanly resets transcripts and transitions states', async () => {
      voiceAssistant.open();
      // Allow welcome announcement and 150ms recovery delay to complete
      await new Promise((resolve) => setTimeout(resolve, 250));
      assert.equal(voiceAssistant.getSessionState(), 'IDLE');

      // 1. Press Talk (Hold)
      voiceAssistant.handleTalkStart();
      assert.equal(voiceAssistant.getSessionState(), 'LISTENING');
      assert.equal((voiceAssistant as any).lastTranscript, '');
      assert.equal((voiceAssistant as any).lastInterimTranscript, '');

      // 2. Speech recognition result arrives
      const recognition = (voiceAssistant as any).speechRecognition;
      assert.ok(recognition, 'SpeechRecognition instance exists');

      // Simulate recognition final result for "Read page"
      recognition.onresult({
        resultIndex: 0,
        results: [[{ transcript: 'Read page', confidence: 0.95 }]],
      });
      // In MockSpeechRecognition, item.isFinal defaults to true when structure is simulated
      recognition.results = [{ 0: { transcript: 'Read the page' }, isFinal: true, length: 1 }];
      recognition.onresult({
        resultIndex: 0,
        results: [{ 0: { transcript: 'Read the page' }, isFinal: true, length: 1 }],
      });

      // 3. User releases Talk
      voiceAssistant.handleTalkEnd();
      assert.ok(
        voiceAssistant.getSessionState() === 'PROCESSING_COMMAND' ||
        voiceAssistant.getSessionState() === 'READING_PAGE' ||
        voiceAssistant.getSessionState() === 'RAAWI_SPEAKING' ||
        voiceAssistant.getSessionState() === 'IDLE'
      );
    });

    test('2. Push-to-Talk does NOT discard spoken commands as echoes even after welcome prompt', () => {
      voiceAssistant.open();
      // Record welcome utterance in recent TTS history
      (voiceAssistant as any).recordTTSUtterance('Welcome to Raawi. You can say: Read page, or Next heading.');

      // In Push-to-Talk, user holds talk and speaks "Read page"
      voiceAssistant.handleTalkStart();

      const recognition = (voiceAssistant as any).speechRecognition;
      let executed = false;
      (voiceAssistant as any).processVoiceCommand = (cmd: string) => {
        executed = true;
        assert.equal(cmd, 'Read page');
      };

      recognition.onresult({
        resultIndex: 0,
        results: [{ 0: { transcript: 'Read page' }, isFinal: true, length: 1 }],
      });

      assert.equal(executed, true, 'User command in Push-to-Talk must NOT be discarded as an echo');
    });

    test('3. Natural language questions route to conversationalEngine and render response', async () => {
      voiceAssistant.open();

      let queried = '';
      const mockEngine: any = {
        handleQuery: async (q: string) => {
          queried = q;
          return { answer: 'We offer accessibility compliance and automated remediation.' };
        },
      };
      voiceAssistant.setConversationalEngine(mockEngine);

      // Simulate user asking a question
      (voiceAssistant as any).processVoiceCommand('What services do you offer?');

      assert.equal(queried, 'What services do you offer?');

      // Wait for promise resolution
      await new Promise((resolve) => setTimeout(resolve, 50));

      const responseEl = voiceAssistant.getElement().querySelector('#raawi-voice-response');
      assert.match(responseEl?.textContent || '', /We offer accessibility compliance/);
    });
  });

  // =========================================================================
  // Workstream E: Interface Cleanup
  // =========================================================================
  describe('Workstream E: Voice Assistant UI Cleanup', () => {
    test('1. UI renders "Available Voice Commands" and Spoken Feedback toggle', () => {
      voiceAssistant.open();
      const text = voiceAssistant.getElement().textContent || '';

      assert.doesNotMatch(text, /Continuous Voice Commands/i);
      assert.match(text, /Available Voice Commands/i);

      const feedbackToggle = voiceAssistant.getElement().querySelector('#raawi-voice-feedback-toggle') as HTMLButtonElement;
      assert.ok(feedbackToggle, 'Spoken Feedback toggle button rendered in Voice Assistant');

      feedbackToggle.click();
      assert.equal(state.getSettings().spokenFeedbackEnabled, false);
    });
  });
});
