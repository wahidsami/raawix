import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const DIST_DIR = resolve(process.cwd(), 'apps/report-ui/dist');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
let server: ReturnType<typeof createServer>;
let baseUrl = '';

async function setup(page: import('@playwright/test').Page, locale = 'en') {
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'u1', email: 'nav@test', role: 'admin' } }) });
    if (path === '/api/auth/me/preferences') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ accessibilityModeEnabled: true, spokenFeedback: { enabled: true, deliveryMode: 'full_guidance', events: { start: true, progress: true, complete: true, errors: true, export: true }, guidance: { pageEntry: true, focusedControls: true, controlState: true, formErrors: true, actionOutcomes: true, tableContext: true }, progressIntervalMinutes: 5, detail: 'detailed', language: locale, rate: 1 } }) });
    if (path === '/api/findings') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ findings: [], total: 0 }) });
    if (path === '/api/scans') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ scans: [], total: 0, limit: 100, offset: 0 }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript((lang) => {
    localStorage.setItem('raawix_token', 'nav-token');
    localStorage.setItem('raawix_lang', lang);
    (window as any).__navSpeech = [];
    class MockUtterance { text: string; lang = ''; voice: any = null; rate = 1; onend: any = null; onerror: any = null; constructor(text: string) { this.text = text; } }
    (window as any).SpeechSynthesisUtterance = MockUtterance;
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [{ lang: `${lang}-US`, name: 'Mock' }], speak: (u: any) => { (window as any).__navSpeech.push(u.text); setTimeout(() => u.onend?.(), 5); }, cancel: () => {}, addEventListener: () => {}, removeEventListener: () => {} } });
  }, locale);
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const relative = (req.url || '/').split('?')[0].replace(/^\/+/, '') || 'index.html';
    try { const body = await readFile(join(DIST_DIR, relative)); res.writeHead(200, { 'Content-Type': MIME[extname(relative)] || 'application/octet-stream' }); res.end(body); }
    catch { const body = await readFile(join(DIST_DIR, 'index.html')); res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end(body); }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address && typeof address === 'object') baseUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => { await new Promise<void>((done) => server.close(() => done())); });

test('RX-NAV-01: buttons and shortcuts focus sidebar, main heading, and reader exactly once', async ({ page }) => {
  await setup(page);
  await page.goto(`${baseUrl}/findings`, { waitUntil: 'networkidle' });
  await page.evaluate(() => { (window as any).__navSpeech = []; });

  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.press('1');
  await expect(page.getByRole('link', { name: /Findings Workspace/i }).first()).toBeFocused();
  await expect.poll(async () => (await page.evaluate(() => (window as any).__navSpeech)).length).toBe(2);
  const speech = await page.evaluate(() => (window as any).__navSpeech as string[]);
  expect(speech[0]).toMatch(/Quick Navigation activated/i);
  expect(speech[1]).toMatch(/Sidebar navigation/i);

  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.press('2');
  await expect(page.getByRole('heading', { level: 1, name: /Findings Workspace/i })).toBeFocused();
  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.press('3');
  await expect(page.getByRole('button', { name: /Read page/i })).toBeFocused();

  await page.getByRole('button', { name: /Jump to Sidebar/i }).click();
  await expect(page.getByRole('link', { name: /Findings Workspace/i }).first()).toBeFocused();
});

test('RX-NAV-01: shortcuts are ignored while typing and inside modal dialogs', async ({ page }) => {
  await setup(page);
  await page.goto(`${baseUrl}/scans/new`, { waitUntil: 'networkidle' });
  const url = page.locator('#wizard-seed-url');
  await url.focus();
  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.press('3');
  await expect(url).toBeFocused();

  await page.evaluate(() => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const button = document.createElement('button');
    button.textContent = 'Modal action';
    dialog.append(button);
    document.body.append(dialog);
    button.focus();
    (window as any).__modalButton = button;
  });
  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.press('2');
  await expect.poll(() => page.evaluate(() => document.activeElement === (window as any).__modalButton)).toBe(true);
});

test('RX-NAV-01: mobile sidebar shortcut opens the drawer and focuses its active link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await page.goto(`${baseUrl}/findings`, { waitUntil: 'networkidle' });
  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.press('1');
  await expect(page.locator('#mobile-sidebar-drawer')).toBeVisible();
  await expect(page.locator('#mobile-sidebar-drawer a[href="/findings"]')).toBeFocused();
});

test('RX-NAV-01: Arabic shortcuts preserve RTL route behavior and destination focus', async ({ page }) => {
  await setup(page, 'ar');
  await page.goto(`${baseUrl}/findings`, { waitUntil: 'networkidle' });
  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.press('2');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test('RX-NAV-02: activation mode exits with Escape and supports numpad digits', async ({ page }) => {
  await setup(page);
  await page.goto(`${baseUrl}/findings`, { waitUntil: 'networkidle' });

  await page.keyboard.press('Control+Shift+Space');
  await expect(page.getByText(/Quick Navigation active/i)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/Quick Navigation active/i)).toHaveCount(0);

  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.press('Numpad2');
  await expect(page.getByRole('heading', { level: 1, name: /Findings Workspace/i })).toBeFocused();

  const before = await page.evaluate(() => document.activeElement?.tagName);
  await page.keyboard.press('3');
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(before);
});
