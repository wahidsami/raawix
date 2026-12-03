import {
  getLocalizedAuthCoverage,
  getLocalizedFindingMessage,
  getWCAGRuleTitle,
  type UnifiedScanReport,
  type UnifiedSeverity,
} from '@raawi-x/core';
import type { TemplateData } from './pdf-template-renderer.js';
import type { ReportContent } from './report-content-generator.js';
import {
  localizePdfNamingMechanism,
  localizePdfRemediation,
  localizePdfTraceStep,
  localizePdfVerificationNote,
  truncateAtTokenBoundary,
} from '../utils/pdf-evidence-i18n.js';

export type PdfReportProfile = 'executive' | 'technical';

export interface UnifiedPdfBuilderOptions {
  locale: 'en' | 'ar';
  profile?: PdfReportProfile;
  reportContent: ReportContent;
  logoDataUrl: string;
  poweredByLogoDataUrl: string;
  entityLogoDataUrl?: string;
  screenshotDataUrls?: Map<string, string>;
  targetCropDataUrls?: Map<string, string>;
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
  const { locale, profile = 'technical', reportContent, logoDataUrl, poweredByLogoDataUrl, entityLogoDataUrl } = options;
  const isRTL = locale === 'ar';
  const screenshots = options.screenshotDataUrls ?? new Map<string, string>();
  const targetCrops = options.targetCropDataUrls ?? new Map<string, string>();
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
      <table class="findings-table" style="font-size:10.5px;">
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
                ? `نتيجة AAA: ${ltrSpan(scoreAAAText)} (${report.scores.aaaCounts.passed}/${report.scores.aaaCounts.total} نجح) | حرج: ${report.counts.severityBreakdown.critical}، مرتفع: ${report.counts.severityBreakdown.high}، متوسط: ${report.counts.severityBreakdown.moderate}، منخفض: ${report.counts.severityBreakdown.low}`
                : `AAA Score: ${scoreAAAText} (${report.scores.aaaCounts.passed}/${report.scores.aaaCounts.total} passed) | Critical: ${report.counts.severityBreakdown.critical}, High: ${report.counts.severityBreakdown.high}, Moderate: ${report.counts.severityBreakdown.moderate}, Low: ${report.counts.severityBreakdown.low}`
            }</td>
          </tr>
          <tr>
            <th>${isRTL ? 'مجموعات القواعد والتقييمات' : 'Rule Groups & Evaluations'}</th>
            <td>${
              isRTL
                ? `${report.counts.actionableFindings} مجموعات قواعد قابلة للإجراء (${report.counts.failedRuleInstances} فشل، ${report.counts.needsReviewResults} مراجعة) | ${report.counts.ruleEvaluationRecords} سجل تقييم قواعد (بدون N/A)`
                : `${report.counts.actionableFindings} actionable rule groups (${report.counts.failedRuleInstances} failed, ${report.counts.needsReviewResults} needs review) | ${report.counts.ruleEvaluationRecords} rule evaluations (excl. N/A)`
            }</td>
          </tr>
          ${
            report.occurrenceCounts
              ? `<tr>
            <th>${isRTL ? 'التكرارات الفردية للعناصر' : 'Individual Element Occurrences'}</th>
            <td>${
              isRTL
                ? `${report.occurrenceCounts.actionableOccurrences} تكراراً قابلاً للإجراء (${report.occurrenceCounts.failedOccurrences} فشل، ${report.occurrenceCounts.needsReviewOccurrences} يحتاج مراجعة) من أصل ${report.occurrenceCounts.totalOccurrences} إجمالي سجلات التكرار`
                : `${report.occurrenceCounts.actionableOccurrences} actionable element occurrences (${report.occurrenceCounts.failedOccurrences} failed, ${report.occurrenceCounts.needsReviewOccurrences} needs review) out of ${report.occurrenceCounts.totalOccurrences} total occurrence records`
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
        <table class="findings-table" style="font-size:10.5px;">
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

  // 3. Detailed Findings / Technical Occurrence Cards (Profile B) vs Representative Executive Cards (Profile A)
  const sourceItems =
    report.occurrences && report.occurrences.length > 0 ? report.occurrences : report.findings;
  const nonPassFindings = sourceItems.filter((f) => f.status !== 'pass' && f.status !== 'na');
  const displayFindings = nonPassFindings.length > 0 ? nonPassFindings : sourceItems.slice(0, 100);

  const renderVisualCol = (
    occId: string,
    ev: (typeof report.visualEvidence)[number] | undefined,
    pageNumber: number
  ): string => {
    if (!includeScreenshots) {
      return `<div class="occ-visual-col"><div class="evidence-unavailable">${escapeHtml(
        isRTL ? 'تم تعطيل تضمين لقطات الشاشة.' : 'Screenshots disabled.'
      )}</div></div>`;
    }
    const cropUrl = targetCrops.get(occId) || (ev ? targetCrops.get(ev.evidenceId) : undefined);
    const fullPageUrl = ev?.screenshotPath ? screenshots.get(ev.screenshotPath) : undefined;
    const refW = ev?.bbox?.screenshotWidth || 1280;
    const refH = ev?.bbox?.screenshotHeight || 720;
    const bboxValid =
      ev?.bbox &&
      ev.bbox.x >= 0 &&
      ev.bbox.y >= 0 &&
      ev.bbox.x + ev.bbox.width <= refW + 8 &&
      ev.bbox.y + ev.bbox.height <= refH + 8;
    const overlay = ev?.bbox && fullPageUrl && bboxValid ? computePdfOverlayStyle(ev.bbox) : null;

    const cropHtml = cropUrl
      ? `<div class="occ-crop-box"><img src="${cropUrl}" alt="${escapeHtml(
          isRTL ? `لقطة مقربة للهدف ${occId}` : `Target close-up for ${occId}`
        )}" /></div>`
      : fullPageUrl
        ? `<div class="evidence-img-stage" style="margin:0;"><div class="evidence-img-wrap"><img src="${fullPageUrl}" alt="${escapeHtml(occId)}" />${
            overlay ? `<div class="evidence-bbox" style="${overlay.cssText}"></div>` : ''
          }</div></div>`
        : `<div class="evidence-unavailable">${escapeHtml(
            isRTL ? 'لقطة الشاشة غير متاحة' : 'Screenshot unavailable'
          )}</div>`;

    const locatorHtml = fullPageUrl
      ? `<div class="occ-locator-row">
          <div class="occ-locator-thumb"><img src="${fullPageUrl}" alt="${escapeHtml(
            isRTL ? `موضع الصفحة #${pageNumber}` : `Page #${pageNumber} locator`
          )}" />${overlay ? `<div class="evidence-bbox" style="${overlay.cssText}border-width:1.5px;"></div>` : ''}</div>
          <span>${isRTL ? `موضع العنصر في الصفحة #${pageNumber}` : `Page #${pageNumber} locator`}</span>
        </div>`
      : '';

    return `<div class="occ-visual-col">${cropHtml}${locatorHtml}</div>`;
  };

  const renderOccurrenceCard = (f: (typeof displayFindings)[number]): string => {
    const rawMsg = 'diagnostic' in f ? f.diagnostic : f.message;
    const localizedMsg = getLocalizedFindingMessage(rawMsg, locale);
    const wcagTitle = f.wcagId ? getWCAGRuleTitle(f.wcagId, locale) : null;
    const displayCode = 'occurrenceId' in f ? f.occurrenceId : f.findingCode;
    const evidenceId = 'visualEvidenceId' in f ? f.visualEvidenceId : f.evidenceIds?.[0] || null;
    const ev =
      report.visualEvidence.find((v) => v.occurrenceId === displayCode) ||
      (evidenceId ? report.visualEvidence.find((v) => v.evidenceId === evidenceId) : undefined);
    const te = 'technicalEvidence' in f ? f.technicalEvidence : null;

    const techLines: string[] = [];
    if (te?.domEvidence?.renderedHtmlSnippet) {
      const domCut = truncateAtTokenBoundary(te.domEvidence.renderedHtmlSnippet, 280, locale);
      techLines.push(
        `<div class="occ-kv"><strong>${isRTL ? 'DOM المرصود (وقت التشغيل):' : 'Rendered DOM (runtime):'}</strong><pre class="code-block">${escapeHtml(domCut.text)}</pre></div>`
      );
    }
    if (te?.accessibilityEvidence) {
      const verNote = localizePdfVerificationNote(
        te.accessibilityEvidence.verificationNote,
        te.accessibilityEvidence.computedBy,
        locale
      );
      const mechLabel = localizePdfNamingMechanism(te.accessibilityEvidence.namingMechanism, locale);
      const emptyName = isRTL ? '(فارغ)' : '(empty)';
      techLines.push(
        `<div class="occ-kv"><strong>${isRTL ? 'خصائص إمكانية الوصول:' : 'Accessibility:'}</strong> ${
          isRTL ? 'الدور' : 'role'
        }=${ltrSpan(te.accessibilityEvidence.role || '—')}، ${
          isRTL ? 'الاسم' : 'name'
        }=${
          te.accessibilityEvidence.accessibleName
            ? ltrSpan(te.accessibilityEvidence.accessibleName)
            : escapeHtml(emptyName)
        }، ${isRTL ? 'الآلية' : 'mechanism'}=${escapeHtml(mechLabel)} <span style="color:#6b7280;">(${escapeHtml(verNote)})</span></div>`
      );
    }
    if (te?.measurementEvidence?.actualValue !== undefined) {
      techLines.push(
        `<div class="occ-kv"><strong>${isRTL ? 'القياسات:' : 'Measured:'}</strong> ${ltrSpan(
          `${te.measurementEvidence.actualValue}${te.measurementEvidence.unit || ''}`
        )} (${isRTL ? 'المطلوب' : 'required'} ${ltrSpan(
          `${te.measurementEvidence.requiredValue ?? ''}${te.measurementEvidence.unit || ''}`
        )})</div>`
      );
    }
    if (te?.computedStyleEvidence?.properties?.length) {
      const styleStr = te.computedStyleEvidence.properties.map((p) => `${p.property}: ${p.value}`).join('; ');
      techLines.push(
        `<div class="occ-kv"><strong>${isRTL ? 'الأنماط المحسوبة:' : 'Computed Styles:'}</strong> <code class="ltr-inline">${escapeHtml(styleStr)}</code></div>`
      );
    }
    if (te?.interactionTrace?.steps?.length) {
      const stepsHtml = te.interactionTrace.steps
        .map((s) => {
          const ls = localizePdfTraceStep(s, locale);
          return `#${s.order} ${escapeHtml(ls.action)} → ${escapeHtml(ls.observed || ls.resultLabel)}`;
        })
        .join(' | ');
      techLines.push(
        `<div class="occ-kv"><strong>${isRTL ? 'سجل خطوات التقييم:' : 'Evaluation Trace:'}</strong> ${stepsHtml}</div>`
      );
    }
    if (te?.remediation) {
      const locRem = localizePdfRemediation(te.remediation, f.wcagId, locale);
      if (locRem.recommendedApproach) {
        techLines.push(
          `<div class="occ-kv" style="color:#065f46;"><strong>${
            isRTL ? 'التصحيح المقترح:' : 'Illustrative Fix:'
          }</strong> ${escapeHtml(locRem.recommendedApproach)}</div>`
        );
      }
      if (te.remediation.exampleCode?.code) {
        const codeCut = truncateAtTokenBoundary(te.remediation.exampleCode.code, 320, locale);
        techLines.push(
          `<div class="occ-kv"><small style="color:#92400e;">${escapeHtml(
            isRTL
              ? 'مثال توضيحي مقترح — وليس الكود المصدري الأصلي للموقع'
              : 'Illustrative remediation example — not original website source code.'
          )}</small><pre class="code-block">${escapeHtml(codeCut.text)}</pre></div>`
        );
      }
    }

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
        ? ` | ${isRTL ? 'ربط الكود المصدري الأصلي للتطبيق غير متاح' : 'Original application source mapping unavailable'}`
        : '';

    return `
      <div class="occ-card">
        <div class="occ-head">
          <strong dir="ltr" class="ltr-inline">${escapeHtml(displayCode)}${evidenceId ? ` (${escapeHtml(evidenceId)})` : ''} · WCAG ${escapeHtml(f.wcagId || f.ruleId)}</strong>
          <span><span class="severity-badge severity-${f.severity}">${escapeHtml(localizeSeverity(f.severity, locale))}</span> <small>${escapeHtml(localizeStatus(f.status, locale))}</small></span>
        </div>
        <div class="occ-body">
          <div>
            ${wcagTitle ? `<div class="occ-kv"><strong>${escapeHtml(wcagTitle)}</strong></div>` : ''}
            <div class="occ-kv"><strong>${isRTL ? 'المحدد:' : 'Selector:'}</strong> ${f.selector ? `<code class="ltr-inline">${escapeHtml(f.selector)}</code>` : '—'} | ${isRTL ? `الصفحة: #${f.pageNumber}` : `Page: #${f.pageNumber}`}</div>
            <div class="occ-kv"><strong>${isRTL ? 'التشخيص:' : 'Diagnosis:'}</strong> ${escapeHtml(localizedMsg)}</div>
            ${techLines.join('')}
            ${provLabels ? `<div class="prov-line">${isRTL ? 'المصدر:' : 'Provenance:'} ${ltrSpan(provLabels)}${escapeHtml(srcNotice)}</div>` : ''}
          </div>
          ${renderVisualCol(displayCode, ev, f.pageNumber)}
        </div>
      </div>`;
  };

  const executiveSummaryGridHtml = `
    <div class="exec-kpi-grid">
      <div class="exec-kpi-card"><div class="exec-kpi-val">${ltrSpan(scoreAAAText)}</div><div class="exec-kpi-lbl">${isRTL ? 'نتيجة WCAG AAA' : 'WCAG Level AAA'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${report.counts.actionableFindings}</div><div class="exec-kpi-lbl">${isRTL ? 'مجموعات القواعد القابلة للإجراء' : 'Actionable Rule Groups'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${report.occurrenceCounts?.actionableOccurrences ?? report.counts.actionableFindings}</div><div class="exec-kpi-lbl">${isRTL ? 'التكرارات الفردية القابلة للإجراء' : 'Actionable Occurrences'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${report.occurrenceCounts?.totalOccurrences ?? report.counts.findingOccurrences}</div><div class="exec-kpi-lbl">${isRTL ? 'إجمالي سجلات التكرار' : 'Total Occurrence Records'}</div></div>
    </div>
  `;

  const findingsTableHtml =
    profile === 'executive'
      ? `
      <div class="section-block">
        <h3>${isRTL ? 'ملخص مجموعات القواعد ذات الأولوية' : 'Priority Rule Groups Summary'}</h3>
        <p style="font-size: 12px; color: #4b5563; margin-bottom: 10px;">${escapeHtml(reportContent.keyFindings)}</p>
        ${executiveSummaryGridHtml}
        <table class="findings-table" style="font-size:10.5px;">
          <thead>
            <tr>
              <th style="width:14%;">${isRTL ? 'المعيار' : 'Criterion'}</th>
              <th style="width:10%;">${isRTL ? 'المستوى' : 'Level'}</th>
              <th style="width:12%;">${isRTL ? 'الحالة' : 'Status'}</th>
              <th style="width:14%;">${isRTL ? 'التكرارات' : 'Occurrences'}</th>
              <th style="width:50%;">${isRTL ? 'الوصف' : 'Summary'}</th>
            </tr>
          </thead>
          <tbody>
            ${report.findings
              .filter((f) => f.status === 'fail' || f.status === 'needs_review')
              .map((f) => {
                const occCount = nonPassFindings.filter((o) => 'findingId' in o && o.findingId === f.id).length || 1;
                return `<tr>
                  <td>${ltrSpan(f.wcagId || f.ruleId)}</td>
                  <td>${ltrSpan(f.level || 'AA')}</td>
                  <td>${escapeHtml(localizeStatus(f.status, locale))}</td>
                  <td>${occCount}</td>
                  <td>${escapeHtml(getLocalizedFindingMessage(f.message || f.ruleId, locale))}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`
      : `
      <div class="section-block">
        <h3>${isRTL ? `بطاقات الأدلة التقنية الفردية (${displayFindings.length} تكراراً)` : `Complete Technical Occurrence Cards (${displayFindings.length} Occurrences)`}</h3>
        <p style="font-size: 12px; color: #4b5563; margin-bottom: 10px;">${escapeHtml(reportContent.keyFindings)}</p>
        ${executiveSummaryGridHtml}
        ${
          displayFindings.length > 0
            ? displayFindings.map((f) => renderOccurrenceCard(f)).join('')
            : `<p>${isRTL ? 'لا توجد إخفاقات مرصودة.' : 'No failing or needs-review findings observed.'}</p>`
        }
      </div>`;

  // 4. Visual Evidence Section: Executive shows up to 6 representative cropped cards; Technical already embeds all crops per card!
  const repExecutiveItems = nonPassFindings.filter(
    (o, idx, arr) => arr.findIndex((x) => x.wcagId === o.wcagId) === idx
  ).slice(0, 6);
  const visualEvidenceHtml =
    profile === 'executive' && repExecutiveItems.length > 0
      ? `
      <div class="section-block">
        <h3>${isRTL ? 'أدلة مرئية ممثلة' : 'Representative Visual Evidence'}</h3>
        ${repExecutiveItems
          .map((f) => {
            const displayCode = 'occurrenceId' in f ? f.occurrenceId : f.findingCode;
            const ev = report.visualEvidence.find((v) => v.occurrenceId === displayCode);
            const rawMsg = 'diagnostic' in f ? f.diagnostic : f.message;
            return `<div class="occ-card">
              <div class="occ-head">
                <strong dir="ltr" class="ltr-inline">${escapeHtml(displayCode)}${ev ? ` (${escapeHtml(ev.evidenceId)})` : ''} · WCAG ${escapeHtml(f.wcagId || f.ruleId)}</strong>
                <span class="severity-badge severity-${f.severity}">${escapeHtml(localizeSeverity(f.severity, locale))}</span>
              </div>
              <div class="occ-body">
                <div>
                  <div class="occ-kv"><strong>${isRTL ? 'المحدد:' : 'Selector:'}</strong> ${f.selector ? `<code class="ltr-inline">${escapeHtml(f.selector)}</code>` : '—'}</div>
                  <div class="occ-kv">${escapeHtml(getLocalizedFindingMessage(rawMsg, locale))}</div>
                </div>
                ${renderVisualCol(displayCode, ev, f.pageNumber)}
              </div>
            </div>`;
          })
          .join('')}
      </div>`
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
      <table class="findings-table" style="font-size:10.5px;">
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
      <ul style="margin-top:6px;padding-inline-start:18px;font-size:10.5px;color:#4b5563;break-inside:avoid;">
        ${(isRTL ? report.methodology.limitationsAr : report.methodology.limitationsEn)
          .map((lim) => `<li style="margin-bottom:2px;">${escapeHtml(lim)}</li>`)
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
      : profile === 'executive'
        ? isRTL
          ? 'تقييم إمكانية الوصول التنفيذي (الملف التنفيذي)'
          : 'Executive Accessibility Assessment (Profile A)'
        : isRTL
          ? 'التقييم التقني الكامل لإمكانية الوصول (الملف التقني)'
          : 'Complete Technical Accessibility Assessment (Profile B)',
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
