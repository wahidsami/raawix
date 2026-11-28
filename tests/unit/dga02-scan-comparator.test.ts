import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateFindingFingerprint,
  compareScanFindings,
  type ComparedFinding,
} from '../../apps/scanner/src/utils/scan-comparator.js';

describe('DGA-02: Scan Comparator & Finding Fingerprinting Engine', () => {
  it('generates consistent deterministic fingerprints regardless of URL trailing slashes or case', () => {
    const fp1 = generateFindingFingerprint({
      pageUrl: 'https://example.gov.sa/portal/',
      wcagId: '1.1.1',
      selector: 'img#hero',
    });

    const fp2 = generateFindingFingerprint({
      pageUrl: 'https://example.gov.sa/portal',
      wcagId: '1.1.1',
      selector: 'IMG#HERO',
    });

    assert.equal(fp1, fp2);
    assert.equal(typeof fp1, 'string');
    assert.equal(fp1.length, 16);
  });

  it('correctly categorizes findings into NEW, RESOLVED, PERSISTENT, and CHANGED', () => {
    const baseFindings = [
      {
        pageUrl: 'https://example.gov.sa/page1',
        wcagId: '1.1.1',
        selector: 'img#logo',
        status: 'fail',
        severity: 'high',
        message: 'Missing alt attribute',
      },
      {
        pageUrl: 'https://example.gov.sa/page1',
        wcagId: '2.4.2',
        selector: 'html',
        status: 'fail',
        severity: 'medium',
        message: 'Missing page title',
      },
      {
        pageUrl: 'https://example.gov.sa/page2',
        wcagId: '4.1.2',
        selector: 'input#search',
        status: 'fail',
        severity: 'high',
        message: 'Missing accessible label',
      },
    ];

    const targetFindings = [
      // 1. PERSISTENT: same finding, same status
      {
        pageUrl: 'https://example.gov.sa/page1',
        wcagId: '1.1.1',
        selector: 'img#logo',
        status: 'fail',
        severity: 'high',
        message: 'Missing alt attribute',
      },
      // 2. CHANGED: status changed from fail to needs_review
      {
        pageUrl: 'https://example.gov.sa/page1',
        wcagId: '2.4.2',
        selector: 'html',
        status: 'needs_review',
        severity: 'medium',
        message: 'Title needs review',
      },
      // (input#search is missing from target, so it must be RESOLVED)
      // 3. NEW: new finding in target
      {
        pageUrl: 'https://example.gov.sa/page3',
        wcagId: '2.5.8',
        selector: 'button#tiny',
        status: 'fail',
        severity: 'medium',
        message: 'Button below 24x24px',
      },
    ];

    const comparison = compareScanFindings(baseFindings, targetFindings, {
      baseScanId: 'scan_001',
      targetScanId: 'scan_002',
      baseScores: { scoreA: 80, scoreAA: 75 },
      targetScores: { scoreA: 90, scoreAA: 85 },
    });

    const { summary, findings } = comparison;

    assert.equal(summary.baseScanId, 'scan_001');
    assert.equal(summary.targetScanId, 'scan_002');
    assert.equal(summary.totalBaseFindings, 3);
    assert.equal(summary.totalTargetFindings, 3);
    assert.equal(summary.newCount, 1, 'Should have 1 NEW finding');
    assert.equal(summary.resolvedCount, 1, 'Should have 1 RESOLVED finding');
    assert.equal(summary.persistentCount, 1, 'Should have 1 PERSISTENT finding');
    assert.equal(summary.changedCount, 1, 'Should have 1 CHANGED finding');

    assert.equal(summary.scoreDeltaA, 10);
    assert.equal(summary.scoreDeltaAA, 10);

    const newFinding = findings.find((f) => f.status === 'NEW');
    assert.ok(newFinding);
    assert.equal(newFinding?.wcagId, '2.5.8');

    const resolvedFinding = findings.find((f) => f.status === 'RESOLVED');
    assert.ok(resolvedFinding);
    assert.equal(resolvedFinding?.selector, 'input#search');

    const persistentFinding = findings.find((f) => f.status === 'PERSISTENT');
    assert.ok(persistentFinding);
    assert.equal(persistentFinding?.selector, 'img#logo');

    const changedFinding = findings.find((f) => f.status === 'CHANGED');
    assert.ok(changedFinding);
    assert.equal(changedFinding?.baseFinding?.status, 'fail');
    assert.equal(changedFinding?.targetFinding?.status, 'needs_review');
  });
});
