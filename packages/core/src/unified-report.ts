/**
 * Canonical Unified Scan Report Model & DGA-18 Severity Utilities
 *
 * Single source of truth shared by Scanner API, Report UI Dashboard,
 * PDF Export, and Excel Export.
 */

import type { TechnicalEvidenceBundle } from './technical-evidence.js';

export interface UnifiedComplianceScores {
  scoreA: number | null;
  scoreAA: number | null;
  scoreAAA: number | null;
  needsReviewRate: number;
  totalRules: number;
  passedRules: number;
  failedRules: number;
  needsReviewRules: number;
  aCounts: { passed: number; failed: number; needsReview: number; total: number };
  aaCounts: { passed: number; failed: number; needsReview: number; total: number };
  aaaCounts: { passed: number; failed: number; needsReview: number; total: number };
}

export type UnifiedSeverity = 'critical' | 'high' | 'moderate' | 'low' | 'info';

export type FindingSeverityInput =
  | 'critical'
  | 'serious'
  | 'high'
  | 'important'
  | 'moderate'
  | 'medium'
  | 'low'
  | 'minor'
  | 'info';

const SEVERITY_ORDER: Record<string, number> = {
  critical: 1,
  serious: 2,
  high: 2,
  important: 2,
  moderate: 3,
  medium: 3,
  low: 4,
  minor: 4,
  info: 5,
};

/**
 * Normalize any severity alias into canonical UnifiedSeverity.
 * Never infers severity from WCAG conformance level (A/AA/AAA).
 */
export function normalizeSeverityLabel(severity?: string | null): UnifiedSeverity {
  if (!severity) return 'low';
  const s = severity.toLowerCase().trim();
  if (s === 'critical') return 'critical';
  if (s === 'serious' || s === 'high' || s === 'important') return 'high';
  if (s === 'moderate' || s === 'medium') return 'moderate';
  if (s === 'low' || s === 'minor') return 'low';
  if (s === 'info') return 'info';
  return 'low';
}

export function getSeverityRank(severity?: string | null): number {
  if (!severity) return 99;
  const s = severity.toLowerCase().trim();
  return SEVERITY_ORDER[s] ?? 99;
}

export interface SortableFinding {
  status?: string | null;
  severity?: string | null;
  level?: string | null; // Never treats A, AA, AAA as severity
  wcagId?: string | null;
  ruleId?: string | null;
  pageNumber?: number | null;
}

export function extractSeverity(finding: SortableFinding): string | undefined {
  if (finding.severity && typeof finding.severity === 'string') {
    const s = finding.severity.toLowerCase().trim();
    if (s in SEVERITY_ORDER) return s;
  }
  if (finding.level && typeof finding.level === 'string') {
    const l = finding.level.toLowerCase().trim();
    if (l in SEVERITY_ORDER) {
      return l;
    }
  }
  return undefined;
}

/**
 * DGA-18: Severity-First Finding Sorting.
 * Non-passing findings precede passing/N/A findings.
 * Strictly orders Critical -> High/Serious -> Moderate/Medium -> Low/Minor -> Info -> Passed.
 * Never infers severity priority from WCAG conformance level (A/AA/AAA).
 */
export function compareFindingsSeverity(a: SortableFinding, b: SortableFinding): number {
  const aIsPass = a.status === 'pass' || a.status === 'working' || a.status === 'na' || a.status === 'not_applicable';
  const bIsPass = b.status === 'pass' || b.status === 'working' || b.status === 'na' || b.status === 'not_applicable';
  if (aIsPass !== bIsPass) return aIsPass ? 1 : -1;

  const aSev = getSeverityRank(extractSeverity(a));
  const bSev = getSeverityRank(extractSeverity(b));
  if (aSev !== bSev) return aSev - bSev;

  const aWcag = a.wcagId || a.ruleId || '';
  const bWcag = b.wcagId || b.ruleId || '';
  const wcagCmp = aWcag.localeCompare(bWcag);
  if (wcagCmp !== 0) return wcagCmp;

  return (a.pageNumber ?? 0) - (b.pageNumber ?? 0);
}

/**
 * Rule-impact-based severity derivation (independent of WCAG conformance level A/AA/AAA).
 */
