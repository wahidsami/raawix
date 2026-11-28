/**
 * End-to-End Accessibility Integration & Acceptance Test Suite (Mission 04)
 * 
 * Validates the complete runtime accessibility pipeline on real Good DOM and Bad DOM
 * demo sites, testing SemanticPageModel, Accessible Name computation, DomRemediator,
 * SpeechReader, NavigationCoordinator, Reader Mode, Screen Reader Companion Mode,
 * and Dynamic DOM mutations.
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { computeAccessibleName, computeAccessibleDescription } from '../src/core/accessible-name';
import { buildSemanticPageModel, isWidgetElement } from '../src/core/semantic-page-model';
import { NavigationCoordinator } from '../src/core/navigation-coordinator';
import { SpeechReader } from '../src/core/speech-reader';
import { ReaderModeManager } from '../src/core/reader-mode';
import { DomRemediator } from '../src/core/dom-remediator';
import { SemanticDomObserver } from '../src/core/dom-observer';
import { StateManager } from '../src/core/state';
import type { AssistiveMap } from '../src/core/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

const GOOD_DOM_HTML = fs.readFileSync(path.join(REPO_ROOT, 'demo-sites/good-dom/index.html'), 'utf-8');
const BAD_DOM_HTML = fs.readFileSync(path.join(REPO_ROOT, 'demo-sites/bad-dom/index.html'), 'utf-8');

describe('Mission 04: End-to-End Accessibility Acceptance Suite', () => {

  describe('Phase C: Good DOM End-to-End Acceptance', () => {
    let dom: JSDOM;
    let doc: Document;
    let win: any;

    beforeEach(() => {
      dom = new JSDOM(GOOD_DOM_HTML, {
        url: 'https://demo-good.unifinitylab.com/',
        pretendToBeVisual: true,
      });
      win = dom.window;
      doc = win.document;
      (global as any).window = win;
      (global as any).document = doc;
      (global as any).HTMLImageElement = win.HTMLImageElement;
      (global as any).HTMLElement = win.HTMLElement;
    });

    afterEach(() => {
      delete (global as any).window;
      delete (global as any).document;
      delete (global as any).HTMLImageElement;
      delete (global as any).HTMLElement;
    });

    test('verifies accurate title, landmarks, and strict heading hierarchy on Good DOM', () => {
      const model = buildSemanticPageModel(doc);

      // Verify title
      assert.ok(model.title.includes('Good DOM'), 'Title must be extracted accurately');

      // Verify landmarks (header, nav, main, footer)
      const landmarkRoles = model.landmarks.map((l) => l.role);
      assert.ok(landmarkRoles.includes('landmark'), 'Landmark nodes present');

      // Verify headings hierarchy: H1 -> H2 -> H3 without skipping
      const headingLevels = model.headings.map((h) => h.level || 0);
      assert.strictEqual(headingLevels[0], 1, 'First heading must be level 1');
      assert.ok(headingLevels.includes(2), 'Must contain level 2 headings');
      assert.ok(headingLevels.includes(3), 'Must contain level 3 headings');

      // Verify no invalid level skips (e.g. 1 directly to 4 or 6)
      for (let i = 1; i < headingLevels.length; i++) {
        const diff = headingLevels[i] - headingLevels[i - 1];
        assert.ok(diff <= 1, `Heading jump between ${headingLevels[i - 1]} and ${headingLevels[i]} must not skip levels`);
      }
    });

    test('verifies accessible form controls, labels, and lists on Good DOM', () => {
      const model = buildSemanticPageModel(doc);
      assert.ok(model.formControls.length > 0, 'Good DOM must have semantic form controls');

      // Check form inputs are associated with accessible names
      for (const fc of model.formControls) {
        assert.ok(fc.name.length > 0, `Form control ${fc.selector} must have an accessible name`);
      }

      // Check lists in navigation
      const navList = doc.querySelector('nav ul');
      assert.ok(navList, 'Navigation list exists');
      const listItems = navList.querySelectorAll('li');
      assert.ok(listItems.length > 0, 'List items exist');
    });

    test('verifies all images have authored alt or decorative alt="" on Good DOM', () => {
      const images = Array.from(doc.querySelectorAll('img'));
      assert.ok(images.length > 0, 'Good DOM has images');

      for (const img of images) {
        assert.ok(img.hasAttribute('alt'), `Image ${img.src} must have an explicit alt attribute`);
        const alt = img.getAttribute('alt');
        assert.ok(typeof alt === 'string', 'Alt must be a string');
      }
    });

    test('verifies non-destructive reading traversal on Good DOM with zero DOM alterations', () => {
      const state = new StateManager('en');
      const reader = new SpeechReader({ locale: 'en' });
      const htmlBefore = doc.body.innerHTML;

      // Extract model and load into coordinator and SpeechReader
      const model = buildSemanticPageModel(doc);
      const coordinator = new NavigationCoordinator(model);
      reader.setSemanticModel(model);

      assert.ok(model.readingSegments.length > 5, 'Good DOM produces rich linear reading segments');

      // Navigate headings via coordinator
      const hNext = coordinator.nextIn('heading');
      assert.ok(hNext.node, 'Next heading found');

      // Navigate landmarks via coordinator
      const lNext = coordinator.nextIn('landmark');
      assert.ok(lNext.node, 'Next landmark found');

      // Assert DOM was NOT altered by reading or navigation
      const htmlAfter = doc.body.innerHTML;
      assert.strictEqual(htmlBefore, htmlAfter, 'Good DOM must remain pristine with zero mutations');
    });

    test('verifies AssistiveMap produces zero unnecessary overrides on well-authored Good DOM', () => {
      const emptyAssistiveMap: AssistiveMap = {
        imageDescriptions: {},
        labelOverrides: {},
        actionIntents: {},
      };

      const state = new StateManager('en');
      state.updateSetting('remediationEnabled', true);
      const remediator = new DomRemediator(state);
      remediator.setAssistiveMap(emptyAssistiveMap);
      remediator.apply();

      assert.strictEqual(remediator.getTotalRemediationsCount(), 0, 'Must perform 0 remediations on Good DOM');
    });
  });

  describe('Phase D: Bad DOM End-to-End Acceptance', () => {
    let dom: JSDOM;
    let doc: Document;
    let win: any;

    beforeEach(() => {
      dom = new JSDOM(BAD_DOM_HTML, {
        url: 'https://demo-bad.unifinitylab.com/',
        pretendToBeVisual: true,
      });
      win = dom.window;
      doc = win.document;
      (global as any).window = win;
      (global as any).document = doc;
      (global as any).HTMLImageElement = win.HTMLImageElement;
      (global as any).HTMLElement = win.HTMLElement;
    });

    afterEach(() => {
      delete (global as any).window;
      delete (global as any).document;
      delete (global as any).HTMLImageElement;
      delete (global as any).HTMLElement;
    });

    test('verifies documented intentional defects are present on un-remediated Bad DOM', () => {
      // D-01: Header is a generic div instead of <header>
      assert.strictEqual(doc.querySelector('header'), null, 'D-01: No semantic <header>');
      assert.ok(doc.querySelector('div.site-header'), 'D-01: Generic div.site-header present');

      // D-02: Fake H1 using generic div
      assert.strictEqual(doc.querySelector('h1'), null, 'D-02: No semantic <h1>');
      assert.ok(doc.querySelector('.fake-h1'), 'D-02: Generic .fake-h1 present');

      // D-05: Fake button using generic div
      const fakeBtn = doc.querySelector('#fake-btn-submit');
      assert.ok(fakeBtn, 'D-05: Fake submit button present');
      assert.strictEqual(fakeBtn.tagName.toLowerCase(), 'div', 'D-05: Must be a div, not a button');

      // D-09: Hero image missing alt
      const heroImg = doc.querySelector('#fix-hero-img');
      assert.ok(heroImg, 'D-09: Hero image element exists');
      assert.strictEqual(heroImg.hasAttribute('alt'), false, 'D-09: Hero image must lack alt');
    });

    test('applies DomRemediator to repair D-09 (missing alt) and controls while preserving reversibility', () => {
      const state = new StateManager('en');
      state.updateSetting('remediationEnabled', true);
      const remediator = new DomRemediator(state);

      const assistiveMap: AssistiveMap = {
        imageDescriptions: {
          '#fix-hero-img': {
            selector: '#fix-hero-img',
            alt: 'Citizens receiving digital public services through accessibility kiosk',
            confidence: 'high',
            source: 'vision',
          },
        },
        labelOverrides: {
          '#fake-btn-submit': {
            selector: '#fake-btn-submit',
            label: 'Submit Citizen Support Request',
            confidence: 'high',
            source: 'dom',
          },
        },
        actionIntents: {},
      };

      remediator.setAssistiveMap(assistiveMap);
      remediator.apply();

      const heroImg = doc.querySelector('#fix-hero-img')!;
      assert.strictEqual(
        heroImg.getAttribute('alt'),
        'Citizens receiving digital public services through accessibility kiosk',
        'Hero image must receive remediated alt'
      );
      assert.strictEqual(
        heroImg.getAttribute('data-raawi-remediated-alt'),
        'true',
        'Remediated alt must be explicitly tracked'
      );

      const fakeBtn = doc.querySelector('#fake-btn-submit')!;
      assert.strictEqual(
        fakeBtn.getAttribute('aria-label'),
        'Submit Citizen Support Request',
        'Button must receive remediated label'
      );
      assert.strictEqual(
        fakeBtn.getAttribute('data-raawi-remediated-label'),
        'true',
        'Remediated label must be explicitly tracked'
      );

      assert.strictEqual(remediator.getRemediatedImagesCount(), 1);
      assert.strictEqual(remediator.getRemediatedControlsCount(), 1);
      assert.strictEqual(remediator.getTotalRemediationsCount(), 2);

      // Revert verification
      remediator.revert();

      assert.strictEqual(heroImg.hasAttribute('alt'), false, 'Revert must completely remove remediated alt');
      assert.strictEqual(heroImg.hasAttribute('data-raawi-remediated-alt'), false);
      assert.strictEqual(fakeBtn.hasAttribute('aria-label'), false, 'Revert must remove remediated aria-label');
      assert.strictEqual(fakeBtn.hasAttribute('data-raawi-remediated-label'), false);
    });

    test('extracts SemanticPageModel with provenance and confidence tagging from remediated Bad DOM', () => {
      const state = new StateManager('en');
      state.updateSetting('remediationEnabled', true);
      const remediator = new DomRemediator(state);

      const assistiveMap: AssistiveMap = {
        imageDescriptions: {
          '#fix-hero-img': {
            selector: '#fix-hero-img',
            alt: 'Citizens receiving digital public services through accessibility kiosk',
            confidence: 'high',
            source: 'vision',
          },
        },
        labelOverrides: {
          '#fake-btn-submit': {
            selector: '#fake-btn-submit',
            label: 'Submit Citizen Support Request',
            confidence: 'high',
            source: 'dom',
          },
        },
        actionIntents: {},
      };

      remediator.setAssistiveMap(assistiveMap);
      remediator.apply();

      // Build model passing assistiveMap for provenance enrichment
      const model = buildSemanticPageModel(doc, assistiveMap);

      // Verify hero image segment
      const imgSegment = model.readingSegments.find(
        (s) => s.role === 'image' && (s.element?.id === 'fix-hero-img' || s.text.includes('Citizens receiving'))
      );
      assert.ok(imgSegment, 'Hero image segment found in model reading segments');
      assert.ok(imgSegment.text.includes('Citizens receiving digital public services'));

      const imgNode = model.nodes.find((n) => n.selector?.includes('fix-hero-img') || n.element?.id === 'fix-hero-img');
      assert.ok(imgNode, 'Hero image node found in model nodes');
      assert.strictEqual(imgNode.provenance, 'ai-vision');
      assert.strictEqual(imgNode.confidence, 'ai-enriched');
    });
  });

  describe('Phase E: Semantic Reader Engine Functional Verification', () => {
    let dom: JSDOM;
    let doc: Document;
    let state: StateManager;
    let reader: SpeechReader;
    let coordinator: NavigationCoordinator;
    let spokenWords: string[] = [];

    beforeEach(() => {
      dom = new JSDOM(GOOD_DOM_HTML, {
        url: 'https://demo-good.unifinitylab.com/',
        pretendToBeVisual: true,
      });
      doc = dom.window.document;
      (global as any).window = dom.window;
      (global as any).document = doc;
      (global as any).HTMLElement = dom.window.HTMLElement;

      spokenWords = [];
      // Mock SpeechSynthesisUtterance constructor
      (global as any).window.SpeechSynthesisUtterance = function (text: string) {
        this.text = text;
        this.rate = 1.0;
        this.pitch = 1.0;
        this.lang = 'en';
        this.voice = null;
        this.onend = null;
        this.onerror = null;
      };

      // Mock window.speechSynthesis
      let currentMockUtterance: any = null;
      (global as any).window.speechSynthesis = {
        speaking: false,
        paused: false,
        speak: (utterance: any) => {
          currentMockUtterance = utterance;
          spokenWords.push(utterance.text);
          if (utterance.onstart) utterance.onstart();
        },
        cancel: () => {
          spokenWords = [];
          currentMockUtterance = null;
        },
        pause: () => {
          if (currentMockUtterance && currentMockUtterance.onpause) {
            currentMockUtterance.onpause();
          }
        },
        resume: () => {
          if (currentMockUtterance && currentMockUtterance.onresume) {
            currentMockUtterance.onresume();
          }
        },
        getVoices: () => [],
      };

      state = new StateManager('en');
      reader = new SpeechReader({ locale: 'en' });
      const model = buildSemanticPageModel(doc);
      reader.setSemanticModel(model);
      coordinator = new NavigationCoordinator(model);
    });

    afterEach(() => {
      reader.destroy();
      delete (global as any).window;
      delete (global as any).document;
      delete (global as any).HTMLElement;
    });

    test('verifies segment-by-segment speech queue, next, prev, pause, resume, and repeat', () => {
      // Start reading page
      const startRes = reader.readPage();
      assert.strictEqual(startRes.success, true);

      const status1 = reader.getReadingPosition();
      assert.ok(status1.total > 0, 'Total segments must be positive');
      assert.strictEqual(status1.current, 1, 'Initial segment 1-based index is 1');

      // Next segment
      const nextRes = reader.nextSegment();
      assert.strictEqual(nextRes.success, true);
      const status2 = reader.getReadingPosition();
      assert.strictEqual(status2.current, 2);

      // Previous segment
      const prevRes = reader.previousSegment();
      assert.strictEqual(prevRes.success, true);
      const status3 = reader.getReadingPosition();
      assert.strictEqual(status3.current, 1);

      // Repeat segment
      const repRes = reader.repeat();
      assert.strictEqual(repRes.success, true);

      // Pause and resume
      reader.pause();
      assert.strictEqual(reader.getState(), 'paused');
      reader.resume();
      assert.notStrictEqual(reader.getState(), 'paused');

      // Stop
      reader.stop();
      assert.strictEqual(reader.getState(), 'stopped');
    });

    test('verifies 3-cursor separation: Reading Cursor, Navigation Cursor, and Browser Focus', () => {
      reader.readPage();
      reader.nextSegment();
      const readIdx = reader.getReadingPosition().current; // 2

      // Navigation cursor moves independently
      const navResult = coordinator.nextIn('heading');
      assert.ok(navResult.node);
      const navIdx = coordinator.getNavigationIndex();

      assert.notStrictEqual(readIdx, navIdx, 'Reading cursor and Navigation cursor must remain decoupled');

      // Browser focus is transferred safely with temporary tabindex
      const headingEl = doc.querySelector('h1') as HTMLElement;
      assert.ok(headingEl);
      const focusRes = coordinator.transferFocus(headingEl);

      assert.strictEqual(focusRes.success, true, 'Browser focus transfer reported success');
      assert.strictEqual(doc.activeElement, headingEl, 'Browser focus successfully transferred');
      assert.strictEqual(headingEl.getAttribute('data-raawi-temp-focus'), 'true');

      // Blur cleans up temporary tabindex
      headingEl.blur();
      assert.strictEqual(headingEl.hasAttribute('data-raawi-temp-focus'), false, 'Blur must clean up temporary tabindex');
    });
  });

  describe('Phase F & G: Keyboard, Reader Mode & Companion Mode', () => {
    let dom: JSDOM;
    let doc: Document;
    let win: any;
    let state: StateManager;
    let reader: SpeechReader;
    let readerMode: ReaderModeManager;
    let spokenUtterances: string[] = [];

    beforeEach(() => {
      dom = new JSDOM(GOOD_DOM_HTML, {
        url: 'https://demo-good.unifinitylab.com/',
        pretendToBeVisual: true,
      });
      win = dom.window;
      doc = win.document;
      (global as any).window = win;
      (global as any).document = doc;
      (global as any).HTMLElement = win.HTMLElement;

      spokenUtterances = [];
      win.SpeechSynthesisUtterance = function (text: string) {
        this.text = text;
      };
      win.speechSynthesis = {
        speaking: false,
        paused: false,
        speak: (utterance: any) => spokenUtterances.push(utterance.text),
        cancel: () => { spokenUtterances = []; },
        pause: () => {},
        resume: () => {},
        getVoices: () => [],
      };

      state = new StateManager('en');
      reader = new SpeechReader({ locale: 'en' });
      readerMode = new ReaderModeManager(reader, state);
    });

    afterEach(() => {
      readerMode.destroy();
      reader.destroy();
      delete (global as any).window;
      delete (global as any).document;
      delete (global as any).HTMLElement;
    });

    test('Reader Mode announces focus transitions and form states', () => {
      readerMode.setMode('reader');
      spokenUtterances = [];

      // Simulate focusing on a link
      const link = doc.querySelector('a') as HTMLElement;
      assert.ok(link);
      link.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));

      assert.ok(spokenUtterances.length > 0, 'Reader Mode must announce focus');
      const announcement = spokenUtterances[0];
      assert.ok(announcement.includes('Link') || announcement.includes('رابط'), 'Must include role');
    });

    test('Reader Mode strictly protects sensitive inputs (passwords, OTPs)', () => {
      readerMode.setMode('reader');
      spokenUtterances = [];

      // Create a password input
      const passInput = doc.createElement('input');
      passInput.type = 'password';
      passInput.setAttribute('aria-label', 'Account Password');
      passInput.value = 'SecretPass123!';
      doc.body.appendChild(passInput);

      passInput.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));

      assert.ok(spokenUtterances.length > 0, 'Password focus announced');
      const announcement = spokenUtterances[spokenUtterances.length - 1];
      // Must NOT speak the password value
      assert.ok(!announcement.includes('SecretPass123!'), 'Password value must NEVER be spoken');
      assert.ok(
        announcement.includes('Password') || announcement.includes('كلمة مرور') || announcement.includes('Account Password'),
        'Mentions password nature or label safely'
      );
    });

    test('Screen Reader Companion Mode stays silent on focus transitions to prevent collisions', () => {
      readerMode.setMode('companion');
      spokenUtterances = [];

      const btn = doc.querySelector('button') as HTMLElement;
      if (btn) {
        btn.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
      }

      assert.strictEqual(spokenUtterances.length, 0, 'Companion Mode must remain silent on focus transitions');

      // But provides on-demand summary when explicitly invoked
      const model = buildSemanticPageModel(doc);
      readerMode.speakPageSummary(model);
      assert.ok(spokenUtterances.length > 0, 'Companion Mode speaks on-demand page summary');
      assert.ok(spokenUtterances[0].includes('Page summary') || spokenUtterances[0].includes('ملخص الصفحة'));
    });
  });

  describe('Phase H: Dynamic DOM Mutations Resilience', () => {
    let dom: JSDOM;
    let doc: Document;
    let win: any;

    beforeEach(() => {
      dom = new JSDOM(GOOD_DOM_HTML, {
        url: 'https://demo-good.unifinitylab.com/',
        pretendToBeVisual: true,
      });
      win = dom.window;
      doc = win.document;
      (global as any).window = win;
      (global as any).document = doc;
      (global as any).HTMLElement = win.HTMLElement;
      (global as any).MutationObserver = win.MutationObserver;
    });

    afterEach(() => {
      delete (global as any).window;
      delete (global as any).document;
      delete (global as any).HTMLElement;
      delete (global as any).MutationObserver;
    });

    test('SemanticDomObserver updates model on DOM additions and filters widget elements', async () => {
      const reader = new SpeechReader({ locale: 'en' });
      const initialModel = buildSemanticPageModel(doc);
      reader.setSemanticModel(initialModel);

      const observer = new SemanticDomObserver(reader);
      observer.start(doc.body);

      // 1. Add widget internal element (must NOT trigger model update)
      const widgetEl = doc.createElement('raawi-accessibility-widget');
      doc.body.appendChild(widgetEl);

      await new Promise((resolve) => setTimeout(resolve, 80));
      const modelAfterWidget = reader.getSemanticModel();
      assert.strictEqual(
        modelAfterWidget.headings.length,
        initialModel.headings.length,
        'Widget elements do not affect headings count'
      );

      // 2. Add real host page heading
      const newHeading = doc.createElement('h2');
      newHeading.textContent = 'Dynamic Citizen Announcements';
      doc.querySelector('main')?.appendChild(newHeading);

      // Wait for debounce (150ms) to fire
      await new Promise((resolve) => setTimeout(resolve, 250));

      const updatedModel = reader.getSemanticModel();
      const hasNewHeading = updatedModel.headings.some((h) => h.name.includes('Dynamic Citizen Announcements'));
      assert.ok(hasNewHeading, 'New heading captured in updated model');

      observer.stop();
      reader.destroy();
    });
  });
});
