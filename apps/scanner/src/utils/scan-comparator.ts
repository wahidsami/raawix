import type { NormalizedIssue } from './normalized-issue.js';
import type { ComplianceScores } from './compliance-scoring.js';
import { getPrismaClient } from '../db/client.js';
import { createHash } from 'node:crypto';

export type FindingComparisonStatus = 'NEW' | 'RESOLVED' | 'PERSISTENT' | 'REAPPEARED' | 'CHANGED';

export interface ComparedFindingSide {
  severity: string;
  level?: string;
  status: string;
  confidence?: string;
  message?: string;
  howToVerify?: string;
  evidence?: unknown[];
  screenshotUrl?: string;
  pageNumber?: number;
}

export interface ComparedFinding {
  fingerprint: string;
  status: FindingComparisonStatus;
  wcagId?: string;
  ruleId?: string;
  level?: string;
  category?: 'rule' | 'vision';
  title: string;
  pageUrl: string;
  selector?: string;
  baseFinding?: ComparedFindingSide;
  targetFinding?: ComparedFindingSide;
}

export interface ScanComparisonMetadata {
  scanId: string;
  name?: string | null;
  hostname: string;
  entityId?: string | null;
  propertyId?: string | null;
  status: string;
  auditMode?: string | null;
  startedAt: string;
  completedAt?: string | null;
  scoreA: number | null;
  scoreAA: number | null;
  scoreAAA: number | null;
  pagesCount: number;
  maxPages?: number;
  maxDepth?: number;
  rulesetVersion?: string | null;
  wcagVersion?: string | null;
}

export interface ScanComparisonCompatibility {
  isComparable: boolean;
  sameWebsite: boolean;
  sameEntity: boolean;
  statusValid: boolean;
  baseCoverageCount: number;
  targetCoverageCount: number;
  coverageRatio: number | null;
  auditModeMatch: boolean;
  ruleVersionMatch: boolean;
  warnings: string[];
}

export interface ScanComparisonSummary {
  baseScanId: string;
  targetScanId: string;
  totalBaseFindings: number;
  totalTargetFindings: number;
  newCount: number;
  resolvedCount: number;
  persistentCount: number;
  changedCount: number;
  reappearedCount: number;
  scoreDeltaA: number | null;
  scoreDeltaAA: number | null;
  scoreDeltaAAA: number | null;
}

export interface ScanComparisonResult {
  summary: ScanComparisonSummary;
  compatibility?: ScanComparisonCompatibility;
  baseScan?: ScanComparisonMetadata;
  targetScan?: ScanComparisonMetadata;
  findings: ComparedFinding[];
}

export function generateFindingFingerprint(finding: {
  pageUrl?: string;
  url?: string;
  wcagId?: string | null;
  ruleId?: string | null;
  selector?: string | null;
}): string {
  const normUrl = (finding.pageUrl || finding.url || '').split('#')[0].replace(/\/+$/, '');
  const normRule = (finding.wcagId || finding.ruleId || 'unknown').trim().toLowerCase();
  const normSelector = (finding.selector || '').trim().toLowerCase();

  const key = `${normUrl}::${normRule}::${normSelector}`;
  return createHash('sha256').update(key).digest('hex').slice(0, 16);
}

export interface ComparatorFindingInput {
  pageUrl?: string;
  url?: string;
  wcagId?: string | null;
  ruleId?: string | null;
  level?: string | null;
  category?: 'rule' | 'vision';
  selector?: string | null;
  title?: string;
  message?: string;
  severity?: string;
  status?: string;
  confidence?: string;
  howToVerify?: string;
  evidence?: unknown[];
  screenshotUrl?: string;
  pageNumber?: number;
}

function buildDeduplicatedMap(items: ComparatorFindingInput[]): Map<string, { fp: string; item: ComparatorFindingInput }> {
  const result = new Map<string, { fp: string; item: ComparatorFindingInput }>();
  const seenExact = new Set<string>();

  for (const item of items) {
    const fp = generateFindingFingerprint(item);
    const exactSig = `${fp}::${item.ruleId || ''}::${item.status || ''}::${item.message || ''}`;
    if (seenExact.has(exactSig)) {
      continue; // Prevent duplicate finding entries
    }
    seenExact.add(exactSig);

    let key = fp;
    let suffix = 1;
    while (result.has(key)) {
      key = `${fp}#${suffix++}`;
    }
    result.set(key, { fp, item });
  }
  return result;
}

