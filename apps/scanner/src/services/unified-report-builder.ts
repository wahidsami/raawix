import {
  compareFindingsSeverity,
  deriveRuleSeverity,
  getWCAGRuleDescription,
  getWCAGRuleTitle,
  UNIFIED_COUNT_DEFINITIONS,
  type AuthScanContext,
  type ScanRunSummary,
  type UnifiedAgentItem,
  type UnifiedBoundingBox,
  type UnifiedFindingItem,
  type UnifiedPageSummary,
  type UnifiedRecommendationItem,
  type UnifiedScanReport,
  type UnifiedSeverity,
  type UnifiedSeverityBreakdown,
  type UnifiedVisionItem,
  type UnifiedVisualEvidenceItem,
} from '@raawi-x/core';
import {
  calculateComplianceScores,
  complianceScoresFromScanRunSummary,
  type RuleResult,
} from '../utils/compliance-scoring.js';
import { join, resolve } from 'node:path';
import { config } from '../config.js';
import { getFindingLevel } from '../utils/wcag-rule-registry.js';
import { normalizeArtifactRelativePath } from '../utils/artifact-path.js';
import { getPrismaClient } from '../db/client.js';
import { loadAuthScanContext } from '../utils/auth-scan-context.js';
import { loadAnalysisAgentPageSummaries } from '../utils/analysis-agent-summary.js';
import { loadRaawiExecutionPageSummaries } from '../utils/raawi-execution-summary.js';

export interface UnifiedReportSourceScan {
  scanId: string;
  name?: string | null;
  seedUrl: string;
  hostname?: string | null;
  status: string;
  auditMode?: string | null;
  wcagVersion?: string | null;
  conformanceLevel?: string | null;
  rulesetVersion?: string | null;
  startedAt?: Date | string | null;
  completedAt?: Date | string | null;
  scoreA?: number | null;
  scoreAA?: number | null;
  needsReviewRate?: number | null;
  summaryJson?: unknown;
  entity?: {
    id: string;
    code: string;
    nameEn: string;
    nameAr: string | null;
  } | null;
  property?: {
    id: string;
    domain: string;
    displayNameEn: string | null;
    displayNameAr: string | null;
  } | null;
  pages?: Array<{
    id?: string;
    pageNumber: number;
    url: string;
    title?: string | null;
    screenshotPath?: string | null;
    findings?: Array<{
      id: string;
      ruleId: string;
      wcagId?: string | null;
      level?: string | null;
      status: string;
      confidence?: string | null;
      message?: string | null;
      evidenceJson?: unknown;
      evidence?: unknown;
      selector?: string | null;
      howToVerify?: string | null;
    }>;
    visionFindings?: Array<{
      id: string;
      kind: string;
      detectedText?: string | null;
      confidence: string;
      correlatedSelector?: string | null;
      bboxJson?: unknown;
      evidenceJson?: unknown;
      suggestedWcagIdsJson?: unknown;
    }>;
    agentFindings?: Array<{
      id: string;
      kind: string;
      message?: string | null;
      confidence: number;
      evidenceJson?: unknown;
      evidence?: unknown;
      selector?: string | null;
      howToVerify?: string | null;
      suggestedWcagIdsJson?: unknown;
      source?: string | null;
    }>;
  }>;
  _count?: {
    pages?: number;
    findings?: number;
    visionFindings?: number;
    agentFindings?: number;
  };
}

export interface BuildUnifiedReportOptions {
  authContext?: AuthScanContext | null;
  agentPageSummaries?: Array<{ pageNumber: number; status?: string | null; issueCount?: number }> | null;
  scannerVersion?: string;
}

