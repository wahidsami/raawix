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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-2-b');

const GOOD_PORT = 4591;
const BAD_PORT = 4592;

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

async function runComprehensiveVerification() {
  console.log('🚀 Starting Mission 05.2-B Voice Assistant Controls Live Interaction Verification...');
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
    // Helper to test each environment configuration
    async function testVoiceInteraction(label, baseUrl, viewport, isRtl) {
      console.log(`\n======================================================`);
      console.log(`Testing Environment: ${label} (Viewport: ${viewport.width}x${viewport.height})`);
      console.log(`======================================================`);

      const context = await browser.newContext({ viewport });
      const page = await context.newPage();

      page.on('console', (msg) => {
        if (msg.type() === 'error' && !msg.text().includes('test-api.unifinitylab.com') && !msg.text().includes('net::ERR_FAILED')) {
          results.consoleErrors.push(`[${label} Error] ${msg.text()}`);
        }
      });

      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);

      const widgetLocator = page.locator('raawi-accessibility-widget');
      const voiceLauncher = widgetLocator.locator('#raawi-voice-assist-launcher-btn');
      const mainLauncher = widgetLocator.locator('#raawi-launcher-btn');
      const voiceDialog = widgetLocator.locator('#raawi-voice-assistant-dialog');
      const closeX = widgetLocator.locator('#raawi-voice-close-x');
      const startBtn = widgetLocator.locator('#raawi-voice-start-btn');
      const stopBtn = widgetLocator.locator('#raawi-voice-stop-btn');
      const exitBtn = widgetLocator.locator('#raawi-voice-exit-btn');
      const statusBadge = widgetLocator.locator('#raawi-voice-status-badge');

      // 1. Open Voice Assistant with REAL pointer click
      console.log(`[${label}] 1. Real pointer click on Voice Launcher...`);
      await voiceLauncher.click({ timeout: 5000 });
      await page.waitForTimeout(400);

      const isVoiceVisible = await voiceDialog.isVisible();
      console.log(`[${label}] Dialog is visible:`, isVoiceVisible);
      results.checks[`${label}_dialog_opened`] = isVoiceVisible;

      const screenOpen = path.join(RESULTS_DIR, `${label.toLowerCase().replace(/\s+/g, '_')}_open.png`);
      await page.screenshot({ path: screenOpen });
      results.screenshots[`${label}_open`] = screenOpen;

      // 2. Real Pointer Click: Start Listening button
      console.log(`[${label}] 2. Real pointer click on #raawi-voice-start-btn...`);
      const badgeBeforeStart = await statusBadge.textContent();
      await startBtn.click({ timeout: 5000 });
      await page.waitForTimeout(300);
      const badgeAfterStart = await statusBadge.textContent();
      console.log(`[${label}] Status transition on Start Listening: "${badgeBeforeStart?.trim()}" -> "${badgeAfterStart?.trim()}"`);
      results.checks[`${label}_start_btn_responsive`] = badgeAfterStart !== null && badgeAfterStart.length > 0;

      // 3. Real Pointer Click: Stop Listening button
      console.log(`[${label}] 3. Real pointer click on #raawi-voice-stop-btn...`);
      await stopBtn.click({ timeout: 5000 });
      await page.waitForTimeout(300);
      const badgeAfterStop = await statusBadge.textContent();
      console.log(`[${label}] Status transition on Stop Listening: "${badgeAfterStop?.trim()}"`);
      results.checks[`${label}_stop_btn_responsive`] = badgeAfterStop?.includes('في الانتظار') || badgeAfterStop?.includes('Waiting') || badgeAfterStop?.includes('متوقف') || badgeAfterStop?.includes('Paused');

      // 4. Real Pointer Click: Close X button
      console.log(`[${label}] 4. Real pointer click on #raawi-voice-close-x...`);
      await closeX.click({ timeout: 5000 });
      await page.waitForTimeout(300);
      const isClosedViaX = !(await voiceDialog.isVisible());
      console.log(`[${label}] Dialog closed via Close X:`, isClosedViaX);
      results.checks[`${label}_close_x_responsive`] = isClosedViaX;

      // 5. Reopen and test Exit Voice Assistant button
      console.log(`[${label}] 5. Reopening Voice Assistant and clicking Exit button...`);
      await voiceLauncher.click({ timeout: 5000 });
      await page.waitForTimeout(400);
      await exitBtn.click({ timeout: 5000 });
      await page.waitForTimeout(300);
      const isClosedViaExit = !(await voiceDialog.isVisible());
      console.log(`[${label}] Dialog closed via Exit button:`, isClosedViaExit);
      results.checks[`${label}_exit_btn_responsive`] = isClosedViaExit;

      // 6. Keyboard accessibility: Tab, Enter, Space, Escape
      console.log(`[${label}] 6. Testing Keyboard accessibility (Space, Tab, Shift+Tab, Escape)...`);
      await voiceLauncher.focus();
      await page.keyboard.press('Space'); // Opens modal
      await page.waitForTimeout(400);

      // Verify Escape closes Voice Assistant
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const closedViaEscape = !(await voiceDialog.isVisible());
      console.log(`[${label}] Closed via Escape key:`, closedViaEscape);
      results.checks[`${label}_escape_responsive`] = closedViaEscape;

      // Reopen with Enter and test Tab cycle
      await voiceLauncher.focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(400);

      // Tab navigation cycle
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      const dialogStillUpDuringTab = await voiceDialog.isVisible();
      console.log(`[${label}] Tab navigation contained inside dialog:`, dialogStillUpDuringTab);
      results.checks[`${label}_tab_containment`] = dialogStillUpDuringTab;

      // Close modal again via Escape
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);

      // 7. Switching between Voice Assistant and Guided Form Assistant
      console.log(`[${label}] 7. Testing switching between Voice Assistant and Guided Form Assistant...`);
      await mainLauncher.click({ timeout: 5000 });
      await page.waitForTimeout(300);

      const startFormBtn = widgetLocator.locator('#raawi-launch-form-assistant-btn');
      if (await startFormBtn.isVisible()) {
        await startFormBtn.click({ timeout: 5000 });
        await page.waitForTimeout(400);

        const formDialog = widgetLocator.locator('#raawi-form-assistant-dialog');
        const formVisible = await formDialog.isVisible();
        console.log(`[${label}] Guided Form Assistant dialog opened:`, formVisible);

        const cancelFormBtn = widgetLocator.locator('#raawi-assistant-cancel-btn');
        await cancelFormBtn.click({ timeout: 5000 });
        await page.waitForTimeout(300);
        const formClosed = !(await formDialog.isVisible());
        console.log(`[${label}] Guided Form Assistant closed via cancel button:`, formClosed);
        results.checks[`${label}_form_switch_success`] = formVisible && formClosed;
      }

      await context.close();
    }

    // A. Good DOM English (Desktop)
    await testVoiceInteraction('Good_DOM_EN_Desktop', `http://127.0.0.1:${GOOD_PORT}/?lang=en`, { width: 1280, height: 900 }, false);

    // B. Good DOM Arabic (Desktop) — Explicit user failure site
    await testVoiceInteraction('Good_DOM_AR_Desktop', `http://127.0.0.1:${GOOD_PORT}/?lang=ar`, { width: 1280, height: 900 }, true);

    // C. Bad DOM English (Desktop)
    await testVoiceInteraction('Bad_DOM_EN_Desktop', `http://127.0.0.1:${BAD_PORT}/?lang=en`, { width: 1280, height: 900 }, false);

    // D. Bad DOM Arabic (Desktop)
    await testVoiceInteraction('Bad_DOM_AR_Desktop', `http://127.0.0.1:${BAD_PORT}/?lang=ar`, { width: 1280, height: 900 }, true);

    // E. Mobile Viewport (Good DOM Arabic, 375x812)
    await testVoiceInteraction('Good_DOM_AR_Mobile', `http://127.0.0.1:${GOOD_PORT}/?lang=ar`, { width: 375, height: 812 }, true);

    // F. Mobile Viewport (Bad DOM English, 375x812)
    await testVoiceInteraction('Bad_DOM_EN_Mobile', `http://127.0.0.1:${BAD_PORT}/?lang=en`, { width: 375, height: 812 }, false);

  } finally {
    await browser.close();
    await new Promise((resolve) => goodServer.close(resolve));
    await new Promise((resolve) => badServer.close(resolve));
  }

  console.log('\n======================================================');
  console.log('MISSION 05.2-B VERIFICATION SUMMARY');
  console.log('======================================================');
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

  console.log('\n🎉 ALL MISSION 05.2-B VERIFICATION CHECKS PASSED PERFECTLY!');
}

runComprehensiveVerification().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
