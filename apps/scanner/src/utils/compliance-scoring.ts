/**
 * Compliance Scoring Utilities
 * 
 * Scoring method:
 * - Pass = 1.0
 * - Fail = 0.0
 * - Needs Review = 0.5 (configurable)
 * - N/A = excluded from calculation
 */

import type { ScanRunSummary } from '@raawi-x/core';

export interface ComplianceScores {
  scoreA: number | null; // WCAG A compliance score (0-100) or null if no applicable findings
  scoreAA: number | null; // WCAG AA compliance score (0-100) or null if no applicable findings
  scoreAAA: number | null; // WCAG AAA compliance score (0-100) or null if no applicable findings
  needsReviewRate: number; // Percentage of findings needing review (0-100)
  totalRules: number;
  passedRules: number;
  failedRules: number;
  needsReviewRules: number;
  // Per-level counts
  aCounts: { passed: number; failed: number; needsReview: number; total: number };
  aaCounts: { passed: number; failed: number; needsReview: number; total: number };
  aaaCounts: { passed: number; failed: number; needsReview: number; total: number };
}

export interface RuleResult {
  level: 'A' | 'AA' | 'AAA' | 'Heuristic' | 'Review' | null;
  status: 'pass' | 'fail' | 'needs_review' | 'na';
}

const NEEDS_REVIEW_WEIGHT = 0.5; // Configurable weight for needs_review

/**
 * Rebuild compliance scores from a persisted ScanRun summary (e.g. partial/canceled scan
 * when Finding rows are missing but summaryJson was saved).
 */
export function complianceScoresFromScanRunSummary(summary: ScanRunSummary): ComplianceScores {
  const rules: RuleResult[] = [];
  for (const level of ['A', 'AA', 'AAA'] as const) {
    const ls = (summary.byLevel as any)?.[level];
    if (!ls) continue;
    for (let i = 0; i < ls.pass; i++) rules.push({ level, status: 'pass' });
    for (let i = 0; i < ls.fail; i++) rules.push({ level, status: 'fail' });
    for (let i = 0; i < ls.needs_review; i++) rules.push({ level, status: 'needs_review' });
    for (let i = 0; i < ls.na; i++) rules.push({ level, status: 'na' });
  }
  return calculateComplianceScores(rules);
}

/**
 * Calculate compliance scores from rule results
 */
export function calculateComplianceScores(ruleResults: RuleResult[]): ComplianceScores {
  // Filter out N/A rules
  const applicableRules = ruleResults.filter(r => r.status !== 'na');
  
  // Separate by level (A, AA, AAA are scored distinctly)
  const levelA = applicableRules.filter(r => r.level === 'A');
  const levelAA = applicableRules.filter(r => r.level === 'AA');
  const levelAAA = applicableRules.filter(r => r.level === 'AAA');
  
  const calculateLevelScore = (rules: RuleResult[]): { 
    score: number | null; 
    passed: number; 
    failed: number; 
    needsReview: number;
    total: number;
  } => {
    if (rules.length === 0) {
      return { score: null, passed: 0, failed: 0, needsReview: 0, total: 0 };
    }
    
    let totalWeight = 0;
    let weightedScore = 0;
    let passed = 0;
    let failed = 0;
    let needsReview = 0;
    
    for (const rule of rules) {
      if (rule.status === 'pass') {
        totalWeight += 1;
        weightedScore += 1;
        passed++;
      } else if (rule.status === 'fail') {
        totalWeight += 1;
        weightedScore += 0;
        failed++;
      } else if (rule.status === 'needs_review') {
        totalWeight += 1;
        weightedScore += NEEDS_REVIEW_WEIGHT;
        needsReview++;
      }
    }
    
    const score = totalWeight > 0 ? (weightedScore / totalWeight) * 100 : null;
    
    return {
      score: score !== null ? Math.round(score * 100) / 100 : null,
      passed,
      failed,
      needsReview,
      total: rules.length,
    };
  };
  
  const aResult = calculateLevelScore(levelA);
  const aaResult = calculateLevelScore(levelAA);
  const aaaResult = calculateLevelScore(levelAAA);
  
  // Needs review rate: count of needs_review / total applicable rules
  const totalApplicable = levelA.length + levelAA.length + levelAAA.length;
  const totalNeedsReview = levelA.filter(r => r.status === 'needs_review').length + 
                          levelAA.filter(r => r.status === 'needs_review').length +
                          levelAAA.filter(r => r.status === 'needs_review').length;
  
  const needsReviewRate = totalApplicable > 0
    ? (totalNeedsReview / totalApplicable) * 100
    : 0;
  
  return {
    scoreA: aResult.score,
    scoreAA: aaResult.score,
    scoreAAA: aaaResult.score,
    needsReviewRate: Math.round(needsReviewRate * 100) / 100,
    totalRules: applicableRules.length,
    passedRules: aResult.passed + aaResult.passed + aaaResult.passed,
    failedRules: aResult.failed + aaResult.failed + aaaResult.failed,
    needsReviewRules: totalNeedsReview,
    aCounts: {
      passed: aResult.passed,
      failed: aResult.failed,
      needsReview: aResult.needsReview,
      total: aResult.total,
    },
    aaCounts: {
      passed: aaResult.passed,
      failed: aaResult.failed,
      needsReview: aaResult.needsReview,
      total: aaResult.total,
    },
    aaaCounts: {
      passed: aaaResult.passed,
      failed: aaaResult.failed,
      needsReview: aaaResult.needsReview,
      total: aaaResult.total,
    },
  };
}

