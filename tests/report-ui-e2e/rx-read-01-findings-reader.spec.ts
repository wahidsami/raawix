import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const DIST_DIR = resolve(process.cwd(), 'apps/report-ui/dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

let server: ReturnType<typeof createServer>;
let baseUrl = '';

const finding = {
  id: 'finding-1',
  occurrenceId: 'occurrence-1',
  ruleId: 'form-control-has-accessible-name',
  wcagId: '4.1.2',
  level: 'A',
  severity: 'critical',
  status: 'fail',
  confidence: 'high',
  message: 'No accessible name found for the apply-name form control.',
  selector: '#apply-name',
  site: 'example.com',
  scanId: 'scan-1',
  pageUrl: 'https://example.com/apply',
  pageNumber: 13,
  howToVerify: 'Use the keyboard to focus the control and verify its accessible name.',
  rule: { description: 'Name, Role, Value' },
};

async function mockApi(page: import('@playwright/test').Page) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/auth/me') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'u1', email: 'reader@test', role: 'admin' } }) });
    }
    if (path === '/api/auth/me/preferences') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ accessibilityModeEnabled: true, spokenFeedback: { enabled: true, deliveryMode: 'full_guidance', events: { start: true, progress: true, complete: true, errors: true, export: true }, guidance: { pageEntry: true, focusedControls: true, controlState: true, formErrors: true, actionOutcomes: true, tableContext: true }, progressIntervalMinutes: 5, detail: 'detailed', language: 'en', rate: 1 } }) });
    }
    if (path === '/api/findings') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ findings: [finding], total: 1, limit: 500, offset: 0 }) });
    }
    if (path === '/api/scans') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ scans: [{ scanId: 'scan-1', hostname: 'example.com', seedUrl: 'https://example.com', status: 'completed', startedAt: '2026-12-07T00:00:00Z', completedAt: '2026-12-07T00:01:00Z' }] }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
}

async function installSpeechMock(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    (window as any).__readerSpeech = [];
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      voice: any = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) { this.text = text; }
    }
    (window as any).SpeechSynthesisUtterance = MockUtterance;
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [{ lang: 'en-US', name: 'Mock English' }, { lang: 'ar-SA', name: 'Mock Arabic' }],
        speak: (utterance: any) => {
          (window as any).__readerSpeech.push(utterance.text);
          setTimeout(() => utterance.onend?.(), 5);
        },
        cancel: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  });
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const relative = (req.url || '/').split('?')[0].replace(/^\/+/, '') || 'index.html';
    try {
      const body = await readFile(join(DIST_DIR, relative));
      res.writeHead(200, { 'Content-Type': MIME[extname(relative)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      const body = await readFile(join(DIST_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end(body);
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address && typeof address === 'object') baseUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
});

test('RX-READ-01: Findings content reading exposes diagnostics and table context without breaking table actions', async ({ page }) => {
  await installSpeechMock(page);
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'reader-token');
    localStorage.setItem('raawix_lang', 'en');
  });
  await page.goto(`${baseUrl}/findings`, { waitUntil: 'networkidle' });

  await expect(page.getByRole('region', { name: /Content reading tools/i })).toBeVisible();
  await page.getByRole('button', { name: /Read page/i }).click();
  await expect.poll(async () => (await page.evaluate(() => (window as any).__readerSpeech)).join(' ')).toContain('No accessible name found for the apply-name form control');

  await page.evaluate(() => { (window as any).__readerSpeech = []; });
  await page.getByRole('button', { name: /^Stop reading$/i }).click();
  await page.getByRole('button', { name: /Read table/i }).click();
  await expect.poll(async () => (await page.evaluate(() => (window as any).__readerSpeech))[0] || '').toContain('Findings Workspace');
  await page.getByRole('button', { name: /Next table row/i }).click();
  const tableAction = page.getByRole('button', { name: /View Name, Role, Value/i });
  await tableAction.focus();
  await expect(tableAction).toBeFocused();
});

test('RX-READ-01: content navigation, pause, resume, Escape, and route cancellation remain recoverable', async ({ page }) => {
  await installSpeechMock(page);
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'reader-token');
    localStorage.setItem('raawix_lang', 'en');
  });
  await page.goto(`${baseUrl}/findings`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Read page/i }).click();
  await expect(page.getByRole('button', { name: /Pause reading/i })).toBeVisible();
  await page.getByRole('button', { name: /Pause reading/i }).click();
  await expect(page.getByRole('button', { name: /Resume reading/i })).toBeVisible();
  await page.getByRole('button', { name: /Resume reading/i }).click();
  await page.getByRole('button', { name: /Next content block/i }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Stop reading/i })).toHaveCount(0);

  await page.getByRole('button', { name: /Read page/i }).click();
  await page.getByRole('link', { name: /Overview/i }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: /Stop reading/i })).toHaveCount(0);
});