const CRITICAL_IMPACT_WCAG_IDS = new Set([
  '2.1.1', // Keyboard access
  '2.1.2', // No keyboard trap
  '3.3.8', // Accessible Authentication (Minimum)
  '3.3.9', // Accessible Authentication (Enhanced)
  '4.1.2', // Name, Role, Value
]);

const HIGH_IMPACT_WCAG_IDS = new Set([
  '1.1.1', // Non-text content
  '1.4.3', // Contrast minimum
  '1.4.10', // Reflow
  '2.4.2', // Page titled
  '2.4.7', // Focus visible
  '2.4.11', // Focus not obscured (Minimum)
  '2.4.12', // Focus not obscured (Enhanced)
  '2.4.13', // Focus appearance
  '2.5.7', // Dragging movements
  '2.5.8', // Target size
  '3.1.1', // Language of page
]);

export function deriveRuleSeverity(input: {
  status?: string | null;
  wcagId?: string | null;
  ruleId?: string | null;
  confidence?: string | number | null;
  explicitSeverity?: string | null;
}): UnifiedSeverity {
  if (input.status === 'pass' || input.status === 'na' || input.status === 'working' || input.status === 'not_applicable') {
    return 'info';
  }
  if (input.explicitSeverity) {
    const s = input.explicitSeverity.toLowerCase().trim();
    if (s in SEVERITY_ORDER) return normalizeSeverityLabel(s);
  }
  if (input.status === 'needs_review') {
    if (input.confidence === 'high' || (typeof input.confidence === 'number' && input.confidence >= 0.85)) {
      return 'moderate';
    }
    return 'low';
  }
  const wcag = (input.wcagId || '').trim();
  const isHighConf =
    input.confidence === 'high' || (typeof input.confidence === 'number' && input.confidence >= 0.85);
  const isLowConf =
    input.confidence === 'low' || (typeof input.confidence === 'number' && input.confidence < 0.5);

  if (CRITICAL_IMPACT_WCAG_IDS.has(wcag)) {
    return isLowConf ? 'high' : 'critical';
  }
  if (HIGH_IMPACT_WCAG_IDS.has(wcag)) {
    return isLowConf ? 'moderate' : 'high';
  }
  if (isHighConf) return 'high';
  if (isLowConf) return 'low';
  return 'moderate';
}

export interface UnifiedBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  coordinateSpace?: 'document-css-pixels';
  viewportWidth?: number;
  viewportHeight?: number;
  deviceScaleFactor?: number;
  screenshotWidth?: number;
  screenshotHeight?: number;
}

export const OCCURRENCE_IDENTITY_VERSION = 'occ-v1';

/**
 * Deterministic 32-bit FNV-1a hex digest for collision-resistant browser/Node-safe fingerprints.
 */
export function stableHashHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
}

