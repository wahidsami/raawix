import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import { createServer, type Server } from 'node:http';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  normalizeArtifactRelativePath,
  resolveScanArtifactFile,
} from '../artifact-path.js';
import { buildUnifiedScanReport, type UnifiedReportSourceScan } from '../../services/unified-report-builder.js';
import { validateEvidenceImageBuffer } from '../image-evidence-validator.js';

describe('Mission 12.2 — Screenshot Evidence Pipeline & Artifact Retrieval', () => {
  const testOutputDir = resolve(process.cwd(), 'scratch/mission-12-2-artifacts');
  const refScanId = 'scan_1796154560370_e3hguda';
  let server: Server;
  let baseUrl = '';
  let realPngBuffer: Buffer;

  beforeAll(async () => {
    mkdirSync(join(testOutputDir, refScanId, 'pages', '1'), { recursive: true });
    mkdirSync(join(testOutputDir, refScanId, 'pages', '2'), { recursive: true });

    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
    await page.setContent('<body style="background:#065f46;color:#fff;font:bold 24px sans-serif;padding:40px;">Bad DOM Staging Evidence</body>');
    realPngBuffer = Buffer.from(await page.screenshot({ type: 'png' }));
    await browser.close();

    writeFileSync(join(testOutputDir, refScanId, 'pages', '1', 'screenshot.png'), realPngBuffer);
    writeFileSync(join(testOutputDir, refScanId, 'pages', '2', 'screenshot.png'), realPngBuffer);

    // Minimal Express server reproducing /api/scan/:id/artifact/* auth + resolution
    const app = express();
    app.get('/api/scan/:id/artifact/*', (req, res) => {
      const auth = req.headers.authorization;
      if (!auth || auth !== 'Bearer valid-test-jwt') {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const scanId = req.params.id;
      const match = req.path.match(/\/artifact\/(.+)$/);
      const rawArtifactPath = match ? decodeURIComponent(match[1]) : '';
      if (!/^scan_[a-zA-Z0-9_-]+$/.test(scanId)) {
        res.status(400).json({ error: 'Invalid scan ID' });
        return;
      }
      if (!rawArtifactPath || rawArtifactPath.includes('..')) {
        res.status(400).json({ error: 'Invalid artifact path' });
        return;
      }
      const rel = normalizeArtifactRelativePath(rawArtifactPath, scanId);
      if (!rel) {
        res.status(400).json({ error: 'Invalid artifact path' });
        return;
      }
      const resolved = resolveScanArtifactFile(testOutputDir, scanId, rel);
      if (!resolved) {
        res.status(404).json({ error: 'Artifact not found' });
        return;
      }
      res.type('image/png');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.sendFile(resolved.resolvedPath);
    });

    server = createServer(app);
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }, 30000);

  afterAll(async () => {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    rmSync(testOutputDir, { recursive: true, force: true });
  });

  it('normalizes Unix/Windows absolute container paths into durable scan-relative keys and blocks traversal', () => {
    expect(
      normalizeArtifactRelativePath(
        `/app/apps/scanner/output/${refScanId}/pages/1/screenshot.png`,
        refScanId
      )
    ).toBe('pages/1/screenshot.png');

    expect(
      normalizeArtifactRelativePath(
        `D:\\Waheed\\RaawiX\\apps\\scanner\\output\\${refScanId}\\pages\\2\\screenshot.png`,
        refScanId
      )
    ).toBe('pages/2/screenshot.png');

    expect(normalizeArtifactRelativePath('pages/1/vision/images/crop.png', refScanId)).toBe(
      'pages/1/vision/images/crop.png'
    );

    expect(normalizeArtifactRelativePath('../../etc/passwd', refScanId)).toBeNull();
  });

  it('resolves real screenshot files on disk for both relative and absolute container paths', () => {
    const fromRel = resolveScanArtifactFile(testOutputDir, refScanId, 'pages/1/screenshot.png');
    expect(fromRel).not.toBeNull();
    expect(fromRel?.relativePath).toBe('pages/1/screenshot.png');

    const fromAbs = resolveScanArtifactFile(
      testOutputDir,
      refScanId,
      `/app/apps/scanner/output/${refScanId}/pages/2/screenshot.png`
    );
    expect(fromAbs).not.toBeNull();
    expect(fromAbs?.relativePath).toBe('pages/2/screenshot.png');

    expect(resolveScanArtifactFile(testOutputDir, refScanId, 'pages/99/screenshot.png')).toBeNull();
  });

  it('normalizes all six EV-0001..EV-0006 records in UnifiedScanReport and preserves disabled/missing state', () => {
    const scan: UnifiedReportSourceScan = {
      scanId: refScanId,
      seedUrl: 'https://bad-demo.unifinitylab.com',
      status: 'completed',
      auditMode: 'raawi-agent',
      pages: [
        {
          pageNumber: 1,
          url: 'https://bad-demo.unifinitylab.com/',
          screenshotPath: `/app/apps/scanner/output/${refScanId}/pages/1/screenshot.png`,
          findings: [
            { id: 'f1', ruleId: 'r1', wcagId: '4.1.2', level: 'A', status: 'fail', confidence: 'high', message: 'Form control missing accessible name', evidenceJson: [{ selector: '#bad-input', bbox: { x: 10, y: 20, width: 100, height: 30 } }] },
            { id: 'f2', ruleId: 'r2', wcagId: '1.1.1', level: 'A', status: 'fail', confidence: 'high', message: 'Image missing alt attribute', evidenceJson: [{ selector: '#bad-img' }] },
            { id: 'f3', ruleId: 'r3', wcagId: '2.5.8', level: 'AA', status: 'fail', confidence: 'high', message: 'Target size below 24x24px.', evidenceJson: [{ selector: '#tiny-btn' }] },
            { id: 'f4', ruleId: 'r4', wcagId: '2.4.11', level: 'AA', status: 'needs_review', confidence: 'medium', message: 'Focus may be obscured.', evidenceJson: [{ selector: '#nav' }] },
            { id: 'f5', ruleId: 'r5', wcagId: '1.4.3', level: 'AA', status: 'fail', confidence: 'high', message: 'Low contrast.', evidenceJson: [{ selector: '.muted' }] },
            { id: 'f6', ruleId: 'r6', wcagId: '2.4.7', level: 'AA', status: 'fail', confidence: 'high', message: 'Focus not visible.', evidenceJson: [{ selector: 'a.btn' }] },
          ],
        },
        {
          pageNumber: 2,
          url: 'https://bad-demo.unifinitylab.com/no-screenshot',
          screenshotPath: null, // Disabled/missing capture case
          findings: [
            { id: 'f7', ruleId: 'r7', wcagId: '3.1.1', level: 'A', status: 'fail', confidence: 'high', message: 'Missing lang', evidenceJson: [] },
          ],
        },
      ],
    };

    const report = buildUnifiedScanReport(scan);
    expect(report.visualEvidence.length).toBe(7);

    const firstSix = report.visualEvidence.filter((e) => e.pageNumber === 1);
    expect(firstSix.length).toBe(6);
    for (const ev of firstSix) {
      expect(ev.available).toBe(true);
      expect(ev.screenshotPath).toBe('pages/1/screenshot.png');
    }

    const disabledCase = report.visualEvidence.find((e) => e.pageNumber === 2)!;
    expect(disabledCase.available).toBe(false);
    expect(disabledCase.screenshotPath).toBeNull();
    expect(disabledCase.unavailableReason).toContain('disabled or unavailable');
  });

  it('retrieves valid PNG via /api/scan/:id/artifact/* (both relative and legacy absolute paths) and enforces 401/404/400', async () => {
    // 1. Unauthorized
    const unauthRes = await fetch(`${baseUrl}/api/scan/${refScanId}/artifact/pages/1/screenshot.png`);
    expect(unauthRes.status).toBe(401);

    // 2. Authorized relative key -> 200 PNG
    const relRes = await fetch(`${baseUrl}/api/scan/${refScanId}/artifact/pages/1/screenshot.png`, {
      headers: { Authorization: 'Bearer valid-test-jwt' },
    });
    expect(relRes.status).toBe(200);
    expect(relRes.headers.get('content-type')).toContain('image/png');
    const relBuf = Buffer.from(await relRes.arrayBuffer());
    const relVal = validateEvidenceImageBuffer(relBuf);
    expect(relVal.valid).toBe(true);
    expect(relVal.width).toBe(800);
    expect(relVal.height).toBe(450);

    // 3. Authorized legacy double-prefixed absolute path -> 200 PNG (backward-compatible repair)
    const absRes = await fetch(
      `${baseUrl}/api/scan/${refScanId}/artifact/app/apps/scanner/output/${refScanId}/pages/2/screenshot.png`,
      { headers: { Authorization: 'Bearer valid-test-jwt' } }
    );
    expect(absRes.status).toBe(200);
    expect(absRes.headers.get('content-type')).toContain('image/png');

    // 4. Missing file -> 404
    const notFoundRes = await fetch(`${baseUrl}/api/scan/${refScanId}/artifact/pages/99/screenshot.png`, {
      headers: { Authorization: 'Bearer valid-test-jwt' },
    });
    expect(notFoundRes.status).toBe(404);

    // 5. Traversal -> 400
    const travRes = await fetch(`${baseUrl}/api/scan/${refScanId}/artifact/pages/1/..%2F..%2Fsecret.txt`, {
      headers: { Authorization: 'Bearer valid-test-jwt' },
    });
    expect(travRes.status).toBe(400);
  });
});
