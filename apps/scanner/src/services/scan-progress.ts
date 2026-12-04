import type Redis from 'ioredis';
import { normalizeUrl } from '../crawler/url-utils.js';
import { StructuredLogger } from '../utils/logger.js';

export type ScanProgressPhase =
  | 'queued'
  | 'discovering'
  | 'scanning'
  | 'evaluating'
  | 'finalizing'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'paused';

export type EstimateConfidence = 'low' | 'medium' | 'high';

export type EtaMessageKey =
  | 'calculating'
  | 'paused'
  | 'stalled'
  | 'finalizing'
  | 'range'
  | 'about'
  | 'less_than_15s'
  | 'done';

export interface ScanProgressSnapshot {
  scanId: string;
  phase: ScanProgressPhase;
  sequence: number;
  discoveredPages: number;
  totalPages: number | null;
  completedPages: number;
  failedPages: number;
  skippedPages: number;
  activePages: number;
  queuedPages: number;
  progressPercent: number | null;
  startedAt: string;
  updatedAt: string;
  estimatedRemainingSeconds: number | null;
  estimateConfidence: EstimateConfidence;
  etaMessageKey: EtaMessageKey;
  etaRangeSeconds: [number, number] | null;
  activeUrls: string[];
  attempt: number;
  storeHealthy: boolean;
}

type PageTrackStatus = 'queued' | 'active' | 'completed' | 'failed' | 'skipped';

interface PageTrackEntry {
  status: PageTrackStatus;
  startedAtMs?: number;
  completedAtMs?: number;
  durationMs?: number;
}

interface InternalProgressState {
  scanId: string;
  phase: ScanProgressPhase;
  sequence: number;
  discoveryClosed: boolean;
  totalPages: number | null;
  maxPages: number;
  concurrency: number;
  startedAt: string;
  updatedAt: string;
  lastProgressAtMs: number;
  pausedAtMs: number | null;
  totalPausedMs: number;
  ewmaDurationMs: number | null;
  samplesMs: number[];
  lastPercent: number | null;
  attempt: number;
  pageStates: Record<string, PageTrackEntry>;
}

export interface ProgressStoreAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  publish?(channel: string, message: string): Promise<void>;
  isHealthy(): boolean;
}

const PROGRESS_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const EWMA_ALPHA = 0.35;
const MIN_SAMPLE_MS = 1500;
const MAX_SAMPLE_MS = 180000;
const STALL_THRESHOLD_MS = 60000;

export function progressRedisKey(scanId: string): string {
  return `scan:progress:${scanId}`;
}

export function progressStateRedisKey(scanId: string): string {
  return `scan:progress:state:${scanId}`;
}

export function progressPubSubChannel(scanId: string): string {
  return `scan:progress:channel:${scanId}`;
}

function safeNormalize(rawUrl: string): string {
  try {
    return normalizeUrl(rawUrl);
  } catch {
    return rawUrl.trim();
  }
}

function computeStats(samples: number[]): { mean: number; cv: number } {
  if (samples.length === 0) return { mean: 0, cv: 1 };
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  if (mean <= 0) return { mean: 0, cv: 1 };
  const variance =
    samples.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / samples.length;
  const stddev = Math.sqrt(variance);
  return { mean, cv: stddev / mean };
}

export function createRedisProgressAdapter(redis: Redis): ProgressStoreAdapter {
  return {
    async get(key: string) {
      return redis.get(key);
    },
    async set(key: string, value: string, ttlSeconds = PROGRESS_TTL_SECONDS) {
      await redis.set(key, value, 'EX', ttlSeconds);
    },
    async publish(channel: string, message: string) {
      await redis.publish(channel, message);
    },
    isHealthy() {
      return redis.status === 'ready' || redis.status === 'connect';
    },
  };
}

export class InMemoryProgressAdapter implements ProgressStoreAdapter {
  private map = new Map<string, string>();
  public healthy = true;

  async get(key: string) {
    if (!this.healthy) throw new Error('Store unavailable');
    return this.map.get(key) ?? null;
  }

  async set(key: string, value: string) {
    if (!this.healthy) throw new Error('Store unavailable');
    this.map.set(key, value);
  }

  isHealthy() {
    return this.healthy;
  }
}

