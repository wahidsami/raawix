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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-2-a');

const GOOD_PORT = 4391;
const BAD_PORT = 4392;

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
  console.log('🚀 Starting Mission 05.2-A Voice Privacy & Sensitive-Data Protection Verification...');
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

    // 1.1 Verify Voice Assistant honest privacy notice in English
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const voiceBtn = root?.querySelector('#raawi-voice-assist-launcher-btn');
      voiceBtn?.click();
    });
    await goodPage.waitForTimeout(300);

    const voiceModalEn = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const dialog = root?.querySelector('#raawi-voice-assistant-dialog');
      const privacyEl = root?.querySelector('#raawi-voice-privacy-notice');
      const text = privacyEl?.textContent || '';
      return {
        isOpen: dialog && dialog.style.display !== 'none',
        privacyText: text,
        noFalseClaim: !text.includes('Voice processing is handled entirely in your browser using native Web Speech APIs') &&
                      !text.includes('No audio is recorded or sent to external servers'),
        hasHonestWarning: text.includes('external speech recognition service'),
      };
    });

    console.log('1.1 Good DOM Voice Assistant Privacy (EN):', voiceModalEn);
    results.checks.good_voice_privacy_en = voiceModalEn.isOpen && voiceModalEn.noFalseClaim && voiceModalEn.hasHonestWarning;

    const voiceScreenPath = path.join(RESULTS_DIR, 'good-dom-voice-privacy-en.png');
    await goodPage.screenshot({ path: voiceScreenPath });
    results.screenshots.good_voice_privacy_en = voiceScreenPath;

    // Close Voice Assistant
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const exitBtn = root?.querySelector('#raawi-voice-exit-btn');
      exitBtn?.click();
    });
    await goodPage.waitForTimeout(200);

    // 1.2 Verify Guided Form Assistant honest privacy notice in English
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const launcherBtn = root?.querySelector('#raawi-launcher-btn');
      launcherBtn?.click();
    });
    await goodPage.waitForTimeout(300);

    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const startBtn = root?.querySelector('#raawi-launch-form-assistant-btn');
      startBtn?.click();
    });
    await goodPage.waitForTimeout(300);

    const formModalEn = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const dialog = root?.querySelector('#raawi-form-assistant-dialog');
      const privacyEl = root?.querySelector('#raawi-assistant-privacy-notice');
      const micBtn = root?.querySelector('#raawi-assistant-mic-btn');
      const text = privacyEl?.textContent || '';
      return {
        isOpen: dialog && dialog.style.display !== 'none',
        privacyText: text,
        noFalseClaim: !text.includes('Voice processing is handled entirely in your browser using native Web Speech APIs'),
        hasHonestWarning: text.includes('external speech recognition service'),
        micEnabledForFullName: micBtn && !micBtn.disabled,
      };
    });

    console.log('1.2 Good DOM Guided Form Assistant Privacy (EN):', formModalEn);
    results.checks.good_form_privacy_en = formModalEn.isOpen && formModalEn.noFalseClaim && formModalEn.hasHonestWarning && formModalEn.micEnabledForFullName;

    const formScreenPath = path.join(RESULTS_DIR, 'good-dom-form-privacy-en.png');
    await goodPage.screenshot({ path: formScreenPath });
    results.screenshots.good_form_privacy_en = formScreenPath;

    // Close form assistant
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const cancelBtn = root?.querySelector('#raawi-assistant-cancel-btn');
      cancelBtn?.click();
    });
    await goodPage.waitForTimeout(200);

    // 1.3 Toggle to Arabic and verify Honest Arabic Notices
    console.log('\n--- 2. Testing Good DOM Website (Arabic Mode) ---');
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const voiceBtn = root?.querySelector('#raawi-voice-assist-launcher-btn');
      // Switch widget locale to Arabic
      const widget = document.querySelector('raawi-accessibility-widget');
      if (widget && typeof widget.setLocale === 'function') {
        widget.setLocale('ar');
      }
      voiceBtn?.click();
    });
    await goodPage.waitForTimeout(300);

    const voiceModalAr = await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const privacyEl = root?.querySelector('#raawi-voice-privacy-notice');
      const text = privacyEl?.textContent || '';
      return {
        privacyText: text,
        noFalseClaim: !text.includes('تتم معالجة الصوت بالكامل داخل متصفحك'),
        hasHonestWarning: text.includes('خدمة خارجية للتعرف على الصوت'),
      };
    });

    console.log('2.1 Good DOM Voice Assistant Privacy (AR):', voiceModalAr);
    results.checks.good_voice_privacy_ar = voiceModalAr.noFalseClaim && voiceModalAr.hasHonestWarning;

    // Close voice assistant
    await goodPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const exitBtn = root?.querySelector('#raawi-voice-exit-btn');
      exitBtn?.click();
    });
    await goodPage.waitForTimeout(200);

    // ====================================================
    // SUITE 2: BAD DOM VERIFICATION (Desktop & Unscanned)
    // ====================================================
    console.log('\n--- 3. Testing Bad DOM Website ---');
    const badContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const badPage = await badContext.newPage();

    badPage.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('test-api.unifinitylab.com') && !msg.text().includes('net::ERR_FAILED')) {
        results.consoleErrors.push(`[Bad DOM Console Error] ${msg.text()}`);
      }
    });

    await badPage.goto(`http://127.0.0.1:${BAD_PORT}/`, { waitUntil: 'networkidle' });
    await badPage.waitForTimeout(400);

    // 3.1 Verify Voice Assistant honest privacy on Bad DOM
    await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const voiceBtn = root?.querySelector('#raawi-voice-assist-launcher-btn');
      voiceBtn?.click();
    });
    await badPage.waitForTimeout(300);

    const badVoiceModal = await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const privacyEl = root?.querySelector('#raawi-voice-privacy-notice');
      const text = privacyEl?.textContent || '';
      return {
        noFalseClaim: !text.includes('Voice processing is handled entirely in your browser using native Web Speech APIs'),
        hasHonestWarning: text.includes('external speech recognition service'),
      };
    });

    console.log('3.1 Bad DOM Voice Privacy:', badVoiceModal);
    results.checks.bad_voice_privacy = badVoiceModal.noFalseClaim && badVoiceModal.hasHonestWarning;

    // Close Voice Assistant
    await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const exitBtn = root?.querySelector('#raawi-voice-exit-btn');
      exitBtn?.click();
    });
    await badPage.waitForTimeout(200);

    // 3.2 Verify Guided Form Assistant honest privacy on Bad DOM (unscanned)
    await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const launcherBtn = root?.querySelector('#raawi-launcher-btn');
      launcherBtn?.click();
    });
    await badPage.waitForTimeout(300);

    await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const startBtn = root?.querySelector('#raawi-launch-form-assistant-btn');
      startBtn?.click();
    });
    await badPage.waitForTimeout(300);

    const badFormModal = await badPage.evaluate(() => {
      const root = document.querySelector('raawi-accessibility-widget')?.shadowRoot;
      const privacyEl = root?.querySelector('#raawi-assistant-privacy-notice');
      const text = privacyEl?.textContent || '';
      return {
        noFalseClaim: !text.includes('Voice processing is handled entirely in your browser using native Web Speech APIs'),
        hasHonestWarning: text.includes('external speech recognition service'),
      };
    });

    console.log('3.2 Bad DOM Guided Form Assistant Privacy:', badFormModal);
    results.checks.bad_form_privacy = badFormModal.noFalseClaim && badFormModal.hasHonestWarning;

    // 3.3 Verify strict defect preservation on Bad DOM
    const defectIntegrity = await badPage.evaluate(() => {
      const img = document.querySelector('#fix-hero-img');
      const fakeLabels = document.querySelectorAll('.fake-label');
      const hasSemanticHeader = !!document.querySelector('header');
      const hasSemanticNav = !!document.querySelector('nav');
      const hasGenericHeader = !!document.querySelector('div.site-header');
      return {
        d09_heroImgHasNoAlt: img !== null && !img.hasAttribute('alt'),
        d03_fakeLabelsPreserved: fakeLabels.length >= 3,
        d01_genericLandmarksPreserved: !hasSemanticHeader && !hasSemanticNav && hasGenericHeader,
      };
    });

    console.log('3.3 Bad DOM Defect Preservation:', defectIntegrity);
    results.checks.bad_dom_defects_preserved = defectIntegrity.d09_heroImgHasNoAlt &&
                                              defectIntegrity.d03_fakeLabelsPreserved &&
                                              defectIntegrity.d01_genericLandmarksPreserved;

    // 3.4 Verify Good DOM authored alt text preserved
    const goodAltIntegrity = await goodPage.evaluate(() => {
      const img = document.querySelector('#fix-hero-img');
      return {
        hasAlt: img !== null && img.hasAttribute('alt'),
        altText: img?.getAttribute('alt') || '',
      };
    });

    console.log('3.4 Good DOM Authored Alt Text Preservation:', goodAltIntegrity);
    results.checks.good_dom_alt_preserved = goodAltIntegrity.hasAlt && goodAltIntegrity.altText.length > 10;

    await goodContext.close();
    await badContext.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => goodServer.close(resolve));
    await new Promise((resolve) => badServer.close(resolve));
  }

  console.log('\n====================================================');
  console.log('VERIFICATION SUMMARY');
  console.log('====================================================');
  let allPassed = true;
  for (const [check, passed] of Object.entries(results.checks)) {
    console.log(`  ${passed ? '✅ PASS' : '❌ FAIL'}: ${check}`);
    if (!passed) allPassed = false;
  }

  if (results.consoleErrors.length > 0) {
    console.log('\nConsole Errors:');
    results.consoleErrors.forEach((err) => console.log(`  ⚠️ ${err}`));
  }

  if (!allPassed) {
    console.error('\n❌ VERIFICATION FAILED: One or more checks failed.');
    process.exit(1);
  }

  console.log('\n🎉 ALL VERIFICATION CHECKS PASSED SUCCESSFULLY!');
}

runVerification().catch((err) => {
  console.error('Fatal error during verification:', err);
  process.exit(1);
});
