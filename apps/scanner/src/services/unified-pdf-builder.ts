import {
  getLocalizedAuthCoverage,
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

/**
 * Computes percentage-based CSS positioning for a bounding box overlay inside a
 * shrink-to-fit `.evidence-img-wrap` container whose dimensions match the painted image 1:1.
 */
export function computePdfOverlayStyle(bbox: {
  x: number;
  y: number;
  width: number;
  height: number;
  screenshotWidth?: number;
  screenshotHeight?: number;
}): { leftPct: number; topPct: number; widthPct: number; heightPct: number; cssText: string } {
  const refW = bbox.screenshotWidth && bbox.screenshotWidth > 0 ? bbox.screenshotWidth : 1280;
  const refH = bbox.screenshotHeight && bbox.screenshotHeight > 0 ? bbox.screenshotHeight : 720;

  const leftPct = Math.max(0, Math.min(99, (bbox.x / refW) * 100));
  const topPct = Math.max(0, Math.min(99, (bbox.y / refH) * 100));
  const rawWidthPct = (Math.max(1, bbox.width) / refW) * 100;
  const rawHeightPct = (Math.max(1, bbox.height) / refH) * 100;
  const widthPct = Math.max(0.5, Math.min(100 - leftPct, rawWidthPct));
  const heightPct = Math.max(0.5, Math.min(100 - topPct, rawHeightPct));

  const cssText = `left:${leftPct.toFixed(2)}%;top:${topPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%;height:${heightPct.toFixed(2)}%;min-width:6px;min-height:6px;`;
  return { leftPct, topPct, widthPct, heightPct, cssText };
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

  const authLoc = getLocalizedAuthCoverage(
    report.coverage.authentication.status,
    report.coverage.authentication.method,
    report.coverage.authentication.message,
    locale
  );
  const pageCountLabel =
    locale === 'ar'
      ? `${report.coverage.pagesEvaluated} ${report.coverage.pagesEvaluated === 1 ? 'صفحة' : 'صفحات'}`
      : `${report.coverage.pagesEvaluated} ${report.coverage.pagesEvaluated === 1 ? 'page' : 'pages'}`;
  const reviewItemsLabel =
    locale === 'ar'
      ? `${report.counts.needsReviewResults} ${report.counts.needsReviewResults === 1 ? 'عنصر للمراجعة' : 'عناصر للمراجعة'}`
      : `${report.counts.needsReviewResults} ${report.counts.needsReviewResults === 1 ? 'item to review' : 'items to review'}`;

  // 1. Scope & Methodology overview block
  const modeOverviewHtml = `
    <div class="section-block" style="margin-top: 16px;">
      <h3>${isRTL ? 'نطاق التقييم والمنهجية' : 'Evaluation Scope & Methodology'}</h3>
      <table class="findings-table">
        <tbody>
          <tr>
            <th style="width: 30%;">${isRTL ? 'معيار التقييم' : 'Evaluation Standard'}</th>
            <td style="width: 70%;">${ltrSpan(report.methodology.standard)} (${isRTL ? 'المستوى المستهدف' : 'Target'}: ${ltrSpan(report.conformanceLevel)})</td>
          </tr>
          <tr>
            <th>${isRTL ? 'معرف الفحص' : 'Scan Identity'}</th>
            <td>${ltrSpan(report.scanId)}${report.scanName ? ` — ${escapeHtml(report.scanName)}` : ''}</td>
          </tr>
          <tr>
            <th>${isRTL ? 'تغطية الصفحات' : 'Page Coverage'}</th>
            <td>${
              isRTL
                ? `تم تقييم ${pageCountLabel} (فشلت ${report.coverage.pagesWithFailures}، تحتاج مراجعة ${report.coverage.pagesWithNeedsReview}، نجحت ${report.coverage.pagesPassed})`
                : `${pageCountLabel} evaluated (${report.coverage.pagesWithFailures} with failures, ${report.coverage.pagesWithNeedsReview} needing review, ${report.coverage.pagesPassed} passed)`
            }</td>
          </tr>
          <tr>
            <th>${isRTL ? 'تغطية المصادقة' : 'Authentication Coverage'}</th>
            <td>${escapeHtml(authLoc.statusLabel)} (${escapeHtml(authLoc.methodLabel)}) — ${escapeHtml(authLoc.messageLabel)}</td>
          </tr>
          <tr>
            <th>${isRTL ? 'نتائج المستوى AAA وتوزيع الشدة' : 'WCAG AAA & Severity Breakdown'}</th>
            <td>${
              isRTL
                ? `نتيجة AAA: ${ltrSpan(scoreAAAText)} | حرج: ${report.counts.severityBreakdown.critical}، مرتفع: ${report.counts.severityBreakdown.high}، متوسط: ${report.counts.severityBreakdown.moderate}، منخفض: ${report.counts.severityBreakdown.low}`
                : `AAA Score: ${scoreAAAText} | Critical: ${report.counts.severityBreakdown.critical}, High: ${report.counts.severityBreakdown.high}, Moderate: ${report.counts.severityBreakdown.moderate}, Low: ${report.counts.severityBreakdown.low}`
            }</td>
          </tr>
          ${
            report.occurrenceCounts
              ? `<tr>
            <th>${isRTL ? 'التكرارات الفردية للعناصر' : 'Individual Element Occurrences'}</th>
            <td>${
              isRTL
                ? `${report.occurrenceCounts.actionableOccurrences} تكراراً قابلاً للإجراء (${report.occurrenceCounts.failedOccurrences} فشل، ${report.occurrenceCounts.needsReviewOccurrences} يحتاج مراجعة) من أصل ${report.counts.ruleEvaluationRecords} تقييماً للقواعد`
                : `${report.occurrenceCounts.actionableOccurrences} actionable element occurrences (${report.occurrenceCounts.failedOccurrences} failed, ${report.occurrenceCounts.needsReviewOccurrences} needs review) across ${report.counts.ruleEvaluationRecords} rule evaluations`
            }</td>
          </tr>`
              : ''
          }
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
                <td>${rec.affectedOccurrences} (${rec.affectedPages} ${isRTL ? (rec.affectedPages === 1 ? 'صفحة' : 'صفحات') : (rec.affectedPages === 1 ? 'page' : 'pages')})</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  // 3. Detailed Findings Table (DGA-18 severity-first, occurrence-level)
  const sourceItems =
    report.occurrences && report.occurrences.length > 0 ? report.occurrences : report.findings;
  const nonPassFindings = sourceItems.filter((f) => f.status !== 'pass' && f.status !== 'na');
  const displayFindings = nonPassFindings.length > 0 ? nonPassFindings : sourceItems.slice(0, 100);

  const findingsTableHtml = `
    <div class="section-block">
      <h3>${isRTL ? 'النتائج التفصيلية لإمكانية الوصول (مرتبة حسب الشدة)' : 'Detailed Accessibility Findings (DGA-18 Severity-First)'}</h3>
      <p style="font-size: 12px; color: #4b5563; margin-bottom: 10px;">${escapeHtml(reportContent.keyFindings)}</p>
      <table class="findings-table">
        <thead>
          <tr>
            <th style="width: 11%;">${isRTL ? 'المعرف' : 'ID'}</th>
            <th style="width: 10%;">${isRTL ? 'الشدة' : 'Severity'}</th>
            <th style="width: 13%;">${isRTL ? 'WCAG / المستوى' : 'WCAG / Level'}</th>
            <th style="width: 10%;">${isRTL ? 'الحالة' : 'Status'}</th>
            <th style="width: 34%;">${isRTL ? 'الوصف التشخيصي والمحدد' : 'Diagnostic & Selector'}</th>
            <th style="width: 22%;">${isRTL ? 'الصفحة' : 'Page'}</th>
          </tr>
        </thead>
        <tbody>
          ${
            displayFindings.length > 0
              ? displayFindings
                  .slice(0, 300)
                  .map((f) => {
                    const rawMsg = 'diagnostic' in f ? f.diagnostic : f.message;
                    const localizedMsg = getLocalizedFindingMessage(rawMsg, locale);
                    const wcagTitle = f.wcagId ? getWCAGRuleTitle(f.wcagId, locale) : null;
                    const displayCode = 'occurrenceId' in f ? f.occurrenceId : f.findingCode;
                    const evidenceId =
                      'visualEvidenceId' in f ? f.visualEvidenceId : f.evidenceIds?.[0] || null;
                    const te = 'technicalEvidence' in f ? f.technicalEvidence : null;
                    const domSnippetHtml = te?.domEvidence?.renderedHtmlSnippet
                      ? `<br/><small style="color:#6b7280;">${isRTL ? 'DOM المرصود:' : 'Rendered DOM:'}</small> <code class="ltr-inline" style="font-size:9px;color:#1f2937;">${escapeHtml(te.domEvidence.renderedHtmlSnippet.slice(0, 140))}</code>`
                      : '';
                    const a11yHtml = te?.accessibilityEvidence
                      ? `<br/><small style="color:#374151;">${isRTL ? 'إمكانية الوصول:' : 'A11y:'} role=${ltrSpan(te.accessibilityEvidence.role || '—')}, name=${ltrSpan(te.accessibilityEvidence.accessibleName || '(empty)')} <span style="color:#6b7280;">(${escapeHtml(te.accessibilityEvidence.verificationNote || te.accessibilityEvidence.computedBy)})</span></small>`
                      : '';
                    const measHtml = te?.measurementEvidence?.actualValue !== undefined
                      ? `<br/><small style="color:#374151;">${isRTL ? 'القياس:' : 'Measured:'} ${ltrSpan(`${te.measurementEvidence.actualValue}${te.measurementEvidence.unit || ''}`)} (${isRTL ? 'المطلوب' : 'req'} ${ltrSpan(`${te.measurementEvidence.requiredValue ?? ''}${te.measurementEvidence.unit || ''}`)})</small>`
                      : '';
                    const remHtml = te?.remediation?.recommendedApproach
                      ? `<br/><small style="color:#065f46;"><strong>${isRTL ? 'توصية مقترحة:' : 'Illustrative Fix:'}</strong> ${escapeHtml(te.remediation.recommendedApproach.slice(0, 140))}</small>`
                      : '';
                    const provLabels = te?.provenance?.length
                      ? Array.from(
                          new Set(
                            te.provenance
                              .filter((p) => p.category !== 'source-mapped' || te.sourceMapping?.available === true)
                              .map((p) => p.category)
                          )
                        ).join(', ')
                      : '';
                    const srcNotice =
                      te && te.sourceMapping && !te.sourceMapping.available
                        ? ` | ${isRTL ? 'مصدر التطبيق الأصلي غير متاح' : 'Original application source mapping unavailable'}`
                        : '';
                    const provHtml = provLabels
                      ? `<br/><small style="color:#6b7280;">${isRTL ? 'المصدر:' : 'Provenance:'} ${ltrSpan(provLabels)}${escapeHtml(srcNotice)}</small>`
                      : '';
                    return `
                    <tr>
                      <td>${ltrSpan(displayCode)}${evidenceId ? `<br/><small>${ltrSpan(evidenceId)}</small>` : ''}</td>
                      <td><span class="severity-badge severity-${f.severity}">${escapeHtml(localizeSeverity(f.severity, locale))}</span></td>
                      <td>${ltrSpan(f.wcagId || f.ruleId)}<br/><small>${ltrSpan(f.level || 'N/A')}</small>${wcagTitle ? `<br/><small>${escapeHtml(wcagTitle)}</small>` : ''}</td>
                      <td>${escapeHtml(localizeStatus(f.status, locale))}</td>
                      <td>${escapeHtml(localizedMsg)}${f.selector ? `<br/><code class="ltr-inline" style="font-size:10px;color:#374151;">${escapeHtml(f.selector)}</code>` : ''}${domSnippetHtml}${a11yHtml}${measHtml}${remHtml}${provHtml}</td>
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
  const evidenceItems = report.visualEvidence.slice(0, 48);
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
              const refW = ev.bbox?.screenshotWidth || 1280;
              const refH = ev.bbox?.screenshotHeight || 720;
              const bboxValid =
                ev.bbox &&
                ev.bbox.x >= 0 &&
                ev.bbox.y >= 0 &&
                ev.bbox.x + ev.bbox.width <= refW + 8 &&
                ev.bbox.y + ev.bbox.height <= refH + 8;
              const overlay = ev.bbox && dataUrl && bboxValid ? computePdfOverlayStyle(ev.bbox) : null;
              const bboxOverlay = overlay
                ? `<div class="evidence-bbox" style="${overlay.cssText}"></div>`
                : '';

              return `
              <div class="visual-evidence-card">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <strong dir="ltr" class="ltr-inline">${escapeHtml(ev.evidenceId)} (${escapeHtml(ev.findingCode)})</strong>
                  <span class="severity-badge severity-${ev.severity}">${escapeHtml(localizeSeverity(ev.severity, locale))}</span>
                </div>
                <div style="font-size:11px;color:#4b5563;margin-bottom:4px;">
                  ${isRTL ? 'المعيار:' : 'WCAG:'} ${ltrSpan(ev.wcagId || 'N/A')} | ${isRTL ? `الصفحة: #${ev.pageNumber}` : `Page: #${ev.pageNumber}`}
                </div>
                ${
                  dataUrl
                    ? `<div class="evidence-img-stage"><div class="evidence-img-wrap"><img src="${dataUrl}" alt="${escapeHtml(altText)}" />${bboxOverlay}</div></div>`
                    : `<div class="evidence-unavailable">${escapeHtml(
                        !includeScreenshots
                          ? isRTL
                            ? 'تم تعطيل تضمين لقطات الشاشة في طلب التصدير.'
                            : 'Screenshot embedding was disabled in the export request.'
                          : getLocalizedFindingMessage(
                              ev.unavailableReason || 'Screenshot capture was disabled or unavailable for this page.',
                              locale
                            )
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
                    <th style="width:13%;">${isRTL ? 'المعرف' : 'ID'}</th>
                    <th style="width:11%;">${isRTL ? 'الشدة' : 'Severity'}</th>
                    <th style="width:18%;">${isRTL ? 'النوع' : 'Kind'}</th>
                    <th style="width:34%;">${isRTL ? 'الملاحظة' : 'Observation'}</th>
                    <th style="width:24%;">${isRTL ? 'الصفحة' : 'Page'}</th>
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
          ${report.counts.definitions
            .map(
              (def) => `
          <tr>
            <td>${escapeHtml(isRTL ? def.labelAr : def.labelEn)}</td>
            <td>${escapeHtml(String((report.counts as unknown as Record<string, unknown>)[def.key] ?? 0))}</td>
            <td>${escapeHtml(isRTL ? def.definitionAr : def.definitionEn)}</td>
          </tr>`
            )
            .join('')}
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
    needsReviewDetail: reviewItemsLabel,
    scanStatisticsTitle: isRTL ? 'إحصائيات الفحص الموحدة' : 'Unified Scan Statistics',
    totalPagesLabel: isRTL ? 'الصفحات المقيمة' : 'Pages Evaluated',
    totalFindingsLabel: isRTL ? 'مجموعات القواعد القابلة للإجراء' : 'Actionable Rule Groups',
    failedRulesLabel: isRTL ? 'تقييمات القواعد الفاشلة' : 'Failed Rule Evaluations',
    needsReviewRulesLabel: isRTL ? 'سجلات التقييم (باستثناء N/A)' : 'Rule Evaluations (excl. N/A)',
    totalPages: String(report.coverage.pagesEvaluated),
    totalFindings: String(report.counts.actionableFindings),
    failedRules: String(report.counts.failedRuleInstances),
    needsReviewRules: String(report.counts.ruleEvaluationRecords),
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
