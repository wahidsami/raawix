import type { ScanProgressSnapshot } from '../utils/scan-progress';

export type NormalizedOperationalEventType =
  | 'scan.started'
  | 'scan.phase_changed'
  | 'scan.progress'
  | 'scan.completed'
  | 'scan.failed'
  | 'scan.canceled'
  | 'scan.checkpoint'
  | 'export.started'
  | 'export.completed'
  | 'export.failed'
  | 'auth.expired'
  | 'permission.denied'
  | 'validation.failed'
  | 'system.warning';

/** Lower number = higher priority (1 = immediate critical errors, 6 = scheduled progress summary). */
export type OperationalPriority = 1 | 2 | 3 | 4 | 5 | 6;

export type OperationalEventSource = 'sse' | 'poll' | 'export' | 'api' | 'reconcile';

export type OperationalTerminalState = 'completed' | 'failed' | 'canceled';

export interface NormalizedOperationalEvent {
  id: string;
  type: NormalizedOperationalEventType;
  operationId: string;
  source: OperationalEventSource;
  sequence?: number;
  timestamp: string;
  priority: OperationalPriority;
  messageKey: string;
  params: Record<string, string | number | boolean | null | undefined>;
  summarizable: boolean;
  requiresIntervention: boolean;
  terminalState?: OperationalTerminalState;
}

export interface MonitoredOperationState {
  scanId: string;
  label: string;
  status: string;
  phase?: string;
  sequence: number;
  progressPercent: number | null;
  completedPages: number;
  totalPages: number | null;
  discoveredPages: number;
  requiresIntervention: boolean;
  hasError: boolean;
  errorMessage?: string;
  updatedAt: string;
}

export const ACTIVE_SCAN_STATUSES = ['queued', 'discovering', 'running', 'paused'] as const;

export function isScanStatusActive(status: string | undefined | null): boolean {
  if (!status) return false;
  return (ACTIVE_SCAN_STATUSES as readonly string[]).includes(status.toLowerCase());
}

export function getPriorityForEventType(type: NormalizedOperationalEventType): OperationalPriority {
  switch (type) {
    case 'scan.failed':
    case 'export.failed':
    case 'auth.expired':
    case 'permission.denied':
    case 'validation.failed':
    case 'system.warning':
      return 1;
    case 'scan.completed':
    case 'export.completed':
    case 'scan.canceled':
      return 2;
    case 'scan.checkpoint':
      return 3;
    case 'scan.started':
    case 'export.started':
      return 4;
    case 'scan.phase_changed':
      return 5;
    case 'scan.progress':
    default:
      return 6;
  }
}

export interface RawSseScanEvent {
  type: string;
  scanId?: string;
  timestamp?: string;
  message?: string;
  url?: string;
  pageNumber?: number;
  progress?: ScanProgressSnapshot;
  totals?: { pages?: number; fails?: number; needsReview?: number; assistivePages?: number; scanned?: number };
  checkpoint?: { kind?: string; checkpointHeading?: string | null };
}