function toFindingSide(f: ComparatorFindingInput): ComparedFindingSide {
  return {
    severity: f.severity || 'medium',
    level: f.level || undefined,
    status: f.status || 'fail',
    confidence: f.confidence,
    message: f.message,
    howToVerify: f.howToVerify,
    evidence: f.evidence,
    screenshotUrl: f.screenshotUrl,
    pageNumber: f.pageNumber,
  };
}

export function compareScanFindings(
  baseFindings: ComparatorFindingInput[],
  targetFindings: ComparatorFindingInput[],
  options?: {
    baseScanId?: string;
    targetScanId?: string;
    baseScores?: Partial<ComplianceScores>;
    targetScores?: Partial<ComplianceScores>;
    previouslyResolvedFingerprints?: Set<string>;
    targetCrawledUrls?: string[] | Set<string>;
    targetScanStatus?: string;
    compatibility?: ScanComparisonCompatibility;
    baseScan?: ScanComparisonMetadata;
    targetScan?: ScanComparisonMetadata;
  }
): ScanComparisonResult {
  const baseMap = buildDeduplicatedMap(baseFindings);
  const targetMap = buildDeduplicatedMap(targetFindings);

  const comparedList: ComparedFinding[] = [];
  let newCount = 0;
  let resolvedCount = 0;
  let persistentCount = 0;
  let changedCount = 0;
  let reappearedCount = 0;

  // 1. Process target findings (present in newest scan)
  for (const [mapKey, { fp, item: tf }] of targetMap.entries()) {
    const bfEntry = baseMap.get(mapKey);
    const bf = bfEntry?.item;

    if (!bf) {
      const isReappeared = Boolean(options?.previouslyResolvedFingerprints?.has(fp));
      if (isReappeared) {
        reappearedCount++;
        comparedList.push({
          fingerprint: fp,
          status: 'REAPPEARED',
          wcagId: tf.wcagId || undefined,
          ruleId: tf.ruleId || undefined,
          level: tf.level || undefined,
          category: tf.category || 'rule',
          title: tf.title || tf.message || 'Finding',
          pageUrl: tf.pageUrl || tf.url || '',
          selector: tf.selector || undefined,
          targetFinding: toFindingSide(tf),
        });
      } else {
        newCount++;
        comparedList.push({
          fingerprint: fp,
          status: 'NEW',
          wcagId: tf.wcagId || undefined,
          ruleId: tf.ruleId || undefined,
          level: tf.level || undefined,
          category: tf.category || 'rule',
          title: tf.title || tf.message || 'Finding',
          pageUrl: tf.pageUrl || tf.url || '',
          selector: tf.selector || undefined,
          targetFinding: toFindingSide(tf),
        });
      }
    } else {
      // Present in both scans
      const statusChanged = bf.status !== tf.status;
      const severityChanged = bf.severity !== tf.severity;

      if (statusChanged || severityChanged) {
        changedCount++;
        comparedList.push({
          fingerprint: fp,
          status: 'CHANGED',
          wcagId: tf.wcagId || bf.wcagId || undefined,
          ruleId: tf.ruleId || bf.ruleId || undefined,
          level: tf.level || bf.level || undefined,
          category: tf.category || bf.category || 'rule',
          title: tf.title || tf.message || bf.title || 'Finding',
          pageUrl: tf.pageUrl || tf.url || bf.pageUrl || '',
          selector: tf.selector || bf.selector || undefined,
          baseFinding: toFindingSide(bf),
          targetFinding: toFindingSide(tf),
        });
      } else {
        persistentCount++;
        comparedList.push({
          fingerprint: fp,
          status: 'PERSISTENT',
          wcagId: tf.wcagId || bf.wcagId || undefined,
          ruleId: tf.ruleId || bf.ruleId || undefined,
          level: tf.level || bf.level || undefined,
          category: tf.category || bf.category || 'rule',
          title: tf.title || tf.message || bf.title || 'Finding',
          pageUrl: tf.pageUrl || tf.url || bf.pageUrl || '',
          selector: tf.selector || bf.selector || undefined,
          baseFinding: toFindingSide(bf),
          targetFinding: toFindingSide(tf),
        });
      }
    }
  }

  // Normalize target crawled URLs if provided
  const targetCrawledSet = options?.targetCrawledUrls
    ? (options.targetCrawledUrls instanceof Set
        ? options.targetCrawledUrls
        : new Set(Array.from(options.targetCrawledUrls).map((u) => u.split('#')[0].replace(/\/+$/, ''))))
    : null;
  const isTargetScanSuccessful = options?.targetScanStatus !== 'failed' && options?.targetScanStatus !== 'canceled';

  // 2. Process findings only in base (RESOLVED in target only if page was actually tested)
  for (const [mapKey, { fp, item: bf }] of baseMap.entries()) {
    if (!targetMap.has(mapKey)) {
      const pageUrl = (bf.pageUrl || bf.url || '').split('#')[0].replace(/\/+$/, '');
      const wasPageCrawled = targetCrawledSet ? targetCrawledSet.has(pageUrl) : true;

      // Do NOT falsely mark RESOLVED if page was omitted from crawl scope or target scan failed
      if (!wasPageCrawled || !isTargetScanSuccessful) {
        continue;
      }

      resolvedCount++;
      comparedList.push({
        fingerprint: fp,
        status: 'RESOLVED',
        wcagId: bf.wcagId || undefined,
        ruleId: bf.ruleId || undefined,
        level: bf.level || undefined,
        category: bf.category || 'rule',
        title: bf.title || bf.message || 'Finding',
        pageUrl: bf.pageUrl || bf.url || '',
        selector: bf.selector || undefined,
        baseFinding: toFindingSide(bf),
      });
    }
  }

  const baseA = options?.baseScores?.scoreA ?? null;
  const targetA = options?.targetScores?.scoreA ?? null;
  const scoreDeltaA = baseA !== null && targetA !== null ? Math.round((targetA - baseA) * 100) / 100 : null;

  const baseAA = options?.baseScores?.scoreAA ?? null;
  const targetAA = options?.targetScores?.scoreAA ?? null;
  const scoreDeltaAA = baseAA !== null && targetAA !== null ? Math.round((targetAA - baseAA) * 100) / 100 : null;

  const baseAAA = options?.baseScores?.scoreAAA ?? null;
  const targetAAA = options?.targetScores?.scoreAAA ?? null;
  const scoreDeltaAAA = baseAAA !== null && targetAAA !== null ? Math.round((targetAAA - baseAAA) * 100) / 100 : null;

  return {
    summary: {
      baseScanId: options?.baseScanId || '',
      targetScanId: options?.targetScanId || '',
      totalBaseFindings: baseMap.size,
      totalTargetFindings: targetMap.size,
      newCount,
      resolvedCount,
      persistentCount,
      changedCount,
      reappearedCount,
      scoreDeltaA,
      scoreDeltaAA,
      scoreDeltaAAA,
    },
    ...(options?.compatibility ? { compatibility: options.compatibility } : {}),
    ...(options?.baseScan ? { baseScan: options.baseScan } : {}),
    ...(options?.targetScan ? { targetScan: options.targetScan } : {}),
    findings: comparedList,
  };
}

