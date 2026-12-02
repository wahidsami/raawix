import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';

let server: http.Server;
let serverPort: number;

test.beforeAll(async () => {
  const distDir = resolve('apps/report-ui/dist');

  server = http.createServer(async (req, res) => {
    // Return mock API responses for client-side API requests
    if (req.url?.startsWith('/api/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url.includes('/auth/me') || req.url.includes('/users/me')) {
        res.end(JSON.stringify({ user: { id: 'admin-1', email: 'admin@local', role: 'admin', name: 'Admin', createdAt: '2025-01-01' } }));
      } else if (req.url.includes('/overview')) {
        res.end(JSON.stringify({
          kpis: {
            totalSites: 12,
            totalScans: 48,
            pagesScanned: 156,
            wcagAFailures: 14,
            wcagAAFailures: 8,
            needsReview: 5,
            visionFindings: 3,
          },
          charts: {
            scansOverTime: [{ date: '2026-11-20', count: 10 }],
            failuresByLevel: [{ level: 'A', failures: 14 }, { level: 'AA', failures: 8 }],
            topFailingRules: [{ rule: 'color-contrast', failures: 12 }],
            topAffectedSites: [{ domain: 'example.gov.sa', issues: 10 }],
          },
          recentActivity: [],
        }));
      } else if (req.url.includes('/entities')) {
        res.end(JSON.stringify({
          entities: [{ id: 'ent-1', nameEn: 'Ministry of Health', nameAr: 'وزارة الصحة', type: 'government', status: 'active', sector: 'Health', _count: { properties: 2, scans: 5 } }],
          total: 1,
        }));
      } else if (req.url.includes('/scans')) {
        res.end(JSON.stringify({
          scans: [{ id: 'scan_1795871303051_5etxpmd', url: 'https://example.gov.sa', status: 'completed', score: 85, createdAt: '2025-01-01', _count: { findings: 3 } }],
          total: 1,
        }));
      } else if (req.url.includes('/findings')) {
        res.end(JSON.stringify({
          findings: [{ id: 'f-1', code: 'wcag-target-size-minimum', level: 'AA', severity: 'serious', message: 'Target size insufficient' }],
          total: 1,
        }));
      } else if (req.url.includes('/sites')) {
        res.end(JSON.stringify({
          sites: [{ id: 's-1', name: 'Health Portal', url: 'https://health.gov.sa', entityId: 'ent-1' }],
          total: 1,
        }));
      } else {
        res.end(JSON.stringify({ success: true }));
      }
      return;
    }

    let reqPath = req.url?.split('?')[0] || '/';
    if (reqPath === '/' || !reqPath.includes('.')) {
      reqPath = '/index.html';
    }

    const filePath = join(distDir, reqPath.replace(/^\//, ''));
    if (existsSync(filePath)) {
      const ext = filePath.split('.').pop() || '';
      const mimeTypes: Record<string, string> = {
        html: 'text/html; charset=utf-8',
        js: 'application/javascript',
        css: 'text/css',
        png: 'image/png',
        svg: 'image/svg+xml',
        json: 'application/json',
      };
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
      res.end(await readFile(filePath));
    } else {
      // Fallback to index.html for SPA routing
      const indexPath = join(distDir, 'index.html');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(await readFile(indexPath));
    }
  });

  await new Promise<void>((r) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      serverPort = addr.port;
      r();
    });
  });
});

test.afterAll(async () => {
  if (server) {
    await new Promise((r) => server.close(r));
  }
});

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/auth/me') || url.includes('/users/me')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: { id: 'admin-1', email: 'admin@local', role: 'admin', name: 'Admin', createdAt: '2025-01-01' } }),
      });
    } else if (url.includes('/overview')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kpis: {
            totalSites: 12,
            totalScans: 48,
            pagesScanned: 156,
            wcagAFailures: 14,
            wcagAAFailures: 8,
            needsReview: 5,
            visionFindings: 3,
          },
          charts: {
            scansOverTime: [{ date: '2026-11-20', count: 10 }],
            failuresByLevel: [{ level: 'A', failures: 14 }, { level: 'AA', failures: 8 }],
            topFailingRules: [{ rule: 'color-contrast', failures: 12 }],
            topAffectedSites: [{ domain: 'example.gov.sa', issues: 10 }],
          },
          recentActivity: [],
        }),
      });
    } else if (url.includes('/entities')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          entities: [{ id: 'ent-1', nameEn: 'Ministry of Health', nameAr: 'وزارة الصحة', type: 'government', status: 'active', sector: 'Health', _count: { properties: 2, scans: 5 } }],
          total: 1,
        }),
      });
    } else if (url.includes('/scans')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scans: [{ id: 'scan_1795871303051_5etxpmd', url: 'https://example.gov.sa', status: 'completed', score: 85, createdAt: '2025-01-01', _count: { findings: 3 } }],
          total: 1,
        }),
      });
    } else if (url.includes('/findings')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          findings: [{ id: 'f-1', code: 'wcag-target-size-minimum', level: 'AA', severity: 'serious', message: 'Target size insufficient' }],
          total: 1,
        }),
      });
    } else if (url.includes('/sites')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sites: [{ id: 's-1', name: 'Health Portal', url: 'https://health.gov.sa', entityId: 'ent-1' }],
          total: 1,
        }),
      });
    } else {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    }
  });

  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'mock_token');
  });
});

