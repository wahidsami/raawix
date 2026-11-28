import type { NormalizedIssue } from './normalized-issue.js';
import type { ComplianceScores } from './compliance-scoring.js';
import { getPrismaClient } from '../db/client.js';
import { createHash } from 'node:crypto';

export type FindingComparisonStatus = 'NEW' | 'RESOLVED' | 'PERSISTENT' | 'REAPPEARED' | 'CHANGED';

export interface ComparedFinding {
  fingerprint: string;
  status: FindingComparisonStatus;
  wcagId?: string;
  ruleId?: string;
  title: string;
  pageUrl: string;
  selector?: string;
  baseFinding?: {
    severity: string;
    status: string;
    message?: string;
  };
  targetFinding?: {
    severity: string;
    status: string;
    message?: string;
  };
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

export function compareScanFindings(
  baseFindings: Array<{
    pageUrl?: string;
    url?: string;
    wcagId?: string | null;
    ruleId?: string | null;
    selector?: string | null;
    title?: string;
    message?: string;
    severity?: string;
    status?: string;
  }>,
  targetFindings: Array<{
    pageUrl?: string;
    url?: string;
    wcagId?: string | null;
    ruleId?: string | null;
    selector?: string | null;
    title?: string;
    message?: string;
    severity?: string;
    status?: string;
  }>,
  options?: {
    baseScanId?: string;
    targetScanId?: string;
    baseScores?: Partial<ComplianceScores>;
    targetScores?: Partial<ComplianceScores>;
    previouslyResolvedFingerprints?: Set<string>;
    targetCrawledUrls?: string[] | Set<string>;
    targetScanStatus?: string;
  }
): ScanComparisonResult {
  const baseMap = new Map<string, (typeof baseFindings)[0]>();
  for (const bf of baseFindings) {
    const fp = generateFindingFingerprint(bf);
    baseMap.set(fp, bf);
  }

  const targetMap = new Map<string, (typeof targetFindings)[0]>();
  for (const tf of targetFindings) {
    const fp = generateFindingFingerprint(tf);
    targetMap.set(fp, tf);
  }

  const comparedList: ComparedFinding[] = [];
  let newCount = 0;
  let resolvedCount = 0;
  let persistentCount = 0;
  let changedCount = 0;
  let reappearedCount = 0;

  // 1. Process target findings (present in newest scan)
  for (const [fp, tf] of targetMap.entries()) {
    const bf = baseMap.get(fp);

    if (!bf) {
      const isReappeared = Boolean(options?.previouslyResolvedFingerprints?.has(fp));
      if (isReappeared) {
        reappearedCount++;
        comparedList.push({
          fingerprint: fp,
          status: 'REAPPEARED',
          wcagId: tf.wcagId || undefined,
          ruleId: tf.ruleId || undefined,
          title: tf.title || tf.message || 'Finding',
          pageUrl: tf.pageUrl || tf.url || '',
          selector: tf.selector || undefined,
          targetFinding: {
            severity: tf.severity || 'medium',
            status: tf.status || 'fail',
            message: tf.message,
          },
        });
      } else {
        newCount++;
        comparedList.push({
          fingerprint: fp,
          status: 'NEW',
          wcagId: tf.wcagId || undefined,
          ruleId: tf.ruleId || undefined,
          title: tf.title || tf.message || 'Finding',
          pageUrl: tf.pageUrl || tf.url || '',
          selector: tf.selector || undefined,
          targetFinding: {
            severity: tf.severity || 'medium',
            status: tf.status || 'fail',
            message: tf.message,
          },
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
          title: tf.title || tf.message || bf.title || 'Finding',
          pageUrl: tf.pageUrl || tf.url || bf.pageUrl || '',
          selector: tf.selector || bf.selector || undefined,
          baseFinding: {
            severity: bf.severity || 'medium',
            status: bf.status || 'fail',
            message: bf.message,
          },
          targetFinding: {
            severity: tf.severity || 'medium',
            status: tf.status || 'fail',
            message: tf.message,
          },
        });
      } else {
        persistentCount++;
        comparedList.push({
          fingerprint: fp,
          status: 'PERSISTENT',
          wcagId: tf.wcagId || bf.wcagId || undefined,
          ruleId: tf.ruleId || bf.ruleId || undefined,
          title: tf.title || tf.message || bf.title || 'Finding',
          pageUrl: tf.pageUrl || tf.url || bf.pageUrl || '',
          selector: tf.selector || bf.selector || undefined,
          baseFinding: {
            severity: bf.severity || 'medium',
            status: bf.status || 'fail',
            message: bf.message,
          },
          targetFinding: {
            severity: tf.severity || 'medium',
            status: tf.status || 'fail',
            message: tf.message,
          },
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
  for (const [fp, bf] of baseMap.entries()) {
    if (!targetMap.has(fp)) {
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
        title: bf.title || bf.message || 'Finding',
        pageUrl: bf.pageUrl || bf.url || '',
        selector: bf.selector || undefined,
        baseFinding: {
          severity: bf.severity || 'medium',
          status: bf.status || 'fail',
          message: bf.message,
        },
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
      totalBaseFindings: baseFindings.length,
      totalTargetFindings: targetFindings.length,
      newCount,
      resolvedCount,
      persistentCount,
      changedCount,
      reappearedCount,
      scoreDeltaA,
      scoreDeltaAA,
      scoreDeltaAAA,
    },
    findings: comparedList,
  };
}
