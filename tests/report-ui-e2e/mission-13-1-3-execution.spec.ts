import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

let server: http.Server;
let serverPort: number;
const evidenceDir = resolve('mission-13-1-evidence');

test.beforeAll(async () => {
  await mkdir(evidenceDir, { recursive: true });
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
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(await readFile(join(distDir, 'index.html')));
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
  await new Promise<void>((r) => server?.close(() => r()));
});

const canonicalDetailPayload = JSON.parse(
  readFileSync(resolve('apps/scanner/scratch/mission-12-1/canonical-scan-m121.json'), 'utf8')
);

function buildUnifiedReportPayload(scanId: string, status: string, pagesCount: number) {
  if (status === 'completed') {
    return {
      ...canonicalDetailPayload,
      scanId,
      name: 'Verified Portal Audit',
      status: 'completed',
    };
  }
  return {
    scanId,
    name: null,
    hostname: 'bad-demo.unifinitylab.com',
    seedUrl: 'https://bad-demo.unifinitylab.com',
    auditMode: 'classic',
    status,
    startedAt: '2026-12-03T08:00:00Z',
    summary: {
      totalPages: pagesCount,
      totalFindings: 0,
      totalVisionFindings: 0,
      totalAgentFindings: 0,
      scores: {
        scoreA: 0,
        scoreAA: 0,
        needsReviewRate: 0,
        totalRules: 0,
        passedRules: 0,
        failedRules: 0,
      },
    },
    analysisAgent: { count: 0, findings: [], executed: false, pagesWithArtifact: 0, trace: [] },
    raawiExecution: { pages: [], summary: { pagesWithPlan: 0, pagesWithExecution: 0, successPages: 0, failedPages: 0, dryRunPages: 0, totalSteps: 0, completedSteps: 0 } },
    auditorFindings: { count: 0, findings: [], categorySummary: [] },
    pages: Array.from({ length: pagesCount }).map((_, idx) => ({
      pageNumber: idx + 1,
      url: `https://bad-demo.unifinitylab.com/page-${idx + 1}`,
      title: `Page ${idx + 1}`,
      layer1: { findings: [], count: 0, passCount: 0, failCount: 0, needsReviewCount: 0 },
      layer2: { findings: [], count: 0, highConfidenceCount: 0, mediumConfidenceCount: 0, lowConfidenceCount: 0 },
      layer3: { assistiveMap: null, hasAssistiveMap: false },
    })),
    disclaimer: 'Scores reflect scanned pages and crawl scope; this is not a certification.',
  };
}

async function setupExecutionMocks(
  page: Page,
  options: {
    lang?: 'en' | 'ar';
    detailSequence?: Array<{ statusCode?: number; body?: any }>;
    onStartScan?: (body: any) => void;
  } = {}
) {
  let detailCallIndex = 0;
  const sequence = options.detailSequence ?? [{ body: buildUnifiedReportPayload('scan_exec_1', 'running', 1) }];

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();

    if (url.includes('/auth/me')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { id: 'admin-1', email: 'admin@raawix.local', role: 'admin', createdAt: '2026-01-01' },
        }),
      });
    } else if (url.includes('/scans/start')) {
      let body: any = {};
      try {
        body = req.postDataJSON();
      } catch {
        body = {};
      }
      options.onStartScan?.(body);
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ scanId: 'scan_exec_1', status: 'accepted', message: 'Scan job queued' }),
      });
    } else if (url.includes('/detail')) {
      const current = sequence[Math.min(detailCallIndex, sequence.length - 1)];
      detailCallIndex++;
      if (current.statusCode && current.statusCode >= 400) {
        await route.fulfill({
          status: current.statusCode,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Temporary server error' }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(current.body),
      });
    } else if (url.includes('/events')) {
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' });
    } else if (url.includes('/entities')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entities: [] }) });
    } else if (url.includes('/scans')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          scans: [
            {
              scanId: 'scan_hist_1',
              name: null,
              hostname: 'bad-demo.unifinitylab.com',
              seedUrl: 'https://bad-demo.unifinitylab.com',
              status: 'completed',
              startedAt: '2026-12-03T03:56:00Z',
              completedAt: '2026-12-03T03:58:00Z',
              summary: { totalPages: 3, aFailures: 2, aaFailures: 1 },
            },
          ],
          total: 1,
        }),
      });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    }
  });

  await page.addInitScript((selectedLang: string) => {
    localStorage.setItem('raawix_token', 'mission-13-1-3-token');
    localStorage.setItem('raawix_lang', selectedLang);
    localStorage.setItem('i18nextLng', selectedLang);
  }, options.lang ?? 'en');
}