export function generateTargetFingerprint(input: {
  pageNumber: number;
  ruleId: string;
  selector?: string | null;
  domPath?: string | null;
  domSnippet?: string | null;
  interactionState?: string | null;
}): string {
  const normSel = (input.selector || '').trim().toLowerCase();
  const normDom = (input.domPath || '').trim().toLowerCase();
  const normSnippet = (input.domSnippet || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const state = (input.interactionState || '').trim().toLowerCase();
  return stableHashHex(`${input.pageNumber}::${input.ruleId}::${normSel}::${normDom}::${normSnippet}::${state}`);
}

export function generateOccurrenceId(
  findingCode: string,
  occurrenceIndex: number,
  targetFingerprint: string
): string {
  return `${findingCode}-OCC-${String(occurrenceIndex).padStart(3, '0')}-${targetFingerprint.slice(0, 6)}`;
}

export interface UnifiedFindingOccurrence {
  occurrenceId: string;
  identityVersion: string;
  targetFingerprint: string;
  findingId: string;
  findingCode: string;
  scanId: string;
  pageNumber: number;
  pageUrl: string;
  wcagId: string | null;
  ruleId: string;
  level: 'A' | 'AA' | 'AAA' | 'Heuristic' | 'Review' | null;
  severity: UnifiedSeverity;
  status: 'pass' | 'fail' | 'needs_review' | 'na';
  selector: string | null;
  domPath: string | null;
  elementTag: string | null;
  accessibleName: string | null;
  domSnippet: string | null;
  diagnostic: string;
  howToVerify: string;
  recommendedAction: string;
  boundingBox: UnifiedBoundingBox | null;
  metadata?: Record<string, unknown>;
  evidenceIds: string[];
  isHistoricalFallback?: boolean;
  technicalEvidence?: TechnicalEvidenceBundle | null;
}

export interface UnifiedOccurrenceCounts {
  totalOccurrences: number;
  actionableOccurrences: number;
  failedOccurrences: number;
  needsReviewOccurrences: number;
  passedOccurrences: number;
  bySeverity: UnifiedSeverityBreakdown;
  byWcag: Record<string, { total: number; failed: number; needsReview: number }>;
  byPage: Record<number, { total: number; failed: number; needsReview: number }>;
}

/**
 * Deduplicate accidental duplicate emissions of the exact same (pageNumber, ruleId, targetFingerprint, status, diagnostic)
 * while strictly preserving distinct DOM targets, distinct rules, and distinct interaction states.
 */
export function deduplicateOccurrences(
  items: UnifiedFindingOccurrence[]
): UnifiedFindingOccurrence[] {
  const seen = new Set<string>();
  const result: UnifiedFindingOccurrence[] = [];
  for (const item of items) {
    const stateKey = String(item.metadata?.interactionState ?? '');
    const sig = `${item.pageNumber}::${item.ruleId}::${item.targetFingerprint}::${item.status}::${item.diagnostic}::${stateKey}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    result.push(item);
  }
  return result;
}

export interface UnifiedVisualEvidenceItem {
  evidenceId: string;
  findingId: string;
  findingCode: string;
  occurrenceId?: string;
  source: 'dom' | 'vision' | 'raawi-agent';
  pageNumber: number;
  pageUrl: string;
  wcagId: string | null;
  severity: UnifiedSeverity;
  status: string;
  selector: string | null;
  diagnostic: string;
  screenshotPath: string | null;
  bbox: UnifiedBoundingBox | null;
  available: boolean;
  unavailableReason?: string;
}

export interface UnifiedFindingItem {
  id: string;
  findingCode: string;
  pageNumber: number;
  pageUrl: string;
  ruleId: string;
  wcagId: string | null;
  level: 'A' | 'AA' | 'AAA' | 'Heuristic' | 'Review' | null;
  status: 'pass' | 'fail' | 'needs_review' | 'na';
  severity: UnifiedSeverity;
  confidence: 'high' | 'medium' | 'low';
  message: string;
  selector: string | null;
  domSnippet: string | null;
  howToVerify: string;
  recommendation: string;
  screenshotPath: string | null;
  bbox: UnifiedBoundingBox | null;
  visualEvidenceId: string | null;
}

export interface UnifiedVisionItem {
  id: string;
  findingCode: string;
  pageNumber: number;
  pageUrl: string;
  kind: string;
  detectedText: string | null;
  confidence: string;
  severity: UnifiedSeverity;
  selector: string | null;
  suggestedWcagIds: string[];
  screenshotPath: string | null;
  bbox: UnifiedBoundingBox | null;
  visualEvidenceId: string | null;
}

export interface UnifiedAgentItem {
  id: string;
  findingCode: string;
  pageNumber: number;
  pageUrl: string;
  kind: string;
  source: 'agent' | 'ai_enrichment';
  severity: UnifiedSeverity;
  confidence: number;
  message: string;
  howToVerify: string | null;
  suggestedWcagIds: string[];
  selector: string | null;
  screenshotPath: string | null;
  visualEvidenceId: string | null;
}

export interface UnifiedRecommendationItem {
  id: string;
  priority: number;
  severity: UnifiedSeverity;
  wcagId: string | null;
  ruleId: string;
  titleEn: string;
  titleAr: string;
  actionEn: string;
  actionAr: string;
  affectedOccurrences: number;
  affectedPages: number;
}

export interface ConsolidatedIssuePattern {
  patternId: string;
  priority: number;
  patternKey: string;
  ruleId: string;
  wcagId: string | null;
  level: string | null;
  status: 'fail' | 'needs_review';
  severity: UnifiedSeverity;
  diagnostic: string;
  recommendedAction: string;
  totalOccurrences: number;
  affectedPages: number;
  affectedPageNumbers: number[];
  affectedPageUrls: string[];
  findingIds: string[];
  occurrenceIds: string[];
}

function normalizePatternText(text: string | null | undefined): string {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

export function buildIssuePatternKey(item: {
  ruleId: string;
  wcagId: string | null;
  status: 'fail' | 'needs_review';
  diagnostic: string;
  recommendedAction?: string | null;
}): string {
  return [
    item.ruleId.trim().toLowerCase(),
    (item.wcagId || 'none').trim().toLowerCase(),
    item.status,
    normalizePatternText(item.diagnostic),
    normalizePatternText(item.recommendedAction),
  ].join('::');
}

export function consolidateIssuePatterns(
  occurrences: UnifiedFindingOccurrence[],
  findings: UnifiedFindingItem[] = []
): ConsolidatedIssuePattern[] {
  const actionableOccurrences = occurrences.filter(
    (o) => o.status === 'fail' || o.status === 'needs_review'
  );

  type PatternAcc = {
    patternKey: string;
    ruleId: string;
    wcagId: string | null;
    level: string | null;
    status: 'fail' | 'needs_review';
    severity: UnifiedSeverity;
    diagnostic: string;
    recommendedAction: string;
    totalOccurrences: number;
    pageNumbers: Set<number>;
    pageUrls: Set<string>;
    findingIds: Set<string>;
    occurrenceIds: Set<string>;
  };

  const map = new Map<string, PatternAcc>();

  const addItem = (item: {
    ruleId: string;
    wcagId: string | null;
    level: string | null;
    status: 'fail' | 'needs_review';
    severity: UnifiedSeverity;
    diagnostic: string;
    recommendedAction: string;
    pageNumber: number;
    pageUrl: string;
    findingId: string;
    occurrenceId: string;
  }) => {
    const key = buildIssuePatternKey(item);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        patternKey: key,
        ruleId: item.ruleId,
        wcagId: item.wcagId,
        level: item.level,
        status: item.status,
        severity: item.severity,
        diagnostic: item.diagnostic,
        recommendedAction: item.recommendedAction,
        totalOccurrences: 1,
        pageNumbers: new Set([item.pageNumber]),
        pageUrls: new Set(item.pageUrl ? [item.pageUrl] : []),
        findingIds: new Set([item.findingId]),
        occurrenceIds: new Set([item.occurrenceId]),
      });
    } else {
      existing.totalOccurrences += 1;
      existing.pageNumbers.add(item.pageNumber);
      if (item.pageUrl) existing.pageUrls.add(item.pageUrl);
      existing.findingIds.add(item.findingId);
      existing.occurrenceIds.add(item.occurrenceId);
      if (SEVERITY_ORDER[item.severity] < SEVERITY_ORDER[existing.severity]) {
        existing.severity = item.severity;
      }
    }
  };

  if (actionableOccurrences.length > 0) {
    for (const occ of actionableOccurrences) {
      addItem({
        ruleId: occ.ruleId,
        wcagId: occ.wcagId,
        level: occ.level,
        status: occ.status as 'fail' | 'needs_review',
        severity: occ.severity,
        diagnostic: occ.diagnostic,
        recommendedAction: occ.recommendedAction,
        pageNumber: occ.pageNumber,
        pageUrl: occ.pageUrl,
        findingId: occ.findingId,
        occurrenceId: occ.occurrenceId,
      });
    }
  } else {
    for (const f of findings) {
      if (f.status !== 'fail' && f.status !== 'needs_review') continue;
      addItem({
        ruleId: f.ruleId,
        wcagId: f.wcagId,
        level: f.level,
        status: f.status,
        severity: f.severity,
        diagnostic: f.message,
        recommendedAction: f.recommendation,
        pageNumber: f.pageNumber,
        pageUrl: f.pageUrl,
        findingId: f.id,
        occurrenceId: f.findingCode,
      });
    }
  }

  const sorted = Array.from(map.values()).sort((a, b) => {
    const cmp = compareFindingsSeverity(a, b);
    if (cmp !== 0) return cmp;
    if (b.totalOccurrences !== a.totalOccurrences) {
      return b.totalOccurrences - a.totalOccurrences;
    }
    return b.pageNumbers.size - a.pageNumbers.size;
  });

  return sorted.map((item, idx) => ({
    patternId: `PAT-${String(idx + 1).padStart(3, '0')}`,
    priority: idx + 1,
    patternKey: item.patternKey,
    ruleId: item.ruleId,
    wcagId: item.wcagId,
    level: item.level,
    status: item.status,
    severity: item.severity,
    diagnostic: item.diagnostic,
    recommendedAction: item.recommendedAction,
    totalOccurrences: item.totalOccurrences,
    affectedPages: item.pageNumbers.size,
    affectedPageNumbers: Array.from(item.pageNumbers).sort((x, y) => x - y),
    affectedPageUrls: Array.from(item.pageUrls),
    findingIds: Array.from(item.findingIds),
    occurrenceIds: Array.from(item.occurrenceIds),
  }));
}

export interface UnifiedPageSummary {
  pageNumber: number;
  url: string;
  title: string | null;
  screenshotPath: string | null;
  failedCount: number;
  needsReviewCount: number;
  passedCount: number;
  naCount: number;
  visionCount: number;
  agentIssueCount: number;
  agentStatus: string | null;
}

export interface UnifiedSeverityBreakdown {
  critical: number;
  high: number;
  moderate: number;
  low: number;
  info: number;
  totalNonPass: number;
}

export interface UnifiedCountDefinition {
  key: string;
  labelEn: string;
  labelAr: string;
  definitionEn: string;
  definitionAr: string;
}

export interface UnifiedReportCounts {
  uniqueFindingTypes: number;
  actionableFindings: number;
  ruleEvaluationRecords: number;
  findingOccurrences: number;
  failedRuleInstances: number;
  needsReviewResults: number;
  passedRuleInstances: number;
  naRuleInstances: number;
  aiAgentObservations: number;
  visionObservations: number;
  visualEvidenceCount: number;
  severityBreakdown: UnifiedSeverityBreakdown;
  definitions: UnifiedCountDefinition[];
}

export interface UnifiedMethodology {
  standard: string;
  wcagVersion: string;
  conformanceTarget: string;
  evaluationType: 'automated_assessment';
  technologiesReliedUpon: string[];
  disclaimerEn: string;
  disclaimerAr: string;
  limitationsEn: string[];
  limitationsAr: string[];
}

export interface UnifiedScanReport {
  schemaVersion: '1.0';
  scanId: string;
  scanName: string | null;
  seedUrl: string;
  hostname: string;
  status: string;
  auditMode: 'classic' | 'raawi-agent';
  wcagVersion: string;
  conformanceLevel: string;
  rulesetVersion: string | null;
  scannerVersion: string;
  startedAt: string | null;
  completedAt: string | null;
  entity: {
    id: string;
    code: string;
    nameEn: string;
    nameAr: string | null;
  } | null;
  property: {
    id: string;
    domain: string;
    displayNameEn: string | null;
    displayNameAr: string | null;
  } | null;
  coverage: {
    pagesDiscovered: number;
    pagesEvaluated: number;
    pagesNotEvaluated: number;
    pagesWithFailures: number;
    pagesWithNeedsReview: number;
    pagesPassed: number;
    screenshotCaptureEnabled: boolean;
    authentication: {
      configured: boolean;
      attempted: boolean;
      authenticated: boolean;
      status: string;
      method: string;
      message: string;
    };
  };
  scores: UnifiedComplianceScores;
  counts: UnifiedReportCounts;
  occurrenceCounts: UnifiedOccurrenceCounts;
  findings: UnifiedFindingItem[];
  occurrences: UnifiedFindingOccurrence[];
  visionFindings: UnifiedVisionItem[];
  agentAnalysis: {
    enabled: boolean;
    observationCount: number;
    findings: UnifiedAgentItem[];
    pagesEvaluatedWithAgent: number;
    pagesPassedAgent: number;
    pagesFailedAgent: number;
  };
  visualEvidence: UnifiedVisualEvidenceItem[];
  recommendations: UnifiedRecommendationItem[];
  pages: UnifiedPageSummary[];
  methodology: UnifiedMethodology;
  localization: {
    supportedLocales: ['en', 'ar'];
    technicalEvidencePreserved: true;
  };
}

export const UNIFIED_COUNT_DEFINITIONS: UnifiedCountDefinition[] = [
  {
    key: 'actionableFindings',
    labelEn: 'Actionable Findings',
    labelAr: 'النتائج القابلة للإجراء',
    definitionEn: 'Automated results requiring remediation or verification: Failed rule evaluations plus Needs Review results.',
    definitionAr: 'النتائج الآلية التي تتطلب معالجة أو تحققاً: حالات فشل القواعد مضافاً إليها النتائج التي تحتاج إلى مراجعة.',
  },
  {
    key: 'ruleEvaluationRecords',
    labelEn: 'Rule Evaluation Records (excl. N/A)',
    labelAr: 'سجلات تقييم القواعد (باستثناء غير المنطبق)',
    definitionEn: 'Total evaluated automated rule records (Fail + Needs Review + Pass), excluding Non-Applicable (N/A) checks from scoring denominators.',
    definitionAr: 'إجمالي سجلات تقييم القواعد الآلية (فشل + يحتاج مراجعة + ناجح)، مع استبعاد الفحوصات غير المنطبقة من مقام النتيجة.',
  },
  {
    key: 'uniqueFindingTypes',
    labelEn: 'Unique Finding Types',
    labelAr: 'أنواع النتائج الفريدة',
    definitionEn: 'Distinct (rule/WCAG criterion + status) combinations observed across the scan.',
    definitionAr: 'التركيبات الفريدة من (القاعدة / معيار WCAG + الحالة) المرصودة عبر الفحص.',
  },
  {
    key: 'findingOccurrences',
    labelEn: 'Total Evaluation Records (incl. N/A)',
    labelAr: 'إجمالي سجلات التقييم (شاملاً N/A)',
    definitionEn: 'All automated rule evaluation rows recorded across evaluated pages, including Non-Applicable (N/A) checks.',
    definitionAr: 'جميع سجلات تقييم القواعد الآلية المسجلة عبر الصفحات المقيمة، بما في ذلك الفحوصات غير المنطبقة.',
  },
  {
    key: 'failedRuleInstances',
    labelEn: 'Failed Rule Instances',
    labelAr: 'حالات فشل القواعد',
    definitionEn: 'Automated rule evaluations with status "fail" across evaluated pages.',
    definitionAr: 'تقييمات القواعد الآلية ذات الحالة "فشل" عبر الصفحات المقيمة.',
  },
  {
    key: 'needsReviewResults',
    labelEn: 'Needs Review Results',
    labelAr: 'نتائج تحتاج إلى مراجعة',
    definitionEn: 'Automated checks where DOM/visual context requires human verification (weighted 0.5 in automated score).',
    definitionAr: 'فحوصات آلية يتطلب سياقها تحققاً بشرياً (تُوزن 0.5 في النتيجة الآلية).',
  },
  {
    key: 'naRuleInstances',
    labelEn: 'Non-Applicable Checks (N/A)',
    labelAr: 'الفحوصات غير المنطبقة (N/A)',
    definitionEn: 'Rules whose prerequisites were absent on the page; displayed separately and excluded from A/AA/AAA scoring denominators.',
    definitionAr: 'قواعد لم تتوفر شروطها المسبقة في الصفحة؛ تُعرض بشكل منفصل وتُستبعد من مقام احتساب نتائج A وAA وAAA.',
  },
  {
    key: 'aiAgentObservations',
    labelEn: 'AI Agent Observations',
    labelAr: 'ملاحظات وكيل الذكاء الاصطناعي',
    definitionEn: 'AI-assisted keyboard/interaction observations isolated from automated WCAG A/AA/AAA compliance scores.',
    definitionAr: 'ملاحظات التفاعل ولوحة المفاتيح بمساعدة الذكاء الاصطناعي، مفصولة عن نتائج الامتثال الآلي لـ WCAG.',
  },
];
