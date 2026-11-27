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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-2');

const GOOD_PORT = 4291;
const BAD_PORT = 4292;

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
  console.log('🚀 Starting Mission 05.2 Voice Accessibility & Form Assistant Reliability Verification...');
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
    // ====================================================
    // SUITE 1: GOOD DOM VERIFICATION (Desktop & Mobile)
    // ====================================================
    console.log('\n--- 1. Testing Good DOM Website (Desktop) ---');
    const goodContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const goodPage = await goodContext.newPage();

    goodPage.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('test-api.unifinitylab.com') && !msg.text().includes('net::ERR_FAILED')) {
        results.consoleErrors.push(`[Good DOM Console Error] ${msg.text()}`);
      }
    });

    await goodPage.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'networkidle' });
    await goodPage.waitForTimeout(400);

    // 1.1 Verify Accessible Launcher & Voice Launcher Button
    const launcherState = await goodPage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const root = widget?.shadowRoot;
      const mainBtn = root?.querySelector('#raawi-launcher-btn');
      const voiceBtn = root?.querySelector('#raawi-voice-assist-launcher-btn');
      return {
        widgetPresent: !!widget,
        mainBtnLabel: mainBtn?.getAttribute('aria-label'),
        mainBtnExpanded: mainBtn?.getAttribute('aria-expanded'),
        voiceBtnLabel: voiceBtn?.getAttribute('aria-label'),
        voiceBtnFound: !!voiceBtn,
      };
    });

    console.log('Launcher State:', launcherState);
    results.checks['good_launcher_accessible_name'] = launcherState.mainBtnLabel === 'Open Raawi X Accessibility Assistant';
    results.checks['good_voice_launcher_btn'] = launcherState.voiceBtnFound && launcherState.voiceBtnLabel === 'Start Raawi Voice Assistance';

    // 1.2 Open Voice Assistant via Companion Button
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-voice-assist-launcher-btn').click();
    });
    await goodPage.waitForTimeout(300);

    const voiceModalState = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const dialog = root.querySelector('#raawi-voice-assistant-dialog');
      const liveRegion = root.querySelector('#raawi-voice-live-region');
      const statusBadge = root.querySelector('#raawi-voice-status-badge');
      const startBtn = root.querySelector('#raawi-voice-start-btn');
      const exitBtn = root.querySelector('#raawi-voice-exit-btn');
      return {
        isOpen: dialog && window.getComputedStyle(dialog).display === 'flex',
        liveRegionFound: !!liveRegion,
        statusText: statusBadge?.textContent?.trim(),
        startBtnFound: !!startBtn,
        exitBtnFound: !!exitBtn,
      };
    });

    console.log('Voice Assistant Modal State:', voiceModalState);
    results.checks['good_voice_assistant_modal_opens'] = voiceModalState.isOpen;
    results.checks['good_voice_in_modal_live_region'] = voiceModalState.liveRegionFound;

    const voiceShot = path.join(RESULTS_DIR, '01-good-dom-voice-assistant.png');
    await goodPage.screenshot({ path: voiceShot, fullPage: false });
    results.screenshots['good_voice_modal'] = voiceShot;

    // 1.3 Test Voice Command Execution in Browser
    const voiceCmdRes = await goodPage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const va = widget.getVoiceAssistant();
      const initialSize = widget.getStateManager().getSettings().textSize;
      va.processVoiceCommand('increase text size');
      const newSize = widget.getStateManager().getSettings().textSize;
      return {
        increased: newSize > initialSize,
        initialSize,
        newSize,
      };
    });

    console.log('Voice Command Execution:', voiceCmdRes);
    results.checks['good_voice_command_executed'] = voiceCmdRes.increased;

    // Close voice assistant
    await goodPage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      widget.getVoiceAssistant().close();
    });
    await goodPage.waitForTimeout(200);

    // 1.4 Test Repaired Guided Form Assistant on Good DOM
    await goodPage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      widget.open();
    });
    await goodPage.waitForTimeout(300);

    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-launch-form-assistant-btn').click();
    });
    await goodPage.waitForTimeout(300);

    const formAssistantState = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const dialog = root.querySelector('#raawi-form-assistant-dialog');
      const liveRegion = root.querySelector('#raawi-assistant-live-region');
      const speakBtn = root.querySelector('#raawi-assistant-speak-prompt-btn');
      const repeatBtn = root.querySelector('#raawi-assistant-repeat-prompt-btn');
      const micBtn = root.querySelector('#raawi-assistant-mic-btn');
      const cancelBtn = root.querySelector('#raawi-assistant-cancel-btn');
      return {
        isOpen: dialog && window.getComputedStyle(dialog).display === 'flex',
        liveRegionFound: !!liveRegion,
        speakBtnFound: !!speakBtn,
        repeatBtnFound: !!repeatBtn,
        micBtnFound: !!micBtn,
        cancelBtnFound: !!cancelBtn,
      };
    });

    console.log('Form Assistant State (Good DOM):', formAssistantState);
    results.checks['good_form_assistant_dialog_opens'] = formAssistantState.isOpen;
    results.checks['good_form_assistant_live_region'] = formAssistantState.liveRegionFound;
    results.checks['good_form_assistant_speak_btn'] = formAssistantState.speakBtnFound;
    results.checks['good_form_assistant_repeat_btn'] = formAssistantState.repeatBtnFound;

    const formShot = path.join(RESULTS_DIR, '02-good-dom-form-assistant.png');
    await goodPage.screenshot({ path: formShot, fullPage: false });
    results.screenshots['good_form_assistant'] = formShot;

    // Test Cancel button dismisses dialog
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-assistant-cancel-btn').click();
    });
    await goodPage.waitForTimeout(200);

    const isClosedAfterCancel = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const dialog = root.querySelector('#raawi-form-assistant-dialog');
      return !dialog || window.getComputedStyle(dialog).display === 'none';
    });
    results.checks['good_form_assistant_cancel_works'] = isClosedAfterCancel;

    await goodContext.close();

    // ====================================================
    // SUITE 2: UNSCANNED BAD DOM VERIFICATION (Desktop)
    // ====================================================
    console.log('\n--- 2. Testing Unscanned Bad DOM Website (Desktop) ---');
    const badContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const badPage = await badContext.newPage();

    badPage.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('test-api.unifinitylab.com') && !msg.text().includes('net::ERR_FAILED')) {
        results.consoleErrors.push(`[Bad DOM Console Error] ${msg.text()}`);
      }
    });

    await badPage.goto(`http://127.0.0.1:${BAD_PORT}/`, { waitUntil: 'networkidle' });
    await badPage.waitForTimeout(400);

    // 2.1 Verify Bad DOM Defects D-01 through D-09 are preserved
    const badDomIntegrity = await badPage.evaluate(() => {
      const heroImg = document.querySelector('#fix-hero-img');
      const hasAlt = heroImg?.hasAttribute('alt');
      const fakeLabels = document.querySelectorAll('span.fake-label');
      return {
        heroImgFound: !!heroImg,
        heroMissingAltD09: hasAlt === false,
        fakeLabelsPreserved: fakeLabels.length >= 3,
      };
    });

    console.log('Bad DOM Defects Preservation:', badDomIntegrity);
    results.checks['bad_dom_d09_preserved'] = badDomIntegrity.heroMissingAltD09;
    results.checks['bad_dom_fake_labels_preserved'] = badDomIntegrity.fakeLabelsPreserved;

    // 2.2 Verify Unscanned Bad DOM Fallback in Guided Form Assistant
    await badPage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      widget.getFormAssistant().open();
    });
    await badPage.waitForTimeout(300);

    const badFormState = await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const labelEl = root.querySelector('.raawi-assistant-field-label');
      const warningEl = root.querySelector('.raawi-assistant-step-card div[style*="color: #b91c1c"]');
      const liveRegion = root.querySelector('#raawi-assistant-live-region');
      return {
        fieldLabel: labelEl?.textContent?.trim(),
        warningFound: !!warningEl,
        warningText: warningEl?.textContent?.trim(),
        liveRegionFound: !!liveRegion,
      };
    });

    console.log('Unscanned Bad DOM Form Assistant State:', badFormState);
    results.checks['bad_unscanned_label_fallback'] = badFormState.fieldLabel?.includes('Unnamed field');
    results.checks['bad_unscanned_warning_notice'] = badFormState.warningFound;

    const badFormShot = path.join(RESULTS_DIR, '03-bad-dom-unscanned-fallback.png');
    await badPage.screenshot({ path: badFormShot, fullPage: false });
    results.screenshots['bad_unscanned_fallback'] = badFormShot;

    // 2.3 Verify Review Step Cancel Button on Bad DOM
    const reviewCancelState = await badPage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const fa = widget.getFormAssistant();
      // Jump to review step
      const fieldsCount = fa.getDiscoveredFieldsCount();
      for (let i = 0; i < fieldsCount; i++) {
        fa.skipStep();
      }
      const root = widget.shadowRoot;
      const reviewCancel = root.querySelector('#raawi-assistant-review-cancel-btn');
      return {
        reviewCancelFound: !!reviewCancel,
      };
    });

    console.log('Review Step Cancel Button State:', reviewCancelState);
    results.checks['bad_review_step_cancel_btn_found'] = reviewCancelState.reviewCancelFound;

    // Click review cancel button
    await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      root.querySelector('#raawi-assistant-review-cancel-btn').click();
    });
    await badPage.waitForTimeout(200);

    const isClosedAfterReviewCancel = await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const dialog = root.querySelector('#raawi-form-assistant-dialog');
      return !dialog || window.getComputedStyle(dialog).display === 'none';
    });
    results.checks['bad_review_cancel_closes_assistant'] = isClosedAfterReviewCancel;

    await badContext.close();

    // ====================================================
    // SUITE 3: ARABIC MODE BILINGUAL VERIFICATION
    // ====================================================
    console.log('\n--- 3. Testing Arabic Mode Language Switcher & RTL ---');
    const arContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const arPage = await arContext.newPage();

    await arPage.goto(`http://127.0.0.1:${GOOD_PORT}/?lang=ar`, { waitUntil: 'networkidle' });
    await arPage.waitForTimeout(400);

    const arLauncherState = await arPage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const root = widget?.shadowRoot;
      const mainBtn = root?.querySelector('#raawi-launcher-btn');
      const voiceBtn = root?.querySelector('#raawi-voice-assist-launcher-btn');
      return {
        mainLabel: mainBtn?.getAttribute('aria-label'),
        voiceLabel: voiceBtn?.getAttribute('aria-label'),
        dir: widget?.getAttribute('dir'),
      };
    });

    console.log('Arabic Launcher State:', arLauncherState);
    results.checks['arabic_launcher_accessible_name'] = arLauncherState.mainLabel === 'فتح مساعد راوي لإمكانية الوصول';
    results.checks['arabic_voice_launcher_btn'] = arLauncherState.voiceLabel === 'بدء المساعد الصوتي لراوي';
    results.checks['arabic_widget_dir_rtl'] = arLauncherState.dir === 'rtl';

    // Open Arabic Voice Assistant
    await arPage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      widget.openVoiceAssistant();
    });
    await arPage.waitForTimeout(300);

    const arVoiceShot = path.join(RESULTS_DIR, '04-arabic-voice-assistant.png');
    await arPage.screenshot({ path: arVoiceShot, fullPage: false });
    results.screenshots['arabic_voice_assistant'] = arVoiceShot;

    await arContext.close();

    // ====================================================
    // SUITE 4: MOBILE VIEWPORT VERIFICATION (375x812)
    // ====================================================
    console.log('\n--- 4. Testing Mobile Viewport Bottom Sheet (375x812) ---');
    const mobileContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await mobileContext.newPage();

    await mobilePage.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(400);

    // Open Guided Form Assistant on mobile
    await mobilePage.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      widget.getFormAssistant().open();
    });
    await mobilePage.waitForTimeout(300);

    const mobileSheetMetrics = await mobilePage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget').shadowRoot;
      const modal = root.querySelector('.raawi-assistant-modal');
      const rect = modal.getBoundingClientRect();
      const style = window.getComputedStyle(modal);
      return {
        bottom: rect.bottom,
        windowHeight: window.innerHeight,
        borderRadius: style.borderRadius,
        isDockedBottom: Math.abs(rect.bottom - window.innerHeight) <= 2,
      };
    });

    console.log('Mobile Sheet Metrics:', mobileSheetMetrics);
    results.checks['mobile_form_assistant_bottom_docked'] = mobileSheetMetrics.isDockedBottom;

    const mobileShot = path.join(RESULTS_DIR, '05-mobile-bottom-sheet-375x812.png');
    await mobilePage.screenshot({ path: mobileShot, fullPage: false });
    results.screenshots['mobile_sheet'] = mobileShot;

    await mobileContext.close();

  } finally {
    await browser.close();
    await new Promise((resolve) => goodServer.close(resolve));
    await new Promise((resolve) => badServer.close(resolve));
  }

  // Summary Report
  console.log('\n======================================================');
  console.log('📊 MISSION 05.2 BROWSER VERIFICATION AUDIT SUMMARY');
  console.log('======================================================');
  let allPass = true;
  for (const [check, passed] of Object.entries(results.checks)) {
    console.log(`${passed ? '✅ PASS' : '❌ FAIL'}: ${check}`);
    if (!passed) allPass = false;
  }

  console.log(`\n📸 Screenshots Generated: ${Object.keys(results.screenshots).length}`);
  for (const [key, p] of Object.entries(results.screenshots)) {
    console.log(`  - ${key}: ${p}`);
  }

  if (results.consoleErrors.length > 0) {
    console.log(`\n⚠️ Console Errors Detected: ${results.consoleErrors.length}`);
    results.consoleErrors.forEach((err) => console.log(`  - ${err}`));
  } else {
    console.log('\n✅ Zero Unexpected Console Errors Detected.');
  }

  console.log(`\nOverall Verdict: ${allPass ? '🏆 100% PASS' : '❌ SOME CHECKS FAILED'}`);
  process.exit(allPass ? 0 : 1);
}

runVerification().catch((err) => {
  console.error('Fatal execution error in verification:', err);
  process.exit(1);
});
