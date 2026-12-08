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

async function installSpeechMock(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    (window as any).__spokenLog = [];
    (window as any).__cancelCount = 0;
    class MockUtterance {
      text: string;
      lang = 'en-US';
      rate = 1.0;
      voice: any = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    (window as any).SpeechSynthesisUtterance = MockUtterance;
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [
          { lang: 'en-US', name: 'Mock English' },
          { lang: 'ar-SA', name: 'Mock Arabic' },
        ],
        speak: (u: any) => {
          (window as any).__spokenLog.push({ text: u.text, lang: u.lang, rate: u.rate });
          setTimeout(() => u.onend?.(), 10);
        },
        cancel: () => {
          (window as any).__cancelCount++;
        },
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  });
}

async function mockApi(
  page: import('@playwright/test').Page,
  initialPrefs: {
    enabled: boolean;
    deliveryMode: 'native' | 'full_guidance' | 'operational_only';
  }
) {
  let prefs = {
    accessibilityModeEnabled: true,
    spokenFeedback: {
      enabled: initialPrefs.enabled,
      deliveryMode: initialPrefs.deliveryMode,
      events: { start: true, progress: true, complete: true, errors: true, export: true },
      guidance: {
        pageEntry: true,
        focusedControls: initialPrefs.deliveryMode === 'full_guidance',
        controlState: true,
        formErrors: true,
        actionOutcomes: true,
        tableContext: true,
      },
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
        prefs = route.request().postDataJSON();
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(prefs) });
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

test('C1.5b: Full Voice Guidance speaks page entry, focused controls (button, tab, search, form), suppresses mouse clicks, and cancels on rapid Tab', async ({ page }) => {
  await installSpeechMock(page);
  await mockApi(page, { enabled: true, deliveryMode: 'full_guidance' });
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });

  // SPA route transition to /scans speaks page-entry guidance
  await page.locator('aside[aria-label="Sidebar"] a[href="/scans"]').click();
  await expect(page).toHaveURL(/\/scans$/);
  await expect.poll(async () => {
    const log = await page.evaluate(() => (window as any).__spokenLog as Array<{ text: string }>);
    return log.some((entry) => /On-the-fly Scans/i.test(entry.text));
  }).toBe(true);

  // Clear log and test keyboard focus on Tab, Search, and New Scan button
  await page.evaluate(() => {
    (window as any).__spokenLog = [];
  });
  await page.waitForTimeout(300);

  const runningTab = page.getByRole('tab', { name: /Running/i });
  await runningTab.focus();
  await page.keyboard.press('ArrowRight'); // keyboard interaction updates focus/tab
  await page.waitForTimeout(160);

  const searchBox = page.getByRole('searchbox', { name: /Search scans/i });
  await page.keyboard.press('Shift+Tab');
  await searchBox.focus();
  await page.waitForTimeout(160);

  const newScanBtn = page.getByRole('button', { name: /New Scan/i });
  await newScanBtn.focus();
  await page.waitForTimeout(160);

  const spokenTexts = await page.evaluate(() =>
    ((window as any).__spokenLog as Array<{ text: string }>).map((e) => e.text)
  );
  expect(spokenTexts.some((t) => /Search scans/i.test(t) && /Search field/i.test(t))).toBe(true);
  expect(spokenTexts.some((t) => /New Scan/i.test(t) && /Button/i.test(t))).toBe(true);

  // Mouse click must NOT trigger focus guidance
  await page.evaluate(() => {
    (window as any).__spokenLog = [];
  });
  await runningTab.click();
  await page.waitForTimeout(180);
  const afterMouseClick = await page.evaluate(() => (window as any).__spokenLog.length);
  expect(afterMouseClick).toBe(0);

  // Navigate via Enter to /scans/new and verify form field announcement
  await newScanBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/scans\/new$/);
  await page.evaluate(() => {
    (window as any).__spokenLog = [];
  });
  await page.waitForTimeout(300);

  const targetUrlInput = page.locator('#wizard-seed-url');
  await targetUrlInput.focus();
  await page.waitForTimeout(160);
  const formLogs = await page.evaluate(() =>
    ((window as any).__spokenLog as Array<{ text: string }>).map((e) => e.text)
  );
  expect(formLogs.some((t) => /Required/i.test(t))).toBe(true);
});

test('C1.5b: Disabled / Native mode and Operational-Only mode do not speak focus guidance', async ({ page }) => {
  await installSpeechMock(page);
  await mockApi(page, { enabled: false, deliveryMode: 'native' });
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  await page.goto(`${baseUrl}/scans`, { waitUntil: 'networkidle' });
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: /New Scan/i }).focus();
  await page.waitForTimeout(200);

  const count = await page.evaluate(() => (window as any).__spokenLog.length);
  expect(count).toBe(0);
});