test.describe('Mission 13.1.3 — Scan Identity & Execution Workspace Verification', () => {
  test('NewScanPage submits optional custom name, transitions queued -> running -> transient 500 recovery -> completed report', async ({ page }) => {
    let capturedStartBody: any = null;
    await setupExecutionMocks(page, {
      lang: 'en',
      onStartScan: (b) => {
        capturedStartBody = b;
      },
      detailSequence: [
        { body: buildUnifiedReportPayload('scan_exec_1', 'queued', 0) },
        { body: buildUnifiedReportPayload('scan_exec_1', 'queued', 0) },
        { body: buildUnifiedReportPayload('scan_exec_1', 'running', 2) },
        { statusCode: 500 },
        { body: buildUnifiedReportPayload('scan_exec_1', 'completed', 2) },
      ],
    });

    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Historical scan without name never shows "Untitled Scan"
    await page.goto(`http://127.0.0.1:${serverPort}/scans`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Untitled Scan')).toHaveCount(0);
    await expect(page.getByText(/bad-demo\.unifinitylab\.com —/)).toBeVisible();

    // 2. New Scan with custom name
    await page.goto(`http://127.0.0.1:${serverPort}/scans/new`, { waitUntil: 'networkidle' });
    await page.fill('#wizard-seed-url', 'https://bad-demo.unifinitylab.com');
    await page.fill('#wizard-scan-name', 'Q4 Portal Audit');
    await page.getByRole('button', { name: /launch scan/i }).click();

    await expect(page).toHaveURL(/\/scans\/scan_exec_1/);
    expect(capturedStartBody?.name).toBe('Q4 Portal Audit');

    // 3. Queued Execution Workspace (NOT completed report)
    await expect(page.getByText(/queued for execution/i).first()).toBeVisible();
    await expect(page.getByText('N/A')).toHaveCount(0);

    // 4. Polls to Running (2 pages, 0 remaining -> Evaluating & Finalizing active), survives transient 500 warning, then transitions to Completed report
    await expect(page.getByText(/accessibility scan in progress/i)).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-stage-id="scanning"]')).toHaveAttribute('data-stage-state', 'done');
    await expect(page.locator('[data-stage-id="evaluating"]')).toHaveAttribute('data-stage-state', 'current');
    await page.screenshot({ path: join(evidenceDir, 'scan-execution-running-en.png'), fullPage: false });

    const axeRunning = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axeRunning.violations.filter((v) => v.impact === 'critical')).toEqual([]);

    // Wait for Completion Confirmation Modal, click Yes, View Results, and verify Completed UnifiedScanReport
    await expect(page.getByRole('dialog', { name: /scan completed successfully/i })).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: /yes, view results/i }).click();
    await expect(page.getByText('Verified Portal Audit')).toBeVisible({ timeout: 10000 });
  });

  test('Failed scan displays clear failure workspace, and Arabic RTL running workspace renders cleanly at desktop & mobile', async ({ page }) => {
    await setupExecutionMocks(page, {
      lang: 'ar',
      detailSequence: [{ body: buildUnifiedReportPayload('scan_run_ar', 'running', 1) }],
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_run_ar`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('جاري تنفيذ مسح إمكانية الوصول')).toBeVisible();
    await page.screenshot({ path: join(evidenceDir, 'scan-execution-running-ar.png'), fullPage: false });

    await page.setViewportSize({ width: 390, height: 844 });
    const arOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(arOverflow).toBe(false);
    await page.screenshot({ path: join(evidenceDir, 'scan-execution-running-390.png'), fullPage: false });

    // Failed state in EN (DNS failure before discovery -> Queued=done, Discovering=error, Scanning=pending, Evaluating=pending)
    await setupExecutionMocks(page, {
      lang: 'en',
      detailSequence: [{ body: { ...buildUnifiedReportPayload('scan_failed_1', 'failed', 0), error: 'Target DNS resolution timed out' } }],
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_failed_1`, { waitUntil: 'networkidle' });
    await expect(page.getByText(/scan execution failed/i)).toBeVisible();
    await expect(page.getByText('Target DNS resolution timed out')).toBeVisible();
    await expect(page.getByText('scan_failed_1')).toBeVisible();
    await expect(page.locator('[data-stage-id="queued"]')).toHaveAttribute('data-stage-state', 'done');
    await expect(page.locator('[data-stage-id="discovering"]')).toHaveAttribute('data-stage-state', 'error');
    await expect(page.locator('[data-stage-id="scanning"]')).toHaveAttribute('data-stage-state', 'pending');
    await expect(page.locator('[data-stage-id="evaluating"]')).toHaveAttribute('data-stage-state', 'pending');
    await page.screenshot({ path: join(evidenceDir, 'scan-execution-failed-en.png'), fullPage: false });

    // Canceled state in EN (distinguishes canceled from error)
    await setupExecutionMocks(page, {
      lang: 'en',
      detailSequence: [{ body: buildUnifiedReportPayload('scan_canceled_1', 'canceled', 1) }],
    });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_canceled_1`, { waitUntil: 'networkidle' });
    await expect(page.getByText(/scan canceled/i).first()).toBeVisible();
    await expect(page.locator('[data-stage-id="evaluating"]')).toHaveAttribute('data-stage-state', 'canceled');
  });
});
