import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateComplianceScores, aggregateScores, type RuleResult } from '../../apps/scanner/src/utils/compliance-scoring.js';

describe('DGA-20: Non-Applicable (N/A) Logic Anomaly Regression Suite', () => {
  it('strictly excludes N/A rules from total weight and denominator', () => {
    // 5 rules pass, 10 rules are N/A
    const results: RuleResult[] = [
      { level: 'A', status: 'pass' },
      { level: 'A', status: 'pass' },
      { level: 'AA', status: 'pass' },
      { level: 'AA', status: 'pass' },
      { level: 'AA', status: 'pass' },
      { level: 'A', status: 'na' },
      { level: 'A', status: 'na' },
      { level: 'AA', status: 'na' },
      { level: 'AA', status: 'na' },
      { level: 'AA', status: 'na' },
      { level: 'AA', status: 'na' },
      { level: 'AAA', status: 'na' },
    ];

    const scores = calculateComplianceScores(results);

    // Score must be 100% since all applicable rules passed
    assert.equal(scores.scoreA, 100, 'Score A must be 100% despite N/A rules');
    assert.equal(scores.scoreAA, 100, 'Score AA must be 100% despite N/A rules');
    assert.equal(scores.scoreAAA, null, 'Score AAA must be null when all AAA rules are N/A');
    assert.equal(scores.failedRules, 0, 'Failed rules count must be 0');
    assert.equal(scores.passedRules, 5, 'Passed rules must equal applicable passed count');
    assert.equal(scores.totalRules, 5, 'Total rules must equal applicable count (5), not 12');
  });

  it('guarantees adding N/A rules cannot artificially dilute or degrade compliance scores', () => {
    const baselineResults: RuleResult[] = [
      { level: 'A', status: 'pass' },
      { level: 'AA', status: 'pass' },
      { level: 'AA', status: 'fail' },
    ];

    const baselineScores = calculateComplianceScores(baselineResults);
    assert.equal(baselineScores.scoreAA, 50);

    // Add 20 N/A rules
    const dilutedResults: RuleResult[] = [
      ...baselineResults,
      ...Array.from({ length: 20 }, () => ({ level: 'AA' as const, status: 'na' as const })),
    ];

    const dilutedScores = calculateComplianceScores(dilutedResults);

    assert.equal(dilutedScores.scoreAA, 50, 'Adding N/A rules must NOT alter compliance score');
    assert.equal(dilutedScores.aCounts.total, baselineScores.aCounts.total);
    assert.equal(dilutedScores.aaCounts.total, baselineScores.aaCounts.total);
    assert.equal(dilutedScores.failedRules, 1);
  });

  it('handles scans where all rules are N/A without dividing by zero or NaN', () => {
    const results: RuleResult[] = [
      { level: 'A', status: 'na' },
      { level: 'AA', status: 'na' },
      { level: 'AAA', status: 'na' },
    ];

    const scores = calculateComplianceScores(results);

    assert.equal(scores.scoreA, null);
    assert.equal(scores.scoreAA, null);
    assert.equal(scores.scoreAAA, null);
    assert.equal(scores.totalRules, 0);
    assert.equal(scores.passedRules, 0);
    assert.equal(scores.failedRules, 0);
    assert.equal(scores.needsReviewRate, 0);
    assert.ok(!Number.isNaN(scores.needsReviewRate));

    const aggregated = aggregateScores([{ scores, pageCount: 1 }]);
    assert.equal(aggregated.scoreA, null);
    assert.equal(aggregated.scoreAA, null);
    assert.equal(aggregated.totalRules, 0);
  });

  it('proves that evaluating an empty HTML page does not trigger false 0% compliance anomaly', async () => {
    // Import rules engine and all rules
    const { RuleEngine, allWcagRules } = await import('../../packages/rules/src/index.js');
    const engine = new RuleEngine();
    engine.registerRules(allWcagRules);

    const emptyPage = {
      pageNumber: 1,
      url: 'https://example.gov.sa/empty',
      finalUrl: 'https://example.gov.sa/empty',
      html: `<!DOCTYPE html><html lang="ar" dir="rtl"><head><title>صفحة فارغة</title></head><body></body></html>`,
    };

    const results = await engine.evaluatePage(emptyPage);
    assert.ok(results.length > 0);

    // Filter results by level
    const scores = calculateComplianceScores(results);

    // Page has a valid title, valid lang, no contrast violations, no form violations -> score must NOT be 0%
    assert.ok(scores.scoreA !== null && scores.scoreA >= 80, `Score A should be >= 80, got ${scores.scoreA}`);
    assert.ok(scores.scoreAA !== null && scores.scoreAA >= 80, `Score AA should be >= 80, got ${scores.scoreAA}`);
    assert.equal(scores.failedRules, 0, 'Empty page with valid title and lang should have 0 failures');

    // Verify N/A rules are detected and separated
    const naRules = results.filter((r) => r.status === 'na');
    assert.ok(naRules.length > 0, 'Rules like focus-visible on elementless page should return status na');
  });
});
