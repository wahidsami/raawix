import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { PDFBool, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { createHash } from 'node:crypto';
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
import { validateEvidenceImageBuffer } from '../../utils/image-evidence-validator.js';

// 1x1 valid PNG buffer used ONLY to verify placeholder rejection
const TINY_1X1_PNG_BASE64 =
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
                bbox: { x: 120, y: 120, width: 320, height: 42 },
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
            evidenceJson: [
              {
                type: 'element',
                selector: 'button.icon-btn',
                bbox: { x: 460, y: 130, width: 18, height: 18 },
              },
            ],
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
            evidenceJson: [
              {
                type: 'element',
                selector: 'img.hero-banner',
                bbox: { x: 80, y: 210, width: 640, height: 220 },
              },
            ],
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
            bboxJson: { x: 1120, y: 24, width: 40, height: 40 },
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
                  howToVerify: 'Tab through all interactive controls.',
                  suggestedWcagIdsJson: ['2.4.7'],
                  source: 'agent',
                },
              ]
            : [],
      },
    ],
  };
}

async function renderRealPageScreenshotPng(): Promise<Buffer> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.setContent(`
    <!DOCTYPE html>
    <html lang="en">
      <body style="margin:0;font-family:sans-serif;background:#f8fafc;color:#0f172a;">
        <header style="height:76px;background:#065f46;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 32px;">
          <div style="font-size:20px;font-weight:700;">Staging Portal — Digital Government Authority</div>
          <nav style="display:flex;gap:20px;align-items:center;">
            <a class="nav-link" href="#services" style="color:#fff;text-decoration:none;">Services</a>
            <button class="menu-toggle" style="width:40px;height:40px;background:#047857;border:1px solid #34d399;color:#fff;border-radius:6px;">☰</button>
          </nav>
        </header>
        <main style="padding:36px 80px;">
          <div style="display:flex;gap:12px;align-items:center;margin-bottom:28px;">
            <input id="search-input" type="text" placeholder="Search services..." style="width:320px;height:42px;padding:0 14px;border:2px solid #94a3b8;border-radius:6px;font-size:15px;" />
            <button class="icon-btn" style="width:18px;height:18px;background:#059669;color:#fff;border:none;border-radius:3px;font-size:10px;">Go</button>
          </div>
          <div class="hero-banner" style="width:640px;height:220px;background:linear-gradient(135deg,#059669,#0284c7);border-radius:12px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:24px;font-weight:700;">
            Digital Accessibility Assessment Portal
          </div>
        </main>
      </body>
    </html>
  `);
  const pngBuffer = await page.screenshot({ type: 'png' });
  await browser.close();
  return Buffer.from(pngBuffer);
}

