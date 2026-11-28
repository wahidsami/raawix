/**
 * Mission 05.8 Test Suite: Accessible Dropdowns & Interactive Option Navigation
 *
 * Verifies:
 * Scenario 1 — Basic native dropdown focus and option navigation
 * Scenario 2 — Navigation without commitment
 * Scenario 3 — Rapid navigation (cancelling outdated utterances, speaking latest option)
 * Scenario 4 — Disabled options communication and candidate skipping
 * Scenario 5 — Grouped options (<optgroup>)
 * Scenario 6 — Custom ARIA combobox and listbox (aria-activedescendant)
 * Scenario 7 — Autocomplete suggestions count and active suggestion navigation
 * Scenario 8 — Spoken Feedback disabled (zero speech synthesis)
 * Scenario 9 — Companion Mode isolation (zero interference or duplicate speech)
 * Scenario 10 — Regression safety & other form controls (radios with position, switches)
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { SpeechReader } from '../src/core/speech-reader';
import { ReaderModeManager } from '../src/core/reader-mode';
import { DropdownNavigator } from '../src/core/dropdown-navigator';

describe('Mission 05.8 — Accessible Dropdowns & Interactive Option Navigation', () => {
  let dom: JSDOM;
  let doc: Document;
  let win: any;
  let state: StateManager;
  let speechReader: SpeechReader;
  let readerModeManager: ReaderModeManager;
  let dropdownNavigator: DropdownNavigator;
  let spokenUtterances: string[] = [];

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
      <html lang="en">
        <head><title>Mission 05.8 Dropdown Test</title></head>
        <body>
          <main id="main-content">
            <h1 id="page-title">Assistance Portal</h1>

            <!-- Field 1: Service Category Dropdown -->
            <div class="form-group">
              <label for="service-category">Service Category</label>
              <select id="service-category" name="category" required>
                <option value="housing">Accessible housing support grant</option>
                <option value="mobility">Healthcare and mobility assistance</option>
                <option value="education">Specialized education equipment</option>
                <option value="employment">Inclusive employment subsidy</option>
              </select>
            </div>

            <!-- Field 2: Grouped Program Dropdown -->
            <div class="form-group">
              <label for="program-select">Assistance Program</label>
              <select id="program-select" name="program">
                <optgroup label="Housing Grants">
                  <option value="h1">Urban Home Adaptation</option>
                  <option value="h2" disabled>Rural Housing Support</option>
                </optgroup>
                <optgroup label="Mobility Grants">
                  <option value="m1">Wheelchair Provision</option>
                  <option value="m2">Vehicle Hand Controls</option>
                </optgroup>
              </select>
            </div>

            <!-- Field 3: Custom ARIA Combobox -->
            <div class="form-group">
              <label id="city-label">Select City</label>
              <div id="custom-combobox" role="combobox" aria-labelledby="city-label"
                   aria-expanded="false" aria-haspopup="listbox" aria-controls="custom-city-list"
                   aria-activedescendant="" tabindex="0">
                Choose a city
              </div>
              <ul id="custom-city-list" role="listbox" aria-labelledby="city-label" style="display:none;">
                <li id="city-1" role="option" aria-selected="false">Riyadh</li>
                <li id="city-2" role="option" aria-selected="false">Jeddah</li>
                <li id="city-3" role="option" aria-selected="false" aria-disabled="true">Dammam (Full)</li>
                <li id="city-4" role="option" aria-selected="false">Mecca</li>
              </ul>
            </div>

            <!-- Field 4: Radio Group -->
            <fieldset>
              <legend>Preferred Contact Channel</legend>
              <label><input type="radio" name="contactChannel" id="contact-email" value="email" checked /> Email</label>
              <label><input type="radio" name="contactChannel" id="contact-phone" value="phone" /> Phone</label>
              <label><input type="radio" name="contactChannel" id="contact-sms" value="sms" /> SMS</label>
            </fieldset>

            <!-- Field 5: Accessible Switch -->
            <div class="form-group">
              <button id="alerts-switch" role="switch" aria-checked="false" aria-label="Receive instant SMS notifications">
                Notifications
              </button>
            </div>
          </main>
        </body>
      </html>`,
      { url: 'http://localhost/' }
    );

    doc = dom.window.document;
    win = dom.window;

    (global as any).window = win;
    (global as any).document = doc;
    (global as any).HTMLElement = win.HTMLElement;
    (global as any).HTMLSelectElement = win.HTMLSelectElement;
    (global as any).HTMLInputElement = win.HTMLInputElement;
    (global as any).HTMLButtonElement = win.HTMLButtonElement;
    (global as any).MutationObserver = win.MutationObserver;

    spokenUtterances = [];

    // Mock window.speechSynthesis
    win.speechSynthesis = {
      speak: (utterance: any) => {
        spokenUtterances.push(utterance.text);
        if (utterance.onstart) utterance.onstart();
        if (utterance.onend) setTimeout(utterance.onend, 0);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [],
    };

    win.SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.rate = 1;
      this.voice = null;
      this.lang = 'en-US';
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    };
    (global as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    state = new StateManager('en');
    state.updateSetting('readerMode', 'reader');
    state.updateSetting('spokenFeedbackEnabled', true);

    speechReader = new SpeechReader({
      stateManager: state,
      locale: 'en',
    });

    readerModeManager = new ReaderModeManager(speechReader, state);
    dropdownNavigator = readerModeManager.getDropdownNavigator();
  });

  afterEach(() => {
    readerModeManager.detachListeners();
  });

  // =========================================================================
  // Scenario 1 — Basic Native Dropdown Focus & Navigation
  // =========================================================================
  test('Scenario 1: Native dropdown announces label, selection, exploratory instruction, and option positions', async () => {
    const select = doc.getElementById('service-category') as HTMLSelectElement;
    assert.ok(select, 'Native select must exist');

    // 1. Focus event announcement
    const focusAnnouncement = readerModeManager.formatElementAnnouncement(select, false);
    assert.ok(focusAnnouncement.includes('Service Category'), 'Should announce field name');
    assert.ok(focusAnnouncement.includes('Combo box'), 'Should announce combo box role');
    assert.ok(focusAnnouncement.includes('Currently selected: Accessible housing support grant'), 'Should announce current selection');
    assert.ok(focusAnnouncement.includes('Use the arrow keys to explore options'), 'Should announce navigation prompt');
    assert.ok(focusAnnouncement.includes('Required'), 'Should announce required state');

    // 2. Arabic focus announcement
    state.setLocale('ar');
    const arFocusAnnouncement = readerModeManager.formatElementAnnouncement(select, true);
    assert.ok(arFocusAnnouncement.includes('قائمة منسدلة'), 'Should announce Arabic role');
    assert.ok(arFocusAnnouncement.includes('استخدم مفاتيح الأسهم لاستكشاف الخيارات'), 'Should announce Arabic prompt');
    assert.ok(arFocusAnnouncement.includes('مطلوب'), 'Should announce Arabic required');
    state.setLocale('en');

    // 3. ArrowDown keydown navigation
    select.focus();
    dropdownNavigator.handleFocusIn(select);

    const downEvent = new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true });
    select.dispatchEvent(downEvent);

    // Wait for microtask/setTimeout
    await new Promise((r) => setTimeout(r, 60));

    assert.ok(spokenUtterances.length > 0, 'Should have spoken an announcement on ArrowDown');
    const lastSpoken = spokenUtterances[spokenUtterances.length - 1];
    assert.ok(lastSpoken.includes('Option 2 of 4'), 'Should announce option 2 of 4');
    assert.ok(lastSpoken.includes('Healthcare and mobility assistance'), 'Should announce option 2 text');

    // 4. Selection commitment via change event
    select.selectedIndex = 1;
    select.dispatchEvent(new win.Event('change', { bubbles: true }));

    const commitSpoken = spokenUtterances[spokenUtterances.length - 1];
    assert.ok(commitSpoken.includes('Selected: Healthcare and mobility assistance'), 'Should cleanly confirm selection');
  });

  // =========================================================================
  // Scenario 2 — Navigation Without Commitment
  // =========================================================================
  test('Scenario 2: Visitor explores options without committing choice until confirmed', async () => {
    const select = doc.getElementById('service-category') as HTMLSelectElement;
    select.focus();
    dropdownNavigator.handleFocusIn(select);

    // Initial selected index is 0
    assert.strictEqual(select.selectedIndex, 0);

    // Press ArrowDown to candidate index 1
    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(dropdownNavigator.getCandidateIndex(), 1);

    // Press ArrowDown to candidate index 2
    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(dropdownNavigator.getCandidateIndex(), 2);
    assert.ok(spokenUtterances[spokenUtterances.length - 1].includes('Specialized education equipment'));

    // Visitor presses Escape to cancel exploration
    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.strictEqual(dropdownNavigator.getCandidateIndex(), 0, 'Candidate index should revert to committed selectedIndex on Escape');
    assert.strictEqual(select.selectedIndex, 0, 'Committed select value remained unchanged during exploration');
  });

  // =========================================================================
  // Scenario 3 — Rapid Navigation
  // =========================================================================
  test('Scenario 3: Rapid keyboard arrow navigation cancels outdated utterances and speaks latest choice', async () => {
    const select = doc.getElementById('service-category') as HTMLSelectElement;
    select.focus();
    dropdownNavigator.handleFocusIn(select);

    // Fire 3 ArrowDown events rapidly in succession without waiting
    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    // Wait for debouncer and setTimeout to settle
    await new Promise((r) => setTimeout(r, 80));

    // The active candidate should have advanced to the 4th option (index 3)
    assert.strictEqual(dropdownNavigator.getCandidateIndex(), 3);
    const finalSpeech = spokenUtterances[spokenUtterances.length - 1];
    assert.ok(finalSpeech.includes('Option 4 of 4'), 'Final speech must announce latest option 4 of 4');
    assert.ok(finalSpeech.includes('Inclusive employment subsidy'), 'Final speech must announce option 4 text');
  });

  // =========================================================================
  // Scenario 4 — Disabled Options Communication & Candidate Skipping
  // =========================================================================
  test('Scenario 4: Disabled options are communicated accurately and skipped during navigation', async () => {
    const select = doc.getElementById('program-select') as HTMLSelectElement;
    select.focus();
    dropdownNavigator.handleFocusIn(select);

    // Program select options:
    // 0: Urban Home Adaptation (enabled)
    // 1: Rural Housing Support (disabled)
    // 2: Wheelchair Provision (enabled)
    // 3: Vehicle Hand Controls (enabled)
    select.selectedIndex = 0;
    dropdownNavigator.setCandidateIndex(0);

    // Format disabled option directly
    const disabledOpt = select.options[1];
    const enDisabledAnnounce = dropdownNavigator.formatNativeOptionAnnouncement(disabledOpt, 1, 4, false);
    assert.ok(enDisabledAnnounce.includes('Disabled.'), 'Should communicate disabled state in English');

    const arDisabledAnnounce = dropdownNavigator.formatNativeOptionAnnouncement(disabledOpt, 1, 4, true);
    assert.ok(arDisabledAnnounce.includes('معطل.'), 'Should communicate disabled state in Arabic');

    // ArrowDown from index 0 should skip disabled index 1 and land on enabled index 2
    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));

    assert.strictEqual(dropdownNavigator.getCandidateIndex(), 2, 'Candidate index should skip disabled option and land on index 2');
    const spoken = spokenUtterances[spokenUtterances.length - 1];
    assert.ok(spoken.includes('Wheelchair Provision'), 'Should announce enabled option');
  });

  // =========================================================================
  // Scenario 5 — Grouped Options (<optgroup>)
  // =========================================================================
  test('Scenario 5: Grouped options include optgroup context in announcements', () => {
    const select = doc.getElementById('program-select') as HTMLSelectElement;
    const optHousing = select.options[0]; // Under 'Housing Grants'
    const optMobility = select.options[2]; // Under 'Mobility Grants'

    const housingAnnounce = dropdownNavigator.formatNativeOptionAnnouncement(optHousing, 0, 4, false);
    assert.ok(housingAnnounce.includes('Group Housing Grants,'), 'Should include Housing Grants group in English');

    const mobilityAnnounce = dropdownNavigator.formatNativeOptionAnnouncement(optMobility, 2, 4, true);
    assert.ok(mobilityAnnounce.includes('مجموعة Mobility Grants،'), 'Should include group prefix in Arabic');
  });

  // =========================================================================
  // Scenario 6 — Custom ARIA Combobox & Listbox
  // =========================================================================
  test('Scenario 6: Custom ARIA combobox and listbox option resolution via aria-activedescendant', async () => {
    const combobox = doc.getElementById('custom-combobox') as HTMLElement;
    combobox.focus();
    dropdownNavigator.handleFocusIn(combobox);

    // Initial focus announcement on custom combobox
    const focusAnnouncement = readerModeManager.formatElementAnnouncement(combobox, false);
    assert.ok(focusAnnouncement.includes('Select City'), 'Should announce custom combobox name');
    assert.ok(focusAnnouncement.includes('Combo box'), 'Should announce combobox role');
    assert.ok(focusAnnouncement.includes('Use the arrow keys to explore options'), 'Should include exploratory prompt');

    // Simulate active descendant update to city-2 (Jeddah)
    combobox.setAttribute('aria-activedescendant', 'city-2');

    // Wait for MutationObserver callback
    await new Promise((r) => setTimeout(r, 60));

    const lastSpoken = spokenUtterances[spokenUtterances.length - 1];
    assert.ok(lastSpoken.includes('Option 2 of 4'), 'Should resolve position of custom option');
    assert.ok(lastSpoken.includes('Jeddah'), 'Should announce active option text');

    // Check custom disabled option city-3
    const city3 = doc.getElementById('city-3') as HTMLElement;
    const customDisabledAnnounce = dropdownNavigator.formatCustomOptionAnnouncement(city3, false);
    assert.ok(customDisabledAnnounce.includes('Disabled.'), 'Custom disabled option must be announced as Disabled');
  });

  // =========================================================================
  // Scenario 7 — Autocomplete Suggestions
  // =========================================================================
  test('Scenario 7: Autocomplete combobox announces suggestion counts and active suggestions', async () => {
    const combobox = doc.getElementById('custom-combobox') as HTMLElement;
    combobox.setAttribute('aria-expanded', 'true');

    // Trigger input event
    combobox.dispatchEvent(new win.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));

    const spokenCount = spokenUtterances[spokenUtterances.length - 1];
    assert.ok(spokenCount.includes('suggestions available'), 'Should announce suggestions available count');
  });

  // =========================================================================
  // Scenario 8 — Spoken Feedback Disabled
  // =========================================================================
  test('Scenario 8: When Spoken Feedback is disabled, dropdown navigation produces zero audio synthesis', async () => {
    state.updateSetting('spokenFeedbackEnabled', false);
    speechReader.setSpokenFeedbackEnabled(false);

    spokenUtterances = [];

    const select = doc.getElementById('service-category') as HTMLSelectElement;
    select.focus();
    dropdownNavigator.handleFocusIn(select);

    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));

    assert.strictEqual(spokenUtterances.length, 0, 'No audio speech synthesis should be triggered when spoken feedback is disabled');
  });

  // =========================================================================
  // Scenario 9 — Companion Mode Isolation
  // =========================================================================
  test('Scenario 9: In Screen Reader Companion Mode, Raawi produces zero competing announcements', async () => {
    state.updateSetting('readerMode', 'companion');
    spokenUtterances = [];

    const select = doc.getElementById('service-category') as HTMLSelectElement;
    select.focus();
    dropdownNavigator.handleFocusIn(select);

    select.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));

    assert.strictEqual(spokenUtterances.length, 0, 'Companion mode must remain completely silent to avoid colliding with external screen reader');
  });

  // =========================================================================
  // Scenario 10 — Regression Safety & Other Form Controls
  // =========================================================================
  test('Scenario 10: Regression safety — radio groups announce position within group and switches announce on/off state', () => {
    // 1. Radio group position
    const radioEmail = doc.getElementById('contact-email') as HTMLInputElement;
    const radioPhone = doc.getElementById('contact-phone') as HTMLInputElement;

    const emailAnnounce = readerModeManager.formatElementAnnouncement(radioEmail, false);
    assert.ok(emailAnnounce.includes('Radio button'), 'Should announce radio button');
    assert.ok(emailAnnounce.includes('Selected.'), 'Should announce checked state');
    assert.ok(emailAnnounce.includes('Option 1 of 3.'), 'Should announce position 1 of 3');

    const phoneAnnounce = readerModeManager.formatElementAnnouncement(radioPhone, false);
    assert.ok(phoneAnnounce.includes('Not selected.'), 'Should announce not selected');
    assert.ok(phoneAnnounce.includes('Option 2 of 3.'), 'Should announce position 2 of 3');

    // 2. Accessible Switch
    const switchBtn = doc.getElementById('alerts-switch') as HTMLButtonElement;
    const switchAnnounce = readerModeManager.formatElementAnnouncement(switchBtn, false);
    assert.ok(switchAnnounce.includes('Switch'), 'Should announce switch role');
    assert.ok(switchAnnounce.includes('Off'), 'Should announce off state');

    switchBtn.setAttribute('aria-checked', 'true');
    const switchOnAnnounce = readerModeManager.formatElementAnnouncement(switchBtn, false);
    assert.ok(switchOnAnnounce.includes('On'), 'Should announce on state when active');
  });
});
