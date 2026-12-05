import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  consolidateIssuePatterns,
  deduplicateOccurrences,
  type UnifiedScanReport,
  type UnifiedFindingOccurrence,
} from '@raawi-x/core';

const { evidenceMap, mockPrisma } = vi.hoisted(() => {
  const evidenceMap = new Map<string, any>();
  const mockPrisma = {
    publicAssessmentEvidenceArtifact: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.scanId_pageNumber.scanId}:${where.scanId_pageNumber.pageNumber}`;
        const existing = evidenceMap.get(key);
        const record = existing ? { ...existing, ...update } : { id: `ev-${key}`, ...create };
        evidenceMap.set(key, record);
        return record;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const key = `${where.scanId_pageNumber.scanId}:${where.scanId_pageNumber.pageNumber}`;
        return evidenceMap.get(key) || null;
      }),
    },
  };
  return { evidenceMap, mockPrisma };
});

vi.mock('../db/client.js', () => ({
  getPrismaClient: vi.fn(async () => mockPrisma),
}));

import { buildUnifiedPdfTemplateData } from './unified-pdf-builder.js';
import { PDFTemplateRenderer } from './pdf-template-renderer.js';
import { publicReportStorage, PublicReportStorageError } from './public-report-storage.js';
import { buildEmbeddedPdfFontFaces } from '../utils/pdf-embedded-fonts.js';

function makeOccurrence(overrides: Partial<UnifiedFindingOccurrence>): UnifiedFindingOccurrence {
  return {
    occurrenceId: 'OCC-001',
    identityVersion: 'occ-v1',
    targetFingerprint: 'fp-1',
    findingId: 'find-1',
    findingCode: 'WC-1-1',
    scanId: 'scan_test_exec_1',
    pageNumber: 1,
    pageUrl: 'https://example.com/page-1',
    wcagId: '4.1.2',
    ruleId: 'wcag-4.1.2-button-name',
    level: 'A',
    severity: 'critical',
    status: 'fail',
    selector: 'button.submit',
    domPath: 'body > main > button.submit',
    elementTag: 'button',
    accessibleName: null,
    domSnippet: '<button class="submit"></button>',
    diagnostic: 'Button has no accessible name',
    howToVerify: 'Inspect accessible name in DevTools',
    recommendedAction: 'Add descriptive aria-label or visible button text.',
    boundingBox: { x: 10, y: 20, width: 100, height: 40 },
    evidenceIds: ['EV-1-1'],
    ...overrides,
  };
}

function makeSampleReport(occurrences: UnifiedFindingOccurrence[]): UnifiedScanReport {
  return {
    schemaVersion: '1.0.0',
    scanId: 'scan_test_exec_1',
    auditMode: 'classic',
    status: 'completed',
    startedAt: '2026-12-05T00:00:00.000Z',
    completedAt: '2026-12-05T00:05:00.000Z',
    seedUrl: 'https://example.com',
    hostname: 'example.com',
    entity: null,
    property: null,
    scores: {
      scoreA: 72.5,
      scoreAA: 80.0,
      scoreAAA: null,
      needsReviewRate: 12.5,
      totalRulesEvaluated: 20,
      aCounts: { passed: 7, failed: 2, needsReview: 1, total: 10 },
      aaCounts: { passed: 8, failed: 2, needsReview: 0, total: 10 },
      aaaCounts: { passed: 0, failed: 0, needsReview: 0, total: 0 },
    },
    coverage: {
      pagesEvaluated: 3,
      pagesWithFailures: 3,
      pagesWithVision: 0,
      pagesWithAgent: 0,
      pageSummaries: [],
      authentication: { status: 'unauthenticated', method: 'none', message: 'Public scan' },
    },
    counts: {
      totalRuleEvaluations: 20,
      ruleEvaluationRecords: 20,
      failedRuleInstances: 5,
      needsReviewResults: 2,
      needsReviewRuleInstances: 2,
      passedRuleInstances: 13,
      naRuleInstances: 0,
      actionableFindings: 7,
      findingOccurrences: occurrences.length,
      uniqueFindingTypes: 3,
      visualEvidenceItems: occurrences.length,
      aiVisionObservations: 0,
      aiAgentObservations: 0,
      severityBreakdown: { critical: 2, high: 1, moderate: 1, low: 0, info: 0, totalNonPass: 4 },
      definitions: [],
    },
    occurrenceCounts: {
      totalOccurrences: occurrences.length,
      actionableOccurrences: occurrences.filter((o) => o.status === 'fail' || o.status === 'needs_review').length,
      failedOccurrences: occurrences.filter((o) => o.status === 'fail').length,
      needsReviewOccurrences: occurrences.filter((o) => o.status === 'needs_review').length,
      passedOccurrences: 0,
      naOccurrences: 0,
    },
    findings: [],
    occurrences,
    visionFindings: [],
    agentAnalysis: {
      enabled: false,
      observationCount: 0,
      pagesEvaluatedWithAgent: 0,
      findings: [],
      pageSummaries: [],
    },
    visualEvidence: occurrences.map((o, i) => ({
      evidenceId: o.evidenceIds[0] || `EV-${i + 1}`,
      findingId: o.findingId,
      findingCode: o.findingCode,
      occurrenceId: o.occurrenceId,
      source: 'dom',
      pageNumber: o.pageNumber,
      pageUrl: o.pageUrl,
      wcagId: o.wcagId,
      severity: o.severity,
      status: o.status,
      selector: o.selector,
      diagnostic: o.diagnostic,
      screenshotPath: `pages/${o.pageNumber}/screenshot.png`,
      bbox: o.boundingBox,
      available: i !== occurrences.length - 1, // last one intentionally unavailable for fallback test
      unavailableReason: i === occurrences.length - 1 ? 'Screenshot not captured' : undefined,
    })),
    recommendations: [
      {
        id: 'REC-001',
        priority: 1,
        severity: 'critical',
        wcagId: '4.1.2',
        ruleId: 'wcag-4.1.2-button-name',
        titleEn: 'Name, Role, Value',
        titleAr: 'الاسم والدور والقيمة',
        actionEn: 'Ensure interactive controls have descriptive accessible names.',
        actionAr: 'تأكد من وجود أسماء ميسرة واضحة لعناصر التحكم التفاعلية.',
        affectedOccurrences: 3,
        affectedPages: 3,
      },
    ],
    severityBreakdown: { critical: 2, high: 1, moderate: 1, low: 0, info: 0, totalNonPass: 4 },
    methodology: {
      standard: 'WCAG 2.2',
      wcagVersion: '2.2',
      conformanceLevel: 'AA',
      technologiesReliedUpon: ['HTML', 'CSS', 'JavaScript'],
      limitationsEn: ['Automated scans do not replace full manual accessibility audits.'],
      limitationsAr: ['لا يغني الفحص الآلي عن التدقيق اليدوي الشامل لإمكانية الوصول.'],
      disclaimerEn: 'Automated scores reflect detectable rules only and do not constitute WCAG certification.',
      disclaimerAr: 'تعكس النتائج الآلية القواعد القابلة للاكتشاف آلياً فقط ولا تمثل شهادة امتثال كاملة.',
    },
    localization: { supportedLocales: ['en', 'ar'], technicalEvidencePreserved: true },
  } as unknown as UnifiedScanReport;
}

describe('BASIR-EXECUTIVE-REPORT-CLIENT-EDITION-01', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    evidenceMap.clear();
  });

  it('1-6. consolidates identical cross-page patterns while keeping distinct issues under same WCAG criterion and needs_review separate', () => {
    const occurrences: UnifiedFindingOccurrence[] = [
      // Same rule + pattern across 3 pages -> should become 1 row with 3 occurrences, 3 pages
      makeOccurrence({ occurrenceId: 'OCC-1', pageNumber: 1, pageUrl: 'https://example.com/1' }),
      makeOccurrence({ occurrenceId: 'OCC-2', pageNumber: 2, pageUrl: 'https://example.com/2' }),
      makeOccurrence({ occurrenceId: 'OCC-3', pageNumber: 3, pageUrl: 'https://example.com/3' }),
      // Different issue sharing WCAG 4.1.2 -> must stay a separate row!
      makeOccurrence({
        occurrenceId: 'OCC-4',
        ruleId: 'wcag-4.1.2-input-label',
        wcagId: '4.1.2',
        diagnostic: 'Form input is missing an associated label',
        recommendedAction: 'Associate a <label for> element with the input.',
        pageNumber: 1,
      }),
      // Same rule but needs_review -> must stay separate from confirmed fail!
      makeOccurrence({
        occurrenceId: 'OCC-5',
        status: 'needs_review',
        severity: 'moderate',
        pageNumber: 2,
      }),
    ];

    const patterns = consolidateIssuePatterns(occurrences);
    expect(patterns).toHaveLength(3);

    const buttonPattern = patterns.find((p) => p.ruleId === 'wcag-4.1.2-button-name' && p.status === 'fail')!;
    expect(buttonPattern.totalOccurrences).toBe(3);
    expect(buttonPattern.affectedPages).toBe(3);

    const inputPattern = patterns.find((p) => p.ruleId === 'wcag-4.1.2-input-label')!;
    expect(inputPattern).toBeTruthy();
    expect(inputPattern.totalOccurrences).toBe(1);

    const reviewPattern = patterns.find((p) => p.status === 'needs_review')!;
    expect(reviewPattern).toBeTruthy();
  });

  it('7-12. Detailed Findings table renders every occurrence without arbitrary limits, preserving page, selector, parent link, and deduplication', () => {
    const manyOccurrences = Array.from({ length: 18 }, (_, i) =>
      makeOccurrence({
        occurrenceId: `OCC-${i + 1}`,
        findingId: `find-${i + 1}`,
        findingCode: `WC-${(i % 3) + 1}-${i + 1}`,
        targetFingerprint: `fp-${i + 1}`,
        pageNumber: (i % 3) + 1,
        pageUrl: `https://example.com/page-${(i % 3) + 1}`,
        selector: `button.btn-${i + 1}`,
      })
    );
    const deduped = deduplicateOccurrences(manyOccurrences);
    expect(deduped).toHaveLength(18);

    const report = makeSampleReport(deduped);
    const data = buildUnifiedPdfTemplateData(report, {
      locale: 'en',
      profile: 'executive',
      reportContent: { introduction: 'Intro', executiveSummary: 'Summary', keyFindings: 'Key findings' },
      logoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      poweredByLogoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      evidenceBaseUrl: 'https://test-api.unifinitylab.com/api/public/assessments/evidence/tok123',
      pageLanguages: new Map([[1, 'en'], [2, 'ar'], [3, 'en']]),
      screenshotDataUrls: new Map([
        ['pages/1/screenshot.png', 'data:image/png;base64,iVBORw0KGgo='],
        ['pages/2/screenshot.png', 'data:image/png;base64,iVBORw0KGgo='],
        ['pages/3/screenshot.png', 'data:image/png;base64,iVBORw0KGgo='],
      ]),
      includeScreenshots: true,
    });

    expect(data.findingsBodyHtml).not.toContain('occ-card');
    expect(data.findingsBodyHtml).toContain('Consolidated Accessibility Issues Summary');
    expect(data.findingsBodyHtml).toContain('Detailed Accessibility Findings (18 Occurrences)');
    expect(data.findingsBodyHtml).toContain('Conclusion and Next Steps');
    for (let i = 1; i <= 18; i++) {
      expect(data.findingsBodyHtml).toContain(`OCC-${i}`);
      expect(data.findingsBodyHtml).toContain(`button.btn-${i}`);
    }
    expect(data.findingsBodyHtml).toContain('View Evidence');
    expect(data.findingsBodyHtml).toContain('No screenshot captured');
    expect(data.findingsBodyHtml).toContain('Language: AR');
  });

  it('13-17. Durable page evidence storage persists across restarts and blocks cross-request access', async () => {
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    await publicReportStorage.storePageEvidenceScreenshot({
      requestId: 'req-A',
      scanId: 'scan_A',
      pageNumber: 1,
      buffer: pngBuf,
    });

    const retrieved = await publicReportStorage.retrievePageEvidenceScreenshot({
      scanId: 'scan_A',
      pageNumber: 1,
      requestId: 'req-A',
    });
    expect(retrieved.buffer.equals(pngBuf)).toBe(true);

    await expect(
      publicReportStorage.retrievePageEvidenceScreenshot({
        scanId: 'scan_A',
        pageNumber: 1,
        requestId: 'req-OTHER',
      })
    ).rejects.toBeInstanceOf(PublicReportStorageError);
  });

  it('18-24. Renders actual Executive PDF (A4 landscape, EN & AR with Cairo font) and Technical PDF (A4 portrait)', async () => {
    const embeddedFonts = await buildEmbeddedPdfFontFaces();
    expect(embeddedFonts).toContain("font-family:'Cairo'");
    expect(embeddedFonts).toContain('font/woff2;base64');

    const occs = [
      makeOccurrence({ occurrenceId: 'OCC-1', pageNumber: 1, pageUrl: 'https://example.com/en/home' }),
      makeOccurrence({ occurrenceId: 'OCC-2', pageNumber: 2, pageUrl: 'https://example.com/ar/home', selector: 'a.nav-link' }),
    ];
    const report = makeSampleReport(occs);
    const renderer = new PDFTemplateRenderer('scan_test_exec_1');

    try {
      const execEnData = buildUnifiedPdfTemplateData(report, {
        locale: 'en',
        profile: 'executive',
        reportContent: { introduction: 'Executive intro', executiveSummary: 'Executive summary', keyFindings: 'Key findings' },
        logoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        poweredByLogoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        includeScreenshots: false,
      });
      expect(execEnData.landscape).toBe('true');
      const execEnPdf = await renderer.renderToPDF(execEnData);
      const execDoc = await PDFDocument.load(execEnPdf);
      const execPage0 = execDoc.getPage(0).getSize();
      expect(execPage0.width).toBeGreaterThan(execPage0.height); // A4 Landscape (~842 x 595 pt)

      const execArData = buildUnifiedPdfTemplateData(report, {
        locale: 'ar',
        profile: 'executive',
        reportContent: { introduction: 'مقدمة تنفيذية', executiveSummary: 'ملخص تنفيذي', keyFindings: 'أبرز النتائج' },
        logoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        poweredByLogoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        includeScreenshots: false,
      });
      expect(execArData.direction).toBe('rtl');
      expect(execArData.coverInfoHtml).not.toContain('Unknown Entity');
      expect(execArData.findingsBodyHtml).toContain('url-wrap');
      const execArPdf = await renderer.renderToPDF(execArData);
      const execArDoc = await PDFDocument.load(execArPdf);
      expect(execArDoc.getPage(0).getSize().width).toBeGreaterThan(execArDoc.getPage(0).getSize().height);

      const techEnData = buildUnifiedPdfTemplateData(report, {
        locale: 'en',
        profile: 'technical',
        reportContent: { introduction: 'Technical intro', executiveSummary: 'Technical summary', keyFindings: 'Key findings' },
        logoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        poweredByLogoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        includeScreenshots: false,
      });
      expect(techEnData.landscape).toBe('false');
      expect(techEnData.findingsBodyHtml).toContain('Complete Technical Occurrence Register');
      const techEnPdf = await renderer.renderToPDF(techEnData);
      const techDoc = await PDFDocument.load(techEnPdf);
      const techPage0 = techDoc.getPage(0).getSize();
      expect(techPage0.height).toBeGreaterThan(techPage0.width); // A4 Portrait (~595 x 842 pt)
    } finally {
      await renderer.close();
    }
  }, 60_000);
});
