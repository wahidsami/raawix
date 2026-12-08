import { test, expect, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const DIST_DIR = resolve(process.cwd(), 'apps/report-ui/dist');
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
let server: ReturnType<typeof createServer>;
let baseUrl = '';

async function installBase(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('raawix_token', 'availability-token');
    localStorage.setItem('raawix_lang', 'en');
  });
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { id: 'u1', email: 'table@test', role: 'admin' } }) });
    if (path === '/api/auth/me/preferences') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ accessibilityModeEnabled: true, spokenFeedback: { enabled: false }, voiceAssistant: { enabled: false } }) });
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

test('Read Table is absent on a page without eligible data tables', async ({ page }) => {
  await installBase(page);
  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: /Read page/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Read table/i })).toHaveCount(0);
});

test('availability recalculates for loading, tables, multiple tables, and empty table states', async ({ page }) => {
  await installBase(page);
  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });
  await page.locator('main').evaluate((main) => {
    main.insertAdjacentHTML('beforeend', '<section id="table-fixture" aria-busy="true"><h2>Fixture</h2></section>');
  });
  await expect(page.getByRole('button', { name: /Read table/i })).toHaveCount(0);
  await page.locator('#table-fixture').evaluate((section) => {
    section.removeAttribute('aria-busy');
    section.insertAdjacentHTML('beforeend', '<table aria-label="Records"><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>One</td><td>Value</td></tr></tbody></table>');
  });
  await expect(page.getByRole('button', { name: /Read table/i })).toBeVisible();

  await page.locator('#table-fixture').evaluate((section) => {
    section.insertAdjacentHTML('beforeend', '<table aria-label="Other records"><thead><tr><th>C</th></tr></thead><tbody><tr><td>Two</td></tr></tbody></table>');
  });
  await expect(page.getByLabel(/Choose a table/i)).toBeVisible();
  await page.getByLabel(/Choose a table/i).selectOption({ label: 'Other records (1)' });
  await expect(page.locator('[data-reader-selected="true"]')).toBeFocused();

  await page.locator('#table-fixture tbody tr').first().evaluate((row) => row.remove());
  await expect(page.getByRole('button', { name: /Read table/i })).toBeVisible();
  await page.locator('#table-fixture table').evaluateAll((tables) => tables.forEach((table) => table.remove()));
  await expect(page.getByRole('button', { name: /Read table/i })).toHaveCount(0);
});

test('hidden chart alternatives remain available only when explicitly named and unique', async ({ page }) => {
  await installBase(page);
  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });
  await page.locator('main').evaluate((main) => {
    main.insertAdjacentHTML('beforeend', '<div class="sr-only"><table><caption>Accessible chart data</caption><thead><tr><th>Category</th><th>Value</th></tr></thead><tbody><tr><td>Open</td><td>3</td></tr></tbody></table></div>');
  });
  await expect(page.getByRole('button', { name: /Read table/i })).toBeVisible();
  await page.getByRole('button', { name: /Read table/i }).click();
  await expect(page.locator('[data-reader-selected="true"]')).toBeFocused();
});

test('RX-TABLE-03 availability fixtures enable master mode', async ({ page }) => {
  await installBase(page);
  await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' });
  await page.locator('main').evaluate((main) => {
    main.insertAdjacentHTML('beforeend', '<section id="table-fixture" aria-busy="true"><h2>Fixture</h2></section>');
  });
  await expect(page.getByRole('button', { name: /Read table/i })).toHaveCount(0);
  await page.locator('#table-fixture').evaluate((section) => {
    section.removeAttribute('aria-busy');
    section.insertAdjacentHTML('beforeend', '<table aria-label="Records"><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>One</td><td>Value</td></tr></tbody></table>');
  });
  await expect(page.getByRole('button', { name: /Read table/i })).toBeVisible();

  await page.locator('#table-fixture').evaluate((section) => {
    section.insertAdjacentHTML('beforeend', '<table aria-label="Other records"><thead><tr><th>C</th></tr></thead><tbody><tr><td>Two</td></tr></tbody></table>');
  });
  await expect(page.getByLabel(/Choose a table/i)).toBeVisible();
  await page.getByLabel(/Choose a table/i).selectOption({ label: 'Other records (1)' });
  await expect(page.locator('[data-reader-selected="true"]')).toBeFocused();

  await page.locator('#table-fixture tbody tr').first().evaluate((row) => row.remove());
  await expect(page.getByRole('button', { name: /Read table/i })).toBeVisible();
  await page.locator('#table-fixture table').evaluateAll((tables) => tables.forEach((table) => table.remove()));
  await expect(page.getByRole('button', { name: /Read table/i })).toHaveCount(0);
});
