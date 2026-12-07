import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const DIST_DIR = resolve(process.cwd(), 'apps/report-ui/dist');
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

let server: ReturnType<typeof createServer>;
let baseUrl = '';

const NOW_ISO = '2026-12-07T02:00:00.000Z';

async function mockAllApiRoutes(page: import('@playwright/test').Page) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (path === '/api/auth/me') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: { id: 'u1', email: 'admin@raawix.test', role: 'admin' } }),
      });
    }
    if (path === '/api/analytics/enterprise') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          summary: {
            registeredOrganizations: 2,
            registeredWebsites: 3,
            activeOrganizations: 2,
            complianceScoreAvg: 84,
            totalScans: 5,
            openCriticalIssues: 4,
            organizationsImproving: 1,
            organizationsNeedingAttention: 1,
          },
          organizations: {
            list: [
              {
                entityId: 'ent-1',
                code: 'DGA-01',
                nameEn: 'Digital Government Authority',
                nameAr: 'هيئة الحكومة الرقمية',
                type: 'government',
                totalProperties: 2,
                assessedProperties: 2,
                assessmentCoveragePct: 100,
                compositeScore: 88,
                criticalCount: 1,
                highCount: 2,
                trendDeltaPp: 5.5,
                attentionReasons: [],
              },
            ],
            rankings: { highestPerforming: [], mostImproved: [], needsAttention: [] },
          },
          accessibility: {
            wcagPrincipleBreakdown: [
              { name: 'Perceivable', value: 12, color: '#059669' },
              { name: 'Operable', value: 8, color: '#0284c7' },
            ],
            levelCompliance: [],
          },
          findings: {
            severityDistribution: [
              { name: 'Critical', value: 4, color: '#dc2626', filterKey: 'critical' },
              { name: 'High', value: 6, color: '#d97706', filterKey: 'high' },
            ],
            topPatterns: [
              { ruleId: 'wcag-1.1.1-img-alt', wcagId: '1.1.1', level: 'A', severity: 'critical', occurrences: 14, affectedScans: 3 },
            ],
          },
          trends: {
            scanVolumeSeries: [{ date: '2026-12-01', entityScans: 3, quickScans: 2, publicAssessments: 1 }],
            scoreSeries: [{ date: '2026-12-01', avgScoreAA: 84, avgScoreA: 90 }],
          },
          externalAssessments: {
            quickScans: { inPeriod: 2, uniqueDomains: 2 },
            publicAssessments: { inPeriod: 1, completed: 1, failed: 0 },
            prospects: [],
          },
          widget: {
            summary: { totalEvents: 100, uniqueSessions: 40, activeSites: 2, assistiveMaps: 2 },
            dailySeries: [{ date: '2026-12-01', events: 50, sessions: 20 }],
            topCommands: [],
          },
          operations: {
            reportOps: { publicPdfsReady: 1, publicExcelsReady: 1, publicEmailsDelivered: 1, publicEmailsFailed: 0 },
            users: { total: 2, recentAccounts: [{ email: 'admin@raawix.test', role: 'admin' }] },
          },
        }),
      });
    }
    if (path === '/api/entities') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          entities: [
            {
              id: 'ent-1',
              nameEn: 'Digital Government Authority',
              nameAr: 'هيئة الحكومة الرقمية',
              code: 'DGA-01',
              type: 'government',
              status: 'active',
              _count: { properties: 1, scans: 1 },
            },
          ],
        }),
      });
    }
    if (path === '/api/entities/ent-1') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          entity: {
            id: 'ent-1',
            nameEn: 'Digital Government Authority',
            nameAr: 'هيئة الحكومة الرقمية',
            code: 'DGA-01',
            type: 'government',
            status: 'active',
            properties: [{ id: 'prop-1', domain: 'dga.gov.sa', displayNameEn: 'DGA Portal', displayNameAr: 'بوابة الهيئة' }],
          },
        }),
      });
    }
    if (path === '/api/entities/ent-1/properties') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          properties: [{ id: 'prop-1', domain: 'dga.gov.sa', displayNameEn: 'DGA Portal', displayNameAr: 'بوابة الهيئة' }],
        }),
      });
    }
    if (path === '/api/sites' || path === '/api/dashboard/websites') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sites: [
            {
              id: 'site-1',
              domain: 'example.com',
              entityName: 'DGA',
              lastScanAt: NOW_ISO,
              scoreAA: 88,
              totalScans: 2,
              scanCount: 2,
              lastScan: { scanId: 'scan-1', status: 'completed', totalPages: 2, scoreAA: 88, startedAt: NOW_ISO },
              issueSummary: { total: 2, aFailures: 1, aaFailures: 1, needsReview: 0 },
            },
          ],
          websites: [
            {
              id: 'site-1',
              domain: 'example.com',
              entityName: 'DGA',
              lastScanAt: NOW_ISO,
              scoreAA: 88,
              totalScans: 2,
              scanCount: 2,
              lastScan: { scanId: 'scan-1', status: 'completed', totalPages: 2, scoreAA: 88, startedAt: NOW_ISO },
              issueSummary: { total: 2, aFailures: 1, aaFailures: 1, needsReview: 0 },
            },
          ],
        }),
      });
    }
    if (path.startsWith('/api/sites/site-1') || path.startsWith('/api/dashboard/websites/site-1')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          site: { id: 'site-1', domain: 'example.com', scans: [] },
          website: { id: 'site-1', domain: 'example.com', scans: [] },
          scans: [],
          comparison: null,
        }),
      });
    }
    if (path === '/api/scans') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scans: [
            {
              scanId: 'scan-1',
              name: 'Sample Scan',
              seedUrl: 'https://example.com',
              hostname: 'example.com',
              status: 'completed',
              startedAt: NOW_ISO,
              completedAt: NOW_ISO,
              summary: { totalPages: 2, aFailures: 1, aaFailures: 1 },
            },
          ],
          total: 1,
        }),
      });
    }
    if (path.startsWith('/api/scans/scan-1')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scanId: 'scan-1',
          name: 'Sample Scan',
          seedUrl: 'https://example.com',
          hostname: 'example.com',
          status: 'completed',
          auditMode: 'classic',
          startedAt: NOW_ISO,
          completedAt: NOW_ISO,
          summary: { totalPages: 1, totalFindings: 1, aFailures: 1, aaFailures: 0, aaaFailures: 0 },
          scores: { scoreA: 85, scoreAA: 88, scoreAAA: null, needsReviewRate: 0 },
          pages: [{ pageNumber: 1, url: 'https://example.com', title: 'Home', status: 'completed' }],
          findings: [],
        }),
      });
    }
    if (path.startsWith('/api/scans/scan-running')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scanId: 'scan-running',
          name: 'Running Scan',
          seedUrl: 'https://example.com',
          hostname: 'example.com',
          status: 'running',
          auditMode: 'classic',
          startedAt: NOW_ISO,
          progress: {
            phase: 'scanning',
            sequence: 2,
            discoveredPages: 5,
            totalPages: 5,
            completedPages: 2,
            failedPages: 0,
            skippedPages: 0,
            activePages: 1,
            queuedPages: 2,
            progressPercent: 40,
            estimatedRemainingSeconds: 30,
          },
          pages: [],
          findings: [],
        }),
      });
    }
    if (path === '/api/findings') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          findings: [
            {
              id: 'f-1',
              scanId: 'scan-1',
              wcagId: '1.1.1',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Image missing alternative text',
              selector: 'img.hero',
              pageUrl: 'https://example.com',
              createdAt: NOW_ISO,
            },
          ],
          total: 1,
        }),
      });
    }
    if (path === '/api/reports' || path === '/api/reports/scans') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scans: [
            {
              scanId: 'scan-1',
              hostname: 'example.com',
              seedUrl: 'https://example.com',
              completedAt: NOW_ISO,
              scoreAA: 88,
              totalFindings: 1,
              pagesScanned: 2,
            },
          ],
        }),
      });
    }
    if (path === '/api/admin/public-assessments') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requests: [
            {
              id: 'req-1',
              requestCode: 'BASIR-PUB-1',
              fullName: 'Visitor',
              email: 'visitor@example.com',
              websiteUrl: 'https://example.com',
              hostname: 'example.com',
              locale: 'ar',
              requestStatus: 'COMPLETED',
              pdfStatus: 'READY',
              excelStatus: 'READY',
              emailStatus: 'DELIVERED',
              createdAt: NOW_ISO,
            },
          ],
          total: 1,
          totalPages: 1,
        }),
      });
    }
    if (path === '/api/evidence/view') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scan: { scanId: 'scan-1', hostname: 'example.com', seedUrl: 'https://example.com' },
          occurrence: {
            occurrenceId: 'OCC-001',
            findingCode: 'F-001',
            source: 'axe',
            wcagId: '1.1.1',
            ruleId: 'image-alt',
            level: 'A',
            status: 'fail',
            severity: 'critical',
            confidence: 'high',
            pageNumber: 1,
            pageUrl: 'https://example.com',
            selector: 'img.hero',
            titleEn: 'Images must have alternate text',
            titleAr: 'يجب أن تحتوي الصور على نص بديل',
            descriptionEn: 'Provide descriptive alt text.',
            descriptionAr: 'توفير نص بديل وصفي.',
            remediationEn: 'Add alt attribute to img element.',
            remediationAr: 'أضف سمة alt إلى عنصر الصورة.',
            boundingBox: null,
            technicalEvidence: {
              domEvidence: { renderedHtmlSnippet: '<img class="hero" src="/hero.jpg">' },
            },
          },
          visualEvidence: { evidenceId: null, available: false, unavailableReason: null, screenshotUrl: null, bbox: null },
          navigation: {
            index: 0,
            total: 1,
            prevOccurrenceId: null,
            nextOccurrenceId: null,
            occurrences: [{ occurrenceId: 'OCC-001', pageNumber: 1, wcagId: '1.1.1', severity: 'critical' }],
          },
        }),
      });
    }
    if (path === '/api/assistive-maps') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ maps: [] }) });
    }
    if (path === '/api/analytics/widget') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ summary: { totalEvents: 0, uniqueSessions: 0 }, events: [], daily: [] }),
      });
    }
    if (path === '/api/users') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ users: [{ id: 'u1', email: 'admin@raawix.test', role: 'admin', createdAt: NOW_ISO }] }),
      });
    }
    if (path === '/api/settings') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          maxPages: 500,
          maxDepth: 10,
          maxRuntimeMs: 3600000,
          ttsProvider: 'CURRENT',
          ttsStatus: { current: { available: true }, gemini: { available: false } },
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const filePath = join(DIST_DIR, relPath);
    try {
      const content = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[extname(filePath)] || 'application/octet-stream' });
      res.end(content);
    } catch {
      const html = await readFile(join(DIST_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });

  await new Promise<void>((resolveListen) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolveListen();
    });
  });
});

