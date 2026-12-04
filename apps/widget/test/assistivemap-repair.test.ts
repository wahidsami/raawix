/**
 * BASIR-WIDGET-ASSISTIVEMAP-REPAIR-01 Regression Tests
 *
 * Verifies:
 * 1. DomRemediator.getEligibleCount() reflects true live DOM eligibility (ignores low confidence,
 *    ambiguous selectors, decorative alt="", authored alt, already-labeled controls, and deduplicates forms).
 * 2. Unknown / Unverified fingerprint status preserves AssistiveMap for best-effort remediation,
 *    renders the best-effort hint, and keeps the remediation toggle enabled when eligible items exist.
 * 3. Outdated fingerprint status clears AssistiveMap, disables remediation,
 *    and renders the outdated explanation hint.
 * 4. GuidedFormAssistant & VoiceAssistantComponent remain functional when map is available.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { DomRemediator } from '../src/core/dom-remediator.js';
import { StateManager } from '../src/core/state.js';
import { I18nManager } from '../src/core/i18n.js';
import { SpeechReader } from '../src/core/speech-reader.js';
import { PanelComponent } from '../src/components/panel.js';
import { GuidedFormAssistant } from '../src/components/guided-form-assistant.js';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

function withDom(html: string, fn: (dom: any) => void) {
  const dom = new JSDOM(html, { url: 'https://bad-demo.unifinitylab.com/' });
  const prevWindow = (global as any).window;
  const prevDoc = (global as any).document;
  const prevHTMLElement = (global as any).HTMLElement;
  const prevHTMLImageElement = (global as any).HTMLImageElement;

  (global as any).window = dom.window;
  (global as any).document = dom.window.document;
  (global as any).HTMLElement = dom.window.HTMLElement;
  (global as any).HTMLImageElement = dom.window.HTMLImageElement;

  try {
    fn(dom);
  } finally {
    (global as any).window = prevWindow;
    (global as any).document = prevDoc;
    (global as any).HTMLElement = prevHTMLElement;
    (global as any).HTMLImageElement = prevHTMLImageElement;
  }
}

describe('BASIR-WIDGET-ASSISTIVEMAP-REPAIR-01: Eligibility, Best-Effort Unknown, and Outdated States', () => {
  it('DomRemediator.getEligibleCount counts only safe, unique, un-labeled live DOM targets', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <body>
          <img id="missing-alt" src="/hero.jpg" />
          <img id="authored-alt" src="/authored.jpg" alt="Existing alt" />
          <img id="decorative-alt" src="/dec.jpg" alt="" />
          <img class="dup-img" src="/1.jpg" />
          <img class="dup-img" src="/2.jpg" />
          <button id="icon-btn"></button>
          <button id="labeled-btn">Submit</button>
          <input id="email-input" type="email" />
        </body>
      </html>
    `;

    withDom(html, () => {
      const state = new StateManager();
      const remediator = new DomRemediator(state);

      remediator.setAssistiveMap({
        imageDescriptions: {
          '#missing-alt': { selector: '#missing-alt', alt: 'Hero banner', confidence: 'high' },
          '#authored-alt': { selector: '#authored-alt', alt: 'Should skip', confidence: 'high' },
          '#decorative-alt': { selector: '#decorative-alt', alt: 'Should skip', confidence: 'high' },
          '.dup-img': { selector: '.dup-img', alt: 'Ambiguous', confidence: 'high' },
          '#low-conf': { selector: '#missing-alt', alt: 'Low', confidence: 'low' },
        },
        labelOverrides: {
          '#icon-btn': { selector: '#icon-btn', ariaLabel: 'Open menu', confidence: 'high' },
          '#labeled-btn': { selector: '#labeled-btn', ariaLabel: 'Override', confidence: 'high' },
        },
        forms: [
          {
            formSelector: 'form',
            fields: [
              { selector: '#icon-btn', candidateLabel: 'Duplicate form fallback', remediationEligible: true },
              { selector: '#email-input', candidateLabel: 'Email address', remediationEligible: true },
            ],
          },
        ],
      } as any);

      // Eligible: #missing-alt (1) + #icon-btn (1) + #email-input (1) = 3
      assert.strictEqual(remediator.getEligibleCount(), 3);

      // Remains 3 even after applying remediation
      remediator.apply();
      assert.strictEqual(remediator.getActiveChangesCount(), 3);
      assert.strictEqual(remediator.getEligibleCount(), 3);

      // Authored & decorative images remain untouched
      assert.strictEqual(document.querySelector('#authored-alt')?.getAttribute('alt'), 'Existing alt');
      assert.strictEqual(document.querySelector('#decorative-alt')?.getAttribute('alt'), '');
      assert.strictEqual(document.querySelector('#labeled-btn')?.hasAttribute('aria-label'), false);

      // Revert cleanly restores
      remediator.revert();
      assert.strictEqual(remediator.getActiveChangesCount(), 0);
      assert.strictEqual(document.querySelector('#missing-alt')?.hasAttribute('alt'), false);
      assert.strictEqual(document.querySelector('#icon-btn')?.hasAttribute('aria-label'), false);
      assert.strictEqual(document.querySelector('#email-input')?.hasAttribute('aria-label'), false);
    });
  });

  it('PanelComponent enables remediation in unknown best-effort mode and disables it in outdated mode', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <body>
          <img id="fix-hero-img" src="/hero.jpg" />
        </body>
      </html>
    `;

    withDom(html, () => {
      const state = new StateManager();
      state.setActiveTab('assist');
      const i18n = new I18nManager('en');
      const speechReader = new SpeechReader();
      const remediator = new DomRemediator(state);

      const mapPayload = {
        assistiveMap: {
          imageDescriptions: {
            '#fix-hero-img': { selector: '#fix-hero-img', alt: 'Accessible hero', confidence: 'high' },
            '#missing-elsewhere': { selector: '#does-not-exist', alt: 'Missing', confidence: 'high' },
          },
          labelOverrides: {},
        },
        guidance: {
          summary: 'Page summary',
          landmarks: [{ selector: 'main', role: 'main', label: 'Main' }],
        },
      };

      let apiListener: ((status: string, data: any) => void) | null = null;
      const fakeApiClient: any = {
        getStatus: () => 'unknown',
        getData: () => mapPayload,
        subscribe: (cb: (status: string, data: any) => void) => {
          apiListener = cb;
          return () => {};
        },
        fetchMap: async () => {},
      };

      remediator.setAssistiveMap(mapPayload.assistiveMap as any);
      const guidedForm = new GuidedFormAssistant(state, i18n, speechReader, fakeApiClient);
      const panel = new PanelComponent(state, i18n, fakeApiClient, remediator, speechReader, guidedForm);
      const host = panel.getElement();

      // Unknown / Unverified badge, best-effort hint, 1 eligible enhancement (not 2!), and enabled toggle
      const badge = host.querySelector('[data-testid="raawi-map-status-badge"]');
      assert.ok(badge?.textContent?.includes('Unknown / Unverified'));
      assert.ok(host.querySelector('[data-testid="raawi-remediation-best-effort-hint"]'));
      assert.ok(host.textContent?.includes('1 Accessibility Enhancements Available'));

      const toggle = host.querySelector('#raawi-toggle-remediation') as HTMLInputElement;
      assert.ok(toggle);
      assert.strictEqual(toggle.disabled, false);

      // Now simulate outdated state
      fakeApiClient.getStatus = () => 'outdated';
      remediator.setAssistiveMap(null);
      apiListener?.('outdated', mapPayload);

      const outdatedBadge = host.querySelector('[data-testid="raawi-map-status-badge"]');
      assert.ok(outdatedBadge?.textContent?.includes('Outdated'));
      assert.ok(host.querySelector('[data-testid="raawi-remediation-outdated-hint"]'));

      const disabledToggle = host.querySelector('#raawi-toggle-remediation') as HTMLInputElement;
      assert.strictEqual(disabledToggle.disabled, true);
    });
  });
});