/**
 * Aggregate scores from multiple scans (weighted by number of applicable findings)
 */
export function aggregateScores(scanScores: Array<{ scores: ComplianceScores; pageCount: number }>): ComplianceScores {
  if (scanScores.length === 0) {
    return {
      scoreA: null,
      scoreAA: null,
      scoreAAA: null,
      needsReviewRate: 0,
      totalRules: 0,
      passedRules: 0,
      failedRules: 0,
      needsReviewRules: 0,
      aCounts: { passed: 0, failed: 0, needsReview: 0, total: 0 },
      aaCounts: { passed: 0, failed: 0, needsReview: 0, total: 0 },
      aaaCounts: { passed: 0, failed: 0, needsReview: 0, total: 0 },
    };
  }
  
  // Aggregate by combining all findings and recalculating
  // This ensures proper weighting by number of findings, not just pages
  let totalACount = 0;
  let totalAWeightedScore = 0;
  let totalAACount = 0;
  let totalAAWeightedScore = 0;
  let totalAAACount = 0;
  let totalAAAWeightedScore = 0;
  let totalRules = 0;
  let totalPassed = 0;
  let totalFailed = 0;
  let totalNeedsReview = 0;
  let aCounts = { passed: 0, failed: 0, needsReview: 0, total: 0 };
  let aaCounts = { passed: 0, failed: 0, needsReview: 0, total: 0 };
  let aaaCounts = { passed: 0, failed: 0, needsReview: 0, total: 0 };
  
  for (const { scores } of scanScores) {
    // Aggregate A level
    if (scores.aCounts.total > 0 && scores.scoreA !== null) {
      totalACount += scores.aCounts.total;
      totalAWeightedScore += scores.scoreA * scores.aCounts.total;
      aCounts.passed += scores.aCounts.passed;
      aCounts.failed += scores.aCounts.failed;
      aCounts.needsReview += scores.aCounts.needsReview;
      aCounts.total += scores.aCounts.total;
    }
    
    // Aggregate AA level
    if (scores.aaCounts.total > 0 && scores.scoreAA !== null) {
      totalAACount += scores.aaCounts.total;
      totalAAWeightedScore += scores.scoreAA * scores.aaCounts.total;
      aaCounts.passed += scores.aaCounts.passed;
      aaCounts.failed += scores.aaCounts.failed;
      aaCounts.needsReview += scores.aaCounts.needsReview;
      aaCounts.total += scores.aaCounts.total;
    }

    // Aggregate AAA level
    if (scores.aaaCounts && scores.aaaCounts.total > 0 && scores.scoreAAA !== null) {
      totalAAACount += scores.aaaCounts.total;
      totalAAAWeightedScore += scores.scoreAAA * scores.aaaCounts.total;
      aaaCounts.passed += scores.aaaCounts.passed;
      aaaCounts.failed += scores.aaaCounts.failed;
      aaaCounts.needsReview += scores.aaaCounts.needsReview;
      aaaCounts.total += scores.aaaCounts.total;
    }
    
    totalRules += scores.totalRules;
    totalPassed += scores.passedRules;
    totalFailed += scores.failedRules;
    totalNeedsReview += scores.needsReviewRules;
  }
  
  // Calculate aggregated scores
  const aggregatedScoreA = totalACount > 0 
    ? Math.round((totalAWeightedScore / totalACount) * 100) / 100 
    : null;
  const aggregatedScoreAA = totalAACount > 0 
    ? Math.round((totalAAWeightedScore / totalAACount) * 100) / 100 
    : null;
  const aggregatedScoreAAA = totalAAACount > 0
    ? Math.round((totalAAAWeightedScore / totalAAACount) * 100) / 100
    : null;
  
  const needsReviewRate = totalRules > 0 
    ? Math.round((totalNeedsReview / totalRules) * 100 * 100) / 100 
    : 0;
  
  return {
    scoreA: aggregatedScoreA,
    scoreAA: aggregatedScoreAA,
    scoreAAA: aggregatedScoreAAA,
    needsReviewRate,
    totalRules,
    passedRules: totalPassed,
    failedRules: totalFailed,
    needsReviewRules: totalNeedsReview,
    aCounts,
    aaCounts,
    aaaCounts,
  };
}

