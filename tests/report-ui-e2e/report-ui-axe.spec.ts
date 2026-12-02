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
    const fs = await import('node:fs');
    const path = await import('node:path');
    const canonicalPath = path.resolve(process.cwd(), 'apps/scanner/scratch/mission-12-1/canonical-scan-m121.json');
    const canonicalPngPath = path.resolve(process.cwd(), 'apps/scanner/scratch/mission-12-1/scan_m121_raawi-agent/page-1.png');
    const detailPayload = JSON.parse(fs.readFileSync(canonicalPath, 'utf8'));
    const realPngBuffer = fs.readFileSync(canonicalPngPath);

    await page.route('**/api/scans/scan_m121_raawi-agent/detail', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(detailPayload),
      })
    );

    await page.route('**/api/scan/scan_m121_raawi-agent/artifact/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: realPngBuffer,
      })
    );

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_m121_raawi-agent`);
    await page.waitForSelector('[role="tablist"]');

    // Executive View — verify canonical scan_m121_raawi-agent values
    await expect(page.locator('main')).toContainText('scan_m121_raawi-agent');
    await expect(page.getByRole('tab', { name: /Executive View|العرض التنفيذي/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#section-overview')).toContainText('25.0%');
    await expect(page.locator('#section-overview')).toContainText('0.0%');
    await expect(page.locator('#section-overview')).toContainText('100.0%');
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-executive-en.png', fullPage: true });

    // Switch to Technical View — verify All (5) matches canonical 5 records and real screenshot is rendered
    await page.getByRole('tab', { name: /Technical View|العرض التقني/ }).click();
    await expect(page.getByRole('tab', { name: /Technical View|العرض التقني/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#section-findings')).toContainText('All (5)');
    await expect(page.locator('#section-findings')).toContainText('#search-input');
    await expect(page.locator('#section-visual-evidence')).toContainText('EV-0001');
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-technical-en.png', fullPage: true });

    // Verify screenshot modal with bounding box
    await page.locator('button', { hasText: /Inspect Screenshot|فحص لقطة الشاشة/ }).first().click();
    const modalImg = page.locator('img[alt="Vision finding screenshot"]');
    await expect(modalImg).toBeVisible();
    await page.locator('button[aria-label="Close"]').click();

    // Switch to Arabic RTL — verify localized diagnostics, auth, and technical evidence preserved
    await page.getByRole('button', { name: 'Switch to Arabic' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('#section-findings')).toContainText('#search-input');
    await expect(page.locator('#section-methodology')).toContainText('غير مصادق عليه');
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-technical-ar.png', fullPage: true });

    // Mobile responsive check at exact 375x844 viewport — verify report sections fit cleanly without internal overflow
    await page.setViewportSize({ width: 375, height: 844 });
    await page.waitForTimeout(200);
    const reportSectionOverflow = await page.evaluate(() => {
      const sections = Array.from(document.querySelectorAll('#section-overview, #section-findings, #section-visual-evidence'));
      return sections.some((el) => el.scrollWidth > el.clientWidth + 2);
    });
    expect(reportSectionOverflow).toBe(false);
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-mobile-ar-375x844.png', fullPage: false });
    await page.screenshot({ path: 'test-results/mission-12-1/dashboard-mobile-ar-full.png', fullPage: true });

    // Axe accessibility check (0 critical violations)
    await page.setViewportSize({ width: 1280, height: 800 });
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(axeResults.violations.filter((v) => v.impact === 'critical')).toEqual([]);
  });

  test('Mission 12.2: Dashboard normalizes container screenshot paths, sends Bearer auth, renders thumbnails + modal, and handles 404 in EN/AR', async ({ page }) => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const canonicalPath = path.resolve(process.cwd(), 'apps/scanner/scratch/mission-12-1/canonical-scan-m121.json');
    const canonicalPngPath = path.resolve(process.cwd(), 'apps/scanner/scratch/mission-12-1/scan_m121_raawi-agent/page-1.png');
    const basePayload = JSON.parse(fs.readFileSync(canonicalPath, 'utf8'));
    const realPngBuffer = fs.readFileSync(canonicalPngPath);

    const refScanId = 'scan_1796154560370_e3hguda';
    const cloned = JSON.parse(JSON.stringify(basePayload));
    cloned.scanId = refScanId;
    cloned.unifiedReport.scanId = refScanId;
    // Simulate legacy/absolute container paths on EV-0001..EV-0002 and missing 404 on EV-0004
    cloned.unifiedReport.visualEvidence = [
      { ...cloned.unifiedReport.visualEvidence[0], evidenceId: 'EV-0001', screenshotPath: `/app/apps/scanner/output/${refScanId}/pages/1/screenshot.png`, available: true },
      { ...cloned.unifiedReport.visualEvidence[1], evidenceId: 'EV-0002', screenshotPath: `pages/1/screenshot.png`, available: true },
      { ...cloned.unifiedReport.visualEvidence[2], evidenceId: 'EV-0004', screenshotPath: `pages/99/missing.png`, available: true },
    ];

    const requestedArtifactPaths: string[] = [];

    await page.route(`**/api/scans/${refScanId}/detail`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cloned) })
    );

    await page.route(`**/api/scan/${refScanId}/artifact/**`, (route) => {
      const reqUrl = route.request().url();
      const auth = route.request().headers()['authorization'] || '';
      requestedArtifactPaths.push(reqUrl);
      expect(auth).toMatch(/^Bearer \S+$/);
      if (reqUrl.endsWith('/artifact/pages/1/screenshot.png')) {
        return route.fulfill({ status: 200, contentType: 'image/png', body: realPngBuffer });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Artifact not found' }) });
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/${refScanId}`);
    await page.waitForSelector('#section-visual-evidence');

    // Verify normalized URLs were requested (no /app/apps/scanner/output double-prefix)
    expect(requestedArtifactPaths.some((u) => u.includes(`/api/scan/${refScanId}/artifact/pages/1/screenshot.png`))).toBe(true);
    expect(requestedArtifactPaths.some((u) => u.includes('/app/apps/scanner/output/'))).toBe(false);

    // Verify valid thumbnails decoded (naturalWidth > 0) and missing EV-0004 displays EN error
    const firstImg = page.locator('#section-visual-evidence img').first();
    await expect(firstImg).toBeVisible();
    const naturalWidth = await firstImg.evaluate((el: HTMLImageElement) => el.naturalWidth);
    expect(naturalWidth).toBeGreaterThan(0);
    await expect(page.locator('#section-visual-evidence')).toContainText('Failed to load screenshot');

    // Open lightbox modal on EV-0001 and verify real image loads
    await firstImg.click();
    const modalImg = page.locator('img[alt="Vision finding screenshot"]');
    await expect(modalImg).toBeVisible();
    expect(await modalImg.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    await page.locator('button[aria-label="Close"]').click();

    // Switch to Arabic and verify AR error message for EV-0004
    await page.getByRole('button', { name: 'Switch to Arabic' }).click();
    await expect(page.locator('#section-visual-evidence')).toContainText('فشل تحميل لقطة الشاشة');
  });
});
