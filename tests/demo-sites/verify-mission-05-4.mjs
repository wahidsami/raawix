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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-4');

const GOOD_PORT = 4595;
const BAD_PORT = 4596;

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

async function runMission054Verification() {
  console.log('🚀 Starting Mission 05.4 Voice Recognition, Microphone Meter & Focus Remediation Verification...');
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
    async function testSite(label, baseUrl, isRtl) {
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
      const startBtn = widgetLocator.locator('#raawi-voice-start-btn');
      const stopBtn = widgetLocator.locator('#raawi-voice-stop-btn');
      const exitBtn = widgetLocator.locator('#raawi-voice-exit-btn');
      const closeX = widgetLocator.locator('#raawi-voice-close-x');
      const statusBadge = widgetLocator.locator('#raawi-voice-status-badge');
      const meterBar = widgetLocator.locator('#raawi-mic-meter-bar');
      const meterFill = widgetLocator.locator('#raawi-mic-meter-fill');

      // 1. Verify Quick Activation via Ctrl + F10 opens dialog
      console.log(`[1] Testing desktop shortcut Ctrl + F10 activation...`);
      await page.keyboard.press('Control+F10');
      await page.waitForTimeout(300);

      const isDialogVisible = await voiceDialog.isVisible();
      console.log(`    Voice Assistant dialog visible: ${isDialogVisible}`);
      results.checks[`${label}_ctrl_f10_opens`] = isDialogVisible;

      // 2. Verify Microphone Meter & Real-time Indicator Elements
      console.log(`[2] Verifying audio meter elements and status badge...`);
      const meterBarExists = await meterBar.count() > 0;
      const meterFillExists = await meterFill.count() > 0;
      const badgeText = await statusBadge.innerText();
      console.log(`    Meter bar exists: ${meterBarExists}, Meter fill exists: ${meterFillExists}`);
      console.log(`    Status badge text: "${badgeText}"`);
      results.checks[`${label}_meter_bar`] = meterBarExists;
      results.checks[`${label}_meter_fill`] = meterFillExists;

      // 3. Verify Modal Background Isolation (inert & aria-hidden)
      console.log(`[3] Verifying background isolation on host document body children...`);
      const isolationState = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const children = Array.from(document.body.children);
        let allHostSiblingsInert = true;
        let allHostSiblingsHidden = true;
        let count = 0;

        for (const child of children) {
          if (child === widget || child.contains(widget)) continue;
          count++;
          if (!child.hasAttribute('inert') && !child.inert) {
            allHostSiblingsInert = false;
          }
          if (child.getAttribute('aria-hidden') !== 'true') {
            allHostSiblingsHidden = false;
          }
        }
        return { count, allHostSiblingsInert, allHostSiblingsHidden };
      });

      console.log(`    Isolated host sibling count: ${isolationState.count}`);
      console.log(`    All siblings inert: ${isolationState.allHostSiblingsInert}`);
      console.log(`    All siblings aria-hidden="true": ${isolationState.allHostSiblingsHidden}`);
      results.checks[`${label}_background_inert`] = isolationState.allHostSiblingsInert;
      results.checks[`${label}_background_aria_hidden`] = isolationState.allHostSiblingsHidden;

      // 4. Verify Focus Trapping: Tab Navigation does not escape dialog
      console.log(`[4] Verifying Tab focus trapping within modal...`);
      // Start button should be focused initially or focusable
      await startBtn.focus();

      // Press Tab 4 times to verify cycling
      const focusedElements = [];
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab');
        await page.waitForTimeout(50);
        const activeId = await page.evaluate(() => {
          const widget = document.querySelector('raawi-accessibility-widget');
          const shadowActive = widget?.shadowRoot?.activeElement;
          return shadowActive?.id || document.activeElement?.id || 'unknown';
        });
        focusedElements.push(activeId);
      }
      console.log(`    Focused sequence after 6 Tabs: ${focusedElements.join(' -> ')}`);
      // All focused elements must be inside dialog
      const allInsideDialog = focusedElements.every((id) =>
        ['raawi-voice-close-x', 'raawi-voice-start-btn', 'raawi-voice-stop-btn', 'raawi-voice-exit-btn'].includes(id)
      );
      console.log(`    Focus remained strictly inside dialog: ${allInsideDialog}`);
      results.checks[`${label}_focus_trapped`] = allInsideDialog;

      // 5. Test Command Execution for "اقرأ الصفحة"
      console.log(`[5] Testing command execution for "اقرأ الصفحة"...`);
      const commandExecResult = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const voiceAssistant = widget && widget.shadowRoot ? widget.getVoiceAssistant?.() : null;
        if (!voiceAssistant) {
          const va = widget ? widget.voiceAssistant : null;
          if (va) {
            va.processVoiceCommand('اقرأ الصفحة');
            return { executed: true, openAfter: va.isOpen() };
          }
        } else {
          voiceAssistant.processVoiceCommand('اقرأ الصفحة');
          return { executed: true, openAfter: voiceAssistant.isOpen() };
        }
        return { executed: false, openAfter: false };
      });

      console.log(`    Command processed: ${commandExecResult.executed}, Modal closed for reading: ${!commandExecResult.openAfter}`);
      results.checks[`${label}_cmd_read_page`] = commandExecResult.executed && !commandExecResult.openAfter;

      // 6. Verify Background Restoration after dialog closes
      console.log(`[6] Verifying background elements restored after dialog close...`);
      const restoredState = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const children = Array.from(document.body.children);
        let anyStillInert = false;
        let anyStillAriaHidden = false;

        for (const child of children) {
          if (child === widget || child.contains(widget)) continue;
          if (child.inert || child.hasAttribute('inert')) {
            anyStillInert = true;
          }
          if (child.getAttribute('aria-hidden') === 'true') {
            anyStillAriaHidden = true;
          }
        }
        return { anyStillInert, anyStillAriaHidden };
      });

      console.log(`    Any sibling still inert: ${restoredState.anyStillInert}`);
      console.log(`    Any sibling still aria-hidden: ${restoredState.anyStillAriaHidden}`);
      results.checks[`${label}_background_restored`] = !restoredState.anyStillInert && !restoredState.anyStillAriaHidden;

      // Capture screenshot
      const shotPath = path.join(RESULTS_DIR, `${label.toLowerCase()}-voice-modal.png`);
      // Re-open dialog to capture visual modal state
      await page.keyboard.press('Control+F10');
      await page.waitForTimeout(300);
      await page.screenshot({ path: shotPath, fullPage: false });
      results.screenshots[label] = shotPath;
      console.log(`    Screenshot saved: ${shotPath}`);

      await context.close();
    }

    await testSite('Good-DOM', `http://127.0.0.1:${GOOD_PORT}/index.html`, true);
    await testSite('Bad-DOM', `http://127.0.0.1:${BAD_PORT}/index.html`, true);

    console.log('\n======================================================');
    console.log('SUMMARY OF MISSION 05.4 VERIFICATION RESULTS');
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
      throw new Error('Mission 05.4 verification failed on one or more checks.');
    }

    console.log('\n🎉 ALL MISSION 05.4 CHECKS PASSED SUCCESSFULLY!');
  } finally {
    await browser.close();
    goodServer.close();
    badServer.close();
  }
}

runMission054Verification().catch((err) => {
  console.error('Fatal error in Mission 05.4 verification:', err);
  process.exit(1);
});
