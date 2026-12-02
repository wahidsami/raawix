import ExcelJS from 'exceljs';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  getLocalizedAuthCoverage,
  getLocalizedFindingMessage,
  getWCAGRuleTitle,
  type UnifiedScanReport,
  type UnifiedSeverity,
} from '@raawi-x/core';
import { config } from '../config.js';
import { scanRepository } from '../db/scan-repository.js';
import { validateEvidenceImageBuffer } from '../utils/image-evidence-validator.js';
import {
  buildUnifiedScanReport,
  loadUnifiedScanReport,
  type UnifiedReportSourceScan,
} from './unified-report-builder.js';

function localizeSeverity(severity: UnifiedSeverity, locale: 'en' | 'ar'): string {
  if (locale === 'ar') {
    switch (severity) {
      case 'critical':
        return 'حرج';
      case 'high':
        return 'مرتفع';
      case 'moderate':
        return 'متوسط';
      case 'low':
        return 'منخفض';
      case 'info':
      default:
        return 'معلومة';
    }
  }
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

function localizeStatus(status: string, locale: 'en' | 'ar'): string {
  if (locale === 'ar') {
    if (status === 'fail') return 'فشل';
    if (status === 'needs_review') return 'يحتاج مراجعة';
    if (status === 'pass') return 'ناجح';
    return 'غير منطبق';
  }
  if (status === 'fail') return 'Fail';
  if (status === 'needs_review') return 'Needs Review';
  if (status === 'pass') return 'Pass';
  return 'N/A';
}

function styleHeaderRow(row: ExcelJS.Row): void {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF059669' },
    };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FF047857' } },
    };
  });
}

function severityFillColor(severity: UnifiedSeverity): string | null {
  switch (severity) {
    case 'critical':
      return 'FFFEE2E2';
    case 'high':
      return 'FFFFEDD5';
    case 'moderate':
      return 'FFFEF3C7';
    case 'low':
      return 'FFE0F2FE';
    default:
      return null;
  }
}

export class ExcelReportGenerator {
  /**
   * Generate Excel workbook from scanId using the canonical UnifiedScanReport.
   */
  async generateExcelReport(scanId: string, locale: 'en' | 'ar' = 'en'): Promise<ExcelJS.Workbook> {
    let report = await loadUnifiedScanReport(scanId);
    if (!report) {
      const fallbackScan = await scanRepository.getScan(scanId).catch(() => null);
      if (fallbackScan) {
        const raw = fallbackScan as any;
        const pages = Array.isArray(raw.pages) ? raw.pages : [];
        // Attach top-level findings/agentFindings/visionFindings to matching pages if not nested
        const hasNestedFindings = pages.some((p: any) => Array.isArray(p.findings));
        const normalizedPages =
          pages.length > 0 && hasNestedFindings
            ? pages
            : [
                {
                  pageNumber: 1,
                  url: raw.seedUrl || raw.property?.domain || 'https://example.com',
                  findings: raw.findings || [],
                  visionFindings: raw.visionFindings || [],
                  agentFindings: raw.agentFindings || [],
                },
              ];
        report = buildUnifiedScanReport({
          ...raw,
          scanId: raw.scanId || raw.id || scanId,
          seedUrl: raw.seedUrl || raw.property?.domain || 'https://example.com',
          pages: normalizedPages,
        } as UnifiedReportSourceScan);
      }
    }
    if (!report) {
      throw new Error(`Scan ${scanId} not found`);
    }
    return this.generateExcelReportFromUnified(report, locale, { outputDir: config.outputDir });
  }

  /**
   * Pure generator from UnifiedScanReport (Single Source of Truth).
   */
  async generateExcelReportFromUnified(
    report: UnifiedScanReport,
    locale: 'en' | 'ar' = 'en',
    options: { outputDir?: string; maxEmbeddedThumbnails?: number } = {}
  ): Promise<ExcelJS.Workbook> {
    const isRTL = locale === 'ar';
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Raawi X Unified Reporting Engine';
    workbook.lastModifiedBy = 'Raawi X';
    workbook.created = new Date();
    workbook.modified = new Date();
    workbook.title = isRTL
      ? `تقرير إمكانية الوصول الموحد - ${report.scanId}`
      : `Unified Accessibility Report - ${report.scanId}`;

    this.addExecutiveSummarySheet(workbook, report, locale, isRTL);
    this.addFindingsSheet(workbook, report, locale, isRTL);

    if (report.agentAnalysis.enabled || report.agentAnalysis.observationCount > 0) {
      this.addAgentAnalysisSheet(workbook, report, locale, isRTL);
    }

    await this.addVisualEvidenceSheet(workbook, report, locale, isRTL, options);
    this.addRecommendationsSheet(workbook, report, locale, isRTL);
    this.addMethodologySheet(workbook, report, locale, isRTL);

    return workbook;
  }