export function normalizeSseScanEvent(
  ev: RawSseScanEvent,
  scanLabel: string,
  prevPhase?: string
): NormalizedOperationalEvent | null {
  const scanId = ev.scanId || '';
  const timestamp = ev.timestamp || new Date().toISOString();
  if (!scanId) return null;

  if (ev.type === 'discovery_done' || ev.type === 'discovery_completed_state') {
    return null;
  }

  if (ev.type === 'discovery_failed') {
    return {
      id: `${scanId}:${ev.type}:${timestamp}`,
      type: 'scan.failed',
      operationId: scanId,
      source: 'sse',
      timestamp,
      priority: 1,
      messageKey: 'op.scan.failed',
      params: { scanId, scanLabel, message: ev.message || '' },
      summarizable: false,
      requiresIntervention: false,
      terminalState: 'failed',
    };
  }

  if (ev.type === 'discovery_expired') {
    return null;
  }

  if (ev.type === 'scan_progress' && ev.progress) {
    const snap = ev.progress;
    if (snap.phase === 'completed') {
      return {
        id: `${scanId}:scan.completed:${snap.sequence}`,
        type: 'scan.completed',
        operationId: scanId,
        source: 'sse',
        sequence: snap.sequence,
        timestamp: snap.updatedAt || timestamp,
        priority: 2,
        messageKey: 'op.scan.completed',
        params: {
          scanId,
          scanLabel,
          completedPages: snap.completedPages,
          totalPages: snap.totalPages ?? snap.discoveredPages,
        },
        summarizable: false,
        requiresIntervention: false,
        terminalState: 'completed',
      };
    }
    if (snap.phase === 'failed') {
      return {
        id: `${scanId}:scan.failed:${snap.sequence}`,
        type: 'scan.failed',
        operationId: scanId,
        source: 'sse',
        sequence: snap.sequence,
        timestamp: snap.updatedAt || timestamp,
        priority: 1,
        messageKey: 'op.scan.failed',
        params: { scanId, scanLabel },
        summarizable: false,
        requiresIntervention: false,
        terminalState: 'failed',
      };
    }
    if (snap.phase === 'canceled') {
      return {
        id: `${scanId}:scan.canceled:${snap.sequence}`,
        type: 'scan.canceled',
        operationId: scanId,
        source: 'sse',
        sequence: snap.sequence,
        timestamp: snap.updatedAt || timestamp,
        priority: 2,
        messageKey: 'op.scan.canceled',
        params: { scanId, scanLabel },
        summarizable: false,
        requiresIntervention: false,
        terminalState: 'canceled',
      };
    }
    if (snap.phase === 'paused') {
      return {
        id: `${scanId}:scan.checkpoint:${snap.sequence}`,
        type: 'scan.checkpoint',
        operationId: scanId,
        source: 'sse',
        sequence: snap.sequence,
        timestamp: snap.updatedAt || timestamp,
        priority: 3,
        messageKey: 'op.scan.checkpoint',
        params: { scanId, scanLabel },
        summarizable: true,
        requiresIntervention: true,
      };
    }
    if (prevPhase && snap.phase !== prevPhase) {
      return {
        id: `${scanId}:scan.phase_changed:${snap.phase}:${snap.sequence}`,
        type: 'scan.phase_changed',
        operationId: scanId,
        source: 'sse',
        sequence: snap.sequence,
        timestamp: snap.updatedAt || timestamp,
        priority: 5,
        messageKey: 'op.scan.phaseChanged',
        params: {
          scanId,
          scanLabel,
          phase: snap.phase,
          previousPhase: prevPhase,
          completedPages: snap.completedPages,
          totalPages: snap.totalPages,
          progressPercent: snap.progressPercent,
        },
        summarizable: true,
        requiresIntervention: false,
      };
    }
    return {
      id: `${scanId}:scan.progress:${snap.sequence}`,
      type: 'scan.progress',
      operationId: scanId,
      source: 'sse',
      sequence: snap.sequence,
      timestamp: snap.updatedAt || timestamp,
      priority: 6,
      messageKey: 'op.scan.progress',
      params: {
        scanId,
        scanLabel,
        phase: snap.phase,
        completedPages: snap.completedPages,
        totalPages: snap.totalPages,
        progressPercent: snap.progressPercent,
      },
      summarizable: true,
      requiresIntervention: false,
    };
  }

  if (ev.type === 'scan_done' && !(ev as RawSseScanEvent & { discoveredUrls?: string[] }).discoveredUrls) {
    return {
      id: `${scanId}:scan.completed:event:${timestamp}`,
      type: 'scan.completed',
      operationId: scanId,
      source: 'sse',
      timestamp,
      priority: 2,
      messageKey: 'op.scan.completed',
      params: {
        scanId,
        scanLabel,
        pages: ev.totals?.pages ?? 0,
        fails: ev.totals?.fails ?? 0,
        needsReview: ev.totals?.needsReview ?? 0,
      },
      summarizable: false,
      requiresIntervention: false,
      terminalState: 'completed',
    };
  }

  if (ev.type === 'scan_canceled') {
    return {
      id: `${scanId}:scan.canceled:event:${timestamp}`,
      type: 'scan.canceled',
      operationId: scanId,
      source: 'sse',
      timestamp,
      priority: 2,
      messageKey: 'op.scan.canceled',
      params: { scanId, scanLabel, message: ev.message || '' },
      summarizable: false,
      requiresIntervention: false,
      terminalState: 'canceled',
    };
  }

  if (ev.type === 'manual_checkpoint') {
    return {
      id: `${scanId}:scan.checkpoint:event:${timestamp}`,
      type: 'scan.checkpoint',
      operationId: scanId,
      source: 'sse',
      timestamp,
      priority: 3,
      messageKey: 'op.scan.checkpoint',
      params: {
        scanId,
        scanLabel,
        checkpointHeading: ev.checkpoint?.checkpointHeading || '',
        message: ev.message || '',
      },
      summarizable: true,
      requiresIntervention: true,
    };
  }

  if (ev.type === 'error') {
    return {
      id: `${scanId}:scan.error:${timestamp}:${ev.message || ''}`,
      type: 'system.warning',
      operationId: scanId,
      source: 'sse',
      timestamp,
      priority: 1,
      messageKey: 'op.scan.error',
      params: {
        scanId,
        scanLabel,
        message: ev.message || '',
      },
      summarizable: false,
      requiresIntervention: false,
    };
  }

  return null;
}

type OperationalEventListener = (event: NormalizedOperationalEvent) => void;

class OperationalEventBus {
  private listeners = new Set<OperationalEventListener>();

  subscribe(listener: OperationalEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: NormalizedOperationalEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate listener failures
      }
    }
  }
}

export const operationalEventBus = new OperationalEventBus();