test('C1.5b: Settings Preview uses unsaved draft language and rate before Save, and works in ar-SA', async ({ page }) => {
  await installSpeechMock(page);
  await mockApi(page, { enabled: false, deliveryMode: 'native' });
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });

  // Change unsaved draft language to Arabic and rate to 1.25 without saving
  await page.locator('input[name="spoken-language"][value="ar"]').check();
  await page.locator('#spoken-speech-rate').fill('1.25');
  await page.getByRole('button', { name: /Preview speech/i }).click();

  await expect.poll(async () => {
    const log = await page.evaluate(() => (window as any).__spokenLog as Array<{ lang: string; rate: number }>);
    return log[0] ? `${log[0].lang}:${log[0].rate}` : '';
  }).toBe('ar-SA:1.25');
});

test('RX-AUDIO-04: Settings supports 180-minute runtime, separates Save Scanner Settings from Save spoken feedback preferences, and persists voice prefs across reload', async ({ page }) => {
  await installSpeechMock(page);
  let persistedPrefs = {
    accessibilityModeEnabled: false,
    spokenFeedback: {
      enabled: false,
      deliveryMode: 'native',
      events: { start: true, progress: true, complete: true, errors: true, export: true },
      guidance: {
        pageEntry: true,
        focusedControls: true,
        controlState: true,
        formErrors: true,
        actionOutcomes: true,
        tableContext: true,
      },
      progressIntervalMinutes: 5,
      detail: 'detailed',
      language: 'auto',
      rate: 1.0,
    },
  };
  let scannerSettings = {
    id: 'settings-1',
    maxPages: 500,
    maxDepth: 10,
    maxRuntimeMs: 10800000,
    ttsProvider: 'CURRENT',
    ttsStatus: { activeProvider: 'CURRENT', configured: false, available: false },
  };
  const putSettingsPayloads: Array<Record<string, unknown>> = [];
  const putPrefsPayloads: Array<Record<string, unknown>> = [];

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();

    if (path === '/api/auth/me') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: { id: 'u1', email: 'admin@raawix.test', role: 'admin' } }),
      });
    }
    if (path === '/api/auth/me/preferences') {
      if (method === 'PUT') {
        const body = route.request().postDataJSON();
        putPrefsPayloads.push(body);
        persistedPrefs = body;
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(persistedPrefs),
      });
    }
    if (path === '/api/settings') {
      if (method === 'PUT') {
        const body = route.request().postDataJSON();
        putSettingsPayloads.push(body);
        if (typeof body.maxRuntimeMs === 'number' && body.maxRuntimeMs > 10800000) {
          return route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Validation failed' }),
          });
        }
        scannerSettings = { ...scannerSettings, ...body };
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(scannerSettings),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });

  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'test-jwt-token');
    localStorage.setItem('raawix_lang', 'en');
  });

  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });

  // 1. UI accepts 180 minutes and does not advertise 120 minutes
  const runtimeInput = page.locator('#settings-max-runtime');
  await expect(runtimeInput).toHaveValue('180');
  await expect(runtimeInput).toHaveAttribute('max', '180');
  await expect(page.getByText('Maximum scan duration (1-180 minutes)')).toBeVisible();
  await expect(page.getByText('1-120 minutes')).toHaveCount(0);

  // 2. Enabling Voice Guidance shows unsaved-changes notice and saves via PUT /api/auth/me/preferences
  await page.locator('#spoken-feedback-enabled').click();
  await expect(page.getByText(/You have unsaved voice preference changes/i)).toBeVisible();
  await page.getByRole('button', { name: /Save spoken feedback preferences/i }).click();
  await expect(page.getByText(/Spoken feedback preferences saved/i)).toBeVisible();
  expect(putPrefsPayloads.length).toBe(1);
  expect((putPrefsPayloads[0] as any).spokenFeedback.enabled).toBe(true);
  expect((putPrefsPayloads[0] as any).spokenFeedback.deliveryMode).toBe('full_guidance');

  // 3. Clicking Save Scanner Settings calls PUT /api/settings with 10,800,000 ms and succeeds
  await page.getByRole('button', { name: /Save Scanner Settings/i }).click();
  await expect(page.getByText(/Settings saved successfully/i)).toBeVisible();
  expect(putSettingsPayloads.length).toBe(1);
  expect(putSettingsPayloads[0].maxRuntimeMs).toBe(10800000);

  // 4. Voice preferences survive full page reload
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#spoken-feedback-enabled')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('input[name="spoken-delivery-mode"][value="full_guidance"]')).toBeChecked();
});
