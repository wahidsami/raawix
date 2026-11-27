/**
 * Unit Tests for Voice Processing Privacy & Sensitive-Data Protection (Mission 05.2-A)
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { detectSpeechCapabilities, isSensitiveFormField } from '../src/core/speech-capability';
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { GuidedFormAssistant } from '../src/components/guided-form-assistant';
import { PanelComponent } from '../src/components/panel';

describe('Mission 05.2-A: Voice Privacy & Sensitive Form Input Protection', () => {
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

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="en">
         <body>
           <main>
             <form id="test-form">
               <label for="name-field">Full Name</label>
               <input type="text" id="name-field" name="fullName" required />

               <label for="nid-field">National ID Number</label>
               <input type="text" id="nid-field" name="national_id" required />

               <label for="pass-field">User Password</label>
               <input type="password" id="pass-field" name="password" required />

               <label for="iqama-field">رقم الإقامة</label>
               <input type="text" id="iqama-field" name="iqama_number" />

               <label for="card-field">Credit Card Number</label>
               <input type="text" id="card-field" name="creditCardNumber" autocomplete="cc-number" />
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

    // TTS mock
    win.SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.lang = 'en-US';
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    };
    (global as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    win.speechSynthesis = {
      speak: (utt: any) => {
        if (utt.onstart) utt.onstart();
        setTimeout(() => {
          if (utt.onend) utt.onend();
        }, 5);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [{ voiceURI: 'voice-1', name: 'Voice 1', lang: 'en-US', default: true }],
      onvoiceschanged: null,
    };

    // Standard Web Speech API Mock (browser-managed, no processLocally)
    win.SpeechRecognition = function (this: any) {
      this.continuous = false;
      this.interimResults = false;
      this.lang = 'en-US';
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.started = false;
      this.aborted = false;
      this.stopped = false;

      this.start = () => {
        this.started = true;
        if (this.onstart) this.onstart();
      };
      this.stop = () => {
        this.stopped = true;
        if (this.onend) this.onend();
      };
      this.abort = () => {
        this.aborted = true;
        if (this.onend) this.onend();
      };
    };
    (global as any).SpeechRecognition = win.SpeechRecognition;

    state = new StateManager('en');
    i18n = new I18nManager('en');
    speechReader = new SpeechReader({ locale: 'en' });

    container = doc.createElement('div');
    doc.body.appendChild(container);
    shadowRoot = container.attachShadow({ mode: 'open' });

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

    shadowRoot.appendChild(panel.getElement());
    shadowRoot.appendChild(formAssistant.getElement());
    shadowRoot.appendChild(voiceAssistant.getElement());
  });

  test('detectSpeechCapabilities correctly classifies speech synthesis and recognition modes', () => {
    // 1. Standard environment with mock SpeechRecognition -> browser-managed
    const capsStandard = detectSpeechCapabilities();
    assert.equal(capsStandard.synthesisSupported, true);
    assert.equal(capsStandard.recognitionSupported, true);
    assert.equal(capsStandard.recognitionMode, 'browser-managed');

    // 2. Verified on-device recognition via processLocally flag
    win.SpeechRecognition.prototype.processLocally = true;
    const capsOnDevice = detectSpeechCapabilities();
    assert.equal(capsOnDevice.recognitionMode, 'on-device');
    delete win.SpeechRecognition.prototype.processLocally;

    // 3. Unavailable recognition
    const savedRec = win.SpeechRecognition;
    delete win.SpeechRecognition;
    delete (win as any).webkitSpeechRecognition;
    const capsUnavailable = detectSpeechCapabilities();
    assert.equal(capsUnavailable.recognitionSupported, false);
    assert.equal(capsUnavailable.recognitionMode, 'unavailable');
    win.SpeechRecognition = savedRec;
  });

  test('isSensitiveFormField identifies passwords, national ID, passport, credit card and Arabic variants', () => {
    // Passwords
    assert.equal(isSensitiveFormField({ type: 'password', name: 'user_pass' }), true);
    assert.equal(isSensitiveFormField({ type: 'text', name: 'pwd' }), true);
    assert.equal(isSensitiveFormField({ type: 'text', label: 'كلمة المرور' }), true);

    // National ID, Civil ID, Iqama, SSN
    assert.equal(isSensitiveFormField({ name: 'national_id' }), true);
    assert.equal(isSensitiveFormField({ id: 'civil_id_number' }), true);
    assert.equal(isSensitiveFormField({ name: 'iqama_no' }), true);
    assert.equal(isSensitiveFormField({ label: 'رقم الهوية الوطنية' }), true);
    assert.equal(isSensitiveFormField({ label: 'السجل المدني' }), true);
    assert.equal(isSensitiveFormField({ label: 'رقم الإقامة' }), true);
    assert.equal(isSensitiveFormField({ name: 'ssn' }), true);

    // Passport
    assert.equal(isSensitiveFormField({ name: 'passport_number' }), true);
    assert.equal(isSensitiveFormField({ label: 'جواز السفر' }), true);
    assert.equal(isSensitiveFormField({ label: 'رقم الجواز' }), true);

    // Credit cards, CVV, IBAN
    assert.equal(isSensitiveFormField({ autocomplete: 'cc-number' }), true);
    assert.equal(isSensitiveFormField({ name: 'credit_card' }), true);
    assert.equal(isSensitiveFormField({ name: 'cvv' }), true);
    assert.equal(isSensitiveFormField({ name: 'iban' }), true);
    assert.equal(isSensitiveFormField({ label: 'بطاقة الائتمان' }), true);
    assert.equal(isSensitiveFormField({ label: 'الآيبان' }), true);

    // Non-sensitive fields
    assert.equal(isSensitiveFormField({ type: 'text', name: 'fullName', label: 'Full Name' }), false);
    assert.equal(isSensitiveFormField({ type: 'email', name: 'email', label: 'Email Address' }), false);
    assert.equal(isSensitiveFormField({ type: 'tel', name: 'phone', label: 'Phone Number' }), false);
    assert.equal(isSensitiveFormField({ type: 'text', name: 'city', label: 'المدينة' }), false);
  });

  test('VoiceAssistantComponent displays honest privacy messaging and never false local-only claims', () => {
    voiceAssistant.open();
    const noticeEl = voiceAssistant.getElement().querySelector('#raawi-voice-privacy-notice');
    assert.ok(noticeEl, 'Privacy notice element should exist in Voice Assistant');

    const noticeText = noticeEl.textContent || '';
    // Must NOT contain unconditional false claim
    assert.ok(!noticeText.includes('Voice processing is handled entirely in your browser using native Web Speech APIs'));
    assert.ok(!noticeText.includes('No audio is recorded or sent to external servers'));

    // Must contain honest browser-managed disclosure
    assert.ok(noticeText.includes('external speech recognition service'));

    // Test in Arabic
    i18n.setLocale('ar');
    state.setLocale('ar');
    const arNoticeEl = voiceAssistant.getElement().querySelector('#raawi-voice-privacy-notice');
    const arNoticeText = arNoticeEl?.textContent || '';
    assert.ok(!arNoticeText.includes('تتم معالجة الصوت بالكامل داخل متصفحك'));
    assert.ok(arNoticeText.includes('خدمة خارجية للتعرف على الصوت'));
  });

  test('GuidedFormAssistant disables voice microphone on sensitive fields and displays privacy warning', () => {
    i18n.setLocale('en');
    state.setLocale('en');
    formAssistant.open();

    // Step 0: Full Name (Non-sensitive)
    const micBtn0 = formAssistant.getElement().querySelector('#raawi-assistant-mic-btn') as HTMLButtonElement;
    assert.ok(micBtn0, 'Mic button should exist');
    assert.equal(micBtn0.disabled, false, 'Mic should be enabled on non-sensitive Full Name field');
    const warning0 = formAssistant.getElement().querySelector('#raawi-assistant-sensitive-warning');
    assert.equal(warning0, null, 'No sensitive warning on Full Name');

    // Fill Step 0 and advance to Step 1
    const activeInput0 = formAssistant.getElement().querySelector('.raawi-assistant-active-input') as HTMLInputElement;
    if (activeInput0) activeInput0.value = 'John Doe';
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();

    // Step 1: National ID (Sensitive)
    const micBtn1 = formAssistant.getElement().querySelector('#raawi-assistant-mic-btn') as HTMLButtonElement;
    assert.equal(micBtn1.disabled, true, 'Mic should be disabled on National ID field');
    const warning1 = formAssistant.getElement().querySelector('#raawi-assistant-sensitive-warning');
    assert.ok(warning1, 'Sensitive warning notice must be displayed for National ID');
    assert.ok(warning1.textContent?.includes('Voice input is disabled for this sensitive field'));

    // Fill Step 1 and advance to Step 2
    const activeInput1 = formAssistant.getElement().querySelector('.raawi-assistant-active-input') as HTMLInputElement;
    if (activeInput1) activeInput1.value = '1098765432';
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();

    // Step 2: Password (Sensitive)
    const micBtn2 = formAssistant.getElement().querySelector('#raawi-assistant-mic-btn') as HTMLButtonElement;
    assert.equal(micBtn2.disabled, true, 'Mic should be disabled on Password field');

    // Fill Step 2 and advance to Step 3
    const activeInput2 = formAssistant.getElement().querySelector('.raawi-assistant-active-input') as HTMLInputElement;
    if (activeInput2) activeInput2.value = 'Pass@1234';
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();

    // Step 3: Iqama (Sensitive Arabic variant)
    const micBtn3 = formAssistant.getElement().querySelector('#raawi-assistant-mic-btn') as HTMLButtonElement;
    assert.equal(micBtn3.disabled, true, 'Mic should be disabled on Iqama field');

    // Advance to Step 4: Credit Card (Sensitive)
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();
    const micBtn4 = formAssistant.getElement().querySelector('#raawi-assistant-mic-btn') as HTMLButtonElement;
    assert.equal(micBtn4.disabled, true, 'Mic should be disabled on Credit Card field');

    // Footer notice in GuidedFormAssistant must also be honest
    const footerNotice = formAssistant.getElement().querySelector('#raawi-assistant-privacy-notice');
    assert.ok(footerNotice, 'Footer privacy notice should exist');
    assert.ok(!footerNotice.textContent?.includes('Voice processing is handled entirely in your browser'));
    assert.ok(footerNotice.textContent?.includes('external speech recognition service'));
  });

  test('Review step masks sensitive fields and requires explicit consent before unmasking', () => {
    i18n.setLocale('en');
    state.setLocale('en');
    formAssistant.open();

    // Fill answers through form wizard
    const input0 = formAssistant.getElement().querySelector('.raawi-assistant-active-input') as HTMLInputElement;
    if (input0) input0.value = 'John Doe';
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();

    const input1 = formAssistant.getElement().querySelector('.raawi-assistant-active-input') as HTMLInputElement;
    if (input1) input1.value = '1098765432';
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();

    const input2 = formAssistant.getElement().querySelector('.raawi-assistant-active-input') as HTMLInputElement;
    if (input2) input2.value = 'SuperSecret123';
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();

    // Iqama step (optional)
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();

    // Credit card step (optional) -> advances to Review Screen
    (formAssistant.getElement().querySelector('#raawi-assistant-next-btn') as HTMLButtonElement)?.click();

    // On Review Screen:
    const reviewContent = formAssistant.getElement().innerHTML;
    // Password and National ID must be masked
    assert.ok(reviewContent.includes('••••••••'), 'Sensitive data must be masked by default in review');
    assert.ok(!reviewContent.includes('SuperSecret123'), 'Secret password must not be visible unmasked without consent');

    // Consent checkbox exists
    const consentChk = formAssistant.getElement().querySelector('#raawi-assistant-consent-chk') as HTMLInputElement;
    assert.ok(consentChk, 'Explicit consent checkbox must be present in review step');
    assert.equal(consentChk.checked, false, 'Consent must default to unchecked');
  });

  test('Microphone is immediately aborted and cleared on close/exit', () => {
    formAssistant.open();
    // Start listening on non-sensitive step
    const micBtn = formAssistant.getElement().querySelector('#raawi-assistant-mic-btn') as HTMLButtonElement;
    micBtn.click();

    // Close assistant modal
    formAssistant.close();
    assert.equal(formAssistant.isOpen(), false);
    // Closing should guarantee listening is false
    assert.equal((formAssistant as any).isListening, false);
    assert.equal((formAssistant as any).speechRecognition, null);
  });
});
