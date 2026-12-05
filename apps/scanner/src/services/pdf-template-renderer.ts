/**
 * PDF Template Renderer
 * 
 * Renders HTML template to PDF using Playwright
 * Falls back to pdf-lib if Playwright fails
 */

import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'url';
import type { Browser } from 'playwright';
import { launchChromium } from '../crawler/browser-launch.js';
import { PDFBool, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { StructuredLogger } from '../utils/logger.js';
import { buildEmbeddedPdfFontFaces } from '../utils/pdf-embedded-fonts.js';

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
}

export class PDFTemplateRenderer {
  private logger: StructuredLogger;
  private browser: Browser | null = null;

  constructor(scanId?: string) {
    this.logger = new StructuredLogger(scanId);
  }

  /**
   * Render HTML template to PDF using Playwright
   */
  async renderToPDF(data: TemplateData): Promise<Buffer> {
    try {
      // Try Playwright first (better quality)
      return await this.renderWithPlaywright(data);
    } catch (error) {
      this.logger.warn('Playwright PDF rendering failed, using fallback', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      // Fallback to pdf-lib
      return await this.renderWithPdfLib(data);
    }
  }

  /**
   * Render using Playwright (high quality, supports CSS)
   */
  private async renderWithPlaywright(data: TemplateData): Promise<Buffer> {
    if (!this.browser) {
      this.browser = await launchChromium();
    }

    const page = await this.browser.newPage();
    page.setDefaultTimeout(90_000);
    
    try {
      // Load template
      const templatePath = join(__dirname, '../templates/report-template.html');
      let template = await readFile(templatePath, 'utf-8');

      const embeddedFonts = await buildEmbeddedPdfFontFaces();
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

      const mergedData: Record<string, string> = {
        ...data,
        pageCss: data.pageCss || defaultPageCss,
        coverInfoHtml: data.coverInfoHtml || defaultCoverInfoHtml,
      };
      
      // Replace all template variables
      Object.entries(mergedData).forEach(([key, value]) => {
        const regex = new RegExp(`{{${key}}}`, 'g');
        template = template.replace(regex, String(value || ''));
      });
      
      // Set content
      // Avoid networkidle: Google Fonts / external assets can prevent idle and hang PDF export.
      await page.setContent(template, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await page
        .evaluate(async () => {
          try {
            await document.fonts?.ready;
          } catch {
            /* ignore */
          }
        })
        .catch(() => undefined);
      
      // Generate PDF
      const safeFooterMeta = String(data.footerText || data.reportTitle || 'Basir Accessibility Report')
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
      const pdfBuffer = await page.pdf(pdfOptions as Parameters<typeof page.pdf>[0]);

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
    } finally {
      await page.close();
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
   * Cleanup browser instance
   */
  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }
}

