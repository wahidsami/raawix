import { test, expect, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const DIST = resolve(process.cwd(), 'apps/report-ui/dist');
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
let server: ReturnType<typeof createServer>;
let baseUrl = '';
let prefs: any = {
  spokenFeedback: { enabled: true, deliveryMode: 'full_guidance', events: { start: true, progress: true, complete: true, errors: true, export: true }, guidance: { pageEntry: true, focusedControls: true, controlState: true, formErrors: true, actionOutcomes: true, tableContext: true }, progressIntervalMinutes: 5, detail: 'detailed', language: 'en', rate: 1 },
  voiceAssistant: { enabled: true, language: 'en', pushToTalkCode: 'F8' },
};

async function setup(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'access-token');
    localStorage.setItem('raawix_lang', 'en');
    (window as any).__recognitionStarts = 0;
    (window as any).__speech = [];
    class Recognition { onstart: any; onend: any; onresult: any; onerror: any; continuous=false; interimResults=false; maxAlternatives=3; lang=''; start() { (window as any).__recognitionStarts++; this.onstart?.(); } stop() { this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: 'open reports' }, length: 1, isFinal: true }] }); this.onend?.(); } abort() { this.onend?.(); } }
    (window as any).SpeechRecognition = Recognition;
    class Utterance { constructor(public text: string) {} lang=''; voice:any=null; rate=1; onend:any=null; onerror:any=null; }
    (window as any).SpeechSynthesisUtterance = Utterance;
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [{ lang: 'en-US' }], speak: (u:any) => { (window as any).__speech.push(u.text); setTimeout(() => u.onend?.(), 2); }, cancel: () => {}, addEventListener: () => {}, removeEventListener: () => {} } });
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'u1', email: 'access@test', role: 'admin' } }) });
    if (path === '/api/auth/me/preferences') {
      if (route.request().method() === 'PUT') prefs = { ...prefs, ...route.request().postDataJSON() };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(prefs) });
    }
    if (path === '/api/settings') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ maxPages: 200, maxDepth: 10, maxRuntimeMs: 600000, ttsProvider: 'CURRENT', ttsStatus: { activeProvider: 'CURRENT', geminiConfigured: false, status: 'not_configured', model: '', voice: '', lastError: null } }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const relative = (req.url || '/').split('?')[0].replace(/^\/+/, '') || 'index.html';
    try { const body = await readFile(join(DIST, relative)); res.writeHead(200, { 'Content-Type': MIME[extname(relative)] || 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(await readFile(join(DIST, 'index.html'))); }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address && typeof address === 'object') baseUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => new Promise<void>((done) => server.close(() => done())));

test('defaults off, persists independently, and gates toolbars and shortcuts immediately', async ({ page }) => {
  prefs = { spokenFeedback: prefs.spokenFeedback, voiceAssistant: prefs.voiceAssistant };
  await setup(page);
  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('switch', { name: /Accessibility Mode/i })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('region', { name: /Content reading tools/i })).toHaveCount(0);
  await expect(page.getByRole('group', { name: /Quick Navigation/i })).toHaveCount(0);
  await page.keyboard.press('F8');
  await expect.poll(() => page.evaluate(() => (window as any).__recognitionStarts)).toBe(0);

  await page.getByRole('switch', { name: /Accessibility Mode/i }).click();
  await expect(page.getByRole('switch', { name: /Accessibility Mode/i })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('region', { name: /Content reading tools/i })).toBeVisible();
  await expect(page.getByRole('group', { name: /Quick Navigation/i })).toBeVisible();
  await page.keyboard.down('F8');
  await page.keyboard.up('F8');
  await expect.poll(() => page.evaluate(() => (window as any).__recognitionStarts)).toBe(1);
  expect(prefs.voiceAssistant).toEqual({ enabled: true, language: 'en', pushToTalkCode: 'F8' });

  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });
  await page.getByRole('switch', { name: /Accessibility Mode/i }).click();
  await expect(page.getByRole('region', { name: /Content reading tools/i })).toHaveCount(0);
  await expect(page.getByRole('group', { name: /Quick Navigation/i })).toHaveCount(0);
  await page.keyboard.press('Control+Shift+Space');
  await expect(page.getByText(/Quick Navigation active/i)).toHaveCount(0);
});
