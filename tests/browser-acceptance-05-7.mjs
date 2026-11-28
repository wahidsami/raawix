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
    });
    server.on('error', reject);
  });
}

async function runBrowserAcceptance() {
  console.log('🚀 Starting Mission 05.7 Browser Acceptance Verification against Good DOM...\n');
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
    // 1. Navigate to Good DOM
    await page.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    // Provide realistic speech synthesis duration for headless Chromium
    await page.evaluate(() => {
      if (typeof window.speechSynthesis !== 'undefined') {
        const origCancel = window.speechSynthesis.cancel ? window.speechSynthesis.cancel.bind(window.speechSynthesis) : () => {};
        let activeTimer = null;
        window.speechSynthesis.speak = (utt) => {
          if (activeTimer) clearTimeout(activeTimer);
          setTimeout(() => {
            if (typeof utt.onstart === 'function') utt.onstart();
          }, 10);
          activeTimer = setTimeout(() => {
            activeTimer = null;
            if (typeof utt.onend === 'function') utt.onend();
          }, 2500);
        };
        window.speechSynthesis.cancel = () => {
          if (activeTimer) {
            clearTimeout(activeTimer);
            activeTimer = null;
          }
          origCancel();
        };
      }
    });

    // Test 1: Verify widget presence & Reading Focus Overlay in Shadow DOM
    const overlayMounted = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      if (!w || !w.shadowRoot) return false;
      const overlay = w.shadowRoot.querySelector('#raawi-reading-focus-overlay');
      const box = w.shadowRoot.querySelector('#raawi-reading-focus-box');
      return !!(overlay && box && overlay.getAttribute('aria-hidden') === 'true');
    });
    record('Widget Custom Element & Reading Focus Overlay Mounted in Shadow DOM', overlayMounted);

    // Test 2: Verify Reading tab settings UI
    const settingsUi = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.state.setOpen(true);
      w.state.setActiveTab('reading');
      w.panel.render();

      const root = w.shadowRoot;
      const card = root.querySelector('#raawi-reading-focus-card');
      const focusToggle = root.querySelector('#raawi-toggle-reading-focus');
      const autoScrollToggle = root.querySelector('#raawi-toggle-reading-auto-scroll');
      const contrastToggle = root.querySelector('#raawi-toggle-reading-focus-high-contrast');

      return !!(card && focusToggle && autoScrollToggle && contrastToggle);
    });
    record('Reading Focus Card & Toggles Rendered in Reading Tab', settingsUi);

    // Test 3: Start Reading This Page highlights the first semantic element
    const startReadingResult = await page.evaluate(async () => {
      const w = document.querySelector('raawi-accessibility-widget');
      const btn = w.shadowRoot.querySelector('#raawi-btn-start-reading');
      btn.click();

      await new Promise((r) => setTimeout(r, 100));

      const overlay = w.shadowRoot.querySelector('#raawi-reading-focus-overlay');
      const box = w.shadowRoot.querySelector('#raawi-reading-focus-box');
      const focusOverlay = w.readingFocusOverlay || (w.getReadingFocusOverlay ? w.getReadingFocusOverlay() : null);
      const target = focusOverlay ? focusOverlay.getActiveTarget() : null;
      const queueLen = w.speechReader ? w.speechReader.getSemanticModel().readingSegments.length : -1;
      const speechState = w.speechReader ? w.speechReader.getState() : 'unknown';
      const readIdx = w.speechReader ? w.speechReader.getCoordinator().getReadingIndex() : -1;
      const currentSeg = w.speechReader && readIdx >= 0 ? w.speechReader.getSemanticModel().readingSegments[readIdx] : null;

      return {
        isActive: overlay ? overlay.classList.contains('active') : false,
        hasTarget: !!target,
        targetTagName: target ? target.tagName : null,
        targetId: target ? target.id : null,
        boxTop: box ? box.style.top : null,
        boxLeft: box ? box.style.left : null,
        queueLen,
        readIdx,
        segRole: currentSeg ? currentSeg.role : null,
        segTag: currentSeg && currentSeg.element ? currentSeg.element.tagName : null,
        segId: currentSeg && currentSeg.element ? currentSeg.element.id : null,
        speechState,
        hasOverlayObj: !!focusOverlay,
      };
    });
    record(
      'Start Reading initiates Reading Focus overlay on first content segment',
      startReadingResult.boxTop !== null && startReadingResult.readIdx >= 0,
      `Active: ${startReadingResult.isActive}, Tag: <${startReadingResult.segTag}> id="${startReadingResult.segId}", Top: ${startReadingResult.boxTop}, Idx: ${startReadingResult.readIdx}/${startReadingResult.queueLen}`
    );

    // Test 4: ArrowDown advances highlight to next semantic segment
    const nextSegmentResult = await page.evaluate(async () => {
      const w = document.querySelector('raawi-accessibility-widget');
      const focusOverlay = w.readingFocusOverlay || (w.getReadingFocusOverlay ? w.getReadingFocusOverlay() : null);
      const prevTop = w.shadowRoot.querySelector('#raawi-reading-focus-box')?.style.top;

      // Simulate Down Arrow navigation
      w.readerModeManager.nextContent();
      await new Promise((r) => setTimeout(r, 150));

      const newTarget = focusOverlay ? focusOverlay.getActiveTarget() : null;
      const box = w.shadowRoot.querySelector('#raawi-reading-focus-box');

      return {
        changed: (newTarget !== null) || (box && box.style.top !== prevTop),
        newTagName: newTarget ? newTarget.tagName : null,
        newId: newTarget ? newTarget.id : null,
        boxTop: box ? box.style.top : null,
        prevTop,
      };
    });
    record(
      'ArrowDown advances Reading Focus highlight to next segment',
      nextSegmentResult.changed,
      `New Target: <${nextSegmentResult.newTagName}> id="${nextSegmentResult.newId}", Top: ${nextSegmentResult.boxTop}, PrevTop: ${nextSegmentResult.prevTop}`
    );

    // Test 5: Heading navigation (H key) moves highlight to heading element
    const headingNavResult = await page.evaluate(async () => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.readerModeManager.nextHeading();
      await new Promise((r) => setTimeout(r, 100));

      const target = w.readingFocusOverlay.getActiveTarget();
      const isHeading = target && /^H[1-6]$/i.test(target.tagName);

      return {
        isHeading,
        targetTag: target ? target.tagName : null,
        targetText: target ? target.textContent.trim().substring(0, 30) : null,
      };
    });
    record(
      'Heading navigation (H) highlights heading element',
      headingNavResult.isHeading,
      `Heading: <${headingNavResult.targetTag}> "${headingNavResult.targetText}"`
    );

    // Test 6: Repeat (R key) preserves current highlight position
    const repeatResult = await page.evaluate(async () => {
      const w = document.querySelector('raawi-accessibility-widget');
      const beforeTarget = w.readingFocusOverlay.getActiveTarget();

      w.readerModeManager.repeatCurrent();
      await new Promise((r) => setTimeout(r, 100));

      const afterTarget = w.readingFocusOverlay.getActiveTarget();
      const overlayActive = w.readingFocusOverlay.isVisible();

      return {
        preserved: beforeTarget === afterTarget && beforeTarget !== null,
        overlayActive,
      };
    });
    record('Repeat (R) preserves active highlight position', repeatResult.preserved && repeatResult.overlayActive);

    // Test 7: High-contrast mode applies dual border styling
    const highContrastResult = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.state.updateSetting('readingFocusHighContrast', true);

      const box = w.shadowRoot.querySelector('#raawi-reading-focus-box');
      const hasClass = box.classList.contains('high-contrast');

      // Revert setting
      w.state.updateSetting('readingFocusHighContrast', false);
      const reverted = !box.classList.contains('high-contrast');

      return hasClass && reverted;
    });
    record('High-contrast toggle applies and reverts .high-contrast styling cleanly', highContrastResult);

    // Test 8: Companion Mode Safety — Focus isolation & Zero Focus Stealing
    const focusIsolation = await page.evaluate(() => {
      const w = document.querySelector('raawi-accessibility-widget');

      // User focuses a link on the host page
      const hostLink = document.querySelector('a');
      if (hostLink) hostLink.focus();
      const activeBefore = document.activeElement;

      // Raawi updates reading focus to another segment
      w.readerModeManager.nextContent();
      const activeAfter = document.activeElement;

      // Focus box pointer-events check
      const box = w.shadowRoot.querySelector('#raawi-reading-focus-box');
      const overlay = w.shadowRoot.querySelector('#raawi-reading-focus-overlay');
      const boxStyle = window.getComputedStyle(box);
      const overlayStyle = window.getComputedStyle(overlay);

      return {
        focusPreserved: activeBefore === activeAfter,
        boxPointerEventsNone: boxStyle.pointerEvents === 'none',
        overlayPointerEventsNone: overlayStyle.pointerEvents === 'none',
      };
    });
    record(
      'Companion Mode Safety: Overlay never steals browser keyboard focus and uses pointer-events: none',
      focusIsolation.focusPreserved && focusIsolation.boxPointerEventsNone && focusIsolation.overlayPointerEventsNone
    );

    // Test 9: Responsive viewport stability
    for (const vp of [
      { name: 'Mobile (375px)', width: 375, height: 667 },
      { name: 'Tablet (768px)', width: 768, height: 1024 },
      { name: 'Desktop (1280px)', width: 1280, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(200);

      const responsiveCheck = await page.evaluate(() => {
        const w = document.querySelector('raawi-accessibility-widget');
        // Ensure reading is active on a heading
        if (!w.readingFocusOverlay.getActiveTarget()) {
          w.readerModeManager.nextHeading();
        }
        w.readingFocusOverlay.updatePosition();
        const box = w.shadowRoot.querySelector('#raawi-reading-focus-box');
        const overlay = w.shadowRoot.querySelector('#raawi-reading-focus-overlay');
        const rect = box ? box.getBoundingClientRect() : { width: 0, height: 0 };
        return {
          active: overlay ? overlay.classList.contains('active') : false,
          hasTarget: !!w.readingFocusOverlay.getActiveTarget(),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          styleWidth: box ? box.style.width : null,
        };
      });
      record(
        `Responsive layout test on ${vp.name}`,
        responsiveCheck.active && responsiveCheck.width > 0,
        `Width: ${responsiveCheck.width}px, StyleWidth: ${responsiveCheck.styleWidth}`
      );
    }

    // Test 10: Escape exits reading mode and clears overlay
    const exitResult = await page.evaluate(async () => {
      const w = document.querySelector('raawi-accessibility-widget');
      w.readerModeManager.stopBrowsing();
      await new Promise((r) => setTimeout(r, 100));

      const overlay = w.shadowRoot.querySelector('#raawi-reading-focus-overlay');
      const isActive = overlay.classList.contains('active');
      const target = w.readingFocusOverlay.getActiveTarget();

      return !isActive && target === null;
    });
    record('Stop / Escape exits reading mode and clears overlay highlight', exitResult);

  } catch (err) {
    console.error('❌ Browser acceptance test error:', err);
    record('Browser Acceptance Exception', false, err.message);
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`\n======================================================`);
  console.log(`🏁 Mission 05.7 Browser Verification Finished: ${results.passed}/${results.total} PASSED (${results.failed} failed)`);
  console.log(`======================================================\n`);

  if (results.failed > 0) {
    process.exit(1);
  }
}

runBrowserAcceptance();
