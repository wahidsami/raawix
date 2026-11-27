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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/demo-sites');

const GOOD_PORT = 4183;
const BAD_PORT = 4184;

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

async function runVerification() {
  console.log('🚀 Starting Mission 03 Independent Demo Sites Verification...');

  // Ensure results dir exists
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  // 1. Start Server 1 (Good DOM)
  const goodServer = await createStaticServer(GOOD_DIR, GOOD_PORT);
  console.log(`✅ Good DOM server listening on http://127.0.0.1:${GOOD_PORT}/`);

  // 2. Start Server 2 (Bad DOM)
  const badServer = await createStaticServer(BAD_DIR, BAD_PORT);
  console.log(`✅ Bad DOM server listening on http://127.0.0.1:${BAD_PORT}/`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });

  const summary = {
    timestamp: new Date().toISOString(),
    goodDom: {},
    badDom: {},
    runtimeIndependence: {},
  };

  try {
    // ----------------------------------------------------
    // Verification: Good DOM
    // ----------------------------------------------------
    console.log('\n--- Verifying Good DOM Resource ---');
    const goodPage = await context.newPage();
    const goodRes = await goodPage.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'networkidle' });

    summary.goodDom.httpStatus = goodRes.status();
    console.log(`  Root HTTP Status: ${goodRes.status()}`);

    // Verify widget script response
    const widgetRes = await goodPage.request.get(`http://127.0.0.1:${GOOD_PORT}/widget.iife.js`);
    summary.goodDom.widgetBundleStatus = widgetRes.status();
    summary.goodDom.widgetBundleSize = (await widgetRes.body()).length;
    console.log(`  Widget bundle status: ${widgetRes.status()} (${summary.goodDom.widgetBundleSize} bytes)`);

    // Verify hero image response
    const heroImgRes = await goodPage.request.get(`http://127.0.0.1:${GOOD_PORT}/hero-service.png`);
    summary.goodDom.heroImgStatus = heroImgRes.status();
    summary.goodDom.heroImgSize = (await heroImgRes.body()).length;
    console.log(`  Hero image asset status: ${heroImgRes.status()} (${summary.goodDom.heroImgSize} bytes)`);

    // Verify Cairo offline font responses
    const font400Res = await goodPage.request.get(`http://127.0.0.1:${GOOD_PORT}/cairo-400.woff2`);
    const font700Res = await goodPage.request.get(`http://127.0.0.1:${GOOD_PORT}/cairo-700.woff2`);
    summary.goodDom.font400Status = font400Res.status();
    summary.goodDom.font700Status = font700Res.status();
    console.log(`  Cairo font status: 400=${font400Res.status()}, 700=${font700Res.status()}`);
    if (font400Res.status() !== 200 || font700Res.status() !== 200) {
      throw new Error(`Cairo offline font not served properly on Good DOM`);
    }

    // Verify config attributes
    const goodConfig = await goodPage.evaluate(() => {
      const heroImg = document.querySelector('#fix-hero-img');
      return {
        docApiUrl: document.documentElement.getAttribute('data-raawi-api-url'),
        docEntityCode: document.documentElement.getAttribute('data-raawi-entity-code'),
        windowApiUrl: window.RAAWI_API_URL,
        windowEntityCode: window.RAAWI_ENTITY_CODE,
        hasWidgetElement: !!document.querySelector('raawi-accessibility-widget'),
        hasShadowRoot: !!document.querySelector('raawi-accessibility-widget')?.shadowRoot,
        landmarks: {
          hasHeader: !!document.querySelector('header.site-header'),
          hasNav: !!document.querySelector('nav[aria-label="Main Navigation"]'),
          hasMain: !!document.querySelector('main.container'),
          hasFooter: !!document.querySelector('footer.site-footer'),
          hasH1: !!document.querySelector('h1'),
        },
        hasFormLabelAssociation: !!document.querySelector('label[for="applicant-name"]'),
        hasArabicSection: !!document.querySelector('section.arabic-section'),
        heroImage: {
          exists: !!heroImg,
          hasAltAttribute: heroImg ? heroImg.hasAttribute('alt') : false,
          altValue: heroImg ? heroImg.getAttribute('alt') : null,
          src: heroImg ? heroImg.getAttribute('src') : null,
        },
        compareLink: document.querySelector('a.btn-compare')?.getAttribute('href'),
      };
    });

    summary.goodDom.config = goodConfig;
    console.log('  Configuration & DOM validation:');
    console.log(`    API URL: ${goodConfig.docApiUrl}`);
    console.log(`    Entity Code: ${goodConfig.docEntityCode}`);
    console.log(`    Widget Custom Element Mounted: ${goodConfig.hasWidgetElement}`);
    console.log(`    Widget Shadow Root Initialized: ${goodConfig.hasShadowRoot}`);
    console.log(`    Landmarks (header, nav, main, footer, h1):`, goodConfig.landmarks);
    console.log(`    Form Label Explicit Association: ${goodConfig.hasFormLabelAssociation}`);
    console.log(`    Hero Image (#fix-hero-img): exists=${goodConfig.heroImage.exists}, hasAlt=${goodConfig.heroImage.hasAltAttribute}, alt="${goodConfig.heroImage.altValue}"`);
    console.log(`    Compare Link Target: ${goodConfig.compareLink}`);

    // Wait a brief moment for widget badge animation
    await goodPage.waitForTimeout(600);

    // Capture English screenshot
    const goodScreenshotPath = path.join(RESULTS_DIR, 'good_dom_independent.png');
    await goodPage.screenshot({ path: goodScreenshotPath, fullPage: false });
    summary.goodDom.screenshot = goodScreenshotPath;
    console.log(`  📸 Screenshot saved: ${goodScreenshotPath}`);

    // Verify Arabic Language Switch
    console.log('  Testing Bilingual Switch to Arabic...');
    await goodPage.click('#lang-toggle-btn');
    await goodPage.waitForTimeout(300);

    const goodArabicState = await goodPage.evaluate(() => {
      const heroImg = document.querySelector('#fix-hero-img');
      return {
        htmlLang: document.documentElement.getAttribute('lang'),
        htmlDir: document.documentElement.getAttribute('dir'),
        heroAlt: heroImg ? heroImg.getAttribute('alt') : null,
        brandText: document.querySelector('.brand-text h1')?.textContent?.trim(),
        navFirstLink: document.querySelector('.main-nav a')?.textContent?.trim(),
      };
    });

    console.log(`    Arabic State: lang=${goodArabicState.htmlLang}, dir=${goodArabicState.htmlDir}`);
    console.log(`    Arabic Hero Alt: "${goodArabicState.heroAlt}"`);
    console.log(`    Arabic Brand: "${goodArabicState.brandText}"`);

    if (goodArabicState.htmlLang !== 'ar' || goodArabicState.htmlDir !== 'rtl') {
      throw new Error(`Good DOM did not switch correctly to Arabic (lang=${goodArabicState.htmlLang}, dir=${goodArabicState.htmlDir})`);
    }
    if (!goodArabicState.heroAlt || !goodArabicState.heroAlt.includes('مواطن')) {
      throw new Error(`Good DOM Arabic hero image alt text is missing or incorrect`);
    }

    const goodArScreenshotPath = path.join(RESULTS_DIR, 'good_dom_arabic.png');
    await goodPage.screenshot({ path: goodArScreenshotPath, fullPage: false });
    console.log(`  📸 Arabic screenshot saved: ${goodArScreenshotPath}`);

    // Switch back to English
    await goodPage.click('#lang-toggle-btn');
    await goodPage.waitForTimeout(300);

    // Verify Widget and Guided Form Assistant interaction
    console.log('  Testing Widget Guided Form Assistant activation...');
    const assistantInteraction = await goodPage.evaluate(async () => {
      const widget = document.querySelector('raawi-accessibility-widget');
      if (!widget || !widget.shadowRoot) return { success: false, reason: 'No shadow root' };

      // Open widget panel
      if (typeof widget.open === 'function') {
        widget.open();
      } else {
        const badge = widget.shadowRoot.querySelector('#raawi-badge');
        if (badge) badge.click();
      }

      await new Promise((r) => setTimeout(r, 100));

      // Find Form Assistant button
      const launchBtn = widget.shadowRoot.querySelector('#raawi-launch-form-assistant-btn');
      if (!launchBtn) return { success: false, reason: 'No launch button' };

      // Launch Form Assistant
      launchBtn.click();

      await new Promise((r) => setTimeout(r, 50));

      const dialog = widget.shadowRoot.querySelector('#raawi-form-assistant-dialog');
      const isVisible = dialog && dialog.style.display === 'flex';
      const input = widget.shadowRoot.querySelector('.raawi-assistant-active-input');

      // Close assistant
      const closeBtn = widget.shadowRoot.querySelector('#raawi-assistant-close-btn');
      if (closeBtn) closeBtn.click();

      if (typeof widget.close === 'function') widget.close();

      return {
        success: Boolean(isVisible && input),
        isVisible: Boolean(isVisible),
        hasActiveInput: Boolean(input),
      };
    });

    console.log(`    Guided Form Assistant verified: success=${assistantInteraction.success}`);
    summary.goodDom.assistantInteraction = assistantInteraction;

    await goodPage.close();

    // ----------------------------------------------------
    // Verification: Bad DOM
    // ----------------------------------------------------
    console.log('\n--- Verifying Bad DOM Resource & 8 Intentional Defects ---');
    const badPage = await context.newPage();
    const badRes = await badPage.goto(`http://127.0.0.1:${BAD_PORT}/`, { waitUntil: 'networkidle' });

    summary.badDom.httpStatus = badRes.status();
    console.log(`  Root HTTP Status: ${badRes.status()}`);

    // Verify widget script response
    const badWidgetRes = await badPage.request.get(`http://127.0.0.1:${BAD_PORT}/widget.iife.js`);
    summary.badDom.widgetBundleStatus = badWidgetRes.status();
    summary.badDom.widgetBundleSize = (await badWidgetRes.body()).length;
    console.log(`  Widget bundle status: ${badWidgetRes.status()} (${summary.badDom.widgetBundleSize} bytes)`);

    // Verify hero image response
    const badHeroImgRes = await badPage.request.get(`http://127.0.0.1:${BAD_PORT}/hero-service.png`);
    summary.badDom.heroImgStatus = badHeroImgRes.status();
    summary.badDom.heroImgSize = (await badHeroImgRes.body()).length;
    console.log(`  Hero image asset status: ${badHeroImgRes.status()} (${summary.badDom.heroImgSize} bytes)`);

    // Verify Cairo offline font responses
    const badFont400Res = await badPage.request.get(`http://127.0.0.1:${BAD_PORT}/cairo-400.woff2`);
    const badFont700Res = await badPage.request.get(`http://127.0.0.1:${BAD_PORT}/cairo-700.woff2`);
    summary.badDom.font400Status = badFont400Res.status();
    summary.badDom.font700Status = badFont700Res.status();
    console.log(`  Cairo font status: 400=${badFont400Res.status()}, 700=${badFont700Res.status()}`);
    if (badFont400Res.status() !== 200 || badFont700Res.status() !== 200) {
      throw new Error(`Cairo offline font not served properly on Bad DOM`);
    }

    // Verify config and all 9 defects
    const badDefects = await badPage.evaluate(() => {
      const compStyles = window.getComputedStyle(document.body);
      const heroLead = document.querySelector('.hero-lead');
      const heroLeadColor = heroLead ? window.getComputedStyle(heroLead).color : null;
      const fakeBtn = document.querySelector('#fake-btn-submit');
      const badNameInput = document.querySelector('#bad-name-input');
      const badEmailInput = document.querySelector('#bad-email-input');
      const badProgramSelect = document.querySelector('#bad-program-select');
      const badConsent = document.querySelector('#bad-consent');
      const heroImg = document.querySelector('#fix-hero-img');

      // Check D-08 outline suppression
      const testBtn = document.querySelector('.btn');
      const btnOutline = testBtn ? window.getComputedStyle(testBtn).outlineStyle : null;

      return {
        config: {
          docApiUrl: document.documentElement.getAttribute('data-raawi-api-url'),
          docEntityCode: document.documentElement.getAttribute('data-raawi-entity-code'),
          windowApiUrl: window.RAAWI_API_URL,
          windowEntityCode: window.RAAWI_ENTITY_CODE,
          hasWidgetElement: !!document.querySelector('raawi-accessibility-widget'),
          hasShadowRoot: !!document.querySelector('raawi-accessibility-widget')?.shadowRoot,
          compareLink: document.querySelector('a.btn-compare')?.getAttribute('href'),
        },
        defects: {
          d01_missingLandmarks: {
            hasSemanticHeader: !!document.querySelector('header'),
            hasSemanticNav: !!document.querySelector('nav'),
            hasSemanticMain: !!document.querySelector('main'),
            hasSemanticFooter: !!document.querySelector('footer'),
            hasGenericDivHeader: !!document.querySelector('div.site-header'),
            hasGenericDivNav: !!document.querySelector('div.main-nav'),
            hasGenericDivMain: !!document.querySelector('div.page-container'),
            hasGenericDivFooter: !!document.querySelector('div.site-footer'),
          },
          d02_skippedHeadings: {
            hasH1: !!document.querySelector('h1'),
            hasFakeH1Div: !!document.querySelector('.brand-text .fake-h1'),
            heroHeadingTag: document.querySelector('.hero-section h4')?.tagName,
            serviceHeadingTag: document.querySelector('.service-card h6')?.tagName,
            formHeadingTag: document.querySelector('.form-container h5')?.tagName,
          },
          d03_unassociatedFormLabels: {
            nameInputHasLabel: !!document.querySelector('label[for="bad-name-input"]'),
            emailInputHasLabel: !!document.querySelector('label[for="bad-email-input"]'),
            programSelectHasLabel: !!document.querySelector('label[for="bad-program-select"]'),
            consentHasLabel: !!document.querySelector('label[for="bad-consent"]'),
            hasFakeLabelSpans: document.querySelectorAll('.fake-label').length >= 3,
          },
          d04_vagueLinks: {
            vagueLinksFound: Array.from(document.querySelectorAll('a')).map(a => a.textContent.trim()).filter(t => ['Click here', 'Read more', 'Details'].includes(t)),
          },
          d05_fakeDivButton: {
            tagName: fakeBtn?.tagName,
            hasRole: fakeBtn?.hasAttribute('role'),
            hasTabindex: fakeBtn?.hasAttribute('tabindex'),
            hasOnclick: fakeBtn?.hasAttribute('onclick'),
          },
          d07_lowContrast: {
            heroLeadColor: heroLeadColor,
          },
          d08_suppressedFocus: {
            outlineStyle: btnOutline,
          },
          d09_missingImageAlt: {
            heroImgExists: !!heroImg,
            hasAltAttribute: heroImg ? heroImg.hasAttribute('alt') : false,
            altValue: heroImg ? heroImg.getAttribute('alt') : null,
            src: heroImg ? heroImg.getAttribute('src') : null,
          },
        },
      };
    });

    summary.badDom.data = badDefects;
    console.log('  Configuration & Widget verification:');
    console.log(`    API URL: ${badDefects.config.docApiUrl}`);
    console.log(`    Entity Code: ${badDefects.config.docEntityCode}`);
    console.log(`    Widget Custom Element Mounted: ${badDefects.config.hasWidgetElement}`);
    console.log(`    Widget Shadow Root Initialized: ${badDefects.config.hasShadowRoot}`);
    console.log(`    Compare Link Target: ${badDefects.config.compareLink}`);

    console.log('  Intentional Defects Verification:');
    console.log(`    D-01 (Generic Div Landmarks): Semantic header/nav/main/footer missing: ${!badDefects.defects.d01_missingLandmarks.hasSemanticHeader && !badDefects.defects.d01_missingLandmarks.hasSemanticNav}`);
    console.log(`    D-02 (Skipped Headings): H1 missing: ${!badDefects.defects.d02_skippedHeadings.hasH1}, hero=${badDefects.defects.d02_skippedHeadings.heroHeadingTag}, service=${badDefects.defects.d02_skippedHeadings.serviceHeadingTag}`);
    console.log(`    D-03 (Unassociated Labels): Form controls missing <label for>: ${!badDefects.defects.d03_unassociatedFormLabels.nameInputHasLabel && !badDefects.defects.d03_unassociatedFormLabels.emailInputHasLabel}`);
    console.log(`    D-04 (Vague Links): Found: ${badDefects.defects.d04_vagueLinks.vagueLinksFound.join(', ')}`);
    console.log(`    D-05 (Fake Div Button): tag=${badDefects.defects.d05_fakeDivButton.tagName}, hasRole=${badDefects.defects.d05_fakeDivButton.hasRole}, hasTabindex=${badDefects.defects.d05_fakeDivButton.hasTabindex}`);
    console.log(`    D-07 (Low Contrast): color=${badDefects.defects.d07_lowContrast.heroLeadColor}`);
    console.log(`    D-08 (Focus Suppression): outlineStyle=${badDefects.defects.d08_suppressedFocus.outlineStyle}`);
    console.log(`    D-09 (Missing Image Alt): exists=${badDefects.defects.d09_missingImageAlt.heroImgExists}, hasAltAttribute=${badDefects.defects.d09_missingImageAlt.hasAltAttribute}, altValue=${badDefects.defects.d09_missingImageAlt.altValue}`);

    // Wait a brief moment for widget badge animation
    await badPage.waitForTimeout(600);

    // Capture screenshot
    const badScreenshotPath = path.join(RESULTS_DIR, 'bad_dom_independent.png');
    await badPage.screenshot({ path: badScreenshotPath, fullPage: false });
    summary.badDom.screenshot = badScreenshotPath;
    console.log(`  📸 Screenshot saved: ${badScreenshotPath}`);

    // Verify Arabic Language Switch on Bad DOM and STRICT DEFECT PRESERVATION
    console.log('  Testing Bilingual Switch to Arabic on Bad DOM (Defect Integrity Check)...');
    await badPage.click('#lang-toggle-btn');
    await badPage.waitForTimeout(300);

    const badArabicState = await badPage.evaluate(() => {
      const heroImg = document.querySelector('#fix-hero-img');
      const fakeBtn = document.querySelector('#fake-btn-submit');
      const vagueLinks = Array.from(document.querySelectorAll('a'))
        .map((a) => a.textContent.trim())
        .filter((t) => ['اضغط هنا', 'اقرأ المزيد', 'التفاصيل'].includes(t));

      return {
        htmlLang: document.documentElement.getAttribute('lang'),
        htmlDir: document.documentElement.getAttribute('dir'),
        heroImgExists: !!heroImg,
        heroImgHasAlt: heroImg ? heroImg.hasAttribute('alt') : true,
        heroImgAltVal: heroImg ? heroImg.getAttribute('alt') : 'non-null',
        vagueArabicLinks: vagueLinks,
        hasSemanticHeader: !!document.querySelector('header'),
        hasH1: !!document.querySelector('h1'),
        nameInputHasLabel: !!document.querySelector('label[for="bad-name-input"]'),
        fakeBtnTagName: fakeBtn?.tagName,
        fakeBtnHasRole: fakeBtn?.hasAttribute('role'),
      };
    });

    console.log(`    Bad DOM Arabic State: lang=${badArabicState.htmlLang}, dir=${badArabicState.htmlDir}`);
    console.log(`    Bad DOM D-09 Alt Integrity: hasAltAttribute=${badArabicState.heroImgHasAlt} (MUST BE FALSE)`);
    console.log(`    Bad DOM D-04 Vague Arabic Links: [${badArabicState.vagueArabicLinks.join(', ')}]`);

    if (badArabicState.htmlLang !== 'ar' || badArabicState.htmlDir !== 'rtl') {
      throw new Error(`Bad DOM did not switch correctly to Arabic`);
    }
    if (badArabicState.heroImgHasAlt !== false) {
      throw new Error(`CRITICAL DEFECT LEAK: Bad DOM #fix-hero-img gained an alt attribute in Arabic mode!`);
    }
    if (badArabicState.vagueArabicLinks.length < 3) {
      throw new Error(`Bad DOM D-04 vague links not properly rendered in Arabic`);
    }
    if (badArabicState.hasSemanticHeader || badArabicState.hasH1 || badArabicState.nameInputHasLabel) {
      throw new Error(`CRITICAL DEFECT LEAK: Bad DOM gained semantic landmarks, H1, or labels in Arabic mode!`);
    }

    const badArScreenshotPath = path.join(RESULTS_DIR, 'bad_dom_arabic.png');
    await badPage.screenshot({ path: badArScreenshotPath, fullPage: false });
    console.log(`  📸 Arabic Bad DOM screenshot saved: ${badArScreenshotPath}`);

    // Switch back to English
    await badPage.click('#lang-toggle-btn');
    await badPage.waitForTimeout(300);

    await badPage.close();

    // ----------------------------------------------------
    // Verification: Runtime Independence
    // ----------------------------------------------------
    console.log('\n--- Verifying Runtime Independence ---');
    console.log('  Closing Good DOM server to prove Bad DOM continues serving independently...');
    await new Promise(r => goodServer.close(r));

    const badTestPage = await context.newPage();
    const badIndependentRes = await badTestPage.goto(`http://127.0.0.1:${BAD_PORT}/`, { waitUntil: 'networkidle' });
    const isBadStillUp = badIndependentRes.status() === 200;
    console.log(`  Bad DOM remains fully operational when Good DOM is stopped: ${isBadStillUp}`);
    summary.runtimeIndependence.badOperatesWithoutGood = isBadStillUp;
    await badTestPage.close();

    await new Promise(r => badServer.close(r));
    console.log('  Closed Bad DOM server cleanly.');

    // Save summary
    fs.writeFileSync(path.join(RESULTS_DIR, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
    console.log(`\n🎉 Verification Complete! Summary written to: ${path.join(RESULTS_DIR, 'summary.json')}`);

  } catch (err) {
    console.error('❌ Verification failed:', err);
    throw err;
  } finally {
    await browser.close();
    try { goodServer.close(); } catch { }
    try { badServer.close(); } catch { }
  }
}

runVerification();