  private addExecutiveSummarySheet(
    workbook: ExcelJS.Workbook,
    report: UnifiedScanReport,
    locale: 'en' | 'ar',
    isRTL: boolean
  ): void {
    const sheet = workbook.addWorksheet(isRTL ? 'الملخص التنفيذي' : 'Executive Summary', {
      views: [{ rightToLeft: isRTL }],
    });
    sheet.columns = [
      { key: 'metric', width: 34 },
      { key: 'value', width: 42 },
      { key: 'notes', width: 52 },
    ];

    const header = sheet.addRow([
      isRTL ? 'البند' : 'Metric / Field',
      isRTL ? 'القيمة' : 'Value',
      isRTL ? 'التفاصيل / الملاحظات' : 'Details / Notes',
    ]);
    styleHeaderRow(header);

    const entityName = isRTL && report.entity?.nameAr ? report.entity.nameAr : report.entity?.nameEn || 'N/A';
    const propertyName =
      isRTL && report.property?.displayNameAr
        ? report.property.displayNameAr
        : report.property?.displayNameEn || report.property?.domain || report.hostname;

    const rows: Array<[string, string | number, string]> = [
      [isRTL ? 'معرف الفحص' : 'Scan ID', report.scanId, report.scanName || ''],
      [isRTL ? 'الجهة' : 'Entity', entityName, report.entity?.code || ''],
      [isRTL ? 'الموقع الإلكتروني' : 'Website / Property', propertyName, report.seedUrl],
      [
        isRTL ? 'نمط الفحص' : 'Audit Mode',
        report.auditMode === 'raawi-agent'
          ? isRTL
            ? 'راوي الموحد (القواعد + الوكيل)'
            : 'Unified (Automated + Raawi Agent)'
          : isRTL
            ? 'راوي الموحد (الفحص القياسي)'
            : 'Unified (Classic Automated)',
        report.methodology.standard,
      ],
      [isRTL ? 'إصدار WCAG والمستوى' : 'WCAG Version & Target', `WCAG ${report.wcagVersion}`, report.conformanceLevel],
      [
        isRTL ? 'تاريخ الإكمال' : 'Completed At',
        report.completedAt ? new Date(report.completedAt).toISOString().split('T')[0] : report.status,
        report.status,
      ],
      [
        isRTL ? 'نتيجة WCAG المستوى A' : 'WCAG Level A Score',
        report.scores.scoreA !== null ? `${report.scores.scoreA.toFixed(1)}%` : 'N/A',
        `${report.scores.aCounts.passed}/${report.scores.aCounts.total} ${isRTL ? 'نجح' : 'passed'}`,
      ],
      [
        isRTL ? 'نتيجة WCAG المستوى AA' : 'WCAG Level AA Score',
        report.scores.scoreAA !== null ? `${report.scores.scoreAA.toFixed(1)}%` : 'N/A',
        `${report.scores.aaCounts.passed}/${report.scores.aaCounts.total} ${isRTL ? 'نجح' : 'passed'}`,
      ],
      [
        isRTL ? 'نتيجة WCAG المستوى AAA' : 'WCAG Level AAA Score',
        report.scores.scoreAAA !== null ? `${report.scores.scoreAAA.toFixed(1)}%` : 'N/A',
        `${report.scores.aaaCounts.passed}/${report.scores.aaaCounts.total} ${isRTL ? 'نجح' : 'passed'}`,
      ],
      [
        isRTL ? 'معدل الحاجة للمراجعة' : 'Needs Review Rate',
        `${report.scores.needsReviewRate.toFixed(1)}%`,
        `${report.counts.needsReviewResults} ${isRTL ? 'نتيجة' : 'items'}`,
      ],
      [isRTL ? 'الصفحات المقيمة' : 'Pages Evaluated', report.coverage.pagesEvaluated, `${report.coverage.pagesWithFailures} ${isRTL ? 'بها إخفاقات' : 'with failures'}`],
      [isRTL ? 'النتائج القابلة للإجراء' : 'Actionable Findings', report.counts.actionableFindings, `${report.counts.failedRuleInstances} ${isRTL ? 'فشل' : 'fail'} + ${report.counts.needsReviewResults} ${isRTL ? 'مراجعة' : 'needs review'}`],
      [isRTL ? 'سجلات تقييم القواعد (باستثناء N/A)' : 'Rule Evaluation Records (excl. N/A)', report.counts.ruleEvaluationRecords, isRTL ? 'فشل + يحتاج مراجعة + ناجح' : 'Fail + Needs Review + Pass'],
      [isRTL ? 'أنواع النتائج الفريدة' : 'Unique Finding Types', report.counts.uniqueFindingTypes, ''],
      [isRTL ? 'إجمالي سجلات التقييم (شاملاً N/A)' : 'Total Evaluation Records (incl. N/A)', report.counts.findingOccurrences, ''],
      [isRTL ? 'حالات فشل القواعد' : 'Failed Rule Instances', report.counts.failedRuleInstances, ''],
      [isRTL ? 'النتائج غير المنطبقة (N/A)' : 'Non-Applicable Checks (N/A)', report.counts.naRuleInstances, isRTL ? 'مستبعدة من المقام' : 'Excluded from scoring denominator'],
      [isRTL ? 'ملاحظات وكيل الذكاء الاصطناعي' : 'AI Agent Observations', report.counts.aiAgentObservations, isRTL ? 'مفصولة عن درجات WCAG' : 'Isolated from WCAG scores'],
      [isRTL ? 'شدة حرج (DGA-18)' : 'Severity: Critical', report.counts.severityBreakdown.critical, ''],
      [isRTL ? 'شدة مرتفع (DGA-18)' : 'Severity: High', report.counts.severityBreakdown.high, ''],
      [isRTL ? 'شدة متوسط (DGA-18)' : 'Severity: Moderate', report.counts.severityBreakdown.moderate, ''],
      [isRTL ? 'شدة منخفض (DGA-18)' : 'Severity: Low', report.counts.severityBreakdown.low, ''],
      [
        isRTL ? 'إخلاء المسؤولية' : 'Assessment Disclaimer',
        isRTL ? 'تقييم آلي لإمكانية الوصول' : 'Automated Accessibility Assessment',
        isRTL ? report.methodology.disclaimerAr : report.methodology.disclaimerEn,
      ],
    ];

    for (const r of rows) {
      const added = sheet.addRow(r);
      added.alignment = { vertical: 'middle', wrapText: true };
    }
  }

