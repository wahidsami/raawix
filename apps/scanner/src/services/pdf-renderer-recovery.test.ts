import { describe, it, afterAll, expect } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { buildUnifiedPdfTemplateData } from './unified-pdf-builder.js';
import { PDFTemplateRenderer } from './pdf-template-renderer.js';
import { pdfBrowserManager, isTransientBrowserClosureError } from './pdf-browser-manager.js';
import { getPdfPayloadBudget, InlineEvidenceBudgetTracker } from './pdf-payload-budget.js';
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

  it('enforces byte budgets on 31-page 589-finding workload with large screenshots and missing pages 13/14/24', async () => {
    const missingPages = new Set([13, 14, 24]);
    const severities = ['critical', 'high', 'moderate', 'low'] as const;
    const baseReport = makeSampleReport();

    const pageSummaries = Array.from({ length: 31 }, (_, idx) => {
      const pageNumber = idx + 1;
      return {
        pageNumber,
        url: `https://bad-demo.unifinitylab.com/page-${pageNumber}`,
        title: `Page ${pageNumber}`,
        findingsCount: 19,
        failedCount: 15,
        needsReviewCount: 4,
        agentFindingsCount: 3,
        screenshotPath: missingPages.has(pageNumber) ? undefined : `pages/${pageNumber}/screenshot.png`,
      };
    });

    const occurrences = Array.from({ length: 589 }, (_, idx) => {
      const pageNumber = (idx % 31) + 1;
      const severity = severities[idx % severities.length];
      const occId = `OCC-${String(idx + 1).padStart(3, '0')}`;
      return {
        occurrenceId: occId,
        findingCode: `F-${(idx % 20) + 1}`,
        source: 'dom' as const,
        wcagId: idx % 2 === 0 ? '1.1.1' : '1.4.3',
        level: idx % 2 === 0 ? ('A' as const) : ('AA' as const),
        ruleId: idx % 2 === 0 ? 'img-alt' : 'color-contrast',
        status: 'fail' as const,
        severity,
        confidence: 'high' as const,
        pageNumber,
        pageUrl: `https://bad-demo.unifinitylab.com/page-${pageNumber}`,
        selector: `div.card-${idx + 1} > a.action`,
        message: 'Element fails accessibility check.',
        howToVerify: 'Inspect element in DevTools.',
        evidence: [],
        screenshotPath: missingPages.has(pageNumber) ? undefined : `pages/${pageNumber}/screenshot.png`,
        evidenceId: `EV-${idx + 1}`,
      };
    });

    const visualEvidence = occurrences.map((o) => ({
      evidenceId: o.evidenceId,
      occurrenceId: o.occurrenceId,
      findingCode: o.findingCode,
      pageNumber: o.pageNumber,
      pageUrl: o.pageUrl,
      screenshotPath: o.screenshotPath,
      available: !missingPages.has(o.pageNumber),
      unavailableReason: missingPages.has(o.pageNumber) ? 'Screenshot not captured' : undefined,
      bbox: { x: 10, y: 20, width: 120, height: 40, screenshotWidth: 1280, screenshotHeight: 720 },
    }));

    const heavyReport = {
      ...baseReport,
      coverage: { ...baseReport.coverage, pageSummaries },
      occurrences,
      visualEvidence,
      occurrenceCounts: {
        totalOccurrences: 589,
        actionableOccurrences: 589,
        failedOccurrences: 589,
        needsReviewOccurrences: 0,
        passedOccurrences: 0,
        naOccurrences: 0,
      },
    } as unknown as UnifiedScanReport;

    // Simulate ~90 KB crop images (589 * 90KB = ~53MB if unbounded) + ~150KB page previews + 1 oversized > 250KB image
    const synthetic90KbJpeg = `data:image/jpeg;base64,${Buffer.alloc(66_000, 0xab).toString('base64')}`;
    const synthetic150KbJpeg = `data:image/jpeg;base64,${Buffer.alloc(110_000, 0xcd).toString('base64')}`;
    const oversized300KbJpeg = `data:image/jpeg;base64,${Buffer.alloc(225_000, 0xef).toString('base64')}`;

    const screenshotDataUrls = new Map<string, string>();
    for (let p = 1; p <= 31; p += 1) {
      if (!missingPages.has(p)) {
        screenshotDataUrls.set(`pages/${p}/screenshot.png`, synthetic150KbJpeg);
      }
    }
    const targetCropDataUrls = new Map<string, string>();
    occurrences.forEach((o, i) => {
      if (!missingPages.has(o.pageNumber)) {
        targetCropDataUrls.set(o.occurrenceId, i === 0 ? oversized300KbJpeg : synthetic90KbJpeg);
      }
    });

    // Verify InlineEvidenceBudgetTracker rejects oversized single images & enforces total byte cap
    const tracker = new InlineEvidenceBudgetTracker(200_000, 180_000);
    expect(tracker.tryConsume(oversized300KbJpeg)).toBe(false);
    expect(tracker.tryConsume(synthetic90KbJpeg)).toBe(true);
    expect(tracker.tryConsume(synthetic90KbJpeg)).toBe(true);
    expect(tracker.tryConsume(synthetic90KbJpeg)).toBe(false);

    const execBudget = getPdfPayloadBudget('executive');
    const techBudget = getPdfPayloadBudget('technical');

    const variants = [
      { locale: 'en' as const, profile: 'executive' as const, budget: execBudget, expectLandscape: true },
      { locale: 'ar' as const, profile: 'executive' as const, budget: execBudget, expectLandscape: true },
      { locale: 'en' as const, profile: 'technical' as const, budget: techBudget, expectLandscape: false },
      { locale: 'ar' as const, profile: 'technical' as const, budget: techBudget, expectLandscape: false },
    ];

    for (const v of variants) {
      const renderer = new PDFTemplateRenderer(heavyReport.scanId);
      const data = buildUnifiedPdfTemplateData(heavyReport, {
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
        evidenceBaseUrl: 'https://dashboard.example.com/scans/scan_1796451593674_1anqsf8',
        includeScreenshots: true,
      });

      // All 589 findings and Evidence Viewer links must be preserved in BOTH Executive & Technical
      expect(data.findingsBodyHtml).toContain('OCC-001');
      expect(data.findingsBodyHtml).toContain('OCC-589');
      expect(data.findingsBodyHtml).toContain('https://dashboard.example.com/scans/scan_1796451593674_1anqsf8');
      // Zero embedded screenshots or crops in link-based architecture
      expect(data.payloadBudgetMeta?.cropCount ?? 0).toBe(0);
      expect(data.payloadBudgetMeta?.fullPagePreviewCount ?? 0).toBe(0);
      expect(data.findingsBodyHtml).not.toContain('data:image/jpeg;base64,');

      const renderStart = Date.now();
      const pdfBuffer = await renderer.renderToPDF(data, { profile: v.profile });
      const renderMs = Date.now() - renderStart;
      await renderer.close();

      const doc = await PDFDocument.load(pdfBuffer);
      const page0 = doc.getPage(0).getSize();

      // Verify actual clickable PDF Link Annotations (/URI) survive HTML -> Playwright -> pdf-lib
      let linkAnnotationCount = 0;
      let pageUrlAnnotationCount = 0;
      const evidenceOccSet = new Set<string>();
      for (const pdfPage of doc.getPages()) {
        const annots = pdfPage.node.Annots();
        if (!(annots instanceof PDFArray)) continue;
        for (let i = 0; i < annots.size(); i += 1) {
          const annot = doc.context.lookup(annots.get(i));
          if (!(annot instanceof PDFDict)) continue;
          const action = doc.context.lookup(annot.get(PDFName.of('A')));
          if (!(action instanceof PDFDict)) continue;
          const uriObj = doc.context.lookup(action.get(PDFName.of('URI')));
          if (uriObj instanceof PDFString) {
            const uri = uriObj.decodeText();
            linkAnnotationCount += 1;
            if (uri.includes('dashboard.example.com/scans/scan_1796451593674_1anqsf8')) {
              const parsed = new URL(uri);
              const occParam = parsed.searchParams.get('occ');
              if (occParam) {
                evidenceOccSet.add(occParam);
              }
            } else if (uri.includes('bad-demo.unifinitylab.com/page-')) {
              pageUrlAnnotationCount += 1;
            }
          }
        }
      }
      expect(linkAnnotationCount).toBe(1178);
      expect(evidenceOccSet.size).toBe(589);
      expect(pageUrlAnnotationCount).toBe(589);
      expect(evidenceOccSet.has('OCC-001')).toBe(true);
      expect(evidenceOccSet.has('OCC-589')).toBe(true);

      console.log(
        '[31P-589F-PDF]',
        JSON.stringify({
          locale: v.locale,
          profile: v.profile,
          pages: doc.getPageCount(),
          width: Math.round(page0.width),
          height: Math.round(page0.height),
          pdfBytes: pdfBuffer.length,
          renderMs,
          linkAnnotationCount,
          uniqueEvidenceOccCount: evidenceOccSet.size,
          pageUrlAnnotationCount,
          ...data.payloadBudgetMeta,
        })
      );
      if (v.expectLandscape) {
        expect(page0.width).toBeGreaterThan(page0.height);
      } else {
        expect(page0.height).toBeGreaterThan(page0.width);
      }
    }
  }, 120_000);
});
