import {
  getLocalizedFindingMessage,
  getWCAGRuleTitle,
  type UnifiedScanReport,
  type UnifiedSeverity,
} from '@raawi-x/core';
import type { TemplateData } from './pdf-template-renderer.js';
import type { ReportContent } from './report-content-generator.js';

export interface UnifiedPdfBuilderOptions {
  locale: 'en' | 'ar';
  reportContent: ReportContent;
  logoDataUrl: string;
  poweredByLogoDataUrl: string;
  entityLogoDataUrl?: string;
  screenshotDataUrls?: Map<string, string>;
  includeScreenshots?: boolean;
  isPartialExport?: boolean;
  inFlight?: boolean;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function ltrSpan(value: unknown): string {
  return `<span class="ltr-inline">${escapeHtml(value)}</span>`;
}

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

export function buildUnifiedPdfTemplateData(
  report: UnifiedScanReport,
  options: UnifiedPdfBuilderOptions
): TemplateData {
  const { locale, reportContent, logoDataUrl, poweredByLogoDataUrl, entityLogoDataUrl } = options;
  const isRTL = locale === 'ar';
  const screenshots = options.screenshotDataUrls ?? new Map<string, string>();
  const includeScreenshots = options.includeScreenshots !== false;

  const entityName = isRTL && report.entity?.nameAr ? report.entity.nameAr : report.entity?.nameEn || 'Unknown Entity';
  const propertyName =
    isRTL && report.property?.displayNameAr
      ? report.property.displayNameAr
      : report.property?.displayNameEn || report.property?.domain || report.hostname || 'Unknown Property';
  const scanDate = new Date(report.completedAt || report.startedAt || Date.now()).toLocaleDateString(
    isRTL ? 'ar-SA' : 'en-US'
  );
  const generationDate = new Date().toLocaleDateString(isRTL ? 'ar-SA' : 'en-US');

  const auditModeText =
    report.auditMode === 'raawi-agent'
      ? isRTL
        ? 'تقييم راوي الموحد (القواعد الآلية + وكيل الذكاء الاصطناعي)'
        : 'Unified Raawi Assessment (Automated Rules + AI Agent)'
      : isRTL
        ? 'تقييم راوي الموحد (الفحص الآلي القياسي)'
        : 'Unified Raawi Assessment (Classic Automated Audit)';

  const scoreAText = report.scores.scoreA !== null ? `${report.scores.scoreA.toFixed(1)}%` : 'N/A';
  const scoreAAText = report.scores.scoreAA !== null ? `${report.scores.scoreAA.toFixed(1)}%` : 'N/A';
  const scoreAAAText = report.scores.scoreAAA !== null ? `${report.scores.scoreAAA.toFixed(1)}%` : 'N/A';
  const needsReviewRateText = `${report.scores.needsReviewRate.toFixed(1)}%`;

  // 1. Scope & Methodology overview block
  const modeOverviewHtml = `
    <div class="section-block" style="margin-top: 16px;">
      <h3>${isRTL ? 'نطاق التقييم والمنهجية' : 'Evaluation Scope & Methodology'}</h3>
      <table class="findings-table">
        <tbody>
          <tr>
            <th>${isRTL ? 'معيار التقييم' : 'Evaluation Standard'}</th>
            <td>${ltrSpan(report.methodology.standard)} (${isRTL ? 'المستوى المستهدف' : 'Target'}: ${ltrSpan(report.conformanceLevel)})</td>
          </tr>
          <tr>
            <th>${isRTL ? 'معرف الفحص' : 'Scan Identity'}</th>
            <td>${ltrSpan(report.scanId)}${report.scanName ? ` — ${escapeHtml(report.scanName)}` : ''}</td>
          </tr>
          <tr>
            <th>${isRTL ? 'تغطية الصفحات' : 'Page Coverage'}</th>
            <td>${
              isRTL
                ? `تم تقييم ${report.coverage.pagesEvaluated} صفحة (فشلت ${report.coverage.pagesWithFailures}، تحتاج مراجعة ${report.coverage.pagesWithNeedsReview}، نجحت ${report.coverage.pagesPassed})`
                : `${report.coverage.pagesEvaluated} pages evaluated (${report.coverage.pagesWithFailures} with failures, ${report.coverage.pagesWithNeedsReview} needing review, ${report.coverage.pagesPassed} passed)`
            }</td>
          </tr>
          <tr>
            <th>${isRTL ? 'تغطية المصادقة' : 'Authentication Coverage'}</th>
            <td>${escapeHtml(report.coverage.authentication.status)} (${ltrSpan(report.coverage.authentication.method)}) — ${escapeHtml(report.coverage.authentication.message)}</td>
          </tr>
          <tr>
            <th>${isRTL ? 'نتائج المستوى AAA وتوزيع الشدة' : 'WCAG AAA & Severity Breakdown'}</th>
            <td>${
              isRTL
                ? `نتيجة AAA: ${ltrSpan(scoreAAAText)} | حرج: ${report.counts.severityBreakdown.critical}، مرتفع: ${report.counts.severityBreakdown.high}، متوسط: ${report.counts.severityBreakdown.moderate}، منخفض: ${report.counts.severityBreakdown.low}`
                : `AAA Score: ${scoreAAAText} | Critical: ${report.counts.severityBreakdown.critical}, High: ${report.counts.severityBreakdown.high}, Moderate: ${report.counts.severityBreakdown.moderate}, Low: ${report.counts.severityBreakdown.low}`
            }</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;

  // 2. Priority Recommendations Section
  const topRecs = report.recommendations.slice(0, 12);
  const recommendationsHtml = topRecs.length
    ? `
      <div class="section-block">
        <h3>${isRTL ? 'توصيات المعالجة ذات الأولوية' : 'Prioritized Remediation Recommendations'}</h3>
        <table class="findings-table">
          <thead>
            <tr>
              <th style="width: 10%;">${isRTL ? 'الأولوية' : 'Priority'}</th>
              <th style="width: 14%;">${isRTL ? 'الشدة' : 'Severity'}</th>
              <th style="width: 16%;">${isRTL ? 'المعيار' : 'Criterion'}</th>
              <th style="width: 45%;">${isRTL ? 'الإجراء الموصى به' : 'Recommended Action'}</th>
              <th style="width: 15%;">${isRTL ? 'التكرارات' : 'Occurrences'}</th>
            </tr>
          </thead>
          <tbody>
            ${topRecs
              .map(
                (rec) => `
              <tr>
                <td>#${rec.priority}</td>
                <td><span class="severity-badge severity-${rec.severity}">${escapeHtml(localizeSeverity(rec.severity, locale))}</span></td>
                <td>${ltrSpan(rec.wcagId || rec.ruleId)}</td>
                <td><strong>${escapeHtml(isRTL ? rec.titleAr : rec.titleEn)}</strong><br/><span>${escapeHtml(isRTL ? rec.actionAr : rec.actionEn)}</span></td>
                <td>${rec.affectedOccurrences} (${rec.affectedPages} ${isRTL ? 'صفحة' : 'pages'})</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  // 3. Detailed Findings Table (DGA-18 severity-first)
  const nonPassFindings = report.findings.filter((f) => f.status !== 'pass' && f.status !== 'na');
  const displayFindings = nonPassFindings.length > 0 ? nonPassFindings : report.findings.slice(0, 100);

  const findingsTableHtml = `
    <div class="section-block">
      <h3>${isRTL ? 'النتائج التفصيلية لإمكانية الوصول (مرتبة حسب الشدة)' : 'Detailed Accessibility Findings (DGA-18 Severity-First)'}</h3>
      <p style="font-size: 12px; color: #4b5563; margin-bottom: 10px;">${escapeHtml(reportContent.keyFindings)}</p>
      <table class="findings-table">
        <thead>
          <tr>
            <th style="width: 12%;">${isRTL ? 'المعرف' : 'ID'}</th>
            <th style="width: 12%;">${isRTL ? 'الشدة' : 'Severity'}</th>
            <th style="width: 13%;">${isRTL ? 'WCAG / المستوى' : 'WCAG / Level'}</th>
            <th style="width: 11%;">${isRTL ? 'الحالة' : 'Status'}</th>
            <th style="width: 34%;">${isRTL ? 'الوصف التشخيصي والمحدد' : 'Diagnostic & Selector'}</th>
            <th style="width: 18%;">${isRTL ? 'الصفحة' : 'Page'}</th>
          </tr>
        </thead>
        <tbody>
          ${
            displayFindings.length > 0
              ? displayFindings
                  .slice(0, 200)
                  .map((f) => {
                    const localizedMsg = getLocalizedFindingMessage(f.message, locale);
                    const wcagTitle = f.wcagId ? getWCAGRuleTitle(f.wcagId, locale) : null;
                    return `
                    <tr>
                      <td>${ltrSpan(f.findingCode)}${f.visualEvidenceId ? `<br/><small>${ltrSpan(f.visualEvidenceId)}</small>` : ''}</td>
                      <td><span class="severity-badge severity-${f.severity}">${escapeHtml(localizeSeverity(f.severity, locale))}</span></td>
                      <td>${ltrSpan(f.wcagId || f.ruleId)}<br/><small>${ltrSpan(f.level || 'N/A')}</small>${wcagTitle ? `<br/><small>${escapeHtml(wcagTitle)}</small>` : ''}</td>
                      <td>${escapeHtml(localizeStatus(f.status, locale))}</td>
                      <td>${escapeHtml(localizedMsg)}${f.selector ? `<br/><code class="ltr-inline" style="font-size:10px;color:#374151;">${escapeHtml(f.selector)}</code>` : ''}</td>
                      <td>#${f.pageNumber} ${ltrSpan(f.pageUrl)}</td>
                    </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="6">${isRTL ? 'لا توجد إخفاقات مرصودة.' : 'No failing or needs-review findings observed.'}</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;

  // 4. DGA Visual Screenshot Evidence Section
  const evidenceItems = report.visualEvidence.slice(0, 24);
  const visualEvidenceHtml =
    evidenceItems.length > 0
      ? `
      <div class="section-block">
        <h3>${isRTL ? 'الأدلة المرئية ولقطات الشاشة (DGA)' : 'Visual Screenshot Evidence (DGA)'}</h3>
        <div class="visual-evidence-grid">
          ${evidenceItems
            .map((ev) => {
              const dataUrl = includeScreenshots && ev.screenshotPath ? screenshots.get(ev.screenshotPath) : undefined;
              const altText = isRTL
                ? `لقطة شاشة للدليل ${ev.evidenceId} في الصفحة ${ev.pageNumber}`
                : `Screenshot evidence ${ev.evidenceId} on page ${ev.pageNumber}`;
              const bboxOverlay =
                ev.bbox && dataUrl
                  ? `<div class="evidence-bbox" style="left:${Math.max(0, Math.min(95, (ev.bbox.x / 1280) * 100)).toFixed(2)}%;top:${Math.max(0, Math.min(95, (ev.bbox.y / 720) * 100)).toFixed(2)}%;width:${Math.max(2, Math.min(100, (ev.bbox.width / 1280) * 100)).toFixed(2)}%;height:${Math.max(2, Math.min(100, (ev.bbox.height / 720) * 100)).toFixed(2)}%;"></div>`
                  : '';

              return `
              <div class="visual-evidence-card">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <strong>${ltrSpan(ev.evidenceId)} (${ltrSpan(ev.findingCode)})</strong>
                  <span class="severity-badge severity-${ev.severity}">${escapeHtml(localizeSeverity(ev.severity, locale))}</span>
                </div>
                <div style="font-size:11px;color:#4b5563;margin-bottom:4px;">
                  ${isRTL ? 'المعيار:' : 'WCAG:'} ${ltrSpan(ev.wcagId || 'N/A')} | ${isRTL ? 'الصفحة:' : 'Page:'} #${ev.pageNumber}
                </div>
                ${
                  dataUrl
                    ? `<div class="evidence-img-wrap"><img src="${dataUrl}" alt="${escapeHtml(altText)}" />${bboxOverlay}</div>`
                    : `<div class="evidence-unavailable">${escapeHtml(
                        !includeScreenshots
                          ? isRTL
                            ? 'تم تعطيل تضمين لقطات الشاشة في طلب التصدير.'
                            : 'Screenshot embedding was disabled in the export request.'
                          : ev.unavailableReason ||
                              (isRTL ? 'لقطة الشاشة غير متوفرة لهذه الصفحة.' : 'Screenshot unavailable for this page.')
                      )}</div>`
                }
                <div style="font-size:11px;color:#111827;margin-top:4px;">${escapeHtml(getLocalizedFindingMessage(ev.diagnostic, locale))}</div>
                ${ev.selector ? `<div style="font-size:10px;color:#6b7280;margin-top:2px;">${isRTL ? 'المحدد:' : 'Selector:'} ${ltrSpan(ev.selector)}</div>` : ''}
                <div style="font-size:10px;color:#6b7280;margin-top:2px;">${ltrSpan(ev.pageUrl)}</div>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    `
      : '';

  // 5. Raawi Agent & User Journey Analysis (if available)
  const agentHtml =
    report.agentAnalysis.enabled || report.agentAnalysis.observationCount > 0
      ? `
      <div class="section-block">
        <h3>${isRTL ? 'تحليل وكيل راوي ورحلة المستخدم (مدعوم بالذكاء الاصطناعي)' : 'Raawi Agent & User Journey Analysis (AI-Assisted)'}</h3>
        <p style="font-size:11px;color:#4b5563;margin-bottom:8px;">
          ${
            isRTL
              ? 'ملاحظات تفاعلية بمساعدة الذكاء الاصطناعي — مفصولة عن درجات الامتثال الآلي لـ WCAG.'
              : 'AI-assisted interaction observations — reported separately and excluded from automated WCAG A/AA/AAA compliance scores.'
          }
        </p>
        ${
          report.agentAnalysis.findings.length > 0
            ? `<table class="findings-table">
                <thead>
                  <tr>
                    <th style="width:14%;">${isRTL ? 'المعرف' : 'ID'}</th>
                    <th style="width:14%;">${isRTL ? 'الشدة' : 'Severity'}</th>
                    <th style="width:18%;">${isRTL ? 'النوع' : 'Kind'}</th>
                    <th style="width:36%;">${isRTL ? 'الملاحظة' : 'Observation'}</th>
                    <th style="width:18%;">${isRTL ? 'الصفحة' : 'Page'}</th>
                  </tr>
                </thead>
                <tbody>
                  ${report.agentAnalysis.findings
                    .slice(0, 50)
                    .map(
                      (af) => `
                    <tr>
                      <td>${ltrSpan(af.findingCode)}</td>
                      <td><span class="severity-badge severity-${af.severity}">${escapeHtml(localizeSeverity(af.severity, locale))}</span></td>
                      <td>${ltrSpan(af.kind)}</td>
                      <td>${escapeHtml(getLocalizedFindingMessage(af.message, locale))}</td>
                      <td>#${af.pageNumber} ${ltrSpan(af.pageUrl)}</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
            : `<p style="font-size:12px;color:#4b5563;">${
                isRTL
                  ? `تم فحص ${report.agentAnalysis.pagesEvaluatedWithAgent} صفحة عبر وكيل التفاعل دون رصد عوائق إضافية.`
                  : `${report.agentAnalysis.pagesEvaluatedWithAgent} pages evaluated by Raawi Agent with no additional interaction blockers recorded.`
              }</p>`
        }
      </div>
    `
      : '';

  // 6. Technical Appendices: Definitions & Limitations
  const appendixHtml = `
    <div class="section-block">
      <h3>${isRTL ? 'الملحق التقني: تعريفات العد والقيود المنهجية' : 'Technical Appendix: Count Definitions & Methodology Limitations'}</h3>
      <table class="findings-table">
        <thead>
          <tr>
            <th style="width:28%;">${isRTL ? 'المقياس' : 'Metric'}</th>
            <th style="width:14%;">${isRTL ? 'القيمة' : 'Value'}</th>
            <th style="width:58%;">${isRTL ? 'التعريف' : 'Definition'}</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>${escapeHtml(report.counts.definitions[0].labelEn)} / ${escapeHtml(report.counts.definitions[0].labelAr)}</td><td>${report.counts.uniqueFindingTypes}</td><td>${escapeHtml(isRTL ? report.counts.definitions[0].definitionAr : report.counts.definitions[0].definitionEn)}</td></tr>
          <tr><td>${escapeHtml(isRTL ? report.counts.definitions[1].labelAr : report.counts.definitions[1].labelEn)}</td><td>${report.counts.findingOccurrences}</td><td>${escapeHtml(isRTL ? report.counts.definitions[1].definitionAr : report.counts.definitions[1].definitionEn)}</td></tr>
          <tr><td>${escapeHtml(isRTL ? report.counts.definitions[2].labelAr : report.counts.definitions[2].labelEn)}</td><td>${report.counts.failedRuleInstances}</td><td>${escapeHtml(isRTL ? report.counts.definitions[2].definitionAr : report.counts.definitions[2].definitionEn)}</td></tr>
          <tr><td>${escapeHtml(isRTL ? report.counts.definitions[3].labelAr : report.counts.definitions[3].labelEn)}</td><td>${report.counts.needsReviewResults}</td><td>${escapeHtml(isRTL ? report.counts.definitions[3].definitionAr : report.counts.definitions[3].definitionEn)}</td></tr>
          <tr><td>${escapeHtml(isRTL ? report.counts.definitions[4].labelAr : report.counts.definitions[4].labelEn)}</td><td>${report.counts.naRuleInstances}</td><td>${escapeHtml(isRTL ? report.counts.definitions[4].definitionAr : report.counts.definitions[4].definitionEn)}</td></tr>
          <tr><td>${escapeHtml(isRTL ? report.counts.definitions[5].labelAr : report.counts.definitions[5].labelEn)}</td><td>${report.counts.aiAgentObservations}</td><td>${escapeHtml(isRTL ? report.counts.definitions[5].definitionAr : report.counts.definitions[5].definitionEn)}</td></tr>
        </tbody>
      </table>
      <ul style="margin-top:12px;padding-inline-start:20px;font-size:11px;color:#4b5563;">
        ${(isRTL ? report.methodology.limitationsAr : report.methodology.limitationsEn)
          .map((lim) => `<li style="margin-bottom:4px;">${escapeHtml(lim)}</li>`)
          .join('')}
      </ul>
    </div>
  `;

  const findingsBodyHtml = `${recommendationsHtml}${findingsTableHtml}${visualEvidenceHtml}${agentHtml}${appendixHtml}`;

  return {
    logoDataUrl,
    poweredByLogoDataUrl,
    entityLogoDataUrl,
    entityLogoDisplay: entityLogoDataUrl ? 'display: block;' : 'display: none;',
    reportTitle: isRTL ? 'تقرير تقييم إمكانية الوصول الموحد' : 'Unified Accessibility Assessment Report',
    subtitle: options.isPartialExport
      ? isRTL
        ? 'تصدير جزئي للفحص'
        : 'Partial Scan Export'
      : isRTL
        ? 'تقييم آلي لإمكانية الوصول وفق معايير WCAG 2.2 وWCAG-EM 2.0'
        : 'Automated WCAG 2.2 & WCAG-EM 2.0 Accessibility Assessment',
    entityName,
    propertyName,
    scanDate,
    entityCode: report.entity?.code || 'N/A',
    auditModeLabel: isRTL ? 'منهجية التقييم' : 'Assessment Mode',
    auditModeText,
    entityLabel: isRTL ? 'الجهة' : 'Entity',
    propertyLabel: isRTL ? 'الموقع الإلكتروني' : 'Website / Property',
    scanDateLabel: isRTL ? 'تاريخ الفحص' : 'Scan Date',
    entityCodeLabel: isRTL ? 'رمز الجهة' : 'Entity Code',
    introductionTitle: isRTL ? 'الملخص التنفيذي' : 'Executive Summary',
    introductionContent: escapeHtml(reportContent.introduction),
    reportGeneratedOn: isRTL ? 'تاريخ إنشاء التقرير' : 'Generated On',
    generationDate,
    executiveSummaryTitle: isRTL ? 'ملخص الامتثال الآلي' : 'Automated Compliance Overview',
    wcagALabel: isRTL ? 'المستوى A' : 'WCAG Level A',
    wcagAALabel: isRTL ? 'المستوى AA' : 'WCAG Level AA',
    needsReviewLabel: isRTL ? 'يحتاج مراجعة' : 'Needs Review',
    scoreA: scoreAText,
    scoreAA: scoreAAText,
    needsReviewRate: needsReviewRateText,
    scoreADetail: `${report.scores.aCounts.passed}/${report.scores.aCounts.total} ${isRTL ? 'نجح' : 'passed'}`,
    scoreAADetail: `${report.scores.aaCounts.passed}/${report.scores.aaCounts.total} ${isRTL ? 'نجح' : 'passed'}`,
    needsReviewDetail: `${report.counts.needsReviewResults} ${isRTL ? 'نتيجة للمراجعة' : 'items to review'}`,
    scanStatisticsTitle: isRTL ? 'إحصائيات الفحص الموحدة' : 'Unified Scan Statistics',
    totalPagesLabel: isRTL ? 'الصفحات المقيمة' : 'Pages Evaluated',
    totalFindingsLabel: isRTL ? 'تكرارات النتائج' : 'Finding Occurrences',
    failedRulesLabel: isRTL ? 'حالات الفشل' : 'Failed Instances',
    needsReviewRulesLabel: isRTL ? 'يحتاج مراجعة' : 'Needs Review',
    totalPages: String(report.coverage.pagesEvaluated),
    totalFindings: String(report.counts.findingOccurrences),
    failedRules: String(report.counts.failedRuleInstances),
    needsReviewRules: String(report.counts.needsReviewResults),
    keyFindingsTitle: isRTL ? 'النتائج والأدلة الموحدة' : 'Unified Findings & Evidence',
    keyFindingsContent: escapeHtml(reportContent.keyFindings),
    topFindingsTitle: isRTL ? 'النتائج التفصيلية' : 'Detailed Findings',
    wcagIdHeader: 'WCAG',
    levelHeader: isRTL ? 'المستوى' : 'Level',
    statusHeader: isRTL ? 'الحالة' : 'Status',
    descriptionHeader: isRTL ? 'الوصف' : 'Description',
    pageHeader: isRTL ? 'الصفحة' : 'Page',
    findingsRows: '',
    analysisAgentFindingsLabel: isRTL ? 'ملاحظات الوكيل' : 'AI Agent Observations',
    totalAnalysisAgentFindings: String(report.counts.aiAgentObservations),
    analysisAgentTitle: '',
    analysisAgentIntro: '',
    analysisAgentTraceTitle: '',
    analysisAgentTraceIntro: '',
    analysisAgentTraceSummaryText: '',
    analysisAgentTraceTableOrEmpty: '',
    analysisAgentTableOrEmpty: '',
    modeOverviewHtml,
    findingsBodyHtml,
    footerText: isRTL ? 'منصة راوي إكس لتقييم إمكانية الوصول الرقمي' : 'Raawi X Digital Accessibility Assessment Platform',
    reportGeneratedBy: isRTL ? 'تم الإنشاء بواسطة محرك التقارير الموحد — راوي إكس' : 'Generated by Raawi X Unified Reporting Engine',
    disclaimerText: isRTL ? report.methodology.disclaimerAr : report.methodology.disclaimerEn,
    locale,
    direction: isRTL ? 'rtl' : 'ltr',
    landscape: 'false',
    pageWidth: '210mm',
    pageMinHeight: '297mm',
  };
}
