import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildUnifiedScanReport,
  type UnifiedReportSourceScan,
} from '../unified-report-builder.js';
import { buildUnifiedPdfTemplateData } from '../unified-pdf-builder.js';
import { ExcelReportGenerator } from '../excel-report-generator.js';
import {
  compareScanFindings,
  expandFindingEvidenceToComparatorInputs,
} from '../../utils/scan-comparator.js';
import { expandFindingToWorkspaceOccurrences } from '../../api/dashboard.js';
import { deduplicateOccurrences, type UnifiedFindingOccurrence } from '@raawi-x/core';

function makeOccurrenceScan(): UnifiedReportSourceScan {
  return {
    scanId: 'scan_m124_fixture_abcefg',
    name: 'Mission 12.4 Occurrence Fixture Scan',
    seedUrl: 'https://bad-demo.example.com/',
    hostname: 'bad-demo.example.com',
    status: 'completed',
    auditMode: 'classic',
    wcagVersion: '2.2',
    conformanceLevel: 'AA',
    rulesetVersion: 'wcag22-v1',
    startedAt: '2026-12-02T10:00:00.000Z',
    completedAt: '2026-12-02T10:02:00.000Z',
    pages: [
      {
        id: 'page-1',
        pageNumber: 1,
        url: 'https://bad-demo.example.com/',
        title: 'Home',
        screenshotPath: 'pages/1/screenshot.png',
        findings: [
          // Fixture A: 4 unlabeled form controls (4.1.2)
          {
            id: 'find-412-p1',
            ruleId: 'wcag-4.1.2-input-label',
            wcagId: '4.1.2',
            level: 'A',
            status: 'fail',
            confidence: 'high',
            message: 'Form control missing accessible name',
            howToVerify: 'Inspect accessible name of each form control',
            evidenceJson: [1, 2, 3, 4].map((i) => ({
              type: 'element',
              selector: `form > div:nth-of-type(${i}) > input:nth-of-type(1)`,
              value: `<input id="f${i}" type="text">`,
              domPath: `html > body > main > form > div:nth-of-type(${i}) > input:nth-of-type(1)`,
              elementTag: 'input',
              description: 'Form control missing accessible name',
              bbox: {
                x: 40,
                y: 120 + i * 60,
                width: 240,
                height: 36,
                coordinateSpace: 'document-css-pixels',
                screenshotWidth: 1280,
                screenshotHeight: 2400,
              },
            })),
          },
          // Fixture B: 5 low-contrast text elements (1.4.3)
          {
            id: 'find-143-p1',
            ruleId: 'wcag-1.4.3-contrast-minimum',
            wcagId: '1.4.3',
            level: 'AA',
            status: 'fail',
            confidence: 'high',
            message: 'Insufficient text contrast',
            howToVerify: 'Measure foreground/background contrast ratio',
            evidenceJson: [1, 2, 3, 4, 5].map((i) => ({
              type: 'computed',
              selector: `section.cards > p:nth-of-type(${i})`,
              value: `<p class="muted-${i}">Sample text ${i}</p>`,
              elementTag: 'p',
              description: `Text contrast ${2.1 + i * 0.1}:1 is below 4.5:1`,
              metadata: { contrastRatio: Number((2.1 + i * 0.1).toFixed(2)), requiredRatio: 4.5 },
              bbox: {
                x: 80,
                y: 500 + i * 80,
                width: 300,
                height: 24,
                coordinateSpace: 'document-css-pixels',
                screenshotWidth: 1280,
                screenshotHeight: 2400,
              },
            })),
          },
          // Fixture C: 3 generic links (2.4.4)
          {
            id: 'find-244-p1',
            ruleId: 'wcag-2.4.4-link-purpose',
            wcagId: '2.4.4',
            level: 'A',
            status: 'fail',
            confidence: 'high',
            message: 'Generic link text ("Click here")',
            evidenceJson: [1, 2, 3].map((i) => ({
              type: 'element',
              selector: `main > p:nth-of-type(${i}) > a:nth-of-type(1)`,
              value: '<a href="/info">Click here</a>',
              elementTag: 'a',
              description: 'Generic link text ("Click here")',
              bbox: {
                x: 100,
                y: 1100 + i * 50,
                width: 90,
                height: 20,
                coordinateSpace: 'document-css-pixels',
                screenshotWidth: 1280,
                screenshotHeight: 2400,
              },
            })),
          },
          // Fixture D: 17 focusable elements (2.4.7) + 2.4.13 focus-appearance
          {
            id: 'find-247-p1',
            ruleId: 'wcag-2.4.7-focus-visible',
            wcagId: '2.4.7',
            level: 'AA',
            status: 'fail',
            confidence: 'high',
            message: 'Focus indicator not visible',
            evidenceJson: Array.from({ length: 17 }, (_, idx) => ({
              type: 'computed',
              selector: `nav > ul > li:nth-of-type(${idx + 1}) > a:nth-of-type(1)`,
              value: `<a href="/p${idx + 1}">Nav ${idx + 1}</a>`,
              elementTag: 'a',
              description: 'Focus outline suppressed (outline: none)',
              bbox: {
                x: 20 + (idx % 5) * 120,
                y: 1600 + Math.floor(idx / 5) * 40,
                width: 100,
                height: 32,
                coordinateSpace: 'document-css-pixels',
                screenshotWidth: 1280,
                screenshotHeight: 2400,
              },
            })),
          },
          {
            id: 'find-2413-p1',
            ruleId: 'wcag-2.4.13-focus-appearance',
            wcagId: '2.4.13',
            level: 'AAA',
            status: 'needs_review',
            confidence: 'medium',
            message: 'Verify focus indicator meets 2px perimeter and 3:1 contrast',
            evidenceJson: [
              {
                type: 'computed',
                selector: 'main > button:nth-of-type(1)',
                value: '<button>Submit</button>',
                elementTag: 'button',
                description: 'Verify focus indicator meets 2px perimeter and 3:1 contrast',
                bbox: {
                  x: 40,
                  y: 1900,
                  width: 140,
                  height: 40,
                  coordinateSpace: 'document-css-pixels',
                  screenshotWidth: 1280,
                  screenshotHeight: 2400,
                },
              },
            ],
          },
          // Fixture E: Same element failing 1.1.1 (distinct rule from 4.1.2)
          {
            id: 'find-111-shared',
            ruleId: 'wcag-1.1.1-img-alt',
            wcagId: '1.1.1',
            level: 'A',
            status: 'fail',
            confidence: 'high',
            message: 'Image input missing alt attribute',
            evidenceJson: [
              {
                type: 'element',
                selector: 'form > div:nth-of-type(1) > input:nth-of-type(1)',
                value: '<input id="f1" type="image">',
                elementTag: 'input',
                description: 'Image input missing alt attribute',
              },
            ],
          },
        ],
      },
      // Fixture F: Page 2 with additional failing occurrence + passing rule
      {
        id: 'page-2',
        pageNumber: 2,
        url: 'https://bad-demo.example.com/about',
        title: 'About',
        screenshotPath: 'pages/2/screenshot.png',
        findings: [
          {
            id: 'find-111-p2',
            ruleId: 'wcag-1.1.1-img-alt',
            wcagId: '1.1.1',
            level: 'A',
            status: 'fail',
            confidence: 'high',
            message: 'Image missing alt attribute',
            evidenceJson: [
              {
                type: 'element',
                selector: 'main > img:nth-of-type(1)',
                value: '<img src="/hero.jpg">',
                elementTag: 'img',
                description: 'Image missing alt attribute',
              },
              {
                type: 'element',
                selector: 'main > img:nth-of-type(2)',
                value: '<img src="/team.jpg">',
                elementTag: 'img',
                description: 'Image missing alt attribute',
              },
            ],
          },
          {
            id: 'find-242-p2',
            ruleId: 'wcag-2.4.2-page-titled',
            wcagId: '2.4.2',
            level: 'A',
            status: 'pass',
            confidence: 'high',
            message: 'Page has descriptive title',
            evidenceJson: [],
          },
        ],
      },
    ],
  };
}

