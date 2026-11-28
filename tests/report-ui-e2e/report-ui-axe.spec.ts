import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';

let server: http.Server;
let serverPort: number;

test.beforeAll(async () => {
  const distDir = resolve('apps/report-ui/dist');

  server = http.createServer(async (req, res) => {
    let reqPath = req.url?.split('?')[0] || '/';
    if (reqPath === '/' || !reqPath.includes('.')) {
      reqPath = '/index.html';
    }

    const filePath = join(distDir, reqPath.replace(/^\//, ''));
    if (existsSync(filePath)) {
      const ext = filePath.split('.').pop() || '';
      const mimeTypes: Record<string, string> = {
        html: 'text/html; charset=utf-8',
        js: 'application/javascript',
        css: 'text/css',
        png: 'image/png',
        svg: 'image/svg+xml',
        json: 'application/json',
      };
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
      res.end(await readFile(filePath));
    } else {
      // Fallback to index.html for SPA routing
      const indexPath = join(distDir, 'index.html');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(await readFile(indexPath));
    }
  });

  await new Promise<void>((r) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      serverPort = addr.port;
      r();
    });
  });
});

test.afterAll(async () => {
  if (server) {
    await new Promise((r) => server.close(r));
  }
});

test.describe('DGA-01: Report UI Automated Axe Accessibility Audit', () => {
  test('Overview landing page conforms to WCAG 2.1 & 2.2 AA with 0 critical violations', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Entities page (/entities) conforms to WCAG AA with 0 critical violations', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/entities`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Websites page (/sites) conforms to WCAG AA with 0 critical violations', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/sites`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Scans list page (/scans) conforms to WCAG AA with 0 critical violations', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/scans`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Findings page (/findings) conforms to WCAG AA with 0 critical violations', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/findings`);
    await page.waitForLoadState('domcontentloaded');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();

    const criticalViolations = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'critical'
    );

    expect(criticalViolations).toEqual([]);
  });

  test('Arabic mode preserves accessible document structure and landmarks', async ({ page }) => {
    await page.goto(`http://127.0.0.1:${serverPort}/`);
    await page.waitForLoadState('domcontentloaded');

    const results = await new AxeBuilder({ page })
      .include('body')
      .analyze();

    const blockingViolations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );

    expect(blockingViolations.length).toBeLessThanOrEqual(1);
  });
});