/**
 * Expand a persisted rule finding (with multi-item evidenceJson) into individual
 * occurrence-level ComparatorFindingInput entries so scan comparison tracks
 * resolved/persistent/new elements individually.
 */
export function expandFindingEvidenceToComparatorInputs(params: {
  pageUrl: string;
  pageNumber?: number;
  wcagId?: string | null;
  ruleId?: string | null;
  level?: string | null;
  status: string;
  severity: string;
  confidence?: string;
  message?: string | null;
  howToVerify?: string | null;
  evidenceJson?: unknown;
  screenshotUrl?: string;
}): ComparatorFindingInput[] {
  const evidenceArr = Array.isArray(params.evidenceJson) ? params.evidenceJson : [];
  const elementItems = evidenceArr.filter(
    (e: any) => e && typeof e === 'object' && (e.selector || e.value || e.bbox || e.description || e.metadata)
  );
  const base: Omit<ComparatorFindingInput, 'selector' | 'title' | 'message' | 'evidence'> = {
    pageUrl: params.pageUrl,
    wcagId: params.wcagId,
    ruleId: params.ruleId,
    level: params.level || null,
    category: 'rule',
    status: params.status,
    severity: params.severity,
    confidence: params.confidence,
    howToVerify: params.howToVerify || undefined,
    screenshotUrl: params.screenshotUrl,
    pageNumber: params.pageNumber,
  };

  if (elementItems.length === 0) {
    return [
      {
        ...base,
        selector: null,
        title: params.message || params.ruleId || 'Unknown Rule',
        message: params.message || undefined,
        evidence: evidenceArr,
      },
    ];
  }

  return elementItems.map((ev: any) => ({
    ...base,
    selector: typeof ev.selector === 'string' && ev.selector.trim() ? ev.selector.trim() : null,
    title:
      (typeof ev.description === 'string' && ev.description.trim()) ||
      params.message ||
      params.ruleId ||
      'Unknown Rule',
    message: (typeof ev.description === 'string' && ev.description.trim()) || params.message || undefined,
    evidence: [ev],
  }));
}
