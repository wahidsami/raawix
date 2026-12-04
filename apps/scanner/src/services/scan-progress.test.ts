import { describe, it, expect } from 'vitest';
import { InMemoryProgressAdapter, ScanProgressTracker } from './scan-progress.js';

describe('ScanProgressTracker', () => {
  it('handles discovery in progress (totalPages=null, indeterminate) -> closure -> finalizing (95%) -> completed (100%)', async () => {
    const store = new InMemoryProgressAdapter();
    const tracker = new ScanProgressTracker({ adapter: store });

    const s1 = await tracker.initScan('scan_1', { maxPages: 10, concurrency: 2, phase: 'discovering' });
    expect(s1.totalPages).toBeNull();
    expect(s1.progressPercent).toBeNull();

    const s2 = await tracker.markDiscovered('scan_1', 'https://example.com/');
    expect(s2?.discoveredPages).toBe(1);
    expect(s2?.totalPages).toBeNull();
    expect(s2?.progressPercent).toBeNull();

    const s3 = await tracker.closeDiscovery('scan_1');
    expect(s3?.totalPages).toBe(1);
    expect(s3?.progressPercent).toBe(0);

    await tracker.markPageActive('scan_1', 'https://example.com/');
    const s4 = await tracker.markPageCompleted('scan_1', 'https://example.com/', 3000);
    expect(s4?.completedPages).toBe(1);
    expect(s4?.progressPercent).toBe(92); // Never 100% before backend completion

    const s5 = await tracker.setPhase('scan_1', 'finalizing');
    expect(s5?.progressPercent).toBe(95);

    const s6 = await tracker.setPhase('scan_1', 'completed');
    expect(s6?.progressPercent).toBe(100);
    expect(s6?.estimatedRemainingSeconds).toBe(0);
  });

  it('handles zero eligible pages without NaN', async () => {
    const store = new InMemoryProgressAdapter();
    const tracker = new ScanProgressTracker({ adapter: store });
    await tracker.initScan('scan_0', { maxPages: 10, concurrency: 2 });
    const closed = await tracker.closeDiscovery('scan_0');
    expect(closed?.totalPages).toBe(0);
    expect(Number.isNaN(closed?.progressPercent)).toBe(false);
    const done = await tracker.setPhase('scan_0', 'completed');
    expect(done?.progressPercent).toBe(100);
  });

  it('enforces maxPages cap and deduplicates URLs with hashes', async () => {
    const store = new InMemoryProgressAdapter();
    const tracker = new ScanProgressTracker({ adapter: store });
    await tracker.initScan('scan_cap', { maxPages: 2, concurrency: 2 });

    await tracker.markDiscovered('scan_cap', 'https://example.com/#section1');
    await tracker.markDiscovered('scan_cap', 'https://example.com/#section2');
    await tracker.markDiscovered('scan_cap', 'https://example.com/about');
    const capped = await tracker.markDiscovered('scan_cap', 'https://example.com/contact');

    expect(capped?.discoveredPages).toBe(2);
  });

  it('maintains idempotency on repeated completion/failure events and invariant terminal + active + queued === totalPages', async () => {
    const store = new InMemoryProgressAdapter();
    const tracker = new ScanProgressTracker({ adapter: store });
    await tracker.initScan('scan_inv', {
      maxPages: 10,
      concurrency: 2,
      selectedUrls: ['https://a.test/1', 'https://a.test/2', 'https://a.test/3', 'https://a.test/4'],
    });

    await tracker.markPageActive('scan_inv', 'https://a.test/1');
    await tracker.markPageActive('scan_inv', 'https://a.test/2');
    await tracker.markPageCompleted('scan_inv', 'https://a.test/1', 4000);
    // Duplicate completion must not double count
    await tracker.markPageCompleted('scan_inv', 'https://a.test/1', 4000);
    await tracker.markPageFailed('scan_inv', 'https://a.test/2', 5000);
    await tracker.markPageSkipped('scan_inv', 'https://a.test/3');

    const snap = await tracker.getSnapshot('scan_inv');
    expect(snap?.completedPages).toBe(1);
    expect(snap?.failedPages).toBe(1);
    expect(snap?.skippedPages).toBe(1);
    expect(snap?.activePages).toBe(0);
    expect(snap?.queuedPages).toBe(1);
    expect(snap!.completedPages + snap!.failedPages + snap!.skippedPages + snap!.activePages + snap!.queuedPages).toBe(
      snap?.totalPages
    );
  });

  it('handles all-pages-failed without hitting 100% until terminal completion', async () => {
    const store = new InMemoryProgressAdapter();
    const tracker = new ScanProgressTracker({ adapter: store });
    await tracker.initScan('scan_all_fail', {
      maxPages: 5,
      concurrency: 1,
      selectedUrls: ['https://fail.test/1', 'https://fail.test/2'],
    });
    await tracker.markPageFailed('scan_all_fail', 'https://fail.test/1', 2000);
    const s2 = await tracker.markPageFailed('scan_all_fail', 'https://fail.test/2', 2000);
    expect(s2?.failedPages).toBe(2);
    expect(s2?.completedPages).toBe(0);
    expect(s2?.progressPercent).toBeLessThan(100);
  });

  it('resets abandoned attempt state cleanly on BullMQ whole-job retry and recovers across worker restarts', async () => {
    const sharedStore = new InMemoryProgressAdapter();
    const worker1 = new ScanProgressTracker({ adapter: sharedStore });
    await worker1.initScan('scan_retry', {
      maxPages: 5,
      concurrency: 2,
      selectedUrls: ['https://r.test/1', 'https://r.test/2'],
      attempt: 1,
    });
    await worker1.markPageCompleted('scan_retry', 'https://r.test/1', 3000);

    // Worker 2 restarts/recovers from shared Redis store
    const worker2 = new ScanProgressTracker({ adapter: sharedStore });
    const recovered = await worker2.getSnapshot('scan_retry');
    expect(recovered?.completedPages).toBe(1);

    // BullMQ retry (attempt 2) resets counters without carrying abandoned attempt counts
    const retried = await worker2.initScan('scan_retry', {
      maxPages: 5,
      concurrency: 2,
      selectedUrls: ['https://r.test/1', 'https://r.test/2'],
      attempt: 2,
    });
    expect(retried.attempt).toBe(2);
    expect(retried.completedPages).toBe(0);
    expect(retried.sequence).toBeGreaterThan(recovered!.sequence);
  });

  it('computes concurrency-aware EWMA ETA confidence (low -> medium -> high) and handles paused/canceled/stalled', async () => {
    const store = new InMemoryProgressAdapter();
    const tracker = new ScanProgressTracker({ adapter: store });
    const urls = Array.from({ length: 12 }, (_, i) => `https://large.test/${i + 1}`);
    await tracker.initScan('scan_eta', { maxPages: 20, concurrency: 2, selectedUrls: urls });

    // < 3 samples => low confidence, calculating
    const s1 = await tracker.markPageCompleted('scan_eta', urls[0], 4000);
    expect(s1?.estimateConfidence).toBe('low');
    expect(s1?.etaMessageKey).toBe('calculating');

    // 3 samples with high variance => medium confidence, range
    await tracker.markPageCompleted('scan_eta', urls[1], 4000);
    const s3 = await tracker.markPageCompleted('scan_eta', urls[2], 25000);
    expect(s3?.estimateConfidence).toBe('medium');
    expect(s3?.etaMessageKey).toBe('range');

    // 5+ stable samples => high confidence
    for (let i = 3; i < 8; i++) {
      await tracker.markPageCompleted('scan_eta', urls[i], 4000);
    }
    const s8 = await tracker.getSnapshot('scan_eta');
    expect(s8?.estimateConfidence).toBe('high');
    expect(s8?.estimatedRemainingSeconds).toBeGreaterThan(0);

    // Paused freezes ETA
    const paused = await tracker.setPhase('scan_eta', 'paused');
    expect(paused?.etaMessageKey).toBe('paused');
    expect(paused?.estimatedRemainingSeconds).toBeNull();

    // Canceled clears ETA and keeps lastPercent < 100
    const canceled = await tracker.setPhase('scan_eta', 'canceled');
    expect(canceled?.estimatedRemainingSeconds).toBeNull();
    expect(canceled?.progressPercent).toBeLessThan(100);
  });

  it('reports storeHealthy=false explicitly when Redis store fails', async () => {
    const store = new InMemoryProgressAdapter();
    const tracker = new ScanProgressTracker({ adapter: store });
    await tracker.initScan('scan_err', { maxPages: 5, concurrency: 1 });
    store.healthy = false;
    const snap = await tracker.getSnapshot('scan_err');
    expect(snap?.storeHealthy).toBe(false);
  });
});
