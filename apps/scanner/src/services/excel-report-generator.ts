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
import { resolveScanArtifactFile } from '../utils/artifact-path.js';
import { renderHighlightedThumbnails, type ThumbnailHighlightRequest } from '../utils/thumbnail-highlighter.js';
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
    options: {
      outputDir?: string;
      maxEmbeddedThumbnails?: number;
      screenshotBuffers?: Map<string, Buffer>;
    } = {}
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
    this.addOccurrencesSheet(workbook, report, locale, isRTL);
    this.addTechnicalEvidenceSheet(workbook, report, locale, isRTL);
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

    const reviewItemsNote = isRTL
      ? report.counts.needsReviewResults === 1
        ? 'نتيجة واحدة للمراجعة'
        : `${report.counts.needsReviewResults} نتائج للمراجعة`
      : `${report.counts.needsReviewResults} ${report.counts.needsReviewResults === 1 ? 'item' : 'items'}`;
    const pagesWithFailuresNote = isRTL
      ? report.coverage.pagesWithFailures === 1
        ? 'صفحة واحدة بها إخفاقات'
        : `${report.coverage.pagesWithFailures} صفحات بها إخفاقات`
      : `${report.coverage.pagesWithFailures} ${report.coverage.pagesWithFailures === 1 ? 'page with failures' : 'pages with failures'}`;

    const rows: Array<[string, string | number, string]> = [
      [isRTL ? 'معرف الفحص' : 'Scan ID', report.scanId, report.scanName || report.seedUrl],
      [isRTL ? 'الجهة' : 'Entity', entityName, report.entity?.code || (isRTL ? 'غير محدد' : 'Not specified')],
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
        isRTL ? (report.status === 'completed' ? 'مكتمل' : report.status) : report.status,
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
        reviewItemsNote,
      ],
      [isRTL ? 'الصفحات المقيمة' : 'Pages Evaluated', report.coverage.pagesEvaluated, pagesWithFailuresNote],
      [isRTL ? 'التكرارات الفردية القابلة للإجراء' : 'Actionable Element Occurrences', report.occurrenceCounts?.actionableOccurrences ?? report.counts.actionableFindings, report.occurrenceCounts ? `${report.occurrenceCounts.failedOccurrences} ${isRTL ? 'فشل' : 'fail'} + ${report.occurrenceCounts.needsReviewOccurrences} ${isRTL ? 'مراجعة' : 'needs review'}` : ''],
      [isRTL ? 'مجموعات القواعد القابلة للإجراء' : 'Actionable Rule Groups', report.counts.actionableFindings, `${report.counts.failedRuleInstances} ${isRTL ? 'فشل' : 'fail'} + ${report.counts.needsReviewResults} ${isRTL ? 'مراجعة' : 'needs review'}`],
      [isRTL ? 'سجلات تقييم القواعد (باستثناء N/A)' : 'Rule Evaluation Records (excl. N/A)', report.counts.ruleEvaluationRecords, isRTL ? 'فشل + يحتاج مراجعة + ناجح' : 'Fail + Needs Review + Pass'],
      [isRTL ? 'أنواع النتائج الفريدة' : 'Unique Finding Types', report.counts.uniqueFindingTypes, isRTL ? 'تركيبات فريدة من القاعدة والحالة' : 'Distinct (rule/WCAG criterion + status) combinations'],
      [isRTL ? 'إجمالي سجلات التقييم (شاملاً N/A)' : 'Total Evaluation Records (incl. N/A)', report.counts.findingOccurrences, isRTL ? 'جميع سجلات التقييم الآلية المسجلة' : 'All automated rule evaluation rows recorded'],
      [isRTL ? 'تقييمات القواعد الفاشلة' : 'Failed Rule Evaluations', report.counts.failedRuleInstances, isRTL ? 'تقييمات آلية بحالة فشل' : 'Automated rule evaluations with status fail'],
      [isRTL ? 'النتائج غير المنطبقة (N/A)' : 'Non-Applicable Checks (N/A)', report.counts.naRuleInstances, isRTL ? 'مستبعدة من المقام' : 'Excluded from scoring denominator'],
      [isRTL ? 'ملاحظات وكيل الذكاء الاصطناعي' : 'AI Agent Observations', report.counts.aiAgentObservations, isRTL ? 'مفصولة عن درجات WCAG' : 'Isolated from WCAG scores'],
      [isRTL ? 'شدة حرج (DGA-18)' : 'Severity: Critical', report.counts.severityBreakdown.critical, isRTL ? 'نتائج قابلة للإجراء ذات أثر حرج' : 'Actionable findings with critical user impact'],
      [isRTL ? 'شدة مرتفع (DGA-18)' : 'Severity: High', report.counts.severityBreakdown.high, isRTL ? 'نتائج قابلة للإجراء ذات أثر مرتفع' : 'Actionable findings with high user impact'],
      [isRTL ? 'شدة متوسط (DGA-18)' : 'Severity: Moderate', report.counts.severityBreakdown.moderate, isRTL ? 'نتائج قابلة للإجراء ذات أثر متوسط' : 'Actionable findings with moderate user impact'],
      [isRTL ? 'شدة منخفض (DGA-18)' : 'Severity: Low', report.counts.severityBreakdown.low, isRTL ? 'نتائج قابلة للإجراء ذات أثر منخفض' : 'Actionable findings with low user impact'],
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

  private addOccurrencesSheet(
    workbook: ExcelJS.Workbook,
    report: UnifiedScanReport,
    locale: 'en' | 'ar',
    isRTL: boolean
  ): void {
    const sheet = workbook.addWorksheet(isRTL ? 'تكرارات النتائج الفردية' : 'Finding Occurrences', {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: isRTL }],
    });

    sheet.columns = [
      { key: 'occurrenceId', width: 18 },
      { key: 'parentFindingId', width: 18 },
      { key: 'scanId', width: 22 },
      { key: 'pageNumber', width: 10 },
      { key: 'pageUrl', width: 34 },
      { key: 'wcagId', width: 12 },
      { key: 'level', width: 10 },
      { key: 'severity', width: 13 },
      { key: 'status', width: 14 },
      { key: 'elementTag', width: 14 },
      { key: 'selector', width: 34 },
      { key: 'diagnostic', width: 42 },
      { key: 'metadata', width: 28 },
      { key: 'recommendation', width: 38 },
      { key: 'evidenceId', width: 14 },
    ];

    const header = sheet.addRow([
      isRTL ? 'معرف التكرار' : 'Occurrence ID',
      isRTL ? 'معرف النتيجة الأم' : 'Parent Finding ID',
      isRTL ? 'معرف الفحص' : 'Scan ID',
      isRTL ? 'الصفحة #' : 'Page #',
      isRTL ? 'رابط الصفحة' : 'Page URL',
      isRTL ? 'معيار WCAG' : 'WCAG ID',
      isRTL ? 'المستوى' : 'Level',
      isRTL ? 'الشدة (DGA-18)' : 'Severity (DGA-18)',
      isRTL ? 'الحالة' : 'Status',
      isRTL ? 'نوع العنصر' : 'Element Tag / Type',
      isRTL ? 'محدد العنصر (CSS)' : 'CSS Selector',
      isRTL ? 'الوصف التشخيصي' : 'Diagnostic Description',
      isRTL ? 'بيانات الهدف' : 'Target Metadata',
      isRTL ? 'التوصية' : 'Recommendation',
      isRTL ? 'معرف الدليل المرئي' : 'Visual Evidence ID',
    ]);
    styleHeaderRow(header);

    const rowsSource = report.occurrences || [];
    for (const occ of rowsSource) {
      const diagnostic = getLocalizedFindingMessage(occ.diagnostic, locale);
      const metadataStr = occ.metadata ? JSON.stringify(occ.metadata) : '—';
      const recommendation =
        (occ.wcagId ? getWCAGRuleTitle(occ.wcagId, locale) : null) || occ.recommendedAction || '—';

      const row = sheet.addRow([
        occ.occurrenceId,
        occ.findingId,
        report.scanId,
        occ.pageNumber,
        occ.pageUrl,
        occ.wcagId || occ.ruleId,
        occ.level || 'N/A',
        localizeSeverity(occ.severity, locale),
        localizeStatus(occ.status, locale),
        occ.elementTag || '—',
        occ.selector || '—',
        diagnostic,
        metadataStr,
        recommendation,
        occ.evidenceIds[0] || '—',
      ]);
      row.alignment = { vertical: 'top', wrapText: true };

      const fillHex = occ.status !== 'pass' && occ.status !== 'na' ? severityFillColor(occ.severity) : null;
      if (fillHex) {
        row.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillHex } };
      }
    }

    if (rowsSource.length > 0) {
      sheet.autoFilter = {
        from: 'A1',
        to: `O${rowsSource.length + 1}`,
      };
    }
  }

  private addTechnicalEvidenceSheet(
    workbook: ExcelJS.Workbook,
    report: UnifiedScanReport,
    locale: 'en' | 'ar',
    isRTL: boolean
  ): void {
    const sheet = workbook.addWorksheet(isRTL ? 'الأدلة التقنية' : 'Technical Evidence', {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: isRTL }],
    });

    sheet.columns = [
      { key: 'occurrenceId', width: 22 },
      { key: 'findingId', width: 18 },
      { key: 'scanId', width: 22 },
      { key: 'pageNumber', width: 9 },
      { key: 'pageUrl', width: 32 },
      { key: 'wcagId', width: 11 },
      { key: 'status', width: 13 },
      { key: 'severity', width: 12 },
      { key: 'selector', width: 32 },
      { key: 'renderedDom', width: 42 },
      { key: 'computedRole', width: 16 },
      { key: 'computedName', width: 24 },
      { key: 'styleMeas', width: 32 },
      { key: 'contrastRatio', width: 14 },
      { key: 'evidenceId', width: 14 },
      { key: 'provenance', width: 28 },
      { key: 'remediation', width: 40 },
      { key: 'verification', width: 34 },
    ];

    const header = sheet.addRow([
      isRTL ? 'معرف التكرار' : 'Occurrence ID',
      isRTL ? 'معرف النتيجة الأم' : 'Parent Finding ID',
      isRTL ? 'معرف الفحص' : 'Scan ID',
      isRTL ? 'الصفحة' : 'Page #',
      isRTL ? 'رابط الصفحة' : 'URL',
      isRTL ? 'معيار WCAG' : 'WCAG ID',
      isRTL ? 'الحالة' : 'Status',
      isRTL ? 'الشدة' : 'Severity',
      isRTL ? 'محدد العنصر' : 'CSS Selector',
      isRTL ? 'مقتطف DOM المرصود (وقت التشغيل)' : 'Rendered DOM Excerpt (Runtime)',
      isRTL ? 'الدور المحسوب' : 'Computed Role',
      isRTL ? 'الاسم الميسر المحسوب' : 'Computed Accessible Name',
      isRTL ? 'قياسات الأنماط' : 'Style / Interaction Summary',
      isRTL ? 'نسبة التباين' : 'Contrast Ratio',
      isRTL ? 'معرف الدليل المرئي' : 'Visual Evidence ID',
      isRTL ? 'مصدر الدليل (Provenance)' : 'Provenance',
      isRTL ? 'التصحيح التوضيحي المقترح' : 'Illustrative Remediation',
      isRTL ? 'خطوات التحقق' : 'Verification Instructions',
    ]);
    styleHeaderRow(header);

    const actionable = (report.occurrences || []).filter((o) => o.status === 'fail' || o.status === 'needs_review');
    for (const occ of actionable) {
      const te = occ.technicalEvidence;
      const domSnippet = te?.domEvidence?.renderedHtmlSnippet || occ.domSnippet || '—';
      const role = te?.accessibilityEvidence?.role || '—';
      const accName =
        te?.accessibilityEvidence !== undefined
          ? te.accessibilityEvidence.accessibleName || '(empty)'
          : occ.accessibleName || '—';
      const styleMeas = te?.computedStyleEvidence?.properties?.length
        ? te.computedStyleEvidence.properties.map((p) => `${p.property}: ${p.value}`).join('; ').slice(0, 200)
        : te?.interactionTrace?.steps?.[0]?.observed || '—';
      const contrastRatio =
        te?.measurementEvidence?.actualValue !== undefined
          ? `${te.measurementEvidence.actualValue}${te.measurementEvidence.unit || ':1'}`
          : '—';
      const provenanceStr = te?.provenance?.length
        ? Array.from(
            new Set(
              te.provenance
                .filter((p) => p.category !== 'source-mapped' || te.sourceMapping?.available === true)
                .map((p) => p.category)
            )
          ).join(', ') +
          (te.sourceMapping && !te.sourceMapping.available
            ? ` (${locale === 'ar' ? 'مصدر التطبيق الأصلي غير متاح' : 'Original application source mapping unavailable'})`
            : '')
        : '—';
      const accNameWithMethod =
        te?.accessibilityEvidence !== undefined
          ? `${accName} [${te.accessibilityEvidence.verificationNote || te.accessibilityEvidence.computedBy}]`
          : accName;
      const remStr = te?.remediation?.recommendedApproach || occ.recommendedAction || '—';
      const verStr = te?.remediation?.verificationSteps?.join(' | ') || occ.howToVerify || '—';

      const row = sheet.addRow([
        occ.occurrenceId,
        occ.findingId,
        report.scanId,
        occ.pageNumber,
        occ.pageUrl,
        occ.wcagId || occ.ruleId,
        localizeStatus(occ.status, locale),
        localizeSeverity(occ.severity, locale),
        occ.selector || '—',
        domSnippet,
        role,
        accNameWithMethod,
        styleMeas,
        contrastRatio,
        occ.evidenceIds[0] || '—',
        provenanceStr,
        remStr,
        verStr,
      ]);
      row.alignment = { vertical: 'top', wrapText: true };
    }

    if (actionable.length > 0) {
      sheet.autoFilter = {
        from: 'A1',
        to: `R${actionable.length + 1}`,
      };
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
    options: {
      outputDir?: string;
      maxEmbeddedThumbnails?: number;
      screenshotBuffers?: Map<string, Buffer>;
    }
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

    const maxThumbnails = options.maxEmbeddedThumbnails ?? Math.max(60, report.visualEvidence.length);

    // 1. Validate source screenshots and build individual finding-specific highlight requests
    const sourceBufferCache = new Map<string, { buffer: Buffer; format: 'png' | 'jpeg'; width: number; height: number } | null>();
    const highlightRequests: ThumbnailHighlightRequest[] = [];
    const keyByEvidenceId = new Map<string, string>();

    for (const ev of report.visualEvidence) {
      if (!ev.available || !ev.screenshotPath) continue;
      if (!sourceBufferCache.has(ev.screenshotPath)) {
        let parsedSource: { buffer: Buffer; format: 'png' | 'jpeg'; width: number; height: number } | null = null;
        const directBuffer = options.screenshotBuffers?.get(ev.screenshotPath);
        if (directBuffer) {
          const validation = validateEvidenceImageBuffer(directBuffer);
          if (validation.valid && validation.format && validation.width && validation.height) {
            parsedSource = {
              buffer: directBuffer,
              format: validation.format,
              width: validation.width,
              height: validation.height,
            };
          }
        } else if (options.outputDir && report.scanId) {
          const resolved = resolveScanArtifactFile(options.outputDir, report.scanId, ev.screenshotPath);
          if (resolved) {
            try {
              const buffer = await readFile(resolved.resolvedPath);
              const validation = validateEvidenceImageBuffer(buffer);
              if (validation.valid && validation.format && validation.width && validation.height) {
                parsedSource = {
                  buffer,
                  format: validation.format,
                  width: validation.width,
                  height: validation.height,
                };
              }
            } catch {
              parsedSource = null;
            }
          }
        }
        sourceBufferCache.set(ev.screenshotPath, parsedSource);
      }

      const src = sourceBufferCache.get(ev.screenshotPath);
      if (src && highlightRequests.length < maxThumbnails) {
        const key = `${ev.evidenceId}::${ev.screenshotPath}`;
        keyByEvidenceId.set(ev.evidenceId, key);
        highlightRequests.push({
          key,
          imageBuffer: src.buffer,
          format: src.format,
          width: src.width,
          height: src.height,
          bbox: ev.bbox,
          label: ev.findingCode,
        });
      }
    }

    const renderedThumbnails = await renderHighlightedThumbnails(highlightRequests);

    for (const ev of report.visualEvidence) {
      const availabilityText = ev.available
        ? `${ev.screenshotPath}${ev.bbox ? ` [bbox: ${Math.round(ev.bbox.x)},${Math.round(ev.bbox.y)} ${Math.round(ev.bbox.width)}x${Math.round(ev.bbox.height)}]` : ''}`
        : getLocalizedFindingMessage(ev.unavailableReason || 'Screenshot capture was disabled or unavailable for this page.', locale);

      const thumbKey = keyByEvidenceId.get(ev.evidenceId);
      const thumbBuf = thumbKey ? renderedThumbnails.get(thumbKey) : undefined;
      let embeddedInfo: { imageId: number; width: number; height: number } | null = null;

      if (thumbBuf) {
        const validation = validateEvidenceImageBuffer(thumbBuf);
        if (validation.valid && validation.format) {
          const imageId = workbook.addImage({
            buffer: Buffer.from(thumbBuf) as unknown as ExcelJS.Buffer,
            extension: validation.format,
          });
          const w = validation.width || 320;
          const h = validation.height || 180;
          const thumbW = 160;
          const thumbH = Math.max(48, Math.min(100, Math.round(thumbW * (h / w))));
          embeddedInfo = { imageId, width: thumbW, height: thumbH };
        }
      }

      const fallbackThumbText = embeddedInfo
        ? null
        : isRTL
          ? `غير متوفر (${getLocalizedFindingMessage(ev.unavailableReason || 'لقطة الشاشة غير صالحة أو مفقودة', locale)})`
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
        row.height = Math.max(72, Math.round(embeddedInfo.height * 0.85));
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
      isRTL ? 'تقنيات الويب المشمولة في الفحص' : 'Web technologies relied upon during evaluation',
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
      sheet.addRow([
        `${isRTL ? 'قيد منهجي' : 'Limitation'} #${idx + 1}`,
        isRTL ? 'نطاق التقييم الآلي' : 'Automated Assessment Scope',
        lim,
      ]);
    });

    sheet.eachRow((row, idx) => {
      if (idx > 1) row.alignment = { vertical: 'top', wrapText: true };
    });
  }
}
