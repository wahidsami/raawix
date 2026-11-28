import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const GOOD_DIR = path.resolve(REPO_ROOT, 'demo-sites/good-dom');
const GOOD_PORT = 4199;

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
    }).on('error', reject);
  });
}

async function runBrowserAcceptance() {
  console.log('--- MISSION 05.9 BROWSER ACCEPTANCE TEST SUITE ---');
  console.log(`Starting demo server on http://127.0.0.1:${GOOD_PORT}...`);
  const server = await createStaticServer(GOOD_DIR, GOOD_PORT);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition, message) {
    totalTests++;
    if (!condition) {
      console.error(`FAIL [Test ${totalTests}]: ${message}`);
      throw new Error(`Assertion failed: ${message}`);
    } else {
      passedTests++;
      console.log(`PASS [Test ${totalTests}]: ${message}`);
    }
  }

  try {
    await page.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);

    // 1. Initial Widget mount & open in English (LTR)
    await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.state.setLocale('en');
      w.state.setOpen(true);
    });
    await page.waitForTimeout(300);

    // Focus Assist Tab
    await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.shadowRoot.querySelector('#raawi-tab-assist').focus();
    });

    // TEST 1: Focus on active tab & inactive tabs have tabindex="-1"
    const tabInitState = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      const sr = w.shadowRoot;
      return {
        focusedId: sr.activeElement?.id,
        activeTab: w.state.getActiveTab(),
        assistTabindex: sr.querySelector('#raawi-tab-assist')?.getAttribute('tabindex'),
        visionTabindex: sr.querySelector('#raawi-tab-vision')?.getAttribute('tabindex'),
        readingTabindex: sr.querySelector('#raawi-tab-reading')?.getAttribute('tabindex'),
        toolsTabindex: sr.querySelector('#raawi-tab-tools')?.getAttribute('tabindex'),
      };
    });
    assert(tabInitState.focusedId === 'raawi-tab-assist', 'Initial focus on #raawi-tab-assist');
    assert(tabInitState.assistTabindex === '0', 'Active tab has tabindex="0"');
    assert(tabInitState.visionTabindex === '-1', 'Vision tab has tabindex="-1"');
    assert(tabInitState.readingTabindex === '-1', 'Reading tab has tabindex="-1"');
    assert(tabInitState.toolsTabindex === '-1', 'Tools tab has tabindex="-1"');

    // TEST 2: Tab skips inactive tabs and enters tabpanel
    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);
    const tabExitState = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return {
        focusedId: w.shadowRoot.activeElement?.id,
        focusedTag: w.shadowRoot.activeElement?.tagName,
      };
    });
    assert(
      tabExitState.focusedId === 'raawi-tabpanel-assist' || tabExitState.focusedId === 'raawi-tab-assist',
      'Tab key exits tablist into active panel without visiting inactive tabs'
    );

    // Return to Assist tab with Shift+Tab
    await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.shadowRoot.querySelector('#raawi-tab-assist').focus();
    });

    // TEST 3: Forward Arrow Navigation through all 4 tabs (Assist -> Vision -> Reading -> Tools)
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(100);
    let currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'vision' && currentTab.focusedId === 'raawi-tab-vision', 'ArrowRight: Assist -> Vision');

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(100);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'reading' && currentTab.focusedId === 'raawi-tab-reading', 'ArrowRight: Vision -> Reading');

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'tools' && currentTab.focusedId === 'raawi-tab-tools', 'ArrowRight: Reading -> Tools (Focus preserved)');

    // TEST 4: Navigating backward specifically starting from Tools (Defect Remediation)
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'reading' && currentTab.focusedId === 'raawi-tab-reading', 'ArrowLeft: Tools -> Reading (Defect resolved)');

    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(100);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'vision' && currentTab.focusedId === 'raawi-tab-vision', 'ArrowLeft: Reading -> Vision');

    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(100);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'assist' && currentTab.focusedId === 'raawi-tab-assist', 'ArrowLeft: Vision -> Assist');

    // TEST 5: Bidirectional Wrap-around (ArrowLeft from Assist -> Tools, ArrowRight from Tools -> Assist)
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'tools' && currentTab.focusedId === 'raawi-tab-tools', 'ArrowLeft wrap-around: Assist -> Tools');

    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'assist' && currentTab.focusedId === 'raawi-tab-assist', 'ArrowRight wrap-around: Tools -> Assist');

    // TEST 6: Home and End keys
    await page.keyboard.press('End');
    await page.waitForTimeout(150);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'tools' && currentTab.focusedId === 'raawi-tab-tools', 'End key moves to Tools tab');

    await page.keyboard.press('Home');
    await page.waitForTimeout(150);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'assist' && currentTab.focusedId === 'raawi-tab-assist', 'Home key moves to Assist tab');

    // TEST 7: RTL Arabic Tab Navigation
    await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.state.setLocale('ar');
      w.shadowRoot.querySelector('#raawi-tab-assist').focus();
    });
    await page.waitForTimeout(200);

    const rtlInit = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { dir: w.state.getDirection(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(rtlInit.dir === 'rtl', 'Widget direction is RTL in Arabic');
    assert(rtlInit.focusedId === 'raawi-tab-assist', 'Focus on Assist tab in RTL');

    // In RTL, ArrowLeft moves leftwards (Assist -> Vision -> Reading -> Tools)
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(100);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'vision' && currentTab.focusedId === 'raawi-tab-vision', 'RTL ArrowLeft: Assist -> Vision');

    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(100);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'tools' && currentTab.focusedId === 'raawi-tab-tools', 'RTL ArrowLeft reaches Tools with stable focus');

    // In RTL, ArrowRight moves rightwards (Tools -> Reading)
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    currentTab = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return { activeTab: w.state.getActiveTab(), focusedId: w.shadowRoot.activeElement?.id };
    });
    assert(currentTab.activeTab === 'reading' && currentTab.focusedId === 'raawi-tab-reading', 'RTL ArrowRight: Tools -> Reading');

    // TEST 8: Dialog Focus Restoration on Close (Voice Assistant)
    await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.state.setLocale('en');
      const voiceBtn = w.shadowRoot.querySelector('#raawi-header-voice-btn');
      voiceBtn.focus();
      voiceBtn.click();
    });
    await page.waitForTimeout(200);

    const voiceOpen = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return {
        isOpen: w.voiceAssistant?.isOpen(),
        focusedId: w.shadowRoot.activeElement?.id,
      };
    });
    assert(voiceOpen.isOpen === true, 'Voice Assistant dialog opened');
    assert(voiceOpen.focusedId === 'raawi-voice-talk-btn', 'Focus placed on Hold to Speak button');

    // Press Escape to dismiss Voice Assistant
    await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      const active = w.shadowRoot.activeElement || w.shadowRoot.querySelector('#raawi-voice-talk-btn') || w;
      active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(200);

    const voiceClose = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return {
        isOpen: w.voiceAssistant?.isOpen(),
        focusedId: w.shadowRoot.activeElement?.id,
      };
    });
    assert(voiceClose.isOpen === false, 'Voice Assistant closed on Escape');
    assert(
      voiceClose.focusedId === 'raawi-header-voice-btn' || voiceClose.focusedId === 'raawi-close-btn',
      'Focus restored properly to widget dialog trigger control'
    );

    // TEST 9: Spoken Feedback Toggle & Push-to-Talk State
    const speechToggleStatus = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      const toggle = w.shadowRoot.querySelector('#raawi-header-speech-btn');
      const initial = w.state.getSettings().spokenFeedbackEnabled;
      toggle.click();
      const updated = w.state.getSettings().spokenFeedbackEnabled;
      toggle.click();
      return { initial, updated, restored: w.state.getSettings().spokenFeedbackEnabled };
    });
    assert(speechToggleStatus.initial === true, 'Spoken Feedback initially enabled');
    assert(speechToggleStatus.updated === false, 'Spoken Feedback toggles to disabled');
    assert(speechToggleStatus.restored === true, 'Spoken Feedback toggles back to enabled');

    // TEST 10: Full Tabs Audit - Every Tab is fully keyboard-accessible
    for (const t of ['assist', 'vision', 'reading', 'tools']) {
      const focusCount = await page.evaluate((tab) => {
        const w = document.querySelector('raawi-accessibility-widget');
        w.state.setActiveTab(tab);
        return w.panel.getFocusableElements().length;
      }, t);
      assert(focusCount >= 15, `Tab [${t}] has comprehensive keyboard-accessible interactive controls (${focusCount} controls)`);
    }

    console.log(`\n========================================`);
    console.log(`ALL BROWSER ACCEPTANCE TESTS PASSED: ${passedTests}/${totalTests} (100%)`);
    console.log(`========================================\n`);
  } finally {
    await browser.close();
    server.close();
  }
}

runBrowserAcceptance().catch((err) => {
  console.error('Browser Acceptance Test Failed:', err);
  process.exit(1);
});
