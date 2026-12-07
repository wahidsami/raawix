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

test('C1: Spoken feedback settings persist per user, arrow keys on language select do not auto-switch, and Axe passes in EN & ar-SA', async ({ page }) => {
  let savedPrefs = {
    spokenFeedback: {
      enabled: false,
      events: { start: true, progress: true, complete: true, errors: true, export: true },
      progressIntervalMinutes: 5,
      detail: 'detailed',
      language: 'auto',
      rate: 1.0,
    },
  };

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/auth/me') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'u1', email: 'admin@raawix.test', role: 'admin' } }) });
    }
    if (path === '/api/auth/me/preferences') {
      if (route.request().method() === 'PUT') {
        savedPrefs = route.request().postDataJSON();
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(savedPrefs) });
    }
    if (path === '/api/settings') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          maxPages: 200,
          maxDepth: 10,
          maxRuntimeMs: 600000,
          ttsProvider: 'CURRENT',
          ttsStatus: { activeProvider: 'CURRENT', geminiConfigured: false, status: 'not_configured', model: 'gemini-3.8-flash-lite-tts', voice: 'Kore', lastError: null },
        }),
      });
    }
    if (path === '/api/scans') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ scans: [], total: 0, limit: 25, offset: 0 }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });

  // Workstream I check: ArrowDown on #settings-language must NOT immediately change <html dir="rtl">
  const langSelect = page.locator('#settings-language');
  await langSelect.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

  // Enable agreed spoken feedback profile
  const toggleSwitch = page.locator('#spoken-feedback-enabled');
  await expect(toggleSwitch).toHaveAttribute('aria-checked', 'false');
  await toggleSwitch.click();
  await expect(toggleSwitch).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('button', { name: /Save spoken feedback preferences/i }).click();
  await expect(page.getByText(/Spoken feedback preferences saved/i)).toBeVisible();
  expect(savedPrefs.spokenFeedback.enabled).toBe(true);

  // Header mute button appears when enabled and toggles aria-pressed
  const muteBtn = page.locator('header button[aria-label*="spoken operational feedback" i]');
  await expect(muteBtn).toBeVisible();
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');
  await muteBtn.click();
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');

  // Reload and confirm persisted enabled state
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#spoken-feedback-enabled')).toHaveAttribute('aria-checked', 'true');

  // Axe WCAG AA check in EN
  const enAxe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(enAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);

  // Switch to Arabic via Header LanguageSwitcher and run Axe WCAG AA check in Arabic RTL
  const arSwitchBtn = page.getByRole('button', { name: /العربية/ });
  await arSwitchBtn.click();
  await expect(arSwitchBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.waitForTimeout(250);
  const arAxe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(arAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
});

test('C1: Single centralized EventSource survives route navigation without duplicate subscriptions', async ({ page }) => {
  let sseRequests = 0;

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/auth/me') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'u1', email: 'admin@raawix.test', role: 'admin' } }) });
    }
    if (path === '/api/auth/me/preferences') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          spokenFeedback: {
            enabled: true,
            events: { start: true, progress: true, complete: true, errors: true, export: true },
            progressIntervalMinutes: 5,
            detail: 'detailed',
            language: 'auto',
            rate: 1.0,
          },
        }),
      });
    }
    if (path === '/api/scans') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scans: [{ scanId: 'scan-live-1', seedUrl: 'https://example.com', hostname: 'example.com', status: 'running', startedAt: '2026-12-07T03:00:00.000Z', summary: { totalPages: 1, aFailures: 0, aaFailures: 0 } }],
          total: 1,
          limit: 25,
          offset: 0,
        }),
      });
    }
    if (path === '/api/scans/scan-live-1/events') {
      sseRequests++;
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
        body: 'data: {"type":"connected","scanId":"scan-live-1","timestamp":"2026-12-07T03:00:00.000Z"}\n\n',
      });
    }
    if (path === '/api/scans/scan-live-1/detail') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ scanId: 'scan-live-1', seedUrl: 'https://example.com', hostname: 'example.com', status: 'running', startedAt: '2026-12-07T03:00:00.000Z', pages: [], summary: { totalPages: 0, aFailures: 0, aaFailures: 0 } }),
      });
    }
    if (path === '/api/analytics/enterprise') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ summary: {}, organizations: { list: [] }, attentionQueue: [], trends: { compliance: [], findingsSeverity: [], scanActivity: [] }, topViolatedWcag: [] }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await expect.poll(() => sseRequests).toBe(1);

  // SPA navigate to /scans — centralized provider must NOT open a second EventSource
  await page.locator('aside[aria-label="Sidebar"] a[href="/scans"]').click();
  await expect(page).toHaveURL(/\/scans$/);
  await page.waitForTimeout(300);
  expect(sseRequests).toBe(1);
});
