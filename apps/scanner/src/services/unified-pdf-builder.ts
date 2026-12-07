import {
  consolidateIssuePatterns,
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
import {
  getPdfPayloadBudget,
  getEvidencePriorityRank,
  InlineEvidenceBudgetTracker,
} from './pdf-payload-budget.js';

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
  evidenceBaseUrl?: string;
  pageLanguages?: Map<number, string>;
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

  const isExecutive = profile === 'executive';
  const budget = getPdfPayloadBudget(profile);
  const evidenceBudget = new InlineEvidenceBudgetTracker(
    budget.maxInlineEvidenceBytes,
    budget.maxSingleImageBytes
  );
  let embeddedCropCount = 0;
  let embeddedCropBytes = 0;
  let embeddedPreviewCount = 0;
  let embeddedPreviewBytes = 0;
  const entityName = isRTL && report.entity?.nameAr ? report.entity.nameAr : report.entity?.nameEn || '';
  const propertyName =
    isRTL && report.property?.displayNameAr
      ? report.property.displayNameAr
      : report.property?.displayNameEn || report.property?.domain || report.hostname || report.seedUrl;
  const scanDate = new Date(report.completedAt || report.startedAt || Date.now()).toLocaleDateString(
    isRTL ? 'ar-SA' : 'en-US'
  );
  const generationDate = new Date().toLocaleDateString(isRTL ? 'ar-SA' : 'en-US');

  const notAvailableText = isRTL ? 'غير متوفر' : 'Not Available';
  const auditModeText =
    report.auditMode === 'raawi-agent'
      ? isRTL
        ? 'تقييم راوي الموحد (القواعد الآلية + وكيل الذكاء الاصطناعي)'
        : 'Unified Raawi Assessment (Automated Rules + AI Agent)'
      : isRTL
        ? 'تقييم راوي الموحد (الفحص الآلي القياسي)'
        : 'Unified Raawi Assessment (Classic Automated Audit)';

  const scoreAText = report.scores.scoreA !== null ? `${report.scores.scoreA.toFixed(1)}%` : notAvailableText;
  const scoreAAText = report.scores.scoreAA !== null ? `${report.scores.scoreAA.toFixed(1)}%` : notAvailableText;
  const scoreAAAText = report.scores.scoreAAA !== null ? `${report.scores.scoreAAA.toFixed(1)}%` : notAvailableText;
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
            <td>${isRTL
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
            <td>${isRTL
      ? `نتيجة AAA: ${ltrSpan(scoreAAAText)} (${report.scores.aaaCounts.passed}/${report.scores.aaaCounts.total} نجح) | حرج: ${report.counts.severityBreakdown.critical}، مرتفع: ${report.counts.severityBreakdown.high}، متوسط: ${report.counts.severityBreakdown.moderate}، منخفض: ${report.counts.severityBreakdown.low}`
      : `AAA Score: ${scoreAAAText} (${report.scores.aaaCounts.passed}/${report.scores.aaaCounts.total} passed) | Critical: ${report.counts.severityBreakdown.critical}, High: ${report.counts.severityBreakdown.high}, Moderate: ${report.counts.severityBreakdown.moderate}, Low: ${report.counts.severityBreakdown.low}`
    }</td>
          </tr>
          <tr>
            <th>${isRTL ? 'مجموعات القواعد والتقييمات' : 'Rule Groups & Evaluations'}</th>
            <td>${isRTL
      ? `${report.counts.actionableFindings} مجموعات قواعد قابلة للإجراء (${report.counts.failedRuleInstances} فشل، ${report.counts.needsReviewResults} مراجعة) | ${report.counts.ruleEvaluationRecords} سجل تقييم قواعد (بدون N/A)`
      : `${report.counts.actionableFindings} actionable rule groups (${report.counts.failedRuleInstances} failed, ${report.counts.needsReviewResults} needs review) | ${report.counts.ruleEvaluationRecords} rule evaluations (excl. N/A)`
    }</td>
          </tr>
          ${report.occurrenceCounts
      ? `<tr>
            <th>${isRTL ? 'التكرارات الفردية للعناصر' : 'Individual Element Occurrences'}</th>
            <td>${isRTL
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

  // 2. Consolidated Issue Patterns + Priority Recommendations
  const consolidatedPatterns = consolidateIssuePatterns(report.occurrences || [], report.findings || []);
  const topRecs = report.recommendations.slice(0, 12);
  const recommendationsHtml = topRecs.length
    ? `
      <div class="section-block">
        <h3>${isRTL ? 'توصيات المعالجة ذات الأولوية' : 'Recommendations and Remediation Priorities'}</h3>
        <table class="${isExecutive ? 'exec-table' : 'findings-table'}" style="font-size:10px;">
          <thead>
            <tr>
              <th style="width: 9%;">${isRTL ? 'الأولوية' : 'Priority'}</th>
              <th style="width: 13%;">${isRTL ? 'الشدة' : 'Severity'}</th>
              <th style="width: 15%;">${isRTL ? 'المعيار' : 'Criterion'}</th>
              <th style="width: 47%;">${isRTL ? 'الإجراء الموصى به' : 'Recommended Action'}</th>
              <th style="width: 16%;">${isRTL ? 'التكرارات والصفحات' : 'Occurrences & Pages'}</th>
            </tr>
          </thead>
          <tbody>
            ${topRecs
      .map((rec) => {
        const matchingPatterns = consolidatedPatterns
          .filter((p) => (p.wcagId || p.ruleId) === (rec.wcagId || rec.ruleId))
          .map((p) => p.patternId);
        const traceLine =
          isExecutive && matchingPatterns.length > 0
            ? `<div style="margin-top:3px;font-size:8.5px;color:#475569;">${isRTL ? 'الأنماط المرتبطة:' : 'Related patterns:'} ${ltrSpan(matchingPatterns.join(', '))}</div>`
            : '';
        return `
              <tr>
                <td><strong>#${rec.priority}</strong> <span style="font-size:8.5px;color:#64748b;">${ltrSpan(rec.id)}</span></td>
                <td><span class="severity-badge severity-${rec.severity}">${escapeHtml(localizeSeverity(rec.severity, locale))}</span></td>
                <td>${ltrSpan(rec.wcagId || rec.ruleId)}</td>
                <td><strong>${escapeHtml(isRTL ? rec.titleAr : rec.titleEn)}</strong><br/><span>${escapeHtml(isRTL ? rec.actionAr : rec.actionEn)}</span>${traceLine}</td>
                <td>${rec.affectedOccurrences} (${rec.affectedPages} ${isRTL ? (rec.affectedPages === 1 ? 'صفحة' : 'صفحات') : (rec.affectedPages === 1 ? 'page' : 'pages')})</td>
              </tr>`;
      })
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
    const rawCropUrl = targetCrops.get(occId) || (ev ? targetCrops.get(ev.evidenceId) : undefined);
    const rawFullPageUrl = ev?.screenshotPath ? screenshots.get(ev.screenshotPath) : undefined;
    const cropUrl = rawCropUrl && evidenceBudget.tryConsume(rawCropUrl) ? rawCropUrl : undefined;
    if (cropUrl) {
      embeddedCropCount += 1;
      embeddedCropBytes += Buffer.byteLength(cropUrl, 'utf8');
    }
    const fullPageUrl =
      rawFullPageUrl && evidenceBudget.tryConsume(rawFullPageUrl) ? rawFullPageUrl : undefined;
    if (fullPageUrl) {
      embeddedPreviewCount += 1;
      embeddedPreviewBytes += Buffer.byteLength(fullPageUrl, 'utf8');
    }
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
        ? `<div class="evidence-img-stage" style="margin:0;"><div class="evidence-img-wrap"><img src="${fullPageUrl}" alt="${escapeHtml(occId)}" />${overlay ? `<div class="evidence-bbox" style="${overlay.cssText}"></div>` : ''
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
        `<div class="occ-kv"><strong>${isRTL ? 'خصائص إمكانية الوصول:' : 'Accessibility:'}</strong> ${isRTL ? 'الدور' : 'role'
        }=${ltrSpan(te.accessibilityEvidence.role || '—')}، ${isRTL ? 'الاسم' : 'name'
        }=${te.accessibilityEvidence.accessibleName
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
          `<div class="occ-kv" style="color:#065f46;"><strong>${isRTL ? 'التصحيح المقترح:' : 'Illustrative Fix:'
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

  const executiveSummaryGridHtml = isExecutive
    ? `
    <div class="exec-kpi-grid">
      <div class="exec-kpi-card"><div class="exec-kpi-val">${ltrSpan(scoreAAAText)}</div><div class="exec-kpi-lbl">${isRTL ? 'نتيجة WCAG AAA' : 'WCAG Level AAA'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${consolidatedPatterns.length}</div><div class="exec-kpi-lbl">${isRTL ? 'أنماط المشكلات الفريدة' : 'Unique Issue Patterns'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${report.occurrenceCounts?.actionableOccurrences ?? nonPassFindings.length}</div><div class="exec-kpi-lbl">${isRTL ? 'إجمالي تكرارات النتائج' : 'Total Finding Occurrences'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${report.coverage.pagesWithFailures}</div><div class="exec-kpi-lbl">${isRTL ? 'الصفحات المتأثرة' : 'Affected Pages'}</div></div>
    </div>
  `
    : `
    <div class="exec-kpi-grid">
      <div class="exec-kpi-card"><div class="exec-kpi-val">${ltrSpan(scoreAAAText)}</div><div class="exec-kpi-lbl">${isRTL ? 'نتيجة WCAG AAA' : 'WCAG Level AAA'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${report.counts.actionableFindings}</div><div class="exec-kpi-lbl">${isRTL ? 'مجموعات القواعد القابلة للإجراء' : 'Actionable Rule Groups'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${report.occurrenceCounts?.actionableOccurrences ?? report.counts.actionableFindings}</div><div class="exec-kpi-lbl">${isRTL ? 'التكرارات الفردية القابلة للإجراء' : 'Actionable Occurrences'}</div></div>
      <div class="exec-kpi-card"><div class="exec-kpi-val">${report.occurrenceCounts?.totalOccurrences ?? report.counts.findingOccurrences}</div><div class="exec-kpi-lbl">${isRTL ? 'إجمالي سجلات التكرار' : 'Total Occurrence Records'}</div></div>
    </div>
  `;

  const buildEvidenceViewerUrl = (
    pageNumber: number,
    occCode: string,
    ev: (typeof report.visualEvidence)[number] | undefined
  ): string | null => {
    if (!options.evidenceBaseUrl) return null;
    const sep = options.evidenceBaseUrl.includes('?') ? '&' : '?';
    const params = new URLSearchParams({
      scanId: report.scanId,
      page: String(pageNumber),
      occ: occCode,
    });
    if (ev?.bbox && ev.bbox.width > 0 && ev.bbox.height > 0) {
      params.set(
        'bbox',
        `${Math.round(ev.bbox.x)},${Math.round(ev.bbox.y)},${Math.round(ev.bbox.width)},${Math.round(ev.bbox.height)}`
      );
    }
    return `${options.evidenceBaseUrl}${sep}${params.toString()}`;
  };

  const renderExecutiveDetailedTable = (): string => {
    const rows = nonPassFindings;
    if (rows.length === 0) {
      return `<p style="font-size:11px;color:#475569;">${isRTL
        ? 'لم يتم رصد إخفاقات مؤكدة أو عناصر تحتاج مراجعة يدوية في هذا الفحص.'
        : 'No confirmed accessibility failures or manual-review items were detected in this scan.'
        }</p>`;
    }

    const rowHtml = rows
      .map((f) => {
        const occCode = 'occurrenceId' in f ? f.occurrenceId : f.findingCode;
        const parentCode = f.findingCode || occCode;
        const wcagId = f.wcagId || f.ruleId;
        const wcagTitle = (f.wcagId ? getWCAGRuleTitle(f.wcagId, locale) : null) || f.ruleId;
        const levelLabel = f.level || (isRTL ? 'غير محدد' : 'Review');
        const statusLabel =
          f.status === 'needs_review'
            ? isRTL
              ? 'يتطلب مراجعة يدوية'
              : 'Needs Review'
            : isRTL
              ? 'إخفاق مؤكد'
              : 'Confirmed Failure';
        const sevLabel =
          f.status === 'needs_review'
            ? isRTL
              ? 'يتطلب مراجعة'
              : 'Needs Review'
            : localizeSeverity(f.severity, locale);
        const rawMsg = 'diagnostic' in f ? f.diagnostic : f.message;
        const descText = getLocalizedFindingMessage(rawMsg, locale);
        const rawRec =
          ('recommendedAction' in f ? f.recommendedAction : f.recommendation) ||
          'Review and remediate according to WCAG 2.2.';
        const locRec = f.wcagId
          ? localizePdfRemediation(
            { explanation: rawRec, recommendedApproach: rawRec },
            f.wcagId,
            locale
          ).recommendedApproach
          : getLocalizedFindingMessage(rawRec, locale);
        const recText =
          locRec && locRec.trim().length > 0
            ? locRec
            : isRTL
              ? 'يتطلب هذا البند تقييماً يدوياً لتحديد المعالجة المناسبة.'
              : 'Requires manual remediation assessment.';

        const detectedLang = options.pageLanguages?.get(f.pageNumber);
        const langDisplay = detectedLang
          ? detectedLang.toUpperCase()
          : isRTL
            ? 'غير محدد'
            : 'Not detected';

        const ev = report.visualEvidence.find((v) => v.occurrenceId === occCode || v.findingCode === parentCode);
        const evidenceHref = buildEvidenceViewerUrl(f.pageNumber, occCode, ev);

        let visualCellHtml = `<span style="font-size:8.5px;color:#64748b;">${isRTL ? 'لا تتوفر لقطة شاشة لهذا العنصر' : 'No screenshot captured'
          }</span>`;
        if (evidenceHref) {
          const statusNote = ev?.available
            ? isRTL
              ? 'لقطة الشاشة متاحة'
              : 'Screenshot available'
            : isRTL
              ? 'لا تتوفر لقطة شاشة لهذا العنصر'
              : 'No screenshot captured';
          visualCellHtml = `<div style="font-size:8.5px;color:#64748b;margin-bottom:4px;">${statusNote}</div><a class="view-evidence-link" href="${escapeHtml(evidenceHref)}" target="_blank" rel="noopener noreferrer">${isRTL ? 'عرض الدليل' : 'View Evidence'
            }</a>`;
        }

        return `<tr>
          <td>
            <div><strong>${ltrSpan(occCode)}</strong></div>
            ${parentCode !== occCode ? `<div style="font-size:8.5px;color:#64748b;">${isRTL ? 'الأصل:' : 'Parent:'} ${ltrSpan(parentCode)}</div>` : ''}
          </td>
          <td>
            <div><strong>${ltrSpan(wcagId)}</strong> (${ltrSpan(levelLabel)})</div>
            <div style="font-size:8.5px;color:#475569;margin-top:2px;">${escapeHtml(wcagTitle)}</div>
          </td>
          <td>
            <div><span class="severity-badge severity-${f.severity}">${escapeHtml(sevLabel)}</span></div>
            <div style="font-size:8.5px;color:#475569;margin-top:3px;">${escapeHtml(statusLabel)}</div>
          </td>
          <td>
            <div><strong>${escapeHtml(wcagTitle)}</strong></div>
            <div style="margin-top:2px;color:#334155;">${escapeHtml(descText)}</div>
          </td>
          <td>
            <div><a class="url-wrap" href="${escapeHtml(f.pageUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(f.pageUrl)}</a></div>
            <div style="font-size:8.5px;color:#475569;margin-top:2px;">${isRTL ? `الصفحة #${f.pageNumber}` : `Page #${f.pageNumber}`} · ${isRTL ? 'اللغة:' : 'Language:'} ${escapeHtml(langDisplay)}</div>
            <div style="margin-top:2px;">${f.selector ? `<code class="ltr-inline">${escapeHtml(f.selector)}</code>` : `<span style="color:#64748b;">${isRTL ? 'مستوى الصفحة' : 'Page-level'}</span>`}</div>
          </td>
          <td>${escapeHtml(recText)}</td>
          <td>${visualCellHtml}</td>
        </tr>`;
      })
      .join('');

    return `
      <table class="exec-table">
        <thead>
          <tr>
            <th style="width:10%;">${isRTL ? 'المرجع' : 'Reference'}</th>
            <th style="width:12%;">${isRTL ? 'معيار WCAG' : 'WCAG Criterion'}</th>
            <th style="width:10%;">${isRTL ? 'الشدة / الحالة' : 'Severity / Status'}</th>
            <th style="width:19%;">${isRTL ? 'المشكلة والوصف' : 'Issue & Description'}</th>
            <th style="width:20%;">${isRTL ? 'الموقع' : 'Location'}</th>
            <th style="width:16%;">${isRTL ? 'الحل الموصى به' : 'Recommended Solution'}</th>
            <th style="width:13%;">${isRTL ? 'الدليل المرئي' : 'Visual Evidence'}</th>
          </tr>
        </thead>
        <tbody>
          ${rowHtml}
        </tbody>
      </table>`;
  };

  const renderConsolidatedSummaryTable = (): string => {
    if (consolidatedPatterns.length === 0) {
      return `<p style="font-size:11px;color:#475569;">${isRTL
        ? 'لم يتم رصد أنماط مشكلات قابلة للإجراء.'
        : 'No actionable accessibility issue patterns were detected.'
        }</p>`;
    }

    return `
      <div class="methodology-note">
        ${isRTL
        ? '<strong>ملاحظة:</strong> يوضح عمود <em>إجمالي التكرارات</em> عدد العناصر المتأثرة عبر الموقع، بينما يوضح عمود <em>الصفحات المتأثرة</em> عدد الصفحات الفريدة التي ظهر فيها النمط نفسه.'
        : '<strong>Note:</strong> <em>Total Occurrences</em> counts all affected elements across the scan, while <em>Affected Pages</em> counts distinct pages where the issue pattern appears.'
      }
      </div>
      <table class="exec-table">
        <thead>
          <tr>
            <th style="width:9%;">${isRTL ? 'الأولوية' : 'Priority'}</th>
            <th style="width:14%;">${isRTL ? 'معيار WCAG' : 'WCAG Criterion'}</th>
            <th style="width:41%;">${isRTL ? 'مشكلة إمكانية الوصول' : 'Accessibility Issue'}</th>
            <th style="width:14%;">${isRTL ? 'الشدة' : 'Severity'}</th>
            <th style="width:11%;">${isRTL ? 'إجمالي التكرارات' : 'Total Occurrences'}</th>
            <th style="width:11%;">${isRTL ? 'الصفحات المتأثرة' : 'Affected Pages'}</th>
          </tr>
        </thead>
        <tbody>
          ${consolidatedPatterns
        .map((pat) => {
          const title = (pat.wcagId ? getWCAGRuleTitle(pat.wcagId, locale) : null) || pat.ruleId;
          const summary = getLocalizedFindingMessage(pat.diagnostic, locale);
          const sevText =
            pat.status === 'needs_review'
              ? isRTL
                ? 'يتطلب مراجعة'
                : 'Needs Review'
              : localizeSeverity(pat.severity, locale);
          const levelText = pat.level || (isRTL ? 'مراجعة' : 'Review');
          return `<tr>
                <td><strong>#${pat.priority}</strong><div style="font-size:8px;color:#64748b;">${ltrSpan(pat.patternId)}</div></td>
                <td><strong>${ltrSpan(pat.wcagId || pat.ruleId)}</strong> (${ltrSpan(levelText)})</td>
                <td><strong>${escapeHtml(title)}</strong><div style="font-size:9px;color:#475569;margin-top:2px;">${escapeHtml(summary)}</div></td>
                <td><span class="severity-badge severity-${pat.severity}">${escapeHtml(sevText)}</span></td>
                <td><strong>${pat.totalOccurrences}</strong></td>
                <td><strong>${pat.affectedPages}</strong></td>
              </tr>`;
        })
        .join('')}
        </tbody>
      </table>`;
  };

  const renderTechnicalUniquePatterns = (): string => {
    if (consolidatedPatterns.length === 0) {
      return `<p style="font-size:11px;color:#475569;">${isRTL
        ? 'لم يتم رصد أنماط مشكلات قابلة للإجراء.'
        : 'No actionable accessibility issue patterns were detected.'
        }</p>`;
    }

    const patternBlocks = consolidatedPatterns
      .map((pat) => {
        const title = (pat.wcagId ? getWCAGRuleTitle(pat.wcagId, locale) : null) || pat.ruleId;
        const summary = getLocalizedFindingMessage(pat.diagnostic, locale);
        const sevText =
          pat.status === 'needs_review'
            ? isRTL
              ? 'يتطلب مراجعة'
              : 'Needs Review'
            : localizeSeverity(pat.severity, locale);
        const levelText = pat.level || (isRTL ? 'مراجعة' : 'Review');
        const repOcc = displayFindings.find(
          (f) => (f.wcagId || f.ruleId) === (pat.wcagId || pat.ruleId) && f.ruleId === pat.ruleId
        );
        const te = repOcc && 'technicalEvidence' in repOcc ? repOcc.technicalEvidence : null;
        const locRem = te?.remediation
          ? localizePdfRemediation(te.remediation, pat.wcagId, locale)
          : null;
        const recApproach =
          locRem?.recommendedApproach ||
          (pat.wcagId
            ? localizePdfRemediation(
                { explanation: summary, recommendedApproach: 'Review and remediate according to WCAG 2.2.' },
                pat.wcagId,
                locale
              ).recommendedApproach
            : 'Review and remediate according to WCAG 2.2.');
        const exampleCode = te?.remediation?.exampleCode?.code
          ? truncateAtTokenBoundary(te.remediation.exampleCode.code, 260, locale).text
          : null;

        return `
          <div style="border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;margin-bottom:8px;break-inside:avoid;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <div>
                <strong>${ltrSpan(pat.patternId)}</strong> · <strong>${ltrSpan(pat.wcagId || pat.ruleId)}</strong> (${ltrSpan(levelText)}) — <strong>${escapeHtml(title)}</strong>
              </div>
              <div style="white-space:nowrap;">
                <span class="severity-badge severity-${pat.severity}">${escapeHtml(sevText)}</span>
                <span style="font-size:9px;color:#475569;margin-inline-start:6px;">${pat.totalOccurrences} ${isRTL ? 'تكرار' : 'occ'} · ${pat.affectedPages} ${isRTL ? 'صفحة' : 'pages'}</span>
              </div>
            </div>
            <div style="font-size:9.5px;color:#334155;margin-bottom:3px;"><strong>${isRTL ? 'التشخيص:' : 'Technical Explanation:'}</strong> ${escapeHtml(summary)}</div>
            <div style="font-size:9.5px;color:#065f46;"><strong>${isRTL ? 'المعالجة الموصى بها:' : 'Remediation Reference:'}</strong> ${escapeHtml(recApproach)}</div>
            ${exampleCode ? `<pre class="code-block" style="margin-top:4px;">${escapeHtml(exampleCode)}</pre>` : ''}
          </div>`;
      })
      .join('');

    return patternBlocks;
  };

  const renderTechnicalOccurrenceRegister = (): string => {
    if (displayFindings.length === 0) {
      return `<p>${isRTL ? 'لا توجد إخفاقات مرصودة.' : 'No failing or needs-review findings observed.'}</p>`;
    }

    const patternByRuleKey = new Map<string, string>();
    for (const pat of consolidatedPatterns) {
      patternByRuleKey.set(`${pat.wcagId || pat.ruleId}::${pat.ruleId}::${pat.status}`, pat.patternId);
    }

    const rowsHtml = displayFindings
      .map((f) => {
        const displayCode = 'occurrenceId' in f ? f.occurrenceId : f.findingCode;
        const evidenceId = 'visualEvidenceId' in f ? f.visualEvidenceId : f.evidenceIds?.[0] || null;
        const ev =
          report.visualEvidence.find((v) => v.occurrenceId === displayCode) ||
          (evidenceId ? report.visualEvidence.find((v) => v.evidenceId === evidenceId) : undefined);
        const patId =
          patternByRuleKey.get(`${f.wcagId || f.ruleId}::${f.ruleId}::${f.status}`) ||
          f.findingCode ||
          '—';
        const rawMsg = 'diagnostic' in f ? f.diagnostic : f.message;
        const summaryMsg = truncateAtTokenBoundary(getLocalizedFindingMessage(rawMsg, locale), 150, locale).text;
        const evidenceHref = buildEvidenceViewerUrl(f.pageNumber, displayCode, ev);
        const evidenceCell = evidenceHref
          ? `<div style="font-size:8px;color:#64748b;margin-bottom:2px;">${
              ev?.available
                ? isRTL
                  ? 'الدليل متاح'
                  : 'Available'
                : isRTL
                  ? 'لقطة غير متوفرة'
                  : 'No screenshot'
            }</div><a class="view-evidence-link" href="${escapeHtml(evidenceHref)}" target="_blank" rel="noopener noreferrer">${isRTL ? 'عرض الدليل' : 'View Evidence'}</a>`
          : `<span style="font-size:8px;color:#64748b;">${ev?.available ? ltrSpan(ev.evidenceId) : isRTL ? 'غير متاح' : 'Unavailable'}</span>`;

        return `<tr>
          <td>
            <div><strong>${ltrSpan(displayCode)}</strong></div>
            ${evidenceId ? `<div style="font-size:8px;color:#64748b;">${ltrSpan(evidenceId)}</div>` : ''}
          </td>
          <td>
            <div><strong>${ltrSpan(patId)}</strong></div>
            <div style="font-size:8.5px;color:#475569;">${ltrSpan(f.wcagId || f.ruleId)} (${ltrSpan(f.level || '—')})</div>
          </td>
          <td>
            <div><span class="severity-badge severity-${f.severity}">${escapeHtml(localizeSeverity(f.severity, locale))}</span></div>
            <div style="font-size:8px;color:#475569;margin-top:2px;">${escapeHtml(localizeStatus(f.status, locale))}</div>
          </td>
          <td>
            <div style="font-size:8.5px;font-weight:600;">${isRTL ? `صفحة #${f.pageNumber}` : `Page #${f.pageNumber}`}</div>
            <div><a class="url-wrap" href="${escapeHtml(f.pageUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(f.pageUrl)}</a></div>
            ${f.selector ? `<div style="margin-top:2px;"><code class="ltr-inline">${escapeHtml(truncateAtTokenBoundary(f.selector, 90, locale).text)}</code></div>` : ''}
          </td>
          <td style="font-size:8.5px;color:#334155;">${escapeHtml(summaryMsg)}</td>
          <td>${evidenceCell}</td>
        </tr>`;
      })
      .join('');

    return `
      <table class="exec-table">
        <thead>
          <tr>
            <th style="width:11%;">${isRTL ? 'التكرار' : 'Occurrence'}</th>
            <th style="width:12%;">${isRTL ? 'النمط / WCAG' : 'Pattern / WCAG'}</th>
            <th style="width:11%;">${isRTL ? 'الشدة / الحالة' : 'Severity'}</th>
            <th style="width:28%;">${isRTL ? 'الصفحة والمحدد' : 'Page & Selector'}</th>
            <th style="width:25%;">${isRTL ? 'الملخص التقني' : 'Technical Summary'}</th>
            <th style="width:13%;">${isRTL ? 'الدليل' : 'Evidence'}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>`;
  };

  const findingsTableHtml = isExecutive
    ? `
      <div class="section-block">
        <h3>${isRTL ? 'ملخص مشكلات إمكانية الوصول الموحد' : 'Consolidated Accessibility Issues Summary'}</h3>
        <p style="font-size: 11px; color: #4b5563; margin-bottom: 10px;">${escapeHtml(reportContent.keyFindings)}</p>
        ${executiveSummaryGridHtml}
        ${renderConsolidatedSummaryTable()}
      </div>
      <div class="section-block">
        <h3>${isRTL ? `النتائج التفصيلية لإمكانية الوصول (${nonPassFindings.length} تكراراً)` : `Detailed Accessibility Findings (${nonPassFindings.length} Occurrences)`}</h3>
        ${renderExecutiveDetailedTable()}
      </div>`
    : `
      <div class="section-block">
        <h3>${isRTL ? 'نظرة عامة تقنية وتوزيع النتائج' : 'Technical Overview & Findings Distribution'}</h3>
        <p style="font-size: 11px; color: #4b5563; margin-bottom: 10px;">${escapeHtml(reportContent.keyFindings)}</p>
        ${executiveSummaryGridHtml}
      </div>
      <div class="section-block">
        <h3>${isRTL ? `أنماط المشكلات الفريدة ومرجع المعالجة (${consolidatedPatterns.length})` : `Unique Issue Patterns & Remediation Reference (${consolidatedPatterns.length})`}</h3>
        ${renderTechnicalUniquePatterns()}
      </div>
      <div class="section-block">
        <h3>${isRTL ? `سجل التكرارات التقني الكامل (${displayFindings.length} تكراراً)` : `Complete Technical Occurrence Register (${displayFindings.length} Occurrences)`}</h3>
        <p style="font-size: 10px; color: #475569; margin-bottom: 8px;">${isRTL
          ? 'يحتوي كل صف على رابط مباشر لفتح التكرار المحدد في عارض الأدلة التفاعلي مع لقطة الشاشة الكاملة وتفاصيل DOM والأنماط.'
          : 'Each row links directly to the interactive Evidence Viewer for full-resolution screenshots, element highlights, DOM snippets, and computed styles.'
        }</p>
        ${renderTechnicalOccurrenceRegister()}
      </div>`;

  // 4. Visual Evidence Section: Executive embeds thumbnails + links directly inside Detailed Findings Table 2; Technical embeds per card!
  const visualEvidenceHtml = '';

  // 5. Raawi Agent & User Journey Analysis (if available)
  const agentHtml =
    report.agentAnalysis.enabled || report.agentAnalysis.observationCount > 0
      ? `
      <div class="section-block">
        <h3>${isRTL ? 'تحليل وكيل راوي ورحلة المستخدم (مدعوم بالذكاء الاصطناعي)' : 'Raawi Agent & User Journey Analysis (AI-Assisted)'}</h3>
        <p style="font-size:11px;color:#4b5563;margin-bottom:8px;">
          ${isRTL
        ? 'ملاحظات تفاعلية بمساعدة الذكاء الاصطناعي — مفصولة عن درجات الامتثال الآلي لـ WCAG.'
        : 'AI-assisted interaction observations — reported separately and excluded from automated WCAG A/AA/AAA compliance scores.'
      }
        </p>
        ${report.agentAnalysis.findings.length > 0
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
        : `<p style="font-size:12px;color:#4b5563;">${isRTL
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

  const topPriorityPatterns = consolidatedPatterns.slice(0, 3);
  const conclusionHtml = isExecutive
    ? `
    <div class="conclusion-box">
      <h3>${isRTL ? 'الخلاصة والخطوات التالية' : 'Conclusion and Next Steps'}</h3>
      <p>${isRTL
      ? `شمل هذا التقييم الآلي فحص <strong>${report.coverage.pagesEvaluated}</strong> صفحة ضمن الموقع <strong>${ltrSpan(report.hostname || report.seedUrl)}</strong> وفق معيار <strong>WCAG 2.2</strong> (المستوى المستهدف: <strong>Level AA</strong>)، وتم رصد <strong>${consolidatedPatterns.length}</strong> نمطاً فريداً من مشكلات إمكانية الوصول موزعة على <strong>${report.occurrenceCounts?.actionableOccurrences ?? nonPassFindings.length}</strong> تكراراً عبر <strong>${report.coverage.pagesWithFailures}</strong> صفحة متأثرة.`
      : `This automated accessibility assessment evaluated <strong>${report.coverage.pagesEvaluated}</strong> page(s) of <strong>${ltrSpan(report.hostname || report.seedUrl)}</strong> against <strong>WCAG 2.2</strong> (target conformance: <strong>Level AA</strong>), identifying <strong>${consolidatedPatterns.length}</strong> unique issue pattern(s) across <strong>${report.occurrenceCounts?.actionableOccurrences ?? nonPassFindings.length}</strong> occurrence(s) on <strong>${report.coverage.pagesWithFailures}</strong> affected page(s).`
    }</p>
      ${topPriorityPatterns.length > 0
      ? `<p style="margin-top:6px;"><strong>${isRTL ? 'أولويات المعالجة القصوى:' : 'Highest-Priority Remediation Areas:'}</strong></p>
             <ul>
               ${topPriorityPatterns
        .map((p) => {
          const title = (p.wcagId ? getWCAGRuleTitle(p.wcagId, locale) : null) || p.ruleId;
          return `<li>${ltrSpan(p.wcagId || p.ruleId)} — ${escapeHtml(title)} (${p.totalOccurrences} ${isRTL ? 'تكرار' : 'occurrences'}, ${p.affectedPages} ${isRTL ? 'صفحة' : 'pages'})</li>`;
        })
        .join('')}
             </ul>`
      : ''
    }
      <p style="margin-top:6px;"><strong>${isRTL ? 'الخطوات الموصى بها:' : 'Recommended Next Steps:'}</strong> ${isRTL
      ? 'البدء بمعالجة المشكلات ذات الشدة الحرجة والمرتفعة الموضحة في جدول النتائج التفصيلية، ثم التحقق يدوياً من البنود الموسومة بعبارة «يتطلب مراجعة يدوية»، وإعادة الفحص للتحقق من إغلاق العوائق.'
      : 'Address Critical and High severity findings using the Detailed Accessibility Findings table, conduct manual verification for items marked Needs Review, and re-run the assessment to confirm remediation.'
    }</p>
      <p style="margin-top:6px;font-size:9px;color:#475569;"><strong>${isRTL ? 'نطاق التقييم والقيود:' : 'Scope & Disclaimer:'}</strong> ${escapeHtml(isRTL ? report.methodology.disclaimerAr : report.methodology.disclaimerEn)}</p>
    </div>
  `
    : '';

  const findingsBodyHtml = isExecutive
    ? `${findingsTableHtml}${recommendationsHtml}${conclusionHtml}${agentHtml}${appendixHtml}`
    : `${recommendationsHtml}${findingsTableHtml}${visualEvidenceHtml}${agentHtml}${appendixHtml}`;

  const coverRows: string[] = [
    `<div><strong>${isRTL ? 'الموقع الإلكتروني / النطاق:' : 'Website / Domain:'}</strong> ${ltrSpan(report.hostname || report.seedUrl)}</div>`,
  ];
  if (entityName) {
    coverRows.push(`<div><strong>${isRTL ? 'الجهة / المؤسسة:' : 'Organization / Entity:'}</strong> ${escapeHtml(entityName)}</div>`);
  }
  if (propertyName && propertyName !== (report.hostname || report.seedUrl)) {
    coverRows.push(`<div><strong>${isRTL ? 'الأصل الرقمي:' : 'Property:'}</strong> ${escapeHtml(propertyName)}</div>`);
  }
  coverRows.push(
    `<div><strong>${isRTL ? 'تاريخ التقييم:' : 'Assessment Date:'}</strong> ${escapeHtml(scanDate)}</div>`,
    `<div><strong>${isRTL ? 'مرجع الفحص:' : 'Scan Reference:'}</strong> ${ltrSpan(report.scanId)}</div>`,
    `<div><strong>${isRTL ? 'معيار التقييم:' : 'Assessment Standard:'}</strong> WCAG 2.2 · ${isRTL ? 'الهدف: المستوى AA' : 'Conformance Target: Level AA'}</div>`,
    `<div><strong>${isRTL ? 'ملف التقرير:' : 'Report Profile:'}</strong> ${escapeHtml(isExecutive ? (isRTL ? 'تنفيذي' : 'Executive') : (isRTL ? 'تقني' : 'Technical'))}</div>`
  );
  const coverInfoHtml = coverRows.join('\n');

  const pageCss = isExecutive
    ? `@page { size: A4 landscape; margin: 14mm 12mm 16mm 12mm; }\n@page :first { size: A4 landscape; margin: 0mm; }`
    : `@page { size: A4; margin: 15mm 14mm 18mm 14mm; }\n@page :first { size: A4; margin: 0mm; }`;

  return {
    logoDataUrl,
    poweredByLogoDataUrl,
    entityLogoDataUrl,
    entityLogoDisplay: entityLogoDataUrl ? 'display: block;' : 'display: none;',
    reportTitle: isExecutive
      ? isRTL
        ? 'تقرير تقييم إمكانية الوصول'
        : 'Accessibility Assessment Report'
      : isRTL
        ? 'تقرير تقييم إمكانية الوصول الموحد'
        : 'Unified Accessibility Assessment Report',
    subtitle: options.isPartialExport
      ? isRTL
        ? 'تصدير جزئي للفحص'
        : 'Partial Scan Export'
      : isExecutive
        ? isRTL
          ? 'التقرير التنفيذي المعتمد للعملاء'
          : 'Executive Accessibility Assessment (Client Edition)'
        : isRTL
          ? 'التقييم التقني الكامل لإمكانية الوصول (الملف التقني)'
          : 'Complete Technical Accessibility Assessment (Profile B)',
    entityName: entityName || propertyName,
    propertyName,
    scanDate,
    entityCode: report.entity?.code || (isRTL ? 'غير مسجل' : 'Unregistered'),
    auditModeLabel: isRTL ? 'منهجية التقييم' : 'Assessment Mode',
    auditModeText,
    pageCss,
    coverInfoHtml,
    entityLabel: isRTL ? 'الجهة' : 'Entity',
    propertyLabel: isRTL ? 'الموقع الإلكتروني' : 'Website / Property',
    scanDateLabel: isRTL ? 'تاريخ الفحص' : 'Scan Date',
    entityCodeLabel: isRTL ? 'رمز الجهة' : 'Entity Code',
    introductionTitle: isRTL ? 'النظرة التنفيذية العامة' : 'Executive Overview',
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
    totalFindingsLabel: isExecutive
      ? isRTL
        ? 'أنماط المشكلات الفريدة'
        : 'Unique Issue Patterns'
      : isRTL
        ? 'مجموعات القواعد القابلة للإجراء'
        : 'Actionable Rule Groups',
    failedRulesLabel: isRTL ? 'تقييمات القواعد الفاشلة' : 'Failed Rule Evaluations',
    needsReviewRulesLabel: isRTL ? 'سجلات التقييم (باستثناء N/A)' : 'Rule Evaluations (excl. N/A)',
    totalPages: String(report.coverage.pagesEvaluated),
    totalFindings: String(isExecutive ? consolidatedPatterns.length : report.counts.actionableFindings),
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
    footerText: isRTL
      ? `تقرير راوي إكس لإمكانية الوصول · ${report.scanId}`
      : `Raawi X Accessibility Report · ${report.scanId}`,
    reportGeneratedBy: isRTL ? 'تم الإنشاء بواسطة محرك التقارير الموحد — راوي إكس' : 'Generated by Raawi X Unified Reporting Engine',
    disclaimerText: isRTL ? report.methodology.disclaimerAr : report.methodology.disclaimerEn,
    locale,
    direction: isRTL ? 'rtl' : 'ltr',
    landscape: isExecutive ? 'true' : 'false',
    pageWidth: isExecutive ? '297mm' : '210mm',
    pageMinHeight: isExecutive ? '210mm' : '297mm',
    payloadBudgetMeta: {
      cropCount: embeddedCropCount,
      cropBytes: embeddedCropBytes,
      fullPagePreviewCount: embeddedPreviewCount,
      fullPagePreviewBytes: embeddedPreviewBytes,
      omittedInlineImages: evidenceBudget.getStats().omittedCount,
    },
  };
}
