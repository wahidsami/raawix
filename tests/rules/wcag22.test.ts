import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PageArtifact } from '../../packages/core/src/index.js';
import {
  wcag2411Rule,
  wcag2412Rule,
  wcag2413Rule,
  wcag257Rule,
  wcag258Rule,
  wcag326Rule,
  wcag337Rule,
  wcag338Rule,
  wcag339Rule,
  allWcag22Rules,
  allWcagRules,
  RuleEngine,
} from '../../packages/rules/src/index.js';
import { calculateComplianceScores, aggregateScores } from '../../apps/scanner/src/utils/compliance-scoring.js';

function createMockPage(html: string): PageArtifact {
  return {
    pageNumber: 1,
    url: 'https://example.gov.sa/test',
    finalUrl: 'https://example.gov.sa/test',
    html,
  };
}

describe('WCAG 2.2 Rules Engine Suite', () => {
  it('registers all 9 new WCAG 2.2 rules in allWcag22Rules', () => {
    assert.equal(allWcag22Rules.length, 9);
    const ruleIds = allWcag22Rules.map((r) => r.id);
    assert.ok(ruleIds.includes('wcag-2.4.11'));
    assert.ok(ruleIds.includes('wcag-2.4.12'));
    assert.ok(ruleIds.includes('wcag-2.4.13'));
    assert.ok(ruleIds.includes('wcag-2.5.7'));
    assert.ok(ruleIds.includes('wcag-2.5.8'));
    assert.ok(ruleIds.includes('wcag-3.2.6'));
    assert.ok(ruleIds.includes('wcag-3.3.7'));
    assert.ok(ruleIds.includes('wcag-3.3.8'));
    assert.ok(ruleIds.includes('wcag-3.3.9'));
  });

  describe('SC 2.4.11: Focus Not Obscured (Minimum) (AA)', () => {
    it('passes when no fixed/sticky headers or overlays obscure focusable elements', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <main>
              <h1>Accessible Form</h1>
              <input type="text" name="name" id="name" />
              <button type="submit">Submit</button>
            </main>
          </body>
        </html>
      `);
      const result = wcag2411Rule.evaluate(page);
      assert.equal(result.status, 'pass');
      assert.equal(result.ruleId, 'wcag-2.4.11');
      assert.equal(result.level, 'AA');
    });

    it('fails when full-viewport overlay completely obscures interactive components without scroll-padding', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <div style="position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 9999;">
              Fullscreen blocking modal overlay
            </div>
            <main>
              <input type="text" id="blocked-input" />
            </main>
          </body>
        </html>
      `);
      const result = wcag2411Rule.evaluate(page);
      assert.equal(result.status, 'fail');
      assert.equal(result.level, 'AA');
      assert.ok(result.evidence.length > 0);
    });

    it('flags needs_review when sticky header partially overlaps content without scroll-padding', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <div style="position: fixed; top: 0; left: 0; width: 100%; height: 60px;">
              Sticky Header
            </div>
            <main style="margin-top: 20px;">
              <input type="text" id="top-input" />
            </main>
          </body>
        </html>
      `);
      const result = wcag2411Rule.evaluate(page);
      assert.equal(result.status, 'needs_review');
      assert.equal(result.level, 'AA');
    });

    it('passes when sticky header has scroll-padding mitigation', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html style="scroll-padding-top: 80px;">
          <body>
            <div style="position: fixed; top: 0; left: 0; width: 100%; height: 60px;">
              Sticky Header with scroll padding
            </div>
            <main>
              <input type="text" id="top-input" />
            </main>
          </body>
        </html>
      `);
      const result = wcag2411Rule.evaluate(page);
      assert.equal(result.status, 'pass');
      assert.equal(result.level, 'AA');
    });
  });

  describe('SC 2.4.12: Focus Not Obscured (Enhanced) (AAA)', () => {
    it('verifies strict non-obscuration level AAA passes when no fixed overlays exist', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <header role="banner"><h1>Header</h1></header>
            <main><button id="btn">Click me</button></main>
          </body>
        </html>
      `);
      const result = wcag2412Rule.evaluate(page);
      assert.equal(result.status, 'pass');
      assert.equal(result.level, 'AAA');
    });

    it('flags needs_review when any fixed overlay could partially obscure focused elements', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <div style="position: fixed; bottom: 0; width: 100%; height: 50px;">Floating Banner</div>
            <main><button id="btn">Click me</button></main>
          </body>
        </html>
      `);
      const result = wcag2412Rule.evaluate(page);
      assert.equal(result.status, 'needs_review');
      assert.equal(result.level, 'AAA');
    });
  });

  describe('SC 2.4.13: Focus Appearance (AAA)', () => {
    it('fails when outline is suppressed without alternative focus styling', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <head>
            <style>
              *:focus { outline: none; }
            </style>
          </head>
          <body>
            <button id="danger-btn">No focus indicator</button>
          </body>
        </html>
      `);
      const result = wcag2413Rule.evaluate(page);
      assert.equal(result.status, 'fail');
      assert.equal(result.level, 'AAA');
      assert.ok(result.evidence.length > 0);
    });

    it('does not fail when outline: none is accompanied by high-contrast box-shadow replacement', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <head>
            <style>
              button:focus { outline: none; box-shadow: 0 0 0 3px #0056b3; }
            </style>
          </head>
          <body>
            <button id="custom-focus-btn">Custom box-shadow focus</button>
          </body>
        </html>
      `);
      const result = wcag2413Rule.evaluate(page);
      assert.notEqual(result.status, 'fail');
      assert.ok(['pass', 'needs_review'].includes(result.status));
    });

    it('passes when focus indicator is preserved or enhanced', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <head>
            <style>
              button:focus { outline: 3px solid #0056b3; outline-offset: 2px; }
            </style>
          </head>
          <body>
            <button id="good-btn">Visible focus</button>
          </body>
        </html>
      `);
      const result = wcag2413Rule.evaluate(page);
      assert.ok(result.status === 'pass' || result.status === 'needs_review');
    });
  });

  describe('SC 2.5.7: Dragging Movements (AA)', () => {
    it('flags draggable element without single-pointer alternative', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <div draggable="true" id="drag-item">Drag to reorder</div>
          </body>
        </html>
      `);
      const result = wcag257Rule.evaluate(page);
      assert.ok(['fail', 'needs_review'].includes(result.status));
      assert.equal(result.level, 'AA');
    });

    it('passes when draggable element provides single-pointer button alternatives', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <div draggable="true" id="drag-item">Item 1</div>
            <button aria-label="Move item 1 up">▲</button>
            <button aria-label="Move item 1 down">▼</button>
          </body>
        </html>
      `);
      const result = wcag257Rule.evaluate(page);
      assert.equal(result.status, 'pass');
    });

    it('passes when draggable element provides non-button single-pointer controls (stepper / text input)', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <div draggable="true" id="drag-slider">Volume Slider</div>
            <input type="number" min="0" max="100" value="50" aria-label="Volume level" />
          </body>
        </html>
      `);
      const result = wcag257Rule.evaluate(page);
      assert.equal(result.status, 'pass');
    });

    it('flags dragging element when wrapper contains no clickable or keyboard controls', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <div id="container">
              <div draggable="true" id="draggable-card">Drag to reorder</div>
            </div>
          </body>
        </html>
      `);
      const result = wcag257Rule.evaluate(page);
      assert.equal(result.status, 'needs_review');
      assert.equal(result.level, 'AA');
      assert.ok(result.evidence.length > 0);
    });
  });

  describe('SC 2.5.8: Target Size (Minimum) (AA)', () => {
    it('fails when interactive target is smaller than 24x24px without exemption', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <button style="width: 14px; height: 14px;" id="tiny-btn">X</button>
          </body>
        </html>
      `);
      const result = wcag258Rule.evaluate(page);
      assert.equal(result.status, 'fail');
      assert.equal(result.level, 'AA');
      assert.ok(result.evidence.length > 0);
    });

    it('passes when buttons meet or exceed the 24x24px minimum size threshold', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <button style="width: 44px; height: 44px;" id="good-btn">Click</button>
          </body>
        </html>
      `);
      const result = wcag258Rule.evaluate(page);
      assert.equal(result.status, 'pass');
    });

    it('passes under the inline link exception in a sentence', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <p>For more details, visit our <a href="/terms" style="width: 12px; height: 12px;">Terms of Service</a> page.</p>
          </body>
        </html>
      `);
      const result = wcag258Rule.evaluate(page);
      assert.equal(result.status, 'pass');
    });

    it('passes under the native user-agent control exception (unmodified checkbox)', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <label><input type="checkbox" id="agree" /> I agree</label>
          </body>
        </html>
      `);
      const result = wcag258Rule.evaluate(page);
      assert.equal(result.status, 'pass');
    });

    it('passes under the 24px spacing-circle exception with margin offset', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <button style="width: 16px; height: 28px; margin-left: 10px; margin-right: 10px;" id="spaced-btn">i</button>
          </body>
        </html>
      `);
      const result = wcag258Rule.evaluate(page);
      assert.equal(result.status, 'pass');
    });
  });

  describe('SC 3.2.6: Consistent Help (A)', () => {
    it('passes when standard contact/help channels are present on the page', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <footer>
              <a href="/contact">اتصل بنا / Contact Us</a>
              <a href="/help">المساعدة / FAQ</a>
              <span class="phone">199099</span>
            </footer>
          </body>
        </html>
      `);
      const result = wcag326Rule.evaluate(page);
      assert.equal(result.status, 'pass');
      assert.equal(result.level, 'A');
    });

    it('passes or marks na when page contains no help mechanisms (WCAG 3.2.6 does not mandate help, only consistency when present)', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <div>Simple informational page without help mechanisms</div>
          </body>
        </html>
      `);
      const result = wcag326Rule.evaluate(page);
      assert.ok(['pass', 'na'].includes(result.status));
      assert.equal(result.level, 'A');
    });
  });

  describe('SC 3.3.7: Redundant Entry (A)', () => {
    it('flags duplicate form fields requesting the same data without autocomplete or reuse', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form>
              <label for="shipping-addr">Shipping Address</label>
              <input type="text" id="shipping-addr" name="shipping_address" />
              <label for="billing-addr">Billing Address</label>
              <input type="text" id="billing-addr" name="billing_address" />
            </form>
          </body>
        </html>
      `);
      const result = wcag337Rule.evaluate(page);
      assert.ok(['needs_review', 'fail'].includes(result.status));
      assert.equal(result.level, 'A');
    });

    it('passes when duplicate addresses include copy checkbox or autocomplete attributes', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form>
              <label for="shipping-addr">Shipping Address</label>
              <input type="text" id="shipping-addr" name="shipping_address" autocomplete="shipping street-address" />
              <label><input type="checkbox" id="same-as-shipping" /> Same as shipping</label>
            </form>
          </body>
        </html>
      `);
      const result = wcag337Rule.evaluate(page);
      assert.ok(['pass', 'needs_review'].includes(result.status));
    });

    it('passes when form processes contain single unrepeated user input fields', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form>
              <label for="name">Full Name</label>
              <input type="text" id="name" name="fullname" />
              <label for="email">Email</label>
              <input type="email" id="email" name="user_email" />
            </form>
          </body>
        </html>
      `);
      const result = wcag337Rule.evaluate(page);
      assert.equal(result.status, 'pass');
      assert.equal(result.level, 'A');
    });
  });

  describe('SC 3.3.8 & SC 3.3.9: Accessible Authentication (AA & AAA)', () => {
    it('fails 3.3.8 when paste is blocked on password inputs', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form>
              <input type="password" id="pwd" onpaste="return false;" />
            </form>
          </body>
        </html>
      `);
      const result = wcag338Rule.evaluate(page);
      assert.equal(result.status, 'fail');
      assert.equal(result.level, 'AA');
      assert.ok(result.evidence.length > 0);
    });

    it('passes 3.3.8 when password fields allow normal copy-paste and password managers', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form>
              <label for="pwd">Password</label>
              <input type="password" id="pwd" name="password" autocomplete="current-password" />
            </form>
          </body>
        </html>
      `);
      const result = wcag338Rule.evaluate(page);
      assert.equal(result.status, 'pass');
    });

    it('fails 3.3.8 when cognitive captcha puzzle is used in login form', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form>
              <input type="password" id="pwd" />
              <div class="captcha-box">Please enter characters from image</div>
            </form>
          </body>
        </html>
      `);
      const result = wcag338Rule.evaluate(page);
      assert.equal(result.status, 'fail');
      assert.equal(result.level, 'AA');
      assert.ok(result.evidence.length > 0);
    });

    it('evaluates 3.3.9 enhanced cognitive authentication level AAA', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form>
              <p>Solve this puzzle: What is 4 + 7?</p>
              <input type="text" id="captcha-math" name="captcha" />
            </form>
          </body>
        </html>
      `);
      const result = wcag339Rule.evaluate(page);
      assert.ok(['fail', 'needs_review'].includes(result.status));
      assert.equal(result.level, 'AAA');
    });

    it('strictly fails 3.3.9 level AAA when any cognitive puzzle or captcha is present in auth flow', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form action="/login">
              <input type="password" id="pwd" />
              <div id="captcha-container">Identify the traffic lights</div>
            </form>
          </body>
        </html>
      `);
      const result = wcag339Rule.evaluate(page);
      assert.equal(result.status, 'fail');
      assert.equal(result.level, 'AAA');
    });

    it('passes 3.3.9 when authentication form has zero cognitive challenges or puzzles', () => {
      const page = createMockPage(`
        <!DOCTYPE html>
        <html>
          <body>
            <form action="/auth">
              <input type="email" id="email" />
              <input type="password" id="pwd" />
              <button type="submit">Sign in</button>
            </form>
          </body>
        </html>
      `);
      const result = wcag339Rule.evaluate(page);
      assert.equal(result.status, 'pass');
      assert.equal(result.level, 'AAA');
    });
  });

  describe('Rule Engine & Compliance Scoring Integration', () => {
    it('evaluates all WCAG 2.2 rules in RuleEngine', async () => {
      const engine = new RuleEngine();
      engine.registerRules(allWcagRules);

      const page = createMockPage(`
        <!DOCTYPE html>
        <html lang="ar" dir="rtl">
          <head><title>صفحة اختبار</title></head>
          <body>
            <img src="test.jpg" alt="وصف الصورة" />
            <a href="#main" class="skip-link">انتقل إلى المحتوى</a>
            <main id="main">
              <h1>العنوان الرئيسي</h1>
              <button style="width: 44px; height: 44px;">إرسال</button>
            </main>
          </body>
        </html>
      `);

      const results = await engine.evaluatePage(page);
      assert.ok(results.length >= allWcagRules.length);

      // Verify 2.2 results are present (unmeasured <a class="skip-link"> without computedStyles -> needs_review)
      const r258 = results.find((r) => r.ruleId === 'wcag-2.5.8');
      assert.ok(r258);
      assert.equal(r258.status, 'needs_review');
    });

    it('computes distinct Level A, AA, and AAA compliance scores', () => {
      const ruleResults = [
        { level: 'A' as const, status: 'pass' as const },
        { level: 'A' as const, status: 'pass' as const },
        { level: 'AA' as const, status: 'pass' as const },
        { level: 'AA' as const, status: 'fail' as const },
        { level: 'AAA' as const, status: 'pass' as const },
        { level: 'AAA' as const, status: 'pass' as const },
      ];

      const scores = calculateComplianceScores(ruleResults);
      assert.equal(scores.scoreA, 100);
      assert.equal(scores.scoreAA, 50);
      assert.equal(scores.scoreAAA, 100);
      assert.equal(scores.aCounts.passed, 2);
      assert.equal(scores.aaCounts.failed, 1);
      assert.equal(scores.aaaCounts.passed, 2);

      // Verify aggregateScores with AAA
      const agg = aggregateScores([{ scores, pageCount: 1 }]);
      assert.equal(agg.scoreA, 100);
      assert.equal(agg.scoreAA, 50);
      assert.equal(agg.scoreAAA, 100);
    });
  });

  describe('Mission 10.0 Workstream 1: Computed Styles, External CSS & Missing Geometry', () => {
    it('returns needs_review (not silent pass) for 2.5.8 when target has no inline dimensions and geometry is missing', async () => {
      const page = createMockPage(`
        <html><body><button class="ext-small-btn">Go</button></body></html>
      `);
      const res = await wcag258Rule.evaluate(page);
      assert.equal(res.status, 'needs_review');
    });

    it('returns needs_review (not silent pass) for 2.4.11 and 2.4.12 when external CSS exists without rendered overlay geometry', async () => {
      const page = createMockPage(`
        <html><head><link rel="stylesheet" href="/styles.css"></head><body><button>Click</button></body></html>
      `);
      const r2411 = await wcag2411Rule.evaluate(page);
      const r2412 = await wcag2412Rule.evaluate(page);
      assert.equal(r2411.status, 'needs_review');
      assert.equal(r2412.status, 'needs_review');
    });

    it('detects external CSS undersized target (2.5.8) via computedStyles bounding-box measurements', async () => {
      const page = createMockPage(`<html><head><link rel="stylesheet" href="/app.css"></head><body><button id="tiny">X</button></body></html>`);
      page.computedStyles = {
        targetSizes: {
          sampledElements: [
            {
              selector: '#tiny',
              tagName: 'button',
              htmlSnippet: '<button id="tiny">X</button>',
              width: 18,
              height: 18,
              isInlineLink: false,
              isNativeControl: false,
              hasSpacingExemption: false,
            },
          ],
        },
      };
      const res = await wcag258Rule.evaluate(page);
      assert.equal(res.status, 'fail');
      assert.equal(res.evidence[0]?.selector, '#tiny');
    });

    it('prevents false positives in 2.5.8 for inline links, native controls, spacing exemptions, and >=24px rendered targets', async () => {
      const page = createMockPage(`<html><body><p>See <a href="/x">link</a></p><button id="ok">OK</button></body></html>`);
      page.computedStyles = {
        targetSizes: {
          sampledElements: [
            { selector: 'a', tagName: 'a', htmlSnippet: '<a href="/x">link</a>', width: 18, height: 14, isInlineLink: true, isNativeControl: false, hasSpacingExemption: false },
            { selector: 'input', tagName: 'input', htmlSnippet: '<input type="checkbox">', width: 13, height: 13, isInlineLink: false, isNativeControl: true, hasSpacingExemption: false },
            { selector: '#spaced', tagName: 'button', htmlSnippet: '<button id="spaced">•</button>', width: 16, height: 16, isInlineLink: false, isNativeControl: false, hasSpacingExemption: true },
            { selector: '#ok', tagName: 'button', htmlSnippet: '<button id="ok">OK</button>', width: 44, height: 44, isInlineLink: false, isNativeControl: false, hasSpacingExemption: false },
          ],
        },
      };
      const res = await wcag258Rule.evaluate(page);
      assert.equal(res.status, 'pass');
    });

    it('evaluates sticky and fixed overlays via computedStyles focusObscuration for 2.4.11 and 2.4.12', async () => {
      const page = createMockPage(`<html><body><div class="sticky-bar">Bar</div><button id="btn">Save</button></body></html>`);
      page.computedStyles = {
        focusObscuration: {
          hasStickyOrFixedOverlays: true,
          sampledElements: [
            {
              selector: '#btn',
              tagName: 'button',
              htmlSnippet: '<button id="btn">Save</button>',
              obscuredRatio: 1.0,
              obscuringSelectors: ['.sticky-bar'],
              hasScrollPadding: false,
            },
          ],
        },
      };
      const r2411 = await wcag2411Rule.evaluate(page);
      const r2412 = await wcag2412Rule.evaluate(page);
      assert.equal(r2411.status, 'fail');
      assert.equal(r2412.status, 'fail');
    });

    it('prevents false positives in 2.4.11 when sticky overlay does not obscure focusable elements', async () => {
      const page = createMockPage(`<html><body><header class="sticky">Nav</header><button id="btn">Save</button></body></html>`);
      page.computedStyles = {
        focusObscuration: {
          hasStickyOrFixedOverlays: true,
          sampledElements: [
            {
              selector: '#btn',
              tagName: 'button',
              htmlSnippet: '<button id="btn">Save</button>',
              obscuredRatio: 0,
              obscuringSelectors: [],
              hasScrollPadding: false,
            },
          ],
        },
      };
      const r2411 = await wcag2411Rule.evaluate(page);
      assert.equal(r2411.status, 'pass');
    });
  });
});
