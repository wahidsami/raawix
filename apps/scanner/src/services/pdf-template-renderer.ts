/**
 * PDF Template Renderer
 * 
 * Renders HTML template to PDF using Playwright
 * Falls back to pdf-lib if Playwright fails
 */

import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'url';
import { PDFBool, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { StructuredLogger } from '../utils/logger.js';
import { buildEmbeddedPdfFontFaces } from '../utils/pdf-embedded-fonts.js';
import { pdfBrowserManager } from './pdf-browser-manager.js';
import { getPdfPayloadBudget, measureHtmlPayloadMetrics } from './pdf-payload-budget.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export interface TemplateData {
  // Logos
  logoDataUrl: string;
  entityLogoDataUrl?: string;
  entityLogoDisplay?: string;
  poweredByLogoDataUrl: string;
  
  // Cover page
  reportTitle: string;
  subtitle: string;
  entityName: string;
  propertyName: string;
  scanDate: string;
  entityCode: string;
  auditModeLabel: string;
  auditModeText: string;
  pageCss?: string;
  coverInfoHtml?: string;
  
  // Labels (i18n)
  entityLabel: string;
  propertyLabel: string;
  scanDateLabel: string;
  entityCodeLabel: string;
  
  // Introduction
  introductionTitle: string;
  introductionContent: string;
  reportGeneratedOn: string;
  generationDate: string;
  
  // Executive Summary
  executiveSummaryTitle: string;
  wcagALabel: string;
  wcagAALabel: string;
  needsReviewLabel: string;
  scoreA: string;
  scoreAA: string;
  needsReviewRate: string;
  scoreADetail: string;
  scoreAADetail: string;
  needsReviewDetail: string;
  
  // Statistics
  scanStatisticsTitle: string;
  totalPagesLabel: string;
  totalFindingsLabel: string;
  failedRulesLabel: string;
  needsReviewRulesLabel: string;
  totalPages: string;
  totalFindings: string;
  failedRules: string;
  needsReviewRules: string;
  
  // Findings
  keyFindingsTitle: string;
  keyFindingsContent: string;
  topFindingsTitle: string;
  wcagIdHeader: string;
  levelHeader: string;
  statusHeader: string;
  descriptionHeader: string;
  pageHeader: string;
  findingsRows: string;

  /** Analysis AI agent (keyboard simulation + optional AI enrichment) */
  analysisAgentFindingsLabel: string;
  totalAnalysisAgentFindings: string;
  analysisAgentTitle: string;
  analysisAgentIntro: string;
  analysisAgentTraceTitle: string;
  analysisAgentTraceIntro: string;
  analysisAgentTraceSummaryText: string;
  analysisAgentTraceTableOrEmpty: string;
  analysisAgentTableOrEmpty: string;
  modeOverviewHtml: string;
  findingsBodyHtml: string;
  
  // Footer
  footerText: string;
  reportGeneratedBy: string;
  disclaimerText: string;
  
  // Layout
  locale: 'en' | 'ar';
  direction: 'ltr' | 'rtl';
  landscape: string;
  pageWidth: string;
  pageMinHeight: string;

  /** Optional payload budget telemetry from unified-pdf-builder */
  payloadBudgetMeta?: {
    cropCount: number;
    cropBytes: number;
    fullPagePreviewCount: number;
    fullPagePreviewBytes: number;
    omittedInlineImages: number;
  };
}

export class PDFTemplateRenderer {
  private logger: StructuredLogger;
  private scanId?: string;

  constructor(scanId?: string) {
    this.scanId = scanId;
    this.logger = new StructuredLogger(scanId);
  }

