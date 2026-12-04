import type { TFunction } from 'i18next';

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
  attempt?: number;
  storeHealthy?: boolean;
}

export function mergeProgressSnapshot(
  current: ScanProgressSnapshot | null,
  incoming: ScanProgressSnapshot | null | undefined
): ScanProgressSnapshot | null {
  if (!incoming) return current;
  if (!current) return incoming;
  if (incoming.sequence > current.sequence) return incoming;
  // Always accept authoritative terminal completion if status flipped
  if (incoming.phase === 'completed' && current.phase !== 'completed') return incoming;
  return current;
}

export function resolveEffectiveProgressPercent(
  status: string,
  progress: ScanProgressSnapshot | null
): number | null {
  const normalizedStatus = (status || '').toLowerCase();
  if (normalizedStatus === 'completed') return 100;
  if (!progress) return null;
  if (progress.phase === 'completed' && normalizedStatus !== 'completed') {
    // Never show 100% until persisted scan status is completed
    return 95;
  }
  if (progress.progressPercent === null) return null;
  return Math.min(95, Math.max(0, progress.progressPercent));
}

export function formatEtaLabel(
  status: string,
  progress: ScanProgressSnapshot | null,
  t: TFunction
): string | null {
  const normalizedStatus = (status || '').toLowerCase();
  if (normalizedStatus === 'completed' || normalizedStatus === 'failed' || normalizedStatus === 'canceled') {
    return null;
  }
  if (normalizedStatus === 'paused' || progress?.etaMessageKey === 'paused') {
    return t('scanExecution.etaPaused');
  }
  if (!progress || progress.totalPages === null || progress.etaMessageKey === 'calculating') {
    return t('scanExecution.etaCalculating');
  }
  if (progress.etaMessageKey === 'stalled') {
    return t('scanExecution.etaStalled');
  }
  if (progress.etaMessageKey === 'finalizing') {
    return t('scanExecution.etaFinalizing');
  }
  if (progress.etaMessageKey === 'less_than_15s') {
    return t('scanExecution.etaLessThan15s');
  }
  if (progress.etaMessageKey === 'range' && progress.etaRangeSeconds) {
    const [minSec, maxSec] = progress.etaRangeSeconds;
    const minMin = Math.max(1, Math.round(minSec / 60));
    const maxMin = Math.max(minMin + 1, Math.round(maxSec / 60));
    return t('scanExecution.etaRangeMinutes', { min: minMin, max: maxMin });
  }
  const sec = progress.estimatedRemainingSeconds ?? 0;
  if (sec < 60) {
    const rounded = Math.max(15, Math.round(sec / 15) * 15);
    return t('scanExecution.etaAboutSeconds', { count: rounded });
  }
  const mins = Math.max(1, Math.round(sec / 60));
  return t('scanExecution.etaAboutMinutes', { count: mins });
}
