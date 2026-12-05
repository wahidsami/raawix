import { describe, it, afterAll, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildUnifiedPdfTemplateData } from './unified-pdf-builder.js';
import { PDFTemplateRenderer } from './pdf-template-renderer.js';
import { pdfBrowserManager, isTransientBrowserClosureError } from './pdf-browser-manager.js';
import type { UnifiedScanReport } from '@raawi-x/core';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function makeSampleReport(): UnifiedScanReport {
  return {
    schemaVersion: '1.0',
    scanId: 'scan_1796451593674_1anqsf8_fixture',
    seedUrl: 'https://bad-demo.unifinitylab.com/',
    scanMode: 'domain',
    status: 'completed',
    startedAt: '2026-12-05T06:30:00.000Z',
    completedAt: '2026-12-05T06:40:00.000Z',
    entity: {
      code: 'BAD-DOM',
      nameEn: 'Bilingual Services Portal',
      nameAr: 'بوابة الخدمات ثنائية اللغة',
      type: 'private',
    },
    property: {
      domain: 'bad-demo.unifinitylab.com',
      displayNameEn: 'Bad DOM Demo',
      displayNameAr: 'نموذج اختبار إمكانية الوصول',
    },
    scores: {
      scoreA: 64,
      scoreAA: 58,
      scoreAAA: null,
      needsReviewRate: 18,
      totalRulesEvaluated: 44,
      aCounts: { passed: 14, failed: 8, needsReview: 4, total: 26 },
      aaCounts: { passed: 10, failed: 6, needsReview: 2, total: 18 },
      aaaCounts: { passed: 0, failed: 0, needsReview: 0, total: 0 },
    },
    coverage: {
      pagesEvaluated: 31,
      pagesWithFailures: 29,
      pagesWithVision: 31,
      pagesWithAgent: 31,
      pageSummaries: [
        {
          pageNumber: 1,
          url: 'https://bad-demo.unifinitylab.com/',
          title: 'Home',
          findingsCount: 22,
          failedCount: 18,
          needsReviewCount: 4,
          agentFindingsCount: 4,
          screenshotPath: 'pages/1/screenshot.png',
        },
        {
          pageNumber: 2,
          url: 'https://bad-demo.unifinitylab.com/ar/services',
          title: 'الخدمات',
          findingsCount: 19,
          failedCount: 15,
          needsReviewCount: 4,
          agentFindingsCount: 3,
          screenshotPath: 'pages/2/screenshot.png',
        },
      ],
      authentication: { status: 'unauthenticated', method: 'none', message: 'Public scan' },
    },
    counts: {
      totalRuleEvaluations: 589,
      ruleEvaluationRecords: 589,
      failedRuleInstances: 480,
      needsReviewResults: 109,
      needsReviewRuleInstances: 109,
      passedRuleInstances: 0,
      naRuleInstances: 0,
      actionableFindings: 589,
      findingOccurrences: 2,
      uniqueFindingTypes: 2,
      visualEvidenceItems: 1,
      aiVisionObservations: 0,
      aiAgentObservations: 99,
      severityBreakdown: { critical: 85, high: 190, moderate: 210, low: 104, info: 0, totalNonPass: 589 },
      definitions: [],
    },
    occurrenceCounts: {
      totalOccurrences: 2,
      actionableOccurrences: 2,
      failedOccurrences: 2,
      needsReviewOccurrences: 0,
      passedOccurrences: 0,
      naOccurrences: 0,
    },
    findings: [],
    occurrences: [
      {
        occurrenceId: 'OCC-1',
        source: 'dom',
        wcagId: '1.1.1',
        level: 'A',
        ruleId: 'img-alt',
        status: 'fail',
        severity: 'critical',
        confidence: 'high',
        pageNumber: 1,
        pageUrl: 'https://bad-demo.unifinitylab.com/',
        selector: 'img.hero-banner',
        message: 'Image element is missing an accessible alternative text attribute.',
        howToVerify: 'Inspect img.hero-banner for a meaningful alt attribute.',
        evidence: [],
        screenshotPath: 'pages/1/screenshot.png',
        evidenceId: 'EV-1',
      },
      {
        occurrenceId: 'OCC-2',
        source: 'dom',
        wcagId: '1.4.3',
        level: 'AA',
        ruleId: 'color-contrast',
        status: 'fail',
        severity: 'high',
        confidence: 'high',
        pageNumber: 2,
        pageUrl: 'https://bad-demo.unifinitylab.com/ar/services',
        selector: 'a.nav-link',
        message: 'Text contrast ratio 2.8:1 is below the minimum 4.5:1 threshold.',
        howToVerify: 'Measure foreground/background contrast on a.nav-link.',
        evidence: [],
        screenshotPath: 'pages/2/screenshot.png',
        evidenceId: 'EV-2',
      },
    ],
    visionFindings: [],
    agentAnalysis: {
      enabled: true,
      observationCount: 99,
      pagesEvaluatedWithAgent: 31,
      findings: [],
      traceSummary: null,
    },
    visualEvidence: [
      {
        evidenceId: 'EV-1',
        occurrenceId: 'OCC-1',
        pageNumber: 1,
        pageUrl: 'https://bad-demo.unifinitylab.com/',
        screenshotPath: 'pages/1/screenshot.png',
        available: true,
        bbox: { x: 20, y: 30, width: 200, height: 80, screenshotWidth: 1280, screenshotHeight: 720 },
      },
    ],
    recommendations: [
      {
        id: 'REC-001',
        priority: 1,
        severity: 'critical',
        wcagId: '1.1.1',
        ruleId: 'img-alt',
        titleEn: 'Non-text Content',
        titleAr: 'المحتوى غير النصي',
        actionEn: 'Provide meaningful alt text for all informative images.',
        actionAr: 'توفير نص بديل واضح لجميع الصور التوضيحية.',
        affectedOccurrences: 1,
        affectedPages: 1,
      },
    ],
    severityBreakdown: { critical: 85, high: 190, moderate: 210, low: 104, info: 0, totalNonPass: 589 },
    methodology: {
      standard: 'WCAG 2.2',
      wcagVersion: '2.2',
      conformanceLevel: 'AA',
      technologiesReliedUpon: ['HTML', 'CSS', 'JavaScript'],
      limitationsEn: ['Automated scans do not replace full manual accessibility audits.'],
      limitationsAr: ['لا يغني الفحص الآلي عن التدقيق اليدوي الشامل لإمكانية الوصول.'],
      disclaimerEn: 'Automated scores reflect detectable rules only.',
      disclaimerAr: 'تعكس النتائج الآلية القواعد القابلة للاكتشاف آلياً فقط.',
    },
    localization: { supportedLocales: ['en', 'ar'], technicalEvidencePreserved: true },
  } as unknown as UnifiedScanReport;
}