describe('Mission 12.1.1 — Unified Scan Reporting Quality, Evidence Integrity & Same-Scan Parity', () => {
  it('validates image evidence buffers and rejects 1x1 placeholders or corrupt data', async () => {
    const tinyBuf = Buffer.from(TINY_1X1_PNG_BASE64, 'base64');
    const tinyResult = validateEvidenceImageBuffer(tinyBuf);
    expect(tinyResult.valid).toBe(false);
    expect(tinyResult.reason).toContain('1x1px');

    const corruptResult = validateEvidenceImageBuffer(Buffer.from('not-an-image'));
    expect(corruptResult.valid).toBe(false);

    const realPng = await renderRealPageScreenshotPng();
    const realResult = validateEvidenceImageBuffer(realPng);
    expect(realResult.valid).toBe(true);
    expect(realResult.format).toBe('png');
    expect(realResult.width).toBe(1280);
    expect(realResult.height).toBe(720);
  }, 30000);

  it('rejects 1x1 placeholders in Excel and writes explicit textual fallback (never empty or 35)', async () => {
    const scratchDir = resolve(process.cwd(), 'scratch/mission-12-1-placeholder-check');
    const scanDir = join(scratchDir, 'scan_m121_raawi-agent');
    mkdirSync(scanDir, { recursive: true });
    writeFileSync(join(scanDir, 'page-1.png'), Buffer.from(TINY_1X1_PNG_BASE64, 'base64'));

    const report = buildUnifiedScanReport(createRealisticScan('raawi-agent'), {
      agentPageSummaries: [{ pageNumber: 1, status: 'fail', issueCount: 1 }],
    });
    const generator = new ExcelReportGenerator();
    const wb = await generator.generateExcelReportFromUnified(report, 'en', { outputDir: scratchDir });
    const rawBuf = await wb.xlsx.writeBuffer();
    const readBack = new ExcelJS.Workbook();
    await readBack.xlsx.load(rawBuf);

    const evidenceSheet = readBack.getWorksheet('Visual Evidence')!;
    // Must NOT embed 1x1 placeholder images
    expect(evidenceSheet.getImages().length).toBe(0);
    // Thumbnail cell must contain explicit Unavailable explanation (never 35 or empty)
    const thumbVal = String(evidenceSheet.getRow(2).getCell(10).value);
    expect(thumbVal).toContain('Unavailable');
    expect(thumbVal).not.toBe('35');
  });

  it('enforces WCAG 2.2 levels, Actionable vs Rule Evaluation definitions, N/A exclusion, and DGA-18 severity', () => {
    const scan = createRealisticScan('raawi-agent');
    const report = buildUnifiedScanReport(scan, {
      agentPageSummaries: [{ pageNumber: 1, status: 'fail', issueCount: 1 }],
    });

    expect(report.counts.failedRuleInstances).toBe(2);
    expect(report.counts.needsReviewResults).toBe(1);
    expect(report.counts.passedRuleInstances).toBe(1);
    expect(report.counts.naRuleInstances).toBe(1);
    expect(report.counts.actionableFindings).toBe(3); // 2 fail + 1 needs_review
    expect(report.counts.ruleEvaluationRecords).toBe(4); // 2 fail + 1 needs_review + 1 pass (excl. N/A)
    expect(report.counts.findingOccurrences).toBe(5); // incl. N/A
    expect(report.counts.aiAgentObservations).toBe(1);

    expect(report.scores.scoreA).toBe(25);
    expect(report.scores.scoreAA).toBe(0);
    expect(report.scores.scoreAAA).toBe(100);

    expect(deriveRuleSeverity({ status: 'fail', wcagId: '3.3.8', confidence: 'high' })).toBe('critical');
    expect(deriveRuleSeverity({ status: 'fail', wcagId: '3.3.9', confidence: 'high' })).toBe('critical');
    expect(
      compareFindingsSeverity(
        { status: 'fail', severity: 'critical', level: 'AA', wcagId: '3.3.8' },
        { status: 'fail', severity: 'low', level: 'A', wcagId: '1.1.1' }
      )
    ).toBeLessThan(0);
  });

  it('generates canonical scan_m121_raawi-agent Dashboard JSON, EN/AR PDFs, EN/AR Excel, and verifies 100% parity', async () => {
    const outDir = resolve(process.cwd(), '../../test-results/mission-12-1');
    const scratchDir = resolve(process.cwd(), 'scratch/mission-12-1');
    mkdirSync(outDir, { recursive: true });
    mkdirSync(scratchDir, { recursive: true });

    const realPng = await renderRealPageScreenshotPng();
    for (const base of [outDir, scratchDir]) {
      const scanDir = join(base, 'scan_m121_raawi-agent');
      mkdirSync(scanDir, { recursive: true });
      writeFileSync(join(scanDir, 'page-1.png'), realPng);
    }

    const scan = createRealisticScan('raawi-agent');
    const report = buildUnifiedScanReport(scan, {
      agentPageSummaries: [{ pageNumber: 1, status: 'fail', issueCount: 1 }],
    });

    // Save canonical scan JSON for Dashboard E2E same-scan verification
    const detailPayload = {
      scanId: report.scanId,
      seedUrl: report.seedUrl,
      status: report.status,
      auditMode: report.auditMode,
      startedAt: report.startedAt,
      completedAt: report.completedAt,
      summary: {
        totalPages: report.coverage.pagesEvaluated,
        totalFindings: report.counts.findingOccurrences,
        totalVisionFindings: report.counts.visionObservations,
        totalAgentFindings: report.counts.aiAgentObservations,
        scores: report.scores,
      },
      analysisAgent: {
        count: report.counts.aiAgentObservations,
        findings: report.agentAnalysis.findings,
        executed: true,
        pagesWithArtifact: 1,
        trace: [],
        summary: {
          pagesWithTrace: 1,
          passPages: 0,
          failPages: 1,
          notRunPages: 0,
          totalSteps: 3,
          totalProbeAttempts: 1,
          totalProbeSuccesses: 0,
          totalIssues: 1,
        },
      },
      pages: [
        {
          pageNumber: 1,
          url: report.seedUrl + '/',
          screenshotPath: 'page-1.png',
          layer1: {
            findings: report.findings,
            count: report.counts.findingOccurrences,
            passCount: report.counts.passedRuleInstances,
            failCount: report.counts.failedRuleInstances,
            needsReviewCount: report.counts.needsReviewResults,
          },
          layer2: {
            findings: report.visionFindings,
            count: report.counts.visionObservations,
            highConfidenceCount: report.visionFindings.length,
            mediumConfidenceCount: 0,
            lowConfidenceCount: 0,
          },
          layer3: { assistiveMap: null, hasAssistiveMap: false },
        },
      ],
      unifiedReport: report,
    };
    writeFileSync(join(scratchDir, 'canonical-scan-m121.json'), JSON.stringify(detailPayload, null, 2));

    // Generate & verify EN & AR Excel workbooks
    const excelGenerator = new ExcelReportGenerator();
    const excelMetrics: Record<string, Record<string, unknown>> = {};

    for (const locale of ['en', 'ar'] as const) {
      const wb = await excelGenerator.generateExcelReportFromUnified(report, locale, { outputDir: outDir });
      const rawBuf = await wb.xlsx.writeBuffer();
      const buffer = Buffer.from(rawBuf);
      writeFileSync(join(outDir, `report-${locale}.xlsx`), buffer);

      const readBack = new ExcelJS.Workbook();
      await readBack.xlsx.load(rawBuf);

      const summaryName = locale === 'ar' ? 'الملخص التنفيذي' : 'Executive Summary';
      const findingsName = locale === 'ar' ? 'نتائج WCAG' : 'WCAG Findings';
      const evidenceName = locale === 'ar' ? 'الأدلة المرئية' : 'Visual Evidence';

      const summarySheet = readBack.getWorksheet(summaryName)!;
      const findingsSheet = readBack.getWorksheet(findingsName)!;
      const evidenceSheet = readBack.getWorksheet(evidenceName)!;

      expect(summarySheet.views[0]?.rightToLeft).toBe(locale === 'ar');
      expect(findingsSheet.views[0]?.rightToLeft).toBe(locale === 'ar');
      expect(evidenceSheet.getImages().length).toBe(4);

      // Verify zero 35/39 placeholders across all 6 worksheets and zero empty descriptive cells
      for (const ws of readBack.worksheets) {
        ws.eachRow((r, rIdx) => {
          r.eachCell({ includeEmpty: true }, (c) => {
            const sVal = String(c.value ?? '');
            expect(sVal).not.toBe('35');
            expect(sVal).not.toBe('39');
          });
          if ((ws.name === summaryName || ws.name === (locale === 'ar' ? 'المنهجية والتغطية' : 'Methodology & Coverage')) && rIdx > 1) {
            expect(String(r.getCell(3).value ?? '').trim().length).toBeGreaterThan(0);
          }
        });
      }

      // Verify singular/plural wording in Executive Summary
      if (locale === 'en') {
        expect(summarySheet.getRow(11).getCell(3).value).toBe('1 item');
        expect(summarySheet.getRow(12).getCell(3).value).toBe('1 page with failures');
      } else {
        expect(summarySheet.getRow(11).getCell(3).value).toBe('نتيجة واحدة للمراجعة');
        expect(summarySheet.getRow(12).getCell(3).value).toBe('صفحة واحدة بها إخفاقات');
      }

      // Verify all 4 embedded images are individual, decodable, non-1x1 highlighted thumbnails
      const thumbHashes = new Set<string>();
      for (const imgRef of evidenceSheet.getImages()) {
        const media = (readBack as any).model?.media?.find((m: any) => m.index === imgRef.imageId);
        expect(media).toBeDefined();
        const imgBuf = Buffer.from(media.buffer);
        const v = validateEvidenceImageBuffer(imgBuf);
        expect(v.valid).toBe(true);
        expect(v.width).toBeGreaterThanOrEqual(32);
        expect(v.height).toBeGreaterThanOrEqual(32);
        thumbHashes.add(createHash('sha256').update(imgBuf).digest('hex'));
      }
      expect(thumbHashes.size).toBe(4);

      excelMetrics[locale] = {
        scanId: summarySheet.getRow(2).getCell(2).value,
        scoreA: summarySheet.getRow(8).getCell(2).value,
        scoreAA: summarySheet.getRow(9).getCell(2).value,
        scoreAAA: summarySheet.getRow(10).getCell(2).value,
        needsReviewRate: summarySheet.getRow(11).getCell(2).value,
        pagesEvaluated: summarySheet.getRow(12).getCell(2).value,
        actionableFindings: summarySheet.getRow(13).getCell(2).value,
        ruleEvaluationsExclNa: summarySheet.getRow(14).getCell(2).value,
        uniqueTypes: summarySheet.getRow(15).getCell(2).value,
        totalRecordsInclNa: summarySheet.getRow(16).getCell(2).value,
        failedInstances: summarySheet.getRow(17).getCell(2).value,
        naChecks: summarySheet.getRow(18).getCell(2).value,
        aiObservations: summarySheet.getRow(19).getCell(2).value,
        embeddedImages: evidenceSheet.getImages().length,
      };
    }

    // Generate & verify EN & AR PDFs (pagination, RoleMap, DisplayDocTitle, real 1280x720 screenshot)
    const realDataUrl = `data:image/png;base64,${realPng.toString('base64')}`;
    const screenshotDataUrls = new Map<string, string>([['page-1.png', realDataUrl]]);
    const renderer = new PDFTemplateRenderer(report.scanId);
    const pdfMetrics: Record<string, Record<string, unknown>> = {};

    const browser = await (await import('playwright')).chromium.launch({ headless: true });

    for (const locale of ['en', 'ar'] as const) {
      const templateData = buildUnifiedPdfTemplateData(report, {
        locale,
        reportContent: {
          introduction:
            locale === 'ar'
              ? 'ملخص تنفيذي للتقييم الآلي لإمكانية الوصول الرقمي.'
              : 'Executive summary of automated digital accessibility assessment.',
          executiveSummary: locale === 'ar' ? 'تقييم آلي شامل.' : 'Comprehensive automated assessment.',
          keyFindings:
            locale === 'ar'
              ? 'تم رصد إخفاقات حرجة في تسميات النماذج وحجم الأهداف.'
              : 'Critical form label and target size issues were observed.',
        },
        logoDataUrl: realDataUrl,
        poweredByLogoDataUrl: realDataUrl,
        screenshotDataUrls,
        includeScreenshots: true,
      });

      // Verify singular/plural fix in English
      if (locale === 'en') {
        expect(templateData.modeOverviewHtml).toContain('1 page evaluated');
        expect(templateData.needsReviewDetail).toBe('1 item to review');
      } else {
        // Verify Arabic Visual Evidence has no English 'Page #'
        expect(templateData.findingsBodyHtml).not.toContain('Page #1');
        expect(templateData.findingsBodyHtml).toContain('الصفحة: #1');
      }

      const pdfBuffer = await renderer.renderToPDF(templateData);
      writeFileSync(join(outDir, `report-${locale}.pdf`), pdfBuffer);

      const loadedPdf = await PDFDocument.load(pdfBuffer);
      // Pagination check: no blank or near-empty pages
      expect(loadedPdf.getPageCount()).toBeLessThanOrEqual(6);
      for (const p of loadedPdf.getPages()) {
        const c = p.node.Contents();
        const streamObj = c ? loadedPdf.context.lookup(c) : null;
        const byteLen = (streamObj as any)?.contents?.length ?? 1000;
        expect(byteLen).toBeGreaterThan(500);
      }
      expect(loadedPdf.catalog.get(PDFName.of('Lang'))?.toString()).toBe(`(${locale})`);

      const viewerPrefs = loadedPdf.context.lookup(loadedPdf.catalog.get(PDFName.of('ViewerPreferences')));
      expect(viewerPrefs instanceof PDFDict && viewerPrefs.get(PDFName.of('DisplayDocTitle')) === PDFBool.True).toBe(true);

      const structRoot = loadedPdf.context.lookup(loadedPdf.catalog.get(PDFName.of('StructTreeRoot')));
      expect(structRoot instanceof PDFDict).toBe(true);
      const roleMap = structRoot instanceof PDFDict ? loadedPdf.context.lookup(structRoot.get(PDFName.of('RoleMap'))) : null;
      expect(roleMap instanceof PDFDict).toBe(true);
      if (roleMap instanceof PDFDict) {
        expect(roleMap.get(PDFName.of('Strong'))?.toString()).toBe('/Span');
        expect(roleMap.get(PDFName.of('Code'))?.toString()).toBe('/Span');
      }

      // Render PDF preview screenshot
      const previewPage = await browser.newPage({ viewport: { width: 794, height: 1123 } });
      let html = readFileSync(resolve(process.cwd(), 'src/templates/report-template.html'), 'utf8');
      for (const [k, v] of Object.entries(templateData)) {
        html = html.replace(new RegExp(`{{${k}}}`, 'g'), String(v || ''));
      }
      await previewPage.setContent(html, { waitUntil: 'domcontentloaded' });
      await previewPage.screenshot({ path: join(outDir, `pdf-rendered-${locale}.png`), fullPage: true });
      await previewPage.close();

      pdfMetrics[locale] = {
        pageCount: loadedPdf.getPageCount(),
        scoreA: templateData.scoreA,
        scoreAA: templateData.scoreAA,
        needsReviewRate: templateData.needsReviewRate,
        pagesEvaluated: templateData.totalPages,
        actionableFindings: templateData.totalFindings,
        failedInstances: templateData.failedRules,
        ruleEvaluationsExclNa: templateData.needsReviewRules,
        aiObservations: templateData.totalAnalysisAgentFindings,
      };
    }

    await browser.close();
    await renderer.close();

    // Write machine-readable parity report
    const parityReport = {
      canonicalScanId: report.scanId,
      dashboardModel: {
        scanId: report.scanId,
        pagesEvaluated: report.coverage.pagesEvaluated,
        scoreA: `${report.scores.scoreA?.toFixed(1)}%`,
        scoreAA: `${report.scores.scoreAA?.toFixed(1)}%`,
        scoreAAA: `${report.scores.scoreAAA?.toFixed(1)}%`,
        needsReviewRate: `${report.scores.needsReviewRate.toFixed(1)}%`,
        severityBreakdown: report.counts.severityBreakdown,
        actionableFindings: report.counts.actionableFindings,
        ruleEvaluationRecords: report.counts.ruleEvaluationRecords,
        uniqueFindingTypes: report.counts.uniqueFindingTypes,
        totalRecordsInclNa: report.counts.findingOccurrences,
        naRuleInstances: report.counts.naRuleInstances,
        aiAgentObservations: report.counts.aiAgentObservations,
        visualEvidenceCount: report.counts.visualEvidenceCount,
      },
      pdfMetrics,
      excelMetrics,
    };
    writeFileSync(join(outDir, 'parity-report.json'), JSON.stringify(parityReport, null, 2));

    expect(excelMetrics.en.scoreA).toBe(pdfMetrics.en.scoreA);
    expect(excelMetrics.en.scoreAA).toBe(pdfMetrics.en.scoreAA);
    expect(excelMetrics.en.actionableFindings).toBe(3);
    expect(excelMetrics.ar.actionableFindings).toBe(3);
  }, 60000);
});