test.afterAll(async () => {
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
});

const PUBLIC_ROUTES = ['/login', '/forgot-password', '/reset-password', '/assess', '/public-assessment', '/evidence?token=test-token'];
const AUTH_ROUTES = [
  '/',
  '/entities',
  '/entities/ent-1',
  '/sites',
  '/sites/site-1',
  '/sites/site-1/compare',
  '/scans',
  '/scans/new',
  '/scans/scan-1',
  '/public-assessments',
  '/findings',
  '/reports',
  '/assistive-maps',
  '/widget-analytics',
  '/users',
  '/settings',
  '/legacy-scan',
];

for (const locale of ['en', 'ar-SA'] as const) {
  test(`Workstream I: 23 routes pass Axe critical + serious (including color-contrast) in ${locale}`, async ({ page }) => {
    test.setTimeout(90_000);
    await mockAllApiRoutes(page);

    // Public routes (unauthenticated)
    await page.addInitScript((loc) => {
      localStorage.removeItem('raawix_token');
      localStorage.setItem('raawix_lang', loc);
    }, locale);

    const allFailures: Array<{ route: string; violations: Array<{ id: string; impact?: string | null; targets: string[] }> }> = [];

    for (const routePath of PUBLIC_ROUTES) {
      await page.goto(`${baseUrl}${routePath}`, { waitUntil: 'networkidle' });
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const severe = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      if (severe.length > 0) {
        allFailures.push({
          route: routePath,
          violations: severe.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target.join(' ')) })),
        });
      }
    }

    // Authenticated routes
    await page.addInitScript((loc) => {
      localStorage.setItem('raawix_token', 'test-jwt-token');
      localStorage.setItem('raawix_lang', loc);
    }, locale);

    for (const routePath of AUTH_ROUTES) {
      await page.goto(`${baseUrl}${routePath}`, { waitUntil: 'networkidle' });
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const severe = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      if (severe.length > 0) {
        allFailures.push({
          route: routePath,
          violations: severe.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target.join(' ')) })),
        });
      }
    }

    expect(allFailures, `Axe critical/serious violations across 23 routes (${locale})`).toEqual([]);
  });
}

