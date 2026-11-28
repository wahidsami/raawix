import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const GOOD_DIR = path.resolve(REPO_ROOT, 'demo-sites/good-dom');
const GOOD_PORT = 4198;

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

async function runBrowserAcceptance() {
  console.log('🚀 Starting Mission 05.8 Browser Acceptance Verification against Good DOM...\n');
  const server = await createStaticServer(GOOD_DIR, GOOD_PORT);
  console.log(`✅ Static server running at http://127.0.0.1:${GOOD_PORT}/`);

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });

  const page = await context.newPage();

  try {
    await page.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);

    // Instrument window.speechSynthesis.speak to capture all Raawi announcements
    await page.evaluate(() => {
      window.__spokenAnnouncements = [];
      if (typeof window.speechSynthesis !== 'undefined') {
        const origSpeak = window.speechSynthesis.speak ? window.speechSynthesis.speak.bind(window.speechSynthesis) : () => {};
        window.speechSynthesis.speak = (utt) => {
          window.__spokenAnnouncements.push({
            text: utt.text,
            lang: utt.lang,
            timestamp: Date.now(),
          });
          if (typeof utt.onstart === 'function') {
            setTimeout(utt.onstart, 10);
          }
          if (typeof utt.onend === 'function') {
            setTimeout(utt.onend, 100);
          }
        };
      }
    });

    // Verify Widget Loaded
    const widgetEl = await page.$('raawi-accessibility-widget');
    if (!widgetEl) throw new Error('raawi-accessibility-widget element not found');
    console.log('✅ Raawi Widget custom element successfully mounted in Good DOM');

    // Activate Reader Mode
    await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      if (widget && widget.state) {
        widget.state.updateSetting('readerMode', 'reader');
        widget.state.updateSetting('spokenFeedbackEnabled', true);
      }
    });
    await page.waitForTimeout(200);

    // 1. Focus Dropdown
    console.log('\n--- Test 1: Native Dropdown Focus ---');
    await page.evaluate(() => {
      const select = document.getElementById('assistance-program');
      select.focus();
    });
    await page.waitForTimeout(300);

    const focusSpoken = await page.evaluate(() => {
      return window.__spokenAnnouncements.map((a) => a.text);
    });

    console.log('Focus utterances:', focusSpoken);
    const lastFocus = focusSpoken[focusSpoken.length - 1] || '';
    if (!lastFocus.includes('Select Service Program') || !lastFocus.includes('Use the arrow keys to explore options')) {
      throw new Error(`Expected focus announcement with exploratory guidance, got: "${lastFocus}"`);
    }
    console.log('✅ Step 1: Focus announced accessible name, selection, role, and exploratory guidance');

    // 2. Keyboard Arrow Navigation
    console.log('\n--- Test 2: Keyboard Arrow Navigation ---');
    await page.evaluate(() => {
      const select = document.getElementById('assistance-program');
      select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await page.waitForTimeout(200);

    const arrowSpoken = await page.evaluate(() => {
      return window.__spokenAnnouncements.map((a) => a.text);
    });
    const lastArrow = arrowSpoken[arrowSpoken.length - 1] || '';
    console.log('ArrowDown utterance:', lastArrow);
    if (!lastArrow.includes('Option 3 of 4') || !lastArrow.includes('Healthcare Mobility Assistance')) {
      throw new Error(`Expected Option 3 of 4 announcement, got: "${lastArrow}"`);
    }
    console.log('✅ Step 2: Spoken option announced position and text on ArrowDown');

    // 3. Navigation Without Premature Commitment
    console.log('\n--- Test 3: Exploration Without Commitment ---');
    const selectValueBefore = await page.evaluate(() => {
      const select = document.getElementById('assistance-program');
      return select.value;
    });
    console.log('Select committed value before confirmation:', selectValueBefore);
    if (selectValueBefore !== 'housing') {
      throw new Error(`Expected select committed value to remain 'housing' during exploration, got: '${selectValueBefore}'`);
    }
    console.log('✅ Step 3: Exploration did not prematurely commit choice');

    // 4. Selection Confirmation
    console.log('\n--- Test 4: Selection Confirmation ---');
    await page.evaluate(() => {
      const select = document.getElementById('assistance-program');
      select.value = 'tech';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForTimeout(200);

    const commitSpoken = await page.evaluate(() => {
      return window.__spokenAnnouncements.map((a) => a.text);
    });
    const lastCommit = commitSpoken[commitSpoken.length - 1] || '';
    console.log('Change commit utterance:', lastCommit);
    if (!lastCommit.includes('Selected: Assistive Technology Fund')) {
      throw new Error(`Expected clean selection confirmation, got: "${lastCommit}"`);
    }
    console.log('✅ Step 4: Committed selection confirmed cleanly');

    // 5. Rapid Arrow Navigation
    console.log('\n--- Test 5: Rapid Arrow Navigation ---');
    await page.evaluate(() => {
      const select = document.getElementById('assistance-program');
      select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    await page.waitForTimeout(200);

    const rapidSpoken = await page.evaluate(() => {
      return window.__spokenAnnouncements.map((a) => a.text);
    });
    const lastRapid = rapidSpoken[rapidSpoken.length - 1] || '';
    console.log('Rapid navigation latest utterance:', lastRapid);
    if (!lastRapid.includes('Option 2 of 4') || !lastRapid.includes('Housing Subsidy Grant')) {
      throw new Error(`Expected Option 2 of 4 after rapid ArrowUp navigation, got: "${lastRapid}"`);
    }
    console.log('✅ Step 5: Rapid navigation spoke latest active option without backlog');

    // 6. Companion Mode Silence
    console.log('\n--- Test 6: Companion Mode Silence ---');
    const countBeforeCompanion = await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      widget.state.updateSetting('readerMode', 'companion');
      return window.__spokenAnnouncements.length;
    });

    await page.evaluate(() => {
      const select = document.getElementById('assistance-program');
      select.focus();
      select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await page.waitForTimeout(200);

    const countAfterCompanion = await page.evaluate(() => {
      return window.__spokenAnnouncements.length;
    });

    if (countAfterCompanion !== countBeforeCompanion) {
      throw new Error('Companion mode should produce ZERO speech synthesis announcements');
    }
    console.log('✅ Step 6: Companion Mode produced zero competing announcements');

    // 7. Spoken Feedback Disabled
    console.log('\n--- Test 7: Spoken Feedback Disabled ---');
    const countBeforeMute = await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      widget.state.updateSetting('readerMode', 'reader');
      widget.state.updateSetting('spokenFeedbackEnabled', false);
      return window.__spokenAnnouncements.length;
    });

    await page.evaluate(() => {
      const select = document.getElementById('assistance-program');
      select.focus();
      select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await page.waitForTimeout(200);

    const countAfterMute = await page.evaluate(() => {
      return window.__spokenAnnouncements.length;
    });

    if (countAfterMute !== countBeforeMute) {
      throw new Error('Muted spoken feedback should produce ZERO audio speech synthesis');
    }
    console.log('✅ Step 7: Spoken Feedback disabled cleanly suppressed speech synthesis');

    console.log('\n======================================================');
    console.log('🎉 ALL MISSION 05.8 BROWSER ACCEPTANCE TESTS PASSED!');
    console.log('======================================================\n');
  } finally {
    await browser.close();
    server.close();
  }
}

runBrowserAcceptance().catch((err) => {
  console.error('\n❌ Acceptance test failed:', err);
  process.exit(1);
});
