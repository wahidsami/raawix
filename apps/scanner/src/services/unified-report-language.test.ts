import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { UnifiedScanReport } from '@raawi-x/core';
import { resolveReportLocale } from '../utils/report-locale.js';
import { ExcelReportGenerator } from './excel-report-generator.js';
import { buildUnifiedPdfTemplateData } from './unified-pdf-builder.js';
import { PDFTemplateRenderer } from './pdf-template-renderer.js';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function makeUnifiedReportFixture(): UnifiedScanReport {
  return {
    schemaVersion: '1.0.0',
    scanId: 'scan_lang_ctrl_01',
    auditMode: 'classic',
    status: 'completed',
    startedAt: '2026-12-05T00:00:00.000Z',
    completedAt: '2026-12-05T00:02:00.000Z',
    seedUrl: 'https://example.com',
    hostname: 'example.com',
    entity: null,
    property: null,
    scores: {
      scoreA: 75,
      scoreAA: 80,
      scoreAAA: null,
      needsReviewRate: 10,
      totalRulesEvaluated: 10,
      aCounts: { passed: 6, failed: 2, needsReview: 0, total: 8 },
      aaCounts: { passed: 8, failed: 2, needsReview: 0, total: 10 },
      aaaCounts: { passed: 0, failed: 0, needsReview: 0, total: 0 },
    },
    coverage: {
      pagesEvaluated: 1,
      pagesWithFailures: 1,
      pagesWithVision: 0,
      pagesWithAgent: 0,
      pageSummaries: [],
      authentication: { status: 'unauthenticated', method: 'none', message: 'Public scan' },
    },
    counts: {
      totalRuleEvaluations: 10,
      ruleEvaluationRecords: 10,
      failedRuleInstances: 2,
      needsReviewResults: 0,
      needsReviewRuleInstances: 0,
      passedRuleInstances: 8,
      naRuleInstances: 0,
      actionableFindings: 2,
      findingOccurrences: 1,
      uniqueFindingTypes: 1,
      visualEvidenceItems: 0,
      aiVisionObservations: 0,
      aiAgentObservations: 0,
      severityBreakdown: { critical: 1, high: 0, moderate: 0, low: 0, info: 0, totalNonPass: 1 },
      definitions: [],
    },
    occurrenceCounts: {
      totalOccurrences: 1,
      actionableOccurrences: 1,
      failedOccurrences: 1,
      needsReviewOccurrences: 0,
      passedOccurrences: 0,
      naOccurrences: 0,
    },
    findings: [],
    occurrences: [
      {
        occurrenceId: 'OCC-001',
        identityVersion: 'occ-v1',
        targetFingerprint: 'fp-1',
        findingId: 'f1',
        findingCode: 'WC-1-1',
        scanId: 'scan_lang_ctrl_01',
        pageNumber: 1,
        pageUrl: 'https://example.com/ar',
        wcagId: '4.1.2',
        ruleId: 'wcag-4.1.2-button-name',
        level: 'A',
        severity: 'critical',
        status: 'fail',
        selector: 'button.submit',
        domPath: 'body > button.submit',
        elementTag: 'button',
        accessibleName: null,
        domSnippet: '<button class="submit"></button>',
        diagnostic: 'Button has no accessible name',
        howToVerify: 'Inspect accessible name',
        recommendedAction: 'Add aria-label or visible button text.',
        boundingBox: null,
        evidenceIds: [],
      },
    ],
    visionFindings: [],
    agentAnalysis: { enabled: false, observationCount: 0, pagesEvaluatedWithAgent: 0, findings: [], pageSummaries: [] },
    visualEvidence: [],
    recommendations: [],
    severityBreakdown: { critical: 1, high: 0, moderate: 0, low: 0, info: 0, totalNonPass: 1 },
    methodology: {
      standard: 'WCAG 2.2',
      wcagVersion: '2.2',
      conformanceLevel: 'AA',
      technologiesReliedUpon: ['HTML', 'CSS'],
      limitationsEn: ['Automated scans do not replace manual audits.'],
      limitationsAr: ['لا يغني الفحص الآلي عن التدقيق اليدوي.'],
      disclaimerEn: 'Automated scores do not constitute WCAG certification.',
      disclaimerAr: 'لا تمثل النتائج الآلية شهادة امتثال كاملة.',
    },
    localization: { supportedLocales: ['en', 'ar'], technicalEvidencePreserved: true },
  } as unknown as UnifiedScanReport;
}

