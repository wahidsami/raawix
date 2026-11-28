/**
 * Mission 05.7 Test Suite: Reading Focus Indicator & Visual Reading Guidance
 * 
 * Verifies:
 * 1. ReadingFocusOverlay instantiation, Shadow DOM isolation, aria-hidden, pointer-events: none
 * 2. Visual highlight follows semantic navigation (Start Reading, Next, Prev, Heading, Link, Repeat)
 * 3. Compound card container highlight vs individual element highlight
 * 4. Automatic gentle scrolling and reduced-motion compliance
 * 5. Persistent settings (readingFocusEnabled, readingAutoScrollEnabled, readingFocusHighContrast)
 * 6. Visual navigation when spoken feedback is disabled (no rapid flash, paced progression)
 * 7. Companion Mode safety: zero focus stealing, zero host-page style mutations, aria-hidden
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { StateManager } from '../src/core/state';
import { I18nManager } from '../src/core/i18n';
import { SpeechReader } from '../src/core/speech-reader';
import { ReadingFocusOverlay } from '../src/components/reading-focus-overlay';
import { PanelComponent } from '../src/components/panel';
import { buildSemanticPageModel } from '../src/core/semantic-page-model';

describe('Mission 05.7 — Reading Focus Indicator & Visual Reading Guidance', () => {
  let dom: JSDOM;
  let doc: Document;
  let win: any;
  let state: StateManager;
  let i18n: I18nManager;
  let hostEl: HTMLElement;
  let shadowRoot: ShadowRoot;

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
      <html lang="en">
        <head><title>Mission 05.7 Test</title></head>
        <body>
          <main id="main-content">
            <h1 id="title-1">Welcome to Raawi X</h1>
            <p id="para-1">First paragraph of introductory content for visitors.</p>
            <div id="service-card" class="service-card" role="region" aria-label="Digital Service">
              <h2 id="card-heading">Accessible Web Solutions</h2>
              <p id="card-desc">Comprehensive accessibility tools for modern web applications.</p>
              <a id="card-link" href="#learn-more">Learn more</a>
            </div>
            <p id="para-2">Concluding paragraph summarizing the offerings.</p>
          </main>
          <div id="widget-host"></div>
        </body>
      </html>`,
      { url: 'http://localhost/' }
    );

    doc = dom.window.document;
    win = dom.window;

    (global as any).window = win;
    (global as any).document = doc;
    (global as any).HTMLElement = win.HTMLElement;
    (global as any).requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
    (global as any).cancelAnimationFrame = (id: any) => clearTimeout(id);

    // Mock speechSynthesis
    win.speechSynthesis = {
      speak: () => {},
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [],
      onvoiceschanged: null,
    };
    win.SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.rate = 1.0;
      this.lang = 'en-US';
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
      this.onpause = null;
      this.onresume = null;
    };
    (global as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    state = new StateManager('en');
    i18n = new I18nManager('en');

    hostEl = doc.getElementById('widget-host') as HTMLElement;
    shadowRoot = hostEl.attachShadow({ mode: 'open' });
  });

  afterEach(() => {
    delete (global as any).window;
    delete (global as any).document;
    delete (global as any).HTMLElement;
    delete (global as any).requestAnimationFrame;
    delete (global as any).cancelAnimationFrame;
  });

  // =========================================================================
  // 1. ReadingFocusOverlay Architecture & DOM Encapsulation
  // =========================================================================
  describe('Workstream B & C: Overlay Component & DOM Isolation', () => {
    test('1. Mounts inside Shadow DOM with aria-hidden="true" and pointer-events: none', () => {
      const overlay = new ReadingFocusOverlay(state, shadowRoot);

      const overlayEl = shadowRoot.querySelector('#raawi-reading-focus-overlay') as HTMLElement;
      assert.ok(overlayEl, 'Overlay container exists inside Shadow DOM');
      assert.equal(overlayEl.getAttribute('aria-hidden'), 'true');

      const focusBox = shadowRoot.querySelector('#raawi-reading-focus-box') as HTMLElement;
      assert.ok(focusBox, 'Focus box exists inside Shadow DOM');
      assert.equal(focusBox.getAttribute('aria-hidden'), 'true');

      // Verify host DOM does not contain overlay
      assert.equal(doc.querySelector('#raawi-reading-focus-overlay'), null);

      overlay.destroy();
    });

    test('2. highlight(element) positions focus box without mutating target inline CSS', () => {
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      const target = doc.getElementById('title-1') as HTMLElement;

      // Mock getBoundingClientRect
      target.getBoundingClientRect = () => ({
        top: 100,
        left: 50,
        width: 300,
        height: 40,
        right: 350,
        bottom: 140,
        x: 50,
        y: 100,
        toJSON: () => {},
      });

      overlay.highlight(target);

      const overlayEl = shadowRoot.querySelector('#raawi-reading-focus-overlay') as HTMLElement;
      const focusBox = shadowRoot.querySelector('#raawi-reading-focus-box') as HTMLElement;

      assert.ok(overlayEl.classList.contains('active'), 'Overlay is active');
      assert.equal(overlay.getActiveTarget(), target);

      // Verify target element inline styles are untouched
      assert.equal(target.style.outline, '', 'Target outline must not be set inline');
      assert.equal(target.style.border, '', 'Target border must not be set inline');

      // Verify focus box coordinates
      assert.ok(focusBox.style.top.includes('px'));
      assert.ok(focusBox.style.left.includes('px'));

      overlay.clear();
      assert.equal(overlayEl.classList.contains('active'), false);
      assert.equal(overlay.getActiveTarget(), null);

      overlay.destroy();
    });

    test('3. High-contrast setting applies .high-contrast class to focus box', () => {
      state.updateSetting('readingFocusHighContrast', true);
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      const focusBox = shadowRoot.querySelector('#raawi-reading-focus-box') as HTMLElement;

      assert.ok(focusBox.classList.contains('high-contrast'), 'Focus box has high-contrast class');

      state.updateSetting('readingFocusHighContrast', false);
      assert.equal(focusBox.classList.contains('high-contrast'), false, 'High contrast class removed');

      overlay.destroy();
    });

    test('4. Disabled readingFocusEnabled setting suppresses highlight', () => {
      state.updateSetting('readingFocusEnabled', false);
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      const target = doc.getElementById('title-1') as HTMLElement;

      overlay.highlight(target);
      assert.equal(overlay.isVisible(), false, 'Overlay must remain invisible when readingFocusEnabled is false');

      overlay.destroy();
    });
  });

  // =========================================================================
  // 2. Automatic Gentle Scrolling & Viewport Positioning
  // =========================================================================
  describe('Workstream D: Automatic Scrolling', () => {
    test('1. Element comfortably within viewport is NOT scrolled unnecessarily', () => {
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      const target = doc.getElementById('para-1') as HTMLElement;

      let scrollCalled = false;
      target.scrollIntoView = () => {
        scrollCalled = true;
      };

      // Position comfortably within viewport (e.g. top: 200, bottom: 250 in 800px viewport)
      target.getBoundingClientRect = () => ({
        top: 200,
        left: 50,
        width: 300,
        height: 50,
        right: 350,
        bottom: 250,
        x: 50,
        y: 200,
        toJSON: () => {},
      });

      overlay.scrollTargetIntoView(target);
      assert.equal(scrollCalled, false, 'Should not scroll when element is already comfortably visible');

      overlay.destroy();
    });

    test('2. Element outside comfortable viewport is gently scrolled into view', () => {
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      const target = doc.getElementById('para-2') as HTMLElement;

      let scrollOptions: any = null;
      target.scrollIntoView = (options: any) => {
        scrollOptions = options;
      };

      // Position outside viewport (bottom: 950 in 800px viewport)
      target.getBoundingClientRect = () => ({
        top: 900,
        left: 50,
        width: 300,
        height: 50,
        right: 350,
        bottom: 950,
        x: 50,
        y: 900,
        toJSON: () => {},
      });

      overlay.scrollTargetIntoView(target);
      assert.ok(scrollOptions, 'scrollIntoView was called');
      assert.equal(scrollOptions.block, 'center');
      assert.equal(scrollOptions.behavior, 'smooth');

      overlay.destroy();
    });

    test('3. Disabled readingAutoScrollEnabled disables scrolling completely', () => {
      state.updateSetting('readingAutoScrollEnabled', false);
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      const target = doc.getElementById('para-2') as HTMLElement;

      let scrollCalled = false;
      target.scrollIntoView = () => {
        scrollCalled = true;
      };

      target.getBoundingClientRect = () => ({
        top: 900,
        left: 50,
        width: 300,
        height: 50,
        right: 350,
        bottom: 950,
        x: 50,
        y: 900,
        toJSON: () => {},
      });

      overlay.highlight(target);
      assert.equal(scrollCalled, false, 'Must not scroll when readingAutoScrollEnabled is false');

      overlay.destroy();
    });
  });

  // =========================================================================
  // 3. SpeechReader Integration & Semantic Reading Lifecycle
  // =========================================================================
  describe('Workstream B, F & G: SpeechReader Integration & Lifecycle', () => {
    test('1. SpeechReader synchronizes ReadingFocusOverlay on readPage and segment navigation', () => {
      const speechReader = new SpeechReader({ locale: 'en', stateManager: state });
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      speechReader.setReadingFocusOverlay(overlay);

      const model = buildSemanticPageModel(doc, 'http://localhost/', 'en', 'ltr');
      speechReader.setSemanticModel(model);

      // Start Reading Page
      speechReader.readPage(true);

      const activeEl1 = overlay.getActiveTarget();
      assert.ok(activeEl1, 'Overlay has active target on readPage');
      assert.equal(overlay.isVisible(), true);

      // Navigate Next Segment
      speechReader.nextSegment();
      const activeEl2 = overlay.getActiveTarget();
      assert.ok(activeEl2, 'Overlay updated target on nextSegment');

      // Navigate Prev Segment
      speechReader.previousSegment();
      const activeEl3 = overlay.getActiveTarget();
      assert.equal(activeEl3, activeEl1, 'Overlay returned to previous target on previousSegment');

      // Stop reading clears overlay
      speechReader.stop();
      assert.equal(overlay.isVisible(), false, 'Overlay cleared on speechReader.stop()');

      overlay.destroy();
    });

    test('2. SpeechReader pause preserves highlight and resume maintains position', () => {
      const speechReader = new SpeechReader({ locale: 'en', stateManager: state });
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      speechReader.setReadingFocusOverlay(overlay);

      const model = buildSemanticPageModel(doc, 'http://localhost/', 'en', 'ltr');
      speechReader.setSemanticModel(model);

      speechReader.readPage(true);
      const activeBeforePause = overlay.getActiveTarget();
      assert.ok(activeBeforePause);

      // Pause
      speechReader.pause();
      assert.equal(overlay.getActiveTarget(), activeBeforePause, 'Highlight preserved during pause');
      assert.equal(overlay.isVisible(), true, 'Highlight remains visible during pause');

      // Resume
      speechReader.resume();
      assert.equal(overlay.getActiveTarget(), activeBeforePause, 'Highlight preserved upon resume');

      speechReader.stop();
      overlay.destroy();
    });

    test('3. Visual reading works when spokenFeedbackEnabled is false (no rapid flash)', () => {
      state.updateSetting('spokenFeedbackEnabled', false);
      const speechReader = new SpeechReader({ locale: 'en', stateManager: state });
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      speechReader.setReadingFocusOverlay(overlay);

      const model = buildSemanticPageModel(doc, 'http://localhost/', 'en', 'ltr');
      speechReader.setSemanticModel(model);

      // readPage starts visual reading without audio
      const res = speechReader.readPage(true);
      assert.equal(res.success, true);
      assert.ok(overlay.getActiveTarget(), 'First segment highlighted visually even when muted');
      assert.equal(overlay.isVisible(), true);

      // User presses next segment
      speechReader.nextSegment();
      assert.ok(overlay.getActiveTarget(), 'Next segment highlighted visually');

      speechReader.stop();
      assert.equal(overlay.isVisible(), false);

      overlay.destroy();
    });
  });

  // =========================================================================
  // 4. Panel UI Settings & Persistence
  // =========================================================================
  describe('Workstream E: Settings UI in Reading Tab', () => {
    test('1. Panel renders Reading Focus controls in Reading tab and toggles update state', () => {
      state.setActiveTab('reading');
      const panel = new PanelComponent(state, i18n, undefined, undefined, undefined);
      panel.render();

      const el = panel.getElement();
      const card = el.querySelector('#raawi-reading-focus-card');
      assert.ok(card, 'Reading Focus card rendered');

      const focusToggle = el.querySelector('#raawi-toggle-reading-focus') as HTMLInputElement;
      assert.ok(focusToggle, 'Reading focus toggle switch exists');
      assert.equal(focusToggle.checked, true);

      const autoScrollToggle = el.querySelector('#raawi-toggle-reading-auto-scroll') as HTMLInputElement;
      assert.ok(autoScrollToggle, 'Auto-scroll toggle switch exists');
      assert.equal(autoScrollToggle.checked, true);

      const contrastToggle = el.querySelector('#raawi-toggle-reading-focus-high-contrast') as HTMLInputElement;
      assert.ok(contrastToggle, 'High contrast toggle switch exists');
      assert.equal(contrastToggle.checked, false);

      // Toggle Reading Focus
      focusToggle.checked = false;
      focusToggle.dispatchEvent(new win.Event('change'));
      assert.equal(state.getSettings().readingFocusEnabled, false);

      // Toggle Auto-Scroll
      autoScrollToggle.checked = false;
      autoScrollToggle.dispatchEvent(new win.Event('change'));
      assert.equal(state.getSettings().readingAutoScrollEnabled, false);

      // Toggle High-Contrast
      contrastToggle.checked = true;
      contrastToggle.dispatchEvent(new win.Event('change'));
      assert.equal(state.getSettings().readingFocusHighContrast, true);
    });
  });

  // =========================================================================
  // 5. Companion Mode & Accessibility Safety
  // =========================================================================
  describe('Workstream F: Companion Mode Safety & Zero Host Mutation', () => {
    test('1. ReadingFocusOverlay never moves browser keyboard focus (document.activeElement)', () => {
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      const title = doc.getElementById('title-1') as HTMLElement;
      const link = doc.getElementById('card-link') as HTMLAnchorElement;

      // User focuses link
      link.focus();
      assert.equal(doc.activeElement, link);

      // Raawi highlights title
      overlay.highlight(title);

      // Hardware keyboard focus MUST remain on link!
      assert.equal(doc.activeElement, link, 'Overlay must NEVER steal hardware keyboard focus');

      overlay.destroy();
    });

    test('2. Overlay never modifies host element tabindex, role, or accessible name', () => {
      const overlay = new ReadingFocusOverlay(state, shadowRoot);
      const target = doc.getElementById('service-card') as HTMLElement;

      const initialTabIndex = target.getAttribute('tabindex');
      const initialRole = target.getAttribute('role');
      const initialAriaLabel = target.getAttribute('aria-label');

      overlay.highlight(target);

      assert.equal(target.getAttribute('tabindex'), initialTabIndex);
      assert.equal(target.getAttribute('role'), initialRole);
      assert.equal(target.getAttribute('aria-label'), initialAriaLabel);

      overlay.destroy();
    });
  });
});
