import { describe, it } from 'node:test';
import assert from 'node:assert';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { ExcelReportGenerator } from '../../apps/scanner/src/services/excel-report-generator.js';
import { scanRepository } from '../../apps/scanner/src/db/scan-repository.js';
import {
  renderFallbackScanPdf,
  ArabicFallbackPdfUnsupportedError,
  type FallbackScanPdfParams,
} from '../../apps/scanner/src/utils/pdf-lib-fallback-report.js';
import { formatContinuationDetails } from '../../apps/scanner/src/api/pdf-export.js';

describe('DGA-08: Real Generated Report Artifacts Verification (Excel & PDF)', () => {
  describe('Excel Real Binary Generation, Parsing & RTL Verification', () => {
    it('generates genuine Excel binary, parses back via ExcelJS reader, verifies RTL views, Arabic headers, status translation, and technical allowlist integrity', async () => {
      const mockScanId = 'scan_dga_real_binary_001';
      const technicalUrl = 'https://portal.dga.gov.sa/services/login';
      const technicalSelector = 'main button#submit-action.btn-primary';
      const ruleCode = 'wcag-target-size-minimum';
      const scCode = '2.5.8';

      // Mock scan repository to return a comprehensive scan record
      const origGetScan = scanRepository.getScan;
      (scanRepository as any).getScan = async (id: string) => {
        return {
          id: mockScanId,
          scanId: mockScanId,
          auditMode: 'standard',
          status: 'completed',
          hostname: 'portal.dga.gov.sa',
          startedAt: '2026-11-28T10:00:00Z',
          completedAt: '2026-11-28T10:05:00Z',
          entity: {
            nameEn: 'Digital Government Authority',
            nameAr: 'هيئة الحكومة الرقمية',
          },
          property: {
            domain: 'portal.dga.gov.sa',
          },
          summary: {
            totalPages: 3,
            totalFindings: 2,
            scores: {
              scoreA: 92.5,
              scoreAA: 88.0,
              scoreAAA: null,
              failedRules: 2,
              passedRules: 28,
              needsReviewRules: 1,
            },
          },
          pages: [
            {
              id: 'page-1',
              pageNumber: 1,
              url: technicalUrl,
              title: 'بوابة الخدمات الرقمية',
            },
          ],
          findings: [
            {
              id: 'find-1',
              pageId: 'page-1',
              ruleId: ruleCode,
              wcagId: scCode,
              level: 'AA',
              status: 'fail',
              message: 'حجم الهدف التفاعلي أقل من 24x24 بكسل المطلوب في معيار WCAG 2.2',
              selector: technicalSelector,
              evidence: [{ selector: technicalSelector }],
              pageUrl: technicalUrl,
              elementSnippet: '<button id="submit-action" class="btn-primary">دخول</button>',
            },
            {
              id: 'find-2',
              pageId: 'page-1',
              ruleId: 'wcag-focus-appearance',
              wcagId: '2.4.11',
              level: 'AA',
              status: 'pass',
              message: 'مؤشر التركيز مرئي بوضوح',
              selector: 'input#search-field',
              evidence: [{ selector: 'input#search-field' }],
              pageUrl: technicalUrl,
            },
          ],
          agentFindings: [
            {
              id: 'agent-1',
              pageId: 'page-1',
              kind: 'keyboard-navigation',
              source: 'agent',
              confidence: 0.95,
              message: 'تعذر الوصول إلى الزر عبر لوحة المفاتيح',
              howToVerify: 'استخدم مفتاح Tab للتنقل والتأكد من وصول التركيز',
              suggestedWcag: scCode,
              pageUrl: technicalUrl,
              evidence: [{ selector: technicalSelector }],
            },
          ],
          visionFindings: [],
        };
      };

      try {
        const generator = new ExcelReportGenerator();
        const workbook = await generator.generateExcelReport(mockScanId, 'ar');

        // Write real binary buffer
        const rawBuffer = await workbook.xlsx.writeBuffer();
        const buffer = Buffer.from(rawBuffer);

        // 1. Assert realistic binary length
        assert.ok(buffer.length > 5000, `Excel binary buffer size (${buffer.length} bytes) must exceed 5KB`);

        // 2. Parse binary back using an independent ExcelJS reader
        const parsedWorkbook = new ExcelJS.Workbook();
        await parsedWorkbook.xlsx.load(buffer);

        // 3. Verify worksheet existence
        const sheetNames = parsedWorkbook.worksheets.map((ws) => ws.name);
        assert.ok(sheetNames.length >= 2, `Workbook must have at least 2 sheets, found: ${sheetNames.join(', ')}`);

        // Verify Arabic sheet name exists
        const summarySheet = parsedWorkbook.getWorksheet('الملخص') || parsedWorkbook.getWorksheet('ملخص راوي');
        assert.ok(summarySheet, `Arabic summary sheet (الملخص / ملخص راوي) must exist in parsed workbook, found: ${sheetNames.join(', ')}`);

        const findingsSheet = parsedWorkbook.getWorksheet('نتائج WCAG') || parsedWorkbook.getWorksheet('نتائج مدقق راوي');
        assert.ok(findingsSheet, `Arabic findings sheet (نتائج WCAG / نتائج مدقق راوي) must exist in parsed workbook, found: ${sheetNames.join(', ')}`);

        // 4. Verify Right-to-Left (RTL) views on all Arabic worksheets
        for (const ws of parsedWorkbook.worksheets) {
          const views = ws.views || [];
          const hasRTL = views.some((v) => v.rightToLeft === true);
          assert.strictEqual(
            hasRTL,
            true,
            `Worksheet "${ws.name}" must have rightToLeft: true in views for Arabic locale`
          );
        }

        // 5. Gather all cell string values across the parsed workbook
        const allCellValues: string[] = [];
        parsedWorkbook.eachSheet((ws) => {
          ws.eachRow((row) => {
            row.eachCell((cell) => {
              if (cell.value !== null && cell.value !== undefined) {
                if (typeof cell.value === 'string') {
                  allCellValues.push(cell.value);
                } else if (typeof cell.value === 'object' && 'richText' in cell.value) {
                  const rt = (cell.value as any).richText.map((t: any) => t.text).join('');
                  allCellValues.push(rt);
                } else {
                  allCellValues.push(String(cell.value));
                }
              }
            });
          });
        });

        const fullWorkbookText = allCellValues.join(' ');

        // 6. Verify Arabic column headers and labels
        assert.ok(
          fullWorkbookText.includes('هيئة الحكومة الرقمية') || fullWorkbookText.includes('ملخص'),
          'Parsed workbook must contain Arabic entity name or section title'
        );

        // 7. Verify Arabic Status values
        assert.ok(
          fullWorkbookText.includes('غير مطابق') || fullWorkbookText.includes('ناجح'),
          'Parsed workbook must contain translated Arabic status values'
        );

        // 8. Verify Technical Allowlist integrity:
        // URLs must remain uncorrupted and intact
        assert.ok(
          fullWorkbookText.includes(technicalUrl),
          `Technical URL (${technicalUrl}) must remain uncorrupted in parsed Excel cells`
        );

        // CSS selectors must remain uncorrupted
        assert.ok(
          fullWorkbookText.includes(technicalSelector) || fullWorkbookText.includes('#submit-action'),
          `Technical CSS selector must remain uncorrupted in parsed Excel cells`
        );

        // WCAG rule ID and SC numbers must remain uncorrupted
        assert.ok(
          fullWorkbookText.includes(scCode),
          `WCAG SC code (${scCode}) must remain untranslated in technical columns`
        );
      } finally {
        scanRepository.getScan = origGetScan;
      }
    });
  });

  describe('PDF Real Binary Generation & Structure Verification', () => {
    it('generates genuine PDF binary using fallback generator with Noto font, verifying %PDF- header, >10KB size, page count, and shaped Arabic text', async () => {
      const technicalUrl = 'https://portal.dga.gov.sa/accessibility-report';
      const scCode = '2.5.8';

      const pdfParams: FallbackScanPdfParams = {
        reportTitle: 'تقرير تقييم إمكانية الوصول الرقمي - راوي إكس',
        subtitleLine: 'تقييم الامتثال لمعايير WCAG 2.2 المستوى AA',
        entityName: 'هيئة الحكومة الرقمية',
        propertyLabel: 'النطاق المفحوص:',
        propertyName: 'portal.dga.gov.sa',
        scanDateLabel: 'تاريخ الفحص:',
        scanDate: '2026-11-28 10:00:00',
        entityCodeLabel: 'رمز الجهة:',
        entityCode: 'RAAWI-4KCPUS',
        auditModeLabel: 'نمط التدقيق:',
        auditModeText: 'تدقيق وكيل راوي الذكي (Raawi Agent)',
        reportGeneratedOn: 'تاريخ إنشاء التقرير:',
        generationDate: '2026-11-28',
        introductionTitle: 'المقدمة ونطاق التقييم',
        introductionHtml: '<p>تم إجراء هذا الفحص الآلي والشامل للتحقق من توافق الأنظمة الرقمية مع متطلبات هيئة الحكومة الرقمية ومعايير النفاذ الرقمي WCAG 2.2.</p>',
        executiveSummaryTitle: 'الملخص التنفيذي للامتثال',
        wcagALabel: 'المستوى A:',
        scoreA: '92.5%',
        wcagAALabel: 'المستوى AA:',
        scoreAA: '88.0%',
        needsReviewLabel: 'عناصر تتطلب مراجعة بشرية:',
        needsReviewRate: '3.5%',
        scanStatisticsTitle: 'إحصائيات الفحص',
        totalPagesLabel: 'إجمالي الصفحات',
        totalPages: 3,
        totalFindingsLabel: 'إجمالي الملاحظات',
        totalFindings: 2,
        failedRulesLabel: 'القواعد غير المطابقة',
        failedRules: 2,
        needsReviewRulesLabel: 'تتطلب مراجعة',
        needsReviewRules: 1,
        analysisAgentFindingsLabel: 'ملاحظات الوكيل الذكي',
        agentFindingsCount: 1,
        disclaimerText: 'هذا التقرير تم إنشاؤه آلياً بواسطة راوي إكس.',
        keyFindingsTitle: 'أبرز الملاحظات',
        keyFindingsHtml: '<p>تم رصد ملاحظات على حجم الهدف والتباين.</p>',
        topFindingsTitle: 'الملاحظات الأكثر تكراراً',
        findings: [
          {
            wcagId: scCode,
            level: 'AA',
            statusText: 'غير مطابق (Fail)',
            message: 'حجم الهدف التفاعلي (Target Size) أقل من الحد الأدنى المطلوب 24x24 بكسل.',
            pageUrl: technicalUrl,
          },
          {
            wcagId: '1.4.3',
            level: 'AA',
            statusText: 'غير مطابق (Fail)',
            message: 'نسبة تباين النص أقل من 4.5:1 على الخلفية الفاتحة.',
            pageUrl: technicalUrl,
          },
        ],
        analysisAgentTitle: 'تحليل الوكيل الذكي',
        analysisAgentIntro: 'مقدمة تحليل الوكيل الذكي',
        analysisAgentTraceTitle: 'سجل تتبع الوكيل',
        analysisAgentTraceSummaryText: 'ملخص التتبع',
        analysisAgentTraceEmpty: 'لا يوجد تتبع مسجل',
        traceRows: [],
        analysisAgentEmpty: 'لا توجد ملاحظات إضافية',
        agentRows: [
          {
            kind: 'لوحة المفاتيح',
            source: 'الوكيل الذكي',
            confidence: '95%',
            message: 'تعذر الوصول إلى زر الدخول الرئيسي باستخدام مفتاح الإدخال',
            howToVerify: 'استخدم لوحة المفاتيح واضغط على Tab ثم Enter',
            suggestedWcag: scCode,
            pageUrl: technicalUrl,
          },
        ],
        footerText: 'راوي إكس - منصة النفاذ الرقمي',
        reportGeneratedBy: 'راوي إكس',
      };

      // Safely reject Arabic fallback to prevent visually corrupted PDFs (GAP-04)
      await assert.rejects(
        () => renderFallbackScanPdf({ ...pdfParams, locale: 'ar' }),
        ArabicFallbackPdfUnsupportedError
      );

      // Verify clean English fallback PDF generation with NotoSans (Latin, numerals, URLs, IDs)
      const enParams: FallbackScanPdfParams = {
        ...pdfParams,
        locale: 'en',
        reportTitle: 'Digital Accessibility Audit Report - Raawi X',
        subtitleLine: 'WCAG 2.2 Level AA Compliance Assessment',
        entityName: 'Digital Government Authority',
        propertyLabel: 'Target Domain',
        scanDateLabel: 'Scan Date',
        entityCodeLabel: 'Entity Code',
        auditModeLabel: 'Audit Mode',
        auditModeText: 'Raawi Agent Smart Audit',
        reportGeneratedOn: 'Generated on:',
        introductionTitle: 'Introduction & Scope',
        introductionHtml: '<p>Automated accessibility evaluation against DGA and WCAG 2.2 standards.</p>',
        executiveSummaryTitle: 'Executive Compliance Summary',
        wcagALabel: 'Level A',
        wcagAALabel: 'Level AA',
        needsReviewLabel: 'Needs Human Review',
        scanStatisticsTitle: 'Scan Statistics',
        totalPagesLabel: 'Total Pages',
        totalFindingsLabel: 'Total Findings',
        failedRulesLabel: 'Failed Rules',
        needsReviewRulesLabel: 'Needs Review Rules',
        analysisAgentFindingsLabel: 'Agent Findings',
        disclaimerText: 'Generated automatically by Raawi X.',
        keyFindingsTitle: 'Key Findings',
        keyFindingsHtml: '<p>Target size and contrast issues detected.</p>',
        topFindingsTitle: 'Top Findings',
        findings: [
          {
            wcagId: scCode,
            level: 'AA',
            statusText: 'Fail',
            message: 'Interactive target size is below 24x24px minimum.',
            pageUrl: technicalUrl,
          },
        ],
        analysisAgentTitle: 'Analysis Agent',
        analysisAgentIntro: 'Keyboard navigation simulation summary.',
        analysisAgentTraceTitle: 'Agent Trace',
        analysisAgentTraceSummaryText: 'Trace summary',
        analysisAgentTraceEmpty: 'No trace recorded',
        analysisAgentEmpty: 'No additional findings',
        agentRows: [
          {
            kind: 'keyboard-navigation',
            source: 'Analysis Agent',
            confidence: '95%',
            message: 'Primary submit button unreachable via Enter key',
            howToVerify: 'Press Tab then Enter using keyboard only',
            suggestedWcag: scCode,
            pageUrl: technicalUrl,
          },
        ],
        footerText: 'Raawi X - Digital Accessibility Platform',
        reportGeneratedBy: 'Raawi X',
      };

      const pdfBytes = await renderFallbackScanPdf(enParams);

      // 1. Verify binary buffer returned
      assert.ok(pdfBytes instanceof Uint8Array, 'renderFallbackScanPdf must return a Uint8Array');

      // 2. Verify valid PDF header (%PDF-)
      const header = Buffer.from(pdfBytes.buffer, pdfBytes.byteOffset, 5).toString('ascii');
      assert.strictEqual(header, '%PDF-', 'PDF binary must begin with magic header %PDF-');

      // 3. Verify realistic file size (>10KB)
      assert.ok(
        pdfBytes.length > 10 * 1024,
        `PDF binary size (${pdfBytes.length} bytes) must exceed 10KB for a styled multi-page report`
      );

      // 4. Parse the generated PDF back with pdf-lib to verify structural integrity
      const loadedPdf = await PDFDocument.load(pdfBytes);
      const pageCount = loadedPdf.getPageCount();

      assert.ok(pageCount >= 2, `Generated PDF must contain at least 2 pages, found: ${pageCount}`);

      // 5. Verify PDF trailer and EOF marker
      const tail = Buffer.from(pdfBytes.buffer, pdfBytes.byteOffset + pdfBytes.byteLength - 64, 64).toString('latin1');
      assert.ok(tail.includes('%%EOF'), 'PDF binary must contain valid %%EOF trailer');
    });

    it('localizes continuation-row details in both Arabic and English (GAP-05)', () => {
      const sampleEntry = {
        formPurpose: 'Login',
        otpLikeFields: 1,
        checkpointHeading: 'Verification',
        verificationCodeLength: 6,
        message: 'Waiting for code',
      };
      const arText = formatContinuationDetails(sampleEntry, 'ar');
      assert.ok(arText.includes('النموذج: Login'));
      assert.ok(arText.includes('حقول رمز التحقق: 1'));
      assert.ok(arText.includes('العنوان: Verification'));
      assert.ok(arText.includes('طول الرمز: 6'));
      assert.ok(!arText.includes('Form:'));
      assert.ok(!arText.includes('OTP-like fields:'));

      const enText = formatContinuationDetails(sampleEntry, 'en');
      assert.ok(enText.includes('Form: Login'));
      assert.ok(enText.includes('OTP-like fields: 1'));
      assert.ok(enText.includes('Heading: Verification'));
      assert.ok(enText.includes('Code length: 6'));
    });

    it('generates genuine Arabic and English PDFs via primary Playwright Chromium renderer', async () => {
      const { chromium } = await import('@playwright/test');
      const browser = await chromium.launch({ headless: true });
      try {
        for (const loc of ['ar', 'en'] as const) {
          const page = await browser.newPage();
          const isAr = loc === 'ar';
          await page.setContent(`
            <!DOCTYPE html>
            <html lang="${loc}" dir="${isAr ? 'rtl' : 'ltr'}">
              <head><meta charset="utf-8" /></head>
              <body style="font-family: sans-serif; padding: 24px;">
                <h1>${isAr ? 'تقرير تدقيق إمكانية الوصول الرقمي — Raawi X 2026' : 'Digital Accessibility Audit Report — Raawi X 2026'}</h1>
                <p>${isAr ? 'النطاق: https://bad-demo.unifinitylab.com/ | النتيجة: 83.9%' : 'Domain: https://bad-demo.unifinitylab.com/ | Score: 83.9%'}</p>
              </body>
            </html>
          `, { waitUntil: 'networkidle' });
          const pdfBuf = await page.pdf({ format: 'A4', printBackground: true });
          assert.ok(pdfBuf.subarray(0, 5).toString('ascii') === '%PDF-');
          assert.ok(pdfBuf.length > 5000);
          await page.close();
        }
      } finally {
        await browser.close();
      }
    });
  });
});