describe('BASIR-UNIFIED-REPORT-LANGUAGE-CONTROL-01', () => {
  it('1. resolves explicit selection over dashboard default and falls back cleanly', () => {
    expect(resolveReportLocale('ar', 'en')).toBe('ar');
    expect(resolveReportLocale('en', 'ar')).toBe('en');
    expect(resolveReportLocale(undefined, 'ar')).toBe('ar');
    expect(resolveReportLocale(undefined, 'en')).toBe('en');
    expect(resolveReportLocale(null, null)).toBe('en');
  });

  it('2. generates concurrent English and Arabic Excel workbooks without cross-request leakage', async () => {
    const report = makeUnifiedReportFixture();
    const generator = new ExcelReportGenerator();

    const [enWb, arWb] = await Promise.all([
      generator.generateExcelReportFromUnified(report, 'en'),
      generator.generateExcelReportFromUnified(report, 'ar'),
    ]);

    expect(enWb.worksheets[0].name).toBe('Executive Summary');
    expect(enWb.worksheets[0].views?.[0]?.rightToLeft).toBe(false);

    expect(arWb.worksheets[0].name).toBe('الملخص التنفيذي');
    expect(arWb.worksheets[0].views?.[0]?.rightToLeft).toBe(true);
  });

  it('3. generates concurrent English and Arabic Executive (A4 Landscape) and Technical (A4 Portrait) PDFs without leakage', async () => {
    const report = makeUnifiedReportFixture();
    const renderer = new PDFTemplateRenderer('scan_lang_ctrl_01');
    try {
      const execEnData = buildUnifiedPdfTemplateData(report, {
        locale: 'en',
        profile: 'executive',
        reportContent: { introduction: 'EN intro', executiveSummary: 'EN', keyFindings: 'EN findings' },
        logoDataUrl: TINY_PNG,
        poweredByLogoDataUrl: TINY_PNG,
        includeScreenshots: false,
      });
      const execArData = buildUnifiedPdfTemplateData(report, {
        locale: 'ar',
        profile: 'executive',
        reportContent: { introduction: 'مقدمة عربية', executiveSummary: 'ملخص', keyFindings: 'نتائج عربية' },
        logoDataUrl: TINY_PNG,
        poweredByLogoDataUrl: TINY_PNG,
        includeScreenshots: false,
      });
      const techArData = buildUnifiedPdfTemplateData(report, {
        locale: 'ar',
        profile: 'technical',
        reportContent: { introduction: 'مقدمة تقنية', executiveSummary: 'ملخص', keyFindings: 'نتائج تقنية' },
        logoDataUrl: TINY_PNG,
        poweredByLogoDataUrl: TINY_PNG,
        includeScreenshots: false,
      });

      expect(execEnData.direction).toBe('ltr');
      expect(execArData.direction).toBe('rtl');
      expect(techArData.direction).toBe('rtl');

      const [execEnBuf, execArBuf, techArBuf] = await Promise.all([
        renderer.renderToPDF(execEnData),
        renderer.renderToPDF(execArData),
        renderer.renderToPDF(techArData),
      ]);

      const execEnSize = (await PDFDocument.load(execEnBuf)).getPage(0).getSize();
      const execArSize = (await PDFDocument.load(execArBuf)).getPage(0).getSize();
      const techArSize = (await PDFDocument.load(techArBuf)).getPage(0).getSize();

      expect(execEnSize.width).toBeGreaterThan(execEnSize.height);
      expect(execArSize.width).toBeGreaterThan(execArSize.height);
      expect(techArSize.height).toBeGreaterThan(techArSize.width);
    } finally {
      await renderer.close();
    }
  }, 60_000);
});