function parseJsonSafe(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function parseBbox(raw: unknown): UnifiedBoundingBox | null {
  const parsed = parseJsonSafe(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const x = Number(obj.x);
  const y = Number(obj.y);
  const width = Number(obj.width);
  const height = Number(obj.height);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

function extractEvidenceDetails(
  evidenceRaw: unknown,
  fallbackScreenshotPath?: string | null
): {
  selector: string | null;
  domSnippet: string | null;
  screenshotPath: string | null;
  bbox: UnifiedBoundingBox | null;
} {
  const parsed = parseJsonSafe(evidenceRaw);
  const items = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];

  let selector: string | null = null;
  let domSnippet: string | null = null;
  let screenshotPath: string | null = fallbackScreenshotPath || null;
  let bbox: UnifiedBoundingBox | null = null;

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (!selector && typeof obj.selector === 'string' && obj.selector.trim()) {
      selector = obj.selector.trim();
    }
    if (!domSnippet && typeof obj.value === 'string' && obj.type !== 'screenshot' && obj.value.trim()) {
      domSnippet = obj.value.trim().slice(0, 300);
    }
    if (obj.type === 'screenshot' && typeof obj.value === 'string' && obj.value.trim()) {
      screenshotPath = obj.value.trim();
    } else if (!screenshotPath && typeof obj.screenshotPath === 'string' && obj.screenshotPath.trim()) {
      screenshotPath = obj.screenshotPath.trim();
    }
    if (!bbox && obj.bbox) {
      bbox = parseBbox(obj.bbox);
    }
  }

  return { selector, domSnippet, screenshotPath, bbox };
}

function parseStringArray(raw: unknown): string[] {
  const parsed = parseJsonSafe(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
}

function toIsoString(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function normalizeConfidence(raw: string | null | undefined): 'high' | 'medium' | 'low' {
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw;
  return 'medium';
}

function normalizeStatus(raw: string | null | undefined): 'pass' | 'fail' | 'needs_review' | 'na' {
  if (raw === 'pass' || raw === 'fail' || raw === 'needs_review' || raw === 'na') return raw;
  return 'na';
}

function mapAuditMode(raw: string | null | undefined): 'classic' | 'raawi-agent' {
  return raw === 'raawi-agent' ? 'raawi-agent' : 'classic';
}

export function buildUnifiedScanReport(
  scan: UnifiedReportSourceScan,
  options: BuildUnifiedReportOptions = {}
): UnifiedScanReport {
  const pages = scan.pages || [];
  const auditMode = mapAuditMode(scan.auditMode);
  const storedSummary = scan.summaryJson as unknown as ScanRunSummary | null;

  const agentSummaryByPage = new Map<number, { status?: string | null; issueCount?: number }>();
  for (const s of options.agentPageSummaries || []) {
    agentSummaryByPage.set(s.pageNumber, s);
  }

  // 1. Transform all Layer 1 findings with canonical level & rule-impact severity
  const ruleResults: RuleResult[] = [];
  const rawFindings: UnifiedFindingItem[] = [];
  const rawVision: UnifiedVisionItem[] = [];
  const rawAgent: UnifiedAgentItem[] = [];
  const visualEvidence: UnifiedVisualEvidenceItem[] = [];
  const pageSummaries: UnifiedPageSummary[] = [];

  let evSeq = 1;
  let wcSeq = 1;
  let viSeq = 1;
  let agSeq = 1;

  for (const page of pages) {
    const pFindings = page.findings || [];
    const pVision = page.visionFindings || [];
    const pAgent = page.agentFindings || [];

    let failedCount = 0;
    let needsReviewCount = 0;
    let passedCount = 0;
    let naCount = 0;

    for (const f of pFindings) {
      const level = getFindingLevel(f.wcagId, f.ruleId, f.level);
      const status = normalizeStatus(f.status);
      const confidence = normalizeConfidence(f.confidence);
      const severity = deriveRuleSeverity({
        status,
        wcagId: f.wcagId,
        ruleId: f.ruleId,
        confidence,
      });

      ruleResults.push({
        level: level === 'Heuristic' || level === 'Review' ? null : level,
        status,
      });

      if (status === 'fail') failedCount++;
      else if (status === 'needs_review') needsReviewCount++;
      else if (status === 'pass') passedCount++;
      else naCount++;

      const ev = extractEvidenceDetails(f.evidenceJson ?? f.evidence, page.screenshotPath);
      const normalizedScreenshotPath = normalizeArtifactRelativePath(ev.screenshotPath, scan.scanId);
      const resolvedSelector = ev.selector || f.selector || null;
      const findingCode = `WC-${String(page.pageNumber).padStart(3, '0')}-${String(wcSeq++).padStart(3, '0')}`;

      let visualEvidenceId: string | null = null;
      if (status === 'fail' || status === 'needs_review') {
        visualEvidenceId = `EV-${String(evSeq++).padStart(4, '0')}`;
        visualEvidence.push({
          evidenceId: visualEvidenceId,
          findingId: f.id,
          findingCode,
          source: 'dom',
          pageNumber: page.pageNumber,
          pageUrl: page.url,
          wcagId: f.wcagId || null,
          severity,
          status,
          selector: resolvedSelector,
          diagnostic: f.message || f.howToVerify || f.ruleId,
          screenshotPath: normalizedScreenshotPath,
          bbox: ev.bbox,
          available: Boolean(normalizedScreenshotPath),
          unavailableReason: normalizedScreenshotPath
            ? undefined
            : 'Screenshot capture was disabled or unavailable for this page.',
        });
      }

      const defaultRecommendation =
        (f.wcagId ? getWCAGRuleDescription(f.wcagId, 'en') : null) ||
        f.howToVerify ||
        'Review and remediate according to WCAG 2.2 success criteria.';

      rawFindings.push({
        id: f.id,
        findingCode,
        pageNumber: page.pageNumber,
        pageUrl: page.url,
        ruleId: f.ruleId,
        wcagId: f.wcagId || null,
        level,
        status,
        severity,
        confidence,
        message: f.message || f.howToVerify || f.ruleId,
        selector: resolvedSelector,
        domSnippet: ev.domSnippet,
        howToVerify: f.howToVerify || '',
        recommendation: defaultRecommendation,
        screenshotPath: normalizedScreenshotPath,
        bbox: ev.bbox,
        visualEvidenceId,
      });
    }

    for (const vf of pVision) {
      const ev = extractEvidenceDetails(vf.evidenceJson, page.screenshotPath);
      const normalizedScreenshotPath = normalizeArtifactRelativePath(ev.screenshotPath, scan.scanId);
      const bbox = parseBbox(vf.bboxJson) || ev.bbox;
      const severity = deriveRuleSeverity({
        status: 'fail',
        confidence: vf.confidence,
      });
      const findingCode = `VI-${String(page.pageNumber).padStart(3, '0')}-${String(viSeq++).padStart(3, '0')}`;
      const visualEvidenceId = `EV-${String(evSeq++).padStart(4, '0')}`;
      const suggestedWcagIds = parseStringArray(vf.suggestedWcagIdsJson);

      visualEvidence.push({
        evidenceId: visualEvidenceId,
        findingId: vf.id,
        findingCode,
        source: 'vision',
        pageNumber: page.pageNumber,
        pageUrl: page.url,
        wcagId: suggestedWcagIds[0] || null,
        severity,
        status: 'fail',
        selector: vf.correlatedSelector || ev.selector,
        diagnostic: vf.detectedText || vf.kind,
        screenshotPath: normalizedScreenshotPath,
        bbox,
        available: Boolean(normalizedScreenshotPath),
        unavailableReason: normalizedScreenshotPath
          ? undefined
          : 'Screenshot capture was disabled or unavailable for this page.',
      });

      rawVision.push({
        id: vf.id,
        findingCode,
        pageNumber: page.pageNumber,
        pageUrl: page.url,
        kind: vf.kind,
        detectedText: vf.detectedText || null,
        confidence: vf.confidence,
        severity,
        selector: vf.correlatedSelector || ev.selector,
        suggestedWcagIds,
        screenshotPath: normalizedScreenshotPath,
        bbox,
        visualEvidenceId,
      });
    }

    for (const af of pAgent) {
      const ev = extractEvidenceDetails(af.evidenceJson, page.screenshotPath);
      const normalizedScreenshotPath = normalizeArtifactRelativePath(ev.screenshotPath, scan.scanId);
      const severity = deriveRuleSeverity({
        status: 'fail',
        confidence: af.confidence,
      });
      const findingCode = `RA-${String(page.pageNumber).padStart(3, '0')}-${String(agSeq++).padStart(3, '0')}`;
      const suggestedWcagIds = parseStringArray(af.suggestedWcagIdsJson);

      rawAgent.push({
        id: af.id,
        findingCode,
        pageNumber: page.pageNumber,
        pageUrl: page.url,
        kind: af.kind,
        source: af.source === 'ai_enrichment' ? 'ai_enrichment' : 'agent',
        severity,
        confidence: af.confidence,
        message: af.message || af.kind,
        howToVerify: af.howToVerify || null,
        suggestedWcagIds,
        selector: ev.selector,
        screenshotPath: normalizedScreenshotPath,
        visualEvidenceId: null,
      });
    }

    const agSummary = agentSummaryByPage.get(page.pageNumber);
    pageSummaries.push({
      pageNumber: page.pageNumber,
      url: page.url,
      title: page.title || null,
      screenshotPath: normalizeArtifactRelativePath(page.screenshotPath, scan.scanId),
      failedCount,
      needsReviewCount,
      passedCount,
      naCount,
      visionCount: pVision.length,
      agentIssueCount: agSummary?.issueCount ?? pAgent.length,
      agentStatus: agSummary?.status ?? null,
    });
  }

  // 2. DGA-18 Severity-First Sorting across all findings & visual evidence
  const findings = [...rawFindings].sort(compareFindingsSeverity);
  const visionFindings = [...rawVision].sort((a, b) =>
    compareFindingsSeverity(
      { status: 'fail', severity: a.severity, wcagId: a.suggestedWcagIds[0], pageNumber: a.pageNumber },
      { status: 'fail', severity: b.severity, wcagId: b.suggestedWcagIds[0], pageNumber: b.pageNumber }
    )
  );
  const agentFindings = [...rawAgent].sort((a, b) =>
    compareFindingsSeverity(
      { status: 'fail', severity: a.severity, wcagId: a.suggestedWcagIds[0], pageNumber: a.pageNumber },
      { status: 'fail', severity: b.severity, wcagId: b.suggestedWcagIds[0], pageNumber: b.pageNumber }
    )
  );
  visualEvidence.sort(compareFindingsSeverity);

  // 3. Authoritative Compliance Scores (A, AA, AAA independent; N/A excluded; Agent isolated)
  let scores = calculateComplianceScores(ruleResults);
  if (ruleResults.length === 0 && storedSummary?.byLevel?.A && storedSummary?.byLevel?.AA) {
    scores = complianceScoresFromScanRunSummary(storedSummary);
  }
  if (ruleResults.length === 0) {
    if (scan.scoreA != null) scores.scoreA = scan.scoreA;
    if (scan.scoreAA != null) scores.scoreAA = scan.scoreAA;
    if (scan.needsReviewRate != null) scores.needsReviewRate = scan.needsReviewRate;
  }

  // 4. Reconciled Finding Counts & Severity Breakdown
  const uniqueTypeKeys = new Set<string>();
  const severityBreakdown: UnifiedSeverityBreakdown = {
    critical: 0,
    high: 0,
    moderate: 0,
    low: 0,
    info: 0,
    totalNonPass: 0,
  };

  let failedRuleInstances = 0;
  let needsReviewResults = 0;
  let passedRuleInstances = 0;
  let naRuleInstances = 0;

  for (const f of findings) {
    uniqueTypeKeys.add(`${f.ruleId || f.wcagId || 'unknown'}::${f.status}`);
    if (f.status === 'fail') {
      failedRuleInstances++;
      severityBreakdown[f.severity]++;
      severityBreakdown.totalNonPass++;
    } else if (f.status === 'needs_review') {
      needsReviewResults++;
      severityBreakdown[f.severity]++;
      severityBreakdown.totalNonPass++;
    } else if (f.status === 'pass') {
      passedRuleInstances++;
    } else {
      naRuleInstances++;
    }
  }

  // 5. Prioritized Recommendations grouped by WCAG/Rule
  const recMap = new Map<
    string,
    {
      severity: UnifiedSeverity;
      wcagId: string | null;
      ruleId: string;
      sampleMessage: string;
      sampleHowToVerify: string;
      occurrences: number;
      pages: Set<number>;
    }
  >();

  for (const f of findings) {
    if (f.status !== 'fail' && f.status !== 'needs_review') continue;
    const key = f.wcagId || f.ruleId;
    const existing = recMap.get(key);
    if (!existing) {
      recMap.set(key, {
        severity: f.severity,
        wcagId: f.wcagId,
        ruleId: f.ruleId,
        sampleMessage: f.message,
        sampleHowToVerify: f.howToVerify,
        occurrences: 1,
        pages: new Set([f.pageNumber]),
      });
    } else {
      existing.occurrences++;
      existing.pages.add(f.pageNumber);
      if (
        compareFindingsSeverity(
          { status: 'fail', severity: f.severity },
          { status: 'fail', severity: existing.severity }
        ) < 0
      ) {
        existing.severity = f.severity;
      }
    }
  }

  const recommendations: UnifiedRecommendationItem[] = Array.from(recMap.entries())
    .sort(([, a], [, b]) =>
      compareFindingsSeverity(
        { status: 'fail', severity: a.severity, wcagId: a.wcagId, ruleId: a.ruleId },
        { status: 'fail', severity: b.severity, wcagId: b.wcagId, ruleId: b.ruleId }
      )
    )
    .map(([key, item], idx) => {
      const titleEn = (item.wcagId ? getWCAGRuleTitle(item.wcagId, 'en') : null) || item.ruleId;
      const titleAr = (item.wcagId ? getWCAGRuleTitle(item.wcagId, 'ar') : null) || item.ruleId;
      const actionEn =
        (item.wcagId ? getWCAGRuleDescription(item.wcagId, 'en') : null) ||
        item.sampleHowToVerify ||
        item.sampleMessage;
      const actionAr =
        (item.wcagId ? getWCAGRuleDescription(item.wcagId, 'ar') : null) ||
        'راجع المعيار وطبق التصحيح المطلوب وتحقق من إمكانية الوصول عبر لوحة المفاتيح وقارئ الشاشة.';

      return {
        id: `REC-${String(idx + 1).padStart(3, '0')}`,
        priority: idx + 1,
        severity: item.severity,
        wcagId: item.wcagId,
        ruleId: item.ruleId || key,
        titleEn,
        titleAr,
        actionEn,
        actionAr,
        affectedOccurrences: item.occurrences,
        affectedPages: item.pages.size,
      };
    });

  // 6. Coverage & Agent summary
  const pagesEvaluated = Math.max(
    pages.length,
    storedSummary && typeof storedSummary.totalPages === 'number' ? storedSummary.totalPages : 0
  );
  const pagesWithFailures = pageSummaries.filter((p) => p.failedCount > 0).length;
  const pagesWithNeedsReview = pageSummaries.filter((p) => p.failedCount === 0 && p.needsReviewCount > 0).length;
  const pagesPassed = pageSummaries.filter((p) => p.failedCount === 0 && p.needsReviewCount === 0).length;
  const screenshotCaptureEnabled = pageSummaries.some((p) => Boolean(p.screenshotPath));

  const pagesEvaluatedWithAgent = (options.agentPageSummaries || []).length || pages.filter((p) => (p.agentFindings || []).length > 0).length;
  const pagesPassedAgent = (options.agentPageSummaries || []).filter((p) => p.status === 'pass').length;
  const pagesFailedAgent = (options.agentPageSummaries || []).filter((p) => p.status === 'fail').length;

  let hostname = scan.hostname || '';
  if (!hostname && scan.seedUrl) {
    try {
      hostname = new URL(scan.seedUrl).hostname;
    } catch {
      hostname = scan.seedUrl;
    }
  }

  const authCtx = options.authContext;

  return {
    schemaVersion: '1.0',
    scanId: scan.scanId,
    scanName: scan.name || null,
    seedUrl: scan.seedUrl,
    hostname,
    status: scan.status,
    auditMode,
    wcagVersion: scan.wcagVersion || '2.2',
    conformanceLevel: scan.conformanceLevel || 'AA',
    rulesetVersion: scan.rulesetVersion || null,
    scannerVersion: options.scannerVersion || 'Raawi X Scanner 1.0',
    startedAt: toIsoString(scan.startedAt),
    completedAt: toIsoString(scan.completedAt),
    entity: scan.entity || null,
    property: scan.property || null,
    coverage: {
      pagesDiscovered: pagesEvaluated,
      pagesEvaluated,
      pagesNotEvaluated: 0,
      pagesWithFailures,
      pagesWithNeedsReview,
      pagesPassed,
      screenshotCaptureEnabled,
      authentication: {
        configured: Boolean(authCtx?.configured),
        attempted: Boolean(authCtx?.attempted),
        authenticated: Boolean(authCtx?.authenticated),
        status: authCtx?.status || 'unauthenticated',
        method: authCtx?.method || 'none',
        message: authCtx?.message || 'Unauthenticated public crawl',
      },
    },
    scores,
    counts: {
      uniqueFindingTypes: uniqueTypeKeys.size,
      actionableFindings: failedRuleInstances + needsReviewResults,
      ruleEvaluationRecords: failedRuleInstances + needsReviewResults + passedRuleInstances,
      findingOccurrences: findings.length,
      failedRuleInstances,
      needsReviewResults,
      passedRuleInstances,
      naRuleInstances,
      aiAgentObservations: agentFindings.length,
      visionObservations: visionFindings.length,
      visualEvidenceCount: visualEvidence.filter((v) => v.available).length,
      severityBreakdown,
      definitions: UNIFIED_COUNT_DEFINITIONS,
    },
    findings,
    visionFindings,
    agentAnalysis: {
      enabled: auditMode === 'raawi-agent' || agentFindings.length > 0 || pagesEvaluatedWithAgent > 0,
      observationCount: agentFindings.length,
      findings: agentFindings,
      pagesEvaluatedWithAgent,
      pagesPassedAgent,
      pagesFailedAgent,
    },
    visualEvidence,
    recommendations,
    pages: pageSummaries,
    methodology: {
      standard: 'W3C WCAG-EM 2.0 & WCAG 2.2',
      wcagVersion: scan.wcagVersion || '2.2',
      conformanceTarget: scan.conformanceLevel || 'AA',
      evaluationType: 'automated_assessment',
      technologiesReliedUpon: ['HTML5', 'CSS3', 'WAI-ARIA', 'JavaScript'],
      disclaimerEn:
        'Automated accessibility assessment results identify observable WCAG failures and areas needing review. Automated scanning alone does not constitute formal WCAG conformance certification without human expert verification.',
      disclaimerAr:
        'تُظهر نتائج التقييم الآلي لإمكانية الوصول الإخفاقات القابلة للرصد والمواضع التي تتطلب مراجعة. لا يُعد الفحص الآلي وحده شهادة امتثال رسمية لـ WCAG دون تحقق خبير بشري.',
      limitationsEn: [
        'Automated DOM and computed-style rules evaluate deterministic WCAG criteria; contextual criteria marked "Needs Review" require human inspection.',
        'AI-assisted Raawi Agent and Vision observations are reported separately and are not included in automated WCAG A/AA/AAA compliance scores.',
        'Dynamic states behind multi-factor authentication or unvisited user flows are outside automated crawl coverage unless authenticated.',
      ],
      limitationsAr: [
        'تقوم قواعد DOM والأنماط المحسوبة بتقييم معايير WCAG الحتمية؛ وتتطلب المعايير السياقية المصنفة "يحتاج مراجعة" فحصاً بشرياً.',
        'تُعرض ملاحظات وكيل راوي والرؤية الحاسوبية المدعومة بالذكاء الاصطناعي بشكل منفصل ولا تُحتسب ضمن نتائج الامتثال الآلي لـ WCAG.',
        'الحالات الديناميكية المحمية بمصادقة متعددة العوامل أو المسارات غير المزارة تقع خارج نطاق الزحف الآلي ما لم يتم توثيق الجلسة.',
      ],
    },
    localization: {
      supportedLocales: ['en', 'ar'],
      technicalEvidencePreserved: true,
    },
  };
}

/**
 * Load a scan from Prisma and build its canonical UnifiedScanReport.
 */
export async function loadUnifiedScanReport(scanId: string): Promise<UnifiedScanReport | null> {
  const prisma = await getPrismaClient();
  if (!prisma) return null;

  const scan = await prisma.scan.findUnique({
    where: { scanId },
    include: {
      entity: {
        select: {
          id: true,
          code: true,
          nameEn: true,
          nameAr: true,
        },
      },
      property: {
        select: {
          id: true,
          domain: true,
          displayNameEn: true,
          displayNameAr: true,
        },
      },
      pages: {
        include: {
          findings: true,
          visionFindings: true,
          agentFindings: true,
        },
        orderBy: { pageNumber: 'asc' },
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

  if (!scan) return null;

  const scanOutputDir = join(resolve(config.outputDir), scanId);
  const pageRefs = scan.pages.map((p: { pageNumber: number; url: string }) => ({
    pageNumber: p.pageNumber,
    pageUrl: p.url,
  }));
  const analysisInputs = scan.pages.map(
    (p: { pageNumber: number; url: string; agentPath?: string | null; agentFindings?: unknown[] }) => ({
      pageNumber: p.pageNumber,
      pageUrl: p.url,
      agentPath: p.agentPath,
      findingsCount: p.agentFindings?.length ?? 0,
    })
  );

  const [authContext, analysisSummaries, raawiSummaries] = await Promise.all([
    loadAuthScanContext(scanOutputDir).catch(() => null),
    loadAnalysisAgentPageSummaries(analysisInputs).catch(() => []),
    loadRaawiExecutionPageSummaries({ outputDir: config.outputDir, scanId, pages: pageRefs }).catch(() => []),
  ]);

  const agentPageSummaries = raawiSummaries.length > 0 ? raawiSummaries : analysisSummaries;

  return buildUnifiedScanReport(scan as unknown as UnifiedReportSourceScan, {
    authContext,
    agentPageSummaries,
  });
}
