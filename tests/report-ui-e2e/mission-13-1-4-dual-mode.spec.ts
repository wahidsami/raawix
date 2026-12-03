import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

let server: http.Server;
let serverPort: number;
const evidenceDir = resolve('mission-13-1-evidence');
const canonicalDetailPayload = JSON.parse(
  readFileSync(resolve('apps/scanner/scratch/mission-12-1/canonical-scan-m121.json'), 'utf8')
);
const realPngBuffer = readFileSync(
  resolve('apps/scanner/scratch/mission-12-1/scan_m121_raawi-agent/page-1.png')
);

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

function buildRunningDetail(scanId: string, status: string, error?: string) {
  if (status === 'completed') {
    return {
      ...canonicalDetailPayload,
      scanId,
      name: 'Verified Dual-Mode Audit',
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
    startedAt: '2026-12-03T10:00:00Z',
    error: error || null,
    summary: {
      totalPages: status === 'failed' ? 0 : 2,
      totalFindings: 0,
      totalVisionFindings: 0,
      totalAgentFindings: 0,
      scores: { scoreA: 0, scoreAA: 0, needsReviewRate: 0, totalRules: 0, passedRules: 0, failedRules: 0 },
    },
    pages:
      status === 'failed'
        ? []
        : [
          {
            pageNumber: 1,
            url: 'https://bad-demo.unifinitylab.com/',
            title: 'Home — Bad Demo',
            screenshotPath: 'pages/1/screenshot.png',
            layer1: { count: 4 },
            layer2: { count: 1 },
          },
          {
            pageNumber: 2,
            url: 'https://bad-demo.unifinitylab.com/contact',
            title: 'Contact — Bad Demo',
            screenshotPath: 'pages/2/screenshot.png',
            layer1: { count: 2 },
            layer2: { count: 0 },
          },
        ],
    disclaimer: 'Scores reflect scanned pages and crawl scope; this is not a certification.',
  };
}

function buildSsePayload(scanId: string): string {
  const events = [
    {
      type: 'connected',
      scanId,
      timestamp: '2026-12-03T10:00:00Z',
    },
    {
      type: 'crawl_discovered',
      scanId,
      url: 'https://bad-demo.unifinitylab.com/',
      depth: 0,
      timestamp: '2026-12-03T10:00:01Z',
      metadata: { source: 'seed' },
    },
    {
      type: 'crawl_discovered',
      scanId,
      url: 'https://bad-demo.unifinitylab.com/contact',
      parentUrl: 'https://bad-demo.unifinitylab.com/',
      depth: 1,
      timestamp: '2026-12-03T10:00:02Z',
      metadata: { source: 'crawl' },
    },
    {
      type: 'page_started',
      scanId,
      url: 'https://bad-demo.unifinitylab.com/',
      pageNumber: 1,
      timestamp: '2026-12-03T10:00:03Z',
    },
    {
      type: 'screenshot_ready',
      scanId,
      url: 'https://bad-demo.unifinitylab.com/',
      pageNumber: 1,
      timestamp: '2026-12-03T10:00:04Z',
    },
    {
      type: 'layer_status',
      scanId,
      url: 'https://bad-demo.unifinitylab.com/',
      pageNumber: 1,
      layer: 'L1',
      status: 'done',
      meta: { title: 'Home — Bad Demo', findingsCount: 4 },
      timestamp: '2026-12-03T10:00:05Z',
    },
    {
      type: 'page_done',
      scanId,
      url: 'https://bad-demo.unifinitylab.com/',
      pageNumber: 1,
      summary: { findingsCount: 4, visionCount: 1 },
      timestamp: '2026-12-03T10:00:06Z',
    },
  ];
  return events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
}

async function setupDualModeMocks(
  page: Page,
  options: {
    lang?: 'en' | 'ar';
    getDetailBody: () => any;
    withSse?: boolean;
    onArtifactRequest?: (authHeader?: string) => void;
  }
) {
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
    } else if (url.includes('/detail')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(options.getDetailBody()),
      });
    } else if (url.includes('/events')) {
      const scanIdMatch = url.match(/scans\/([^/]+)\/events/);
      const sid = scanIdMatch ? scanIdMatch[1] : 'scan_dual_1';
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: options.withSse ? buildSsePayload(sid) : '',
      });
    } else if (url.includes('/artifact/')) {
      options.onArtifactRequest?.(req.headers()['authorization']);
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: realPngBuffer,
      });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    }
  });

  await page.addInitScript((selectedLang: string) => {
    localStorage.setItem('raawix_token', 'mission-13-1-4-token');
    localStorage.setItem('raawix_lang', selectedLang);
    localStorage.setItem('i18nextLng', selectedLang);
  }, options.lang ?? 'en');
}

