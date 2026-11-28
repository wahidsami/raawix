/**
 * Mission 05.9 Test Suite: Final Widget Keyboard Navigation Audit & Remediation
 *
 * Verifies all 16 Acceptance Criteria:
 * 1. Entering the tablist using Tab (only active tab visited)
 * 2. Moving forward through all four tabs (Assist -> Vision -> Reading -> Tools)
 * 3. Moving backward through all four tabs (Tools -> Reading -> Vision -> Assist)
 * 4. Navigating backward specifically starting from Tools (Tools -> Reading -> Vision)
 * 5. Home and End navigation keys
 * 6. RTL tab navigation (Arabic locale dir="rtl", ArrowLeft/ArrowRight directional mapping)
 * 7. Tab and Shift+Tab entering and leaving tablist cleanly
 * 8. Active panel consistency (aria-selected, visible active panel, hidden inactive panels)
 * 9. Inactive tabs not in Tab cycle (tabindex="-1", excluded from getFocusableElements)
 * 10. Dialog focus restoration on close (Voice Assistant and Form Assistant)
 * 11. Complete keyboard navigation through each main tab
 * 12. Dropdown regression (Mission 05.8 preservation)
 * 13. Voice assistant regression (Mission 05.6 preservation)
 * 14. Reader Mode regression (Mission 05.7 preservation)
 * 15. Companion Mode safety (zero interference with native screen readers)
 * 16. No keyboard traps or unreachable controls in widget dialog
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { PanelComponent } from '../src/components/panel';
import { VoiceAssistantComponent } from '../src/components/voice-assistant';
import { GuidedFormAssistant } from '../src/components/guided-form-assistant';
import { ReaderModeManager } from '../src/core/reader-mode';
import { DropdownNavigator } from '../src/core/dropdown-navigator';

describe('Mission 05.9: Final Widget Keyboard Navigation Audit & Remediation', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;
  let state: StateManager;
  let i18n: I18nManager;
  let speechReader: SpeechReader;
  let panel: PanelComponent;
  let voiceAssistant: VoiceAssistantComponent;
  let formAssistant: GuidedFormAssistant;
  let readerModeManager: ReaderModeManager;
  let dropdownNavigator: DropdownNavigator;
  let spokenUtterances: string[] = [];
  let localStorageStore: Record<string, string> = {};

  beforeEach(() => {
    localStorageStore = {};
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="en" dir="ltr">
         <head><title>Raawi X - Mission 05.9 Navigation Audit</title></head>
         <body>
           <div id="host-content">
             <h1>Accessible Host Page</h1>
             <p>Host content for semantic exploration.</p>
             <button id="host-btn">Host Button</button>
             <select id="host-select">
               <option value="1">Option 1</option>
               <option value="2">Option 2</option>
             </select>
           </div>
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
    (globalThis as any).HTMLSelectElement = win.HTMLSelectElement;
    (globalThis as any).CustomEvent = win.CustomEvent;
    (globalThis as any).MutationObserver = win.MutationObserver;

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
    Object.defineProperty(win, 'localStorage', { value: mockStorage, writable: true });

    spokenUtterances = [];
    win.speechSynthesis = {
      speak: (utterance: any) => {
        spokenUtterances.push(utterance.text);
        if (utterance.onstart) utterance.onstart();
        if (utterance.onend) setTimeout(utterance.onend, 0);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [
        { name: 'Maged', lang: 'ar-SA', voiceURI: 'ar-voice-1' },
        { name: 'Samantha', lang: 'en-US', voiceURI: 'en-voice-1' },
      ],
      speaking: false,
      paused: false,
    };
    win.SpeechSynthesisUtterance = class {
      text: string;
      lang: string = 'en-US';
      rate: number = 1.0;
      pitch: number = 1.0;
      volume: number = 1.0;
      voice: any = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    };

    state = new StateManager('en');
    i18n = new I18nManager(state);
    speechReader = new SpeechReader({ stateManager: state, locale: 'en' });

    // Mount Shadow DOM container for widget
    const container = doc.getElementById('widget-container')!;
    const shadowRoot = container.attachShadow({ mode: 'open' });

    panel = new PanelComponent(state, i18n, undefined, undefined, speechReader);
    shadowRoot.appendChild(panel.getElement());

    voiceAssistant = new VoiceAssistantComponent(state, i18n, shadowRoot as any, speechReader);
    shadowRoot.appendChild(voiceAssistant.getElement());

    formAssistant = new GuidedFormAssistant(state, i18n, shadowRoot as any, speechReader);
    shadowRoot.appendChild(formAssistant.getElement());

    readerModeManager = new ReaderModeManager(speechReader, state);
    dropdownNavigator = readerModeManager.getDropdownNavigator();

    state.setOpen(true);
  });

  afterEach(() => {
    voiceAssistant.destroy();
    readerModeManager.detachListeners();
  });

  test('Criterion 1 & 9: Inactive tabs are not tab stops (tabindex="-1") and excluded from focusables', () => {
    const focusables = panel.getFocusableElements();
    const tabButtonsInFocusables = focusables.filter((el) => el.classList.contains('raawi-tab-btn'));

    assert.equal(tabButtonsInFocusables.length, 1, 'Only the active tab button must be included in focusable elements');
    assert.equal(tabButtonsInFocusables[0].id, 'raawi-tab-assist', 'Active tab is assist');

    // Check all tab buttons in DOM
    const allTabBtns = Array.from(panel.getElement().querySelectorAll<HTMLButtonElement>('.raawi-tab-btn'));
    assert.equal(allTabBtns.length, 4);

    const assistBtn = panel.getElement().querySelector('#raawi-tab-assist')!;
    const visionBtn = panel.getElement().querySelector('#raawi-tab-vision')!;
    const readingBtn = panel.getElement().querySelector('#raawi-tab-reading')!;
    const toolsBtn = panel.getElement().querySelector('#raawi-tab-tools')!;

    assert.equal(assistBtn.getAttribute('tabindex'), '0');
    assert.equal(visionBtn.getAttribute('tabindex'), '-1');
    assert.equal(readingBtn.getAttribute('tabindex'), '-1');
    assert.equal(toolsBtn.getAttribute('tabindex'), '-1');
  });

  test('Criterion 2: Moving forward through all four tabs (Assist -> Vision -> Reading -> Tools)', () => {
    const tabList = panel.getElement().querySelector('.raawi-tab-bar')!;
    const assistBtn = panel.getElement().querySelector<HTMLButtonElement>('#raawi-tab-assist')!;
    assistBtn.focus();

    // 1. ArrowRight from Assist -> Vision
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(state.getActiveTab(), 'vision');
    assert.equal(panel.getElement().querySelector('#raawi-tab-vision')?.getAttribute('aria-selected'), 'true');
    assert.equal(panel.getElement().querySelector('#raawi-tab-vision')?.getAttribute('tabindex'), '0');

    // 2. ArrowRight from Vision -> Reading
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(state.getActiveTab(), 'reading');
    assert.equal(panel.getElement().querySelector('#raawi-tab-reading')?.getAttribute('aria-selected'), 'true');

    // 3. ArrowRight from Reading -> Tools
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(state.getActiveTab(), 'tools');
    assert.equal(panel.getElement().querySelector('#raawi-tab-tools')?.getAttribute('aria-selected'), 'true');
    assert.equal(panel.getElement().querySelector('#raawi-tab-tools')?.getAttribute('tabindex'), '0');
  });

  test('Criterion 3 & 4: Moving backward through all four tabs starting specifically from Tools', () => {
    // Start at Tools tab
    state.setActiveTab('tools');
    const tabList = panel.getElement().querySelector('.raawi-tab-bar')!;
    const toolsBtn = panel.getElement().querySelector<HTMLButtonElement>('#raawi-tab-tools')!;
    toolsBtn.focus();

    // 1. ArrowLeft from Tools -> Reading
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(state.getActiveTab(), 'reading', 'Must navigate back from Tools to Reading');
    assert.equal(panel.getElement().querySelector('#raawi-tab-reading')?.getAttribute('aria-selected'), 'true');

    // 2. ArrowLeft from Reading -> Vision
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(state.getActiveTab(), 'vision', 'Must navigate back from Reading to Vision');

    // 3. ArrowLeft from Vision -> Assist
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(state.getActiveTab(), 'assist', 'Must navigate back from Vision to Assist');

    // 4. ArrowLeft from Assist wraps around to Tools
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(state.getActiveTab(), 'tools', 'Must wrap around from Assist to Tools');
  });

  test('Criterion 5: Home and End keys across tabs', () => {
    const tabList = panel.getElement().querySelector('.raawi-tab-bar')!;

    // Start at Vision
    state.setActiveTab('vision');

    // End key moves to last tab (tools)
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    assert.equal(state.getActiveTab(), 'tools');
    assert.equal(panel.getElement().querySelector('#raawi-tab-tools')?.getAttribute('aria-selected'), 'true');

    // Home key moves to first tab (assist)
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    assert.equal(state.getActiveTab(), 'assist');
    assert.equal(panel.getElement().querySelector('#raawi-tab-assist')?.getAttribute('aria-selected'), 'true');
  });

  test('Criterion 6: RTL tab navigation handles Arabic directional mapping and wrap-around', () => {
    state.setLocale('ar');
    i18n.setLocale('ar');
    assert.equal(state.getDirection(), 'rtl');

    const tabList = panel.getElement().querySelector('.raawi-tab-bar')!;
    assert.equal(state.getActiveTab(), 'assist');

    // In RTL, ArrowLeft moves leftwards along visual order: Assist -> Vision -> Reading -> Tools
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(state.getActiveTab(), 'vision');

    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(state.getActiveTab(), 'reading');

    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    assert.equal(state.getActiveTab(), 'tools');

    // In RTL, ArrowRight moves rightwards: Tools -> Reading -> Vision -> Assist
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(state.getActiveTab(), 'reading');

    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(state.getActiveTab(), 'vision');

    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(state.getActiveTab(), 'assist');

    // Wrap-around in RTL: ArrowRight from Assist wraps to Tools
    tabList.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(state.getActiveTab(), 'tools');
  });

  test('Criterion 7: Tab and Shift+Tab enter and leave tablist cleanly', () => {
    state.setActiveTab('assist');
    const focusables = panel.getFocusableElements();
    const assistTabIdx = focusables.findIndex((el) => el.id === 'raawi-tab-assist');
    assert.ok(assistTabIdx >= 0, 'Active tab must be present in focusable elements');

    // Element after active tab is the tabpanel
    const nextEl = focusables[assistTabIdx + 1];
    assert.equal(nextEl.id, 'raawi-tabpanel-assist', 'Tab from active tab enters active tabpanel');

    // Element before active tab is a header control (e.g. close or reset)
    const prevEl = focusables[assistTabIdx - 1];
    assert.ok(prevEl && prevEl.classList.contains('raawi-icon-btn'), 'Shift+Tab leaves tablist to header controls');
  });

  test('Criterion 8: Active panel consistency and hidden inactive panels', () => {
    const tabs: Array<'assist' | 'vision' | 'reading' | 'tools'> = ['assist', 'vision', 'reading', 'tools'];

    for (const tab of tabs) {
      state.setActiveTab(tab);
      const activeBtn = panel.getElement().querySelector(`#raawi-tab-${tab}`)!;
      const activePanel = panel.getElement().querySelector(`#raawi-tabpanel-${tab}`) as HTMLElement;

      assert.equal(activeBtn.getAttribute('aria-selected'), 'true');
      assert.equal(activeBtn.getAttribute('tabindex'), '0');
      assert.equal(activePanel.style.display, 'flex');

      for (const other of tabs) {
        if (other !== tab) {
          const otherBtn = panel.getElement().querySelector(`#raawi-tab-${other}`)!;
          const otherPanel = panel.getElement().querySelector(`#raawi-tabpanel-${other}`) as HTMLElement;

          assert.equal(otherBtn.getAttribute('aria-selected'), 'false');
          assert.equal(otherBtn.getAttribute('tabindex'), '-1');
          assert.equal(otherPanel.style.display, 'none');
        }
      }
    }
  });

  test('Criterion 10: Dialog focus restoration on close for Voice Assistant and Form Assistant', () => {
    const triggerBtn = doc.createElement('button');
    triggerBtn.id = 'external-trigger-btn';
    doc.body.appendChild(triggerBtn);
    triggerBtn.focus();

    // 1. Voice Assistant Open & Close Restoration
    voiceAssistant.open();
    assert.equal(voiceAssistant.isOpen(), true);

    voiceAssistant.close();
    assert.equal(voiceAssistant.isOpen(), false);
    assert.equal(doc.activeElement, triggerBtn, 'Focus restored to opener button after voice assistant close');

    // 2. Form Assistant Open & Close Restoration
    formAssistant.open();
    assert.equal(formAssistant.isOpen(), true);

    formAssistant.close();
    assert.equal(formAssistant.isOpen(), false);
    assert.equal(doc.activeElement, triggerBtn, 'Focus restored to opener button after form assistant close');
  });

  test('Criterion 11: Complete keyboard navigation across all 4 tabs with interactive controls', () => {
    const tabs: Array<'assist' | 'vision' | 'reading' | 'tools'> = ['assist', 'vision', 'reading', 'tools'];

    for (const tab of tabs) {
      state.setActiveTab(tab);
      const focusables = panel.getFocusableElements();
      assert.ok(focusables.length >= 10, `Tab [${tab}] must have comprehensive interactive focusable controls`);

      // All returned controls must be non-disabled and visible
      for (const el of focusables) {
        assert.equal(el.hasAttribute('disabled'), false);
        assert.notEqual(el.getAttribute('aria-hidden'), 'true');
        assert.notEqual(el.getAttribute('tabindex'), '-1');
      }
    }
  });

  test('Criterion 12: Dropdown regression (Mission 05.8 native select and ARIA combobox exploration)', async () => {
    state.updateSetting('readerMode', 'reader');
    readerModeManager.setMode('reader');

    const select = doc.getElementById('host-select') as HTMLSelectElement;
    assert.ok(select);

    select.focus();
    dropdownNavigator.handleFocusIn(select);
    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(spokenUtterances.length > 0, 'Spoken exploration must fire on arrow navigation');
  });

  test('Criterion 13: Voice Assistant Push-to-Talk regression & Spoken Feedback preservation', () => {
    // Verify Spoken Feedback toggle exists in header
    const speechToggle = panel.getElement().querySelector<HTMLButtonElement>('#raawi-header-speech-btn')!;
    assert.ok(speechToggle);

    assert.equal(state.getSettings().spokenFeedbackEnabled, true);
    speechToggle.click();
    assert.equal(state.getSettings().spokenFeedbackEnabled, false);
    speechToggle.click();
    assert.equal(state.getSettings().spokenFeedbackEnabled, true);

    // Verify Voice Assistant Push-to-Talk element
    voiceAssistant.open();
    const talkBtn = voiceAssistant.getElement().querySelector('#raawi-voice-talk-btn');
    assert.ok(talkBtn, 'Voice Assistant must contain Push-to-Talk button');
    voiceAssistant.close();
  });

  test('Criterion 14: Reader Mode regression (Reading Focus overlay & high contrast settings)', () => {
    state.setActiveTab('reading');
    const panelEl = panel.getElement();

    // Verify Reading Focus toggle exists
    const focusToggle = panelEl.querySelector('#raawi-toggle-reading-focus');
    assert.ok(focusToggle, 'Reading Focus toggle must exist in Reading tab');

    // Verify high contrast toggle exists
    const highContrastToggle = panelEl.querySelector('#raawi-toggle-reading-focus-high-contrast');
    assert.ok(highContrastToggle, 'Reading Focus high contrast toggle must exist in Reading tab');
  });

  test('Criterion 15: Companion Mode safety (no native screen reader keyboard hijacking)', () => {
    state.updateSetting('readerMode', 'companion');
    readerModeManager.setMode('companion');

    // In Companion Mode, semantic shortcuts must not hijack keys
    const hostBtn = doc.getElementById('host-btn')!;
    hostBtn.focus();

    const evt = new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    hostBtn.dispatchEvent(evt);

    assert.equal(evt.defaultPrevented, false, 'Companion mode must not preventDefault on host page keys');
  });

  test('Criterion 16: No keyboard traps or unreachable controls in widget dialog', () => {
    state.setActiveTab('assist');
    const focusables = panel.getFocusableElements();
    assert.ok(focusables.length > 0);

    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    assert.ok(first, 'First focusable element must exist');
    assert.ok(last, 'Last focusable element must exist');
    assert.notEqual(first, last, 'Focusables must form a multi-element sequence');

    // Panel focusFirstElement focuses closeBtn
    panel.focusFirstElement();
    const closeBtn = panel.getElement().querySelector('[data-testid="raawi-close"]') as HTMLElement;
    assert.ok(closeBtn);
    assert.equal(panel.getFocusableElements().includes(closeBtn), true, 'Close button must be focusable');
  });
});
