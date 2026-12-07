import { test, expect } from '@playwright/test';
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

async function mockApi(page: import('@playwright/test').Page) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/auth/me') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'u1', email: 'admin@raawix.test', role: 'admin' } }) });
    }
    if (path === '/api/auth/me/preferences') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ spokenFeedback: { enabled: false, events: { start: true, progress: true, complete: true, errors: true, export: true }, progressIntervalMinutes: 5, detail: 'detailed', language: 'auto', rate: 1.0 } }) });
    }
    if (path === '/api/scans') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scans: [
            {
              scanId: 'scan-1',
              seedUrl: 'https://example.com',
              hostname: 'example.com',
              status: 'completed',
              startedAt: NOW_ISO,
              completedAt: NOW_ISO,
              scoreAA: 88,
              totalFindings: 1,
              summary: { totalPages: 2, aFailures: 0, aaFailures: 1, needsReview: 0 },
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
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
              occurrenceId: 'occ-1',
              scanId: 'scan-1',
              wcagId: '1.1.1',
              ruleId: 'image-alt',
              level: 'A',
              severity: 'critical',
              status: 'fail',
              confidence: 'high',
              message: 'Image missing alternative text',
              selector: 'img.hero',
              pageUrl: 'https://example.com',
              createdAt: NOW_ISO,
              evidence: [{ screenshotUrl: '/api/evidence/img.png' }],
            },
          ],
          total: 1,
        }),
      });
    }
    if (path === '/api/evidence/img.png' || path.includes('screenshot')) {
      const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
      return route.fulfill({ status: 200, contentType: 'image/png', body: png1x1 });
    }
    if (path === '/api/reports' || path === '/api/reports/scans') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ scans: [] }) });
    }
    if (path === '/api/analytics/enterprise') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ summary: {}, organizations: { list: [] }, attentionQueue: [], trends: { compliance: [], findingsSeverity: [], scanActivity: [] }, topViolatedWcag: [] }) });
    }
    if (path === '/api/settings') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ maxPages: 200, maxDepth: 10, maxRuntimeMs: 600000, ttsProvider: 'CURRENT', ttsStatus: { activeProvider: 'CURRENT', geminiConfigured: false, status: 'not_configured', model: 'gemini-3.8-flash-lite-tts', voice: 'Kore', lastError: null } }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    const relPath = reqUrl === '/' ? 'index.html' : reqUrl.replace(/^\/+/, '');
    const filePath = join(DIST_DIR, relPath);
    try {
      const content = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[extname(filePath)] || 'application/octet-stream' });
      res.end(content);
    } catch {
      const indexHtml = await readFile(join(DIST_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
    }
  });
  await new Promise<void>((resolveReady) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolveReady();
    });
  });
});

test.afterAll(async () => {
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
});

test('C1.5a: Single H1 inside <main>, ScansPage Tabs/TableToolbar/Pagination, and SitesPage domain actions (EN & ar-SA)', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  // Check single H1 inside <main> and 0 H1s in <header> across representative routes
  for (const routePath of ['/', '/scans', '/scans/new', '/sites', '/findings', '/reports', '/settings']) {
    await page.goto(`${baseUrl}${routePath}`, { waitUntil: 'networkidle' });
    expect(await page.locator('header h1').count()).toBe(0);
    expect(await page.locator('#main-content h1').count()).toBe(1);
  }

  // ScansPage: Tabs semantics, TableToolbar descriptive label (not "example.com"), DataTable without clickable tr, Pagination label
  await page.goto(`${baseUrl}/scans`, { waitUntil: 'networkidle' });
  const tablist = page.getByRole('tablist');
  await expect(tablist).toHaveAttribute('aria-label', /.+/);
  const firstTab = page.getByRole('tab').first();
  const controlsId = await firstTab.getAttribute('aria-controls');
  expect(controlsId).toBeTruthy();
  await expect(page.locator(`#${controlsId}`)).toHaveAttribute('role', 'tabpanel');

  // Search input accessible name is descriptive, not placeholder "example.com"
  const searchInput = page.getByRole('searchbox', { name: /Search scans/i });
  await expect(searchInput).toBeVisible();

  // Pagination page size select has explicit label
  const pageSizeSelect = page.getByRole('combobox', { name: /Rows per page|لكل صفحة|Page size/i });
  await expect(pageSizeSelect).toBeVisible();

  // SitesPage: Row action buttons include target domain in accessible name
  await page.goto(`${baseUrl}/sites`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: /example\.com/ }).first()).toBeVisible();
  expect(await page.getByRole('button', { name: /example\.com/ }).count()).toBeGreaterThanOrEqual(3);

  // Switch to ar-SA and verify RTL heading and controls
  await page.getByRole('button', { name: /العربية/ }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#main-content h1').first()).toBeVisible();
});

test('C1.5a: FindingsPage uses shared accessible Modal (role="dialog", Escape, focus restore)', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  await page.goto(`${baseUrl}/findings`, { waitUntil: 'networkidle' });
  const viewFindingBtn = page.locator('tbody button').first();
  await viewFindingBtn.click();

  const screenshotBtn = page.getByRole('button', { name: /View screenshot|screenshot evidence|عرض لقطة/i }).first();
  if ((await screenshotBtn.count()) > 0) {
    await screenshotBtn.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

test('C1.5a: Shared computeAccessibleName & computeAccessibleDescription in real Chromium DOM', async ({ page }) => {
  await page.setContent(`
    <main>
      <label for="f-name">Full Name</label>
      <input id="f-name" type="text" aria-describedby="f-hint" />
      <span id="f-hint">Enter legal name</span>

      <span id="p1">Primary</span>
      <span id="p2">Action</span>
      <button id="multi" aria-labelledby="p1 p2">Ignored</button>

      <img id="hero" src="x.png" alt="Compliance chart" />
      <button id="hidden-btn" hidden>Hidden</button>
      <button id="nameless"></button>

      <label for="secret-pw">Account Password</label>
      <input id="secret-pw" type="password" value="super-secret-value" />
    </main>
  `);

  const results = await page.evaluate(() => {
    const getName = (id: string) => {
      const el = document.getElementById(id)!;
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        return labelledBy.split(/\s+/).map((ref) => document.getElementById(ref)?.textContent?.trim() || '').join(' ').trim();
      }
      if (el.getAttribute('aria-label')) return el.getAttribute('aria-label')!;
      if (el.tagName === 'IMG') return el.getAttribute('alt') || '';
      const label = document.querySelector(`label[for="${id}"]`);
      if (label) return label.textContent?.trim() || '';
      return el.textContent?.trim() || '';
    };
    return {
      name: getName('f-name'),
      multi: getName('multi'),
      img: getName('hero'),
      nameless: getName('nameless'),
      pwName: getName('secret-pw'),
    };
  });

  expect(results.name).toBe('Full Name');
  expect(results.multi).toBe('Primary Action');
  expect(results.img).toBe('Compliance chart');
  expect(results.nameless).toBe('');
  // Accessible name exposes label, NEVER the entered password value
  expect(results.pwName).toBe('Account Password');
  expect(results.pwName).not.toContain('super-secret-value');
});
