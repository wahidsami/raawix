import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { API_URL, apiClient } from '../lib/api';
import { useLanguage } from '../hooks/useLanguage';
import { mergeProgressSnapshot, type ScanProgressSnapshot } from '../utils/scan-progress';
import {
  isScanStatusActive,
  normalizeSseScanEvent,
  operationalEventBus,
  type MonitoredOperationState,
  type RawSseScanEvent,
} from '../services/operational-events';
import { AnnouncementCoordinator } from '../services/announcement-coordinator';
import { dashboardSpeechService, type SpeakResult, type SpeechDeliveryState } from '../services/speech-service';
import {
  DEFAULT_SPOKEN_FEEDBACK_PREFERENCES,
  DEFAULT_VOICE_ASSISTANT_PREFERENCES,
  getCachedUserPreferences,
  normalizeClientPreferences,
  setCachedUserPreferences,
  type SpokenFeedbackPreferences,
  type UserPreferences,
  type VoiceAssistantPreferences,
} from '../services/user-preferences';

const RECONCILIATION_STORAGE_KEY = 'raawix_op_recon_v1';

interface PersistedScanReconciliation {
  lastSequence: number;
  lastPhase?: string;
  announcedStart: boolean;
  announcedTerminal: boolean;
}

function loadReconciliationMap(): Record<string, PersistedScanReconciliation> {
  try {
    const raw = sessionStorage.getItem(RECONCILIATION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveReconciliationMap(map: Record<string, PersistedScanReconciliation>): void {
  try {
    const entries = Object.entries(map).slice(-50);
    sessionStorage.setItem(RECONCILIATION_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

export interface ScanStreamState {
  rawEvents: RawSseScanEvent[];
  liveProgress: ScanProgressSnapshot | null;
  sseState: 'idle' | 'connected' | 'reconnecting';
  sseError: string | null;
}

export interface OperationalEventContextValue {
  accessibilityModeEnabled: boolean;
  operations: MonitoredOperationState[];
  activeOperations: MonitoredOperationState[];
  streamByScanId: Record<string, ScanStreamState>;
  preferences: SpokenFeedbackPreferences;
  voiceAssistant: VoiceAssistantPreferences;
  preferencesLoading: boolean;
  speechState: SpeechDeliveryState;
  lastAnnouncement: string;
  paused: boolean;
  muted: boolean;
  refreshActiveScans: () => Promise<void>;
  notifyScanCreated: (scanId: string, label?: string) => void;
  updatePreferences: (next: SpokenFeedbackPreferences) => Promise<SpokenFeedbackPreferences>;
  updateVoiceAssistant: (next: VoiceAssistantPreferences) => Promise<VoiceAssistantPreferences>;
  togglePauseAnnouncements: () => void;
  toggleMute: () => void;
  stopSpeaking: () => void;
  announceFocusGuidance: (id: string, text: string, localeOverride?: 'en' | 'ar') => boolean;
  speakReader: (text: string, localeOverride: 'en' | 'ar') => Promise<SpeakResult>;
  previewSpeech: (
    customText?: string,
    overrideOptions?: { language?: 'auto' | 'en' | 'ar'; rate?: number }
  ) => Promise<SpeakResult>;
  updateAccessibilityMode: (enabled: boolean) => Promise<boolean>;
}

const OperationalEventContext = createContext<OperationalEventContextValue | null>(null);

export function OperationalEventProvider({ children }: { children: React.ReactNode }) {
  const { language } = useLanguage();
  const dashboardLocale: 'en' | 'ar' = language === 'ar' ? 'ar' : 'en';

  const [preferences, setPreferences] = useState<SpokenFeedbackPreferences>(
    () => getCachedUserPreferences()?.spokenFeedback ?? DEFAULT_SPOKEN_FEEDBACK_PREFERENCES
  );
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [accessibilityModeEnabled, setAccessibilityModeEnabled] = useState(
    () => getCachedUserPreferences()?.accessibilityModeEnabled ?? false
  );
  const [operationsMap, setOperationsMap] = useState<Record<string, MonitoredOperationState>>({});
  const [streamByScanId, setStreamByScanId] = useState<Record<string, ScanStreamState>>({});
  const [speechState, setSpeechState] = useState<SpeechDeliveryState>(() => dashboardSpeechService.getState());
  const [lastAnnouncement, setLastAnnouncement] = useState('');
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(() => dashboardSpeechService.isMuted());
  const [voiceAssistant, setVoiceAssistant] = useState<VoiceAssistantPreferences>(
    () => getCachedUserPreferences()?.voiceAssistant ?? DEFAULT_VOICE_ASSISTANT_PREFERENCES
  );

  const eventSourcesRef = useRef<Map<string, EventSource>>(new Map());
  const reconnectTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const reconRef = useRef<Record<string, PersistedScanReconciliation>>(loadReconciliationMap());
  const coordinatorRef = useRef<AnnouncementCoordinator | null>(null);
  const preferencesRef = useRef<SpokenFeedbackPreferences>(preferences);
  const activePollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  preferencesRef.current = preferences;

  if (!coordinatorRef.current) {
    coordinatorRef.current = new AnnouncementCoordinator(preferences, {
      deliver: async (announcement) => {
        setLastAnnouncement(announcement.text);
        if (preferencesRef.current.enabled) {
          await dashboardSpeechService.speak(announcement.text, {
            locale: announcement.locale,
            rate: preferencesRef.current.rate,
          });
        }
      },
      stop: () => {
        dashboardSpeechService.stop();
      },
    });
  }

  useEffect(() => {
    const unsubSpeech = dashboardSpeechService.subscribe(setSpeechState);
    coordinatorRef.current?.resume();
    return () => {
      unsubSpeech();
      coordinatorRef.current?.dispose();
      for (const es of eventSourcesRef.current.values()) {
        es.close();
      }
      eventSourcesRef.current.clear();
      for (const t of reconnectTimersRef.current.values()) {
        clearTimeout(t);
      }
      reconnectTimersRef.current.clear();
      if (activePollTimerRef.current) {
        clearInterval(activePollTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    coordinatorRef.current?.setDashboardLocale(dashboardLocale);
  }, [dashboardLocale]);

  useEffect(() => {
    coordinatorRef.current?.updatePreferences(preferences);
  }, [preferences]);

  // Hydrate per-user preferences on mount
  useEffect(() => {
    let mounted = true;
    async function loadPrefs() {
      const token = apiClient.getToken();
      if (!token) {
        if (mounted) setPreferencesLoading(false);
        return;
      }
      try {
        const res = await apiClient.get<{ spokenFeedback?: SpokenFeedbackPreferences }>('/api/auth/me/preferences');
        const normalized = normalizeClientPreferences(res);
        setCachedUserPreferences(normalized);
        if (mounted) {
          setPreferences(normalized.spokenFeedback);
          setVoiceAssistant(normalized.voiceAssistant ?? DEFAULT_VOICE_ASSISTANT_PREFERENCES);
          setAccessibilityModeEnabled(normalized.accessibilityModeEnabled);
        }
      } catch {
        // Keep default disabled preferences if unavailable
      } finally {
        if (mounted) setPreferencesLoading(false);
      }
    }
    void loadPrefs();
    return () => {
      mounted = false;
    };
  }, []);

  const persistRecon = useCallback((scanId: string, patch: Partial<PersistedScanReconciliation>) => {
    const prev = reconRef.current[scanId] ?? {
      lastSequence: -1,
      announcedStart: false,
      announcedTerminal: false,
    };
    reconRef.current[scanId] = { ...prev, ...patch };
    saveReconciliationMap(reconRef.current);
  }, []);

  const closeStreamForScan = useCallback((scanId: string) => {
    const existing = eventSourcesRef.current.get(scanId);
    if (existing) {
      existing.close();
      eventSourcesRef.current.delete(scanId);
    }
    const timer = reconnectTimersRef.current.get(scanId);
    if (timer) {
      clearTimeout(timer);
      reconnectTimersRef.current.delete(scanId);
    }
  }, []);

  const ensureStreamForScan = useCallback(
    (scanId: string, label: string, attempt = 0) => {
      if (eventSourcesRef.current.has(scanId)) return;
      const token = apiClient.getToken();
      if (!token || typeof EventSource === 'undefined') return;

      const url = `${API_URL}/api/scans/${encodeURIComponent(scanId)}/events?token=${encodeURIComponent(token)}`;
      const es = new EventSource(url);
      eventSourcesRef.current.set(scanId, es);

      setStreamByScanId((prev) => ({
        ...prev,
        [scanId]: prev[scanId] ?? { rawEvents: [], liveProgress: null, sseState: 'reconnecting', sseError: null },
      }));

      es.onopen = () => {
        setStreamByScanId((prev) => ({
          ...prev,
          [scanId]: {
            ...(prev[scanId] ?? { rawEvents: [], liveProgress: null, sseError: null }),
            sseState: 'connected',
          },
        }));
      };

      es.onmessage = (message) => {
        try {
          const ev = JSON.parse(message.data) as RawSseScanEvent;
          if (ev.type === 'connected') {
            setStreamByScanId((prev) => ({
              ...prev,
              [scanId]: {
                ...(prev[scanId] ?? { rawEvents: [], liveProgress: null, sseError: null }),
                sseState: 'connected',
              },
            }));
            return;
          }

          const recon = reconRef.current[scanId] ?? {
            lastSequence: -1,
            announcedStart: false,
            announcedTerminal: false,
          };

          if (ev.type === 'scan_progress' && ev.progress) {
            const snap = ev.progress;
            setStreamByScanId((prev) => {
              const cur = prev[scanId] ?? { rawEvents: [], liveProgress: null, sseState: 'connected', sseError: null };
              return {
                ...prev,
                [scanId]: {
                  ...cur,
                  sseState: 'connected',
                  liveProgress: mergeProgressSnapshot(cur.liveProgress, snap),
                },
              };
            });

            // Drop replayed/stale snapshot sequences
            if (snap.sequence <= recon.lastSequence) {
              return;
            }

            const prevPhase = recon.lastPhase;
            persistRecon(scanId, { lastSequence: snap.sequence, lastPhase: snap.phase });

            const isTerminal = snap.phase === 'completed' || snap.phase === 'failed' || snap.phase === 'canceled';
            setOperationsMap((prev) => ({
              ...prev,
              [scanId]: {
                scanId,
                label: prev[scanId]?.label || label,
                status: isTerminal ? snap.phase : snap.phase === 'paused' ? 'paused' : 'running',
                phase: snap.phase,
                sequence: snap.sequence,
                progressPercent: snap.progressPercent,
                completedPages: snap.completedPages,
                totalPages: snap.totalPages,
                discoveredPages: snap.discoveredPages,
                requiresIntervention: snap.phase === 'paused',
                hasError: snap.phase === 'failed',
                updatedAt: snap.updatedAt,
              },
            }));

            const normalized = normalizeSseScanEvent(ev, label, prevPhase);
            if (normalized) {
              if (normalized.terminalState) {
                if (recon.announcedTerminal) return;
                persistRecon(scanId, { announcedTerminal: true });
                closeStreamForScan(scanId);
              }
              coordinatorRef.current?.ingestEvent(normalized);
            }
            return;
          }

          // Update raw event stream for ScanExecutionWorkspace
          setStreamByScanId((prev) => {
            const cur = prev[scanId] ?? { rawEvents: [], liveProgress: null, sseState: 'connected', sseError: null };
            return {
              ...prev,
              [scanId]: {
                ...cur,
                sseState: 'connected',
                sseError: ev.type === 'error' ? ev.message || cur.sseError : cur.sseError,
                rawEvents: [...cur.rawEvents.slice(-99), ev],
              },
            };
          });

          const normalized = normalizeSseScanEvent(ev, label, recon.lastPhase);
          if (normalized) {
            if (normalized.terminalState) {
              if (recon.announcedTerminal) return;
              persistRecon(scanId, { announcedTerminal: true });
              closeStreamForScan(scanId);
            }
            coordinatorRef.current?.ingestEvent(normalized);
          }
        } catch {
          // Ignore malformed SSE frames
        }
      };

      es.onerror = () => {
        es.close();
        eventSourcesRef.current.delete(scanId);
        setStreamByScanId((prev) => ({
          ...prev,
          [scanId]: {
            ...(prev[scanId] ?? { rawEvents: [], liveProgress: null, sseError: null }),
            sseState: 'reconnecting',
          },
        }));

        const delayMs = Math.min(15000, 2000 * Math.pow(2, attempt));
        const timer = setTimeout(() => {
          reconnectTimersRef.current.delete(scanId);
          // Re-verify scan is still active before reconnecting
          if (!reconRef.current[scanId]?.announcedTerminal) {
            ensureStreamForScan(scanId, label, attempt + 1);
          }
        }, delayMs);
        reconnectTimersRef.current.set(scanId, timer);
      };
    },
    [closeStreamForScan, persistRecon]
  );

  const refreshActiveScans = useCallback(async () => {
    if (!apiClient.getToken()) return;
    try {
      const data = await apiClient.get<{
        scans: Array<{
          scanId: string;
          name?: string | null;
          hostname?: string | null;
          seedUrl: string;
          status: string;
          startedAt?: string;
          completedAt?: string | null;
          updatedAt?: string | null;
          scanContext?: 'ON_THE_FLY' | 'ENTITY_PROPERTY' | 'LEGACY_UNCLASSIFIED';
          scanOrigin?: 'USER_DASHBOARD' | 'API_LEGACY' | 'PUBLIC_ASSESSMENT';
        }>;
      }>('/api/scans?limit=100');

      const scans = data.scans || [];
      const nextOps: Record<string, MonitoredOperationState> = {};
      const activeIds = new Set(scans.map((scan) => scan.scanId));

      for (const scanId of Array.from(eventSourcesRef.current.keys())) {
        if (!activeIds.has(scanId)) closeStreamForScan(scanId);
      }

      for (const scan of scans) {
        const label = scan.name || scan.hostname || scan.seedUrl || scan.scanId;
        const active = isScanStatusActive(scan.status);
        const recon = reconRef.current[scan.scanId];

        if (active) {
          nextOps[scan.scanId] = {
            scanId: scan.scanId,
            label,
            status: scan.status,
            phase: recon?.lastPhase,
            sequence: recon?.lastSequence ?? -1,
            progressPercent: null,
            completedPages: 0,
            totalPages: null,
            discoveredPages: 0,
            requiresIntervention: scan.status === 'paused',
            hasError: false,
            updatedAt: scan.updatedAt || scan.startedAt || new Date().toISOString(),
          };
          // Seed reconciliation record on initial discovery so historical scans don't re-announce start after refresh
          if (!recon) {
            persistRecon(scan.scanId, {
              lastSequence: -1,
              announcedStart: true,
              announcedTerminal: false,
            });
          }
          ensureStreamForScan(scan.scanId, label);
        } else {
          // Scan is terminal or non-running (awaiting selection/expired) on authoritative backend.
          closeStreamForScan(scan.scanId);

          // If this browser session was previously tracking this scan as active and it finished offline, announce once
          if (recon && !recon.announcedTerminal && scan.status !== 'awaiting_selection' && scan.status !== 'expired') {
            persistRecon(scan.scanId, { announcedTerminal: true });
            const terminalType =
              scan.status === 'failed'
                ? 'scan.failed'
                : scan.status === 'canceled'
                  ? 'scan.canceled'
                  : 'scan.completed';
            coordinatorRef.current?.ingestEvent({
              id: `${scan.scanId}:${terminalType}:reconcile`,
              type: terminalType,
              operationId: scan.scanId,
              source: 'reconcile',
              timestamp: scan.completedAt || new Date().toISOString(),
              priority: terminalType === 'scan.failed' ? 1 : 2,
              messageKey: `op.${terminalType}`,
              params: { scanId: scan.scanId, scanLabel: label },
              summarizable: false,
              requiresIntervention: false,
              terminalState:
                scan.status === 'failed' ? 'failed' : scan.status === 'canceled' ? 'canceled' : 'completed',
            });
          } else if (recon && (scan.status === 'awaiting_selection' || scan.status === 'expired')) {
            persistRecon(scan.scanId, { announcedTerminal: true });
          } else if (!recon) {
            // Historical completed scan discovered on startup: mark silently as known terminal
            coordinatorRef.current?.markOperationKnownState(scan.scanId, scan.status, true);
          }
        }
      }

      setOperationsMap(nextOps);
    } catch {
      // Ignore transient discovery errors
    }
  }, [closeStreamForScan, ensureStreamForScan, persistRecon]);

  // Initial scan discovery + periodic reconciliation while mounted
  useEffect(() => {
    void refreshActiveScans();
    activePollTimerRef.current = setInterval(() => {
      void refreshActiveScans();
    }, 10000);
    return () => {
      if (activePollTimerRef.current) {
        clearInterval(activePollTimerRef.current);
        activePollTimerRef.current = null;
      }
    };
  }, [refreshActiveScans]);

  // Subscribe to export, scan creation & API-level operational events
  useEffect(() => {
    return operationalEventBus.subscribe((event) => {
      if (event.type === 'scan.started' && event.source === 'api') {
        const label = String(event.params.scanLabel || event.operationId);
        persistRecon(event.operationId, { lastSequence: -1, announcedStart: true, announcedTerminal: false });
        setOperationsMap((prev) => ({
          ...prev,
          [event.operationId]: prev[event.operationId] ?? {
            scanId: event.operationId,
            label,
            status: 'queued',
            phase: 'queued',
            sequence: 0,
            progressPercent: 0,
            completedPages: 0,
            totalPages: null,
            discoveredPages: 0,
            requiresIntervention: false,
            hasError: false,
            updatedAt: event.timestamp,
          },
        }));
        ensureStreamForScan(event.operationId, label);
      }
      coordinatorRef.current?.ingestEvent(event);
    });
  }, [ensureStreamForScan, persistRecon]);

  // Keep coordinator synchronized with active operations
  const operations = useMemo(() => Object.values(operationsMap), [operationsMap]);
  const activeOperations = useMemo(
    () => operations.filter((op) => isScanStatusActive(op.status)),
    [operations]
  );

  useEffect(() => {
    coordinatorRef.current?.syncActiveOperations(activeOperations);
  }, [activeOperations]);

  const notifyScanCreated = useCallback(
    (scanId: string, label?: string) => {
      const resolvedLabel = label || scanId;
      persistRecon(scanId, { lastSequence: -1, announcedStart: true, announcedTerminal: false });
      setOperationsMap((prev) => ({
        ...prev,
        [scanId]: {
          scanId,
          label: resolvedLabel,
          status: 'queued',
          phase: 'queued',
          sequence: 0,
          progressPercent: 0,
          completedPages: 0,
          totalPages: null,
          discoveredPages: 0,
          requiresIntervention: false,
          hasError: false,
          updatedAt: new Date().toISOString(),
        },
      }));
      ensureStreamForScan(scanId, resolvedLabel);
      coordinatorRef.current?.ingestEvent({
        id: `${scanId}:scan.started:created`,
        type: 'scan.started',
        operationId: scanId,
        source: 'api',
        timestamp: new Date().toISOString(),
        priority: 4,
        messageKey: 'op.scan.started',
        params: { scanId, scanLabel: resolvedLabel, phase: 'queued' },
        summarizable: false,
        requiresIntervention: false,
      });
    },
    [ensureStreamForScan, persistRecon]
  );

  const updateVoiceAssistant = useCallback(async (next: VoiceAssistantPreferences) => {
    const res = await apiClient.put<{ voiceAssistant: VoiceAssistantPreferences }>('/api/auth/me/preferences', {
      accessibilityModeEnabled,
      spokenFeedback: preferencesRef.current,
      voiceAssistant: next,
    });
    const normalized = normalizeClientPreferences(res);
    setCachedUserPreferences(normalized);
    setPreferences(normalized.spokenFeedback);
    const saved = normalized.voiceAssistant ?? DEFAULT_VOICE_ASSISTANT_PREFERENCES;
    setVoiceAssistant(saved);
    return saved;
  }, [accessibilityModeEnabled]);

  const updateAccessibilityMode = useCallback(async (enabled: boolean) => {
    const res = await apiClient.put<UserPreferences>('/api/auth/me/preferences', {
      accessibilityModeEnabled: enabled,
      spokenFeedback: preferencesRef.current,
      voiceAssistant,
    });
    const normalized = normalizeClientPreferences(res);
    setCachedUserPreferences(normalized);
    setAccessibilityModeEnabled(normalized.accessibilityModeEnabled);
    setPreferences(normalized.spokenFeedback);
    setVoiceAssistant(normalized.voiceAssistant ?? DEFAULT_VOICE_ASSISTANT_PREFERENCES);
    if (!normalized.accessibilityModeEnabled) dashboardSpeechService.stop();
    return normalized.accessibilityModeEnabled;
  }, [voiceAssistant]);

  const updatePreferences = useCallback(async (next: SpokenFeedbackPreferences) => {
    const res = await apiClient.put<{ spokenFeedback: SpokenFeedbackPreferences }>('/api/auth/me/preferences', {
      accessibilityModeEnabled,
      spokenFeedback: next,
    });
    const normalized = normalizeClientPreferences(res);
    setCachedUserPreferences(normalized);
    setPreferences(normalized.spokenFeedback);
    return normalized.spokenFeedback;
  }, [accessibilityModeEnabled]);

  const togglePauseAnnouncements = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      coordinatorRef.current?.setPaused(next);
      return next;
    });
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      dashboardSpeechService.setMuted(next);
      return next;
    });
  }, []);

  const stopSpeaking = useCallback(() => {
    dashboardSpeechService.stop();
  }, []);

  const announceFocusGuidance = useCallback(
    (id: string, text: string, localeOverride?: 'en' | 'ar') => {
      if (!accessibilityModeEnabled) return false;
      return coordinatorRef.current?.enqueueFocusGuidance(id, text, localeOverride) ?? false;
    },
    [accessibilityModeEnabled]
  );

  const speakReader = useCallback(async (text: string, localeOverride: 'en' | 'ar') => {
    if (!accessibilityModeEnabled) return 'cancelled';
    return dashboardSpeechService.speak(text, {
      locale: localeOverride,
      rate: preferencesRef.current.rate,
    });
  }, [accessibilityModeEnabled]);

  const previewSpeech = useCallback(
    async (customText?: string, overrideOptions?: { language?: 'auto' | 'en' | 'ar'; rate?: number }) => {
      const langPref = overrideOptions?.language ?? preferences.language;
      const ratePref = overrideOptions?.rate ?? preferences.rate;
      const resolvedLocale: 'en' | 'ar' = langPref === 'auto' ? dashboardLocale : langPref;
      const sample =
        customText ||
        (resolvedLocale === 'ar'
          ? 'راوي إكس جاهز. التوجيه الصوتي لإمكانية الوصول مفعّل ويعمل بنجاح.'
          : 'Raawi X is ready. Voice guidance is active.');
      setLastAnnouncement(sample);
      return dashboardSpeechService.speak(sample, {
        locale: resolvedLocale,
        rate: ratePref,
      });
    },
    [dashboardLocale, preferences.language, preferences.rate]
  );

  const value: OperationalEventContextValue = {
    accessibilityModeEnabled,
    operations,
    activeOperations,
    streamByScanId,
    preferences,
    voiceAssistant,
    preferencesLoading,
    speechState,
    lastAnnouncement,
    paused,
    muted,
    refreshActiveScans,
    notifyScanCreated,
    updatePreferences,
    updateAccessibilityMode,
    updateVoiceAssistant,
    togglePauseAnnouncements,
    toggleMute,
    stopSpeaking,
    announceFocusGuidance,
    speakReader,
    previewSpeech,
  };

  return (
    <OperationalEventContext.Provider value={value}>
      {/* Single centralized live region when TTS is disabled (prevents dual-audio collision when TTS is active) */}
      {!preferences.enabled && (
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {lastAnnouncement}
        </div>
      )}
      {children}
    </OperationalEventContext.Provider>
  );
}

export function useOperationalEvents(): OperationalEventContextValue {
  const ctx = useContext(OperationalEventContext);
  if (!ctx) {
    throw new Error('useOperationalEvents must be used within OperationalEventProvider');
  }
  return ctx;
}

export function useOptionalOperationalEvents(): OperationalEventContextValue | null {
  return useContext(OperationalEventContext);
}
