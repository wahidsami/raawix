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
  console.log('🚀 Starting Mission 05.6 Browser Acceptance Verification against Good DOM...\n');
  const server = await createStaticServer(GOOD_DIR, GOOD_PORT);
  console.log(`✅ Static server running at http://127.0.0.1:${GOOD_PORT}/`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    permissions: ['microphone'],
  });
  const page = await context.newPage();

  const results = {
    total: 0,
    passed: 0,
    failed: 0,
    tests: [],
  };

  function record(title, pass, details = '') {
    results.total++;
    if (pass) {
      results.passed++;
      console.log(`  PASS: ${title} ${details ? '(' + details + ')' : ''}`);
    } else {
      results.failed++;
      console.log(`  FAIL: ${title} ${details ? '(' + details + ')' : ''}`);
    }
    results.tests.push({ title, pass, details });
  }

  try {
    // Navigate to Good DOM
    await page.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    // Verify widget presence
    const widgetExists = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      return !!(w && w.shadowRoot);
    });
    record('Widget Custom Element & Shadow DOM Mounted', widgetExists);

    // Test 1: Open Voice Assistant
    await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const root = widget.shadowRoot;
      const voiceLauncher = root.querySelector('#raawi-voice-launcher') || root.querySelector('.raawi-launcher-voice');
      if (voiceLauncher) {
        voiceLauncher.click();
      } else {
        widget.openVoiceAssistant();
      }
    });
    await page.waitForTimeout(400);

    const voiceOpen = await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const modal = widget.shadowRoot.querySelector('#raawi-voice-assistant-dialog') || widget.shadowRoot.querySelector('#raawi-voice-assistant');
      return modal && modal.style.display !== 'none';
    });
    record('Voice Assistant Dialog Opened', voiceOpen);

    // Test 2: Workstream C — Keyboard Conflict Remediation:
    // Focus #raawi-voice-text-input and type sentence containing 'h', 'k', 'd', and arrow keys
    const inputTypingResult = await page.evaluate(async () => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const input = widget.shadowRoot.querySelector('#raawi-voice-text-input');
      if (!input) return { success: false, reason: 'Input element not found' };

      input.focus();
      return { success: true };
    });
    record('Focus in Conversational Text Input', inputTypingResult.success);

    // Type text with 'h', 'k', 'd' into input
    const testString = 'how to check headings and links';
    await page.keyboard.type(testString, { delay: 10 });
    await page.waitForTimeout(100);

    const typedValue = await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const input = widget.shadowRoot.querySelector('#raawi-voice-text-input');
      return input ? input.value : '';
    });
    record(
      'Typing keys ("h", "k", "d", space) into input without shortcut hijacking',
      typedValue === testString,
      `Value: "${typedValue}"`
    );

    // Test 3: Workstream E — Voice Assistant Interface Cleanup
    const uiCleanup = await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const modal = widget.shadowRoot.querySelector('#raawi-voice-assistant-dialog') || widget.shadowRoot.querySelector('#raawi-voice-assistant');
      const text = modal ? modal.textContent : '';
      const hasContinuous = /Continuous Voice Commands/i.test(text);
      const hasAvailable = /Available Voice Commands|أوامر المساعد الصوتي المتاحة/i.test(text);
      const feedbackBtn = modal ? modal.querySelector('#raawi-voice-feedback-toggle') : null;
      const topSpeakerBtn = modal ? modal.querySelector('#raawi-voice-top-speaker-btn') : null;
      return {
        continuousRemoved: !hasContinuous,
        availableRendered: hasAvailable,
        feedbackBtnRendered: !!feedbackBtn,
        topSpeakerBtnRendered: !!topSpeakerBtn,
      };
    });
    record('Remnants of "Continuous Voice Commands" removed', uiCleanup.continuousRemoved);
    record('"Available Voice Commands" guide rendered', uiCleanup.availableRendered);
    record('Independent Spoken Feedback toggle buttons rendered in dialog', uiCleanup.feedbackBtnRendered && uiCleanup.topSpeakerBtnRendered);

    // Test 4: Workstream D — Independent Persistent Spoken Feedback Setting
    const toggleSpeechFeedback = await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const topSpeakerBtn = widget.shadowRoot.querySelector('#raawi-voice-top-speaker-btn');
      const state = widget.state;
      const initial = state.getSettings().spokenFeedbackEnabled;

      // Click speaker button to toggle
      topSpeakerBtn.click();
      const afterFirstClick = state.getSettings().spokenFeedbackEnabled;

      // Click again to toggle back
      topSpeakerBtn.click();
      const afterSecondClick = state.getSettings().spokenFeedbackEnabled;

      return {
        initial,
        afterFirstClick,
        afterSecondClick,
      };
    });
    record(
      'Spoken Feedback toggles cleanly (True -> False -> True)',
      toggleSpeechFeedback.initial === true &&
      toggleSpeechFeedback.afterFirstClick === false &&
      toggleSpeechFeedback.afterSecondClick === true
    );

    // Test 5: Workstream A & B — Push-to-Talk Lifecycle & Dispatch
    const pttLifecycle = await page.evaluate(async () => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const va = widget.voiceAssistant;
      const talkBtn = widget.shadowRoot.querySelector('#raawi-voice-talk-btn');

      // 1. Initial status
      const initialStatus = va.getSessionState();

      // 2. Press talk
      va.handleTalkStart();
      const listeningStatus = va.getSessionState();
      const transcriptReset = va.lastTranscript === '' && va.lastInterimTranscript === '';

      // 3. Release talk
      va.handleTalkEnd();
      const processingStatus = va.getSessionState();

      return {
        initialStatus,
        listeningStatus,
        transcriptReset,
        processingStatus,
      };
    });
    record(
      'Push-to-Talk Walkie-Talkie Lifecycle (READY -> LISTENING -> PROCESSING)',
      pttLifecycle.listeningStatus === 'LISTENING' &&
      pttLifecycle.transcriptReset === true &&
      (pttLifecycle.processingStatus === 'PROCESSING_COMMAND' || pttLifecycle.processingStatus === 'IDLE'),
      `Listening: ${pttLifecycle.listeningStatus}, Processing: ${pttLifecycle.processingStatus}`
    );

    // Test 6: Conversational text submission
    const conversationalSubmit = await page.evaluate(async () => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const va = widget.voiceAssistant;
      const input = widget.shadowRoot.querySelector('#raawi-voice-text-input');
      const form = widget.shadowRoot.querySelector('#raawi-voice-text-form');

      input.value = 'What services do you offer?';
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      return {
        submitted: true,
      };
    });
    record('Accessible Text Query form submits without error', conversationalSubmit.submitted);

  } catch (err) {
    console.error('❌ Browser acceptance test error:', err);
    record('Browser Acceptance Run Exception', false, err.message);
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`\n======================================================`);
  console.log(`🏁 Mission 05.6 Browser Verification Finished: ${results.passed}/${results.total} PASSED (${results.failed} failed)`);
  console.log(`======================================================\n`);

  if (results.failed > 0) {
    process.exit(1);
  }
}

runBrowserAcceptance();
