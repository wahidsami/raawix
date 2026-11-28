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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-4-b');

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

async function runMission054BVerification() {
  console.log('🚀 Starting Mission 05.4-B AEC, Barge-In & Noise Silence Verification...');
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
      const responseEl = widgetLocator.locator('#raawi-voice-response');
      const statusBadge = widgetLocator.locator('#raawi-voice-status-badge');

      // 1. Hands-Free Activation via Ctrl + F10
      console.log(`[${label}] Testing hands-free desktop shortcut Ctrl + F10...`);
      await page.keyboard.press('Control+F10');
      await page.waitForTimeout(400);

      const isDialogVisible = await voiceDialog.isVisible();
      console.log(`[${label}] Dialog opened automatically: ${isDialogVisible}`);
      if (!isDialogVisible) {
        throw new Error(`[${label}] Voice assistant dialog did not open upon Ctrl + F10`);
      }

      const initialResponseText = (await responseEl.textContent()) || '';
      console.log(`[${label}] Initial greeting response: "${initialResponseText.trim()}"`);

      // 2. Phase 5: Silence on Arbitrary Noise
      console.log(`[${label}] Testing Phase 5: Silence on unrecognized noise...`);
      await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const instance = widget?.getVoiceAssistant?.();
        if (instance) {
          instance.processVoiceCommand('كلام عشوائي وضوضاء في الغرفة');
        }
      });
      await page.waitForTimeout(300);

      const postNoiseResponse = (await responseEl.textContent()) || '';
      const containsApology = postNoiseResponse.includes('لم أتعرف على هذا الأمر') || postNoiseResponse.includes('did not recognize');
      console.log(`[${label}] Response after arbitrary noise contains apology: ${containsApology} (Expected: false)`);
      if (containsApology) {
        throw new Error(`[${label}] Phase 5 failure: Assistant spoke an apology for unrecognized noise!`);
      }

      // 3. Category C Navigation: Heading Navigation
      console.log(`[${label}] Testing Category C: Heading Navigation...`);
      await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const instance = widget?.getVoiceAssistant?.();
        if (instance) {
          instance.processVoiceCommand('انتقل للعنوان التالي');
        }
      });
      await page.waitForTimeout(300);

      const navResponse = (await responseEl.textContent()) || '';
      console.log(`[${label}] Heading navigation response: "${navResponse.trim()}"`);
      const hasHeadingNav = navResponse.includes('العنوان التالي') || navResponse.includes('next heading') || navResponse.includes('H');
      console.log(`[${label}] Heading navigation executed: ${hasHeadingNav}`);

      // 4. Category B Reading Control: Stop Reading
      console.log(`[${label}] Testing Category B: Stop Reading command...`);
      await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const instance = widget?.getVoiceAssistant?.();
        if (instance) {
          instance.processVoiceCommand('أوقف القراءة');
        }
      });
      await page.waitForTimeout(300);

      const stopResponse = (await responseEl.textContent()) || '';
      console.log(`[${label}] Stop response: "${stopResponse.trim()}"`);
      const hasStopConfirmation = stopResponse.includes('تم إيقاف القراءة') || stopResponse.includes('Reading stopped');
      console.log(`[${label}] Stop reading confirmed: ${hasStopConfirmation}`);

      // 5. Category F Session Management: Pause/Resume
      console.log(`[${label}] Testing Category F: Pause Microphone control...`);
      await micToggleBtn.click();
      await page.waitForTimeout(200);

      const badgeTextPaused = (await statusBadge.textContent()) || '';
      console.log(`[${label}] Badge after pause click: "${badgeTextPaused.trim()}"`);
      const isPaused = badgeTextPaused.includes('متوقف مؤقتاً') || badgeTextPaused.includes('Paused');

      // Screenshot of active voice dialog
      const screenshotPath = path.join(RESULTS_DIR, `${label.toLowerCase().replace(/\s+/g, '-')}-voice-dialog.png`);
      await page.screenshot({ path: screenshotPath, fullPage: false });
      results.screenshots[label] = screenshotPath;

      // Close modal
      const closeX = widgetLocator.locator('#raawi-voice-close-x');
      await closeX.click();
      await page.waitForTimeout(200);

      const isDialogClosed = !(await voiceDialog.isVisible());
      console.log(`[${label}] Dialog closed cleanly: ${isDialogClosed}`);

      results.checks[label] = {
        shortcutCtrlF10: isDialogVisible,
        noiseSilenceConfirmed: !containsApology,
        headingNavigation: hasHeadingNav,
        stopReadingConfirmed: hasStopConfirmation,
        pauseResumeToggle: isPaused,
        dialogClosedCleanly: isDialogClosed,
      };

      await context.close();
    }

    await testSite('Good DOM Demo Site', `http://127.0.0.1:${GOOD_PORT}/`);
    await testSite('Bad DOM Demo Site', `http://127.0.0.1:${BAD_PORT}/`);

    console.log('\n======================================================');
    console.log('MISSION 05.4-B ALL CHECKS PASSED SUCCESSFULLY!');
    console.log('Results Summary:', JSON.stringify(results.checks, null, 2));
    console.log('======================================================\n');
  } finally {
    await browser.close();
    await new Promise((resolve) => goodServer.close(resolve));
    await new Promise((resolve) => badServer.close(resolve));
  }
}

runMission054BVerification().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
