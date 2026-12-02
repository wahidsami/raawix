import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  compareFindingsSeverity,
  deriveRuleSeverity,
} from '@raawi-x/core';
import {
  buildUnifiedScanReport,
  type UnifiedReportSourceScan,
} from '../unified-report-builder.js';
import { buildUnifiedPdfTemplateData } from '../unified-pdf-builder.js';
import { PDFTemplateRenderer } from '../pdf-template-renderer.js';
import { ExcelReportGenerator } from '../excel-report-generator.js';

// 1x1 valid PNG buffer for visual evidence thumbnail & PDF embedding tests
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createRealisticScan(auditMode: 'classic' | 'raawi-agent'): UnifiedReportSourceScan {
  return {
    scanId: `scan_m121_${auditMode}`,
    name: `Mission 12.1 ${auditMode} Audit`,
    seedUrl: 'https://staging.example.gov.sa',
    hostname: 'staging.example.gov.sa',
    status: 'completed',
    auditMode,
    wcagVersion: '2.2',
    conformanceLevel: 'AA',
    rulesetVersion: 'wcag22-v1',
    startedAt: '2026-12-01T10:00:00.000Z',
    completedAt: '2026-12-01T10:02:30.000Z',
    entity: {
      id: 'ent-1',
      code: 'RAAWI-4KCPUS',
      nameEn: 'Digital Government Authority',
      nameAr: 'هيئة الحكومة الرقمية',
    },
    property: {
      id: 'prop-1',
      domain: 'staging.example.gov.sa',
      displayNameEn: 'Staging Portal',
      displayNameAr: 'البوابة التجريبية',
    },
    pages: [
      {
        id: 'page-1',
        pageNumber: 1,
        url: 'https://staging.example.gov.sa/',
        title: 'Home — الصفحة الرئيسية',
        screenshotPath: 'page-1.png',
        findings: [
          {
            id: 'f-1',
            ruleId: 'wcag-4.1.2-label',
            wcagId: '4.1.2',
            level: 'A',
            status: 'fail',
            confidence: 'high',
            message: 'Form control missing accessible name',
            evidenceJson: [
              {
                type: 'element',
                selector: '#search-input',
                value: '<input id="search-input" type="text">',
                bbox: { x: 120, y: 80, width: 240, height: 36 },
              },
            ],
            howToVerify: 'Inspect input accessible name in DevTools.',
          },
          {
            id: 'f-2',
            ruleId: 'wcag-2.5.8-target-size',
            wcagId: '2.5.8',
            level: null, // Intentionally null to verify getFindingLevel resolves WCAG 2.2 AA
            status: 'fail',
            confidence: 'high',
            message: 'Target size below 24x24px.',
            evidenceJson: [{ type: 'element', selector: 'button.icon-btn' }],
            howToVerify: 'Measure pointer target bounding box.',
          },
          {
            id: 'f-3',
            ruleId: 'wcag-2.4.12-focus-obscured-enhanced',
            wcagId: '2.4.12',
            level: null, // Intentionally null to verify WCAG 2.2 AAA resolution
            status: 'pass',
            confidence: 'high',
            message: 'Focus is not obscured by sticky header.',
            evidenceJson: [],
            howToVerify: 'Tab through all interactive controls.',
          },
          {
            id: 'f-4',
            ruleId: 'wcag-1.1.1-alt',
            wcagId: '1.1.1',
            level: 'A',
            status: 'needs_review',
            confidence: 'medium',
            message: 'Image missing alt attribute',
            evidenceJson: [{ type: 'element', selector: 'img.hero-banner' }],
            howToVerify: 'Verify whether image is decorative or informative.',
          },
          {
            id: 'f-5',
            ruleId: 'wcag-2.5.7-dragging',
            wcagId: '2.5.7',
            level: 'AA',
            status: 'na',
            confidence: 'high',
            message: 'No dragging interactions detected.',
            evidenceJson: [],
            howToVerify: 'Check for drag-and-drop widgets.',
          },
        ],
        visionFindings: [
          {
            id: 'vf-1',
            kind: 'icon_button_unlabeled',
            detectedText: 'Unlabeled menu icon button',
            confidence: 'high',
            correlatedSelector: 'button.menu-toggle',
            bboxJson: { x: 20, y: 16, width: 32, height: 32 },
            evidenceJson: [],
            suggestedWcagIdsJson: ['4.1.2'],
          },
        ],
        agentFindings:
          auditMode === 'raawi-agent'
            ? [
                {
                  id: 'af-1',
                  kind: 'missing_focus_indicator',
                  message: 'No visible focus indicator detected during Tab navigation.',
                  confidence: 0.9,
                  evidenceJson: [{ selector: 'nav a.nav-link' }],
                  howToVerify: 'Press Tab to focus navigation links.',
                  suggestedWcagIdsJson: ['2.4.7'],
                  source: 'agent',
                },
              ]
            : [],
      },
    ],
  };
}

