import { test, expect, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const DIST_DIR = resolve(process.cwd(), 'apps/report-ui/dist');
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
let server: ReturnType<typeof createServer>;
let baseUrl = '';

const request = {
  id: 'r1', requestCode: 'BASIR-PUB-1', fullName: 'Waheed Sami', organization: 'bmi', email: 'waheed@example.test', hostname: 'example.test',
  createdAt: '2026-12-07T00:00:00Z', requestStatus: 'completed', scan: { status: 'completed' }, pdfStatus: 'ready', excelStatus: 'ready', emailStatus: 'accepted',
};

async function install(page: Page) {
  await page.addInitScript(() => {
    (window as any).__readerSpeech = [];
    class MockUtterance { text: string; lang = ''; rate = 1; voice: any = null; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(text: string) { this.text = text; } }
    (window as any).SpeechSynthesisUtterance = MockUtterance;
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => [{ lang: 'en-US', name: 'English' }, { lang: 'ar-SA', name: 'Arabic' }],
      speak: (utterance: any) => { (window as any).__readerSpeech.push(utterance.text); setTimeout(() => utterance.onend?.(), 2); },
      cancel: () => {}, addEventListener: () => {}, removeEventListener: () => {},
    } });
    localStorage.setItem('raawix_token', 'table-token');
    localStorage.setItem('raawix_lang', 'en');
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'u1', email: 'table@test', role: 'admin' } }) });
    if (path === '/api/auth/me/preferences') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ accessibilityModeEnabled: true, spokenFeedback: { enabled: false }, voiceAssistant: { enabled: false } }) });
    if (path.includes('/public-assessment') && /\/r[123]$/.test(path)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ request: { ...request, websiteUrl: 'https://example.test', auditEvents: [] } }) });
    if (path.includes('/public-assessment')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ requests: [request, { ...request, id: 'r2', requestCode: 'BASIR-PUB-2' }, { ...request, id: 'r3', requestCode: 'BASIR-PUB-3' }], total: 3, page: 0, limit: 20 }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const relative = (req.url || '/').split('?')[0].replace(/^\/+/, '') || 'index.html';
    try { const body = await readFile(join(DIST_DIR, relative)); res.writeHead(200, { 'Content-Type': MIME[extname(relative)] || 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(await readFile(join(DIST_DIR, 'index.html'))); }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address && typeof address === 'object') baseUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => new Promise<void>((done) => server.close(() => done())));

test('ten-column Public Assessment table supports complete row reading and native action behavior', async ({ page }) => {
  await install(page);
  await page.goto(`${baseUrl}/public-assessments`, { waitUntil: 'networkidle' });
  const tableButton = page.getByRole('button', { name: /Read table/i });
  await tableButton.click();
  const readerStatus = page.locator('[data-content-reader-toolbar] [role="status"]');
  await expect(readerStatus).toContainText('3 records');
  await expect(page.locator('[data-reader-selected="true"]')).toBeFocused();

  await page.keyboard.press('Enter');
  await expect.poll(async () => (await page.evaluate(() => (window as any).__readerSpeech)).join(' ')).toContain('Available action: Details');
  await expect.poll(async () => (await page.evaluate(() => (window as any).__readerSpeech)).join(' ')).toContain('Email Status: Accepted by Provider');

  await page.evaluate(() => { (window as any).__readerSpeech = []; });
  const status = page.locator('[data-content-reader-toolbar] [role="status"]');
  await page.keyboard.press('ArrowRight');
  await expect(status).toContainText('column 2 of 10');
  await expect.poll(async () => (await page.evaluate(() => (window as any).__readerSpeech))[0] || '').toContain('Visitor: Waheed Sami');
  await page.keyboard.press('ArrowDown');
  await expect(status).toContainText('Row 2 of 3');
  await expect.poll(async () => (await page.evaluate(() => (window as any).__readerSpeech)).join(' ')).toContain('Request ID: BASIR-PUB-2');
});

test('Escape restores the table reader entry control and outside arrows remain native', async ({ page }) => {
  await install(page);
  await page.goto(`${baseUrl}/public-assessments`, { waitUntil: 'networkidle' });
  const entry = page.getByRole('button', { name: /Read table/i });
  await entry.click();
  await expect(page.locator('[data-reader-selected="true"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(entry).toBeFocused();
  await expect(page.getByRole('button', { name: /Stop reading/i })).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(entry).toBeFocused();
});
