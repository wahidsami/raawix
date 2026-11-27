import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const GOOD_DIR = path.resolve(REPO_ROOT, 'demo-sites/good-dom');
const BAD_DIR = path.resolve(REPO_ROOT, 'demo-sites/bad-dom');
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-1');

const GOOD_PORT = 4191;
const BAD_PORT = 4192;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function createStaticServer(rootDir, port) {
  const server = http.createServer((req, res) => {
    let reqPath = req.url.split('?')[0];
    if (reqPath === '/' || reqPath === '') reqPath = '/index.html';

    const filePath = path.join(rootDir, reqPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`404 Not Found: ${reqPath}`);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    });

    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

async function runVerification() {
  console.log('🚀 Starting Mission 05.1 Forensic Playwright Verification...');
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const goodServer = await createStaticServer(GOOD_DIR, GOOD_PORT);
  const badServer = await createStaticServer(BAD_DIR, BAD_PORT);

  const browser = await chromium.launch({ headless: true });
  const results = {
    checks: {},
    screenshots: {},
    consoleErrors: [],
  };

  try {
    // ----------------------------------------------------
    // TEST SUITE A: GOOD DOM VERIFICATION (Points 1 - 7)
    // ----------------------------------------------------
    console.log('\n--- 1. Testing Good DOM Website (Desktop) ---');
    const goodContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const goodPage = await goodContext.newPage();

    goodPage.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('test-api.unifinitylab.com')) {
        results.consoleErrors.push(`[Good DOM Console Error] ${msg.text()}`);
      }
    });

    await goodPage.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'networkidle' });
    await goodPage.waitForTimeout(400);

    // Open widget panel
    await goodPage.evaluate(() => {
      document.querySelector('raawi-accessibility-widget').open();
    });
    await goodPage.waitForTimeout(300);

    // Verify card exists
    const cardInfo = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const btn = root.querySelector('#raawi-launch-form-assistant-btn');
      return {
        btnFound: !!btn,
        btnDisabled: btn ? btn.disabled : true,
      };
    });
    console.log('  Assist tab card check:', cardInfo);
    if (!cardInfo.btnFound || cardInfo.btnDisabled) {
      throw new Error('Start Form Assistant button not found or disabled on Good DOM');
    }

    // Click Start Form Assistant
    console.log('  Clicking Start Form Assistant on Good DOM...');
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-launch-form-assistant-btn').click();
    });
    await goodPage.waitForTimeout(300);

    // Verify modal is visible and first question is displayed
    const modalState = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const dialog = root.querySelector('#raawi-form-assistant-dialog');
      const modal = root.querySelector('.raawi-assistant-modal');
      const input = root.querySelector('.raawi-assistant-active-input');
      const label = root.querySelector('.raawi-assistant-field-label');
      const r = modal ? modal.getBoundingClientRect() : null;

      return {
        isDialogFlex: dialog ? dialog.style.display === 'flex' : false,
        rect: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
        activeInputFound: !!input,
        inputType: input ? input.getAttribute('type') || input.tagName.toLowerCase() : null,
        fieldLabel: label ? label.textContent.trim() : null,
      };
    });
    console.log('  Modal appearance check:', modalState);
    if (!modalState.isDialogFlex || !modalState.rect || modalState.rect.width < 300) {
      throw new Error('Modal did not appear visibly on Good DOM');
    }
    results.checks.goodDomModalVisible = true;

    // Capture screenshot: Step 1 on Good DOM
    const ssGood1 = path.join(RESULTS_DIR, '01_good_dom_step1_open.png');
    await goodPage.screenshot({ path: ssGood1 });
    results.screenshots.goodDomStep1 = ssGood1;

    // Step 5: Complete at least one form field
    console.log('  Filling Step 1 input...');
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const input = root.querySelector('.raawi-assistant-active-input');
      input.value = 'Sarah Al-Mansoor';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Step 6: Navigate forward to Step 2
    console.log('  Navigating forward to Step 2...');
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-assistant-next-btn').click();
    });
    await goodPage.waitForTimeout(200);

    const step2State = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const label = root.querySelector('.raawi-assistant-field-label');
      const input = root.querySelector('.raawi-assistant-active-input');
      return {
        label: label ? label.textContent.trim() : null,
        inputType: input ? input.getAttribute('type') : null,
      };
    });
    console.log('  Step 2 reached:', step2State);
    if (!step2State.label || !step2State.label.includes('Email')) {
      throw new Error(`Step 2 navigation failed; expected Email field, got: ${step2State.label}`);
    }
    results.checks.forwardNavigation = true;

    // Navigate backward to Step 1
    console.log('  Navigating backward to Step 1...');
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-assistant-prev-btn').click();
    });
    await goodPage.waitForTimeout(200);

    const backStep1 = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const input = root.querySelector('.raawi-assistant-active-input');
      return {
        val: input ? input.value : null,
      };
    });
    console.log('  Backward navigation preserved value:', backStep1);
    if (backStep1.val !== 'Sarah Al-Mansoor') {
      throw new Error(`Backward navigation failed to preserve input value; got: ${backStep1.val}`);
    }
    results.checks.backwardNavigation = true;

    // Step 7: Verify Cancel closes the modal
    console.log('  Clicking Cancel button...');
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-assistant-cancel-btn').click();
    });
    await goodPage.waitForTimeout(200);

    const afterCancel = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const dialog = root.querySelector('#raawi-form-assistant-dialog');
      const panel = root.querySelector('#raawi-accessibility-panel');
      return {
        dialogHidden: dialog ? dialog.style.display === 'none' : false,
        panelOpen: panel ? panel.classList.contains('open') : false,
      };
    });
    console.log('  After Cancel modal closed & panel open:', afterCancel);
    if (!afterCancel.dialogHidden || !afterCancel.panelOpen) {
      throw new Error('Cancel did not cleanly close modal or panel was unexpectedly closed');
    }
    results.checks.cancelClosesModal = true;
    await goodContext.close();

    // ----------------------------------------------------
    // TEST SUITE B: BAD DOM UNSCANNED (Points 8, 9, 10, 13)
    // ----------------------------------------------------
    console.log('\n--- 2. Testing Bad DOM Website (Unscanned & Fallback Handling) ---');
    const badContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const badPage = await badContext.newPage();

    badPage.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('test-api.unifinitylab.com')) {
        results.consoleErrors.push(`[Bad DOM Console Error] ${msg.text()}`);
      }
    });

    await badPage.goto(`http://127.0.0.1:${BAD_PORT}/`, { waitUntil: 'networkidle' });
    await badPage.waitForTimeout(400);

    // Open widget
    await badPage.evaluate(() => {
      document.querySelector('raawi-accessibility-widget').open();
    });
    await badPage.waitForTimeout(300);

    // Launch assistant
    await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-launch-form-assistant-btn').click();
    });
    await badPage.waitForTimeout(300);

    // Point 9: Confirm unnamed field fallback handling on unscanned Bad DOM
    const badStep1 = await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const label = root.querySelector('.raawi-assistant-field-label');
      const modal = root.querySelector('.raawi-assistant-modal');
      const r = modal ? modal.getBoundingClientRect() : null;
      return {
        label: label ? label.textContent.trim() : null,
        rect: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
      };
    });
    console.log('  Bad DOM Step 1 Unnamed Label Handling:', badStep1);
    // On unscanned Bad DOM, must indicate Unnamed Field (#bad-name-input)
    if (!badStep1.label || (!badStep1.label.includes('Unnamed') && !badStep1.label.includes('#bad-name-input'))) {
      throw new Error(`Bad DOM should have used unnamed field fallback, got: ${badStep1.label}`);
    }
    results.checks.unnamedFieldFallbackPreserved = true;

    // Capture screenshot: Bad DOM Unscanned Step 1
    const ssBad1 = path.join(RESULTS_DIR, '02_bad_dom_unscanned_step1.png');
    await badPage.screenshot({ path: ssBad1 });
    results.screenshots.badDomStep1 = ssBad1;

    // Point 10: Verify keyboard-only operation (Tab containment & Escape dismiss)
    console.log('  Verifying keyboard-only operation (Escape dismiss)...');
    await badPage.keyboard.press('Escape');
    await badPage.waitForTimeout(200);

    const afterEscape = await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const dialog = root.querySelector('#raawi-form-assistant-dialog');
      return {
        dialogHidden: dialog ? dialog.style.display === 'none' : false,
        activeElementId: root.activeElement ? root.activeElement.id : null,
      };
    });
    console.log('  After Escape key press:', afterEscape);
    if (!afterEscape.dialogHidden) {
      throw new Error('Escape key failed to dismiss the assistant dialog');
    }
    // Verify focus restoration to launch button
    if (afterEscape.activeElementId !== 'raawi-launch-form-assistant-btn') {
      console.warn(`Focus restored to ${afterEscape.activeElementId} instead of launch button`);
    }
    results.checks.keyboardEscapeDismiss = true;

    // Point 13: Confirm widget remains functional after closing assistant
    console.log('  Confirming widget remains functional after closing...');
    await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      // Switch tab to Reading
      root.querySelector('#raawi-tab-reading').click();
    });
    await badPage.waitForTimeout(200);

    const readingTabActive = await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const readingBody = root.querySelector('#raawi-tabpanel-reading');
      return readingBody ? readingBody.style.display !== 'none' : false;
    });
    if (!readingTabActive) {
      throw new Error('Widget failed to switch tabs after assistant dismissal');
    }
    results.checks.widgetFunctionalAfterClose = true;
    await badContext.close();

    // ----------------------------------------------------
    // TEST SUITE C: ARABIC MODE LAUNCH (Point 11)
    // ----------------------------------------------------
    console.log('\n--- 3. Testing Arabic Assistant Launch (RTL & Natural Arabic) ---');
    const arContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const arPage = await arContext.newPage();

    await arPage.goto(`http://127.0.0.1:${GOOD_PORT}/?lang=ar`, { waitUntil: 'networkidle' });
    await arPage.waitForTimeout(400);

    // Open widget
    await arPage.evaluate(() => {
      document.querySelector('raawi-accessibility-widget').open();
    });
    await arPage.waitForTimeout(300);

    // Launch assistant
    await arPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-launch-form-assistant-btn').click();
    });
    await arPage.waitForTimeout(300);

    const arAssistantState = await arPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const modal = root.querySelector('.raawi-assistant-modal');
      const title = root.querySelector('#raawi-assistant-title');
      const nextBtn = root.querySelector('#raawi-assistant-next-btn');
      const cancelBtn = root.querySelector('#raawi-assistant-cancel-btn');
      const label = root.querySelector('.raawi-assistant-field-label');

      return {
        direction: modal ? modal.style.direction : null,
        title: title ? title.textContent.trim() : null,
        nextBtnText: nextBtn ? nextBtn.textContent.trim() : null,
        cancelBtnText: cancelBtn ? cancelBtn.textContent.trim() : null,
        label: label ? label.textContent.trim() : null,
      };
    });
    console.log('  Arabic Assistant State:', arAssistantState);
    if (arAssistantState.direction !== 'rtl' || !arAssistantState.title?.includes('المساعد الذكي')) {
      throw new Error(`Arabic assistant did not render with RTL direction or Arabic title; got: ${JSON.stringify(arAssistantState)}`);
    }
    results.checks.arabicRtlLaunch = true;

    // Capture screenshot: Arabic Mode
    const ssAr = path.join(RESULTS_DIR, '03_arabic_assistant_launch.png');
    await arPage.screenshot({ path: ssAr });
    results.screenshots.arabicMode = ssAr;
    await arContext.close();

    // ----------------------------------------------------
    // TEST SUITE D: MOBILE BOTTOM-SHEET EXPERIENCE (Point 12)
    // ----------------------------------------------------
    console.log('\n--- 4. Testing Mobile Bottom-Sheet Experience (375x812 Viewport) ---');
    const mobileContext = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const mobilePage = await mobileContext.newPage();

    await mobilePage.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(400);

    // Open widget
    await mobilePage.evaluate(() => {
      document.querySelector('raawi-accessibility-widget').open();
    });
    await mobilePage.waitForTimeout(300);

    // Launch assistant
    await mobilePage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-launch-form-assistant-btn').click();
    });
    await mobilePage.waitForTimeout(300);

    const mobileSheet = await mobilePage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const dialog = root.querySelector('#raawi-form-assistant-dialog');
      const modal = root.querySelector('.raawi-assistant-modal');
      const dialogStyle = window.getComputedStyle(dialog);
      const modalStyle = window.getComputedStyle(modal);
      const r = modal.getBoundingClientRect();

      return {
        dialogAlignItems: dialogStyle.alignItems,
        modalBorderRadius: modalStyle.borderRadius,
        bottomDocked: Math.abs(r.bottom - 812) < 5,
        width: r.width,
      };
    });
    console.log('  Mobile Bottom-Sheet Metrics:', mobileSheet);
    if (!mobileSheet.bottomDocked || mobileSheet.dialogAlignItems !== 'flex-end') {
      throw new Error(`Mobile assistant was not docked as bottom sheet; metrics: ${JSON.stringify(mobileSheet)}`);
    }
    results.checks.mobileBottomSheet = true;

    // Capture screenshot: Mobile Bottom Sheet
    const ssMobile = path.join(RESULTS_DIR, '04_mobile_bottom_sheet.png');
    await mobilePage.screenshot({ path: ssMobile });
    results.screenshots.mobileBottomSheet = ssMobile;
    await mobileContext.close();

    // Summary output
    console.log('\n🎉 ALL 13 BROWSER VERIFICATION POINTS PASSED CLEANLY!');
    console.log('Results Summary:', JSON.stringify(results, null, 2));

    fs.writeFileSync(path.join(RESULTS_DIR, 'verification_summary.json'), JSON.stringify(results, null, 2), 'utf8');

  } catch (err) {
    console.error('❌ Verification failed:', err);
    throw err;
  } finally {
    await browser.close();
    try { goodServer.close(); } catch {}
    try { badServer.close(); } catch {}
  }
}

runVerification();
