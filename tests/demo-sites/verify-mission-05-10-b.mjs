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
const RESULTS_DIR = path.resolve(REPO_ROOT, 'test-results/mission-05-10-b');

const GOOD_PORT = 4691;
const BAD_PORT = 4692;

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

async function runVerification() {
  console.log('🚀 Starting Mission 05.10-B End-to-End Browser Acceptance Test...');
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const goodServer = await createStaticServer(GOOD_DIR, GOOD_PORT);
  const badServer = await createStaticServer(BAD_DIR, BAD_PORT);

  const browser = await chromium.launch({ headless: true });
  const results = {
    badDomPreRemediation: {},
    badDomPostRemediation: {},
    badDomLanguageSwitch: {},
    badDomReverted: {},
    goodDomRegression: {},
    allPassed: true,
  };

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // Intercept package request from widget to inject verified AssistiveMap package
    await page.route('**/api/widget/page-package**', async (route) => {
      const reqUrl = decodeURIComponent(route.request().url());
      const isArabic = reqUrl.includes('lang=ar');
      console.log(`  Intercepted page-package request (isArabic=${isArabic}), returning verified AssistiveMap package`);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          entityCode: 'DEMO-LAB',
          url: isArabic ? `http://127.0.0.1:${BAD_PORT}/?lang=ar` : `http://127.0.0.1:${BAD_PORT}/`,
          matchedUrl: isArabic ? `http://127.0.0.1:${BAD_PORT}/?lang=ar` : `http://127.0.0.1:${BAD_PORT}/`,
          matchConfidence: 'high',
          fingerprint: isArabic ? {
            title: 'البوابة الوطنية للخدمات الرقمية — صفحة ب (مختبر العيوب الموثقة)',
            firstHeading: 'مختبر العرض التوضيحي — صفحة ب: بنية DOM المعيبة (9 عيوب موثقة)',
          } : {
            title: 'Bad DOM — National Digital Services Portal (Documented Defects Lab)',
            firstHeading: 'Demonstration Lab — Page B: Bad DOM (9 Documented Defects)',
          },
          assistiveMap: {
            imageDescriptions: {
              'img-1': {
                selector: '#fix-hero-img',
                alt: isArabic ? 'لافتة تمكين النفاذ الرقمي للمواطنين' : 'Public accessibility empowerment banner',
                confidence: 'high',
                source: 'gemini',
              },
            },
            labelOverrides: {
              '#bad-name-input': {
                selector: '#bad-name-input',
                label: isArabic ? 'الاسم القانوني الكامل' : 'Full Legal Name',
                confidence: 'high',
                source: 'dom',
              },
              '#bad-email-input': {
                selector: '#bad-email-input',
                label: isArabic ? 'البريد الإلكتروني' : 'Email Address',
                confidence: 'high',
                source: 'dom',
              },
              '#bad-program-select': {
                selector: '#bad-program-select',
                label: isArabic ? 'اختيار مسار المساعدة' : 'Select Service Program',
                confidence: 'high',
                source: 'dom',
              },
              '#bad-consent': {
                selector: '#bad-consent',
                label: isArabic ? 'أؤكد صحة البيانات المقدمة أعلاه' : 'I confirm that the information provided is accurate.',
                confidence: 'high',
                source: 'dom',
              },
            },
            actionIntents: {},
            forms: [
              {
                formId: 'form_assistance-form-bad',
                scopeSelector: '#assistance-form-bad',
                fields: [
                  { selector: '#bad-name-input', candidateLabel: isArabic ? 'الاسم القانوني الكامل' : 'Full Legal Name', remediationEligible: true, required: false, inferredRequired: true },
                  { selector: '#bad-email-input', candidateLabel: isArabic ? 'البريد الإلكتروني' : 'Email Address', remediationEligible: true, required: false, inferredRequired: true },
                  { selector: '#bad-program-select', candidateLabel: isArabic ? 'اختيار مسار المساعدة' : 'Select Service Program', remediationEligible: true, required: false, inferredRequired: true },
                  { selector: '#bad-consent', candidateLabel: isArabic ? 'أؤكد صحة البيانات المقدمة أعلاه' : 'I confirm that the information provided is accurate.', remediationEligible: true, required: false },
                ],
                uploads: [],
                actions: [],
              },
            ],
          },
          guidance: {
            summary: 'Demonstration Lab — Defective markup test page with unassociated labels',
            landmarks: [{ role: 'main', label: 'Main Content', selector: '.page-container' }],
            formSteps: [{ purpose: 'Citizen Assistance Request', selector: '#assistance-form-bad' }],
            keyActions: [],
          },
        }),
      });
    });

    console.log(`\n1. Navigating to Bad DOM (http://127.0.0.1:${BAD_PORT}/)...`);
    await page.goto(`http://127.0.0.1:${BAD_PORT}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    // Verify initial un-remediated Bad DOM defect state
    const preHeroAlt = await page.$eval('#fix-hero-img', el => el.getAttribute('alt'));
    const preNameAria = await page.$eval('#bad-name-input', el => el.getAttribute('aria-label'));
    const preEmailAria = await page.$eval('#bad-email-input', el => el.getAttribute('aria-label'));
    const preSelectAria = await page.$eval('#bad-program-select', el => el.getAttribute('aria-label'));
    const preConsentAria = await page.$eval('#bad-consent', el => el.getAttribute('aria-label'));

    results.badDomPreRemediation = {
      heroAlt: preHeroAlt,
      nameAria: preNameAria,
      emailAria: preEmailAria,
      selectAria: preSelectAria,
      consentAria: preConsentAria,
    };

    console.log('  Pre-remediation state:');
    console.log('    #fix-hero-img alt:', preHeroAlt);
    console.log('    #bad-name-input aria-label:', preNameAria);
    console.log('    #bad-email-input aria-label:', preEmailAria);
    console.log('    #bad-program-select aria-label:', preSelectAria);
    console.log('    #bad-consent aria-label:', preConsentAria);

    if (preHeroAlt !== null || preNameAria !== null || preEmailAria !== null || preSelectAria !== null || preConsentAria !== null) {
      throw new Error('Pre-remediation check failed: element should not have accessible attributes authored initially!');
    }

    // Open widget panel
    console.log('\n2. Opening Raawi X widget and navigating to Tools tab...');
    const widgetLocator = page.locator('raawi-accessibility-widget');
    await widgetLocator.waitFor({ state: 'attached', timeout: 5000 });

    const launcherBtn = widgetLocator.locator('#raawi-launcher-btn');
    await launcherBtn.click();
    await page.waitForTimeout(400);

    // Click Tools tab (tab index 3)
    const toolsTab = widgetLocator.locator('#raawi-tab-tools');
    await toolsTab.click();
    await page.waitForTimeout(400);

    // Toggle remediation ON
    console.log('\n3. Activating Safe Auto-Remediation toggle...');
    const statusBadge = widgetLocator.locator('[data-testid="raawi-map-status-badge"]');
    await statusBadge.waitFor({ state: 'attached', timeout: 5000 });
    console.log('  Map status text:', (await statusBadge.textContent())?.trim());

    await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const input = widget?.shadowRoot?.querySelector('#raawi-toggle-remediation');
      if (input) {
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await page.waitForTimeout(600);

    // Check post-remediation DOM attributes
    const postHeroAlt = await page.$eval('#fix-hero-img', el => el.getAttribute('alt'));
    const postHeroFlag = await page.$eval('#fix-hero-img', el => el.getAttribute('data-raawi-remediated-alt'));
    const postNameAria = await page.$eval('#bad-name-input', el => el.getAttribute('aria-label'));
    const postNameFlag = await page.$eval('#bad-name-input', el => el.getAttribute('data-raawi-remediated-label'));
    const postEmailAria = await page.$eval('#bad-email-input', el => el.getAttribute('aria-label'));
    const postSelectAria = await page.$eval('#bad-program-select', el => el.getAttribute('aria-label'));
    const postConsentAria = await page.$eval('#bad-consent', el => el.getAttribute('aria-label'));

    results.badDomPostRemediation = {
      heroAlt: postHeroAlt,
      heroFlag: postHeroFlag,
      nameAria: postNameAria,
      nameFlag: postNameFlag,
      emailAria: postEmailAria,
      selectAria: postSelectAria,
      consentAria: postConsentAria,
    };

    console.log('  Post-remediation state:');
    console.log('    #fix-hero-img alt:', postHeroAlt, '(flag:', postHeroFlag, ')');
    console.log('    #bad-name-input aria-label:', postNameAria, '(flag:', postNameFlag, ')');
    console.log('    #bad-email-input aria-label:', postEmailAria);
    console.log('    #bad-program-select aria-label:', postSelectAria);
    console.log('    #bad-consent aria-label:', postConsentAria);

    if (postHeroAlt !== 'Public accessibility empowerment banner') throw new Error(`Unexpected hero alt: ${postHeroAlt}`);
    if (postNameAria !== 'Full Legal Name') throw new Error(`Unexpected name aria-label: ${postNameAria}`);
    if (postEmailAria !== 'Email Address') throw new Error(`Unexpected email aria-label: ${postEmailAria}`);
    if (postSelectAria !== 'Select Service Program') throw new Error(`Unexpected select aria-label: ${postSelectAria}`);
    if (postConsentAria !== 'I confirm that the information provided is accurate.') throw new Error(`Unexpected consent aria-label: ${postConsentAria}`);

    await page.screenshot({ path: path.join(RESULTS_DIR, 'bad_dom_remediated.png') });
    console.log('  📸 Screenshot saved: bad_dom_remediated.png');

    // Test Language Switch preservation
    console.log('\n4. Testing Language Switch while remediation is active...');
    // Close modal panel using close button
    const closeBtn = widgetLocator.locator('#raawi-close-btn');
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
      await page.waitForTimeout(400);
    }

    await page.evaluate(() => {
      document.getElementById('lang-toggle-btn')?.click();
    });
    await page.waitForTimeout(400);

    const langHeroAlt = await page.$eval('#fix-hero-img', el => el.getAttribute('alt'));
    const langNameAria = await page.$eval('#bad-name-input', el => el.getAttribute('aria-label'));
    results.badDomLanguageSwitch = {
      heroAltPreserved: Boolean(langHeroAlt),
      currentAlt: langHeroAlt,
      currentNameAria: langNameAria,
    };
    console.log('    #fix-hero-img alt after language switch:', langHeroAlt);
    console.log('    #bad-name-input aria-label after language switch:', langNameAria);
    if (!langHeroAlt) {
      throw new Error(`Defect D-09 language script wiped out Raawi alt remediation! Got: ${langHeroAlt}`);
    }

    // Switch back to English
    await page.evaluate(() => {
      document.getElementById('lang-toggle-btn')?.click();
    });
    await page.waitForTimeout(400);

    // Toggle remediation OFF
    console.log('\n5. Deactivating Safe Auto-Remediation toggle (Revert)...');
    // Reopen panel
    await launcherBtn.click();
    await page.waitForTimeout(400);
    await toolsTab.click();
    await page.waitForTimeout(400);

    await page.evaluate(() => {
      const widget = document.querySelector('raawi-accessibility-widget');
      const input = widget?.shadowRoot?.querySelector('#raawi-toggle-remediation');
      if (input) {
        input.checked = false;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await page.waitForTimeout(500);

    const revertedHeroAlt = await page.$eval('#fix-hero-img', el => el.getAttribute('alt'));
    const revertedHeroFlag = await page.$eval('#fix-hero-img', el => el.getAttribute('data-raawi-remediated-alt'));
    const revertedNameAria = await page.$eval('#bad-name-input', el => el.getAttribute('aria-label'));
    const revertedNameFlag = await page.$eval('#bad-name-input', el => el.getAttribute('data-raawi-remediated-label'));
    const revertedEmailAria = await page.$eval('#bad-email-input', el => el.getAttribute('aria-label'));
    const revertedSelectAria = await page.$eval('#bad-program-select', el => el.getAttribute('aria-label'));
    const revertedConsentAria = await page.$eval('#bad-consent', el => el.getAttribute('aria-label'));

    results.badDomReverted = {
      heroAlt: revertedHeroAlt,
      heroFlag: revertedHeroFlag,
      nameAria: revertedNameAria,
      nameFlag: revertedNameFlag,
      emailAria: revertedEmailAria,
      selectAria: revertedSelectAria,
      consentAria: revertedConsentAria,
    };

    console.log('  Reverted state:');
    console.log('    #fix-hero-img alt:', revertedHeroAlt, '(flag:', revertedHeroFlag, ')');
    console.log('    #bad-name-input aria-label:', revertedNameAria, '(flag:', revertedNameFlag, ')');
    console.log('    #bad-email-input aria-label:', revertedEmailAria);
    console.log('    #bad-program-select aria-label:', revertedSelectAria);
    console.log('    #bad-consent aria-label:', revertedConsentAria);

    if (revertedHeroAlt !== null || revertedNameAria !== null || revertedEmailAria !== null || revertedSelectAria !== null || revertedConsentAria !== null) {
      throw new Error('Revert check failed: attributes were not cleanly restored to original state!');
    }

    // Check Good DOM Regression
    console.log(`\n6. Checking Good DOM (http://127.0.0.1:${GOOD_PORT}/) regression...`);
    await page.goto(`http://127.0.0.1:${GOOD_PORT}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);

    const goodHeroAlt = await page.$eval('#fix-hero-img', el => el.getAttribute('alt'));
    const goodNameLabel = await page.$eval('label[for="applicant-name"]', el => el.textContent?.trim());

    results.goodDomRegression = {
      heroAlt: goodHeroAlt,
      nameLabel: goodNameLabel,
    };
    console.log('    Good DOM hero alt:', goodHeroAlt);
    console.log('    Good DOM name label:', goodNameLabel);

    if (!goodHeroAlt || !goodNameLabel) {
      throw new Error('Good DOM regression check failed!');
    }

    await page.screenshot({ path: path.join(RESULTS_DIR, 'good_dom_regression.png') });
    console.log('  📸 Screenshot saved: good_dom_regression.png');

    console.log('\n✅ All Mission 05.10-B browser acceptance tests PASSED successfully!');
  } finally {
    fs.writeFileSync(path.join(RESULTS_DIR, 'results.json'), JSON.stringify(results, null, 2), 'utf-8');
    await browser.close();
    goodServer.close();
    badServer.close();
  }
}

runVerification().catch(err => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
