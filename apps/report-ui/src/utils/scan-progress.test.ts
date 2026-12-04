import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatEtaLabel,
  mergeProgressSnapshot,
  resolveEffectiveProgressPercent,
  type ScanProgressSnapshot,
} from './scan-progress.ts';

function makeSnap(overrides: Partial<ScanProgressSnapshot> = {}): ScanProgressSnapshot {
  return {
    scanId: 'scan_1',
    phase: 'scanning',
    sequence: 1,
    discoveredPages: 5,
    totalPages: 10,
    completedPages: 2,
    failedPages: 0,
    skippedPages: 0,
    activePages: 1,
    queuedPages: 7,
    progressPercent: 18,
    startedAt: '2026-12-04T10:00:00Z',
    updatedAt: '2026-12-04T10:01:00Z',
    estimatedRemainingSeconds: 180,
    estimateConfidence: 'high',
    etaMessageKey: 'about',
    etaRangeSeconds: null,
    activeUrls: ['https://example.com/3'],
    ...overrides,
  };
}

test('mergeProgressSnapshot rejects stale or duplicate sequence numbers', () => {
  const newer = makeSnap({ sequence: 5, completedPages: 4 });
  const stale = makeSnap({ sequence: 3, completedPages: 1 });
  const merged = mergeProgressSnapshot(newer, stale);
  assert.equal(merged?.sequence, 5);
  assert.equal(merged?.completedPages, 4);
});

test('resolveEffectiveProgressPercent never returns 100 unless persisted status is completed', () => {
  const finalizing = makeSnap({ phase: 'finalizing', progressPercent: 95 });
  assert.equal(resolveEffectiveProgressPercent('running', finalizing), 95);

  const premature = makeSnap({ phase: 'completed', progressPercent: 100 });
  assert.equal(resolveEffectiveProgressPercent('running', premature), 95);
  assert.equal(resolveEffectiveProgressPercent('completed', premature), 100);
});

test('formatEtaLabel formats calculating, stalled, paused, range, and about states cleanly', () => {
  const t = ((key: string, opts?: Record<string, unknown>) =>
    opts ? `${key}:${JSON.stringify(opts)}` : key) as any;

  assert.equal(formatEtaLabel('completed', makeSnap(), t), null);
  assert.equal(formatEtaLabel('failed', makeSnap(), t), null);
  assert.equal(formatEtaLabel('paused', makeSnap({ etaMessageKey: 'paused' }), t), 'scanExecution.etaPaused');
  assert.equal(formatEtaLabel('running', makeSnap({ etaMessageKey: 'stalled' }), t), 'scanExecution.etaStalled');
  assert.equal(
    formatEtaLabel('running', makeSnap({ totalPages: null, etaMessageKey: 'calculating' }), t),
    'scanExecution.etaCalculating'
  );
  assert.equal(
    formatEtaLabel('running', makeSnap({ etaMessageKey: 'about', estimatedRemainingSeconds: 180 }), t),
    'scanExecution.etaAboutMinutes:{"count":3}'
  );
});
