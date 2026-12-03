import { describe, it, expect } from 'vitest';
import {
  redactSensitiveHtmlSnippet,
  redactSensitiveUrl,
  redactSensitiveText,
  extractSafeAttributes,
  buildTechnicalEvidenceBundle,
  getLocalizedFindingMessage,
} from '@raawi-x/core';
import { buildUnifiedScanReport, type UnifiedReportSourceScan } from '../unified-report-builder.js';
import { buildUnifiedPdfTemplateData, computePdfOverlayStyle } from '../unified-pdf-builder.js';
import { ExcelReportGenerator } from '../excel-report-generator.js';
import { withMaskedSensitiveInputs } from '../../utils/screenshot-masking.js';
import { chromium } from 'playwright';

describe('Mission 12.5.1 — Technical Evidence Quality Gate', () => {
  it('P0: redacts populated personal/sensitive values across DOM, attributes, URLs, textarea, and select', () => {
    const inputName = redactSensitiveHtmlSnippet(
      '<input type="text" id="bad-name-input" name="fullName" class="form-control" value="Sara Al-Mansoor">'
    );
    expect(inputName).toContain('id="bad-name-input"');
    expect(inputName).toContain('name="fullName"');
    expect(inputName).toContain('value="[REDACTED]"');
    expect(inputName).not.toContain('Sara Al-Mansoor');

    const inputEmail = redactSensitiveHtmlSnippet(
      '<input type="email" id="bad-email-input" value="sara.invalid-email@example.com">'
    );
    expect(inputEmail).toContain('id="bad-email-input"');
    expect(inputEmail).toContain('value="[REDACTED]"');
    expect(inputEmail).not.toContain('sara.invalid-email');

    const textarea = redactSensitiveHtmlSnippet(
      '<textarea id="notes" name="bio">Private medical notes for Sara</textarea>'
    );
    expect(textarea).toContain('id="notes"');
    expect(textarea).toContain('>[REDACTED]</textarea>');
    expect(textarea).not.toContain('Private medical notes');

    const selectSnippet = redactSensitiveHtmlSnippet(
      '<select id="country"><option value="SA" selected>Saudi Arabia - VIP ID 9912</option></select>'
    );
    expect(selectSnippet).toContain('id="country"');
    expect(selectSnippet).toContain('value="[REDACTED]"');
    expect(selectSnippet).toContain('>[REDACTED]</option>');
    expect(selectSnippet).not.toContain('VIP ID 9912');

    const safeUrl = redactSensitiveUrl(
      'https://portal.example.gov.sa/reset?token=abc123secret&email=sara@example.com&lang=en'
    );
    expect(safeUrl).toContain('token=%5BREDACTED%5D');
    expect(safeUrl).toContain('email=%5BREDACTED%5D');
    expect(safeUrl).toContain('lang=en');
    expect(safeUrl).not.toContain('abc123secret');
    expect(safeUrl).not.toContain('sara@example.com');

    const attrs = extractSafeAttributes(
      '<input type="text" id="bad-name-input" name="fullName" value="Sara Al-Mansoor" data-token="tok_999">'
    );
    expect(attrs.id).toBe('bad-name-input');
    expect(attrs.name).toBe('fullName');
    expect(attrs.value).toBe('[REDACTED]');
    expect(attrs['data-token']).toBe('[REDACTED]');

    expect(redactSensitiveText('Contact sara@example.com with Bearer secret_jwt_123')).toBe(
      'Contact [REDACTED_EMAIL] with Bearer [REDACTED]'
    );
  });

  it('P0: masks populated form values during Playwright screenshot capture while preserving geometry and restoring DOM', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.setContent(`
        <form>
          <input id="name" type="text" value="Sara Al-Mansoor" style="width:220px;height:36px;" />
          <textarea id="msg" style="width:220px;height:60px;">Confidential message</textarea>
          <select id="sel" style="width:220px;height:36px;"><option selected>Secret Option</option></select>
        </form>
      `);

      const beforeBox = await page.locator('#name').boundingBox();
      let maskedDuringCapture = false;
      await withMaskedSensitiveInputs(page, async () => {
        const val = await page.locator('#name').inputValue();
        const taVal = await page.locator('#msg').inputValue();
        const optText = await page.locator('#sel option:checked').textContent();
        const duringBox = await page.locator('#name').boundingBox();
        maskedDuringCapture =
          val.includes('•') &&
          !val.includes('Sara') &&
          taVal.includes('•') &&
          !taVal.includes('Confidential') &&
          Boolean(optText?.includes('•')) &&
          duringBox?.width === beforeBox?.width &&
          duringBox?.height === beforeBox?.height;
        return page.screenshot();
      });

      expect(maskedDuringCapture).toBe(true);
      expect(await page.locator('#name').inputValue()).toBe('Sara Al-Mansoor');
      expect(await page.locator('#msg').inputValue()).toBe('Confidential message');
    } finally {
      await browser.close();
    }
  }, 30000);

  it('P1: enforces honest provenance (no source-mapped when unavailable) and DOM-derived partial verification', () => {
    const bundle = buildTechnicalEvidenceBundle({
      occurrenceId: 'WC-001-001-OCC-001-abc123',
      findingId: 'finding_1',
      scanId: 'scan_test_1251',
      pageNumber: 1,
      pageUrl: 'https://bad-demo.unifinitylab.com/?token=secret_123',
      wcagId: '4.1.2',
      ruleId: 'wcag-4.1.2',
      status: 'fail',
      selector: '#bad-name-input',
      domPath: '#bad-name-input',
      elementTag: 'input',
      accessibleName: '',
      domSnippet: '<input type="text" id="bad-name-input" name="fullName" value="Sara Al-Mansoor">',
      diagnostic: 'Form control missing accessible name',
      howToVerify: 'Inspect accessible name',
      recommendedAction: 'Add <label>',
      boundingBox: null,
      evidenceIds: ['EV-0001'],
      metadata: {
        computedRole: 'textbox',
        namingMechanism: 'none',
        computedBy: 'computed-dom',
      },
    });

    expect(bundle.sourceMapping.available).toBe(false);
    expect(bundle.provenance.some((p) => p.category === 'source-mapped')).toBe(false);
    expect(bundle.accessibilityEvidence?.computedBy).toBe('computed-dom');
    expect(bundle.accessibilityEvidence?.verificationStatus).toBe('partial');
    expect(bundle.accessibilityEvidence?.verificationNote).toContain(
      'DOM-derived accessible-name computation — partial verification'
    );
    expect(bundle.completeness.status).toBe('partial');
    expect(bundle.completeness.isHistoricalFallback).toBe(false);
    expect(bundle.completeness.optionalUnavailable).toContain('Original application source mapping unavailable');
    expect(JSON.stringify(bundle)).not.toContain('Sara Al-Mansoor');
    expect(JSON.stringify(bundle)).not.toContain('secret_123');
  });

  it('P1: computePdfOverlayStyle keeps bounding box proportional and inside image bounds', () => {
    const tallOverlay = computePdfOverlayStyle({
      x: 100,
      y: 3500,
      width: 240,
      height: 40,
      screenshotWidth: 1280,
      screenshotHeight: 4000,
    });
    expect(tallOverlay.leftPct).toBeCloseTo(7.8125, 2);
    expect(tallOverlay.topPct).toBeCloseTo(87.5, 2);
    expect(tallOverlay.widthPct).toBeCloseTo(18.75, 2);
    expect(tallOverlay.heightPct).toBeCloseTo(1.0, 2);
    expect(tallOverlay.leftPct + tallOverlay.widthPct).toBeLessThanOrEqual(100);
    expect(tallOverlay.topPct + tallOverlay.heightPct).toBeLessThanOrEqual(100);

    const checkboxOverlay = computePdfOverlayStyle({
      x: 1265,
      y: 710,
      width: 14,
      height: 14,
      screenshotWidth: 1280,
      screenshotHeight: 720,
    });
    expect(checkboxOverlay.leftPct + checkboxOverlay.widthPct).toBeLessThanOrEqual(100.01);
    expect(checkboxOverlay.topPct + checkboxOverlay.heightPct).toBeLessThanOrEqual(100.01);
    expect(checkboxOverlay.cssText).toContain('min-width:6px;min-height:6px;');
  });

  it('P1: maintains single-scan occurrence parity and redaction across UnifiedScanReport, PDF, and Excel', async () => {
    const linkDiag = 'Generic link text "Click here" may lack context. Nearby text: "Click here Read more"';
    expect(getLocalizedFindingMessage(linkDiag, 'en')).toBe(linkDiag);
    const arLinkDiag = getLocalizedFindingMessage(linkDiag, 'ar');
    expect(arLinkDiag).toBe(
      'قد لا يوضح نص الرابط العام «Click here» وجهة الرابط بمفرده. النصوص المجاورة: «Click here Read more».'
    );
    expect(arLinkDiag).toContain('«Click here»');
    expect(arLinkDiag).toContain('«Click here Read more»');

    const sourceScan: UnifiedReportSourceScan = {
      scanId: 'scan_parity_1251',
      seedUrl: 'https://bad-demo.unifinitylab.com/',
      status: 'completed',
      pages: [
        {
          pageNumber: 1,
          url: 'https://bad-demo.unifinitylab.com/',
          screenshotPath: 'pages/1/screenshot.png',
          findings: [
            {
              id: 'f-412',
              ruleId: 'wcag-4.1.2',
              wcagId: '4.1.2',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Missing accessible name',
              howToVerify: 'Check label',
              evidence: [
                {
                  selector: '#bad-name-input',
                  value: '<input id="bad-name-input" type="text" name="fullName" value="Sara Al-Mansoor">',
                  boundingBox: {
                    x: 40,
                    y: 120,
                    width: 280,
                    height: 38,
                    screenshotWidth: 1280,
                    screenshotHeight: 2400,
                  },
                },
                {
                  selector: '#bad-email-input',
                  value: '<input id="bad-email-input" type="email" value="sara.invalid-email">',
                  boundingBox: {
                    x: 40,
                    y: 180,
                    width: 280,
                    height: 38,
                    screenshotWidth: 1280,
                    screenshotHeight: 2400,
                  },
                },
              ],
            },
          ],
          visionFindings: [],
          agentFindings: [],
        },
      ],
    };

    const report = buildUnifiedScanReport(sourceScan);
    expect(report.occurrenceCounts.actionableOccurrences).toBe(2);
    expect(report.counts.actionableFindings).toBe(1);

    const pdfData = buildUnifiedPdfTemplateData(report, {
      locale: 'en',
      reportContent: {
        introduction: 'Intro',
        executiveSummary: 'Summary',
        keyFindings: 'Findings',
        recommendations: 'Fix',
      },
      logoDataUrl: '',
      poweredByLogoDataUrl: '',
      screenshotDataUrls: new Map([['pages/1/screenshot.png', 'data:image/png;base64,AA==']]),
      includeScreenshots: true,
    });
    const pdfSerialized = JSON.stringify(pdfData);
    expect(pdfSerialized).toContain('evidence-img-stage');
    expect(pdfSerialized).toContain('evidence-img-wrap');
    expect(pdfSerialized).not.toContain('Sara Al-Mansoor');
    expect(pdfSerialized).not.toContain('sara.invalid-email');
    expect(pdfSerialized).not.toContain('source-mapped');
    expect(pdfData.totalFindingsLabel).toBe('Actionable Rule Groups');
    expect(pdfData.failedRulesLabel).toBe('Failed Rule Evaluations');
    expect(pdfSerialized).toContain('dir=\\"ltr\\" class=\\"ltr-inline\\"');
    for (const occ of report.occurrences) {
      expect(pdfSerialized).toContain(occ.occurrenceId);
    }

    // Minimal valid 64x64 RGBA PNG (>= 32x32 required by validateEvidenceImageBuffer)
    const { deflateSync } = await import('node:zlib');
    const mkChunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const t = Buffer.from(type, 'ascii');
      const crcBuf = Buffer.concat([t, data]);
      let c = 0xffffffff;
      for (let i = 0; i < crcBuf.length; i++) {
        c ^= crcBuf[i];
        for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
      }
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
      return Buffer.concat([len, t, data, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(64, 0);
    ihdr.writeUInt32BE(64, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const raw = Buffer.alloc(64 * (1 + 64 * 4), 255);
    for (let y = 0; y < 64; y++) raw[y * (1 + 64 * 4)] = 0;
    const valid64Png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      mkChunk('IHDR', ihdr),
      mkChunk('IDAT', deflateSync(raw)),
      mkChunk('IEND', Buffer.alloc(0)),
    ]);
    const excelGen = new ExcelReportGenerator();
    const wb = await excelGen.generateExcelReportFromUnified(report, 'en', {
      screenshotBuffers: new Map([['pages/1/screenshot.png', valid64Png]]),
    });
    const visSheet = wb.getWorksheet('Visual Evidence');
    expect(visSheet).toBeDefined();
    expect(visSheet!.getImages().length).toBe(2);
    const techSheet = wb.getWorksheet('Technical Evidence');
    expect(techSheet).toBeDefined();
    const rowsText: string[] = [];
    techSheet!.eachRow((r) => rowsText.push(JSON.stringify(r.values)));
    const combinedExcel = rowsText.join('\n');
    expect(combinedExcel).not.toContain('Sara Al-Mansoor');
    expect(combinedExcel).not.toContain('sara.invalid-email');
    for (const occ of report.occurrences) {
      expect(combinedExcel).toContain(occ.occurrenceId);
    }
  });

  it('Mission 12.5.3: localizes WCAG 2.4.13 / W3C F78 and occurrence diagnostics in Arabic Executive & Technical PDFs', () => {
    const f78Summary =
      'Found 17 focusable target(s) failing WCAG 2.4.13 under W3C F78 (author-suppressed outline with 0px indicator).';
    const f78Occ =
      'W3C F78: Author CSS suppresses focus outline (outline: none/0) with no visible alternative indicator; 0px focus indicator fails 2px perimeter and 3:1 contrast requirements.';

    expect(getLocalizedFindingMessage(f78Summary, 'en')).toBe(f78Summary);
    const arSummary = getLocalizedFindingMessage(f78Summary, 'ar');
    expect(arSummary).toBe(
      'تم رصد 17 عنصرًا قابلاً للتركيز لا يستوفي المعيار WCAG 2.4.13 وفقًا لتقنية الإخفاق F78 الصادرة عن W3C، بسبب تعطيل مؤشر التركيز بواسطة CSS وعدم ظهور مؤشر بديل (بسمك 0 بكسل).'
    );
    expect(arSummary).toContain('17');
    expect(arSummary).toContain('WCAG 2.4.13');
    expect(arSummary).toContain('W3C');
    expect(arSummary).toContain('F78');

    const linkDiag = 'Generic link text "Click here" may lack context. Nearby text: "Click here Read more"';
    expect(getLocalizedFindingMessage(linkDiag, 'en')).toBe(linkDiag);
    const arLinkDiag = getLocalizedFindingMessage(linkDiag, 'ar');
    expect(arLinkDiag).toBe(
      'قد لا يوضح نص الرابط العام «Click here» وجهة الرابط بمفرده. النصوص المجاورة: «Click here Read more».'
    );
    expect(arLinkDiag).toContain('«Click here»');
    expect(arLinkDiag).toContain('«Click here Read more»');

    const sourceScan: UnifiedReportSourceScan = {
      scanId: 'scan_m1253_loc',
      seedUrl: 'https://bad-demo.unifinitylab.com/',
      status: 'completed',
      pages: [
        {
          pageNumber: 1,
          url: 'https://bad-demo.unifinitylab.com/',
          findings: [
            {
              id: 'f-2413',
              ruleId: 'wcag-2.4.13',
              wcagId: '2.4.13',
              level: 'AAA',
              status: 'fail',
              confidence: 'high',
              message: f78Summary,
              howToVerify: 'Restore visible focus indicators',
              evidence: [
                {
                  selector: '#submit-btn',
                  description: f78Occ,
                  value: '<button id="submit-btn">Submit</button>',
                },
              ],
            },
            {
              id: 'f-412',
              ruleId: 'wcag-4.1.2',
              wcagId: '4.1.2',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Found 1 form control(s) without accessible names',
              howToVerify: 'Check label',
              evidence: [
                {
                  selector: '#bad-name-input',
                  description: 'No accessible name found (no label[for="bad-name-input"], no aria-label, no aria-labelledby)',
                  value: '<input id="bad-name-input" type="text">',
                },
              ],
            },
          ],
          visionFindings: [],
          agentFindings: [],
        },
      ],
    };

    const report = buildUnifiedScanReport(sourceScan);
    const content = {
      introduction: 'مقدمة',
      executiveSummary: 'ملخص',
      keyFindings: 'نتائج',
      recommendations: 'توصيات',
    };

    const execAr = buildUnifiedPdfTemplateData(report, {
      locale: 'ar',
      profile: 'executive',
      reportContent: content,
      logoDataUrl: '',
      poweredByLogoDataUrl: '',
    });
    expect(execAr.findingsBodyHtml).toContain(arSummary);
    expect(execAr.findingsBodyHtml).not.toContain('Found 17 focusable target(s)');

    const techAr = buildUnifiedPdfTemplateData(report, {
      locale: 'ar',
      profile: 'technical',
      reportContent: content,
      logoDataUrl: '',
      poweredByLogoDataUrl: '',
    });
    expect(techAr.findingsBodyHtml).toContain('تقنية الإخفاق W3C F78');
    expect(techAr.findingsBodyHtml).toContain('لم يتم العثور على اسم برمجي متاح');
    expect(techAr.findingsBodyHtml).not.toContain('Author CSS suppresses focus outline');
    expect(techAr.findingsBodyHtml).not.toContain('No accessible name found');
  });
});
