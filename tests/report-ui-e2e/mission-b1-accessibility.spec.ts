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

async function mockApi(page: import('@playwright/test').Page) {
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
    if (path === '/api/scans') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ scans: [], total: 0 }),
      });
    }
    if (path === '/api/entities') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ entities: [] }),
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
              fullName: 'Test Visitor',
              email: 'visitor@example.com',
              websiteUrl: 'https://example.com',
              hostname: 'example.com',
              locale: 'ar',
              requestStatus: 'COMPLETED',
              pdfStatus: 'READY',
              excelStatus: 'READY',
              emailStatus: 'DELIVERED',
              createdAt: new Date().toISOString(),
            },
          ],
          total: 1,
        }),
      });
    }
    if (path === '/api/admin/public-assessments/req-1') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          request: {
            id: 'req-1',
            requestCode: 'BASIR-PUB-1',
            fullName: 'Test Visitor',
            email: 'visitor@example.com',
            websiteUrl: 'https://example.com',
            hostname: 'example.com',
            locale: 'ar',
            requestStatus: 'COMPLETED',
            pdfStatus: 'READY',
            excelStatus: 'READY',
            emailStatus: 'DELIVERED',
            createdAt: new Date().toISOString(),
            auditEvents: [],
          },
        }),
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
    if (path === '/api/analytics/enterprise') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kpis: {
            totalEntities: 1,
            totalProperties: 1,
            totalScans: 1,
            avgScoreAA: 85,
            criticalFindings: 0,
            publicAssessments: 0,
          },
          organizations: [],
          rankings: { highestPerforming: [], mostImproved: [], needsAttention: [] },
          trends: [],
          wcagBreakdown: [],
          severityBreakdown: [],
          topPatterns: [],
          externalActivity: { quickScans: 0, publicAssessments: 0, recentPublicRequests: [] },
          widgetStats: { totalEvents: 0, activeSites: 0, assistiveMapCount: 0, dailySeries: [] },
          operations: { activeUsers: 1, recentScans: [] },
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({}),
    });
  });
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    let filePath = join(DIST_DIR, relPath);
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

test('B1: Shell titles, ar-SA RTL, skip link, dropdown keyboard, modal focus trap, tabs, and forms', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    if (!localStorage.getItem('raawix_lang')) {
      localStorage.setItem('raawix_lang', 'en');
    }
  });
  await mockApi(page);

  await page.goto(`${baseUrl}/scans`, { waitUntil: 'networkidle' });
  await expect(page).toHaveTitle('On-the-fly Scans — Raawi X');

  // Skip link moves focus to #main-content
  await page.keyboard.press('Tab');
  const skipLink = page.locator('a[href="#main-content"]');
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();

  // Header user menu has full email accessible name and keyboard Escape restores focus
  const userMenuTrigger = page.getByRole('button', { name: 'admin@raawix.test' });
  await expect(userMenuTrigger).toBeVisible();
  await userMenuTrigger.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(userMenuTrigger).toBeFocused();

  // Tabs roving tabIndex & ArrowRight navigation on /scans
  const firstTab = page.getByRole('tab').first();
  const secondTab = page.getByRole('tab').nth(1);
  await firstTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(secondTab).toBeFocused();
  await expect(secondTab).toHaveAttribute('aria-selected', 'true');

  // Shared Modal on /public-assessments opens, moves focus inside, traps Tab, closes on Escape, restores focus
  await page.goto(`${baseUrl}/public-assessments`, { waitUntil: 'networkidle' });
  await expect(page).toHaveTitle('Public Assessment Requests — Raawi X');
  const viewModalBtn = page.locator('tbody button').first();
  await viewModalBtn.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await page.keyboard.press('Tab');
  const activeInDialog = await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"]');
    return !!(dlg && document.activeElement && dlg.contains(document.activeElement));
  });
  expect(activeInDialog).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(viewModalBtn).toBeFocused();

  // NewScanPage route title, fieldset, aria-expanded, and inline validation
  await page.goto(`${baseUrl}/scans/new`, { waitUntil: 'networkidle' });
  await expect(page).toHaveTitle('New On-the-fly Scan — Raawi X');
  const advToggle = page.locator('button[aria-controls="wizard-advanced-options"]');
  await expect(advToggle).toHaveAttribute('aria-expanded', 'false');
  await advToggle.click();
  await expect(advToggle).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#wizard-seed-url').fill('not-a-url');
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('#wizard-seed-url-error')).toHaveAttribute('role', 'alert');
  await expect(page.locator('#wizard-seed-url')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#wizard-seed-url')).toBeFocused();

  // Axe critical + serious (excluding pre-existing theme color-contrast tokens) check on /scans/new in EN
  const axeEn = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const severeEn = axeEn.violations.filter(
    (v) => v.impact === 'critical' || (v.impact === 'serious' && v.id !== 'color-contrast')
  );
  expect(severeEn).toEqual([]);

  // Regional ar-SA locale sets dir="rtl" and Arabic document title
  await page.evaluate(() => localStorage.setItem('raawix_lang', 'ar-SA'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page).toHaveTitle('فحص فوري جديد — راوي إكس');

  const axeAr = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const severeAr = axeAr.violations.filter(
    (v) => v.impact === 'critical' || (v.impact === 'serious' && v.id !== 'color-contrast')
  );
  expect(severeAr).toEqual([]);
});
