import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const GOOD_DIR = path.resolve(REPO_ROOT, 'demo-sites/good-dom');
const OUTPUT_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-4');

const PORT = 4187;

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

  const results = [];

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

      // Open widget panel
      await page.evaluate(() => {
        const w = document.querySelector('raawi-accessibility-widget');
        if (typeof w.open === 'function') {
          w.open();
        } else {
          const badge = w.shadowRoot.querySelector('#raawi-badge');
          if (badge) badge.click();
        }
      });

      await page.waitForTimeout(500);

      // Measure layout metrics
      const layoutMetrics = await page.evaluate(() => {
        const widget = document.querySelector('raawi-accessibility-widget');
        const root = widget?.shadowRoot;
        const panelEl = root?.querySelector('#raawi-accessibility-panel');
        const headerEl = root?.querySelector('.raawi-panel-header');
        const tabBarEl = root?.querySelector('.raawi-tab-bar');
        const tabBodyEl = root?.querySelector('#raawi-tabpanel-assist');
        const assistBtn = root?.querySelector('#raawi-tab-assist');
        const toolsBtn = root?.querySelector('#raawi-tab-tools');

        if (!panelEl || !headerEl || !tabBarEl || !tabBodyEl || !assistBtn || !toolsBtn) {
          return { error: 'Elements not found in shadow root' };
        }

        const panelRect = panelEl.getBoundingClientRect();
        const headerRect = headerEl.getBoundingClientRect();
        const tabRect = tabBarEl.getBoundingClientRect();
        const bodyRect = tabBodyEl.getBoundingClientRect();

        const tabStyles = window.getComputedStyle(tabBarEl);
        const bodyStyles = window.getComputedStyle(tabBodyEl);
        const headerStyles = window.getComputedStyle(headerEl);

        return {
          panel: { width: Math.round(panelRect.width), height: Math.round(panelRect.height), top: Math.round(panelRect.top) },
          header: { zIndex: headerStyles.zIndex, flexShrink: headerStyles.flexShrink, height: Math.round(headerRect.height) },
          tabBar: {
            zIndex: tabStyles.zIndex,
            flexShrink: tabStyles.flexShrink,
            top: Math.round(tabRect.top),
            bottom: Math.round(tabRect.bottom),
            height: Math.round(tabRect.height),
            visible: tabRect.height > 0 && tabRect.width > 0,
          },
          tabBody: {
            zIndex: bodyStyles.zIndex,
            minHeight: bodyStyles.minHeight,
            top: Math.round(bodyRect.top),
            bottom: Math.round(bodyRect.bottom),
            height: Math.round(bodyRect.height),
          },
          tabBarAboveContent: tabRect.bottom <= bodyRect.top + 2,
          allTabsVisible: tabRect.width > 0 && tabRect.height >= 30,
        };
      });

      console.log(`Layout metrics (${vp.name} EN):`, JSON.stringify(layoutMetrics, null, 2));

      // Capture English screenshot
      const enScreenshotPath = path.join(OUTPUT_DIR, `${vp.name}-en.png`);
      await page.screenshot({ path: enScreenshotPath });
      console.log(`Saved screenshot: ${enScreenshotPath}`);

      // Switch to Arabic via shadow root button
      await page.evaluate(() => {
        const w = document.querySelector('raawi-accessibility-widget');
        const arBtn = w?.shadowRoot?.querySelector('button.raawi-lang-btn[data-lang="ar"]');
        if (arBtn) arBtn.click();
      });
      await page.waitForTimeout(400);

      const arScreenshotPath = path.join(OUTPUT_DIR, `${vp.name}-ar.png`);
      await page.screenshot({ path: arScreenshotPath });
      console.log(`Saved screenshot: ${arScreenshotPath}`);

      results.push({
        viewport: vp.name,
        width: vp.width,
        height: vp.height,
        metrics: layoutMetrics,
        enScreenshot: enScreenshotPath,
        arScreenshot: arScreenshotPath,
      });

      await context.close();
    }

    fs.writeFileSync(
      path.join(OUTPUT_DIR, 'verification-summary.json'),
      JSON.stringify(results, null, 2),
      'utf8'
    );
    console.log(`\nVerification summary written to ${path.join(OUTPUT_DIR, 'verification-summary.json')}`);
  } finally {
    await browser.close();
    server.close();
  }
}

captureScreenshots().catch((err) => {
  console.error('Error during screenshot capture:', err);
  process.exit(1);
});