test.describe('Mission 13.1.4 — Dual-Mode Execution Workspace & Completion Modal', () => {
  test('Simple View is default, switching to Technical View preserves execution, loads authenticated screenshot, and Completion Modal offers Yes/No choices', async ({ page }) => {
    const artifactAuthHeaders: Array<string | undefined> = [];
    let currentStatus = 'running';

    await setupDualModeMocks(page, {
      lang: 'en',
      withSse: true,
      onArtifactRequest: (auth) => artifactAuthHeaders.push(auth),
      getDetailBody: () => buildRunningDetail('scan_dual_1', currentStatus),
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_dual_1`, { waitUntil: 'networkidle' });

    // 1. Default view is Simple View with human-friendly activity & accurate notification
    const simpleTab = page.getByRole('tab', { name: /simple view/i });
    const technicalTab = page.getByRole('tab', { name: /technical view/i });
    await expect(simpleTab).toHaveAttribute('aria-selected', 'true');
    await expect(technicalTab).toHaveAttribute('aria-selected', 'false');
    await expect(simpleTab).toHaveClass(/bg-card/);
    await expect(technicalTab).not.toHaveClass(/bg-card/);
    await expect(page.getByText('Your scan is running. When it finishes, you can choose whether to view the results.')).toBeVisible();
    await expect(page.getByText('Live Scanner Activity')).toBeVisible();
    await expect(page.getByText('Page scanning completed')).toBeVisible();
    await expect(page.getByText('Execution Diagnostics')).toHaveCount(0);
    await expect(page.getByText('Page Discovery Tree')).toHaveCount(0);
    await expect(page.getByText('Selected Page Inspector')).toHaveCount(0);
    await expect(page.getByText('crawl_discovered')).toHaveCount(0);
    await expect(page.locator('pre')).toHaveCount(0);
    await page.screenshot({ path: join(evidenceDir, 'dual-simple-en.png'), fullPage: false });

    // 2. Switch to Technical View without interrupting scan — raw SSE identifiers & payloads preserved
    await technicalTab.click();
    await expect(technicalTab).toHaveAttribute('aria-selected', 'true');
    await expect(simpleTab).toHaveAttribute('aria-selected', 'false');
    await expect(technicalTab).toHaveClass(/bg-card/);
    await expect(simpleTab).not.toHaveClass(/bg-card/);
    await expect(page.getByText('Execution Diagnostics')).toBeVisible();
    await expect(page.getByText('Page Discovery Tree')).toBeVisible();
    await expect(page.getByText('Selected Page Inspector')).toBeVisible();
    await expect(page.getByText('Live Scanner Activity')).toHaveCount(0);
    await expect(page.getByText('crawl_discovered').first()).toBeVisible();
    await expect(page.getByText('https://bad-demo.unifinitylab.com/contact').first()).toBeVisible();

    // Authenticated screenshot loaded with Bearer token
    await expect(page.locator('img[alt="Home — Bad Demo"]')).toBeVisible({ timeout: 5000 });
    expect(artifactAuthHeaders.some((h) => h === 'Bearer mission-13-1-4-token')).toBe(true);
    await page.screenshot({ path: join(evidenceDir, 'dual-technical-en.png'), fullPage: false });

    const axeTech = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axeTech.violations.filter((v) => v.impact === 'critical')).toEqual([]);

    // 3. Transition scan to completed while user is in Technical View -> Completion Confirmation Modal appears
    currentStatus = 'completed';
    const modal = page.getByRole('dialog', { name: /scan completed successfully/i });
    await expect(modal).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: join(evidenceDir, 'dual-completion-modal-en.png'), fullPage: false });

    // 4. Click "No, Stay Here" -> remains on execution page with persistent "View Results" button
    await page.getByRole('button', { name: /no, stay here/i }).click();
    await expect(modal).toBeHidden();
    await expect(page.getByRole('button', { name: /view results/i })).toBeVisible();
    // View mode preserved as Technical View on Completed scan
    await expect(technicalTab).toHaveAttribute('aria-selected', 'true');
    await expect(technicalTab).toHaveClass(/bg-card/);
    await expect(page.getByText('Execution Diagnostics')).toBeVisible();
    await expect(page.getByText('Live Scanner Activity')).toHaveCount(0);

    // Switch to Simple View on Completed scan -> exclusive Simple View content shown
    await simpleTab.click();
    await expect(simpleTab).toHaveAttribute('aria-selected', 'true');
    await expect(simpleTab).toHaveClass(/bg-card/);
    await expect(page.getByText('Live Scanner Activity')).toBeVisible();
    await expect(page.getByText('Execution Diagnostics')).toHaveCount(0);

    // 5. Click persistent "View Results" -> opens UnifiedScanReportView
    await page.getByRole('button', { name: /view results/i }).click();
    await expect(page.getByText('Verified Dual-Mode Audit')).toBeVisible({ timeout: 10000 });

    // 6. Refreshing an already-completed scan does NOT show completion modal
    await setupDualModeMocks(page, {
      lang: 'en',
      getDetailBody: () => buildRunningDetail('scan_dual_1', 'completed'),
    });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_dual_1`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Verified Dual-Mode Audit')).toBeVisible();
    await expect(page.getByRole('dialog', { name: /scan completed successfully/i })).toHaveCount(0);
  });

  test('Arabic RTL Simple/Technical/Modal views, Failed Simple/Technical Views, and Mobile Technical View render cleanly with 0 overflow', async ({ page }) => {
    let arStatus = 'running';

    await setupDualModeMocks(page, {
      lang: 'ar',
      withSse: true,
      getDetailBody: () => buildRunningDetail('scan_dual_ar', arStatus),
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_dual_ar`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const arSimpleTab = page.getByRole('tab', { name: /العرض البسيط/ });
    const arTechnicalTab = page.getByRole('tab', { name: /العرض التقني/ });
    await expect(arSimpleTab).toHaveAttribute('aria-selected', 'true');
    await expect(arSimpleTab).toHaveClass(/bg-card/);
    await expect(arTechnicalTab).not.toHaveClass(/bg-card/);
    await expect(page.getByText('الفحص جارٍ الآن. عند اكتماله، يمكنك اختيار عرض النتائج أو البقاء في صفحة تفاصيل الفحص.')).toBeVisible();
    await expect(page.getByText('نشاط الماسح المباشر')).toBeVisible();
    await expect(page.getByText('اكتمل فحص الصفحة')).toBeVisible();
    await expect(page.getByText('تشخيصات التنفيذ')).toHaveCount(0);
    await expect(page.getByText('شجرة اكتشاف الصفحات')).toHaveCount(0);
    await expect(page.getByText('crawl_discovered')).toHaveCount(0);
    await expect(page.locator('pre')).toHaveCount(0);
    await page.screenshot({ path: join(evidenceDir, 'dual-simple-ar.png'), fullPage: false });

    await arTechnicalTab.click();
    await expect(arTechnicalTab).toHaveAttribute('aria-selected', 'true');
    await expect(arSimpleTab).toHaveAttribute('aria-selected', 'false');
    await expect(arTechnicalTab).toHaveClass(/bg-card/);
    await expect(arSimpleTab).not.toHaveClass(/bg-card/);
    await expect(page.getByText('تشخيصات التنفيذ')).toBeVisible();
    await expect(page.getByText('شجرة اكتشاف الصفحات')).toBeVisible();
    await expect(page.getByText('نشاط الماسح المباشر')).toHaveCount(0);
    await expect(page.getByText('crawl_discovered').first()).toBeVisible();
    await page.screenshot({ path: join(evidenceDir, 'dual-technical-ar.png'), fullPage: false });

    // Mobile 390px Technical View
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(arTechnicalTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('تشخيصات التنفيذ')).toBeVisible();
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(mobileOverflow).toBe(false);
    await page.screenshot({ path: join(evidenceDir, 'dual-technical-mobile-390.png'), fullPage: false });

    // Transition to completed -> Arabic Completion Modal (Technical View preserved)
    arStatus = 'completed';
    await page.setViewportSize({ width: 1440, height: 900 });
    const arModal = page.getByRole('dialog', { name: /تم إكمال المسح بنجاح/ });
    await expect(arModal).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: join(evidenceDir, 'dual-completion-modal-ar.png'), fullPage: false });
    await page.keyboard.press('Escape');
    await expect(arModal).toBeHidden();
    await expect(arTechnicalTab).toHaveAttribute('aria-selected', 'true');

    // Failed Scan in Simple View & Technical View never shows completion modal
    await setupDualModeMocks(page, {
      lang: 'en',
      getDetailBody: () => buildRunningDetail('scan_dual_fail', 'failed', 'Target DNS resolution timed out'),
    });
    await page.goto(`http://127.0.0.1:${serverPort}/scans/scan_dual_fail`, { waitUntil: 'networkidle' });
    const failSimpleTab = page.getByRole('tab', { name: /simple view/i });
    const failTechnicalTab = page.getByRole('tab', { name: /technical view/i });
    await expect(failSimpleTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Live Scanner Activity')).toBeVisible();
    await expect(page.getByText('Execution Diagnostics')).toHaveCount(0);

    await failTechnicalTab.click();
    await expect(failTechnicalTab).toHaveAttribute('aria-selected', 'true');
    await expect(failTechnicalTab).toHaveClass(/bg-card/);
    await expect(failSimpleTab).not.toHaveClass(/bg-card/);
    await expect(page.getByText('Execution Diagnostics')).toBeVisible();
    await expect(page.getByText('Live Scanner Activity')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /scan completed successfully/i })).toHaveCount(0);
    await page.screenshot({ path: join(evidenceDir, 'dual-failed-technical-en.png'), fullPage: false });
  });
});
