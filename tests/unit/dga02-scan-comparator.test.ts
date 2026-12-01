import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateFindingFingerprint,
  compareScanFindings,
  type ComparedFinding,
} from '../../apps/scanner/src/utils/scan-comparator.js';
import { evaluateScanComparison } from '../../apps/scanner/src/api/scan-detail.js';

describe('DGA-02: Scan Comparator & Finding Fingerprinting Engine', () => {
  it('generates consistent deterministic fingerprints regardless of URL trailing slashes or case', () => {
    const fp1 = generateFindingFingerprint({
      pageUrl: 'https://example.gov.sa/portal/',
      wcagId: '1.1.1',
      selector: 'img#hero',
    });

    const fp2 = generateFindingFingerprint({
      pageUrl: 'https://example.gov.sa/portal',
      wcagId: '1.1.1',
      selector: 'IMG#HERO',
    });

    assert.equal(fp1, fp2);
    assert.equal(typeof fp1, 'string');
    assert.equal(fp1.length, 16);
  });

  it('correctly categorizes findings into NEW, RESOLVED, PERSISTENT, and CHANGED', () => {
    const baseFindings = [
      {
        pageUrl: 'https://example.gov.sa/page1',
        wcagId: '1.1.1',
        selector: 'img#logo',
        status: 'fail',
        severity: 'high',
        message: 'Missing alt attribute',
      },
      {
        pageUrl: 'https://example.gov.sa/page1',
        wcagId: '2.4.2',
        selector: 'html',
        status: 'fail',
        severity: 'medium',
        message: 'Missing page title',
      },
      {
        pageUrl: 'https://example.gov.sa/page2',
        wcagId: '4.1.2',
        selector: 'input#search',
        status: 'fail',
        severity: 'high',
        message: 'Missing accessible label',
      },
    ];

    const targetFindings = [
      // 1. PERSISTENT: same finding, same status
      {
        pageUrl: 'https://example.gov.sa/page1',
        wcagId: '1.1.1',
        selector: 'img#logo',
        status: 'fail',
        severity: 'high',
        message: 'Missing alt attribute',
      },
      // 2. CHANGED: status changed from fail to needs_review
      {
        pageUrl: 'https://example.gov.sa/page1',
        wcagId: '2.4.2',
        selector: 'html',
        status: 'needs_review',
        severity: 'medium',
        message: 'Title needs review',
      },
      // (input#search is missing from target, so it must be RESOLVED)
      // 3. NEW: new finding in target
      {
        pageUrl: 'https://example.gov.sa/page3',
        wcagId: '2.5.8',
        selector: 'button#tiny',
        status: 'fail',
        severity: 'medium',
        message: 'Button below 24x24px',
      },
    ];

    const comparison = compareScanFindings(baseFindings, targetFindings, {
      baseScanId: 'scan_001',
      targetScanId: 'scan_002',
      baseScores: { scoreA: 80, scoreAA: 75 },
      targetScores: { scoreA: 90, scoreAA: 85 },
    });

    const { summary, findings } = comparison;

    assert.equal(summary.baseScanId, 'scan_001');
    assert.equal(summary.targetScanId, 'scan_002');
    assert.equal(summary.totalBaseFindings, 3);
    assert.equal(summary.totalTargetFindings, 3);
    assert.equal(summary.newCount, 1, 'Should have 1 NEW finding');
    assert.equal(summary.resolvedCount, 1, 'Should have 1 RESOLVED finding');
    assert.equal(summary.persistentCount, 1, 'Should have 1 PERSISTENT finding');
    assert.equal(summary.changedCount, 1, 'Should have 1 CHANGED finding');

    assert.equal(summary.scoreDeltaA, 10);
    assert.equal(summary.scoreDeltaAA, 10);

    const newFinding = findings.find((f) => f.status === 'NEW');
    assert.ok(newFinding);
    assert.equal(newFinding?.wcagId, '2.5.8');

    const resolvedFinding = findings.find((f) => f.status === 'RESOLVED');
    assert.ok(resolvedFinding);
    assert.equal(resolvedFinding?.selector, 'input#search');

    const persistentFinding = findings.find((f) => f.status === 'PERSISTENT');
    assert.ok(persistentFinding);
    assert.equal(persistentFinding?.selector, 'img#logo');

    const changedFinding = findings.find((f) => f.status === 'CHANGED');
    assert.ok(changedFinding);
    assert.equal(changedFinding?.baseFinding?.status, 'fail');
    assert.equal(changedFinding?.targetFinding?.status, 'needs_review');
  });

  it('detects REAPPEARED findings when historically resolved issues re-emerge in target scan', () => {
    const targetFinding = {
      pageUrl: 'https://example.gov.sa/login',
      wcagId: '3.3.8',
      selector: 'input#pwd',
      status: 'fail',
      severity: 'high',
      message: 'Paste blocked on password input',
    };

    const fp = generateFindingFingerprint(targetFinding);
    const resolvedSet = new Set<string>([fp]);

    // Base findings does NOT contain this finding (it was resolved previously)
    const baseFindings: any[] = [];
    const comparison = compareScanFindings(baseFindings, [targetFinding], {
      baseScanId: 'scan_001',
      targetScanId: 'scan_002',
      previouslyResolvedFingerprints: resolvedSet,
    });

    assert.equal(comparison.summary.reappearedCount, 1);
    assert.equal(comparison.summary.newCount, 0);
    assert.equal(comparison.findings[0].status, 'REAPPEARED');
  });

  it('does NOT mark findings as RESOLVED if their page was not crawled in target scan scope', () => {
    const baseFindings = [
      {
        pageUrl: 'https://example.gov.sa/page-a',
        wcagId: '1.1.1',
        selector: 'img#hero',
        status: 'fail',
        severity: 'high',
      },
      {
        pageUrl: 'https://example.gov.sa/page-b-uncrawled',
        wcagId: '1.4.3',
        selector: 'p.contrast',
        status: 'fail',
        severity: 'medium',
      },
    ];

    // Target scan only crawled page-a; page-b was omitted due to crawl depth / limit
    const targetFindings: any[] = []; // Zero findings on page-a (resolved!)
    const targetCrawledUrls = ['https://example.gov.sa/page-a'];

    const comparison = compareScanFindings(baseFindings, targetFindings, {
      baseScanId: 'scan_001',
      targetScanId: 'scan_002',
      targetCrawledUrls,
      targetScanStatus: 'completed',
    });

    // Only page-a should be marked RESOLVED; page-b was never crawled in target
    assert.equal(comparison.summary.resolvedCount, 1);
    const resolved = comparison.findings.filter((f) => f.status === 'RESOLVED');
    assert.equal(resolved.length, 1);
    assert.equal(resolved[0].pageUrl, 'https://example.gov.sa/page-a');
  });

  it('does NOT mark any findings as RESOLVED if the target scan failed', () => {
    const baseFindings = [
      {
        pageUrl: 'https://example.gov.sa/portal',
        wcagId: '1.1.1',
        selector: 'img#hero',
        status: 'fail',
        severity: 'high',
      },
    ];

    const targetFindings: any[] = []; // Target scan aborted/failed before producing findings

    const comparison = compareScanFindings(baseFindings, targetFindings, {
      baseScanId: 'scan_001',
      targetScanId: 'scan_002',
      targetScanStatus: 'failed',
    });

    // Failed target scan must NOT trigger false positive RESOLVED
    assert.equal(comparison.summary.resolvedCount, 0);
  });

  it('prevents duplicate identical findings in the same scan', () => {
    const dup = {
      pageUrl: 'https://example.gov.sa/portal',
      wcagId: '1.1.1',
      ruleId: 'wcag-1.1.1',
      selector: 'img#hero',
      status: 'fail',
      severity: 'critical',
      message: 'Image missing alt attribute',
    };
    const comparison = compareScanFindings([dup, { ...dup }], [dup, { ...dup }], {
      baseScanId: 'scan_a',
      targetScanId: 'scan_b',
    });
    assert.equal(comparison.summary.totalBaseFindings, 1);
    assert.equal(comparison.summary.totalTargetFindings, 1);
    assert.equal(comparison.summary.persistentCount, 1);
  });

  it('rejects comparison across different websites (400) and different organizations (403)', () => {
    const base = {
      scanId: 'scan_1',
      hostname: 'site-a.gov.sa',
      entityId: 'entity-1',
      status: 'completed',
      startedAt: new Date('2026-11-01T10:00:00Z'),
      pages: [],
    };
    const diffSite = {
      ...base,
      scanId: 'scan_2',
      hostname: 'site-b.gov.sa',
    };
    const diffEntity = {
      ...base,
      scanId: 'scan_3',
      entityId: 'entity-2',
    };

    const resDiffSite = evaluateScanComparison(base, diffSite);
    assert.equal(resDiffSite.statusCode, 400);
    assert.equal(resDiffSite.body.code, 'DIFFERENT_WEBSITE');

    const resDiffEntity = evaluateScanComparison(base, diffEntity);
    assert.equal(resDiffEntity.statusCode, 403);
    assert.equal(resDiffEntity.body.code, 'CROSS_ENTITY_FORBIDDEN');
  });

  it('rejects incomplete or failed scans and extracts evidenceJson selectors with REAPPEARED history', () => {
    const baseScan = {
      scanId: 'scan_base',
      name: 'Baseline Audit',
      hostname: 'portal.gov.sa',
      entityId: 'entity-1',
      status: 'completed',
      auditMode: 'classic',
      maxDepth: 2,
      scoreA: 70.0,
      scoreAA: 80.0,
      scoreAAA: 50.0,
      startedAt: new Date('2026-11-01T10:00:00Z'),
      completedAt: new Date('2026-11-01T10:05:00Z'),
      pages: [
        {
          pageNumber: 1,
          url: 'https://portal.gov.sa/',
          screenshotPath: 'pages/1/screenshot.png',
          findings: [
            {
              ruleId: 'wcag-1.1.1',
              wcagId: '1.1.1',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Missing alt',
              howToVerify: 'Inspect img',
              evidenceJson: [{ selector: 'img#banner' }],
            },
            {
              ruleId: 'wcag-4.1.2',
              wcagId: '4.1.2',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Missing label',
              howToVerify: 'Inspect input',
              evidenceJson: [], // missing evidence selector handled safely
            },
          ],
        },
        {
          pageNumber: 2,
          url: 'https://portal.gov.sa/about',
          findings: [
            {
              ruleId: 'wcag-2.4.2',
              wcagId: '2.4.2',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Missing title',
              howToVerify: 'Check title',
              evidenceJson: [{ selector: 'title' }],
            },
          ],
        },
      ],
    };

    const failedScan = { ...baseScan, scanId: 'scan_failed', status: 'failed' };
    assert.equal(evaluateScanComparison(baseScan, failedScan).statusCode, 400);

    // Historical scan prior to baseScan where img#banner failed (then fixed before baseScan)
    const earlierScan = {
      ...baseScan,
      scanId: 'scan_earlier',
      startedAt: new Date('2026-10-20T10:00:00Z'),
      pages: [
        {
          pageNumber: 1,
          url: 'https://portal.gov.sa/',
          findings: [
            {
              ruleId: 'wcag-1.1.1',
              wcagId: '1.1.1',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Missing alt',
              howToVerify: 'Inspect img',
              evidenceJson: [{ selector: 'img#banner' }],
            },
          ],
        },
      ],
    };

    // Remove 1.1.1 from baseScan (so it was resolved in baseScan, then re-emerged in targetScan -> REAPPEARED)
    baseScan.pages[0].findings = baseScan.pages[0].findings.filter((f: any) => f.wcagId !== '1.1.1');

    // Target scan: only crawled page 1 (/about omitted!), img#banner regressed (REAPPEARED), 4.1.2 fixed (RESOLVED)
    const targetScan = {
      ...baseScan,
      scanId: 'scan_target',
      name: 'Latest Audit',
      auditMode: 'raawi-agent',
      scoreA: 85.0,
      scoreAA: 90.0,
      scoreAAA: 75.0,
      startedAt: new Date('2026-11-20T10:00:00Z'),
      completedAt: new Date('2026-11-20T10:05:00Z'),
      pages: [
        {
          pageNumber: 1,
          url: 'https://portal.gov.sa/',
          screenshotPath: 'pages/1/screenshot.png',
          findings: [
            {
              ruleId: 'wcag-1.1.1',
              wcagId: '1.1.1',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Missing alt',
              howToVerify: 'Inspect img',
              evidenceJson: [{ selector: 'img#banner' }],
            },
          ],
        },
      ],
    };

    const outcome = evaluateScanComparison(baseScan, targetScan, [earlierScan]);
    assert.equal(outcome.statusCode, 200);
    assert.equal(outcome.body.summary.scoreDeltaA, 15);
    assert.equal(outcome.body.summary.scoreDeltaAA, 10);
    assert.equal(outcome.body.summary.scoreDeltaAAA, 25);
    // 4.1.2 on / is RESOLVED, 2.4.2 on /about (omitted) is NOT marked RESOLVED
    assert.equal(outcome.body.summary.resolvedCount, 1);
    assert.equal(outcome.body.summary.reappearedCount, 1);
    assert.ok(outcome.body.compatibility.warnings.includes('AUDIT_MODE_MISMATCH'));
    assert.ok(outcome.body.compatibility.warnings.includes('COVERAGE_SCOPE_DIFFERS'));
  });
});