  /**
   * Render HTML template to PDF using Playwright
   */
  async renderToPDF(
    data: TemplateData,
    options?: { profile?: 'executive' | 'technical'; renderRequestId?: string }
  ): Promise<Buffer> {
    const renderRequestId = options?.renderRequestId || randomUUID().slice(0, 8);
    const profile = options?.profile || (data.landscape === 'true' ? 'executive' : 'technical');
    try {
      // Try Playwright first (better quality)
      return await this.renderWithPlaywright(data, { renderRequestId, profile });
    } catch (error) {
      this.logger.warn('Playwright PDF rendering failed, using fallback', {
        renderRequestId,
        scanId: this.scanId,
        locale: data.locale,
        profile,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      // Fallback to pdf-lib
      return await this.renderWithPdfLib(data);
    }
  }

  /**
   * Render using Playwright (high quality, supports CSS) with isolated BrowserContext
   */
  private async renderWithPlaywright(
    data: TemplateData,
    meta: { renderRequestId: string; profile: 'executive' | 'technical' }
  ): Promise<Buffer> {
    const totalStart = Date.now();
    const htmlStart = Date.now();

    // Load template & embedded fonts outside browser context
    const templatePath = join(__dirname, '../templates/report-template.html');
    let template = await readFile(templatePath, 'utf-8');

    const embeddedFonts = await buildEmbeddedPdfFontFaces();
    const fontBytes = Buffer.byteLength(embeddedFonts, 'utf8');
    template = template.replace('</title>', `</title>\n${embeddedFonts}`);

    const isLandscape = data.landscape === 'true';
    const defaultPageCss = isLandscape
      ? `@page { size: A4 landscape; margin: 14mm 12mm 16mm 12mm; }\n@page :first { size: A4 landscape; margin: 0mm; }`
      : `@page { size: A4; margin: 15mm 14mm 18mm 14mm; }\n@page :first { size: A4; margin: 0mm; }`;
    const defaultCoverInfoHtml = [
      `<div><strong>${data.entityLabel}:</strong> ${data.entityName}</div>`,
      `<div><strong>${data.propertyLabel}:</strong> ${data.propertyName}</div>`,
      `<div><strong>${data.scanDateLabel}:</strong> ${data.scanDate}</div>`,
      `<div><strong>${data.entityCodeLabel}:</strong> ${data.entityCode}</div>`,
      `<div><strong>${data.auditModeLabel}:</strong> ${data.auditModeText}</div>`,
    ].join('\n');

    const { payloadBudgetMeta, ...stringFields } = data;
    const mergedData: Record<string, string> = {
      ...(stringFields as Record<string, string>),
      pageCss: data.pageCss || defaultPageCss,
      coverInfoHtml: data.coverInfoHtml || defaultCoverInfoHtml,
    };

    // Measure HTML size before inserting findingsBodyHtml (which holds inline evidence images)
    let htmlWithoutFindings = template;
    Object.entries(mergedData).forEach(([key, value]) => {
      if (key === 'findingsBodyHtml') return;
      const regex = new RegExp(`{{${key}}}`, 'g');
      htmlWithoutFindings = htmlWithoutFindings.replace(regex, String(value || ''));
    });
    const htmlBytesBeforeEvidence = Buffer.byteLength(
      htmlWithoutFindings.replace(/{{findingsBodyHtml}}/g, ''),
      'utf8'
    );

    // Replace all template variables
    Object.entries(mergedData).forEach(([key, value]) => {
      const regex = new RegExp(`{{${key}}}`, 'g');
      template = template.replace(regex, String(value || ''));
    });

    const budget = getPdfPayloadBudget(meta.profile);
    let metrics = measureHtmlPayloadMetrics({
      html: template,
      htmlBytesBeforeEvidence,
      fontBytes,
      cropCount: payloadBudgetMeta?.cropCount ?? 0,
      cropBytes: payloadBudgetMeta?.cropBytes ?? 0,
      fullPagePreviewCount: payloadBudgetMeta?.fullPagePreviewCount ?? 0,
      fullPagePreviewBytes: payloadBudgetMeta?.fullPagePreviewBytes ?? 0,
      omittedInlineImages: payloadBudgetMeta?.omittedInlineImages ?? 0,
      maxTotalHtmlBytes: budget.maxTotalHtmlBytes,
    });

    // Hard safety guard: if HTML still exceeds maxTotalHtmlBytes, strip inline evidence <img> tags from bottom up
    if (metrics.budgetExceeded) {
      let strippedCount = 0;
      const imgDataRegex = /<img\b[^>]*\bsrc="data:image\/[^"]+"[^>]*>/g;
      const matches = Array.from(template.matchAll(imgDataRegex));
      // Keep first 3 images (cover/poweredBy/entity logos) and strip large evidence images from the end
      for (let i = matches.length - 1; i >= 3 && Buffer.byteLength(template, 'utf8') > budget.maxTotalHtmlBytes; i--) {
        const m = matches[i];
        if (m[0].length > 4096) {
          template = template.replace(m[0], '');
          strippedCount += 1;
        }
      }
      metrics = measureHtmlPayloadMetrics({
        html: template,
        htmlBytesBeforeEvidence,
        fontBytes,
        cropCount: payloadBudgetMeta?.cropCount ?? 0,
        cropBytes: payloadBudgetMeta?.cropBytes ?? 0,
        fullPagePreviewCount: payloadBudgetMeta?.fullPagePreviewCount ?? 0,
        fullPagePreviewBytes: payloadBudgetMeta?.fullPagePreviewBytes ?? 0,
        omittedInlineImages: (payloadBudgetMeta?.omittedInlineImages ?? 0) + strippedCount,
        maxTotalHtmlBytes: budget.maxTotalHtmlBytes,
      });
    }

    const htmlPrepMs = Date.now() - htmlStart;
    const renderTimeoutMs = parseInt(process.env.PDF_RENDER_TIMEOUT_MS || '120000', 10);
    const fontWaitMs = parseInt(process.env.PDF_FONT_READY_TIMEOUT_MS || '5000', 10);

    this.logger.info('PDF HTML prepared for Playwright render', {
      renderRequestId: meta.renderRequestId,
      scanId: this.scanId,
      locale: data.locale,
      profile: meta.profile,
      htmlPrepMs,
      htmlBytes: metrics.totalHtmlBytes,
      ...metrics,
    });

    const pdfBuffer = await pdfBrowserManager.withIsolatedPageRetry(
      {
        renderRequestId: meta.renderRequestId,
        scanId: this.scanId,
        locale: data.locale,
        profile: meta.profile,
        timeoutMs: renderTimeoutMs,
        blockExternalNetwork: true,
      },
      async (page) => {
        const setContentStart = Date.now();
        // Avoid networkidle: Google Fonts / external assets can prevent idle and hang PDF export.
        await page.setContent(template, { waitUntil: 'domcontentloaded', timeout: renderTimeoutMs });
        const setContentMs = Date.now() - setContentStart;

        const fontStart = Date.now();
        await Promise.race([
          page
            .evaluate(async () => {
              try {
                await document.fonts?.ready;
              } catch {
                /* ignore */
              }
            })
            .catch(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, fontWaitMs)),
        ]);
        const fontReadyMs = Date.now() - fontStart;

        const safeFooterMeta = String(data.footerText || data.reportTitle || 'Raawi X Accessibility Report')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        const pdfOptions = {
          format: 'A4' as const,
          landscape: isLandscape,
          printBackground: true,
          preferCSSPageSize: true,
          displayHeaderFooter: true,
          headerTemplate: '<div></div>',
          footerTemplate: `<div style="width:100%;font-size:8.5px;color:#64748b;display:flex;justify-content:space-between;align-items:center;font-family:sans-serif;padding:0 14mm;direction:${data.direction || 'ltr'};"><span>${safeFooterMeta}</span><span>${data.locale === 'ar' ? 'صفحة' : 'Page'} <span class="pageNumber"></span> ${data.locale === 'ar' ? 'من' : 'of'} <span class="totalPages"></span></span></div>`,
          tagged: true,
          outline: true,
        };

        const printStart = Date.now();
        const rawPdf = await page.pdf(pdfOptions as Parameters<typeof page.pdf>[0]);
        const pdfPrintMs = Date.now() - printStart;

        this.logger.info('PDF Playwright render completed', {
          renderRequestId: meta.renderRequestId,
          scanId: this.scanId,
          locale: data.locale,
          profile: meta.profile,
          setContentMs,
          fontReadyMs,
          pdfPrintMs,
          totalMs: Date.now() - totalStart,
          pdfBytes: rawPdf.length,
        });

        return rawPdf;
      }
    );

    try {
      const pdfDoc = await PDFDocument.load(pdfBuffer);
      pdfDoc.setTitle(`${data.reportTitle || 'Raawi X Accessibility Report'} - ${data.entityName || ''}`.trim());
      pdfDoc.setAuthor('Raawi X Accessibility Platform');
      pdfDoc.setSubject(data.locale === 'ar' ? 'تقرير تقييم إمكانية الوصول WCAG' : 'WCAG Accessibility Assessment Report');
      pdfDoc.setCreator('Raawi X Unified Reporting Engine');
      pdfDoc.setProducer('Raawi X Playwright Chromium');
      pdfDoc.setLanguage(data.locale === 'ar' ? 'ar' : 'en');

      // Ensure ViewerPreferences.DisplayDocTitle = true and MarkInfo.Marked = true
      const viewerPrefs = pdfDoc.context.obj({ DisplayDocTitle: PDFBool.True });
      pdfDoc.catalog.set(PDFName.of('ViewerPreferences'), viewerPrefs);
      if (!pdfDoc.catalog.get(PDFName.of('MarkInfo'))) {
        pdfDoc.catalog.set(PDFName.of('MarkInfo'), pdfDoc.context.obj({ Marked: PDFBool.True }));
      }

      // Add RoleMap for non-standard PDF 1.7 structure types emitted by Chromium (Strong, Code, Em, Title)
      const structRootRef = pdfDoc.catalog.get(PDFName.of('StructTreeRoot'));
      if (structRootRef) {
        const structRoot = pdfDoc.context.lookup(structRootRef);
        if (structRoot instanceof PDFDict) {
          const roleMap = pdfDoc.context.obj({
            Strong: PDFName.of('Span'),
            Code: PDFName.of('Span'),
            Em: PDFName.of('Span'),
            Title: PDFName.of('H1'),
          });
          structRoot.set(PDFName.of('RoleMap'), roleMap);
        }
      }

      const updatedBytes = await pdfDoc.save();
      return Buffer.from(updatedBytes);
    } catch {
      return Buffer.from(pdfBuffer);
    }
  }

  /**
   * Fallback: Render using pdf-lib (basic, no CSS)
   * This is a minimal fallback - the main endpoint handles full fallback
   */
  private async renderWithPdfLib(data: TemplateData): Promise<Buffer> {
    // Re-throw to let main endpoint handle fallback
    throw new Error('Playwright rendering failed, fallback handled by main endpoint');
  }

  /**
   * Cleanup (shared browser lifecycle is owned by pdfBrowserManager)
   */
  async close(): Promise<void> {
    // Context and page are already closed per-render in withIsolatedPageRetry.
  }
}

