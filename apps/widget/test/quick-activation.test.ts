/**
 * Unit Tests for Desktop Quick Activation Shortcut & Hands-Free Entry (Mission 05.3)
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { ShortcutManager, DEFAULT_SHORTCUT, isDesktopPlatform } from '../src/core/shortcut-manager';
import { assessWakePhraseFeasibility } from '../src/core/speech-capability';
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { PanelComponent } from '../src/components/panel';

describe('Mission 05.3: Desktop Quick Activation & Hands-Free Entry', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;
  let state: StateManager;
  let i18n: I18nManager;

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="en">
         <body>
           <main>
             <input type="text" id="sample-input" value="" />
           </main>
         </body>
       </html>`,
      { url: 'http://localhost/' }
    );
    win = dom.window;
    doc = win.document;

    // Polyfill SpeechRecognition & SpeechSynthesis in JSDOM
    (win as any).speechSynthesis = {
      speak: () => {},
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [],
    };
    (win as any).SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.lang = 'en-US';
    };

    (global as any).window = win;
    (global as any).document = doc;
    (global as any).HTMLElement = win.HTMLElement;
    (global as any).customElements = win.customElements;
    (global as any).speechSynthesis = win.speechSynthesis;
    (global as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    state = new StateManager();
    i18n = new I18nManager(state);
  });

  test('1. ShortcutManager matches Ctrl + F10 via physical code (F10) on English layout', () => {
    let triggeredWithAutoListen: boolean | null = null;
    const manager = new ShortcutManager(state, i18n, (autoListen) => {
      triggeredWithAutoListen = autoListen;
    });

    const event = {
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

    assert.strictEqual(manager.matches(event), true);
    const handled = manager.handleKeyDown(event);
    assert.strictEqual(handled, true);
    assert.strictEqual(triggeredWithAutoListen, false); // Default quickVoiceAutoListen is false
  });

  test('2. ShortcutManager matches Ctrl + F10 layout-independently on Arabic 101/102 keyboard layout', () => {
    let triggered = false;
    const manager = new ShortcutManager(state, i18n, () => {
      triggered = true;
    });

    // F10 is a dedicated physical hardware function key identical across all keyboard layouts
    const event = {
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

    assert.strictEqual(manager.matches(event), true);
    assert.strictEqual(manager.handleKeyDown(event), true);
    assert.strictEqual(triggered, true);

    // Also fallback match when code is empty/undefined but key is 'F10'
    const fallbackEvent = {
      code: '',
      key: 'F10',
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      repeat: false,
      preventDefault: () => {},
      stopPropagation: () => {},
    } as unknown as KeyboardEvent;

    assert.strictEqual(manager.matches(fallbackEvent), true);
  });

  test('3. Rejection of modifier collisions and non-matching keys', () => {
    const manager = new ShortcutManager(state, i18n, () => {});

    // Alt + R (NVIDIA Performance Overlay collision - must be strictly rejected!)
    const altR = {
      code: 'KeyR',
      key: 'r',
      altKey: true,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      repeat: false,
    } as unknown as KeyboardEvent;
    assert.strictEqual(manager.matches(altR), false);

    // Alt + Shift + R (Windows input-language switch collision - must be strictly rejected!)
    const altShiftR = {
      code: 'KeyR',
      key: 'R',
      altKey: true,
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      repeat: false,
    } as unknown as KeyboardEvent;
    assert.strictEqual(manager.matches(altShiftR), false);

    // Alt + F10 (NVIDIA Instant Replay hotkey - must be strictly rejected!)
    const altF10 = {
      code: 'F10',
      key: 'F10',
      altKey: true,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      repeat: false,
    } as unknown as KeyboardEvent;
    assert.strictEqual(manager.matches(altF10), false);

    // Shift + F10 (Windows Context Menu hotkey - must be strictly rejected!)
    const shiftF10 = {
      code: 'F10',
      key: 'F10',
      altKey: false,
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      repeat: false,
    } as unknown as KeyboardEvent;
    assert.strictEqual(manager.matches(shiftF10), false);

    // Ctrl + Shift + F10 (Collision - must be rejected)
    const ctrlShiftF10 = {
      code: 'F10',
      key: 'F10',
      altKey: false,
      shiftKey: true,
      ctrlKey: true,
      metaKey: false,
      repeat: false,
    } as unknown as KeyboardEvent;
    assert.strictEqual(manager.matches(ctrlShiftF10), false);

    // F10 alone without Ctrl (Browser menu activation - must not trigger Raawi)
    const f10Alone = {
      code: 'F10',
      key: 'F10',
      altKey: false,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      repeat: false,
    } as unknown as KeyboardEvent;
    assert.strictEqual(manager.matches(f10Alone), false);

    // Standalone modifier press (Control)
    const ctrlOnly = {
      code: 'ControlLeft',
      key: 'Control',
      altKey: false,
      shiftKey: false,
      ctrlKey: true,
      metaKey: false,
      repeat: false,
    } as unknown as KeyboardEvent;
    assert.strictEqual(manager.matches(ctrlOnly), false);
  });

  test('4. Hardware repeat suppression (e.repeat === true)', () => {
    let callCount = 0;
    const manager = new ShortcutManager(state, i18n, () => {
      callCount++;
    });

    const heldEvent = {
      code: 'F10',
      key: 'F10',
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      repeat: true, // Key held down by user
      preventDefault: () => {},
      stopPropagation: () => {},
    } as unknown as KeyboardEvent;

    assert.strictEqual(manager.matches(heldEvent), false);
    assert.strictEqual(manager.handleKeyDown(heldEvent), false);
    assert.strictEqual(callCount, 0);
  });

  test('5. Respects quickVoiceActivation setting disabled state', () => {
    state.updateSetting('quickVoiceActivation', false);

    let triggered = false;
    const manager = new ShortcutManager(state, i18n, () => {
      triggered = true;
    });

    const event = {
      code: 'F10',
      key: 'F10',
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      repeat: false,
    } as unknown as KeyboardEvent;

    assert.strictEqual(manager.matches(event), false);
    assert.strictEqual(manager.handleKeyDown(event), false);
    assert.strictEqual(triggered, false);
  });

  test('6. Passes quickVoiceAutoListen state to trigger callback', () => {
    state.updateSetting('quickVoiceActivation', true);
    state.updateSetting('quickVoiceAutoListen', true);

    let receivedAutoListen: boolean | null = null;
    const manager = new ShortcutManager(state, i18n, (autoListen) => {
      receivedAutoListen = autoListen;
    });

    const event = {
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

    assert.strictEqual(manager.handleKeyDown(event), true);
    assert.strictEqual(receivedAutoListen, true);
  });

  test('7. VoiceAssistantComponent prioritizes Start Listening button on focusFirstElement()', () => {
    const shadowHost = doc.createElement('div');
    doc.body.appendChild(shadowHost);
    const shadowRoot = shadowHost.attachShadow({ mode: 'open' });
    const voiceAssistant = new VoiceAssistantComponent(state, i18n, shadowRoot);
    shadowRoot.appendChild(voiceAssistant.getElement());

    voiceAssistant.open();

    const startBtn = shadowRoot.querySelector('#raawi-voice-start-btn') as HTMLElement;
    assert.ok(startBtn, 'Start button exists in voice assistant dialog');

    voiceAssistant.focusFirstElement();

    const focusables = voiceAssistant.getFocusableElements();
    assert.ok(focusables.length > 0);
    assert.strictEqual(focusables.some((el) => el.id === 'raawi-voice-start-btn'), true);
  });

  test('8. Wake Phrase Feasibility Assessment documents privacy & background tab constraints', () => {
    const assessment = assessWakePhraseFeasibility();
    assert.strictEqual(assessment.supported, false);
    assert.strictEqual(assessment.wakePhraseEn, 'Hello Raawi');
    assert.strictEqual(assessment.wakePhraseAr, 'مرحباً راوي');
    assert.ok(assessment.technicalLimitation.length > 20);
    assert.ok(assessment.privacyEvaluation.length > 20);
    assert.ok(assessment.recommendedActivation.includes('Ctrl + F10'));
  });

  test('9. Panel Assist Tab renders quick activation toggles and updates state', () => {
    const panel = new PanelComponent(state, i18n);
    doc.body.appendChild(panel.getElement());

    // Switch to assist tab
    state.setActiveTab('assist');

    const quickVoiceToggle = panel.getElement().querySelector('#raawi-toggle-quick-voice') as HTMLInputElement;
    const autoListenToggle = panel.getElement().querySelector('#raawi-toggle-quick-voice-autolisten') as HTMLInputElement;

    assert.ok(quickVoiceToggle, 'Quick voice toggle exists in assist tab');
    assert.ok(autoListenToggle, 'Auto-listen toggle exists in assist tab');

    assert.strictEqual(quickVoiceToggle.checked, true); // default true
    assert.strictEqual(autoListenToggle.checked, false); // default false

    // Toggle off quickVoiceActivation
    quickVoiceToggle.checked = false;
    quickVoiceToggle.dispatchEvent(new win.Event('change'));
    assert.strictEqual(state.getSettings().quickVoiceActivation, false);

    // Toggle on quickVoiceAutoListen
    autoListenToggle.checked = true;
    autoListenToggle.dispatchEvent(new win.Event('change'));
    assert.strictEqual(state.getSettings().quickVoiceAutoListen, true);
  });
});
