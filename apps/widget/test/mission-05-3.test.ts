import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { TelemetryDispatcher } from '../src/core/telemetry';

const FIXTURE_HTML = `
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <title>بوابة الخدمات الرقمية</title>
</head>
<body>
  <main>
    <h1>بوابة الخدمات</h1>
  </main>
</body>
</html>
`;

describe('Mission 05.3: Widget Event Dispatcher & Analytics Integration Suite', () => {
  let dom: any;
  let win: any;
  let doc: Document;
  let originalFetch: any;

  beforeEach(() => {
    dom = new JSDOM(FIXTURE_HTML, { url: 'https://demo.unifinitylab.com/home' });
    win = dom.window;
    doc = win.document;

    (globalThis as any).window = win;
    (globalThis as any).document = doc;
    (globalThis as any).HTMLElement = win.HTMLElement;
    (globalThis as any).HTMLButtonElement = win.HTMLButtonElement;
    (globalThis as any).HTMLInputElement = win.HTMLInputElement;
    (globalThis as any).HTMLSelectElement = win.HTMLSelectElement;
    (globalThis as any).HTMLTextAreaElement = win.HTMLTextAreaElement;
    (globalThis as any).CustomEvent = win.CustomEvent;
    (globalThis as any).Event = win.Event;
    (globalThis as any).customElements = win.customElements;

    win.SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.lang = 'ar-SA';
      this.onstart = null;
      this.onend = null;
    };
    (globalThis as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;
    win.speechSynthesis = {
      speak: (utt: any) => {
        if (utt.onstart) utt.onstart();
        setTimeout(() => { if (utt.onend) utt.onend(); }, 1);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [],
    };
    (globalThis as any).speechSynthesis = win.speechSynthesis;

    originalFetch = (globalThis as any).fetch;
  });

  afterEach(() => {
    (globalThis as any).fetch = originalFetch;
  });

  describe('Suite 1: TelemetryDispatcher Core Behavior (Fix 4)', () => {
    test('T1: creates a pseudonymous session ID without visitor fingerprinting', () => {
      const dispatcher = new TelemetryDispatcher({
        apiUrl: 'http://127.0.0.1:3000',
        entityCode: 'DEMO-LAB',
      });

      const sid = dispatcher.getSessionId();
      assert.ok(sid.startsWith('sess_'), 'Session ID should start with sess_');
      assert.strictEqual(typeof sid, 'string');
      assert.strictEqual(dispatcher.getEntityCode(), 'DEMO-LAB');
    });

    test('T2: strips query parameters and hash fragments from URLs for privacy', () => {
      const dispatcher = new TelemetryDispatcher();
      const clean = dispatcher.cleanUrl('https://example.com/portal/step-1?user=john&ssn=123#confirm');
      assert.strictEqual(clean, 'https://example.com/portal/step-1');
    });

    test('T3: dispatches allowlisted events and records in dispatch history', () => {
      const dispatchedPayloads: any[] = [];
      (globalThis as any).fetch = async (url: string, init: any) => {
        dispatchedPayloads.push({
          url,
          body: JSON.parse(init.body),
          headers: init.headers,
        });
        return { ok: true, status: 202, json: async () => ({ accepted: true }) };
      };

      const dispatcher = new TelemetryDispatcher({
        apiUrl: 'http://127.0.0.1:3000',
        entityCode: 'GOV-TEST',
      });

      dispatcher.dispatch('session_start', { locale: 'ar' }, 'https://example.com/home');
      dispatcher.dispatch('widget_open', undefined, 'https://example.com/home');
      dispatcher.dispatch('voice_enabled', { mode: 'listening' }, 'https://example.com/home');
      dispatcher.dispatch('command_textSize', { value: 1.2 }, 'https://example.com/home');

      const history = dispatcher.getDispatchHistory();
      assert.strictEqual(history.length, 4);
      assert.strictEqual(history[0].eventType, 'session_start');
      assert.strictEqual(history[1].eventType, 'widget_open');
      assert.strictEqual(history[2].eventType, 'voice_enabled');
      assert.strictEqual(history[3].eventType, 'command_textSize');
      assert.strictEqual(history[0].entityCode, 'GOV-TEST');
      assert.strictEqual(history[0].pageUrl, 'https://example.com/home');
    });

    test('T4: debounces rapid duplicate events within the debounce window', () => {
      const dispatcher = new TelemetryDispatcher({
        apiUrl: 'http://127.0.0.1:3000',
        entityCode: 'DEMO-LAB',
      });

      // Rapidly fire identical event 3 times
      dispatcher.dispatch('widget_open', undefined, 'https://example.com/home');
      dispatcher.dispatch('widget_open', undefined, 'https://example.com/home');
      dispatcher.dispatch('widget_open', undefined, 'https://example.com/home');

      const history = dispatcher.getDispatchHistory();
      assert.strictEqual(history.length, 1, 'Duplicate events within window should be debounced to 1');
    });
  });

  describe('Suite 2: ShadowContainer Lifecycle Integration (Fix 4)', () => {
    test('S1: ShadowContainer initializes TelemetryDispatcher and dispatches on connection and actions', async () => {
      const { RaawiAccessibilityWidget } = await import('../src/core/shadow-container');

      if (typeof win.customElements !== 'undefined' && !win.customElements.get(RaawiAccessibilityWidget.TAG_NAME)) {
        win.customElements.define(RaawiAccessibilityWidget.TAG_NAME, RaawiAccessibilityWidget);
      }

      const widget = new RaawiAccessibilityWidget();
      const telemetry = widget.getTelemetry();
      assert.ok(telemetry, 'Widget should expose TelemetryDispatcher');

      // Clear initial constructor history
      telemetry.clearHistory();

      // Trigger connectedCallback
      widget.connectedCallback();

      const historyAfterConnect = telemetry.getDispatchHistory();
      const eventTypes = historyAfterConnect.map((e) => e.eventType);

      assert.ok(eventTypes.includes('session_start'), 'Should dispatch session_start on connection');
      assert.ok(eventTypes.includes('page_view'), 'Should dispatch page_view on connection');

      // Trigger Voice Assistant opening
      widget.openVoiceAssistant();
      const historyAfterVoice = telemetry.getDispatchHistory();
      assert.ok(
        historyAfterVoice.some((e) => e.eventType === 'voice_enabled'),
        'Should dispatch voice_enabled when voice assistant opens'
      );

      // Clean up
      widget.disconnectedCallback();
    });

    test('S2: Setting changes automatically trigger command telemetry events', async () => {
      const { RaawiAccessibilityWidget } = await import('../src/core/shadow-container');
      const widget = new RaawiAccessibilityWidget();
      const telemetry = widget.getTelemetry();
      telemetry.clearHistory();

      // Update contrastMode setting
      widget.getStateManager().updateSetting('contrastMode', true);

      const history = telemetry.getDispatchHistory();
      assert.ok(
        history.some((e) => e.eventType === 'command_contrastMode'),
        'Changing contrastMode should emit command_contrastMode'
      );

      widget.disconnectedCallback();
    });
  });
});
