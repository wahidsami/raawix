import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';

let server: http.Server;
let serverPort: number;
const evidenceDir = resolve('mission-13-1-evidence');

test.beforeAll(async () => {
  await mkdir(evidenceDir, { recursive: true });
  const distDir = resolve('apps/report-ui/dist');

  server = http.createServer(async (req, res) => {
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
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(await readFile(join(distDir, 'index.html')));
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
  await new Promise<void>((r) => server?.close(() => r()));
});

async function setupMockApiAndAuth(
  page: Page,
  lang: 'en' | 'ar' = 'en',
  exportRequests: Array<{ url: string; body?: any }> = []
) {
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();

    if (url.includes('/reports/export') || url.includes('/export/excel')) {
      let body: any = undefined;
      try {
        body = req.postDataJSON();
      } catch {
        body = undefined;
      }
      exportRequests.push({ url, body });
      const contentType = url.includes('/export/excel')
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/pdf';
      await route.fulfill({
        status: 200,
        contentType,
        body: Buffer.from('%PDF-1.4 mock export payload'),
      });
      return;
    }

    if (url.includes('/auth/me') || url.includes('/users/me')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            id: 'admin-1',
            email: 'admin@raawix.local',
            role: 'admin',
            name: 'Admin',
            createdAt: '2026-01-01',
          },
        }),
      });
    } else if (url.includes('/overview')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kpis: {
            totalSites: 3,
            totalScans: 12,
            pagesScanned: 64,
            wcagAFailures: 9,
            wcagAAFailures: 5,
            needsReview: 4,
            visionFindings: 2,
          },
          charts: {
            scansOverTime: [{ date: '2026-12-01', count: 4 }],
            failuresByLevel: [
              { level: 'A', failures: 9 },
              { level: 'AA', failures: 5 },
            ],
            topFailingRules: [{ rule: 'color-contrast', failures: 7 }],
            topAffectedSites: [{ domain: 'example.gov.sa', issues: 14 }],
          },
          recentActivity: [],
        }),
      });
    } else if (url.includes('/entities/properties/list')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          properties: [
            { id: 'prop-1', domain: 'example.gov.sa', displayNameEn: 'Example Portal' },
          ],
        }),
      });
    } else if (url.includes('/entities')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          entities: [
            {
              id: 'ent-1',
              nameEn: 'Ministry of Digital Services',
              nameAr: 'وزارة الخدمات الرقمية',
              type: 'government',
              status: 'active',
              properties: [{ id: 'prop-1', domain: 'example.gov.sa' }],
              _count: { properties: 1, scans: 2 },
            },
          ],
          total: 1,
        }),
      });
    } else if (url.includes('/scans')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scans: [
            {
              scanId: 'scan_completed_001',
              name: 'Baseline Portal Audit',
              hostname: 'example.gov.sa',
              seedUrl: 'https://example.gov.sa',
              status: 'completed',
              startedAt: '2026-12-01T10:00:00Z',
              completedAt: '2026-12-01T10:05:00Z',
              summary: { totalPages: 12, aFailures: 5, aaFailures: 3 },
            },
            {
              scanId: 'scan_running_002',
              name: 'Staging Recheck',
              hostname: 'staging.example.gov.sa',
              seedUrl: 'https://staging.example.gov.sa',
              status: 'running',
              startedAt: '2026-12-03T08:00:00+02:00',
              summary: { totalPages: 4, aFailures: 1, aaFailures: 0 },
            },
            {
              scanId: 'scan_queued_003',
              name: 'Queued Check',
              hostname: 'queued.example.gov.sa',
              seedUrl: 'https://queued.example.gov.sa',
              status: 'queued',
              startedAt: null,
              summary: { totalPages: 0, aFailures: 0, aaFailures: 0 },
            },
          ],
          total: 2,
        }),
      });
    } else if (url.includes('/compare/')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          summary: {
            baseScanId: 'scan_completed_000',
            targetScanId: 'scan_completed_001',
            totalBaseFindings: 16,
            totalTargetFindings: 14,
            newCount: 2,
            resolvedCount: 4,
            persistentCount: 12,
            changedCount: 0,
            reappearedCount: 0,
            scoreDeltaA: 5,
            scoreDeltaAA: 4,
            scoreDeltaAAA: 0,
          },
          findings: [],
        }),
      });
    } else if (url.includes('/sites')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sites: [
            {
              id: 'site-1',
              domain: 'example.gov.sa',
              createdAt: '2026-11-01T00:00:00Z',
              lastScan: {
                scanId: 'scan_completed_001',
                completedAt: '2026-12-01T10:05:00Z',
                totalPages: 12,
                aFailures: 5,
                aaFailures: 3,
              },
              totalScans: 2,
              issueSummary: { total: 14, critical: 4, important: 6 },
            },
          ],
          total: 1,
        }),
      });
    } else if (url.includes('/findings')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          findings: [
            {
              id: 'f-1',
              occurrenceId: 'occ-001',
              ruleId: 'color-contrast',
              wcagId: '1.4.3',
              level: 'AA',
              severity: 'critical',
              status: 'fail',
              confidence: 'high',
              message: 'Insufficient text contrast',
              site: 'example.gov.sa',
              scanId: 'scan_completed_001',
              pageUrl: 'https://example.gov.sa/',
            },
            {
              id: 'f-2',
              occurrenceId: 'occ-002',
              ruleId: 'link-in-text-block',
              wcagId: '2.4.4',
              level: 'A',
              severity: 'moderate',
              status: 'needs_review',
              confidence: 'medium',
              message: 'Generic link text',
              site: 'example.gov.sa',
              scanId: 'scan_completed_001',
              pageUrl: 'https://example.gov.sa/about',
            },
          ],
          total: 2,
        }),
      });
    } else if (url.includes('/assistive-maps')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          maps: [
            {
              id: 'map-1',
              siteId: 'site-1',
              domain: 'example.gov.sa',
              canonicalUrl: 'https://example.gov.sa/',
              generatedAt: '2026-12-01T10:05:00Z',
              confidenceSummary: { high: 10, medium: 2, low: 0 },
              pageVersionId: 'pv-1',
            },
          ],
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

  await page.addInitScript((selectedLang: string) => {
    localStorage.setItem('raawix_token', 'mission-13-1-test-token');
    localStorage.setItem('raawix_lang', selectedLang);
    localStorage.setItem('i18nextLng', selectedLang);
  }, lang);
}

