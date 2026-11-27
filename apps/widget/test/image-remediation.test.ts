/**
 * Mission 04: Widget Image Alternative Text Remediation & Strict Author Alt Preservation Tests
 *
 * Verifies:
 * 1. DomRemediator applies generated alt and tracking attribute to #fix-hero-img on Bad DOM
 * 2. DomRemediator revert() cleanly restores the un-remediated state
 * 3. DomRemediator strictly PRESERVES authored alt text on Good DOM and never overwrites it
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { DomRemediator } from '../src/core/dom-remediator.js';
import { StateManager } from '../src/core/state.js';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

const goodHtml = fs.readFileSync(path.resolve(REPO_ROOT, 'demo-sites/good-dom/index.html'), 'utf8');
const badHtml = fs.readFileSync(path.resolve(REPO_ROOT, 'demo-sites/bad-dom/index.html'), 'utf8');

describe('Mission 04: Widget Image Remediation Fixture & Preservation', () => {
  it('DomRemediator applies and reverts generated alt on Bad DOM #fix-hero-img', () => {
    const badDom = new JSDOM(badHtml);
    const badDoc = badDom.window.document;
    const state = new StateManager();

    // Stub globals for JSDOM in Node environment
    const prevWindow = (global as any).window;
    const prevDoc = (global as any).document;
    const prevHTMLElement = (global as any).HTMLElement;
    const prevHTMLImageElement = (global as any).HTMLImageElement;

    (global as any).window = badDom.window;
    (global as any).document = badDoc;
    (global as any).HTMLElement = badDom.window.HTMLElement;
    (global as any).HTMLImageElement = badDom.window.HTMLImageElement;

    try {
      const remediator = new DomRemediator(state);
      const testMap = {
        labelOverrides: {},
        imageDescriptions: {
          '#fix-hero-img': {
            selector: '#fix-hero-img',
            alt: 'National digital services portal customer service building with accessible ground-floor entrance',
            confidence: 'high' as const,
            source: 'openai' as const,
          },
        },
        actionIntents: {},
      };

      const targetImg = badDoc.querySelector('#fix-hero-img') as HTMLImageElement;
      assert.ok(targetImg, '#fix-hero-img must exist in Bad DOM');
      assert.strictEqual(targetImg.hasAttribute('alt'), false, 'Bad DOM image initially lacks alt');

      // Step A: Remediation ON (Apply)
      remediator.setAssistiveMap(testMap);
      remediator.apply();

      assert.strictEqual(targetImg.hasAttribute('alt'), true);
      assert.strictEqual(
        targetImg.getAttribute('alt'),
        'National digital services portal customer service building with accessible ground-floor entrance',
      );
      assert.strictEqual(targetImg.getAttribute('data-raawi-remediated-alt'), 'true');
      assert.strictEqual(remediator.getRemediatedImagesCount(), 1);

      // Step B: Remediation OFF (Revert)
      remediator.revert();
      assert.strictEqual(targetImg.hasAttribute('alt'), false);
      assert.strictEqual(targetImg.getAttribute('alt'), null);
      assert.strictEqual(targetImg.hasAttribute('data-raawi-remediated-alt'), false);
      assert.strictEqual(remediator.getRemediatedImagesCount(), 0);
    } finally {
      (global as any).window = prevWindow;
      (global as any).document = prevDoc;
      (global as any).HTMLElement = prevHTMLElement;
      (global as any).HTMLImageElement = prevHTMLImageElement;
    }
  });

  it('DomRemediator NEVER overwrites Good DOM authored alt text even if present in map', () => {
    const goodDom = new JSDOM(goodHtml);
    const goodDoc = goodDom.window.document;
    const state = new StateManager();

    const prevWindow = (global as any).window;
    const prevDoc = (global as any).document;
    const prevHTMLElement = (global as any).HTMLElement;
    const prevHTMLImageElement = (global as any).HTMLImageElement;

    (global as any).window = goodDom.window;
    (global as any).document = goodDoc;
    (global as any).HTMLElement = goodDom.window.HTMLElement;
    (global as any).HTMLImageElement = goodDom.window.HTMLImageElement;

    try {
      const remediator = new DomRemediator(state);
      const originalAlt =
        'Modern civic building with accessible entrance representing national digital citizen services';

      // Simulate a map mistakenly containing an override for #fix-hero-img
      const testMap = {
        labelOverrides: {},
        imageDescriptions: {
          '#fix-hero-img': {
            selector: '#fix-hero-img',
            alt: 'OVERWRITE ATTEMPT - MUST BE REJECTED',
            confidence: 'high' as const,
            source: 'openai' as const,
          },
        },
        actionIntents: {},
      };

      remediator.setAssistiveMap(testMap);
      remediator.apply();

      const targetImg = goodDoc.querySelector('#fix-hero-img') as HTMLImageElement;
      // Strict preservation: authored alt must remain 100% unchanged
      assert.strictEqual(targetImg.getAttribute('alt'), originalAlt);
      assert.strictEqual(targetImg.hasAttribute('data-raawi-remediated-alt'), false);
      assert.strictEqual(remediator.getRemediatedImagesCount(), 0);
    } finally {
      (global as any).window = prevWindow;
      (global as any).document = prevDoc;
      (global as any).HTMLElement = prevHTMLElement;
      (global as any).HTMLImageElement = prevHTMLImageElement;
    }
  });
});