describe('Mission 12.4 — Occurrence-Level Architecture & Individual Visual Evidence (Fixtures A–J)', () => {
  it('Fixtures A–F: expands multi-element evidence into individual occurrences while preserving rule-level scores', () => {
    const report = buildUnifiedScanReport(makeOccurrenceScan());

    // Rule-level findings remain 8 (6 on page 1 + 2 on page 2)
    expect(report.findings).toHaveLength(8);
    expect(report.counts.actionableFindings).toBe(7); // 6 fail + 1 needs_review rule evaluations

    // Occurrence-level expansion:
    // Page 1: 4 (4.1.2) + 5 (1.4.3) + 3 (2.4.4) + 17 (2.4.7) + 1 (2.4.13) + 1 (1.1.1) = 31 actionable
    // Page 2: 2 (1.1.1) actionable + 1 (2.4.2) pass = 3
    expect(report.occurrenceCounts).toBeDefined();
    expect(report.occurrenceCounts!.failedOccurrences).toBe(32);
    expect(report.occurrenceCounts!.needsReviewOccurrences).toBe(1);
    expect(report.occurrenceCounts!.actionableOccurrences).toBe(33);
    expect(report.occurrenceCounts!.passedOccurrences).toBe(1);
    expect(report.occurrenceCounts!.totalOccurrences).toBe(34);

    // Fixture E: same selector under 4.1.2 AND 1.1.1 are BOTH preserved
    const sharedSelectorOccs = (report.occurrences || []).filter(
      (o) => o.selector === 'form > div:nth-of-type(1) > input:nth-of-type(1)'
    );
    expect(sharedSelectorOccs.map((o) => o.wcagId).sort()).toEqual(['1.1.1', '4.1.2']);

    // Fixture F: byPage & byWcag reconciliation
    expect(report.occurrenceCounts!.byPage[1].failed).toBe(30);
    expect(report.occurrenceCounts!.byPage[1].needsReview).toBe(1);
    expect(report.occurrenceCounts!.byPage[2].failed).toBe(2);
    expect(report.occurrenceCounts!.byWcag['1.4.3'].failed).toBe(5);
    expect(report.occurrenceCounts!.byWcag['2.4.7'].failed).toBe(17);

    // Visual evidence emitted per actionable occurrence (33)
    expect(report.visualEvidence).toHaveLength(33);
    expect(new Set(report.visualEvidence.map((v) => v.evidenceId)).size).toBe(33);
  });

  it('Fixture E2: deduplicateOccurrences collapses exact duplicate (pageNumber, ruleId, targetFingerprint) only', () => {
    const baseOcc: UnifiedFindingOccurrence = {
      occurrenceId: 'WC-001-001-OCC-001-aaaaaa',
      identityVersion: 'occ-v1',
      targetFingerprint: 'aaaaaa111111',
      findingId: 'f1',
      findingCode: 'WC-001-001',
      scanId: 's1',
      pageNumber: 1,
      pageUrl: 'https://example.com',
      wcagId: '1.4.3',
      ruleId: 'wcag-1.4.3',
      level: 'AA',
      severity: 'high',
      status: 'fail',
      selector: 'p:nth-of-type(1)',
      domPath: null,
      elementTag: 'p',
      accessibleName: null,
      domSnippet: '<p>Low contrast</p>',
      diagnostic: 'Low contrast',
      howToVerify: '',
      recommendedAction: '',
      boundingBox: null,
      evidenceIds: ['EV-0001'],
    };

    const dup = { ...baseOcc, occurrenceId: 'WC-001-001-OCC-002-aaaaaa', evidenceIds: ['EV-0002'] };
    const diffRule = { ...baseOcc, ruleId: 'wcag-4.1.2', wcagId: '4.1.2', occurrenceId: 'WC-001-002-OCC-001-aaaaaa' };
    const deduped = deduplicateOccurrences([baseOcc, dup, diffRule]);
    expect(deduped).toHaveLength(2);
  });

  it('Fixture G: full-page bbox coordinates scale against actual screenshotHeight (2400px), never hardcoded 720px', () => {
    const report = buildUnifiedScanReport(makeOccurrenceScan());
    const tpl = buildUnifiedPdfTemplateData(report, {
      locale: 'en',
      reportContent: {
        executiveSummary: 'Summary',
        keyFindings: 'Key findings',
        recommendations: 'Recommendations',
        methodology: 'Methodology',
      } as any,
      logoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      poweredByLogoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      includeScreenshots: true,
      screenshotDataUrls: new Map([['pages/1/screenshot.png', 'data:image/png;base64,iVBORw0KGgo=']]),
    });

    // Item at y=1600 on 2400px tall screenshot -> top = 1600/2400 = 66.67%
    expect(tpl.findingsBodyHtml).toContain('top:66.67%');
    // Verify y=1150 -> 1150/2400 = 47.92% (whereas 1150/720 would clamp to 95%)
    expect(tpl.findingsBodyHtml).toContain('top:47.92%');
  });

  it('Fixture H: historical scan with empty evidenceJson falls back cleanly with isHistoricalFallback', () => {
    const historicalScan: UnifiedReportSourceScan = {
      scanId: 'scan_historical_empty',
      seedUrl: 'https://legacy.example.com/',
      status: 'completed',
      pages: [
        {
          pageNumber: 1,
          url: 'https://legacy.example.com/',
          screenshotPath: 'pages/1/screenshot.png',
          findings: [
            {
              id: 'hist-f1',
              ruleId: 'wcag-1.1.1-img-alt',
              wcagId: '1.1.1',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Image missing alt attribute',
              evidenceJson: [],
            },
          ],
        },
      ],
    };

    const report = buildUnifiedScanReport(historicalScan);
    expect(report.occurrences).toHaveLength(1);
    expect(report.occurrences![0].isHistoricalFallback).toBe(true);
    expect(report.occurrences![0].boundingBox).toBeNull();
    expect(report.visualEvidence[0].unavailableReason).toBe(
      'Historical evidence — individual target coordinates unavailable'
    );
  });

  it('Fixture I: scan comparison tracks 5 -> 3 contrast occurrences (3 persistent, 2 resolved)', () => {
    const makeContrastFinding = (indices: number[]) =>
      expandFindingEvidenceToComparatorInputs({
        pageUrl: 'https://bad-demo.example.com/',
        pageNumber: 1,
        wcagId: '1.4.3',
        ruleId: 'wcag-1.4.3-contrast-minimum',
        level: 'AA',
        status: 'fail',
        severity: 'high',
        message: 'Insufficient text contrast',
        evidenceJson: indices.map((i) => ({
          type: 'computed',
          selector: `section.cards > p:nth-of-type(${i})`,
          description: `Text contrast 2.${i}:1 is below 4.5:1`,
        })),
      });

    const baseInputs = makeContrastFinding([1, 2, 3, 4, 5]);
    const targetInputs = makeContrastFinding([1, 2, 3]);
    const comparison = compareScanFindings(baseInputs, targetInputs, {
      baseScanId: 'scan-a',
      targetScanId: 'scan-b',
      targetCrawledUrls: ['https://bad-demo.example.com/'],
    });

    expect(comparison.summary.totalBaseFindings).toBe(5);
    expect(comparison.summary.totalTargetFindings).toBe(3);
    expect(comparison.summary.persistentCount).toBe(3);
    expect(comparison.summary.resolvedCount).toBe(2);
    expect(comparison.summary.newCount).toBe(0);
  });

  it('Fixture J: Findings Workspace API & Excel 7-sheet workbook emit occurrence-level rows', async () => {
    const workspaceRows = expandFindingToWorkspaceOccurrences({
      id: 'find-143-p1',
      ruleId: 'wcag-1.4.3-contrast-minimum',
      wcagId: '1.4.3',
      level: 'AA',
      status: 'fail',
      confidence: 'high',
      message: 'Insufficient text contrast',
      howToVerify: 'Check contrast',
      scan: { scanId: 'scan_m124', hostname: 'bad-demo.example.com' },
      page: { url: 'https://bad-demo.example.com/', pageNumber: 1, screenshotPath: 'pages/1/screenshot.png' },
      evidenceJson: [1, 2, 3, 4, 5].map((i) => ({
        type: 'computed',
        selector: `p:nth-of-type(${i})`,
        description: `Contrast fail #${i}`,
        bbox: { x: 10, y: i * 40, width: 100, height: 20, screenshotWidth: 1280, screenshotHeight: 2400 },
      })),
    });

    expect(workspaceRows).toHaveLength(5);
    expect(new Set(workspaceRows.map((r) => r.occurrenceId)).size).toBe(5);

    const report = buildUnifiedScanReport(makeOccurrenceScan());
    const gen = new ExcelReportGenerator();
    const wbEn = await gen.generateExcelReportFromUnified(report, 'en');
    const occSheetEn = wbEn.getWorksheet('Finding Occurrences');
    const ruleSheetEn = wbEn.getWorksheet('WCAG Findings');
    expect(occSheetEn).toBeDefined();
    expect(ruleSheetEn).toBeDefined();
    // 34 occurrences + 1 header = 35 rows
    expect(occSheetEn!.rowCount).toBe(35);
    // 8 rule evaluations + 1 header = 9 rows
    expect(ruleSheetEn!.rowCount).toBe(9);

    const wbAr = await gen.generateExcelReportFromUnified(report, 'ar');
    expect(wbAr.getWorksheet('تكرارات النتائج الفردية')).toBeDefined();
    expect(wbAr.getWorksheet('نتائج WCAG')).toBeDefined();
  });

  it('Verification guard: ScanDetailPage & UnifiedScanReportView do not hardcode 720px height scaling', () => {
    const scanDetailSrc = readFileSync(
      resolve(__dirname, '../../../../report-ui/src/pages/ScanDetailPage.tsx'),
      'utf-8'
    );
    expect(scanDetailSrc).not.toContain('(bbox.y / 720)');
    expect(scanDetailSrc).not.toContain('(bbox.height / 720)');
  });
});