  private addFindingsSheet(
    workbook: ExcelJS.Workbook,
    report: UnifiedScanReport,
    locale: 'en' | 'ar',
    isRTL: boolean
  ): void {
    const sheet = workbook.addWorksheet(isRTL ? 'نتائج WCAG' : 'WCAG Findings', {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: isRTL }],
    });

    sheet.columns = [
      { key: 'findingCode', width: 15 },
      { key: 'severity', width: 13 },
      { key: 'wcagId', width: 12 },
      { key: 'level', width: 11 },
      { key: 'status', width: 15 },
      { key: 'title', width: 30 },
      { key: 'diagnostic', width: 46 },
      { key: 'selector', width: 30 },
      { key: 'pageUrl', width: 38 },
      { key: 'evidenceId', width: 14 },
    ];

    const header = sheet.addRow([
      isRTL ? 'معرف النتيجة' : 'Finding ID',
      isRTL ? 'الشدة (DGA-18)' : 'Severity (DGA-18)',
      isRTL ? 'معيار WCAG' : 'WCAG ID',
      isRTL ? 'المستوى' : 'Level',
      isRTL ? 'الحالة' : 'Status',
      isRTL ? 'عنوان المعيار' : 'Criterion Title',
      isRTL ? 'الوصف التشخيصي' : 'Diagnostic Description',
      isRTL ? 'محدد العنصر' : 'CSS Selector',
      isRTL ? 'رابط الصفحة' : 'Page URL',
      isRTL ? 'معرف الدليل المرئي' : 'Visual Evidence ID',
    ]);
    styleHeaderRow(header);

    for (const f of report.findings) {
      const title = (f.wcagId ? getWCAGRuleTitle(f.wcagId, locale) : null) || f.ruleId;
      const diagnostic = getLocalizedFindingMessage(f.message, locale);
      const row = sheet.addRow([
        f.findingCode,
        localizeSeverity(f.severity, locale),
        f.wcagId || f.ruleId,
        f.level || 'N/A',
        localizeStatus(f.status, locale),
        title,
        diagnostic,
        f.selector || '—',
        f.pageUrl,
        f.visualEvidenceId || '—',
      ]);
      row.alignment = { vertical: 'top', wrapText: true };

      const fillHex = f.status !== 'pass' && f.status !== 'na' ? severityFillColor(f.severity) : null;
      if (fillHex) {
        row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillHex } };
      }
    }

    if (report.findings.length > 0) {
      sheet.autoFilter = {
        from: 'A1',
        to: `J${report.findings.length + 1}`,
      };
    }
  }

  private addAgentAnalysisSheet(
    workbook: ExcelJS.Workbook,
    report: UnifiedScanReport,
    locale: 'en' | 'ar',
    isRTL: boolean
  ): void {
    const sheet = workbook.addWorksheet(isRTL ? 'تحليل وكيل راوي' : 'Raawi Agent Analysis', {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: isRTL }],
    });

    sheet.columns = [
      { key: 'findingCode', width: 15 },
      { key: 'severity', width: 13 },
      { key: 'kind', width: 24 },
      { key: 'source', width: 18 },
      { key: 'confidence', width: 13 },
      { key: 'message', width: 48 },
      { key: 'wcag', width: 18 },
      { key: 'pageUrl', width: 38 },
    ];

    const header = sheet.addRow([
      isRTL ? 'المعرف' : 'Observation ID',
      isRTL ? 'الشدة' : 'Severity',
      isRTL ? 'النوع' : 'Kind',
      isRTL ? 'المصدر' : 'Source',
      isRTL ? 'الثقة' : 'Confidence',
      isRTL ? 'الملاحظة (بمساعدة AI)' : 'AI-Assisted Observation',
      isRTL ? 'معايير WCAG المقترحة' : 'Suggested WCAG IDs',
      isRTL ? 'رابط الصفحة' : 'Page URL',
    ]);
    styleHeaderRow(header);

    for (const af of report.agentAnalysis.findings) {
      const row = sheet.addRow([
        af.findingCode,
        localizeSeverity(af.severity, locale),
        af.kind,
        af.source === 'ai_enrichment'
          ? isRTL
            ? 'إثراء بالذكاء الاصطناعي'
            : 'AI Enrichment'
          : isRTL
            ? 'محاكاة لوحة المفاتيح'
            : 'Keyboard Simulation',
        `${Math.round(af.confidence * 100)}%`,
        getLocalizedFindingMessage(af.message, locale),
        af.suggestedWcagIds.join(', ') || '—',
        af.pageUrl,
      ]);
      row.alignment = { vertical: 'top', wrapText: true };
    }

    if (report.agentAnalysis.findings.length > 0) {
      sheet.autoFilter = {
        from: 'A1',
        to: `H${report.agentAnalysis.findings.length + 1}`,
      };
    }
  }

  private async addVisualEvidenceSheet(
    workbook: ExcelJS.Workbook,
    report: UnifiedScanReport,
    locale: 'en' | 'ar',
    isRTL: boolean,
    options: { outputDir?: string; maxEmbeddedThumbnails?: number }
  ): Promise<void> {
    const sheet = workbook.addWorksheet(isRTL ? 'الأدلة المرئية' : 'Visual Evidence', {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: isRTL }],
    });

    sheet.columns = [
      { key: 'evidenceId', width: 14 },
      { key: 'findingCode', width: 15 },
      { key: 'source', width: 13 },
      { key: 'wcagId', width: 12 },
      { key: 'severity', width: 13 },
      { key: 'selector', width: 28 },
      { key: 'diagnostic', width: 42 },
      { key: 'pageUrl', width: 36 },
      { key: 'availability', width: 28 },
      { key: 'thumbnail', width: 26 },
    ];

    const header = sheet.addRow([
      isRTL ? 'معرف الدليل' : 'Evidence ID',
      isRTL ? 'معرف النتيجة' : 'Finding ID',
      isRTL ? 'المصدر' : 'Source',
      isRTL ? 'معيار WCAG' : 'WCAG ID',
      isRTL ? 'الشدة' : 'Severity',
      isRTL ? 'محدد العنصر' : 'Selector',
      isRTL ? 'التشخيص' : 'Diagnostic',
      isRTL ? 'رابط الصفحة' : 'Page URL',
      isRTL ? 'مرجع وحالة الدليل' : 'Evidence Reference / Status',
      isRTL ? 'صورة مصغرة' : 'Thumbnail',
    ]);
    styleHeaderRow(header);

    const outputRoot = options.outputDir ? resolve(options.outputDir) : null;
    const scanOutputDir = outputRoot && report.scanId ? join(outputRoot, report.scanId) : null;
    const imageInfoByPath = new Map<string, { imageId: number; width: number; height: number } | null>();
    const maxThumbnails = options.maxEmbeddedThumbnails ?? 12;

    for (const ev of report.visualEvidence) {
      const availabilityText = ev.available
        ? `${ev.screenshotPath}${ev.bbox ? ` [bbox: ${Math.round(ev.bbox.x)},${Math.round(ev.bbox.y)} ${Math.round(ev.bbox.width)}x${Math.round(ev.bbox.height)}]` : ''}`
        : ev.unavailableReason || (isRTL ? 'غير متوفر' : 'Unavailable');

      let embeddedInfo: { imageId: number; width: number; height: number } | null = null;
      if (ev.available && ev.screenshotPath && outputRoot && scanOutputDir) {
        if (imageInfoByPath.has(ev.screenshotPath)) {
          embeddedInfo = imageInfoByPath.get(ev.screenshotPath) ?? null;
        } else if (imageInfoByPath.size < maxThumbnails) {
          const clean = ev.screenshotPath.replace(/^[/\\]+/, '');
          const candidate = resolve(scanOutputDir, clean);
          const resolvedPath =
            candidate.startsWith(outputRoot) && existsSync(candidate) ? candidate : resolve(outputRoot, clean);
          if (resolvedPath.startsWith(outputRoot) && existsSync(resolvedPath)) {
            try {
              const buffer = await readFile(resolvedPath);
              const validation = validateEvidenceImageBuffer(buffer);
              if (validation.valid && validation.format) {
                const imageId = workbook.addImage({
                  buffer: Buffer.from(buffer) as unknown as ExcelJS.Buffer,
                  extension: validation.format,
                });
                const w = validation.width || 1280;
                const h = validation.height || 720;
                const thumbW = 150;
                const thumbH = Math.max(40, Math.min(100, Math.round(thumbW * (h / w))));
                embeddedInfo = { imageId, width: thumbW, height: thumbH };
              }
            } catch {
              embeddedInfo = null;
            }
          }
          imageInfoByPath.set(ev.screenshotPath, embeddedInfo);
        }
      }

      const fallbackThumbText = embeddedInfo
        ? null
        : isRTL
          ? `غير متوفر (${ev.unavailableReason || 'لقطة الشاشة غير صالحة أو مفقودة'})`
          : `Unavailable (${ev.unavailableReason || 'Screenshot missing or invalid'})`;

      const row = sheet.addRow([
        ev.evidenceId,
        ev.findingCode,
        ev.source,
        ev.wcagId || 'N/A',
        localizeSeverity(ev.severity, locale),
        ev.selector || '—',
        getLocalizedFindingMessage(ev.diagnostic, locale),
        ev.pageUrl,
        availabilityText,
        fallbackThumbText,
      ]);
      row.alignment = { vertical: 'top', wrapText: true };

      if (embeddedInfo) {
        row.height = Math.max(68, Math.round(embeddedInfo.height * 0.85));
        const rowIndex = row.number - 1;
        sheet.addImage(embeddedInfo.imageId, {
          tl: { col: 9, row: rowIndex },
          ext: { width: embeddedInfo.width, height: embeddedInfo.height },
        });
      }
    }

    if (report.visualEvidence.length > 0) {
      sheet.autoFilter = {
        from: 'A1',
        to: `I${report.visualEvidence.length + 1}`,
      };
    }
  }

  private addRecommendationsSheet(
    workbook: ExcelJS.Workbook,
    report: UnifiedScanReport,
    locale: 'en' | 'ar',
    isRTL: boolean
  ): void {
    const sheet = workbook.addWorksheet(isRTL ? 'توصيات المعالجة' : 'Remediation Recommendations', {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: isRTL }],
    });

    sheet.columns = [
      { key: 'priority', width: 11 },
      { key: 'severity', width: 13 },
      { key: 'wcagId', width: 14 },
      { key: 'title', width: 32 },
      { key: 'action', width: 52 },
      { key: 'occurrences', width: 15 },
      { key: 'pages', width: 15 },
    ];

    const header = sheet.addRow([
      isRTL ? 'الأولوية' : 'Priority',
      isRTL ? 'الشدة' : 'Severity',
      isRTL ? 'معيار WCAG' : 'WCAG / Rule',
      isRTL ? 'العنوان' : 'Title',
      isRTL ? 'الإجراء الموصى به' : 'Recommended Action',
      isRTL ? 'التكرارات' : 'Occurrences',
      isRTL ? 'الصفحات المتأثرة' : 'Affected Pages',
    ]);
    styleHeaderRow(header);

    for (const rec of report.recommendations) {
      const row = sheet.addRow([
        rec.priority,
        localizeSeverity(rec.severity, locale),
        rec.wcagId || rec.ruleId,
        isRTL ? rec.titleAr : rec.titleEn,
        isRTL ? rec.actionAr : rec.actionEn,
        rec.affectedOccurrences,
        rec.affectedPages,
      ]);
      row.alignment = { vertical: 'top', wrapText: true };
    }

    if (report.recommendations.length > 0) {
      sheet.autoFilter = {
        from: 'A1',
        to: `G${report.recommendations.length + 1}`,
      };
    }
  }

  private addMethodologySheet(
    workbook: ExcelJS.Workbook,
    report: UnifiedScanReport,
    locale: 'en' | 'ar',
    isRTL: boolean
  ): void {
    const sheet = workbook.addWorksheet(isRTL ? 'المنهجية والتغطية' : 'Methodology & Coverage', {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: isRTL }],
    });

    sheet.columns = [
      { key: 'col1', width: 32 },
      { key: 'col2', width: 42 },
      { key: 'col3', width: 48 },
    ];

    const header = sheet.addRow([
      isRTL ? 'البند / المعرف' : 'Section / Metric',
      isRTL ? 'القيمة / النطاق' : 'Value / Scope',
      isRTL ? 'التعريف أو التفاصيل' : 'Definition / Details',
    ]);
    styleHeaderRow(header);

    sheet.addRow([
      isRTL ? 'المعيار المرجعي' : 'Reference Standard',
      report.methodology.standard,
      `WCAG ${report.wcagVersion} (${report.conformanceLevel})`,
    ]);
    sheet.addRow([
      isRTL ? 'التقنيات المعتمدة' : 'Technologies Relied Upon',
      report.methodology.technologiesReliedUpon.join(', '),
      '',
    ]);
    const authLoc = getLocalizedAuthCoverage(
      report.coverage.authentication.status,
      report.coverage.authentication.method,
      report.coverage.authentication.message,
      locale
    );
    sheet.addRow([
      isRTL ? 'تغطية المصادقة' : 'Authentication Coverage',
      `${authLoc.statusLabel} (${authLoc.methodLabel})`,
      authLoc.messageLabel,
    ]);

    for (const def of report.counts.definitions) {
      sheet.addRow([
        isRTL ? def.labelAr : def.labelEn,
        String((report.counts as unknown as Record<string, unknown>)[def.key] ?? ''),
        isRTL ? def.definitionAr : def.definitionEn,
      ]);
    }

    const lims = isRTL ? report.methodology.limitationsAr : report.methodology.limitationsEn;
    lims.forEach((lim, idx) => {
      sheet.addRow([`${isRTL ? 'قيد منهجي' : 'Limitation'} #${idx + 1}`, '', lim]);
    });

    sheet.eachRow((row, idx) => {
      if (idx > 1) row.alignment = { vertical: 'top', wrapText: true };
    });
  }
}