test.describe('DGA-01: Report UI Automated Axe Accessibility Audit', () => {
  test('Overview landing page: 0 automated Axe-core critical violations detected under WCAG 2.1 & 2.2 AA rule tags', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Entities page (/entities): 0 automated Axe-core critical violations detected under WCAG AA rule tags', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/entities`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Websites page (/sites): 0 automated Axe-core critical violations detected under WCAG AA rule tags', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/sites`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Scans list page (/scans): 0 automated Axe-core critical violations detected under WCAG AA rule tags', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/scans`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Findings page (/findings): 0 automated Axe-core critical violations detected under WCAG AA rule tags', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/findings`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Arabic mode preserves accessible document structure with 0 automated Axe-core critical violations detected', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/`);
    await page.waitForLoadState('domcontentloaded');

    // Switch to Arabic mode if button is present
    const arBtn = page.getByRole('button', { name: /العربية/i });
    if (await arBtn.isVisible()) {
      await arBtn.click();
    }

    const results = await new AxeBuilder({ page })
      .include('body')
      .analyze();

    const criticalViolations = results.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Scan Detail view (/scans/:id): 0 automated Axe-core critical violations detected under WCAG AA rule tags', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_1795871303051_5etxpmd`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('DGA-16: Add Entity modal operates at 320px viewport with dialog semantics and Escape key dismissal', async ({ page }) => {
    // Set 320px mobile viewport (small mobile breakpoint)
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`http://127.0.0.1:${serverPort}/entities`);
    await page.waitForLoadState('domcontentloaded');

    // Click Add Entity button to open modal
    const addBtn = page.locator('button', { hasText: /Add Entity|إضافة جهة/ }).first();
    await addBtn.waitFor({ state: 'visible', timeout: 5000 });
    await addBtn.click();

    // Verify modal is visible with proper ARIA semantics
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');

    // Verify dialog width fits within 320px without horizontal body overflow
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.width).toBeLessThanOrEqual(320);
    }

    // Verify Escape key dismisses the dialog
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('DGA-17: Scan-to-Results navigation deep links with scanId filter', async ({ page }) => {
    // Navigate directly with scanId filter parameter
    await page.goto(`http://127.0.0.1:${serverPort}/findings?scanId=scan_1795871303051_5etxpmd`);
    await page.waitForLoadState('domcontentloaded');

    // Verify the URL retains the scanId query parameter
    expect(page.url()).toContain('scanId=scan_1795871303051_5etxpmd');

    // Verify page container rendered properly
    const main = page.locator('main, [role="main"], div.min-h-screen').first();
    await expect(main).toBeVisible();
  });

  test('GAP-06: LoginPage provides main landmark, skip link, live alert error focus, bilingual labels, and 0 Axe critical/serious violations', async ({ page }) => {
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Unauthorized' }) })
    );
    await page.route('**/api/auth/login', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Invalid email or password' }) })
    );

    await page.goto(`http://127.0.0.1:${serverPort}/login`);
    await page.waitForSelector('#main-content');

    // 1. Main landmark & skip-to-content link
    await expect(page.locator('main#main-content')).toBeVisible();
    const skipLink = page.locator('a[href="#main-content"]');
    await expect(skipLink).toHaveCount(1);

    // Tab once to focus skip link and verify it becomes visible
    await page.keyboard.press('Tab');
    await expect(skipLink).toBeFocused();

    // 2. Bilingual switch to Arabic
    const langBtn = page.locator('button[aria-label]').filter({ hasText: /العربية|Arabic/ }).first();
    await langBtn.click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');

    // 3. Submit invalid login and verify role="alert" + keyboard focus movement
    await page.fill('#email', 'wrong@local');
    await page.fill('#password', 'wrongpass');
    await page.click('button[type="submit"]');

    const alertBox = page.locator('#login-error[role="alert"]');
    await expect(alertBox).toBeVisible();
    await expect(alertBox).toHaveAttribute('aria-live', 'assertive');
    await expect(alertBox).toBeFocused();
    await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'true');

    // 4. Axe scan on LoginPage
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    const blocking = axeResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(blocking).toEqual([]);
  });

  test('DGA-02: SiteComparePage renders history, comparison summary, filters, detail modal, Arabic RTL, and captures screenshots', async ({ page }) => {
    await page.route('**/api/sites', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sites: [{ id: 'site-bad-demo', domain: 'bad-demo.unifinitylab.com', createdAt: '2026-11-01T00:00:00Z', totalScans: 2, issueSummary: { total: 4, critical: 2, important: 2 } }],
        }),
      })
    );
    await page.route('**/api/scans?hostname=*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scans: [
            {
              scanId: 'scan_latest_02',
              name: 'Post-Fix Audit',
              seedUrl: 'https://bad-demo.unifinitylab.com/',
              status: 'completed',
              startedAt: '2026-11-29T10:00:00Z',
              completedAt: '2026-11-29T10:05:00Z',
              hostname: 'bad-demo.unifinitylab.com',
              scoreA: 85.0,
              scoreAA: 88.0,
              scoreAAA: 75.0,
              totalFindings: 3,
              summary: { totalPages: 2, aFailures: 1, aaFailures: 1 },
            },
            {
              scanId: 'scan_base_01',
              name: 'Baseline Audit',
              seedUrl: 'https://bad-demo.unifinitylab.com/',
              status: 'completed',
              startedAt: '2026-11-20T10:00:00Z',
              completedAt: '2026-11-20T10:05:00Z',
              hostname: 'bad-demo.unifinitylab.com',
              scoreA: 70.0,
              scoreAA: 75.0,
              scoreAAA: 50.0,
              totalFindings: 5,
              summary: { totalPages: 2, aFailures: 3, aaFailures: 2 },
            },
          ],
          total: 2,
          limit: 100,
          offset: 0,
        }),
      })
    );
    await page.route('**/api/scans/scan_base_01/compare/scan_latest_02', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          summary: {
            baseScanId: 'scan_base_01',
            targetScanId: 'scan_latest_02',
            totalBaseFindings: 3,
            totalTargetFindings: 2,
            newCount: 1,
            resolvedCount: 1,
            persistentCount: 1,
            changedCount: 0,
            reappearedCount: 0,
            scoreDeltaA: 15.0,
            scoreDeltaAA: 13.0,
            scoreDeltaAAA: 25.0,
          },
          compatibility: {
            isComparable: true,
            sameWebsite: true,
            sameEntity: true,
            statusValid: true,
            baseCoverageCount: 2,
            targetCoverageCount: 2,
            coverageRatio: 1.0,
            auditModeMatch: true,
            ruleVersionMatch: true,
            warnings: [],
          },
          baseScan: { scanId: 'scan_base_01', name: 'Baseline Audit', hostname: 'bad-demo.unifinitylab.com', status: 'completed', startedAt: '2026-11-20T10:00:00Z', scoreA: 70, scoreAA: 75, scoreAAA: 50, pagesCount: 2 },
          targetScan: { scanId: 'scan_latest_02', name: 'Post-Fix Audit', hostname: 'bad-demo.unifinitylab.com', status: 'completed', startedAt: '2026-11-29T10:00:00Z', scoreA: 85, scoreAA: 88, scoreAAA: 75, pagesCount: 2 },
          findings: [
            {
              fingerprint: 'fp_resolved_001',
              status: 'RESOLVED',
              wcagId: '1.1.1',
              ruleId: 'wcag-1.1.1',
              category: 'rule',
              title: 'Image missing alt attribute',
              pageUrl: 'https://bad-demo.unifinitylab.com/',
              selector: 'img#fix-hero-img',
              baseFinding: { severity: 'critical', status: 'fail', message: 'Image missing alt attribute', evidence: [{ selector: 'img#fix-hero-img' }] },
            },
            {
              fingerprint: 'fp_new_002',
              status: 'NEW',
              wcagId: '2.5.8',
              ruleId: 'wcag-2.5.8',
              category: 'rule',
              title: 'Target size below 24x24px',
              pageUrl: 'https://bad-demo.unifinitylab.com/services',
              selector: 'button#tiny-btn',
              targetFinding: { severity: 'important', status: 'fail', message: 'Target size below 24x24px', evidence: [{ selector: 'button#tiny-btn' }] },
            },
            {
              fingerprint: 'fp_pers_003',
              status: 'PERSISTENT',
              wcagId: '4.1.2',
              ruleId: 'wcag-4.1.2',
              category: 'rule',
              title: 'Form control missing accessible name',
              pageUrl: 'https://bad-demo.unifinitylab.com/',
              selector: 'input#bad-name-input',
              baseFinding: { severity: 'critical', status: 'fail', message: 'Form control missing accessible name' },
              targetFinding: { severity: 'critical', status: 'fail', message: 'Form control missing accessible name' },
            },
          ],
        }),
      })
    );

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`http://127.0.0.1:${serverPort}/sites/site-bad-demo/compare`);
    await page.waitForSelector('main h1');
    await expect(page.locator('main h1')).toContainText('bad-demo.unifinitylab.com');
    await expect(page.locator('#findings-diff-heading')).toContainText('(3)');

    // Verify filter labels (GAP-02) & all 5 filter predicates
    await expect(page.locator('#filter-wcag option[value=""]')).toHaveText('All Criteria');
    await expect(page.locator('#filter-url option[value=""]')).toHaveText('All Pages');

    // Capture English LTR screenshot
    await page.screenshot({ path: 'test-results/compare-screenshots/compare-en.png', fullPage: true });

    await page.selectOption('#filter-classification', 'NEW');
    await expect(page.locator('#findings-diff-heading')).toContainText('(1)');
    await page.selectOption('#filter-classification', 'ALL');

    await page.selectOption('#filter-severity', 'critical');
    await expect(page.locator('#findings-diff-heading')).toContainText('(2)');
    await page.selectOption('#filter-severity', 'ALL');

    await page.selectOption('#filter-wcag', '2.5.8');
    await expect(page.locator('#findings-diff-heading')).toContainText('(1)');
    await page.selectOption('#filter-wcag', '');

    await page.selectOption('#filter-url', 'https://bad-demo.unifinitylab.com/services');
    await expect(page.locator('#findings-diff-heading')).toContainText('(1)');
    await page.selectOption('#filter-url', '');

    await page.selectOption('#filter-category', 'vision');
    await expect(page.locator('#findings-diff-heading')).toContainText('(0)');
    await page.selectOption('#filter-category', 'ALL');

    // Open side-by-side detail modal and verify evidence (GAP-03)
    await page.locator('button', { hasText: /Inspect Comparison|فحص المقارنة/ }).first().click();
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('button#tiny-btn');
    await expect(dialog).toContainText('https://bad-demo.unifinitylab.com/services');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Switch to Arabic RTL and verify Arabic diagnostics (GAP-01), filter labels (GAP-02) + screenshot (GAP-04)
    const arBtn = page.getByRole('button', { name: 'Switch to Arabic' });
    await arBtn.click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('#filter-wcag option[value=""]')).toHaveText('جميع المعايير');
    await expect(page.locator('#filter-url option[value=""]')).toHaveText('جميع الصفحات');
    await expect(page.locator('main')).toContainText('حجم الهدف التفاعلي أقل من الحد الأدنى 24×24 بكسل.');
    await expect(page.locator('main')).toContainText('عنصر تحكم النموذج يفتقر إلى اسم برمجي يمكن الوصول إليه.');
    await expect(page.locator('main')).toContainText('الصورة تفتقر إلى سمة النص البديل (alt).');
    // Technical evidence remains unaltered
    await expect(page.locator('main')).toContainText('button#tiny-btn');
    await expect(page.locator('main')).toContainText('2.5.8');
    await page.screenshot({ path: 'test-results/compare-screenshots/compare-ar.png', fullPage: true });

    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(axeResults.violations.filter((v) => v.impact === 'critical')).toEqual([]);
  });

  test('Mission 12.1: Unified Scan Report renders Executive & Technical views, EN/AR, mobile/desktop, 0 Axe critical violations, and captures screenshots', async ({ page }) => {
    const mockUnifiedReport = {
      schemaVersion: '1.0',
      scanId: 'scan_m121_e2e',
      scanName: 'Mission 12.1 E2E Unified Audit',
      seedUrl: 'https://staging.example.gov.sa',
      hostname: 'staging.example.gov.sa',
      status: 'completed',
      auditMode: 'raawi-agent',
      wcagVersion: '2.2',
      conformanceLevel: 'AA',
      rulesetVersion: 'wcag22-v1',
      scannerVersion: 'Raawi X Scanner 1.0',
      startedAt: '2026-12-01T10:00:00.000Z',
      completedAt: '2026-12-01T10:02:30.000Z',
      entity: { id: 'ent-1', code: 'RAAWI-4KCPUS', nameEn: 'Digital Government Authority', nameAr: 'هيئة الحكومة الرقمية' },
      property: { id: 'prop-1', domain: 'staging.example.gov.sa', displayNameEn: 'Staging Portal', displayNameAr: 'البوابة التجريبية' },
      coverage: {
        pagesDiscovered: 2,
        pagesEvaluated: 2,
        pagesNotEvaluated: 0,
        pagesWithFailures: 1,
        pagesWithNeedsReview: 1,
        pagesPassed: 0,
        screenshotCaptureEnabled: false,
        authentication: { configured: false, attempted: false, authenticated: false, status: 'unauthenticated', method: 'none', message: 'Public crawl' },
      },
      scores: {
        scoreA: 50,
        scoreAA: 66.7,
        scoreAAA: 100,
        needsReviewRate: 20,
        totalRules: 5,
        passedRules: 3,
        failedRules: 1,
        needsReviewRules: 1,
        aCounts: { passed: 1, failed: 1, needsReview: 0, total: 2 },
        aaCounts: { passed: 1, failed: 0, needsReview: 1, total: 2 },
        aaaCounts: { passed: 1, failed: 0, needsReview: 0, total: 1 },
      },
      counts: {
        uniqueFindingTypes: 3,
        findingOccurrences: 5,
        failedRuleInstances: 1,
        needsReviewResults: 1,
        passedRuleInstances: 3,
        naRuleInstances: 0,
        aiAgentObservations: 1,
        visionObservations: 0,
        visualEvidenceCount: 0,
        severityBreakdown: { critical: 1, high: 0, moderate: 0, low: 1, info: 0, totalNonPass: 2 },
        definitions: [
          {
            key: 'uniqueFindingTypes',
            labelEn: 'Unique Finding Types',
            labelAr: 'أنواع النتائج الفريدة',
            definitionEn: 'Distinct (rule + status) combinations.',
            definitionAr: 'التركيبات الفريدة من القاعدة والحالة.',
          },
        ],
      },
      findings: [
        {
          id: 'f-1',
          findingCode: 'WC-001-001',
          pageNumber: 1,
          pageUrl: 'https://staging.example.gov.sa/',
          ruleId: 'wcag-4.1.2-label',
          wcagId: '4.1.2',
          level: 'A',
          status: 'fail',
          severity: 'critical',
          confidence: 'high',
          message: 'Form control missing accessible name',
          selector: '#search-input',
          domSnippet: '<input id="search-input">',
          howToVerify: 'Inspect accessible name in DevTools.',
          recommendation: 'Add a label or aria-label.',
          screenshotPath: null,
          bbox: null,
          visualEvidenceId: 'EV-0001',
        },
      ],
      visionFindings: [],
      agentAnalysis: {
        enabled: true,
        observationCount: 1,
        findings: [
          {
            id: 'af-1',
            findingCode: 'RA-001-001',
            pageNumber: 1,
            pageUrl: 'https://staging.example.gov.sa/',
            kind: 'missing_focus_indicator',
            source: 'agent',
            severity: 'high',
            confidence: 0.9,
            message: 'No visible focus indicator detected.',
            howToVerify: 'Tab through links.',
            suggestedWcagIds: ['2.4.7'],
            selector: 'nav a',
            screenshotPath: null,
            visualEvidenceId: null,
          },
        ],
        pagesEvaluatedWithAgent: 2,
        pagesPassedAgent: 1,
        pagesFailedAgent: 1,
      },
      visualEvidence: [
        {
          evidenceId: 'EV-0001',
          findingId: 'f-1',
          findingCode: 'WC-001-001',
          source: 'dom',
          pageNumber: 1,
          pageUrl: 'https://staging.example.gov.sa/',
          wcagId: '4.1.2',
          severity: 'critical',
          status: 'fail',
          selector: '#search-input',
          diagnostic: 'Form control missing accessible name',
          screenshotPath: null,
          bbox: null,
          available: false,
          unavailableReason: 'Screenshot capture was disabled for this scan.',
        },
      ],
      recommendations: [
        {
          id: 'REC-001',
          priority: 1,
          severity: 'critical',
          wcagId: '4.1.2',
          ruleId: 'wcag-4.1.2-label',
          titleEn: 'Name, Role, Value',
          titleAr: 'الاسم، الدور، القيمة',
          actionEn: 'Add accessible names to all form controls.',
          actionAr: 'أضف أسماء قابلة للوصول لجميع عناصر التحكم في النماذج.',
          affectedOccurrences: 1,
          affectedPages: 1,
        },
      ],
      pages: [
        { pageNumber: 1, url: 'https://staging.example.gov.sa/', title: 'Home', screenshotPath: null, failedCount: 1, needsReviewCount: 1, passedCount: 3, naCount: 0, visionCount: 0, agentIssueCount: 1, agentStatus: 'fail' },
      ],
      methodology: {
        standard: 'W3C WCAG-EM 2.0 & WCAG 2.2',
        wcagVersion: '2.2',
        conformanceTarget: 'AA',
        evaluationType: 'automated_assessment',
        technologiesReliedUpon: ['HTML5', 'CSS3', 'WAI-ARIA', 'JavaScript'],
        disclaimerEn: 'Automated accessibility assessment results only.',
        disclaimerAr: 'نتائج التقييم الآلي لإمكانية الوصول فقط.',
        limitationsEn: ['Automated checks require human verification for Needs Review items.'],
        limitationsAr: ['تتطلب الفحوصات الآلية تحققاً بشرياً لعناصر المراجعة.'],
      },
      localization: { supportedLocales: ['en', 'ar'], technicalEvidencePreserved: true },
    };

    await page.route('**/api/scans/scan_m121_e2e/detail', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scanId: 'scan_m121_e2e',
          seedUrl: 'https://staging.example.gov.sa',
          status: 'completed',
          auditMode: 'raawi-agent',
          startedAt: '2026-12-01T10:00:00.000Z',
          completedAt: '2026-12-01T10:02:30.000Z',
          summary: {
            totalPages: 1,
            totalFindings: 5,
            totalVisionFindings: 0,
            totalAgentFindings: 1,
            scores: mockUnifiedReport.scores,
          },
          analysisAgent: { count: 1, findings: [], executed: true, pagesWithArtifact: 1, trace: [], summary: { pagesWithTrace: 1, passPages: 0, failPages: 1, notRunPages: 0, totalSteps: 3, totalProbeAttempts: 1, totalProbeSuccesses: 0, totalIssues: 1 } },
          pages: [{ pageNumber: 1, url: 'https://staging.example.gov.sa/', layer1: { findings: [], count: 5, passCount: 3, failCount: 1, needsReviewCount: 1 }, layer2: { findings: [], count: 0, highConfidenceCount: 0, mediumConfidenceCount: 0, lowConfidenceCount: 0 }, layer3: { assistiveMap: null, hasAssistiveMap: false } }],
          unifiedReport: mockUnifiedReport,
        }),
      })
    );

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_m121_e2e`);
    await page.waitForSelector('[role="tablist"]');

    // Executive View
    await expect(page.getByRole('tab', { name: /Executive View|العرض التنفيذي/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#section-overview')).toContainText('50.0%');
    await expect(page.locator('#section-overview')).toContainText('66.7%');
    await expect(page.locator('#section-overview')).toContainText('100.0%');
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-executive-en.png', fullPage: true });

    // Switch to Technical View
    await page.getByRole('tab', { name: /Technical View|العرض التقني/ }).click();
    await expect(page.getByRole('tab', { name: /Technical View|العرض التقني/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#section-findings')).toContainText('#search-input');
    await expect(page.locator('#section-visual-evidence')).toContainText('EV-0001');
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-technical-en.png', fullPage: true });

    // Switch to Arabic RTL
    await page.getByRole('button', { name: 'Switch to Arabic' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('#section-findings')).toContainText('#search-input');
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-technical-ar.png', fullPage: true });

    // Mobile responsive check (375px)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-mobile-ar.png', fullPage: true });

    // Axe accessibility check (0 critical violations)
    await page.setViewportSize({ width: 1280, height: 800 });
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(axeResults.violations.filter((v) => v.impact === 'critical')).toEqual([]);
  });
});