describe('BASIR-PDF-RENDERER-RECOVERY-01', () => {
  afterAll(async () => {
    await pdfBrowserManager.close();
  });

  it('detects transient Chromium closure errors accurately', () => {
    expect(
      isTransientBrowserClosureError(
        new Error('page.setContent: Target page, context or browser has been closed')
      )
    ).toBe(true);
    expect(isTransientBrowserClosureError(new Error('Navigation failed: ERR_ABORTED'))).toBe(false);
  });

  it('cleans up isolated context after failure and keeps activeContexts at 0', async () => {
    await expect(
      pdfBrowserManager.withIsolatedPage(
        {
          renderRequestId: 'err_test_1',
          scanId: 'scan_err_1',
          locale: 'en',
          profile: 'executive',
        },
        async () => {
          expect(pdfBrowserManager.getActiveContextCount()).toBeGreaterThanOrEqual(1);
          throw new Error('Simulated HTML failure');
        }
      )
    ).rejects.toThrow('Simulated HTML failure');

    expect(pdfBrowserManager.getActiveContextCount()).toBe(0);
  });

  it('recovers via bounded retry when browser closes unexpectedly mid-render', async () => {
    let attempt = 0;
    const result = await pdfBrowserManager.withIsolatedPageRetry(
      {
        renderRequestId: 'retry_test_1',
        scanId: 'scan_retry_1',
        locale: 'ar',
        profile: 'executive',
      },
      async (page) => {
        attempt += 1;
        if (attempt === 1) {
          await page.close();
          await page.setContent('<html><body>should fail</body></html>');
        }
        await page.setContent('<html><body>ok</body></html>');
        return await page.title();
      }
    );

    expect(attempt).toBe(2);
    expect(result).toBe('');
    expect(pdfBrowserManager.getActiveContextCount()).toBe(0);
  }, 30_000);

  it('renders concurrent EN/AR Executive (A4 Landscape) and Technical (A4 Portrait) PDFs without closing each other', async () => {
    const report = makeSampleReport();
    const screenshotDataUrls = new Map<string, string>([
      ['pages/1/screenshot.png', TINY_PNG],
      ['pages/2/screenshot.png', TINY_PNG],
    ]);
    const targetCropDataUrls = new Map<string, string>([['OCC-1', TINY_PNG]]);

    const variants = [
      { locale: 'en' as const, profile: 'executive' as const, expectLandscape: true },
      { locale: 'ar' as const, profile: 'executive' as const, expectLandscape: true },
      { locale: 'en' as const, profile: 'technical' as const, expectLandscape: false },
      { locale: 'ar' as const, profile: 'technical' as const, expectLandscape: false },
    ];

    const results = await Promise.all(
      variants.map(async (v) => {
        const renderer = new PDFTemplateRenderer(report.scanId);
        const data = buildUnifiedPdfTemplateData(report, {
          locale: v.locale,
          profile: v.profile,
          reportContent: {
            introduction: v.locale === 'ar' ? 'مقدمة التقرير' : 'Executive introduction',
            executiveSummary: v.locale === 'ar' ? 'ملخص تنفيذي' : 'Executive summary',
            keyFindings: v.locale === 'ar' ? 'أهم الملاحظات' : 'Key findings',
          },
          logoDataUrl: TINY_PNG,
          poweredByLogoDataUrl: TINY_PNG,
          screenshotDataUrls,
          targetCropDataUrls,
          includeScreenshots: true,
        });

        const pdfBuffer = await renderer.renderToPDF(data, { profile: v.profile });
        await renderer.close();

        const doc = await PDFDocument.load(pdfBuffer);
        const page0 = doc.getPage(0).getSize();
        return {
          ...v,
          pageCount: doc.getPageCount(),
          width: Math.round(page0.width),
          height: Math.round(page0.height),
          bytes: pdfBuffer.length,
          lang: doc.catalog.get(doc.context.obj('Lang') as any)?.toString(),
        };
      })
    );

    expect(pdfBrowserManager.getActiveContextCount()).toBe(0);

    for (const r of results) {
      console.log('[PDF-RECOVERY-INSPECT]', JSON.stringify(r));
      expect(r.pageCount).toBeGreaterThanOrEqual(2);
      expect(r.bytes).toBeGreaterThan(10_000);
      if (r.expectLandscape) {
        expect(r.width).toBeGreaterThan(r.height);
      } else {
        expect(r.height).toBeGreaterThan(r.width);
      }
    }
  }, 90_000);
});
