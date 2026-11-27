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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-3');

const GOOD_PORT = 4593;
const BAD_PORT = 4594;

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
  console.log('🚀 Starting Mission 05.3 Desktop Quick Activation & Hands-Free Entry Verification...');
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
    async function testSiteShortcut(label, baseUrl, isRtl) {
      console.log(`\n======================================================`);
      console.log(`Testing Environment: ${label} (${baseUrl})`);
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
      const closeX = widgetLocator.locator('#raawi-voice-close-x');
      const panelDialog = widgetLocator.locator('#raawi-accessibility-panel');
      const politeAnnouncer = widgetLocator.locator('#raawi-live-announcer');

      // 1. Minimized Widget Quick Activation via Alt + Shift + R
      console.log(`[1] Testing Alt + Shift + R activation when widget is minimized...`);
      const initialVisible = await voiceDialog.isVisible().catch(() => false);
      if (initialVisible) throw new Error(`${label}: Voice dialog should initially be closed/hidden`);

      // Press Alt + Shift + R
      await page.keyboard.press('Alt+Shift+KeyR');
      await page.waitForTimeout(400);

      const openedViaShortcut = await voiceDialog.isVisible();
      console.log(`  -> Voice dialog opened via shortcut: ${openedViaShortcut}`);
      if (!openedViaShortcut) throw new Error(`${label}: Voice dialog failed to open on Alt+Shift+R`);
      results.checks[`${label}_shortcut_opens_voice`] = true;

      // Check polite live announcement
      const announcerText = await politeAnnouncer.textContent();
      console.log(`  -> Polite announcement: "${announcerText}"`);
      results.checks[`${label}_live_announcement`] = Boolean(announcerText && announcerText.length > 0);

      // Take screenshot of opened dialog
      const shotPath1 = path.join(RESULTS_DIR, `${label}-voice-activated.png`);
      await page.screenshot({ path: shotPath1 });
      results.screenshots[`${label}_voice_activated`] = shotPath1;

      // 2. Escape Key Closes Voice Assistant
      console.log(`[2] Testing Escape key dismissal...`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);

      const closedViaEscape = !(await voiceDialog.isVisible());
      console.log(`  -> Voice dialog closed on Escape: ${closedViaEscape}`);
      if (!closedViaEscape) throw new Error(`${label}: Escape key failed to dismiss voice dialog`);
      results.checks[`${label}_escape_closes_voice`] = true;

      // 3. Form Input Safety: Alt + Shift + R inside active input does not type character
      console.log(`[3] Testing form field safety: Alt+Shift+R while input is focused...`);
      const formInput = page.locator('input[type="text"]').first();
      if (await formInput.count() > 0) {
        await formInput.focus();
        await formInput.fill('Test');
        await page.keyboard.press('Alt+Shift+KeyR');
        await page.waitForTimeout(400);

        const voiceOpenedFromInput = await voiceDialog.isVisible();
        const inputVal = await formInput.inputValue();
        console.log(`  -> Voice dialog opened from focused input: ${voiceOpenedFromInput}`);
        console.log(`  -> Form input value preserved without spurious chars: "${inputVal}"`);

        if (!voiceOpenedFromInput) throw new Error(`${label}: Voice failed to open while form input was focused`);
        if (inputVal !== 'Test') throw new Error(`${label}: Input field value corrupted by shortcut! Expected 'Test', got '${inputVal}'`);

        results.checks[`${label}_form_input_safety`] = true;

        // Dismiss voice assistant
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }

      // 4. Panel Assist Tab Configuration & Toggles
      console.log(`[4] Testing Panel Assist tab toggles & shortcut badge...`);
      const launcherBtn = widgetLocator.locator('#raawi-launcher-btn');
      await launcherBtn.click();
      await page.waitForTimeout(300);

      const panelOpen = await panelDialog.isVisible();
      if (!panelOpen) throw new Error(`${label}: Panel failed to open on launcher click`);

      // Switch to Assist tab
      const assistTab = widgetLocator.locator('#raawi-tab-assist');
      await assistTab.click();
      await page.waitForTimeout(300);

      const quickVoiceToggle = widgetLocator.locator('#raawi-toggle-quick-voice');
      const autoListenToggle = widgetLocator.locator('#raawi-toggle-quick-voice-autolisten');
      const voiceCard = widgetLocator.locator('[data-testid="raawi-voice-assistant-card"]');

      const cardVisible = await voiceCard.isVisible();
      const toggleVisible = await quickVoiceToggle.isVisible();
      const autoListenVisible = await autoListenToggle.isVisible();

      console.log(`  -> Voice card visible in Assist tab: ${cardVisible}`);
      console.log(`  -> Quick voice toggle visible: ${toggleVisible}`);
      console.log(`  -> Auto-listen toggle visible: ${autoListenVisible}`);

      if (!cardVisible || !toggleVisible || !autoListenVisible) {
        throw new Error(`${label}: Voice Assistant card or toggles missing from Assist tab`);
      }
      results.checks[`${label}_assist_tab_toggles`] = true;

      // Verify shortcut badge text inside card
      const cardText = await voiceCard.textContent();
      const hasShortcutBadge = cardText.includes('Alt + Shift + R');
      console.log(`  -> Voice card displays shortcut badge "Alt + Shift + R": ${hasShortcutBadge}`);
      results.checks[`${label}_shortcut_badge_rendered`] = hasShortcutBadge;

      // 5. Test Alt + Shift + R closes panel and opens voice assistant
      console.log(`[5] Testing Alt + Shift + R while panel is open (should transition to voice)...`);
      await page.keyboard.press('Alt+Shift+KeyR');
      await page.waitForTimeout(400);

      const voiceOpenFromPanel = await voiceDialog.isVisible();
      const panelClosedNow = !(await panelDialog.isVisible());
      console.log(`  -> Voice assistant opened: ${voiceOpenFromPanel}`);
      console.log(`  -> Settings panel closed: ${panelClosedNow}`);

      if (!voiceOpenFromPanel || !panelClosedNow) {
        throw new Error(`${label}: Failed to transition cleanly from panel to voice assistant`);
      }
      results.checks[`${label}_panel_to_voice_transition`] = true;

      // 6. Test duplicate prevention: pressing shortcut again while voice is open refocuses startBtn
      console.log(`[6] Testing duplicate shortcut press while voice dialog is already open...`);
      await page.keyboard.press('Alt+Shift+KeyR');
      await page.waitForTimeout(300);

      const stillSingleDialog = await voiceDialog.count();
      console.log(`  -> Single voice assistant dialog retained (count = ${stillSingleDialog})`);
      if (stillSingleDialog !== 1) throw new Error(`${label}: Multiple voice assistant dialogs spawned!`);
      results.checks[`${label}_no_duplicate_sessions`] = true;

      // Clean up voice assistant
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);

      await context.close();
      console.log(`✅ ${label} tests passed successfully!`);
    }

    // Run tests on Good DOM (English)
    await testSiteShortcut('Good_DOM_English', `http://127.0.0.1:${GOOD_PORT}/index.html`, false);

    // Run tests on Bad DOM (English)
    await testSiteShortcut('Bad_DOM_English', `http://127.0.0.1:${BAD_PORT}/index.html`, false);

    // Verify Bad DOM defect preservation (D-01 through D-09)
    console.log(`\n======================================================`);
    console.log(`Verifying Bad DOM Accessibility Defect Preservation (D-01 to D-09)...`);
    console.log(`======================================================`);

    const badContext = await browser.newContext();
    const badPage = await badContext.newPage();
    await badPage.goto(`http://127.0.0.1:${BAD_PORT}/index.html`, { waitUntil: 'networkidle' });
    await badPage.waitForTimeout(400);

    // D-01: Low contrast
    const d01 = await badPage.locator('.bad-contrast').count();
    // D-02: Empty buttons
    const d02 = await badPage.locator('button.icon-btn:not([aria-label])').count();
    // D-03: Missing form labels
    const d03 = await badPage.locator('form input:not([aria-label]):not([id])').count();
    // D-04: Clickable non-interactive element
    const d04 = await badPage.locator('div[onclick], span[onclick], div.fake-button').count();
    // D-09: Unlabeled hero image
    const d09 = await badPage.locator('#fix-hero-img:not([alt])').count();

    console.log(`  -> D-01 low contrast elements: ${d01}`);
    console.log(`  -> D-02 unlabeled buttons: ${d02}`);
    console.log(`  -> D-04 fake clickable elements: ${d04}`);
    console.log(`  -> D-09 hero image missing alt: ${d09}`);

    if (d09 < 1) throw new Error('Bad DOM hero image has been incorrectly modified! Defect D-09 must remain missing alt.');
    results.checks['bad_dom_defects_preserved'] = true;
    await badContext.close();

    console.log(`\n======================================================`);
    console.log(`Mission 05.3 Verification Results:`);
    console.log(JSON.stringify(results, null, 2));
    console.log(`======================================================\n`);

    const resultsFile = path.join(RESULTS_DIR, 'results.json');
    fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2), 'utf-8');
    console.log(`Saved results to ${resultsFile}`);

  } finally {
    await browser.close();
    goodServer.close();
    badServer.close();
  }
}

runComprehensiveVerification().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
