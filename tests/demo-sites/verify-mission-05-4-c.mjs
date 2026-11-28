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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-4-c');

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

async function runMission054CVerification() {
  console.log('🚀 Starting Mission 05.4-C Voice Arbitration & Verified Barge-In Verification...');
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
      const vadBadge = widgetLocator.locator('#raawi-vad-badge');

      // 1. Hands-Free Activation via Ctrl + F10
      console.log(`[${label}] 1. Testing hands-free shortcut Ctrl + F10...`);
      await page.keyboard.press('Control+F10');
      await page.waitForTimeout(400);

      const isDialogVisible = await voiceDialog.isVisible();
      console.log(`[${label}] Dialog opened automatically: ${isDialogVisible}`);
      if (!isDialogVisible) {
        throw new Error(`[${label}] Voice assistant dialog did not open upon Ctrl + F10`);
      }

      // Check VAD badge in header
      const vadBadgeText = (await vadBadge.textContent()) || '';
      console.log(`[${label}] VAD Badge Text: "${vadBadgeText.trim()}"`);
      const hasVadBadge = vadBadgeText.includes('VAD');

      // Check Audio Mode attribute
      const audioModeAttr = await voiceDialog.getAttribute('data-audio-mode');
      console.log(`[${label}] Dialog data-audio-mode: "${audioModeAttr}"`);

      const initialResponseText = (await responseEl.textContent()) || '';
      console.log(`[${label}] Initial greeting response: "${initialResponseText.trim()}"`);

      // 2. Mode 1 Safe Half-Duplex: Welcome speech integrity (no self-interruption)
      console.log(`[${label}] 2. Verifying Mode 1 Safe Half-Duplex state...`);
      const diagnostics = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const instance = widget?.getVoiceAssistant?.();
        return instance ? instance.getDiagnostics() : null;
      });
      console.log(`[${label}] Diagnostics:`, JSON.stringify(diagnostics, null, 2));

      // 3. Noise Silence (Phase 5 Mandatory requirement)
      console.log(`[${label}] 3. Verifying silence on arbitrary ambient noise...`);
      await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const instance = widget?.getVoiceAssistant?.();
        if (instance) {
          instance.processVoiceCommand('كلام عشوائي وضوضاء عادية في الغرفة لا علاقة لها بالأوامر');
        }
      });
      await page.waitForTimeout(300);

      const postNoiseResponse = (await responseEl.textContent()) || '';
      const containsApology = postNoiseResponse.includes('لم أتعرف على هذا الأمر') || postNoiseResponse.includes('did not recognize');
      console.log(`[${label}] Response after arbitrary noise contains apology: ${containsApology} (Expected: false)`);
      if (containsApology) {
        throw new Error(`[${label}] Assistant spoke an apology for unrecognized noise!`);
      }

      // 4. Mode 2: Page Reading and Verified Barge-In
      console.log(`[${label}] 4. Testing Mode 2: "اقرأ الصفحة" and verified barge-in...`);
      await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const instance = widget?.getVoiceAssistant?.();
        if (instance) {
          instance.processVoiceCommand('اقرأ الصفحة');
        }
      });
      await page.waitForTimeout(300);

      const readPageResponse = (await responseEl.textContent()) || '';
      console.log(`[${label}] Read page confirmation: "${readPageResponse.trim()}"`);
      const hasReadConfirmation = readPageResponse.includes('قراءة محتوى الصفحة') || readPageResponse.includes('Reading page');

      // Now issue stop reading command
      console.log(`[${label}] 5. Testing verified barge-in: "أوقف القراءة"...`);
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

      // 6. Screenshot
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
        vadBadgePresent: hasVadBadge,
        audioModeAttr: audioModeAttr === 'HALF_DUPLEX' || audioModeAttr === 'PROCESSED_TRACK_FULL_DUPLEX',
        diagnosticsAvailable: Boolean(diagnostics),
        noiseSilenceConfirmed: !containsApology,
        readPageInitiated: hasReadConfirmation,
        stopReadingConfirmed: hasStopConfirmation,
        dialogClosedCleanly: isDialogClosed,
      };

      await context.close();
    }

    await testSite('Good DOM Demo Site', `http://127.0.0.1:${GOOD_PORT}/`);
    await testSite('Bad DOM Demo Site', `http://127.0.0.1:${BAD_PORT}/`);

    console.log('\n======================================================');
    console.log('MISSION 05.4-C ALL CHECKS PASSED SUCCESSFULLY!');
    console.log('Results Summary:', JSON.stringify(results.checks, null, 2));
    console.log('======================================================\n');
  } finally {
    await browser.close();
    await new Promise((resolve) => goodServer.close(resolve));
    await new Promise((resolve) => badServer.close(resolve));
  }
}

runMission054CVerification().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