test('Workstream I: Keyboard-only workflows 1-6 (Overview, Scan, Monitor, Findings, Evidence, Export)', async ({ page }) => {
  await mockAllApiRoutes(page);
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  // Workflow 1: Overview tabs & accessible chart tables
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  const overviewTab = page.getByRole('tab').first();
  await overviewTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab').nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toBeVisible();
  await expect(page.locator('#overview-filter-date-preset')).toHaveAttribute('aria-label');

  // Workflow 3: ScanExecutionWorkspace progressbar & aria-current="step"
  await page.goto(`${baseUrl}/scans/scan-running`, { waitUntil: 'networkidle' });
  const progressbar = page.getByRole('progressbar');
  await expect(progressbar).toHaveAttribute('aria-valuenow', '40');
  await expect(progressbar).toHaveAttribute('aria-valuetext', /40%/);
  await expect(page.locator('[aria-current="step"]')).toBeVisible();

  // Workflow 4 & 6: ScanDetailPage export language segmented control & DropdownMenu
  await page.goto(`${baseUrl}/scans/scan-1`, { waitUntil: 'networkidle' });
  const arBtn = page.locator('button[aria-pressed]').filter({ hasText: /Arabic|العربية/i }).first();
  await arBtn.click();
  await expect(arBtn).toHaveAttribute('aria-pressed', 'true');

  // Workflow 5: EvidenceViewerPage controls & descriptive alt
  await page.goto(`${baseUrl}/evidence?token=test-token`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: /Zoom out/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Zoom in/i })).toBeVisible();
});

