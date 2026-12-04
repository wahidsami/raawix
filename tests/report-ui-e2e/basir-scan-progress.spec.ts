import { test, expect } from '@playwright/test';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

let server: http.Server;
let serverPort: number;

test.beforeAll(async () => {
  const distDir = resolve('apps/report-ui/dist');
  server = http.createServer(async (req, res) => {
    let reqPath = req.url?.split('?')[0] || '/';
    if (reqPath === '/' || !reqPath.includes('.')) reqPath = '/index.html';
    const filePath = join(distDir, reqPath.replace(/^\//, ''));
    const target = existsSync(filePath) ? filePath : join(distDir, 'index.html');
    const ext = target.split('.').pop() || '';
    const mimeTypes: Record<string, string> = {
      html: 'text/html; charset=utf-8',
      js: 'application/javascript',
      css: 'text/css',
      svg: 'image/svg+xml',
      png: 'image/png',
    };
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    res.end(await readFile(target));
  });
  await new Promise<void>((r) => {
    server.listen(0, '127.0.0.1', () => {
      serverPort = (server.address() as any).port;
      r();
    });
  });
});

test.afterAll(async () => {
  await new Promise<void>((r) => server?.close(() => r()));
});

test.describe('BASIR-SCAN-PROGRESS-IMPLEMENTATION-01 — Live Progress & ETA', () => {
  test('renders indeterminate discovery, determinate scanning with ETA, rejects stale SSE seq, holds 95% on finalizing, and recovers on refresh', async ({ page }) => {
    let currentDetail: any = {
      scanId: 'scan_prog_1',
      name: 'Progress Verification Scan',
      hostname: 'staging.example.gov.sa',
      seedUrl: 'https://staging.example.gov.sa',
      status: 'running',
      startedAt: '2026-12-04T10:00:00Z',
      pages: [],
      progress: {
        scanId: 'scan_prog_1',
        phase: 'discovering',
        sequence: 2,
        discoveredPages: 4,
        totalPages: null,
        completedPages: 0,
        failedPages: 0,
        skippedPages: 0,
        activePages: 1,
        queuedPages: 3,
        progressPercent: null,
        startedAt: '2026-12-04T10:00:00Z',
        updatedAt: '2026-12-04T10:00:10Z',
        estimatedRemainingSeconds: null,
        estimateConfidence: 'low',
        etaMessageKey: 'calculating',
        etaRangeSeconds: null,
        activeUrls: ['https://staging.example.gov.sa/'],
        attempt: 1,
        storeHealthy: true,
      },
    };

    const sseBody = [
      { type: 'connected', scanId: 'scan_prog_1', timestamp: '2026-12-04T10:00:11Z' },
      // Newer progress (seq 8)
      {
        type: 'scan_progress',
        scanId: 'scan_prog_1',
        timestamp: '2026-12-04T10:01:00Z',
        progress: {
          ...currentDetail.progress,
          phase: 'scanning',
          sequence: 8,
          discoveredPages: 10,
          totalPages: 10,
          completedPages: 5,
          failedPages: 1,
          skippedPages: 0,
          activePages: 2,
          queuedPages: 2,
          progressPercent: 54,
          estimatedRemainingSeconds: 180,
          estimateConfidence: 'high',
          etaMessageKey: 'about',
        },
      },
      // Stale progress (seq 4) must be rejected
      {
        type: 'scan_progress',
        scanId: 'scan_prog_1',
        timestamp: '2026-12-04T10:00:30Z',
        progress: {
          ...currentDetail.progress,
          phase: 'scanning',
          sequence: 4,
          discoveredPages: 10,
          totalPages: 10,
          completedPages: 1,
          failedPages: 0,
          progressPercent: 9,
        },
      },
    ]
      .map((e) => `data: ${JSON.stringify(e)}\n\n`)
      .join('');

    let sendSseDeterminate = false;

    await page.route('**/api/**', async (route) => {
      const u = route.request().url();
      if (u.includes('/auth/me')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ user: { id: '1', email: 'admin@raawix.local', role: 'admin', createdAt: '2026-01-01' } }),
        });
      }
      if (u.includes('/detail')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(currentDetail) });
      }
      if (u.includes('/events')) {
        return route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: sendSseDeterminate ? sseBody : '',
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });

    await page.addInitScript(() => {
      localStorage.setItem('raawix_token', 'tok');
      localStorage.setItem('raawix_lang', 'en');
    });

    // 1. Discovery phase: indeterminate progress bar + discovered count + Calculating estimate
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_prog_1`, { waitUntil: 'networkidle' });
    const panel = page.getByTestId('scan-progress-panel');
    await expect(panel).toContainText('Discovering website pages...');
    await expect(panel).toContainText('4 pages discovered so far');
    await expect(panel).toContainText('Calculating estimate...');
    await expect(panel.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');

    // 2. Determinate scanning via SSE + stale seq 4 rejected
    sendSseDeterminate = true;
    await page.reload({ waitUntil: 'networkidle' });
    await expect(panel).toContainText('6 of 10 pages processed');
    await expect(panel).toContainText('54%');
    await expect(panel).toContainText('1 failed');
    await expect(panel).toContainText('About 3 minute(s) remaining');
    await expect(panel.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '54');

    // Technical View shows detailed counters + seq #8
    await page.getByRole('tab', { name: /technical view/i }).click();
    await expect(page.getByText('#8')).toBeVisible();

    // 3. Finalizing phase caps at 95% (never 100% while running) + refresh recovers from detail.progress
    currentDetail = {
      ...currentDetail,
      progress: {
        ...currentDetail.progress,
        phase: 'finalizing',
        sequence: 15,
        discoveredPages: 10,
        totalPages: 10,
        completedPages: 9,
        failedPages: 1,
        activePages: 0,
        queuedPages: 0,
        progressPercent: 95,
        etaMessageKey: 'finalizing',
        estimatedRemainingSeconds: 5,
      },
    };
    sendSseDeterminate = false;
    await page.reload({ waitUntil: 'networkidle' });
    await expect(panel).toContainText('95%');
    await expect(panel).toContainText('Finalizing report...');
    await expect(panel).not.toContainText('100%');
  });
});