export class ScanProgressTracker {
  private logger = new StructuredLogger('scan-progress');
  private locks = new Map<string, Promise<unknown>>();
  private localCache = new Map<string, InternalProgressState>();
  private adapter: ProgressStoreAdapter | null = null;
  private onSnapshotCallback?: (snapshot: ScanProgressSnapshot) => void;

  constructor(options?: {
    adapter?: ProgressStoreAdapter;
    onSnapshot?: (snapshot: ScanProgressSnapshot) => void;
  }) {
    this.adapter = options?.adapter ?? null;
    this.onSnapshotCallback = options?.onSnapshot;
  }

  setAdapter(adapter: ProgressStoreAdapter) {
    this.adapter = adapter;
  }

  setOnSnapshot(cb: (snapshot: ScanProgressSnapshot) => void) {
    this.onSnapshotCallback = cb;
  }

  private async ensureAdapter(): Promise<ProgressStoreAdapter | null> {
    if (this.adapter) return this.adapter;
    try {
      const { redisConnection } = await import('../queue/redis-connection.js');
      this.adapter = createRedisProgressAdapter(redisConnection);
      return this.adapter;
    } catch {
      return null;
    }
  }

  private withLock<T>(scanId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(scanId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(
      scanId,
      next.catch(() => {})
    );
    return next;
  }

  private async loadState(scanId: string): Promise<{ state: InternalProgressState | null; healthy: boolean }> {
    const adapter = await this.ensureAdapter();
    if (adapter) {
      try {
        const raw = await adapter.get(progressStateRedisKey(scanId));
        if (raw) {
          const parsed = JSON.parse(raw) as InternalProgressState;
          this.localCache.set(scanId, parsed);
          return { state: parsed, healthy: true };
        }
      } catch (err) {
        this.logger.warn('Redis progress read failed; using in-process cache if available', {
          scanId,
          error: err instanceof Error ? err.message : 'Unknown',
        });
        return { state: this.localCache.get(scanId) ?? null, healthy: false };
      }
    }
    return { state: this.localCache.get(scanId) ?? null, healthy: adapter ? adapter.isHealthy() : false };
  }

  private async saveAndBuild(
    state: InternalProgressState,
    nowMs = Date.now()
  ): Promise<ScanProgressSnapshot> {
    state.sequence += 1;
    state.updatedAt = new Date(nowMs).toISOString();
    this.localCache.set(state.scanId, state);

    let storeHealthy = false;
    const adapter = await this.ensureAdapter();
    const snapshot = this.buildSnapshot(state, nowMs, true);

    if (adapter) {
      try {
        await adapter.set(progressStateRedisKey(state.scanId), JSON.stringify(state), PROGRESS_TTL_SECONDS);
        await adapter.set(progressRedisKey(state.scanId), JSON.stringify(snapshot), PROGRESS_TTL_SECONDS);
        storeHealthy = true;
        if (adapter.publish) {
          await adapter.publish(progressPubSubChannel(state.scanId), JSON.stringify(snapshot)).catch(() => {});
        }
      } catch (err) {
        this.logger.warn('Redis progress write failed', {
          scanId: state.scanId,
          error: err instanceof Error ? err.message : 'Unknown',
        });
        storeHealthy = false;
      }
    }

    const finalSnapshot: ScanProgressSnapshot = { ...snapshot, storeHealthy };
    this.onSnapshotCallback?.(finalSnapshot);
    return finalSnapshot;
  }

  buildSnapshot(
    state: InternalProgressState,
    nowMs = Date.now(),
    storeHealthy = true
  ): ScanProgressSnapshot {
    const entries = Object.entries(state.pageStates);
    let completedPages = 0;
    let failedPages = 0;
    let skippedPages = 0;
    let activePages = 0;
    const activeUrls: string[] = [];
    const activeRemainingMs: number[] = [];

    for (const [url, entry] of entries) {
      if (entry.status === 'completed') completedPages++;
      else if (entry.status === 'failed') failedPages++;
      else if (entry.status === 'skipped') skippedPages++;
      else if (entry.status === 'active') {
        activePages++;
        activeUrls.push(url);
        if (state.ewmaDurationMs !== null && entry.startedAtMs) {
          const elapsed = Math.max(0, nowMs - entry.startedAtMs - state.totalPausedMs);
          activeRemainingMs.push(Math.max(1000, state.ewmaDurationMs - elapsed));
        }
      }
    }

    const discoveredPages = entries.length;
    const terminalPages = completedPages + failedPages + skippedPages;
    const totalPages = state.discoveryClosed ? (state.totalPages ?? discoveredPages) : null;
    const denominator = totalPages ?? discoveredPages;
    const queuedPages = Math.max(0, denominator - terminalPages - activePages);

    // Progress percentage calculation
    let progressPercent: number | null = null;
    if (state.phase === 'completed') {
      progressPercent = 100;
    } else if (state.phase === 'failed' || state.phase === 'canceled') {
      progressPercent = state.lastPercent;
    } else if (state.phase === 'finalizing') {
      progressPercent = 95;
    } else if (totalPages !== null && totalPages > 0) {
      const ratio = Math.min(1, terminalPages / totalPages);
      progressPercent = terminalPages >= totalPages ? 92 : Math.min(90, Math.floor(ratio * 90));
    } else if (totalPages === 0 && state.discoveryClosed) {
      progressPercent = 92;
    }
    if (progressPercent !== null && state.phase !== 'failed' && state.phase !== 'canceled') {
      state.lastPercent = progressPercent;
    }

    // ETA & Confidence calculation (concurrency-aware EWMA)
    let estimatedRemainingSeconds: number | null = null;
    let estimateConfidence: EstimateConfidence = 'low';
    let etaMessageKey: EtaMessageKey = 'calculating';
    let etaRangeSeconds: [number, number] | null = null;

    if (state.phase === 'completed') {
      estimatedRemainingSeconds = 0;
      estimateConfidence = 'high';
      etaMessageKey = 'done';
    } else if (state.phase === 'failed' || state.phase === 'canceled') {
      estimatedRemainingSeconds = null;
      estimateConfidence = 'low';
      etaMessageKey = 'calculating';
    } else if (state.phase === 'paused') {
      estimatedRemainingSeconds = null;
      estimateConfidence = 'low';
      etaMessageKey = 'paused';
    } else if (state.phase === 'finalizing') {
      const estFinalSec = Math.max(3, Math.round(1.5 * Math.sqrt(totalPages || 1)));
      estimatedRemainingSeconds = estFinalSec;
      estimateConfidence = state.samplesMs.length >= 3 ? 'medium' : 'low';
      etaMessageKey = 'finalizing';
    } else if (
      activePages > 0 &&
      nowMs - state.lastProgressAtMs > STALL_THRESHOLD_MS &&
      state.phase !== 'discovering'
    ) {
      estimatedRemainingSeconds = null;
      estimateConfidence = 'low';
      etaMessageKey = 'stalled';
    } else if (totalPages !== null && state.ewmaDurationMs !== null && state.samplesMs.length >= 3) {
      const cEff = Math.max(1, Math.min(state.concurrency, activePages + queuedPages || state.concurrency));
      let remainingPagesMs = 0;
      if (queuedPages > 0) {
        const activeSum = activeRemainingMs.reduce((a, b) => a + b, 0);
        remainingPagesMs = (queuedPages * state.ewmaDurationMs + activeSum) / cEff;
      } else if (activeRemainingMs.length > 0) {
        remainingPagesMs = Math.max(...activeRemainingMs);
      }
      const finalizationBufferMs = Math.max(3000, Math.round(1500 * Math.sqrt(totalPages || 1)));
      const totalRemainingSec = Math.max(1, Math.round((remainingPagesMs + finalizationBufferMs) / 1000));
      const { cv } = computeStats(state.samplesMs.slice(-5));

      if (state.samplesMs.length >= 5 && cv <= 0.45) {
        estimateConfidence = 'high';
        estimatedRemainingSeconds = totalRemainingSec;
        etaMessageKey = totalRemainingSec < 15 ? 'less_than_15s' : 'about';
      } else {
        estimateConfidence = 'medium';
        estimatedRemainingSeconds = totalRemainingSec;
        const lowSec = Math.max(5, Math.round(totalRemainingSec * 0.8));
        const highSec = Math.max(lowSec + 10, Math.round(totalRemainingSec * 1.25));
        etaRangeSeconds = [lowSec, highSec];
        etaMessageKey = 'range';
      }
    }

    return {
      scanId: state.scanId,
      phase: state.phase,
      sequence: state.sequence,
      discoveredPages,
      totalPages,
      completedPages,
      failedPages,
      skippedPages,
      activePages,
      queuedPages,
      progressPercent,
      startedAt: state.startedAt,
      updatedAt: state.updatedAt,
      estimatedRemainingSeconds,
      estimateConfidence,
      etaMessageKey,
      etaRangeSeconds,
      activeUrls,
      attempt: state.attempt,
      storeHealthy,
    };
  }

  async initScan(
    scanId: string,
    opts: {
      startedAt?: string;
      maxPages: number;
      concurrency: number;
      selectedUrls?: string[];
      attempt?: number;
      phase?: ScanProgressPhase;
    }
  ): Promise<ScanProgressSnapshot> {
    return this.withLock(scanId, async () => {
      const nowMs = Date.now();
      const { state: existing } = await this.loadState(scanId);
      const attempt = opts.attempt ?? 1;
      const isFreshOrRetry = !existing || attempt > existing.attempt || existing.sequence === 0;

      const pageStates: Record<string, PageTrackEntry> = {};
      let discoveryClosed = false;
      let totalPages: number | null = null;

      if (opts.selectedUrls && opts.selectedUrls.length > 0) {
        for (const raw of opts.selectedUrls) {
          const u = safeNormalize(raw);
          if (!pageStates[u] && Object.keys(pageStates).length < opts.maxPages) {
            pageStates[u] = { status: 'queued' };
          }
        }
        discoveryClosed = true;
        totalPages = Object.keys(pageStates).length;
      }

      const nextState: InternalProgressState = {
        scanId,
        phase: opts.phase ?? (discoveryClosed ? 'scanning' : 'queued'),
        sequence: existing ? existing.sequence : 0,
        discoveryClosed,
        totalPages,
        maxPages: opts.maxPages,
        concurrency: Math.max(1, opts.concurrency),
        startedAt: isFreshOrRetry ? opts.startedAt || new Date(nowMs).toISOString() : existing.startedAt,
        updatedAt: new Date(nowMs).toISOString(),
        lastProgressAtMs: nowMs,
        pausedAtMs: null,
        totalPausedMs: 0,
        ewmaDurationMs: null,
        samplesMs: [],
        lastPercent: null,
        attempt,
        pageStates,
      };

      return this.saveAndBuild(nextState, nowMs);
    });
  }

  async setPhase(scanId: string, phase: ScanProgressPhase): Promise<ScanProgressSnapshot | null> {
    return this.withLock(scanId, async () => {
      const nowMs = Date.now();
      const { state } = await this.loadState(scanId);
      if (!state) return null;

      if (phase === 'paused' && state.pausedAtMs === null) {
        state.pausedAtMs = nowMs;
      } else if (phase !== 'paused' && state.pausedAtMs !== null) {
        state.totalPausedMs += Math.max(0, nowMs - state.pausedAtMs);
        state.pausedAtMs = null;
        state.lastProgressAtMs = nowMs;
      }

      state.phase = phase;
      return this.saveAndBuild(state, nowMs);
    });
  }

  async markDiscovered(scanId: string, rawUrl: string): Promise<ScanProgressSnapshot | null> {
    return this.withLock(scanId, async () => {
      const nowMs = Date.now();
      const { state } = await this.loadState(scanId);
      if (!state) return null;

      const url = safeNormalize(rawUrl);
      if (state.pageStates[url]) {
        return this.buildSnapshot(state, nowMs, true);
      }
      if (Object.keys(state.pageStates).length >= state.maxPages) {
        return this.buildSnapshot(state, nowMs, true);
      }

      state.pageStates[url] = { status: 'queued' };
      if (state.phase === 'queued') state.phase = 'discovering';
      if (state.discoveryClosed) {
        state.totalPages = Object.keys(state.pageStates).length;
      }
      state.lastProgressAtMs = nowMs;
      return this.saveAndBuild(state, nowMs);
    });
  }

  async closeDiscovery(scanId: string): Promise<ScanProgressSnapshot | null> {
    return this.withLock(scanId, async () => {
      const nowMs = Date.now();
      const { state } = await this.loadState(scanId);
      if (!state) return null;

      state.discoveryClosed = true;
      state.totalPages = Object.keys(state.pageStates).length;
      if (state.phase === 'discovering' || state.phase === 'queued') {
        state.phase = 'scanning';
      }
      state.lastProgressAtMs = nowMs;
      return this.saveAndBuild(state, nowMs);
    });
  }

  async markPageActive(scanId: string, rawUrl: string): Promise<ScanProgressSnapshot | null> {
    return this.withLock(scanId, async () => {
      const nowMs = Date.now();
      const { state } = await this.loadState(scanId);
      if (!state) return null;

      const url = safeNormalize(rawUrl);
      const existing = state.pageStates[url];
      if (existing && (existing.status === 'completed' || existing.status === 'failed' || existing.status === 'skipped')) {
        return this.buildSnapshot(state, nowMs, true);
      }

      state.pageStates[url] = {
        status: 'active',
        startedAtMs: existing?.startedAtMs ?? nowMs,
      };
      if (state.phase === 'queued' || state.phase === 'discovering') {
        state.phase = state.discoveryClosed ? 'scanning' : 'discovering';
      }
      state.lastProgressAtMs = nowMs;
      return this.saveAndBuild(state, nowMs);
    });
  }

  private async markPageTerminal(
    scanId: string,
    rawUrl: string,
    terminalStatus: 'completed' | 'failed' | 'skipped',
    explicitDurationMs?: number
  ): Promise<ScanProgressSnapshot | null> {
    return this.withLock(scanId, async () => {
      const nowMs = Date.now();
      const { state } = await this.loadState(scanId);
      if (!state) return null;

      const url = safeNormalize(rawUrl);
      const prev = state.pageStates[url];
      if (prev && (prev.status === 'completed' || prev.status === 'failed' || prev.status === 'skipped')) {
        // Idempotent: already terminal, never double-count
        return this.buildSnapshot(state, nowMs, true);
      }

      const rawDuration =
        explicitDurationMs ??
        (prev?.startedAtMs ? Math.max(500, nowMs - prev.startedAtMs - state.totalPausedMs) : undefined);

      state.pageStates[url] = {
        status: terminalStatus,
        startedAtMs: prev?.startedAtMs,
        completedAtMs: nowMs,
        durationMs: rawDuration,
      };

      if (rawDuration !== undefined && terminalStatus !== 'skipped') {
        const clamped = Math.min(MAX_SAMPLE_MS, Math.max(MIN_SAMPLE_MS, rawDuration));
        state.samplesMs = [...state.samplesMs.slice(-19), clamped];
        state.ewmaDurationMs =
          state.ewmaDurationMs === null
            ? clamped
            : Math.round(EWMA_ALPHA * clamped + (1 - EWMA_ALPHA) * state.ewmaDurationMs);
      }

      state.lastProgressAtMs = nowMs;
      return this.saveAndBuild(state, nowMs);
    });
  }

  async markPageCompleted(scanId: string, rawUrl: string, durationMs?: number) {
    return this.markPageTerminal(scanId, rawUrl, 'completed', durationMs);
  }

  async markPageFailed(scanId: string, rawUrl: string, durationMs?: number) {
    return this.markPageTerminal(scanId, rawUrl, 'failed', durationMs);
  }

  async markPageSkipped(scanId: string, rawUrl: string) {
    return this.markPageTerminal(scanId, rawUrl, 'skipped');
  }

  async getSnapshot(scanId: string): Promise<ScanProgressSnapshot | null> {
    const nowMs = Date.now();
    const adapter = await this.ensureAdapter();
    if (adapter) {
      try {
        const stateRaw = await adapter.get(progressStateRedisKey(scanId));
        if (stateRaw) {
          const state = JSON.parse(stateRaw) as InternalProgressState;
          this.localCache.set(scanId, state);
          return this.buildSnapshot(state, nowMs, true);
        }
        const snapRaw = await adapter.get(progressRedisKey(scanId));
        if (snapRaw) {
          return { ...(JSON.parse(snapRaw) as ScanProgressSnapshot), storeHealthy: true };
        }
      } catch (err) {
        this.logger.warn('Redis getSnapshot failed', {
          scanId,
          error: err instanceof Error ? err.message : 'Unknown',
        });
        const cached = this.localCache.get(scanId);
        return cached ? this.buildSnapshot(cached, nowMs, false) : null;
      }
    }
    const cached = this.localCache.get(scanId);
    return cached ? this.buildSnapshot(cached, nowMs, false) : null;
  }
}

export const scanProgressTracker = new ScanProgressTracker();
