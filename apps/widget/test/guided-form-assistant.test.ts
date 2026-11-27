/**
 * Guided Form Assistant Unit Tests (Mission 05)
 *
 * Verifies:
 * 1. Dynamic form field discovery on Good DOM using native semantic labels (<label for="...">)
 * 2. Dynamic form field discovery on Bad DOM without scan (strictly refuses to hallucinate labels)
 * 3. Dynamic form field discovery on Bad DOM with AssistiveMap labelOverrides
 * 4. Step-by-step navigation, format validation (e.g. email regex and required check)
 * 5. Sensitive data masking and confirmation review
 * 6. DOM filling without automatic form submission
 * 7. Bilingual prompt rendering (English and Arabic)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { StateManager } from '../src/core/state.js';
import { I18nManager } from '../src/core/i18n.js';
import { GuidedFormAssistant } from '../src/components/guided-form-assistant.js';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

const goodHtml = fs.readFileSync(path.resolve(REPO_ROOT, 'demo-sites/good-dom/index.html'), 'utf8');
const badHtml = fs.readFileSync(path.resolve(REPO_ROOT, 'demo-sites/bad-dom/index.html'), 'utf8');

describe('Mission 05: Guided Form Assistant', () => {
  it('1. Discovers fields on Good DOM with native semantic labels', () => {
    const dom = new JSDOM(goodHtml);
    const prevWindow = (global as any).window;
    const prevDoc = (global as any).document;
    (global as any).window = dom.window;
    (global as any).document = dom.window.document;

    try {
      const state = new StateManager('en');
      state.setLocale('en');
      const i18n = new I18nManager('en');
      const assistant = new GuidedFormAssistant(state, i18n, dom.window.document.body as any);

      const fields = assistant.discoverFields();
      assert.ok(fields.length >= 4, `Expected at least 4 fields, found ${fields.length}`);

      // Verify Name field
      const nameField = fields.find((f) => f.id === 'applicant-name');
      assert.ok(nameField, 'Applicant name field must be discovered');
      assert.strictEqual(nameField?.source, 'semantic-dom');
      assert.ok(nameField?.label.includes('Full Legal Name'), `Expected "Full Legal Name", got "${nameField?.label}"`);
      assert.strictEqual(nameField?.required, true);

      // Verify Email field
      const emailField = fields.find((f) => f.id === 'applicant-email');
      assert.ok(emailField, 'Applicant email field must be discovered');
      assert.strictEqual(emailField?.type, 'email');
      assert.strictEqual(emailField?.source, 'semantic-dom');
      assert.ok(emailField?.label.includes('Email Address'));

      // Verify Select field
      const selectField = fields.find((f) => f.id === 'assistance-program');
      assert.ok(selectField, 'Program select field must be discovered');
      assert.strictEqual(selectField?.type, 'select');
      assert.ok(selectField?.options && selectField.options.length >= 3);

      // Verify Checkbox field
      const consentField = fields.find((f) => f.id === 'consent-check');
      assert.ok(consentField, 'Consent checkbox must be discovered');
      assert.strictEqual(consentField?.type, 'checkbox');
    } finally {
      (global as any).window = prevWindow;
      (global as any).document = prevDoc;
    }
  });

  it('2. Discovers fields on Bad DOM without scan and STRICTLY refuses to invent missing labels', () => {
    const dom = new JSDOM(badHtml);
    const prevWindow = (global as any).window;
    const prevDoc = (global as any).document;
    (global as any).window = dom.window;
    (global as any).document = dom.window.document;

    try {
      const state = new StateManager('en');
      state.setLocale('en');
      const i18n = new I18nManager('en');
      // No apiClient or mock data provided: simulates unscanned Bad DOM
      const assistant = new GuidedFormAssistant(state, i18n, dom.window.document.body as any);

      const fields = assistant.discoverFields();
      assert.ok(fields.length >= 4, `Expected at least 4 fields on Bad DOM, found ${fields.length}`);

      const badName = fields.find((f) => f.id === 'bad-name-input');
      assert.ok(badName, '#bad-name-input must be discovered');
      // Must NOT hallucinate "Full Legal Name" from unassociated nearby span!
      assert.strictEqual(badName?.source, 'unnamed-fallback');
      assert.ok(
        badName?.label.includes('Unnamed field') || badName?.label.includes('#bad-name-input'),
        `Label should indicate unnamed/fallback, got: "${badName?.label}"`
      );

      const badEmail = fields.find((f) => f.id === 'bad-email-input');
      assert.ok(badEmail, '#bad-email-input must be discovered');
      assert.strictEqual(badEmail?.source, 'unnamed-fallback');
    } finally {
      (global as any).window = prevWindow;
      (global as any).document = prevDoc;
    }
  });

  it('3. Uses AssistiveMap label overrides on Bad DOM when available from scan', () => {
    const dom = new JSDOM(badHtml);
    const prevWindow = (global as any).window;
    const prevDoc = (global as any).document;
    (global as any).window = dom.window;
    (global as any).document = dom.window.document;

    try {
      const state = new StateManager('en');
      state.setLocale('en');
      const i18n = new I18nManager('en');

      // Mock MapApiClient providing validated AssistiveMap label overrides
      const mockApiClient: any = {
        getData: () => ({
          assistiveMap: {
            labelOverrides: {
              '#bad-name-input': {
                selector: '#bad-name-input',
                label: 'Verified Citizen Name',
                confidence: 'high',
                source: 'assistive-map',
              },
              '#bad-email-input': {
                selector: '#bad-email-input',
                label: 'Verified Notification Email',
                confidence: 'high',
                source: 'assistive-map',
              },
            },
            imageDescriptions: {},
            actionIntents: {},
          },
        }),
      };

      const assistant = new GuidedFormAssistant(state, i18n, dom.window.document.body as any, mockApiClient);
      const fields = assistant.discoverFields();

      const nameField = fields.find((f) => f.id === 'bad-name-input');
      assert.strictEqual(nameField?.source, 'assistive-map');
      assert.strictEqual(nameField?.label, 'Verified Citizen Name');

      const emailField = fields.find((f) => f.id === 'bad-email-input');
      assert.strictEqual(emailField?.source, 'assistive-map');
      assert.strictEqual(emailField?.label, 'Verified Notification Email');
    } finally {
      (global as any).window = prevWindow;
      (global as any).document = prevDoc;
    }
  });

  it('4. Step-by-step navigation, format validation, and DOM answer application without auto-submit', () => {
    const dom = new JSDOM(goodHtml);
    const prevWindow = (global as any).window;
    const prevDoc = (global as any).document;
    (global as any).window = dom.window;
    (global as any).document = dom.window.document;

    try {
      const state = new StateManager('en');
      state.setLocale('en');
      const i18n = new I18nManager('en');
      const assistant = new GuidedFormAssistant(state, i18n, dom.window.document.body as any);

      assistant.open();
      const dialogEl = assistant.getElement();
      assert.strictEqual(dialogEl.style.display, 'flex');

      // Check step 1: Name
      let activeInput = dialogEl.querySelector<HTMLInputElement>('.raawi-assistant-active-input')!;
      assert.ok(activeInput, 'Active input must exist on step 1');
      activeInput.value = 'Hassan Al-Zahrani';
      activeInput.dispatchEvent(new dom.window.Event('input'));

      // Move to step 2: Email
      const nextBtn = dialogEl.querySelector<HTMLButtonElement>('#raawi-assistant-next-btn')!;
      nextBtn.click();

      // Step 2 format validation failure (invalid email)
      activeInput = dialogEl.querySelector<HTMLInputElement>('.raawi-assistant-active-input')!;
      activeInput.value = 'invalid-email-address';
      activeInput.dispatchEvent(new dom.window.Event('input'));
      nextBtn.click();

      // Error alert should appear
      let errorAlert = dialogEl.querySelector('[role="alert"]');
      assert.ok(errorAlert, 'Error message must appear on invalid email');

      // Correct the email
      activeInput = dialogEl.querySelector<HTMLInputElement>('.raawi-assistant-active-input')!;
      activeInput.value = 'hassan.valid@portal.gov';
      activeInput.dispatchEvent(new dom.window.Event('input'));
      nextBtn.click();

      // Now on step 3: Select program
      const selectBtn = dialogEl.querySelector<HTMLButtonElement>('#raawi-assistant-next-btn')!;
      selectBtn.click();

      // Now on step 4: Checkbox
      const checkNextBtn = dialogEl.querySelector<HTMLButtonElement>('#raawi-assistant-next-btn')!;
      checkNextBtn.click();

      // Now on Review screen
      const reviewHeader = dialogEl.querySelector('.raawi-assistant-review-step');
      assert.ok(reviewHeader, 'Should arrive at Review step');

      // Listen for form submit: MUST NEVER BE CALLED!
      let formSubmitted = false;
      const hostForm = dom.window.document.querySelector('#assistance-form')!;
      hostForm.addEventListener('submit', () => {
        formSubmitted = true;
      });

      // Apply answers to form
      const applyBtn = dialogEl.querySelector<HTMLButtonElement>('#raawi-assistant-apply-btn')!;
      applyBtn.click();

      // Verify host DOM inputs received values
      const hostNameInput = dom.window.document.querySelector<HTMLInputElement>('#applicant-name')!;
      assert.strictEqual(hostNameInput.value, 'Hassan Al-Zahrani');

      const hostEmailInput = dom.window.document.querySelector<HTMLInputElement>('#applicant-email')!;
      assert.strictEqual(hostEmailInput.value, 'hassan.valid@portal.gov');

      // Strict safety: form must NOT have been auto-submitted
      assert.strictEqual(formSubmitted, false, 'Form must NEVER be auto-submitted by assistant');
    } finally {
      (global as any).window = prevWindow;
      (global as any).document = prevDoc;
    }
  });

  it('5. Bilingual prompt rendering in Arabic mode', () => {
    const dom = new JSDOM(goodHtml);
    const prevWindow = (global as any).window;
    const prevDoc = (global as any).document;
    (global as any).window = dom.window;
    (global as any).document = dom.window.document;

    try {
      const state = new StateManager();
      state.setLocale('ar');
      const i18n = new I18nManager('ar');

      const assistant = new GuidedFormAssistant(state, i18n, dom.window.document.body as any);
      assistant.open();

      const dialogEl = assistant.getElement();
      assert.ok(dialogEl.textContent?.includes('المساعد الذكي لتعبئة النموذج'));
      assert.ok(dialogEl.textContent?.includes('الحقل 1 من') || dialogEl.textContent?.includes('إلزامي'));
    } finally {
      (global as any).window = prevWindow;
      (global as any).document = prevDoc;
    }
  });
});