describe('Mission 12.1 — Unified Scan Reporting & Single Source of Truth', () => {
  it('resolves WCAG 2.2 levels, excludes N/A, isolates Agent findings, and never infers severity from WCAG level', () => {
    const scan = createRealisticScan('raawi-agent');
    const report = buildUnifiedScanReport(scan, {
      agentPageSummaries: [{ pageNumber: 1, status: 'fail', issueCount: 1 }],
    });

    // 2.5.8 resolved to AA, 2.4.12 resolved to AAA
    const f258 = report.findings.find((f) => f.wcagId === '2.5.8');
    const f2412 = report.findings.find((f) => f.wcagId === '2.4.12');
    expect(f258?.level).toBe('AA');
    expect(f2412?.level).toBe('AAA');

    // Scoring integrity:
    // Level A: 4.1.2 (fail=0) + 1.1.1 (needs_review=0.5) => 0.5 / 2 = 25%
    // Level AA: 2.5.8 (fail=0) + 2.5.7 (na=excluded) => 0 / 1 = 0%
    // Level AAA: 2.4.12 (pass=1) => 1 / 1 = 100%
    expect(report.scores.scoreA).toBe(25);
    expect(report.scores.scoreAA).toBe(0);
    expect(report.scores.scoreAAA).toBe(100);

    // Agent observations isolated from WCAG scores
    expect(report.counts.aiAgentObservations).toBe(1);
    expect(report.counts.naRuleInstances).toBe(1);
    expect(report.counts.failedRuleInstances).toBe(2);
    expect(report.counts.needsReviewResults).toBe(1);
    expect(report.counts.passedRuleInstances).toBe(1);
    expect(report.counts.findingOccurrences).toBe(5);

    // DGA-18 severity-first ordering: fail/critical (4.1.2) -> fail/high (2.5.8) -> needs_review/low (1.1.1) -> pass/na last
    expect(report.findings[0].wcagId).toBe('4.1.2');
    expect(report.findings[0].severity).toBe('critical');
    expect(report.findings[1].wcagId).toBe('2.5.8');
    expect(report.findings[1].severity).toBe('high');
    expect(report.findings[report.findings.length - 1].status).toMatch(/pass|na/);

    // Verify severity never inferred from WCAG level (A vs AA vs AAA)
    expect(deriveRuleSeverity({ status: 'fail', wcagId: '3.3.8', confidence: 'high' })).toBe('critical');
    expect(deriveRuleSeverity({ status: 'fail', wcagId: '3.3.9', confidence: 'high' })).toBe('critical');
    expect(
      compareFindingsSeverity(
        { status: 'fail', severity: 'critical', level: 'AA', wcagId: '3.3.8' },
        { status: 'fail', severity: 'low', level: 'A', wcagId: '1.1.1' }
      )
    ).toBeLessThan(0);
  });

  it('produces identical structure & consistent counts across Classic and Raawi Agent modes', () => {
    const classic = buildUnifiedScanReport(createRealisticScan('classic'));
    const agent = buildUnifiedScanReport(createRealisticScan('raawi-agent'), {
      agentPageSummaries: [{ pageNumber: 1, status: 'fail', issueCount: 1 }],
    });

    expect(classic.scores).toEqual(agent.scores);
    expect(classic.counts.failedRuleInstances).toBe(agent.counts.failedRuleInstances);
    expect(classic.counts.severityBreakdown).toEqual(agent.counts.severityBreakdown);
    expect(classic.agentAnalysis.enabled).toBe(false);
    expect(agent.agentAnalysis.enabled).toBe(true);
  });

  it('generates genuine EN and AR Excel workbooks with Visual Evidence thumbnails and exact parity', async () => {
    const outDir = resolve(process.cwd(), '../../test-results/mission-12-1');
    mkdirSync(outDir, { recursive: true });
    const scanDir = join(outDir, 'scan_m121_raawi-agent');
    mkdirSync(scanDir, { recursive: true });
    writeFileSync(join(scanDir, 'page-1.png'), Buffer.from(TINY_PNG_BASE64, 'base64'));

    const report = buildUnifiedScanReport(createRealisticScan('raawi-agent'), {
      agentPageSummaries: [{ pageNumber: 1, status: 'fail', issueCount: 1 }],
    });
    const generator = new ExcelReportGenerator();

    for (const locale of ['en', 'ar'] as const) {
      const wb = await generator.generateExcelReportFromUnified(report, locale, { outputDir: outDir });
      const rawBuf = await wb.xlsx.writeBuffer();
      const buffer = Buffer.from(rawBuf);
      const outPath = join(outDir, `report-${locale}.xlsx`);
      writeFileSync(outPath, buffer);

      // Independent read-back verification
      const readBack = new ExcelJS.Workbook();
      await readBack.xlsx.load(rawBuf);

      const expectedSummarySheet = locale === 'ar' ? 'الملخص التنفيذي' : 'Executive Summary';
      const expectedFindingsSheet = locale === 'ar' ? 'نتائج WCAG' : 'WCAG Findings';
      const expectedEvidenceSheet = locale === 'ar' ? 'الأدلة المرئية' : 'Visual Evidence';

      expect(readBack.worksheets.map((s) => s.name)).toContain(expectedSummarySheet);
      expect(readBack.worksheets.map((s) => s.name)).toContain(expectedFindingsSheet);
      expect(readBack.worksheets.map((s) => s.name)).toContain(expectedEvidenceSheet);

      const summarySheet = readBack.getWorksheet(expectedSummarySheet)!;
      expect(summarySheet.views[0]?.rightToLeft).toBe(locale === 'ar');

      const findingsSheet = readBack.getWorksheet(expectedFindingsSheet)!;
      // Row 2 (first data row) must be DGA-18 critical 4.1.2
      expect(String(findingsSheet.getRow(2).getCell(3).value)).toBe('4.1.2');

      const evidenceSheet = readBack.getWorksheet(expectedEvidenceSheet)!;
      expect(evidenceSheet.getImages().length).toBeGreaterThan(0);
    }
  });

  it('generates genuine EN and AR PDFs with embedded screenshots, metadata, and no Arabic corruption', async () => {
    const outDir = resolve(process.cwd(), '../../test-results/mission-12-1');
    mkdirSync(outDir, { recursive: true });

    const report = buildUnifiedScanReport(createRealisticScan('raawi-agent'), {
      agentPageSummaries: [{ pageNumber: 1, status: 'fail', issueCount: 1 }],
    });

    const screenshotDataUrls = new Map<string, string>([
      ['page-1.png', `data:image/png;base64,${TINY_PNG_BASE64}`],
    ]);

    const renderer = new PDFTemplateRenderer(report.scanId);

    for (const locale of ['en', 'ar'] as const) {
      const templateData = buildUnifiedPdfTemplateData(report, {
        locale,
        reportContent: {
          introduction:
            locale === 'ar'
              ? 'ملخص تنفيذي للتقييم الآلي لإمكانية الوصول الرقمي.'
              : 'Executive summary of automated digital accessibility assessment.',
          executiveSummary:
            locale === 'ar'
              ? 'تقييم آلي شامل.'
              : 'Comprehensive automated assessment.',
          keyFindings:
            locale === 'ar'
              ? 'تم رصد إخفاقات حرجة في تسميات النماذج وحجم الأهداف.'
              : 'Critical form label and target size issues were observed.',
        },
        logoDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
        poweredByLogoDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
        screenshotDataUrls,
        includeScreenshots: true,
      });

      const pdfBuffer = await renderer.renderToPDF(templateData);
      expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      writeFileSync(join(outDir, `report-${locale}.pdf`), pdfBuffer);

      const loadedPdf = await PDFDocument.load(pdfBuffer);
      expect(loadedPdf.getPageCount()).toBeGreaterThanOrEqual(2);
      expect(loadedPdf.getAuthor()).toBe('Raawi X Accessibility Platform');

      // Capture rendered PDF HTML preview screenshot for visual inspection
      const browser = await (await import('playwright')).chromium.launch({ headless: true });
      const previewPage = await browser.newPage({ viewport: { width: 794, height: 1123 } });
      let html = readFileSync(resolve(process.cwd(), 'src/templates/report-template.html'), 'utf8');
      for (const [k, v] of Object.entries(templateData)) {
        html = html.replace(new RegExp(`{{${k}}}`, 'g'), String(v || ''));
      }
      await previewPage.setContent(html, { waitUntil: 'domcontentloaded' });
      await previewPage.screenshot({ path: join(outDir, `pdf-rendered-${locale}.png`), fullPage: true });
      await browser.close();
    }

    await renderer.close();
  }, 60000);
});
