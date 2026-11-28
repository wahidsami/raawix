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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-4-a');

const GOOD_PORT = 4597;
const BAD_PORT = 4598;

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

async function runMission054AVerification() {
  console.log('🚀 Starting Mission 05.4-A Continuous Hands-Free Voice Assistant Verification...');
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
    async function testSite(label, baseUrl) {
      console.log(`\n======================================================`);
      console.log(`Testing Demo Site: ${label} (${baseUrl})`);
      console.log(`======================================================`);

      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();

      page.on('console', (msg) => {
        if (msg.type() === 'error' && !msg.text().includes('test-api.unifinitylab.com') && !msg.text().includes('net::ERR_FAILED')) {
          results.consoleErrors.push(`[${label} Error] ${msg.text()}`);
        }
      });

      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.waitForTimeout(400);

      const widgetLocator = page.locator('raawi-accessibility-widget');
      await widgetLocator.waitFor({ state: 'attached', timeout: 5000 });

      const voiceDialog = widgetLocator.locator('#raawi-voice-assistant-dialog');
      const micToggleBtn = widgetLocator.locator('#raawi-voice-start-btn');
      const exitBtn = widgetLocator.locator('#raawi-voice-exit-btn');
      const closeX = widgetLocator.locator('#raawi-voice-close-x');
      const statusBadge = widgetLocator.locator('#raawi-voice-status-badge');
      const meterFill = widgetLocator.locator('#raawi-mic-meter-fill');

      // 1. Hands-Free Activation via Ctrl + F10
      console.log(`[1] Testing desktop shortcut Ctrl + F10 hands-free activation...`);
      await page.keyboard.press('Control+F10');
      await page.waitForTimeout(300);

      const isDialogVisible = await voiceDialog.isVisible();
      console.log(`    Voice Assistant dialog visible: ${isDialogVisible}`);
      results.checks[`${label}_ctrl_f10_opens`] = isDialogVisible;

      // 2. Automatic continuous listening without button click
      console.log(`[2] Verifying automatic microphone initialization (hands-free)...`);
      const sessionState = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const va = widget && widget.shadowRoot ? (widget.getVoiceAssistant?.() || widget.voiceAssistant) : null;
        return va ? va.getSessionState() : 'unknown';
      });
      console.log(`    Active Session State: ${sessionState}`);
      const isAutoActive = ['INITIALIZING', 'GREETING_AND_LISTENING', 'LISTENING'].includes(sessionState);
      results.checks[`${label}_hands_free_auto_active`] = isAutoActive;

      // 3. Elimination of duplicate stop buttons
      console.log(`[3] Verifying elimination of duplicate stop buttons...`);
      const stopBtnCount = await widgetLocator.locator('#raawi-voice-stop-btn').count();
      console.log(`    Duplicate #raawi-voice-stop-btn count: ${stopBtnCount} (Expected: 0)`);
      results.checks[`${label}_no_duplicate_stop_btn`] = stopBtnCount === 0;

      const micToggleText = await micToggleBtn.innerText();
      console.log(`    Secondary microphone control: "${micToggleText.trim()}"`);
      results.checks[`${label}_mic_toggle_exists`] = micToggleText.length > 0;

      // 4. Continuous page reading without session drop
      console.log(`[4] Testing "اقرأ الصفحة" command (session persistence)...`);
      const readCmdResult = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const va = widget && widget.shadowRoot ? (widget.getVoiceAssistant?.() || widget.voiceAssistant) : null;
        if (!va) return { executed: false };
        va.processVoiceCommand('اقرأ الصفحة');
        return {
          executed: true,
          isOpen: va.isOpen(),
          state: va.getSessionState(),
        };
      });

      console.log(`    Command processed: ${readCmdResult.executed}`);
      console.log(`    Session remained open: ${readCmdResult.isOpen}`);
      console.log(`    Session State during reading: ${readCmdResult.state}`);
      results.checks[`${label}_reading_session_alive`] = readCmdResult.executed && readCmdResult.isOpen && readCmdResult.state === 'READING_PAGE';

      // 5. Interruption during reading: "أوقف القراءة"
      console.log(`[5] Testing "أوقف القراءة" interruption while reading...`);
      const stopCmdResult = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const va = widget && widget.shadowRoot ? (widget.getVoiceAssistant?.() || widget.voiceAssistant) : null;
        if (!va) return { executed: false };
        va.processVoiceCommand('أوقف القراءة');
        return {
          executed: true,
          isOpen: va.isOpen(),
          state: va.getSessionState(),
        };
      });

      console.log(`    Interruption processed: ${stopCmdResult.executed}`);
      console.log(`    Session still open: ${stopCmdResult.isOpen}`);
      console.log(`    Session State after stopping reading: ${stopCmdResult.state}`);
      results.checks[`${label}_reading_interrupted_cleanly`] = stopCmdResult.executed && stopCmdResult.isOpen && stopCmdResult.state === 'LISTENING';

      // 6. Secondary Pause / Resume Toggle
      console.log(`[6] Testing secondary Pause / Resume microphone toggle...`);
      await micToggleBtn.click();
      await page.waitForTimeout(100);

      const pausedState = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const va = widget && widget.shadowRoot ? (widget.getVoiceAssistant?.() || widget.voiceAssistant) : null;
        return va ? va.getSessionState() : 'unknown';
      });
      console.log(`    State after clicking pause toggle: ${pausedState}`);
      results.checks[`${label}_manual_pause`] = pausedState === 'PAUSED';

      await micToggleBtn.click();
      await page.waitForTimeout(100);
      const resumedState = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const va = widget && widget.shadowRoot ? (widget.getVoiceAssistant?.() || widget.voiceAssistant) : null;
        return va ? va.getSessionState() : 'unknown';
      });
      console.log(`    State after clicking resume toggle: ${resumedState}`);
      results.checks[`${label}_manual_resume`] = ['INITIALIZING', 'LISTENING'].includes(resumedState);

      // Screenshot capture
      const shotPath = path.join(RESULTS_DIR, `${label.toLowerCase()}-hands-free-voice.png`);
      await page.screenshot({ path: shotPath, fullPage: false });
      results.screenshots[label] = shotPath;
      console.log(`    Screenshot saved: ${shotPath}`);

      await context.close();
    }

    await testSite('Good-DOM', `http://127.0.0.1:${GOOD_PORT}/index.html`);
    await testSite('Bad-DOM', `http://127.0.0.1:${BAD_PORT}/index.html`);

    console.log('\n======================================================');
    console.log('SUMMARY OF MISSION 05.4-A VERIFICATION RESULTS');
    console.log('======================================================');
    let allPassed = true;
    for (const [key, val] of Object.entries(results.checks)) {
      console.log(`  ${val ? '✅ PASS' : '❌ FAIL'}: ${key}`);
      if (!val) allPassed = false;
    }

    if (results.consoleErrors.length > 0) {
      console.log('\nConsole Errors:');
      results.consoleErrors.forEach((e) => console.log(`  ⚠️ ${e}`));
    } else {
      console.log('\nConsole Errors: None detected.');
    }

    if (!allPassed) {
      throw new Error('Mission 05.4-A verification failed on one or more checks.');
    }

    console.log('\n🎉 ALL MISSION 05.4-A CHECKS PASSED SUCCESSFULLY!');
  } finally {
    await browser.close();
    goodServer.close();
    badServer.close();
  }
}

runMission054AVerification().catch((err) => {
  console.error('Fatal error in Mission 05.4-A verification:', err);
  process.exit(1);
});
