/**
 * PDF Export API Endpoint
 * 
 * Generates professional bilingual PDF reports with AI-generated content
 * Uses HTML template + Playwright (falls back to pdf-lib if needed)
 */

import { Router, Request, Response } from 'express';
import { getPrismaClient } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';
import { z } from 'zod';
import { config } from '../config.js';
import { calculateComplianceScores } from '../utils/compliance-scoring.js';
import { ReportContentGenerator, type ScanData } from '../services/report-content-generator.js';
import { PDFTemplateRenderer, type TemplateData } from '../services/pdf-template-renderer.js';
import { loadLogoAsDataUrl, loadPoweredByLogoAsDataUrl, loadEntityLogoAsDataUrl } from '../utils/logo-loader.js';
import { getPDFTranslation } from '../utils/pdf-i18n.js';
import {
  escapeHtml,
  formatAgentConfidenceScore,
  agentSourceLabel,
  formatSuggestedWcagIds,
} from '../utils/agent-report-format.js';
import {
  formatAnalysisAgentPageStatus,
  loadAnalysisAgentPageSummaries,
} from '../utils/analysis-agent-summary.js';
import {
  renderFallbackScanPdf,
  ArabicFallbackPdfUnsupportedError,
} from '../utils/pdf-lib-fallback-report.js';

export function formatContinuationDetails(
  entry: Pick<
    ManualCheckpointHistoryEntry,
    'formPurpose' | 'otpLikeFields' | 'checkpointHeading' | 'verificationCodeLength' | 'message'
  >,
  locale: 'en' | 'ar'
): string {
  const isAr = locale === 'ar';
  return [
    entry.formPurpose ? `${isAr ? 'النموذج' : 'Form'}: ${entry.formPurpose}` : '',
    entry.otpLikeFields ? `${isAr ? 'حقول رمز التحقق' : 'OTP-like fields'}: ${entry.otpLikeFields}` : '',
    entry.checkpointHeading ? `${isAr ? 'العنوان' : 'Heading'}: ${entry.checkpointHeading}` : '',
    entry.verificationCodeLength ? `${isAr ? 'طول الرمز' : 'Code length'}: ${entry.verificationCodeLength}` : '',
    entry.message || '',
  ]
    .filter(Boolean)
    .join(' | ');
}
import type { ManualCheckpointHistoryEntry } from '@raawi-x/core';
import { loadManualCheckpointHistory } from '../utils/manual-checkpoint-history.js';
import { loadAuthScanContext } from '../utils/auth-scan-context.js';
import { buildRaawiExportData } from '../utils/raawi-export-data.js';
import { getWCAGRuleTitle, getWCAGRuleDescription, compareFindingsSeverity, deriveRuleSeverity } from '@raawi-x/core';
import { getFindingLevel } from '../utils/wcag-rule-registry.js';
import { buildUnifiedScanReport, type UnifiedReportSourceScan } from '../services/unified-report-builder.js';
import { buildUnifiedPdfTemplateData } from '../services/unified-pdf-builder.js';
import { getPdfPayloadBudget, getEvidencePriorityRank } from '../services/pdf-payload-budget.js';
import { validateEvidenceImageBuffer } from '../utils/image-evidence-validator.js';
import { resolveScanArtifactFile } from '../utils/artifact-path.js';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const router: Router = Router();

function renderPdfCell(value: string | number | null | undefined): string {
  return escapeHtml(String(value ?? '—')).replace(/\n/g, '<br>');
}

function renderPdfTable(headers: string[], rows: Array<Array<string | number>>, className = ''): string {
  const headerHtml = headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
  const bodyHtml = rows.length
    ? rows
      .map(
        (row) =>
          `<tr>${row
            .map((cell) => `<td>${renderPdfCell(cell)}</td>`)
            .join('')}</tr>`,
      )
      .join('')
    : `<tr><td colspan="${headers.length}">No rows</td></tr>`;

  return `<table class="findings-table ${className}"><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`;
}

import { resolveReportLocale } from '../utils/report-locale.js';

const exportSchema = z.object({
  scanId: z.string(),
  format: z.enum(['pdf']).default('pdf'),
  locale: z.enum(['en', 'ar']).optional(),
  includeScreenshots: z.boolean().default(true),
  profile: z.enum(['executive', 'technical']).default('technical'),
});

/**
 * POST /api/reports/export
 * Generate PDF report for a scan
 */
export class PdfExportError extends Error {
  public readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'PdfExportError';
    this.statusCode = statusCode;
  }
}

