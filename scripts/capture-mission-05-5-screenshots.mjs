import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const GOOD_DIR = path.resolve(REPO_ROOT, 'demo-sites/good-dom');
const OUTPUT_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-5');

const PORT = 4192;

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
    server.listen(port, '127.0.0.1', () => {
      resolve(server);
    });
    server.on('error', reject);
  });
}

async function captureScreenshots() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const server = await createStaticServer(GOOD_DIR, PORT);
  console.log(`Static server running at http://127.0.0.1:${PORT}`);

  const browser = await chromium.launch({ headless: true });
  const viewports = [
    { name: 'mobile-320', width: 320, height: 600 },
    { name: 'mobile-375', width: 375, height: 667 },
    { name: 'tablet-768', width: 768, height: 1024 },
    { name: 'desktop-1280', width: 1280, height: 800 },
  ];

  try {
    for (const vp of viewports) {
      console.log(`\n--- Capturing viewport: ${vp.name} (${vp.width}x${vp.height}) ---`);
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await context.newPage();

      await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'networkidle' });

      // Wait for widget custom element to mount
      await page.waitForFunction(() => {
        const w = document.querySelector('raawi-accessibility-widget');
        return !!w && !!w.shadowRoot;
      }, { timeout: 10000 });

      // 1. Open widget panel and switch to Reading tab (showing explicit page reading card)
      await page.evaluate(() => {
        const w = document.querySelector('raawi-accessibility-widget');
        w.open();
        const readingTab = w.shadowRoot.querySelector('#raawi-tab-reading');
        if (readingTab) readingTab.click();
      });
      await page.waitForTimeout(400);

      const readingTabPath = path.join(OUTPUT_DIR, `reading-tab-${vp.name}.png`);
      await page.screenshot({ path: readingTabPath });
      console.log(`  ✓ Saved Reading Tab: ${readingTabPath}`);

      // 2. Open Push-to-Talk Voice Assistant
      await page.evaluate(() => {
        const w = document.querySelector('raawi-accessibility-widget');
        if (w.panel) w.panel.getElement().style.display = 'none';
        if (typeof w.openVoiceAssistant === 'function') {
          w.openVoiceAssistant();
        } else if (w.voiceAssistant) {
          w.voiceAssistant.open();
        }
      });
      await page.waitForTimeout(400);

      const voicePath = path.join(OUTPUT_DIR, `voice-ptt-${vp.name}.png`);
      await page.screenshot({ path: voicePath });
      console.log(`  ✓ Saved Push-to-Talk Voice Assistant: ${voicePath}`);

      // 3. Switch to English and capture Voice Assistant
      await page.evaluate(() => {
        const w = document.querySelector('raawi-accessibility-widget');
        w.state.setLocale('en');
        if (w.voiceAssistant) {
          w.voiceAssistant.render();
        }
      });
      await page.waitForTimeout(300);

      const voiceEnPath = path.join(OUTPUT_DIR, `voice-ptt-en-${vp.name}.png`);
      await page.screenshot({ path: voiceEnPath });
      console.log(`  ✓ Saved English Push-to-Talk: ${voiceEnPath}`);

      await context.close();
    }

    console.log(`\n🎉 All Mission 05.5 screenshots captured successfully in ${OUTPUT_DIR}`);
  } catch (err) {
    console.error('Screenshot capture failed:', err);
  } finally {
    await browser.close();
    server.close();
  }
}

captureScreenshots();
