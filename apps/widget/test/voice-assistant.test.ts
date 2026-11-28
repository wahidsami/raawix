/**
 * Unit Tests for Voice Assistance Mode & SpeechReader (Mission 05.2)
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { LauncherComponent } from '../src/components/launcher';
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { GuidedFormAssistant } from '../src/components/guided-form-assistant';
import { PanelComponent } from '../src/components/panel';

describe('Mission 05.2: Voice Assistance Mode & SpeechReader', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;

  let state: StateManager;
  let i18n: I18nManager;
  let speechReader: SpeechReader;
  let shadowRoot: ShadowRoot;
  let container: HTMLElement;
  let formAssistant: GuidedFormAssistant;
  let panel: PanelComponent;
  let voiceAssistant: VoiceAssistantComponent;

  // Mock speech synthesis and speech recognition
  let spokenUtterances: any[] = [];
  let cancelledCount = 0;

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="en">
         <body>
           <main>
             <form id="contact-form">
               <label for="name-field">Full Name</label>
               <input type="text" id="name-field" name="name" required />
               <label for="pass-field">Secret Password</label>
               <input type="password" id="pass-field" name="password" required />
             </form>
           </main>
         </body>
       </html>`,
      { url: 'https://example.com' }
    );

    win = dom.window;
    doc = win.document;
    (global as any).window = win;
    (global as any).document = doc;
    (global as any).HTMLElement = win.HTMLElement;
    (global as any).HTMLButtonElement = win.HTMLButtonElement;
    (global as any).HTMLInputElement = win.HTMLInputElement;
    (global as any).CustomEvent = win.CustomEvent;

    spokenUtterances = [];
    cancelledCount = 0;

    // Web Speech API Mocks
    win.SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.rate = 1.0;
      this.pitch = 1.0;
      this.lang = 'en-US';
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    };
    (global as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    win.speechSynthesis = {
      speak: (utt: any) => {
        spokenUtterances.push(utt);
        if (utt.onstart) utt.onstart();
        setTimeout(() => {
          if (utt.onend) utt.onend();
        }, 10);
      },
      cancel: () => {
        cancelledCount++;
      },
      pause: () => {},
      resume: () => {},
      getVoices: () => [
        { voiceURI: 'voice-en', name: 'English Voice', lang: 'en-US', default: true },
        { voiceURI: 'voice-ar', name: 'Arabic Voice', lang: 'ar-SA', default: false },
      ],
      onvoiceschanged: null,
    };

    win.SpeechRecognition = function (this: any) {
      this.continuous = false;
      this.interimResults = false;
      this.lang = 'en-US';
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

    state = new StateManager('en');
    i18n = new I18nManager('en');
    speechReader = new SpeechReader({ locale: 'en' });

    const hostEl = doc.createElement('div');
    doc.body.appendChild(hostEl);
    shadowRoot = hostEl.attachShadow({ mode: 'open' });
    container = doc.createElement('div');
    shadowRoot.appendChild(container);

    formAssistant = new GuidedFormAssistant(state, i18n, shadowRoot, undefined, speechReader);
    panel = new PanelComponent(state, i18n, undefined, undefined, speechReader, formAssistant);
    voiceAssistant = new VoiceAssistantComponent(
      state,
      i18n,
      shadowRoot,
      speechReader,
      formAssistant,
      panel
    );

    container.appendChild(panel.getElement());
    container.appendChild(formAssistant.getElement());
    container.appendChild(voiceAssistant.getElement());
  });

  test('1. Launcher accessible name meets screen-reader requirements (EN & AR)', () => {
    let voiceOpened = false;
    const launcher = new LauncherComponent(state, i18n, () => {
      voiceOpened = true;
    });

    const mainBtn = launcher.getElement();
    const voiceBtn = launcher.getVoiceElement();

    // English Closed
    assert.equal(mainBtn.getAttribute('aria-label'), 'Raawi X. Open accessibility tools.');
    assert.equal(mainBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(mainBtn.getAttribute('role'), 'button');
    assert.equal(voiceBtn.id, 'raawi-voice-assist-launcher-btn');
    assert.equal(voiceBtn.getAttribute('aria-label'), 'Start Raawi Voice Assistance');

    // Toggle open
    state.setOpen(true);
    assert.equal(mainBtn.getAttribute('aria-label'), 'Raawi X. Close accessibility tools.');
    assert.equal(mainBtn.getAttribute('aria-expanded'), 'true');

    // Switch to Arabic
    state.setLocale('ar');
    i18n.setLocale('ar');
    assert.equal(mainBtn.getAttribute('aria-label'), 'راوي إكس. إغلاق أدوات إمكانية الوصول.');
    assert.equal(voiceBtn.getAttribute('aria-label'), 'بدء المساعد الصوتي لراوي');

    state.setOpen(false);
    assert.equal(mainBtn.getAttribute('aria-label'), 'راوي إكس. فتح أدوات إمكانية الوصول.');

    // Activation of voice launcher button
    voiceBtn.click();
    assert.equal(voiceOpened, true);
  });

  test('2. SpeechReader speak() method executes cleanly with locale resolution and cancel', () => {
    assert.equal(SpeechReader.isSupported(), true);

    let callbackFired = false;
    const res = speechReader.speak('Testing prompt speech', 'en', () => {
      callbackFired = true;
    });

    assert.equal(res.success, true);
    assert.equal(cancelledCount >= 1, true);
    assert.equal(spokenUtterances.length, 1);
    assert.equal(spokenUtterances[0].text, 'Testing prompt speech');
    assert.equal(spokenUtterances[0].lang, 'en-US');

    // Arabic speech
    speechReader.speak('مرحبا بكم', 'ar');
    assert.equal(spokenUtterances.length, 2);
    assert.equal(spokenUtterances[1].text, 'مرحبا بكم');
    assert.equal(spokenUtterances[1].lang, 'ar-SA');
  });

  test('3. VoiceAssistantComponent opens with spoken welcome and transitions status', (t, done) => {
    voiceAssistant.open();
    assert.equal(voiceAssistant.isOpen(), true);
    assert.equal(voiceAssistant.getStatus(), 'speaking');

    // Verified welcome greeting sent to SpeechReader
    assert.equal(spokenUtterances.length >= 1, true);
    assert.match(spokenUtterances[spokenUtterances.length - 1].text, /Hello! I'm Raawi/);

    // In-modal live region presence
    const liveRegion = voiceAssistant.getElement().querySelector('#raawi-voice-live-region');
    assert.ok(liveRegion, 'In-modal live region must be present');

    setTimeout(() => {
      // After speech ends, transitions to ready/waiting (Push-to-Talk) or listening
      const st = voiceAssistant.getStatus();
      assert.ok(st === 'listening' || st === 'waiting' || st === 'ready');
      voiceAssistant.close();
      assert.equal(voiceAssistant.isOpen(), false);
      done();
    }, 200);
  });

  test('4. Deterministic allowlisted voice command registry execution (English & Arabic)', () => {
    voiceAssistant.open();

    // Command: Increase text size
    const initialTextSize = state.getSettings().textSize;
    voiceAssistant.processVoiceCommand('increase text size');
    assert.equal(state.getSettings().textSize > initialTextSize, true);

    // Command: Decrease text size in Arabic
    state.setLocale('ar');
    i18n.setLocale('ar');
    const curSize = state.getSettings().textSize;
    voiceAssistant.processVoiceCommand('صغر الخط');
    assert.equal(state.getSettings().textSize < curSize, true);

    // Command: Open form assistant
    voiceAssistant.processVoiceCommand('open form assistant');
    assert.equal(voiceAssistant.isOpen(), false);
    assert.equal(formAssistant.isOpen(), true);

    // Command: Unknown command is silently ignored (Mission 05.4-B: Phase 5 - Silence on Noise)
    voiceAssistant.open();
    const countBefore = spokenUtterances.length;
    voiceAssistant.processVoiceCommand('abracadabra magic spell');
    assert.equal(spokenUtterances.length, countBefore, 'Unknown speech must be silently ignored without spoken apology');
    assert.equal(voiceAssistant.getSessionState(), 'LISTENING', 'Must remain in LISTENING state');

    // Spoken help is only triggered when explicitly requested
    voiceAssistant.processVoiceCommand('ما هي الخيارات المتاحة');
    const lastSpoken = spokenUtterances[spokenUtterances.length - 1]?.text || '';
    assert.match(lastSpoken, /الأوامر المتاحة|Available commands/);
  });

  test('5. GuidedFormAssistant repairs: speak question, password safety, and review cancel', () => {
    formAssistant.open();
    assert.equal(formAssistant.isOpen(), true);

    // In-modal live region check
    const assistantLive = formAssistant.getElement().querySelector('#raawi-assistant-live-region');
    assert.ok(assistantLive, 'Form assistant must have in-modal live region');

    // Trigger speak prompt
    const speakBtn = formAssistant.getElement().querySelector('#raawi-assistant-speak-prompt-btn') as HTMLButtonElement;
    assert.ok(speakBtn, 'Speak prompt button must exist');
    speakBtn.click();
    assert.equal(spokenUtterances.length >= 1, true);
    assert.match(spokenUtterances[spokenUtterances.length - 1].text, /Full Name/);

    // Trigger repeat question
    const repeatBtn = formAssistant.getElement().querySelector('#raawi-assistant-repeat-prompt-btn') as HTMLButtonElement;
    assert.ok(repeatBtn, 'Repeat prompt button must exist');
    repeatBtn.click();
    assert.match(spokenUtterances[spokenUtterances.length - 1].text, /Full Name/);

    // Provide answer for step 1 (required name field)
    const activeInput = formAssistant.getElement().querySelector('.raawi-assistant-active-input') as HTMLInputElement;
    activeInput.value = 'Ahmad Al-Mansoor';
    activeInput.dispatchEvent(new win.Event('input', { bubbles: true }));

    // Step 2 is password field
    formAssistant.nextStep();
    const micBtn = formAssistant.getElement().querySelector('#raawi-assistant-mic-btn') as HTMLButtonElement;
    assert.ok(micBtn, 'Mic button must exist');
    // Password field must disable mic button
    assert.equal(micBtn.disabled, true);

    // Provide answer for step 2 (password field)
    const passInput = formAssistant.getElement().querySelector('.raawi-assistant-active-input') as HTMLInputElement;
    passInput.value = 'SecretP@ss123';
    passInput.dispatchEvent(new win.Event('input', { bubbles: true }));

    // Review step contains Cancel button
    formAssistant.nextStep();
    const reviewCancelBtn = formAssistant.getElement().querySelector('#raawi-assistant-review-cancel-btn') as HTMLButtonElement;
    assert.ok(reviewCancelBtn, 'Review step must contain Cancel button');
    reviewCancelBtn.click();
    assert.equal(formAssistant.isOpen(), false);
  });
});