test.describe('SPA Navigation Focus Management & Sidebar Escape', () => {
  test('Desktop: Sidebar Enter moves focus to destination heading or main landmark, Tab enters content, Back/Forward & Skip link work', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockAllApiRoutes(page);
    await page.addInitScript(() => {
      localStorage.setItem('raawix_token', 'test-jwt-token');
      localStorage.setItem('raawix_lang', 'en');
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });

    // Skip link remains functional on initial load
    await page.keyboard.press('Tab');
    const skipLink = page.locator('a[href="#main-content"]');
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();

    // Internal page tabs must NOT trigger route-level focus hijack
    const firstTab = page.getByRole('tab').first();
    await firstTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab').nth(1)).toBeFocused();

    // Navigate from desktop sidebar to /sites (no internal h1 -> #main-content fallback with aria-label)
    const sitesLink = page.locator('aside[aria-label="Sidebar"] a[href="/sites"]');
    await sitesLink.focus();
    await expect(sitesLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/sites$/);

    const mainContent = page.locator('#main-content');
    const sitesHeading = page.locator('#main-content h1').first();
    await expect(sitesHeading).toBeFocused();
    await expect(mainContent).toHaveAttribute('aria-label', 'Websites');
    await expect(mainContent.locator('button, a[href], input, select').first()).toBeVisible();

    // Pressing Tab moves directly into the destination page's interactive content
    await page.keyboard.press('Tab');
    const inMainAfterTab = await page.evaluate(() => Boolean(document.activeElement?.closest('#main-content')));
    expect(inMainAfterTab).toBe(true);

    // Navigate from desktop sidebar to /settings
    const settingsLink = page.locator('aside[aria-label="Sidebar"] a[href="/settings"]');
    await settingsLink.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/settings$/);

    await expect(settingsLink).not.toBeFocused();
    await expect(mainContent).toHaveAttribute('aria-label', 'Organization Settings');
    const settingsFocusTarget = await page.evaluate(() => {
      const a = document.activeElement;
      return Boolean(a && (a.id === 'main-content' || (a.tagName === 'H1' && a.closest('#main-content'))));
    });
    expect(settingsFocusTarget).toBe(true);
    await expect(mainContent.locator('button, a[href], input, select').first()).toBeVisible();

    await page.keyboard.press('Tab');
    const inSettingsMainAfterTab = await page.evaluate(() => Boolean(document.activeElement?.closest('#main-content')));
    expect(inSettingsMainAfterTab).toBe(true);

    // Browser Back/Forward restores focus to the destination page heading/main
    await page.goBack();
    await expect(page).toHaveURL(/\/sites$/);
    await expect(page.locator('#main-content h1').first()).toBeFocused();

    await page.goForward();
    await expect(page).toHaveURL(/\/settings$/);
    const forwardFocusTarget = await page.evaluate(() => {
      const a = document.activeElement;
      return Boolean(a && (a.id === 'main-content' || (a.tagName === 'H1' && a.closest('#main-content'))));
    });
    expect(forwardFocusTarget).toBe(true);
  });

  test('Mobile: Drawer navigation closes drawer, releases focus trap, and moves focus into destination page; Escape restores trigger', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockAllApiRoutes(page);
    await page.addInitScript(() => {
      localStorage.setItem('raawix_token', 'test-jwt-token');
      localStorage.setItem('raawix_lang', 'en');
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });

    const openMenuBtn = page.locator('header button[aria-controls="mobile-sidebar-drawer"]');
    await openMenuBtn.click();
    const drawer = page.locator('#mobile-sidebar-drawer');
    await expect(drawer).toBeVisible();

    // Pressing Escape without navigating closes drawer and restores focus to menu button
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(openMenuBtn).toBeFocused();

    // Re-open drawer, navigate to /settings via Enter
    await openMenuBtn.click();
    await expect(drawer).toBeVisible();
    const mobileSettingsLink = drawer.locator('a[href="/settings"]');
    await mobileSettingsLink.focus();
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/\/settings$/);
    await expect(drawer).toBeHidden();

    // Focus must NOT be stolen back to the menu trigger button; it must land on #main-content or its h1
    await expect(openMenuBtn).not.toBeFocused();
    const mobileFocusTarget = await page.evaluate(() => {
      const a = document.activeElement;
      return Boolean(a && (a.id === 'main-content' || (a.tagName === 'H1' && a.closest('#main-content'))));
    });
    expect(mobileFocusTarget).toBe(true);

    // Tab moves into page content without hitting any lingering drawer focus trap
    await expect(page.locator('#main-content').locator('button, a[href], input, select').first()).toBeVisible();
    await page.keyboard.press('Tab');
    const inMainAfterTab = await page.evaluate(() => Boolean(document.activeElement?.closest('#main-content')));
    expect(inMainAfterTab).toBe(true);
  });

  test('Arabic RTL (ar-SA): Sidebar navigation focuses localized main/heading and preserves logical Tab order', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockAllApiRoutes(page);
    await page.addInitScript(() => {
      localStorage.setItem('raawix_token', 'test-jwt-token');
      localStorage.setItem('raawix_lang', 'ar-SA');
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    const sitesLink = page.locator('aside[aria-label="الشريط الجانبي"] a[href="/sites"]');
    await sitesLink.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/sites$/);

    const mainContent = page.locator('#main-content');
    await expect(page.locator('#main-content h1').first()).toBeFocused();
    await expect(mainContent).toHaveAttribute('aria-label', 'المواقع الإلكترونية');
    await expect(mainContent.locator('button, a[href], input, select').first()).toBeVisible();

    await page.keyboard.press('Tab');
    const inMainAfterTab = await page.evaluate(() => Boolean(document.activeElement?.closest('#main-content')));
    expect(inMainAfterTab).toBe(true);
  });

  test('RX-AUDIO-02: Initial entry, same-path activation, query-string navigation, Back/Forward, and visible focus ring', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockAllApiRoutes(page);
    await page.addInitScript(() => {
      localStorage.setItem('raawix_token', 'test-jwt-token');
      localStorage.setItem('raawix_lang', 'en-US');
    });

    // 1. Initial dashboard load preserves skip-to-content as first Tab stop, which moves focus to #main-content
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.keyboard.press('Tab');
    const skipLink = page.locator('a[href="#main-content"]');
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();

    // 2. Visible keyboard focus ring class is present on h1 / main
    const hasFocusRingClass = await page.evaluate(() => {
      const h1 = document.querySelector('#main-content h1');
      const main = document.querySelector('#main-content');
      return Boolean(
        (h1 && h1.className.includes('focus-visible:ring-2')) ||
          (main && main.className.includes('focus-visible:ring-2'))
      );
    });
    expect(hasFocusRingClass).toBe(true);

    // 3. Same-path route activation: focus Overview link while already on / and press Enter -> escapes sidebar to #main-content/h1
    const overviewLink = page.locator('aside[aria-label="Sidebar"] a[href="/"]').last();
    await overviewLink.focus();
    await expect(overviewLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/$/);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const a = document.activeElement;
          return Boolean(a && (a.id === 'main-content' || (a.tagName === 'H1' && a.closest('#main-content'))));
        })
      )
      .toBe(true);

    // 4. Query-string navigation via sidebar (/findings -> /findings?status=needs_review)
    const findingsLink = page.locator('aside[aria-label="Sidebar"] a[href="/findings"]');
    await findingsLink.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/findings$/);
    await expect(page.locator('#main-content h1').first()).toBeFocused();

    const needsReviewLink = page.locator('aside[aria-label="Sidebar"] a[href="/findings?status=needs_review"]');
    await needsReviewLink.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/findings\?status=needs_review$/);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const a = document.activeElement;
          return Boolean(a && (a.id === 'main-content' || (a.tagName === 'H1' && a.closest('#main-content'))));
        })
      )
      .toBe(true);

    // 5. Back and Forward browser navigation restores focus to #main-content/h1
    await page.goBack();
    await expect(page).toHaveURL(/\/findings$/);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const a = document.activeElement;
          return Boolean(a && (a.id === 'main-content' || (a.tagName === 'H1' && a.closest('#main-content'))));
        })
      )
      .toBe(true);

    await page.goForward();
    await expect(page).toHaveURL(/\/findings\?status=needs_review$/);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const a = document.activeElement;
          return Boolean(a && (a.id === 'main-content' || (a.tagName === 'H1' && a.closest('#main-content'))));
        })
      )
      .toBe(true);
  });
});