test.describe('Mission 13.1 — Dashboard Foundation Functional & Responsive Verification', () => {
  test('Shell workflow: collapsible sidebar persists, mobile drawer works, and 6 viewports have 0 horizontal overflow in EN & AR', async ({ page }) => {
    await setupMockApiAndAuth(page, 'en');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${serverPort}/`, { waitUntil: 'networkidle' });

    await expect(page.getByText('Invalid Date')).toHaveCount(0);
    await expect(page.getByText('Start time unavailable')).toBeVisible();
    await page.screenshot({ path: join(evidenceDir, 'sidebar-desktop-expanded-en.png'), fullPage: false });
    await page.screenshot({ path: join(evidenceDir, 'overview-en-1440.png'), fullPage: false });

    // Collapse sidebar and verify persistence + tooltip
    const collapseBtn = page.getByRole('button', { name: /collapse sidebar/i });
    await collapseBtn.click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('raawix_sidebar_collapsed'))).toBe('true');

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: /expand sidebar/i })).toBeVisible();
    await page.locator('aside').getByRole('link', { name: 'Websites' }).hover();
    await page.screenshot({ path: join(evidenceDir, 'sidebar-desktop-collapsed-en.png'), fullPage: false });

    // Expand back
    await page.getByRole('button', { name: /expand sidebar/i }).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('raawix_sidebar_collapsed'))).toBe('false');

    // Check all 6 viewports in EN
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 1280, height: 800 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `EN horizontal overflow at ${vp.width}px`).toBe(false);
    }

    // Open mobile drawer at 390px in EN (must open from LEFT: x === 0)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: /open navigation menu/i }).click();
    const mobileDialog = page.getByRole('dialog', { name: /open navigation menu/i });
    await expect(mobileDialog).toBeVisible();
    const enBox = await mobileDialog.locator('aside').boundingBox();
    expect(enBox?.x).toBeLessThan(10);
    await page.screenshot({ path: join(evidenceDir, 'sidebar-mobile-drawer-en.png'), fullPage: false });
    await page.screenshot({ path: join(evidenceDir, 'mobile-drawer-390.png'), fullPage: false });
    await page.keyboard.press('Escape');
    await expect(mobileDialog).toBeHidden();

    // Switch to Arabic RTL: desktop expanded, desktop collapsed, and mobile drawer (must open from RIGHT)
    await setupMockApiAndAuth(page, 'ar');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${serverPort}/`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('Invalid Date')).toHaveCount(0);
    await expect(page.getByText('وقت البدء غير متاح')).toBeVisible();
    await page.screenshot({ path: join(evidenceDir, 'sidebar-desktop-expanded-ar.png'), fullPage: false });
    await page.screenshot({ path: join(evidenceDir, 'overview-ar-1440.png'), fullPage: false });

    const arOverflow1440 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(arOverflow1440).toBe(false);

    // Collapse Arabic sidebar
    await page.locator('aside button').first().click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('raawix_sidebar_collapsed'))).toBe('true');
    await page.screenshot({ path: join(evidenceDir, 'sidebar-desktop-collapsed-ar.png'), fullPage: false });
    await page.locator('aside button').first().click();

    // Arabic mobile drawer at 390px (must open from RIGHT: x + width >= 385 && x > 50)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button').first().click();
    const arDrawer = page.locator('[role="dialog"] aside');
    await expect(arDrawer).toBeVisible();
    const arBox = await arDrawer.boundingBox();
    expect(arBox).not.toBeNull();
    expect(arBox!.x).toBeGreaterThan(50);
    expect(Math.round(arBox!.x + arBox!.width)).toBeGreaterThanOrEqual(385);
    await page.screenshot({ path: join(evidenceDir, 'sidebar-mobile-drawer-ar.png'), fullPage: false });
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 375, height: 812 });
    const arOverflow375 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(arOverflow375).toBe(false);
  });

  test('Website, Scanning, New Scan, Findings, and Reports Center workflows execute end-to-end with 0 Axe critical violations', async ({ page }) => {
    const exportRequests: Array<{ url: string; body?: any }> = [];
    await setupMockApiAndAuth(page, 'en', exportRequests);
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Website Portfolio -> Website Detail
    await page.goto(`http://127.0.0.1:${serverPort}/sites`, { waitUntil: 'networkidle' });
    await expect(page.getByText('example.gov.sa')).toBeVisible();
    await page.getByRole('button', { name: /details/i }).first().click();
    await expect(page).toHaveURL(/\/sites\/site-1/);
    await expect(page.getByRole('tab', { name: /scans/i })).toBeVisible();
    await page.screenshot({ path: join(evidenceDir, 'website-detail-1440.png'), fullPage: false });
    await page.getByRole('tab', { name: /scans/i }).click();
    await expect(page.getByText('scan_completed_001')).toBeVisible();

    // 2. All Scans + Tabs + New Scan
    await page.goto(`http://127.0.0.1:${serverPort}/scans`, { waitUntil: 'networkidle' });
    await expect(page.getByText('scan_completed_001')).toBeVisible();
    await page.getByRole('tab', { name: /completed/i }).click();
    await expect(page.getByText('scan_completed_001')).toBeVisible();
    await expect(page.getByText('scan_running_002')).toBeHidden();

    await page.goto(`http://127.0.0.1:${serverPort}/scans/new`, { waitUntil: 'networkidle' });
    await expect(page.locator('#wizard-seed-url')).toBeVisible();

    // 3. Findings deep-links (?level=critical)
    await page.goto(`http://127.0.0.1:${serverPort}/findings?level=critical`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Insufficient text contrast')).toBeVisible();

    // 4. Reports Center (Executive PDF, Technical PDF, Excel + EN/AR)
    await page.goto(`http://127.0.0.1:${serverPort}/reports`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: join(evidenceDir, 'reports-center-en-1440.png'), fullPage: false });

    const axeReports = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axeReports.violations.filter((v) => v.impact === 'critical')).toEqual([]);

    await page.getByRole('button', { name: /executive pdf/i }).first().click();
    await page.getByRole('button', { name: /technical pdf/i }).first().click();
    await page.getByRole('button', { name: /excel/i }).first().click();

    await expect.poll(() => exportRequests.length).toBeGreaterThanOrEqual(3);
    expect(exportRequests.some((r) => r.url.includes('/reports/export') && r.body?.profile === 'executive')).toBe(true);
    expect(exportRequests.some((r) => r.url.includes('/reports/export') && r.body?.profile === 'technical')).toBe(true);
    expect(exportRequests.some((r) => r.url.includes('/export/excel'))).toBe(true);

    // Arabic Reports Center screenshot
    await setupMockApiAndAuth(page, 'ar');
    await page.goto(`http://127.0.0.1:${serverPort}/reports`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.screenshot({ path: join(evidenceDir, 'reports-center-ar-1440.png'), fullPage: false });
  });
});