export async function exportScanPdfBuffer(params: {
  scanId: string;
  locale?: 'en' | 'ar';
  includeScreenshots?: boolean;
  profile?: 'executive' | 'technical';
  evidenceBaseUrl?: string;
  publicRequestId?: string;
}): Promise<{ buffer: Buffer; filename: string }> {
  const { scanId, locale = 'en', includeScreenshots = true, profile = 'technical', evidenceBaseUrl, publicRequestId } = params;
  let templateRenderer: PDFTemplateRenderer | null = null;

  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      throw new PdfExportError(503, 'Database not available');
    }

    // Get scan with all relations
    const scan = await prisma.scan.findUnique({
      where: { scanId },
      include: {
        entity: {
          select: {
            code: true,
            nameEn: true,
            nameAr: true,
            type: true,
            logoPath: true,
          },
        },
        property: {
          select: {
            domain: true,
            displayNameEn: true,
            displayNameAr: true,
          },
        },
        pages: {
          include: {
            findings: {
              orderBy: [{ level: 'asc' }, { status: 'asc' }, { wcagId: 'asc' }],
              // Include ALL findings, not just failed ones
            },
            visionFindings: true,
            agentFindings: {
              orderBy: { createdAt: 'asc' },
            },
          },
          orderBy: { pageNumber: 'asc' },
        },
        findings: true,
        visionFindings: true,
        agentFindings: {
          orderBy: { createdAt: 'asc' },
        },
        _count: {
          select: {
            pages: true,
            findings: true,
            visionFindings: true,
            agentFindings: true,
          },
        },
      },
    });

    if (!scan) {
      throw new PdfExportError(404, 'Scan not found');
    }

    const hasExportableData =
      scan._count.pages > 0 || scan._count.findings > 0 || scan._count.agentFindings > 0;
    /** DB often stays `queued` until saveReportResults; treat as in-flight until we have artifacts. */
    const inFlight = ['queued', 'running', 'discovering'].includes(scan.status);

    if (inFlight && !hasExportableData) {
      throw new PdfExportError(400, 'Scan is still in progress; wait until it finishes or is stopped to export.');
    }

    const isPartialTerminal = scan.status === 'canceled' || scan.status === 'failed' || scan.status === 'paused';
    if (isPartialTerminal && !hasExportableData) {
      throw new PdfExportError(400, 'No scan results available to export. Complete at least one page or save findings first.');
    }

    const isPartialExport =
      (isPartialTerminal && hasExportableData) || (inFlight && hasExportableData);

    // Calculate compliance scores using canonical getFindingLevel
    const allFindings = await prisma.finding.findMany({
      where: { scanId: scan.id },
      select: {
        ruleId: true,
        level: true,
        status: true,
        confidence: true,
        wcagId: true,
        message: true,
        pageId: true,
      },
    });

    const ruleResults = allFindings.map((f: any) => {
      const resolvedLevel = getFindingLevel(f.wcagId, f.ruleId, f.level);
      return {
        level: resolvedLevel === 'Heuristic' || resolvedLevel === 'Review' ? null : resolvedLevel,
        status: f.status as 'pass' | 'fail' | 'needs_review' | 'na',
      };
    });

    const scores = calculateComplianceScores(ruleResults);

    // Get ALL findings for report sorted by DGA-18 severity-first
    const sortedFindings = [...allFindings].sort((a: any, b: any) =>
      compareFindingsSeverity(
        {
          status: a.status,
          severity: deriveRuleSeverity({ status: a.status, wcagId: a.wcagId, ruleId: a.ruleId, confidence: a.confidence }),
          wcagId: a.wcagId,
          ruleId: a.ruleId,
        },
        {
          status: b.status,
          severity: deriveRuleSeverity({ status: b.status, wcagId: b.wcagId, ruleId: b.ruleId, confidence: b.confidence }),
          wcagId: b.wcagId,
          ruleId: b.ruleId,
        }
      )
    );

    const reportFindings = sortedFindings.map((f: any) => {
      const page = scan.pages.find((p: any) => p.id === f.pageId);
      return {
        wcagId: f.wcagId || 'Unknown',
        level: f.level || 'N/A',
        status: f.status,
        message: f.message || 'No description',
        pageUrl: page?.url || 'N/A',
      };
    });

    // For AI content, use top findings (prioritize failed)
    const topFindings = reportFindings
      .filter((f: any) => f.status === 'fail' || f.status === 'needs_review')
      .slice(0, 10);

    // Prepare data for AI content generation
    const scanData: ScanData = {
      entityName: locale === 'ar' && scan.entity?.nameAr ? scan.entity.nameAr : scan.entity?.nameEn || 'Unknown Entity',
      entityType: (scan.entity?.type as 'government' | 'private') || 'private',
      propertyName: locale === 'ar' && scan.property?.displayNameAr ? scan.property.displayNameAr : scan.property?.displayNameEn || scan.property?.domain || 'Unknown Property',
      scanDate: new Date(scan.completedAt || scan.startedAt).toLocaleDateString(locale === 'ar' ? 'ar-SA' : 'en-US'),
      totalPages: scan._count.pages,
      totalFindings: scan._count.findings,
      scoreA: scores.scoreA,
      scoreAA: scores.scoreAA,
      needsReviewRate: scores.needsReviewRate,
      failedRules: scores.failedRules,
      needsReviewRules: scores.needsReviewRules,
      topFindings,
      locale,
    };

    // Generate AI content
    const contentGenerator = new ReportContentGenerator(scanId);
    const reportContent = await contentGenerator.generateContent(scanData);

    // Load logos
    const logoDataUrl = await loadLogoAsDataUrl();
    const poweredByLogoDataUrl = await loadPoweredByLogoAsDataUrl();
    const entityLogoDataUrl = scan.entity?.logoPath
      ? await loadEntityLogoAsDataUrl(scan.entity.logoPath)
      : undefined;

    // Prepare template data
    const isRTL = locale === 'ar';
    const entityName = scanData.entityName;
    const propertyName = scanData.propertyName;
    const scanDate = scanData.scanDate;
    const entityCode = scan.entity?.code || 'N/A';
    const auditMode = (scan as any).auditMode === 'raawi-agent' ? 'raawi-agent' : 'classic';
    const isRaawiAgentReport = auditMode === 'raawi-agent';
    const auditModeText = getPDFTranslation(auditMode === 'raawi-agent' ? 'auditModeRaawiAgent' : 'auditModeClassic', locale);
    const scanOutputDir = `${config.outputDir}/${scanId}`;
    const manualCheckpointHistory = await loadManualCheckpointHistory(scanOutputDir);
    const authContext = await loadAuthScanContext(scanOutputDir);
    const raawiExportData = isRaawiAgentReport
      ? await buildRaawiExportData({
        locale,
        hostname: scan.hostname || scan.property?.domain || null,
        pages: (scan.pages as Array<{
          id: string;
          pageNumber: number;
          url: string;
          canonicalUrl?: string | null;
          finalUrl?: string | null;
          title?: string | null;
          agentPath?: string | null;
        }>).map((page) => ({
          id: page.id,
          pageNumber: page.pageNumber,
          url: page.url,
          canonicalUrl: page.canonicalUrl,
          finalUrl: page.finalUrl,
          title: page.title,
          agentPath: page.agentPath,
        })),
        ruleFindings: (scan.findings || []) as any[],
        visionFindings: (scan.visionFindings || []) as any[],
        agentFindings: (scan.agentFindings || []) as any[],
      })
      : null;

    const scoreAText = scores.scoreA !== null ? `${scores.scoreA.toFixed(1)}%` : 'N/A';
    const scoreAAText = scores.scoreAA !== null ? `${scores.scoreAA.toFixed(1)}%` : 'N/A';
    const needsReviewRateText = scores.needsReviewRate !== null ? `${scores.needsReviewRate.toFixed(1)}%` : 'N/A';

    // Build findings table rows - include ALL findings, not just top 15
    const findingsRows = reportFindings.map((f: any) => {
      const statusClass = f.status === 'fail' ? 'badge-fail' : f.status === 'needs_review' ? 'badge-review' : 'badge-pass';
      const statusText = locale === 'ar'
        ? (f.status === 'fail' ? 'فشل' : f.status === 'needs_review' ? 'يحتاج مراجعة' : 'نجح')
        : (f.status === 'fail' ? 'Fail' : f.status === 'needs_review' ? 'Needs Review' : 'Pass');

      const localizedTitle = getWCAGRuleTitle(f.wcagId, locale);
      const localizedDescription = getWCAGRuleDescription(f.wcagId, locale);

      const displayTitle = localizedTitle ? `<strong>${escapeHtml(localizedTitle)}</strong><br><span style="font-size: smaller; color: #666;">WCAG ${escapeHtml(f.wcagId)}</span>` : escapeHtml(f.wcagId);
      const displayDescription = localizedDescription ? `${escapeHtml(localizedDescription)}<br><br><span style="font-size: smaller; color: #666;"><em>${escapeHtml(f.message.substring(0, 100))}${f.message.length > 100 ? '...' : ''}</em></span>` : `${escapeHtml(f.message.substring(0, 100))}${f.message.length > 100 ? '...' : ''}`;

      return `
        <tr>
          <td>${displayTitle}</td>
          <td><span class="level-badge">${f.level}</span></td>
          <td><span class="badge ${statusClass}">${statusText}</span></td>
          <td>${displayDescription}</td>
          <td style="font-size: 9px; word-break: break-all;">${f.pageUrl.substring(0, 50)}${f.pageUrl.length > 50 ? '...' : ''}</td>
        </tr>
      `;
    }).join('');

    const pageUrlByPageId = new Map<string, string>();
    for (const p of scan.pages as { id: string; url: string }[]) {
      pageUrlByPageId.set(p.id, p.url);
    }

    const agentList = scan.agentFindings as Array<{
      pageId: string | null;
      kind: string;
      message: string | null;
      confidence: number;
      source: string;
      howToVerify: string | null;
      suggestedWcagIdsJson: unknown;
    }>;

    const parseSuggestedWcag = (raw: unknown): unknown => {
      if (raw == null) return null;
      if (typeof raw === 'string') {
        try {
          return JSON.parse(raw);
        } catch {
          return raw;
        }
      }
      return raw;
    };

    const pagesWithAgentArtifact = (scan.pages as { agentPath?: string | null }[]).filter(
      (p) => !!p.agentPath && String(p.agentPath).trim() !== ''
    ).length;
    const analysisAgentParticipated =
      pagesWithAgentArtifact > 0 || (agentList?.length ?? 0) > 0;

    const analysisAgentTraceSummaries = await loadAnalysisAgentPageSummaries(
      (scan.pages as { pageNumber: number; url: string; agentPath?: string | null; agentFindings?: unknown[] }[]).map(
        (page) => ({
          pageNumber: page.pageNumber,
          pageUrl: page.url,
          agentPath: page.agentPath,
          findingsCount: page.agentFindings?.length ?? 0,
        })
      )
    );

    const analysisAgentTraceRows = analysisAgentTraceSummaries.map((summary) => ({
      pageNumber: summary.pageNumber,
      pageUrl: summary.pageUrl,
      status: summary.status,
      statusLabel:
        locale === 'ar'
          ? summary.status === 'pass'
            ? getPDFTranslation('analysisAgentPassLabel', locale)
            : summary.status === 'fail'
              ? getPDFTranslation('analysisAgentNotPassLabel', locale)
              : getPDFTranslation('analysisAgentNotRunLabel', locale)
          : formatAnalysisAgentPageStatus(summary.status),
      stepCount: summary.stepCount,
      probeAttemptCount: summary.probeAttemptCount,
      probeSuccessCount: summary.probeSuccessCount,
      issueCount: summary.issueCount,
      traceSummary: summary.traceSummary,
    }));

    const analysisAgentTraceSummary = analysisAgentTraceSummaries.reduce(
      (acc, summary) => {
        acc.pagesWithTrace += summary.executed ? 1 : 0;
        acc.passPages += summary.status === 'pass' ? 1 : 0;
        acc.failPages += summary.status === 'fail' ? 1 : 0;
        acc.notRunPages += summary.status === 'not_run' ? 1 : 0;
        acc.totalIssues += summary.issueCount;
        acc.totalSteps += summary.stepCount;
        acc.totalProbeAttempts += summary.probeAttemptCount;
        acc.totalProbeSuccesses += summary.probeSuccessCount;
        return acc;
      },
      {
        pagesWithTrace: 0,
        passPages: 0,
        failPages: 0,
        notRunPages: 0,
        totalIssues: 0,
        totalSteps: 0,
        totalProbeAttempts: 0,
        totalProbeSuccesses: 0,
      }
    );
    const analysisAgentTraceSummaryText =
      analysisAgentTraceSummary.pagesWithTrace > 0
        ? locale === 'ar'
          ? `تم تسجيل تتبّع على ${analysisAgentTraceSummary.pagesWithTrace} صفحة. نجحت ${analysisAgentTraceSummary.passPages} صفحة، ولم تنجح ${analysisAgentTraceSummary.failPages} صفحة، ولم يعمل الوكيل على ${analysisAgentTraceSummary.notRunPages} صفحة.`
          : `Interaction traces recorded on ${analysisAgentTraceSummary.pagesWithTrace} page(s). ${analysisAgentTraceSummary.passPages} pass, ${analysisAgentTraceSummary.failPages} not pass, ${analysisAgentTraceSummary.notRunPages} not run.`
        : '';

    let analysisAgentTableOrEmpty: string;
    let analysisAgentNoRowsPlain: string;
    let analysisAgentTraceTableOrEmpty: string;
    let analysisAgentTraceNoRowsPlain: string;

    if (agentList?.length) {
      analysisAgentNoRowsPlain = '';
      analysisAgentTableOrEmpty = `<table class="findings-table"><thead><tr>
          <th>${escapeHtml(getPDFTranslation('analysisAgentKindHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentSourceHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentConfidenceHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentMessageHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentHowToHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentWcagHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentPageHeader', locale))}</th>
        </tr></thead><tbody>
        ${agentList
          .map((af) => {
            const pageUrl = af.pageId ? pageUrlByPageId.get(af.pageId) || '—' : '—';
            const msg = escapeHtml((af.message || '—').slice(0, 220));
            const how = escapeHtml((af.howToVerify || '—').slice(0, 140));
            const wcagRaw = parseSuggestedWcag(af.suggestedWcagIdsJson);
            const wcag = escapeHtml(formatSuggestedWcagIds(wcagRaw).slice(0, 100));
            return `<tr>
            <td>${escapeHtml(af.kind)}</td>
            <td>${escapeHtml(agentSourceLabel(af.source, locale))}</td>
            <td>${escapeHtml(formatAgentConfidenceScore(af.confidence))}</td>
            <td>${msg}</td>
            <td>${how}</td>
            <td>${wcag}</td>
            <td style="font-size:9px;word-break:break-all;">${escapeHtml(pageUrl.slice(0, 100))}</td>
          </tr>`;
          })
          .join('')}
        </tbody></table>`;
      analysisAgentTraceNoRowsPlain = '';
      analysisAgentTraceTableOrEmpty = `<table class="findings-table"><thead><tr>
          <th>#</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentPageHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentStatusHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentStepsHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentProbesHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentIssuesHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentTraceSummaryHeader', locale))}</th>
        </tr></thead><tbody>
        ${analysisAgentTraceRows
          .map((row) => {
            return `<tr>
            <td>${row.pageNumber}</td>
            <td style="font-size:9px;word-break:break-all;">${escapeHtml(row.pageUrl.slice(0, 100))}</td>
            <td><span class="badge ${row.status === 'fail' ? 'badge-fail' : row.status === 'pass' ? 'badge-pass' : 'badge-not-run'}">${escapeHtml(row.statusLabel)}</span></td>
            <td>${row.stepCount}</td>
            <td>${row.probeAttemptCount} / ${row.probeSuccessCount}</td>
            <td>${row.issueCount}</td>
            <td>${escapeHtml(row.traceSummary)}</td>
          </tr>`;
          })
          .join('')}
        </tbody></table>`;
    } else if (analysisAgentParticipated) {
      const base = getPDFTranslation('analysisAgentRanNoFindings', locale);
      const suffix =
        pagesWithAgentArtifact > 0
          ? locale === 'ar'
            ? ` صفحات تتضمن أثر تفاعل: ${pagesWithAgentArtifact}.`
            : ` Pages with interaction trace: ${pagesWithAgentArtifact}.`
          : '';
      analysisAgentNoRowsPlain = `${base}${suffix}`;
      analysisAgentTableOrEmpty = `<p class="intro-content">${escapeHtml(base)}${escapeHtml(suffix)}</p>`;
      analysisAgentTraceNoRowsPlain = '';
      analysisAgentTraceTableOrEmpty = `<table class="findings-table"><thead><tr>
          <th>#</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentPageHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentStatusHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentStepsHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentProbesHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentIssuesHeader', locale))}</th>
          <th>${escapeHtml(getPDFTranslation('analysisAgentTraceSummaryHeader', locale))}</th>
        </tr></thead><tbody>
        ${analysisAgentTraceRows
          .map((row) => {
            return `<tr>
            <td>${row.pageNumber}</td>
            <td style="font-size:9px;word-break:break-all;">${escapeHtml(row.pageUrl.slice(0, 100))}</td>
            <td><span class="badge ${row.status === 'fail' ? 'badge-fail' : row.status === 'pass' ? 'badge-pass' : 'badge-not-run'}">${escapeHtml(row.statusLabel)}</span></td>
            <td>${row.stepCount}</td>
            <td>${row.probeAttemptCount} / ${row.probeSuccessCount}</td>
            <td>${row.issueCount}</td>
            <td>${escapeHtml(row.traceSummary)}</td>
          </tr>`;
          })
          .join('')}
        </tbody></table>`;
    } else {
      analysisAgentNoRowsPlain = getPDFTranslation('analysisAgentNotIncluded', locale);
      analysisAgentTableOrEmpty = `<p class="intro-content">${escapeHtml(analysisAgentNoRowsPlain)}</p>`;
      analysisAgentTraceNoRowsPlain = getPDFTranslation('analysisAgentTraceEmpty', locale);
      analysisAgentTraceTableOrEmpty = `<p class="intro-content">${escapeHtml(analysisAgentTraceNoRowsPlain)}</p>`;
    }

    const raawiLabels =
      locale === 'ar'
        ? {
          reportTitle: 'تقرير وكيل راوي لإمكانية الوصول',
          keyFindingsTitle: 'نتائج وكيل راوي والأدلة الداعمة',
          modeOverviewTitle: 'ملخص تقييم وكيل راوي',
          modeOverviewIntro:
            'هذا التقرير يعرض نتيجة وكيل راوي أولاً. نتائج DOM/WCAG والرؤية تبقى كأدلة تقنية داعمة وليست النتيجة الأساسية لهذا الوضع.',
          pagesWithTrace: 'صفحات لها تتبّع',
          passPages: 'نجح',
          failPages: 'لم ينجح',
          notRunPages: 'لم يعمل',
          totalIssues: 'مشكلات راوي',
          technicalSummaryTitle: 'درجات WCAG الداعمة',
          technicalStatsTitle: 'إحصائيات تقنية داعمة',
          technicalFindingsTitle: 'أدلة DOM/WCAG الداعمة',
          technicalFindingsIntro:
            'الجدول التالي يوضح نتائج الطبقة التقنية. تُستخدم هذه النتائج لتفسير تقرير راوي وليست بديلاً عن نتيجة التفاعل.',
          agentTitle: 'نتائج وكيل راوي',
          agentIntro:
            'تتبّع تفاعل كل صفحة ونتائج وكيل راوي. يوضح هذا القسم ما الذي حاول الوكيل تنفيذه وما إذا سجل مشكلات.',
          traceTitle: 'تتبّع راوي لكل صفحة',
          traceIntro: 'صف واحد لكل صفحة يوضح حالة التفاعل وعدد الخطوات والاختبارات والمشكلات.',
          findingsLabel: 'نتائج راوي',
          domFindingsLabel: 'نتائج DOM/WCAG',
          continuationTitle: 'سجل الاستكمال اليدوي',
          continuationIntro:
            'يوضح هذا القسم متى توقّف فحص راوي عند نقطة تحقق يدوية ومتى تم استئناف الفحص بعد إدخال رمز التحقق.',
          continuationTime: 'الوقت',
          continuationEvent: 'الحدث',
          continuationPage: 'الصفحة',
          continuationDetails: 'التفاصيل',
          continuationPaused: 'توقّف بانتظار إدخال يدوي',
          continuationResumed: 'تم الاستئناف',
          continuationResumeFailed: 'تعذّر الاستئناف',
          authCoverageTitle: 'تغطية المصادقة',
        }
        : {
          reportTitle: 'Raawi Agent Accessibility Report',
          keyFindingsTitle: 'Raawi Results and Supporting Evidence',
          modeOverviewTitle: 'Raawi Assessment Overview',
          modeOverviewIntro:
            'This report presents the Raawi agent result first. DOM/WCAG and vision observations remain supporting technical evidence, not the primary result for this mode.',
          pagesWithTrace: 'Pages with trace',
          passPages: 'Pass',
          failPages: 'Not pass',
          notRunPages: 'Not run',
          totalIssues: 'Raawi issues',
          technicalSummaryTitle: 'Supporting WCAG Compliance Scores',
          technicalStatsTitle: 'Supporting Technical Statistics',
          technicalFindingsTitle: 'Supporting DOM/WCAG Evidence',
          technicalFindingsIntro:
            'The table below shows technical layer findings. These explain what the DOM/WCAG layer observed and support the Raawi report.',
          agentTitle: 'Raawi Agent Results',
          agentIntro:
            'Per-page interaction trace and Raawi findings for this scan. This section shows what the agent attempted and whether it recorded issues.',
          traceTitle: 'Raawi Per-page Trace',
          traceIntro: 'One row per page showing interaction status, steps, probes, and issues.',
          findingsLabel: 'Raawi findings',
          domFindingsLabel: 'DOM/WCAG findings',
          continuationTitle: 'Manual Continuation Timeline',
          continuationIntro:
            'This section records when the Raawi scan paused at a manual verification checkpoint and when it resumed after operator input.',
          continuationTime: 'Time',
          continuationEvent: 'Event',
          continuationPage: 'Page',
          continuationDetails: 'Details',
          continuationPaused: 'Paused for manual checkpoint',
          continuationResumed: 'Resumed after code entry',
          continuationResumeFailed: 'Resume failed',
          authCoverageTitle: 'Authentication Coverage',
        };

    const getContinuationEventLabel = (event: ManualCheckpointHistoryEntry['event']) => {
      if (event === 'paused') return raawiLabels.continuationPaused;
      if (event === 'resumed') return raawiLabels.continuationResumed;
      return raawiLabels.continuationResumeFailed;
    };

    const authCoverageLabel =
      authContext?.status === 'authenticated'
        ? locale === 'ar'
          ? 'تمت المصادقة'
          : 'Authenticated'
        : authContext?.status === 'configured_but_failed'
          ? locale === 'ar'
            ? 'فشلت المصادقة'
            : 'Auth failed'
          : authContext?.status === 'profile_inactive'
            ? locale === 'ar'
              ? 'ملف المصادقة غير نشط'
              : 'Inactive auth profile'
            : authContext?.status === 'unsupported_profile'
              ? locale === 'ar'
                ? 'ملف مصادقة غير مدعوم'
                : 'Unsupported auth profile'
              : locale === 'ar'
                ? 'بدون مصادقة'
                : 'Unauthenticated';
    const authCoverageText = authContext
      ? [
        `${locale === 'ar' ? 'الحالة' : 'Status'}: ${authCoverageLabel}`,
        authContext.method !== 'none' ? `${locale === 'ar' ? 'الطريقة' : 'Method'}: ${authContext.method}` : '',
        typeof authContext.postLoginSeedPathCount === 'number'
          ? `${locale === 'ar' ? 'مسارات ما بعد الدخول' : 'Post-login seed paths'}: ${authContext.postLoginSeedPathCount}`
          : '',
        authContext.message,
      ]
        .filter(Boolean)
        .join(' | ')
      : locale === 'ar'
        ? 'لا توجد بيانات مصادقة محفوظة لهذا الفحص.'
        : 'No authentication coverage metadata was saved for this scan.';
    const authCoverageSectionHtml = `<div class="section">
      <h2 class="section-title">${escapeHtml(raawiLabels.authCoverageTitle)}</h2>
      <p class="intro-content">${escapeHtml(authCoverageText)}</p>
    </div>`;

    const continuationHistorySummaryText =
      manualCheckpointHistory.length > 0
        ? locale === 'ar'
          ? `تم تسجيل ${manualCheckpointHistory.length} حدث(أحداث) استكمال يدوي خلال هذا الفحص.`
          : `${manualCheckpointHistory.length} manual continuation event(s) were recorded during this scan.`
        : '';

    const continuationHistorySectionHtml =
      manualCheckpointHistory.length > 0
        ? `<div class="section">
          <h2 class="section-title">${escapeHtml(raawiLabels.continuationTitle)}</h2>
          <p class="intro-content">${escapeHtml(raawiLabels.continuationIntro)}</p>
          <div class="intro-content" style="margin-bottom: 12px;">${escapeHtml(continuationHistorySummaryText)}</div>
          <table class="findings-table"><thead><tr>
            <th>${escapeHtml(raawiLabels.continuationTime)}</th>
            <th>${escapeHtml(raawiLabels.continuationEvent)}</th>
            <th>${escapeHtml(raawiLabels.continuationPage)}</th>
            <th>${escapeHtml(raawiLabels.continuationDetails)}</th>
          </tr></thead><tbody>
          ${manualCheckpointHistory
          .map((entry) => {
            const detailParts = [
              entry.formPurpose ? `Form: ${entry.formPurpose}` : '',
              entry.otpLikeFields ? `OTP-like fields: ${entry.otpLikeFields}` : '',
              entry.checkpointHeading ? `Heading: ${entry.checkpointHeading}` : '',
              entry.verificationCodeLength ? `Code length: ${entry.verificationCodeLength}` : '',
              entry.message || '',
            ].filter(Boolean);
            return `<tr>
                <td>${escapeHtml(new Date(entry.timestamp).toLocaleString(locale === 'ar' ? 'ar-SA' : 'en-US'))}</td>
                <td>${escapeHtml(getContinuationEventLabel(entry.event))}</td>
                <td style="font-size:9px;word-break:break-all;">${escapeHtml(entry.pageUrl.slice(0, 100))}</td>
                <td>${escapeHtml(detailParts.join(' | '))}</td>
              </tr>`;
          })
          .join('')}
          </tbody></table>
        </div>`
        : '';

    const modeOverviewHtml = isRaawiAgentReport
      ? `<div class="section">
          <h2 class="section-title">${escapeHtml(raawiLabels.modeOverviewTitle)}</h2>
          <p class="intro-content">${escapeHtml(raawiLabels.modeOverviewIntro)}</p>
          <div class="stats-grid">
            <div class="stat-item"><div class="label">${escapeHtml(raawiLabels.pagesWithTrace)}</div><div class="value">${analysisAgentTraceSummary.pagesWithTrace}</div></div>
            <div class="stat-item"><div class="label">${escapeHtml(raawiLabels.passPages)}</div><div class="value">${analysisAgentTraceSummary.passPages}</div></div>
            <div class="stat-item"><div class="label">${escapeHtml(raawiLabels.failPages)}</div><div class="value">${analysisAgentTraceSummary.failPages}</div></div>
            <div class="stat-item"><div class="label">${escapeHtml(raawiLabels.notRunPages)}</div><div class="value">${analysisAgentTraceSummary.notRunPages}</div></div>
            <div class="stat-item"><div class="label">${escapeHtml(raawiLabels.totalIssues)}</div><div class="value">${analysisAgentTraceSummary.totalIssues}</div></div>
          </div>
        </div>`
      : '';

    const agentSectionHtml = `<div class="section">
      <h2 class="section-title">${escapeHtml(isRaawiAgentReport ? raawiLabels.agentTitle : getPDFTranslation('analysisAgentTitle', locale))}</h2>
      <p class="intro-content" style="margin-bottom: 16px;">${escapeHtml(isRaawiAgentReport ? raawiLabels.agentIntro : getPDFTranslation('analysisAgentIntro', locale))}</p>
      <div class="intro-content" style="margin-bottom: 12px;">${escapeHtml(analysisAgentTraceSummaryText)}</div>
      <h3 class="section-title" style="font-size: 18px; margin-top: 10px;">${escapeHtml(isRaawiAgentReport ? raawiLabels.traceTitle : getPDFTranslation('analysisAgentTraceTitle', locale))}</h3>
      <p class="intro-content" style="margin-bottom: 12px;">${escapeHtml(isRaawiAgentReport ? raawiLabels.traceIntro : getPDFTranslation('analysisAgentTraceIntro', locale))}</p>
      ${analysisAgentTraceTableOrEmpty}
      <div style="height: 16px;"></div>
      ${analysisAgentTableOrEmpty}
    </div>`;

    const wcagFindingsSectionHtml = `<div class="section">
      ${isRaawiAgentReport ? `<p class="intro-content">${escapeHtml(raawiLabels.technicalFindingsIntro)}</p>` : reportContent.keyFindings}
    </div>
    <div class="section">
      <h2 class="section-title">${escapeHtml(isRaawiAgentReport ? raawiLabels.technicalFindingsTitle : getPDFTranslation('topFindingsTitle', locale))}</h2>
      <table class="findings-table">
        <thead>
          <tr>
            <th>${escapeHtml(getPDFTranslation('wcagIdHeader', locale))}</th>
            <th>${escapeHtml(getPDFTranslation('levelHeader', locale))}</th>
            <th>${escapeHtml(getPDFTranslation('statusHeader', locale))}</th>
            <th>${escapeHtml(getPDFTranslation('descriptionHeader', locale))}</th>
            <th>${escapeHtml(getPDFTranslation('pageHeader', locale))}</th>
          </tr>
        </thead>
        <tbody>
          ${findingsRows || '<tr><td colspan="5">No findings</td></tr>'}
        </tbody>
      </table>
    </div>`;

    const raawiFindingsBodyHtml =
      isRaawiAgentReport && raawiExportData
        ? (() => {
          const auditorRows = raawiExportData.auditorFindings.map((finding) => [
            [finding.serviceName, finding.sourceLabel].filter(Boolean).join('\n'),
            [
              finding.issueTitle,
              finding.issueCode,
              finding.wcagIds.length > 0 ? `WCAG: ${finding.wcagIds.join(', ')}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
            finding.resultLabel,
            finding.severity,
            finding.category,
            finding.subcategory,
            finding.pageUrl,
            finding.evidence || finding.selector || finding.howToVerify || '—',
          ]);
          const traceRows = raawiExportData.traceRows.map((trace) => [
            trace.pageNumber,
            trace.pageUrl,
            trace.understanding,
            trace.journeys,
            trace.statusLabel,
            trace.stepCount,
            trace.probesText,
            trace.issueCount,
            trace.summary,
          ]);
          const findingRows = raawiExportData.findingRows.map((finding, index) => [
            index + 1,
            finding.pageUrl,
            finding.kind,
            finding.sourceLabel,
            finding.confidenceLabel,
            finding.message,
          ]);
          const evidenceRows = raawiExportData.supportingEvidenceRows.map((row) => [
            row.pageNumber,
            row.wcagId,
            row.status,
            row.message,
          ]);
          const pagesRows = raawiExportData.pagesRows.map((page) => [
            page.pageNumber,
            page.url,
            page.raawiAgent,
            page.layer1,
            page.layer2,
            page.layer3,
            page.actions,
          ]);

          const auditorSection = `<div class="section">
              <h2 class="section-title">${escapeHtml(locale === 'ar' ? 'نتائج مدقق راوي' : 'Raawi auditor findings')}</h2>
              <p class="intro-content">${escapeHtml(
            locale === 'ar'
              ? 'هذا هو نفس جدول مراجعة راوي المعروض داخل شاشة التقرير.'
              : 'This is the same Raawi review table shown in the report screen.',
          )}</p>
              ${auditorRows.length > 0
              ? renderPdfTable(
                [
                  locale === 'ar' ? 'اسم الخدمة' : 'Service Name',
                  locale === 'ar' ? 'عنوان المشكلة' : 'Issue Title',
                  locale === 'ar' ? 'النتيجة' : 'Result',
                  locale === 'ar' ? 'الخطورة' : 'Severity',
                  locale === 'ar' ? 'الفئة' : 'Category',
                  locale === 'ar' ? 'الفئة الفرعية' : 'Subcategory',
                  locale === 'ar' ? 'رابط الصفحة' : 'Page URL',
                  locale === 'ar' ? 'الدليل' : 'Evidence',
                ],
                auditorRows,
                'wide-table',
              )
              : `<p class="intro-content">${escapeHtml(
                locale === 'ar'
                  ? 'لا توجد نتائج مدقق راوي محفوظة لهذا الفحص.'
                  : 'No Raawi auditor findings were recorded for this scan.',
              )}</p>`
            }
            </div>`;

          const agentSection = `<div class="section">
              <h2 class="section-title">${escapeHtml(locale === 'ar' ? 'نتائج وكيل راوي' : 'Raawi agent results')}</h2>
              <p class="intro-content">${escapeHtml(
            locale === 'ar'
              ? 'يعرض هذا القسم نفس جدولي التتبّع والنتائج الموجودين في شاشة التقرير.'
              : 'This section shows the same trace and findings tables used in the report screen.',
          )}</p>
              <h3 class="section-title sub-section-title">${escapeHtml(locale === 'ar' ? 'تتبّع راوي لكل صفحة' : 'Raawi per-page trace')}</h3>
              ${traceRows.length > 0
              ? renderPdfTable(
                [
                  '#',
                  locale === 'ar' ? 'الصفحة' : 'Page',
                  locale === 'ar' ? 'الفهم' : 'Understanding',
                  locale === 'ar' ? 'المسارات' : 'Journeys',
                  locale === 'ar' ? 'الحالة' : 'Status',
                  locale === 'ar' ? 'الخطوات' : 'Steps',
                  locale === 'ar' ? 'الاختبارات' : 'Probes',
                  locale === 'ar' ? 'المشكلات' : 'Issues',
                  locale === 'ar' ? 'الملخص' : 'Summary',
                ],
                traceRows,
                'wide-table',
              )
              : `<p class="intro-content">${escapeHtml(
                locale === 'ar' ? 'لا يوجد تتبّع تفاعل محفوظ.' : 'No interaction trace was recorded.',
              )}</p>`
            }
              <div style="height: 18px;"></div>
              <h3 class="section-title sub-section-title">${escapeHtml(locale === 'ar' ? 'نتائج راوي' : 'Raawi findings')}</h3>
              ${findingRows.length > 0
              ? renderPdfTable(
                [
                  '#',
                  locale === 'ar' ? 'الصفحة' : 'Page',
                  locale === 'ar' ? 'النوع' : 'Kind',
                  locale === 'ar' ? 'المصدر' : 'Source',
                  locale === 'ar' ? 'الثقة' : 'Confidence',
                  locale === 'ar' ? 'الرسالة' : 'Message',
                ],
                findingRows,
                'wide-table',
              )
              : `<p class="intro-content">${escapeHtml(
                locale === 'ar' ? 'لا توجد نتائج راوي محفوظة.' : 'No Raawi findings were recorded.',
              )}</p>`
            }
            </div>`;

          const supportingSection = `<div class="section">
              <h2 class="section-title">${escapeHtml(locale === 'ar' ? 'أدلة تقنية داعمة' : 'Supporting technical evidence')}</h2>
              <p class="intro-content">${escapeHtml(
            locale === 'ar'
              ? 'نتائج DOM/WCAG التالية تُستخدم كأدلة داعمة لتفسير نتيجة وكيل راوي.'
              : 'The DOM/WCAG results below are kept as supporting evidence for the Raawi agent result.',
          )}</p>
              ${evidenceRows.length > 0
              ? renderPdfTable(
                [
                  locale === 'ar' ? 'الصفحة' : 'Page',
                  locale === 'ar' ? 'معرف WCAG' : 'WCAG ID',
                  locale === 'ar' ? 'الحالة' : 'Status',
                  locale === 'ar' ? 'الرسالة' : 'Message',
                ],
                evidenceRows,
                'wide-table',
              )
              : `<p class="intro-content">${escapeHtml(
                locale === 'ar'
                  ? 'لا توجد نتائج WCAG داعمة محفوظة.'
                  : 'No supporting WCAG findings were recorded.',
              )}</p>`
            }
            </div>`;

          const pagesSection = `<div class="section">
              <h2 class="section-title">${escapeHtml(locale === 'ar' ? 'الصفحات' : 'Pages')}</h2>
              ${pagesRows.length > 0
              ? renderPdfTable(
                [
                  '#',
                  locale === 'ar' ? 'الرابط' : 'URL',
                  locale === 'ar' ? 'وكيل راوي' : 'Raawi Agent',
                  locale === 'ar' ? 'الطبقة 1 (WCAG)' : 'Layer 1 (WCAG)',
                  locale === 'ar' ? 'الطبقة 2 (الرؤية)' : 'Layer 2 (Vision)',
                  locale === 'ar' ? 'الطبقة 3 (الخريطة المساندة)' : 'Layer 3 (Assistive Map)',
                  locale === 'ar' ? 'الإجراءات' : 'Actions',
                ],
                pagesRows,
                'wide-table',
              )
              : `<p class="intro-content">${escapeHtml(
                locale === 'ar' ? 'لا توجد صفحات محفوظة لهذا الفحص.' : 'No pages were recorded for this scan.',
              )}</p>`
            }
            </div>`;

          return `${authCoverageSectionHtml}${auditorSection}${agentSection}${supportingSection}${pagesSection}${continuationHistorySectionHtml}`;
        })()
        : '';

    const findingsBodyHtml = isRaawiAgentReport
      ? raawiFindingsBodyHtml
      : `${authCoverageSectionHtml}${wcagFindingsSectionHtml}${agentSectionHtml}${continuationHistorySectionHtml}`;

    const findingsForFallback = reportFindings.map((f: any) => {
      const statusText =
        locale === 'ar'
          ? f.status === 'fail'
            ? 'فشل'
            : f.status === 'needs_review'
              ? 'يحتاج مراجعة'
              : f.status === 'pass'
                ? 'نجح'
                : 'غير قابل'
          : f.status === 'fail'
            ? 'Fail'
            : f.status === 'needs_review'
              ? 'Needs review'
              : f.status === 'pass'
                ? 'Pass'
                : 'N/A';
      return {
        wcagId: f.wcagId,
        level: f.level,
        statusText,
        message: f.message,
        pageUrl: f.pageUrl,
      };
    });

    const agentRowsForFallback = (agentList || []).map((af) => {
      const pageUrl = af.pageId ? pageUrlByPageId.get(af.pageId) || '—' : '—';
      const wcagRaw = parseSuggestedWcag(af.suggestedWcagIdsJson);
      return {
        kind: af.kind,
        source: agentSourceLabel(af.source, locale),
        confidence: formatAgentConfidenceScore(af.confidence),
        message: af.message || '—',
        howToVerify: af.howToVerify || '—',
        suggestedWcag: formatSuggestedWcagIds(wcagRaw) || '—',
        pageUrl,
      };
    });

    const agentTraceRowsForFallback = analysisAgentTraceRows.map((row) => ({
      pageNumber: row.pageNumber,
      pageUrl: row.pageUrl,
      statusLabel: row.statusLabel,
      stepCount: row.stepCount,
      probeAttemptCount: row.probeAttemptCount,
      probeSuccessCount: row.probeSuccessCount,
      issueCount: row.issueCount,
      traceSummary: row.traceSummary,
    }));

    const continuationRowsForFallback = manualCheckpointHistory.map((entry) => ({
      timestamp: new Date(entry.timestamp).toLocaleString(locale === 'ar' ? 'ar-SA' : 'en-US'),
      eventLabel: getContinuationEventLabel(entry.event),
      pageUrl: entry.pageUrl,
      details: formatContinuationDetails(entry, locale),
    }));

    const fallbackSubtitle = isPartialExport
      ? inFlight && hasExportableData && !isPartialTerminal
        ? getPDFTranslation('interimExportSubtitle', locale)
        : getPDFTranslation('partialReportSubtitle', locale)
      : undefined;

    const reportTitle = isRaawiAgentReport
      ? raawiLabels.reportTitle
      : getPDFTranslation('reportTitle', locale);
    const analysisAgentTitle = isRaawiAgentReport
      ? raawiLabels.agentTitle
      : getPDFTranslation('analysisAgentTitle', locale);
    const analysisAgentIntro = isRaawiAgentReport
      ? raawiLabels.agentIntro
      : getPDFTranslation('analysisAgentIntro', locale);
    const analysisAgentTraceTitle = isRaawiAgentReport
      ? raawiLabels.traceTitle
      : getPDFTranslation('analysisAgentTraceTitle', locale);
    const analysisAgentTraceIntro = isRaawiAgentReport
      ? raawiLabels.traceIntro
      : getPDFTranslation('analysisAgentTraceIntro', locale);

    const templateData: TemplateData = {
      logoDataUrl,
      poweredByLogoDataUrl,
      entityLogoDataUrl,
      entityLogoDisplay: entityLogoDataUrl ? 'display: block;' : 'display: none;',
      reportTitle,
      subtitle: isPartialExport
        ? inFlight && hasExportableData && !isPartialTerminal
          ? getPDFTranslation('interimExportSubtitle', locale)
          : getPDFTranslation('partialReportSubtitle', locale)
        : getPDFTranslation('subtitle', locale),
      entityName,
      propertyName,
      scanDate,
      entityCode,
      auditModeLabel: getPDFTranslation('auditModeLabel', locale),
      auditModeText,
      entityLabel: getPDFTranslation('entityLabel', locale),
      propertyLabel: getPDFTranslation('propertyLabel', locale),
      scanDateLabel: getPDFTranslation('scanDateLabel', locale),
      entityCodeLabel: getPDFTranslation('entityCodeLabel', locale),
      introductionTitle: getPDFTranslation('introductionTitle', locale),
      introductionContent: reportContent.introduction,
      reportGeneratedOn: getPDFTranslation('reportGeneratedOn', locale),
      generationDate: new Date().toLocaleDateString(locale === 'ar' ? 'ar-SA' : 'en-US'),
      executiveSummaryTitle: isRaawiAgentReport
        ? raawiLabels.technicalSummaryTitle
        : getPDFTranslation('executiveSummaryTitle', locale),
      wcagALabel: getPDFTranslation('wcagALabel', locale),
      wcagAALabel: getPDFTranslation('wcagAALabel', locale),
      needsReviewLabel: getPDFTranslation('needsReviewLabel', locale),
      scoreA: scoreAText,
      scoreAA: scoreAAText,
      needsReviewRate: needsReviewRateText,
      scoreADetail: `${scores.passedRules} ${locale === 'ar' ? 'قاعدة نجحت' : 'rules passed'}`,
      scoreAADetail: `${scores.passedRules} ${locale === 'ar' ? 'قاعدة نجحت' : 'rules passed'}`,
      needsReviewDetail: `${scores.needsReviewRules} ${locale === 'ar' ? 'قاعدة تحتاج مراجعة' : 'rules need review'}`,
      scanStatisticsTitle: isRaawiAgentReport
        ? raawiLabels.technicalStatsTitle
        : getPDFTranslation('scanStatisticsTitle', locale),
      totalPagesLabel: getPDFTranslation('totalPagesLabel', locale),
      totalFindingsLabel: isRaawiAgentReport
        ? raawiLabels.domFindingsLabel
        : getPDFTranslation('totalFindingsLabel', locale),
      failedRulesLabel: getPDFTranslation('failedRulesLabel', locale),
      needsReviewRulesLabel: getPDFTranslation('needsReviewRulesLabel', locale),
      totalPages: scan._count.pages.toString(),
      totalFindings: scan._count.findings.toString(),
      failedRules: scores.failedRules.toString(),
      needsReviewRules: scores.needsReviewRules.toString(),
      keyFindingsTitle: isRaawiAgentReport
        ? raawiLabels.keyFindingsTitle
        : getPDFTranslation('keyFindingsTitle', locale),
      keyFindingsContent: reportContent.keyFindings,
      topFindingsTitle: getPDFTranslation('topFindingsTitle', locale),
      wcagIdHeader: getPDFTranslation('wcagIdHeader', locale),
      levelHeader: getPDFTranslation('levelHeader', locale),
      statusHeader: getPDFTranslation('statusHeader', locale),
      descriptionHeader: getPDFTranslation('descriptionHeader', locale),
      pageHeader: getPDFTranslation('pageHeader', locale),
      findingsRows: findingsRows || '<tr><td colspan="5">No findings</td></tr>',
      analysisAgentFindingsLabel: isRaawiAgentReport
        ? raawiLabels.findingsLabel
        : getPDFTranslation('analysisAgentFindingsLabel', locale),
      totalAnalysisAgentFindings: String(scan._count.agentFindings),
      analysisAgentTitle,
      analysisAgentIntro,
      analysisAgentTraceTitle,
      analysisAgentTraceIntro,
      analysisAgentTraceSummaryText: analysisAgentTraceSummaryText,
      analysisAgentTraceTableOrEmpty,
      analysisAgentTableOrEmpty,
      modeOverviewHtml,
      findingsBodyHtml,
      footerText: getPDFTranslation('footerText', locale),
      reportGeneratedBy: getPDFTranslation('reportGeneratedBy', locale),
      disclaimerText: getPDFTranslation('disclaimerText', locale),
      locale,
      direction: isRTL ? 'rtl' : 'ltr',
      landscape: isRaawiAgentReport ? 'true' : 'false',
      pageWidth: isRaawiAgentReport ? '297mm' : '210mm',
      pageMinHeight: isRaawiAgentReport ? '210mm' : '297mm',
    };

    // Try unified template-based rendering (Single Source of Truth)
    try {
      const scanOutputDir = join(resolve(config.outputDir), scanId);
      const authCtx = await loadAuthScanContext(scanOutputDir).catch(() => null);
      const agentPageSummaries = await loadAnalysisAgentPageSummaries(
        scan.pages.map((p: any) => ({
          pageNumber: p.pageNumber,
          pageUrl: p.url,
          agentPath: p.agentPath,
          findingsCount: p.agentFindings?.length ?? 0,
        }))
      ).catch(() => []);

      const unifiedReport = buildUnifiedScanReport(scan as unknown as UnifiedReportSourceScan, {
        authContext: authCtx,
        agentPageSummaries,
      });

      const screenshotDataUrls = new Map<string, string>();
      const targetCropDataUrls = new Map<string, string>();
      if (includeScreenshots) {
        const pathToPageNum = new Map<string, number>();
        for (const ev of unifiedReport.visualEvidence) {
          if (ev.available && ev.screenshotPath && !pathToPageNum.has(ev.screenshotPath)) {
            pathToPageNum.set(ev.screenshotPath, ev.pageNumber);
          }
        }
        const uniquePaths = new Set(pathToPageNum.keys());
        const sourceBuffers = new Map<string, { buf: Buffer; format: 'png' | 'jpeg'; width: number; height: number }>();
        const { publicReportStorage } = await import('../services/public-report-storage.js');

        for (const relPath of uniquePaths) {
          const pageNum = pathToPageNum.get(relPath) || 1;
          let buf: Buffer | null = null;
          const resolved = resolveScanArtifactFile(config.outputDir, scanId, relPath);
          if (resolved) {
            try {
              buf = await readFile(resolved.resolvedPath);
              // Persist page screenshot to durable PostgreSQL storage so evidence survives container restarts
              await publicReportStorage
                .storePageEvidenceScreenshot({
                  requestId: publicRequestId ?? null,
                  scanId,
                  pageNumber: pageNum,
                  buffer: buf,
                })
                .catch(() => {});
            } catch {
              buf = null;
            }
          }

          if (!buf) {
            try {
              const durable = await publicReportStorage.retrievePageEvidenceScreenshot({
                scanId,
                pageNumber: pageNum,
                requestId: publicRequestId ?? null,
              });
              buf = durable.buffer;
            } catch {
              buf = null;
            }
          }

          if (!buf) continue;
          try {
            const validation = validateEvidenceImageBuffer(buf);
            if (!validation.valid || !validation.format) continue;
            sourceBuffers.set(relPath, {
              buf,
              format: validation.format,
              width: validation.width || 1280,
              height: validation.height || 720,
            });
          } catch {
            // Skip invalid screenshot buffer without failing PDF generation
          }
        }

        const budget = getPdfPayloadBudget(profile);
        const { renderTargetCropThumbnails, renderCompactPagePreviews } = await import(
          '../utils/thumbnail-highlighter.js'
        );
        const eligibleCrops = unifiedReport.visualEvidence
          .filter((ev) => ev.available && ev.screenshotPath && ev.bbox && sourceBuffers.has(ev.screenshotPath))
          .sort(
            (a, b) =>
              getEvidencePriorityRank({ severity: a.severity, status: a.status, pageNumber: a.pageNumber }) -
              getEvidencePriorityRank({ severity: b.severity, status: b.status, pageNumber: b.pageNumber })
          );
        const boundedCrops = eligibleCrops.slice(0, budget.maxCropCount);
        const cropReqs = boundedCrops.map((ev) => {
          const src = sourceBuffers.get(ev.screenshotPath!)!;
          return {
            key: ev.occurrenceId || ev.evidenceId,
            imageBuffer: src.buf,
            format: src.format,
            width: src.width,
            height: src.height,
            bbox: ev.bbox!,
            label: ev.occurrenceId || ev.evidenceId,
          };
        });
        const renderedCrops = await renderTargetCropThumbnails(cropReqs, {
          maxSingleImageBytes: budget.maxSingleImageBytes,
        });
        for (const [k, buf] of renderedCrops.entries()) {
          const isJpeg = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8;
          const mime = isJpeg ? 'image/jpeg' : 'image/png';
          targetCropDataUrls.set(k, `data:${mime};base64,${buf.toString('base64')}`);
        }

        // Only generate compact resized JPEG page previews (never raw multi-MB full-page PNGs)
        // Technical PDF uses locator thumbs; Executive relies on prioritized crops + clickable evidence links
        if (profile === 'technical' && sourceBuffers.size > 0) {
          const previewReqs = Array.from(sourceBuffers.entries()).map(([relPath, src]) => ({
            key: relPath,
            imageBuffer: src.buf,
            format: src.format,
          }));
          const renderedPreviews = await renderCompactPagePreviews(previewReqs, {
            maxSingleImageBytes: budget.maxPagePreviewBytes,
          });
          for (const [relPath, buf] of renderedPreviews.entries()) {
            screenshotDataUrls.set(relPath, `data:image/jpeg;base64,${buf.toString('base64')}`);
          }
        }

        // Release raw full-page PNG buffers immediately before HTML assembly & Chromium PDF render
        sourceBuffers.clear();
      }

      const pageLanguages = new Map<number, string>();
      for (const p of scan.pages as Array<{ pageNumber: number; pageFingerprintJson?: any }>) {
        const lang = p.pageFingerprintJson?.lang || p.pageFingerprintJson?.language;
        if (typeof lang === 'string' && lang.trim()) {
          pageLanguages.set(p.pageNumber, lang.trim());
        }
      }

      const unifiedTemplateData = buildUnifiedPdfTemplateData(unifiedReport, {
        locale,
        profile,
        reportContent,
        logoDataUrl,
        poweredByLogoDataUrl,
        entityLogoDataUrl,
        screenshotDataUrls,
        targetCropDataUrls,
        evidenceBaseUrl,
        pageLanguages,
        includeScreenshots,
        isPartialExport,
        inFlight,
      });

      templateRenderer = new PDFTemplateRenderer(scanId);
      const pdfBuffer = await templateRenderer.renderToPDF(unifiedTemplateData, { profile });
      return {
        buffer: pdfBuffer,
        filename: `raawi-x-report-${scanId}-${locale}.pdf`,
      };
    } catch (templateError) {
      console.error(
        '[PDF-EXPORT] Template rendering failed; using embedded-font text fallback PDF:',
        templateError instanceof Error ? templateError.message : templateError
      );
    }

    try {
      const pdfBytes = await renderFallbackScanPdf({
        locale,
        reportTitle: templateData.reportTitle,
        subtitleLine: fallbackSubtitle,
        entityName: templateData.entityName,
        propertyLabel: templateData.propertyLabel,
        propertyName: templateData.propertyName,
        scanDateLabel: templateData.scanDateLabel,
        scanDate: templateData.scanDate,
        entityCodeLabel: templateData.entityCodeLabel,
        entityCode: templateData.entityCode,
        auditModeLabel: templateData.auditModeLabel,
        auditModeText: templateData.auditModeText,
        reportGeneratedOn: templateData.reportGeneratedOn,
        generationDate: templateData.generationDate,
        introductionTitle: templateData.introductionTitle,
        introductionHtml: templateData.introductionContent,
        executiveSummaryTitle: templateData.executiveSummaryTitle,
        wcagALabel: templateData.wcagALabel,
        scoreA: templateData.scoreA,
        wcagAALabel: templateData.wcagAALabel,
        scoreAA: templateData.scoreAA,
        needsReviewLabel: templateData.needsReviewLabel,
        needsReviewRate: templateData.needsReviewRate,
        scanStatisticsTitle: templateData.scanStatisticsTitle,
        totalPagesLabel: templateData.totalPagesLabel,
        totalPages: scan._count.pages,
        totalFindingsLabel: templateData.totalFindingsLabel,
        totalFindings: scan._count.findings,
        failedRulesLabel: templateData.failedRulesLabel,
        failedRules: scores.failedRules,
        needsReviewRulesLabel: templateData.needsReviewRulesLabel,
        needsReviewRules: scores.needsReviewRules,
        analysisAgentFindingsLabel: templateData.analysisAgentFindingsLabel,
        agentFindingsCount: scan._count.agentFindings,
        disclaimerText: templateData.disclaimerText,
        keyFindingsTitle: templateData.keyFindingsTitle,
        keyFindingsHtml: templateData.keyFindingsContent,
        topFindingsTitle: templateData.topFindingsTitle,
        findings: findingsForFallback,
        analysisAgentTitle: templateData.analysisAgentTitle,
        analysisAgentIntro: templateData.analysisAgentIntro,
        analysisAgentTraceTitle: templateData.analysisAgentTraceTitle,
        analysisAgentTraceSummaryText: templateData.analysisAgentTraceSummaryText,
        analysisAgentTraceEmpty: analysisAgentTraceNoRowsPlain || templateData.analysisAgentTraceSummaryText,
        traceRows: agentTraceRowsForFallback,
        analysisAgentEmpty:
          agentRowsForFallback.length > 0 ? '—' : analysisAgentNoRowsPlain,
        agentRows: agentRowsForFallback,
        authCoverageTitle: raawiLabels.authCoverageTitle,
        authCoverageText,
        manualContinuationTitle: manualCheckpointHistory.length > 0 ? raawiLabels.continuationTitle : '',
        manualContinuationIntro: continuationHistorySummaryText,
        continuationRows: continuationRowsForFallback,
        footerText: templateData.footerText,
        reportGeneratedBy: templateData.reportGeneratedBy,
      });

      return {
        buffer: Buffer.from(pdfBytes),
        filename: `raawi-x-report-${scanId}-${locale}.pdf`,
      };
    } catch (fallbackError) {
      if (fallbackError instanceof ArabicFallbackPdfUnsupportedError) {
        console.error('[PDF-EXPORT] Arabic fallback PDF blocked to prevent visual corruption:', fallbackError.message);
        throw new PdfExportError(
          503,
          locale === 'ar'
            ? 'تعذر إنشاء ملف PDF باللغة العربية عبر المحرك الاحتياطي؛ يتطلب التقرير العربي محرك العرض الأساسي (Chromium).'
            : fallbackError.message
        );
      }
      console.error('[PDF-EXPORT] Fallback PDF generation failed:', fallbackError);
      throw fallbackError;
    }
  } finally {
    // Cleanup
    if (templateRenderer) {
      await templateRenderer.close().catch(console.error);
    }
  }
}

router.post('/export', requireAuth, async (req: Request, res: Response) => {
  try {
    const data = exportSchema.parse(req.body);
    const effectiveLocale = resolveReportLocale(data.locale, req.get('x-dashboard-locale'));
    const { buffer, filename } = await exportScanPdfBuffer({
      ...data,
      locale: effectiveLocale,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request', details: error.errors });
    }
    if (error instanceof PdfExportError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[PDF-EXPORT] Error generating PDF:', error);
    res.status(500).json({ error: 'Failed to generate PDF report' });
  }
});

export default router;
