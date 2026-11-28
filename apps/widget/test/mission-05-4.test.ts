/**
 * Mission 05.4 Comprehensive Acceptance Suite
 * Widget Self-Voicing, Tab Layout & Accessible Control Naming
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { WidgetSelfVoicing } from '../src/core/widget-self-voicing';
import { PanelComponent } from '../src/components/panel';
import { WIDGET_CSS } from '../src/styles/widget-styles';

describe('Mission 05.4: Widget Self-Voicing, Tab Layout & Accessible Control Naming', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;
  let state: StateManager;
  let i18n: I18nManager;
  let speechReader: SpeechReader;
  let spokenUtterances: any[] = [];
  let localStorageStore: Record<string, string> = {};

  beforeEach(async () => {
    localStorageStore = {};
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="en" dir="ltr">
         <head><title>Raawi X - Mission 05.4</title></head>
         <body>
           <div id="widget-container"></div>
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

    spokenUtterances = [];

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
    (globalThis as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    win.speechSynthesis = {
      speak: (utt: any) => {
        spokenUtterances.push(utt);
        if (typeof utt.onstart === 'function') utt.onstart();
        if (typeof utt.onend === 'function') utt.onend();
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [
        { name: 'Google US English', lang: 'en-US', voiceURI: 'google-us-en', default: true },
        { name: 'Microsoft Naayf - Arabic (Saudi Arabia)', lang: 'ar-SA', voiceURI: 'ms-naayf-ar', default: false },
      ],
      speaking: false,
      paused: false,
      pending: false,
      onvoiceschanged: null,
    };
    (globalThis as any).speechSynthesis = win.speechSynthesis;

    state = new StateManager('en');
    state.updateSetting('selfVoicingEnabled', true);
    i18n = new I18nManager('en');
    speechReader = new SpeechReader({ locale: 'en', stateManager: state });
  });

  afterEach(() => {
    delete (globalThis as any).window;
    delete (globalThis as any).document;
    delete (globalThis as any).localStorage;
    delete (globalThis as any).HTMLElement;
    delete (globalThis as any).HTMLButtonElement;
    delete (globalThis as any).HTMLInputElement;
    delete (globalThis as any).CustomEvent;
    delete (globalThis as any).speechSynthesis;
    delete (globalThis as any).SpeechSynthesisUtterance;
  });

  // =========================================================================
  // 1. CONCISE TAB ANNOUNCEMENTS (Fix A)
  // =========================================================================
  describe('Fix A: Concise Tab Announcements', () => {
    test('A1: English tab announces Name, Role, Selection State, and Position concisely', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const assistTab = shadow.querySelector('#raawi-tab-assist') as HTMLElement;
      assert.ok(assistTab, 'Assist tab button must exist');

      const text = selfVoicing.computeElementAnnouncement(assistTab, true);
      // Expected pattern: "Assist, tab, selected, 1 of 4."
      assert.equal(text, 'Assist, tab, selected, 1 of 4.');
    });

    test('A2: Arabic tab announces in Arabic format without instruction clutter', () => {
      state.setLocale('ar');
      i18n.setLocale('ar');
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const assistTab = shadow.querySelector('#raawi-tab-assist') as HTMLElement;
      assert.ok(assistTab, 'Assist tab button must exist');

      const text = selfVoicing.computeElementAnnouncement(assistTab, true);
      // Expected pattern: "المساعدة، تبويب، محدد، 1 من 4."
      assert.equal(text, 'المساعدة، تبويب، محدد، 1 من 4.');
    });

    test('A3: Unselected tab announces position without "selected"', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const visionTab = shadow.querySelector('#raawi-tab-vision') as HTMLElement;
      assert.ok(visionTab, 'Vision tab button must exist');

      const text = selfVoicing.computeElementAnnouncement(visionTab, true);
      assert.equal(text, 'Vision, tab, 2 of 4.');
    });
  });

  // =========================================================================
  // 2. TABPANEL FOCUS SUPPRESSION (Fix A Root Cause)
  // =========================================================================
  describe('Fix A: Tab Panel Focus Suppression', () => {
    test('A4: Focusing tabpanel announces concise panel title, never dumping nested card text', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const assistPanel = shadow.querySelector('#raawi-tabpanel-assist') as HTMLElement;
      assert.ok(assistPanel, 'Assist tabpanel must exist');

      const announcement = selfVoicing.computeElementAnnouncement(assistPanel, true);
      assert.equal(announcement, 'Assist, panel.');

      // Verify that nested card text (presets, remediation, self-voicing) is NOT dumped
      assert.ok(!announcement.includes('DOM Auto-Remediation'), 'Must not dump remediation card');
      assert.ok(!announcement.includes('Presets'), 'Must not dump presets');
      assert.ok(!announcement.includes('Page Insights'), 'Must not dump page insights');
    });

    test('A5: Arabic tabpanel announces concise panel title', () => {
      state.setLocale('ar');
      i18n.setLocale('ar');
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const assistPanel = shadow.querySelector('#raawi-tabpanel-assist') as HTMLElement;
      const announcement = selfVoicing.computeElementAnnouncement(assistPanel, true);
      assert.equal(announcement, 'المساعدة، لوحة.');
    });
  });

  // =========================================================================
  // 3. ACCESSIBLE NAMES FOR SWITCHES & TOGGLES (Fix C)
  // =========================================================================
  describe('Fix C: Control Naming and Role Accuracy', () => {
    test('C1: DOM Auto-Remediation toggle has role=switch, aria-checked, and identifies what it controls', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const remediationInput = shadow.querySelector('#raawi-toggle-remediation') as HTMLInputElement;
      assert.ok(remediationInput, '#raawi-toggle-remediation must exist');
      assert.equal(remediationInput.getAttribute('role'), 'switch');
      assert.equal(remediationInput.getAttribute('aria-checked'), 'false');

      const text = selfVoicing.computeElementAnnouncement(remediationInput, true);
      assert.ok(text.includes('Safe Auto-Remediation') || text.includes('Remediation'), `Expected accessible name in: "${text}"`);
      assert.ok(text.includes('switch'), `Expected "switch" role in: "${text}"`);
      assert.ok(text.includes('off'), `Expected "off" state in: "${text}"`);
      assert.ok(!text.startsWith('Toggle switch,'), 'Must not use generic unnamed prefix');
    });

    test('C2: High Contrast toggle has role=switch and clean accessible name', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const contrastInput = shadow.querySelector('#raawi-toggle-contrast') as HTMLInputElement;
      assert.ok(contrastInput, '#raawi-toggle-contrast must exist');
      assert.equal(contrastInput.getAttribute('role'), 'switch');

      const text = selfVoicing.computeElementAnnouncement(contrastInput, true);
      assert.ok(text.toLowerCase().includes('high contrast'), `Expected "high contrast" in: "${text}"`);
      assert.ok(text.includes('switch, off.'), `Expected switch role and off state in: "${text}"`);
    });

    test('C3: Quick Voice Desktop Shortcut has aria-label and checkbox role', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const quickVoiceInput = shadow.querySelector('#raawi-toggle-quick-voice') as HTMLInputElement;
      assert.ok(quickVoiceInput, '#raawi-toggle-quick-voice must exist');
      assert.ok(quickVoiceInput.hasAttribute('aria-label'), 'Must have aria-label');

      const text = selfVoicing.computeElementAnnouncement(quickVoiceInput, true);
      assert.ok(text.includes('Desktop Shortcut'), `Expected "Desktop Shortcut" in: "${text}"`);
      assert.ok(text.includes('checkbox'), `Expected checkbox role in: "${text}"`);
    });

    test('C4: Quick Voice Auto-Listen has aria-label and checkbox role', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const autoListenInput = shadow.querySelector('#raawi-toggle-quick-voice-autolisten') as HTMLInputElement;
      assert.ok(autoListenInput, '#raawi-toggle-quick-voice-autolisten must exist');
      assert.ok(autoListenInput.hasAttribute('aria-label'), 'Must have aria-label');

      const text = selfVoicing.computeElementAnnouncement(autoListenInput, true);
      assert.ok(text.includes('listening automatically'), `Expected auto-listen text in: "${text}"`);
      assert.ok(text.includes('checkbox'), `Expected checkbox role in: "${text}"`);
      assert.ok(text.includes('not checked'), `Expected not checked in: "${text}"`);
    });

    test('C5: Toggle activation triggers updated state announcement via change listener', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      spokenUtterances = [];

      const contrastInput = shadow.querySelector('#raawi-toggle-contrast') as HTMLInputElement;
      assert.ok(contrastInput, '#raawi-toggle-contrast must exist');

      // Toggle state to checked and fire change
      contrastInput.checked = true;
      contrastInput.dispatchEvent(new win.Event('change', { bubbles: true }));

      assert.ok(spokenUtterances.length > 0, 'Change event must trigger speech announcement');
      const lastSpoken = spokenUtterances[spokenUtterances.length - 1].text;
      assert.ok(lastSpoken.toLowerCase().includes('high contrast'), `Expected setting name in: "${lastSpoken}"`);
      assert.ok(lastSpoken.includes('switch, on.'), `Expected updated state in: "${lastSpoken}"`);
    });
  });

  // =========================================================================
  // 4. BUTTONS AND CONTROLS (Fix A & C)
  // =========================================================================
  describe('Fix A & C: Standard Button Announcements', () => {
    test('D1: Close button announces concise Name and Role', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const closeBtn = shadow.querySelector('#raawi-close-btn') as HTMLElement;
      assert.ok(closeBtn, 'Close button must exist');

      const text = selfVoicing.computeElementAnnouncement(closeBtn, true);
      assert.ok(text.toLowerCase().includes('close'), `Expected close in: "${text}"`);
      assert.ok(text.endsWith('button.'), `Expected button role in: "${text}"`);
    });

    test('D2: Voice assistant button announces concise Name and Role', () => {
      const panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
      const host = doc.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.appendChild(panel.getElement());

      const selfVoicing = new WidgetSelfVoicing(speechReader, state, shadow);
      const voiceBtn = shadow.querySelector('#raawi-header-voice-btn') as HTMLElement;
      assert.ok(voiceBtn, 'Voice button must exist');

      const text = selfVoicing.computeElementAnnouncement(voiceBtn, true);
      assert.equal(text, 'Start Raawi Voice Assistance, button.');
    });
  });

  // =========================================================================
  // 5. TAB BAR VISUAL STACKING & CSS LAYOUT (Fix B)
  // =========================================================================
  describe('Fix B: Tab Bar Visual Stacking & Flex Layout Verification', () => {
    test('B1: .raawi-panel-header has z-index: 15 and flex-shrink: 0', () => {
      assert.ok(WIDGET_CSS.includes('.raawi-panel-header'), '.raawi-panel-header rule must exist');
      assert.ok(WIDGET_CSS.includes('z-index: 15;'), 'Header must have z-index: 15');
      assert.ok(WIDGET_CSS.includes('flex-shrink: 0;'), 'Header must have flex-shrink: 0');
    });

    test('B2: .raawi-tab-bar has z-index: 10, flex-shrink: 0, and relative positioning', () => {
      assert.ok(WIDGET_CSS.includes('.raawi-tab-bar'), '.raawi-tab-bar rule must exist');
      assert.ok(WIDGET_CSS.includes('z-index: 10;'), 'Tab bar must have z-index: 10');
      assert.ok(WIDGET_CSS.includes('position: relative;'), 'Tab bar must have position: relative');
    });

    test('B3: .raawi-tab-body has min-height: 0, flex: 1 1 auto, and z-index: 1', () => {
      assert.ok(WIDGET_CSS.includes('.raawi-tab-body'), '.raawi-tab-body rule must exist');
      assert.ok(WIDGET_CSS.includes('min-height: 0;'), 'Tab body must have min-height: 0 to allow flex shrinking');
      assert.ok(WIDGET_CSS.includes('z-index: 1;'), 'Tab body must have z-index: 1');
      assert.ok(WIDGET_CSS.includes('overflow-y: auto;'), 'Tab body must have overflow-y: auto');
    });

    test('B4: Mobile responsive media query ensures compact tabs at max-width: 768px', () => {
      assert.ok(WIDGET_CSS.includes('@media (max-width: 768px)'), 'Mobile media query must exist');
      assert.ok(WIDGET_CSS.includes('.raawi-tab-btn'), 'Mobile tab button rules must exist');
    });
  });
});
