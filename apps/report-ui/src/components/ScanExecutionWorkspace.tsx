import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { useLanguage } from '../hooks/useLanguage';
import { useOptionalOperationalEvents } from '../context/OperationalEventContext';
import { PageContainer } from './ui/PageContainer';
import { PageHeader } from './ui/PageHeader';
import { SectionHeader } from './ui/SectionHeader';
import { StatusBadge } from './ui/StatusBadge';
import { AlertBanner } from './ui/AlertBanner';
import { Tabs } from './ui/Tabs';
import { Modal } from './ui/Modal';
import { formatDateTime } from '../utils/date-format';
import { getScanDisplayName, getScanWebsiteLabel } from '../utils/scan-display';
import { deriveExecutionStages } from '../utils/scan-execution';
import {
  buildPageDiscoveryTree,
  flattenPageTree,
  type PageDiscoveryNode,
  type RawScanEventInput,
} from '../utils/scan-tree';
import { formatSimpleActivityEvent } from '../utils/scan-events-i18n';
import {
  formatEtaLabel,
  mergeProgressSnapshot,
  resolveEffectiveProgressPercent,
  type ScanProgressSnapshot,
} from '../utils/scan-progress';
import {
  Activity,
  XCircle,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  PlusCircle,
  StopCircle,
  ArrowLeft,
  ArrowRight,
  Ban,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Camera,
  Maximize2,
  Terminal,
  GitBranch,
  FileText,
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export interface ExecutionScanDetail {
  scanId: string;
  name?: string | null;
  hostname?: string | null;
  seedUrl: string;
  status: string;
  startedAt: string;
  completedAt?: string;
  error?: string | null;
  property?: {
    id: string;
    domain: string;
    displayNameEn?: string;
    displayNameAr?: string;
  };
  pages?: Array<{
    pageNumber: number;
    url: string;
    title?: string;
    screenshotPath?: string;
    layer1?: { count?: number };
    layer2?: { count?: number };
  }>;
  manualCheckpoint?: {
    message?: string;
    pageUrl?: string;
  } | null;
  progress?: ScanProgressSnapshot | null;
}

interface ScanExecutionWorkspaceProps {
  scanDetail: ExecutionScanDetail;
  onRefreshDetail: () => Promise<void> | void;
  onCancelScan?: () => Promise<void>;
  onViewResults?: () => void;
  pollWarning?: boolean;
}

function formatElapsed(startedAt: string | undefined, nowMs: number, endAt?: string): string {
  if (!startedAt) return '00:00';
  const startMs = new Date(startedAt).getTime();
  if (Number.isNaN(startMs)) return '00:00';
  const endMs = endAt && !Number.isNaN(new Date(endAt).getTime()) ? new Date(endAt).getTime() : nowMs;
  const totalSec = Math.max(0, Math.floor((endMs - startMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function normalizeArtifactKey(artifactPath: string, scanId: string): string {
  const slashNormalized = artifactPath.trim().replace(/\\/g, '/');
  const pagesIdx = slashNormalized.toLowerCase().lastIndexOf('/pages/');
  if (pagesIdx !== -1) {
    return slashNormalized.slice(pagesIdx + 1);
  }
  const marker = `/${scanId}/`;
  const scanIdx = slashNormalized.indexOf(marker);
  if (scanIdx !== -1) {
    return slashNormalized.slice(scanIdx + marker.length).replace(/^\/+/, '');
  }
  return slashNormalized.replace(/^\/+/, '');
}

function buildAuthenticatedScreenshotUrl(scanId: string, node: PageDiscoveryNode): string | null {
  if (node.screenshotPath) {
    const clean = normalizeArtifactKey(node.screenshotPath, scanId);
    return `${API_URL}/api/scan/${encodeURIComponent(scanId)}/artifact/${clean}`;
  }
  if (node.screenshotReady && typeof node.pageNumber === 'number') {
    return `${API_URL}/api/scan/${encodeURIComponent(scanId)}/artifact/pages/${node.pageNumber}/screenshot.png`;
  }
  return null;
}

function AuthenticatedScreenshotPreview({
  artifactUrl,
  alt,
  unavailableLabel,
  errorLabel,
  inspectLabel,
}: {
  artifactUrl: string | null;
  alt: string;
  unavailableLabel: string;
  errorLabel: string;
  inspectLabel: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    if (!artifactUrl) {
      setBlobUrl(null);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    const load = async () => {
      try {
        setLoading(true);
        setFailed(false);
        const token = apiClient.getToken();
        const res = await fetch(artifactUrl, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (blob.size === 0) throw new Error('Empty screenshot');
        createdUrl = URL.createObjectURL(blob);
        if (!cancelled) setBlobUrl(createdUrl);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [artifactUrl]);

  if (!artifactUrl) {
    return (
      <div className="p-4 rounded-md border border-dashed border-border text-xs text-muted-foreground flex items-center gap-2">
        <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{unavailableLabel}</span>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-6 rounded-md border border-border bg-muted/30 flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-hidden="true" />
      </div>
    );
  }

  if (failed || !blobUrl) {
    return (
      <div className="p-4 rounded-md border border-border bg-muted/30 text-xs text-muted-foreground flex items-center gap-2">
        <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{errorLabel}</span>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-2">
        <div className="relative rounded-md border border-border overflow-hidden bg-muted/20">
          <img
            src={blobUrl}
            alt={alt}
            className="w-full max-h-64 object-contain cursor-pointer"
            onClick={() => setLightboxOpen(true)}
          />
        </div>
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
        >
          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{inspectLabel}</span>
        </button>
      </div>

      <Modal open={lightboxOpen} onClose={() => setLightboxOpen(false)} title={alt} size="xl">
        <div className="flex justify-center">
          <img src={blobUrl} alt={alt} className="max-w-full h-auto rounded border border-border" />
        </div>
      </Modal>
    </>
  );
}

export function ScanExecutionWorkspace({
  scanDetail,
  onRefreshDetail,
  onCancelScan,
  onViewResults,
  pollWarning = false,
}: ScanExecutionWorkspaceProps) {
  const { t } = useTranslation();
  const { isRTL, language } = useLanguage();
  const locale = language === 'ar' ? 'ar' : 'en';
  const navigate = useNavigate();
  const operationalEvents = useOptionalOperationalEvents();
  const centralStream = operationalEvents?.streamByScanId[scanDetail.scanId];

  const status = (scanDetail.status || 'queued').toLowerCase();
  const isActive = ['queued', 'discovering', 'running', 'paused'].includes(status);

  // View mode preserved across polling and SSE updates; Simple View is default
  const [viewMode, setViewMode] = useState<'simple' | 'technical'>('simple');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [canceling, setCanceling] = useState(false);

  // Real SSE state & raw events (falls back to local state only when rendered outside OperationalEventProvider)
  const [localSseState, setLocalSseState] = useState<'connecting' | 'connected' | 'reconnecting' | 'idle'>(
    isActive ? 'connecting' : 'idle'
  );
  const [localRawEvents, setLocalRawEvents] = useState<RawScanEventInput[]>([]);
  const [localSseError, setLocalSseError] = useState<string | null>(null);
  const [localLiveProgress, setLocalLiveProgress] = useState<ScanProgressSnapshot | null>(scanDetail.progress ?? null);

  const sseState = centralStream ? centralStream.sseState : localSseState;
  const rawEvents = centralStream ? (centralStream.rawEvents as RawScanEventInput[]) : localRawEvents;
  const sseError = centralStream ? centralStream.sseError : localSseError;
  const liveProgress = centralStream?.liveProgress ?? localLiveProgress;
  const setLiveProgress = setLocalLiveProgress;
  const setSseState = setLocalSseState;
  const setRawEvents = setLocalRawEvents;
  const setSseError = setLocalSseError;
  const lastCentralEventCountRef = useRef(0);
  const [politeAnnouncement, setPoliteAnnouncement] = useState('');
  const [urgentAnnouncement, setUrgentAnnouncement] = useState('');
  const lastAnnouncedRef = useRef<{ scanId: string; status: string; phase: string } | null>(null);

  // Deduplicated native live announcements on meaningful SSE status/phase transitions
  useEffect(() => {
    const currentPhase = (liveProgress?.phase || status).toLowerCase();
    const prev = lastAnnouncedRef.current;

    if (!prev || prev.scanId !== scanDetail.scanId) {
      lastAnnouncedRef.current = { scanId: scanDetail.scanId, status, phase: currentPhase };
      if (['queued', 'discovering', 'running'].includes(status)) {
        setPoliteAnnouncement(
          isRTL ? 'بدأ الفحص بنجاح.' : 'Your scan has started successfully.'
        );
      }
      return;
    }

    if (prev.status === status && prev.phase === currentPhase) {
      return;
    }

    lastAnnouncedRef.current = { scanId: scanDetail.scanId, status, phase: currentPhase };

    if (status === 'completed') {
      setPoliteAnnouncement(
        isRTL ? 'اكتمل الفحص بنجاح. التقرير جاهز.' : 'Your scan has completed successfully. The report is ready.'
      );
    } else if (status === 'failed') {
      setUrgentAnnouncement(
        isRTL
          ? 'فشل الفحص. افتح تفاصيل الفحص لمعرفة سبب الخطأ.'
          : 'Your scan has failed. Open scan details to understand the error.'
      );
    } else if (status === 'paused') {
      setUrgentAnnouncement(
        isRTL
          ? 'الفحص بانتظار إجراء. يلزم إتمام المصادقة أو التحقق.'
          : 'Your scan is waiting for an action. Authentication or verification is required.'
      );
    } else if (status === 'canceled') {
      setPoliteAnnouncement(isRTL ? 'تم إلغاء الفحص.' : 'Your scan has been canceled.');
    } else if (prev.phase !== currentPhase) {
      const phaseLabel =
        currentPhase === 'discovering'
          ? isRTL ? 'اكتشاف الصفحات' : 'discovery'
          : currentPhase === 'scanning' || currentPhase === 'running'
            ? isRTL ? 'فحص الصفحات' : 'page scanning'
            : currentPhase === 'evaluating'
              ? isRTL ? 'تقييم المعايير' : 'evaluation'
              : currentPhase === 'finalizing'
                ? isRTL ? 'إعداد التقرير النهائي' : 'finalizing'
                : currentPhase;
      setPoliteAnnouncement(
        isRTL ? `انتقل الفحص إلى مرحلة ${phaseLabel}.` : `Your scan has moved to the ${phaseLabel} phase.`
      );
    }
  }, [scanDetail.scanId, status, liveProgress?.phase, isRTL]);

  // Hydrate / merge authoritative snapshot from polling detail API
  useEffect(() => {
    if (scanDetail.progress) {
      setLiveProgress((prev) => mergeProgressSnapshot(prev, scanDetail.progress));
    }
  }, [scanDetail.progress]);

  // Page tree UI state
  const [expandedUrls, setExpandedUrls] = useState<Record<string, boolean>>({});
  const [selectedPageUrl, setSelectedPageUrl] = useState<string | null>(null);

  // Elapsed timer while scan is active
  useEffect(() => {
    if (!isActive) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isActive]);

  // Trigger detail refresh when centralized stream delivers page/terminal events
  useEffect(() => {
    if (!centralStream) return;
    const events = centralStream.rawEvents;
    if (events.length <= lastCentralEventCountRef.current) {
      lastCentralEventCountRef.current = events.length;
      return;
    }
    const newEvents = events.slice(lastCentralEventCountRef.current);
    lastCentralEventCountRef.current = events.length;
    if (
      newEvents.some((ev) =>
        ['error', 'page_done', 'screenshot_ready', 'scan_done', 'scan_canceled', 'manual_checkpoint', 'discovery_done', 'discovery_failed', 'discovery_expired', 'discovery_completed_state'].includes(ev.type)
      )
    ) {
      void onRefreshDetail();
    }
  }, [centralStream, onRefreshDetail]);

  // Subscribe to existing SSE /api/scans/:scanId/events stream ONLY if outside OperationalEventProvider
  useEffect(() => {
    if (operationalEvents) {
      return;
    }
    if (!isActive || !scanDetail.scanId) {
      setSseState('idle');
      return;
    }
    const token = apiClient.getToken();
    if (!token || typeof EventSource === 'undefined') {
      setSseState('reconnecting');
      return;
    }

    const url = `${API_URL}/api/scans/${encodeURIComponent(scanDetail.scanId)}/events?token=${encodeURIComponent(token)}`;
    let es: EventSource | null = null;
    setSseState('connecting');

    try {
      es = new EventSource(url);
      es.onopen = () => {
        setSseState('connected');
      };
      es.onmessage = (msg) => {
        try {
          const ev = JSON.parse(msg.data) as RawScanEventInput & { progress?: ScanProgressSnapshot };
          if (!ev || !ev.type) return;
          if (ev.type === 'connected') {
            setSseState('connected');
            return;
          }
          if (ev.type === 'scan_progress' && ev.progress) {
            setLiveProgress((prev) => mergeProgressSnapshot(prev, ev.progress));
            return;
          }

          setRawEvents((prev) => [...prev.slice(-99), ev]);

          if (ev.type === 'error') {
            setSseError(ev.message || null);
            void onRefreshDetail();
          } else if (
            ev.type === 'page_done' ||
            ev.type === 'screenshot_ready' ||
            ev.type === 'scan_done' ||
            ev.type === 'scan_canceled' ||
            ev.type === 'manual_checkpoint' ||
            ev.type === 'discovery_done' ||
            ev.type === 'discovery_failed' ||
            ev.type === 'discovery_expired' ||
            ev.type === 'discovery_completed_state'
          ) {
            void onRefreshDetail();
          }
        } catch {
          // Ignore malformed event payloads
        }
      };
      es.onerror = () => {
        setSseState('reconnecting');
        es?.close();
      };
    } catch {
      setSseState('reconnecting');
    }

    return () => {
      es?.close();
    };
  }, [isActive, scanDetail.scanId, operationalEvents]);

  // Derive discovery tree and counters strictly from real SSE events + persisted pages
  const pageTree = useMemo(
    () => buildPageDiscoveryTree(rawEvents, scanDetail.pages || []),
    [rawEvents, scanDetail.pages]
  );
  const flatNodes = useMemo(() => flattenPageTree(pageTree), [pageTree]);

  // Auto-select first discovered/persisted page in Technical View if none selected
  useEffect(() => {
    if (!selectedPageUrl && flatNodes.length > 0) {
      setSelectedPageUrl(flatNodes[0].url);
    }
  }, [selectedPageUrl, flatNodes]);

  const selectedNode = useMemo(
    () => flatNodes.find((n) => n.url === selectedPageUrl) || null,
    [flatNodes, selectedPageUrl]
  );

  const currentUrl = useMemo(() => {
    for (let i = rawEvents.length - 1; i >= 0; i--) {
      if (rawEvents[i].type === 'page_started' && rawEvents[i].url) {
        return rawEvents[i].url!;
      }
    }
    return null;
  }, [rawEvents]);

  const currentLayer = useMemo(() => {
    for (let i = rawEvents.length - 1; i >= 0; i--) {
      const ev = rawEvents[i];
      if (ev.type === 'agent_started' || ev.type === 'analyst_started') return 'Agent';
      if (ev.type === 'layer_status' && ev.layer) return ev.layer;
    }
    return null;
  }, [rawEvents]);

  const pagesPersisted = scanDetail.pages?.length ?? 0;
  const pagesCompletedFromEvents = flatNodes.filter((n) => n.status === 'completed').length;
  const pagesCompleted = liveProgress
    ? Math.max(liveProgress.completedPages, pagesPersisted)
    : Math.max(pagesPersisted, pagesCompletedFromEvents);
  const pagesDiscovered = liveProgress
    ? Math.max(liveProgress.discoveredPages, flatNodes.length, pagesCompleted)
    : Math.max(flatNodes.length, pagesCompleted);
  const pagesPending = liveProgress
    ? liveProgress.queuedPages
    : Math.max(0, pagesDiscovered - pagesCompleted);

  const effectivePercent = resolveEffectiveProgressPercent(status, liveProgress);
  const etaLabel = formatEtaLabel(status, liveProgress, t);
  const activePhase = liveProgress?.phase || (status as any);
  const phaseDisplayLabel =
    activePhase === 'discovering'
      ? t('scanExecution.phaseDiscovering')
      : activePhase === 'finalizing'
        ? t('scanExecution.phaseFinalizing')
        : activePhase === 'evaluating'
          ? t('scanExecution.phaseEvaluating')
          : activePhase === 'completed' || status === 'completed'
            ? t('scanExecution.phaseCompleted')
            : activePhase === 'failed' || status === 'failed'
              ? t('scanExecution.phaseFailed')
              : activePhase === 'canceled' || status === 'canceled'
                ? t('scanExecution.phaseCanceled')
                : activePhase === 'paused' || status === 'paused'
                  ? t('scanExecution.phasePaused')
                  : activePhase === 'queued'
                    ? t('scanExecution.phaseQueued')
                    : t('scanExecution.phaseScanning');

  const websiteLabel = getScanWebsiteLabel(scanDetail, locale) || scanDetail.seedUrl;
  const scanDisplayName = getScanDisplayName(scanDetail, locale);
  const BackArrow = isRTL ? ArrowRight : ArrowLeft;
  const BranchChevron = isRTL ? ChevronLeft : ChevronRight;

  const stageSteps = useMemo(() => {
    const labelMap = {
      queued: t('scanExecution.stageQueued'),
      discovering: t('scanExecution.stageDiscovering'),
      scanning: t('scanExecution.stageScanning'),
      evaluating: t('scanExecution.stageEvaluating'),
    };
    return deriveExecutionStages({
      status,
      pagesDiscovered,
      pagesCompleted,
      pagesPending,
      currentUrl,
      currentLayer,
    }).map((s) => ({
      ...s,
      label: labelMap[s.id],
    }));
  }, [status, pagesDiscovered, pagesCompleted, pagesPending, currentUrl, currentLayer, t]);

  const statusExplanation = (() => {
    if (status === 'completed') {
      return {
        title: t('scanExecution.completedTitle'),
        desc: t('scanExecution.completedDesc'),
        variant: 'success' as const,
      };
    }
    if (status === 'queued') {
      return { title: t('scanExecution.queuedTitle'), desc: t('scanExecution.queuedDesc'), variant: 'info' as const };
    }
    if (status === 'discovering') {
      return { title: t('scanExecution.discoveringTitle'), desc: t('scanExecution.discoveringDesc'), variant: 'info' as const };
    }
    if (status === 'paused') {
      return {
        title: t('scanExecution.pausedTitle'),
        desc: scanDetail.manualCheckpoint?.message || t('scanExecution.pausedDesc'),
        variant: 'warning' as const,
      };
    }
    if (status === 'failed') {
      return {
        title: t('scanExecution.failedTitle'),
        desc: sseError || scanDetail.error || t('scanExecution.failedDesc'),
        variant: 'error' as const,
      };
    }
    if (status === 'canceled') {
      return { title: t('scanExecution.canceledTitle'), desc: t('scanExecution.canceledDesc'), variant: 'warning' as const };
    }
    return { title: t('scanExecution.runningTitle'), desc: t('scanExecution.runningDesc'), variant: 'info' as const };
  })();

  const handleCancel = async () => {
    if (!onCancelScan) return;
    try {
      setCanceling(true);
      await onCancelScan();
    } finally {
      setCanceling(false);
    }
  };

  const expandAll = () => {
    const next: Record<string, boolean> = {};
    for (const n of flatNodes) {
      if (n.children.length > 0) next[n.url] = true;
    }
    setExpandedUrls(next);
  };

  const collapseAll = () => {
    const next: Record<string, boolean> = {};
    for (const n of flatNodes) {
      if (n.children.length > 0) next[n.url] = false;
    }
    setExpandedUrls(next);
  };

  const renderTreeNode = (node: PageDiscoveryNode, level = 0) => {
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedUrls[node.url] ?? true;
    const isSelected = selectedPageUrl === node.url;

    return (
      <div
        key={node.url}
        role="treeitem"
        aria-expanded={hasChildren ? isExpanded : undefined}
        aria-selected={isSelected}
        className="space-y-1"
      >
        <div
          className={`flex items-center gap-2 p-2 rounded-md border transition-colors ${
            isSelected
              ? 'border-primary bg-primary/10'
              : 'border-transparent hover:bg-muted/50'
          }`}
          style={{ paddingInlineStart: `${0.5 + level * 1.25}rem` }}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() =>
                setExpandedUrls((prev) => ({ ...prev, [node.url]: !(prev[node.url] ?? true) }))
              }
              aria-expanded={isExpanded}
              aria-label={isExpanded ? t('scanExecution.collapseAll') : t('scanExecution.expandAll')}
              className="p-0.5 rounded hover:bg-muted text-muted-foreground shrink-0"
            >
              {isExpanded ? (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              ) : (
                <BranchChevron className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className="w-5 shrink-0" aria-hidden="true" />
          )}

          <button
            type="button"
            onClick={() => setSelectedPageUrl(node.url)}
            className="flex-1 min-w-0 flex items-center justify-between gap-2 text-start"
          >
            <div className="min-w-0 flex items-center gap-2">
              {node.status === 'completed' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              ) : node.status === 'processing' ? (
                <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" aria-hidden="true" />
              ) : node.status === 'failed' ? (
                <XCircle className="w-4 h-4 text-destructive shrink-0" aria-hidden="true" />
              ) : (
                <Clock className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
              )}

              <div className="min-w-0">
                {node.title && (
                  <div className="text-xs font-medium text-foreground truncate">{node.title}</div>
                )}
                <div className="text-xs font-mono text-muted-foreground truncate" dir="ltr">
                  {node.url}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="px-1.5 py-0.5 rounded bg-muted text-[10px] font-mono text-muted-foreground">
                d:{node.depth}
              </span>
              {typeof node.pageNumber === 'number' && (
                <span className="px-1.5 py-0.5 rounded bg-muted text-[10px] font-mono text-muted-foreground">
                  #{node.pageNumber}
                </span>
              )}
              <StatusBadge status={node.status} />
            </div>
          </button>
        </div>

        {hasChildren && isExpanded && (
          <div className="space-y-1">
            {node.children.map((child) => renderTreeNode(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  const latestEvent = rawEvents.length > 0 ? rawEvents[rawEvents.length - 1] : null;
  const recentTimeline = [...rawEvents].reverse();
  const pageTitleByUrl = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    for (const node of flatNodes) {
      if (node.title) map[node.url] = node.title;
    }
    return map;
  }, [flatNodes]);

  return (
    <PageContainer>
      <PageHeader
        title={scanDisplayName}
        description={websiteLabel}
        badge={<StatusBadge status={status} />}
        breadcrumbs={[
          { label: t('nav.overview'), to: '/' },
          { label: t('nav.scans'), to: '/scans' },
          { label: scanDisplayName },
        ]}
        secondaryActions={
          <button
            type="button"
            onClick={() => navigate('/scans')}
            className="px-3.5 py-2 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted inline-flex items-center gap-2"
          >
            <BackArrow className="w-4 h-4" aria-hidden="true" />
            <span>{t('scanExecution.backToScans')}</span>
          </button>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {status === 'completed' && onViewResults && (
              <button
                type="button"
                onClick={onViewResults}
                className="bg-primary text-primary-foreground px-4 py-2 rounded-md hover:bg-primary/90 text-sm font-medium inline-flex items-center gap-2"
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>{t('scanExecution.viewResults')}</span>
              </button>
            )}
            {isActive && onCancelScan && (
              <button
                type="button"
                disabled={canceling}
                onClick={handleCancel}
                className="px-4 py-2 rounded-md border border-destructive/40 text-destructive hover:bg-destructive/10 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
              >
                <StopCircle className="w-4 h-4" aria-hidden="true" />
                <span>{canceling ? t('scanExecution.canceling') : t('scanExecution.cancelScan')}</span>
              </button>
            )}
            {!isActive && status !== 'completed' && (
              <button
                type="button"
                onClick={() => navigate(`/scans/new?domain=${encodeURIComponent(websiteLabel)}`)}
                className="bg-primary text-primary-foreground px-4 py-2 rounded-md hover:bg-primary/90 text-sm font-medium inline-flex items-center gap-2"
              >
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
                <span>{t('scanExecution.rerunScan')}</span>
              </button>
            )}
          </div>
        }
        filters={
          <div className="flex items-center justify-between flex-wrap gap-3">
            <Tabs
              idPrefix="scan-execution-view"
              ariaLabel={isRTL ? 'عرض تنفيذ الفحص' : 'Scan execution views'}
              variant="pills"
              activeId={viewMode}
              onChange={(id) => setViewMode(id as 'simple' | 'technical')}
              items={[
                { id: 'simple', label: t('scanExecution.simpleView'), icon: Activity },
                { id: 'technical', label: t('scanExecution.technicalView'), icon: Terminal, count: flatNodes.length },
              ]}
            />
          </div>
        }
      />

      {/* Native Screen-Reader Live Regions for SSE Transitions */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {politeAnnouncement}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">
        {urgentAnnouncement}
      </div>

      {pollWarning && <AlertBanner variant="warning" message={t('scanExecution.pollWarning')} />}

      <AlertBanner
        variant={statusExplanation.variant}
        title={statusExplanation.title}
        message={statusExplanation.desc}
      />

      {/* Genuine Stage Stepper (Shared by Simple & Technical Views) */}
      <div className="bg-card border border-border rounded-lg p-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {stageSteps.map((step, index) => (
            <div
              key={step.id}
              data-stage-id={step.id}
              data-stage-state={step.state}
              aria-current={step.state === 'current' ? 'step' : undefined}
              className={`p-3 rounded-md border flex items-center gap-2.5 ${
                step.state === 'current'
                  ? 'border-primary bg-primary/10 text-foreground'
                  : step.state === 'done'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-foreground'
                    : step.state === 'error'
                      ? 'border-destructive/40 bg-destructive/10 text-destructive'
                      : step.state === 'canceled'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-border bg-muted/30 text-muted-foreground'
              }`}
            >
              {step.state === 'done' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              ) : step.state === 'current' ? (
                <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" aria-hidden="true" />
              ) : step.state === 'error' ? (
                <XCircle className="w-4 h-4 text-destructive shrink-0" aria-hidden="true" />
              ) : step.state === 'canceled' ? (
                <Ban className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              ) : (
                <span className="w-4 h-4 rounded-full border border-current flex items-center justify-center text-[10px] shrink-0">
                  {index + 1}
                </span>
              )}
              <span className="text-sm font-medium truncate">
                {step.label}
                <span className="sr-only"> ({step.state})</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Live Scan Progress & ETA */}
      <div className="bg-card border border-border rounded-lg p-5 space-y-3" data-testid="scan-progress-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-foreground">{phaseDisplayLabel}</span>
            {liveProgress && liveProgress.failedPages > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-status-danger-bg text-status-danger-fg ring-1 ring-status-danger-border">
                {t('scanExecution.failedCountLabel', { count: liveProgress.failedPages })}
              </span>
            )}
            {liveProgress && liveProgress.skippedPages > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-status-neutral-bg text-status-neutral-fg ring-1 ring-status-neutral-border">
                {t('scanExecution.skippedCountLabel', { count: liveProgress.skippedPages })}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-sm" id="scan-progress-summary">
            <span className="text-muted-foreground">
              {liveProgress?.totalPages !== null && liveProgress?.totalPages !== undefined
                ? t('scanExecution.pagesOfTotal', {
                    completed: liveProgress.completedPages + liveProgress.failedPages + liveProgress.skippedPages,
                    total: liveProgress.totalPages,
                  })
                : t('scanExecution.pagesDiscoveredSoFar', { count: pagesDiscovered })}
            </span>
            {effectivePercent !== null && (
              <span className="font-bold font-mono text-foreground" dir="ltr">
                {effectivePercent}%
              </span>
            )}
          </div>
        </div>

        <div
          role="progressbar"
          aria-label={t('scanExecution.progressTitle')}
          aria-describedby="scan-progress-summary"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={effectivePercent ?? undefined}
          aria-valuetext={
            effectivePercent !== null
              ? `${phaseDisplayLabel} — ${effectivePercent}%`
              : `${phaseDisplayLabel} — ${t('scanExecution.pagesDiscoveredSoFar', { count: pagesDiscovered })}`
          }
          className="w-full h-2.5 rounded-full bg-muted overflow-hidden"
        >
          {effectivePercent === null ? (
            <div className="h-full w-2/5 rounded-full bg-primary/80 animate-pulse motion-reduce:animate-none" />
          ) : (
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                status === 'failed'
                  ? 'bg-destructive'
                  : status === 'canceled'
                    ? 'bg-amber-500'
                    : 'bg-primary'
              }`}
              style={{ width: `${effectivePercent}%` }}
            />
          )}
        </div>

        {etaLabel && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{etaLabel}</span>
            </span>
            {liveProgress && liveProgress.totalPages !== null && (
              <span>
                {t('scanExecution.etaConfidenceLabel')}:{' '}
                <strong className="text-foreground">
                  {liveProgress.estimateConfidence === 'high'
                    ? t('scanExecution.etaConfidenceHigh')
                    : liveProgress.estimateConfidence === 'medium'
                      ? t('scanExecution.etaConfidenceMedium')
                      : t('scanExecution.etaConfidenceLow')}
                </strong>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Real Execution Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{t('scanExecution.pagesDiscovered')}</span>
            <Globe className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold mt-2">{pagesDiscovered}</div>
        </div>
        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{t('scanExecution.pagesCompleted')}</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold mt-2">{pagesCompleted}</div>
        </div>
        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{t('scanExecution.pagesPending')}</span>
            <Activity className="w-4 h-4 text-sky-500" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold mt-2">{isActive ? pagesPending : 0}</div>
        </div>
        <div className="bg-card border border-border rounded-lg p-5">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{t('scanExecution.elapsedTime')}</span>
            <Clock className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold mt-2 font-mono" dir="ltr">
            {formatElapsed(scanDetail.startedAt, nowMs, scanDetail.completedAt)}
          </div>
        </div>
      </div>

      <div
        role="tabpanel"
        id={`scan-execution-view-panel-${viewMode}`}
        aria-labelledby={`scan-execution-view-tab-${viewMode}`}
        tabIndex={0}
      >
      {viewMode === 'simple' ? (
        /* SIMPLE VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-card border border-border rounded-lg p-5 space-y-3">
            <SectionHeader title={t('scans.scanDetails')} />
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-4 py-1 border-b border-border/60">
                <dt className="text-muted-foreground">{t('sites.domain')}</dt>
                <dd className="font-medium truncate" dir="ltr">
                  {scanDetail.seedUrl}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-1 border-b border-border/60">
                <dt className="text-muted-foreground">{t('scans.startedAt')}</dt>
                <dd className="font-medium">
                  {formatDateTime(scanDetail.startedAt, locale, t('scans.startTimeUnavailable'))}
                </dd>
              </div>
              {currentUrl && isActive && (
                <div className="flex justify-between gap-4 py-1 border-b border-border/60">
                  <dt className="text-muted-foreground">{t('scanExecution.currentUrl')}</dt>
                  <dd className="font-mono text-xs truncate max-w-xs" dir="ltr">
                    {currentUrl}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-4 py-1">
                <dt className="text-muted-foreground">{t('scanExecution.referenceId')}</dt>
                <dd>
                  <code className="text-xs bg-muted px-2 py-0.5 rounded" dir="ltr">
                    {scanDetail.scanId}
                  </code>
                </dd>
              </div>
            </dl>
          </div>

          <div className="bg-card border border-border rounded-lg p-5 space-y-3">
            <SectionHeader title={t('scanExecution.recentActivity')} />
            {recentTimeline.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                {t('scanExecution.noActivityYet')}
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {recentTimeline.slice(0, 12).map((item, idx) => {
                  const presented = formatSimpleActivityEvent(item, locale, pageTitleByUrl);
                  return (
                    <div
                      key={`${item.timestamp}-${item.type}-${idx}`}
                      className="flex items-center justify-between gap-3 text-xs p-2.5 rounded bg-muted/40"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-medium text-foreground shrink-0">
                          {presented.label}
                        </span>
                        {presented.targetDisplay && (
                          <span className="text-muted-foreground truncate" dir="ltr">
                            · {presented.targetDisplay}
                          </span>
                        )}
                      </div>
                      <span className="text-muted-foreground shrink-0">
                        {formatDateTime(item.timestamp, locale, '')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TECHNICAL VIEW */
        <div className="space-y-6">
          {/* Execution Diagnostics Bar */}
          <div className="bg-card border border-border rounded-lg p-4">
            <SectionHeader title={t('scanExecution.executionDiagnostics')} className="mb-3" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded bg-muted/40 border border-border/60">
                <div className="text-muted-foreground">{t('scanExecution.sseState')}</div>
                <div className="font-semibold mt-1">
                  {sseState === 'connected'
                    ? t('scanExecution.connConnected')
                    : sseState === 'connecting'
                      ? t('scanExecution.connConnecting')
                      : sseState === 'reconnecting'
                        ? t('scanExecution.connReconnecting')
                        : t('scanExecution.connIdle')}
                </div>
              </div>
              <div className="p-3 rounded bg-muted/40 border border-border/60">
                <div className="text-muted-foreground">{t('scanExecution.pollingState')}</div>
                <div className="font-semibold mt-1">
                  {!isActive
                    ? t('scanExecution.pollStopped')
                    : pollWarning
                      ? t('scanExecution.pollBackoff')
                      : t('scanExecution.pollActive')}
                </div>
              </div>
              <div className="p-3 rounded bg-muted/40 border border-border/60">
                <div className="text-muted-foreground">{t('scanExecution.lastEvent')}</div>
                <div className="font-mono mt-1 truncate" dir="ltr">
                  {latestEvent ? `${latestEvent.type}` : '—'}
                </div>
              </div>
              <div className="p-3 rounded bg-muted/40 border border-border/60">
                <div className="text-muted-foreground">{t('scanExecution.referenceId')}</div>
                <div className="font-mono mt-1 truncate" dir="ltr">
                  {scanDetail.scanId}
                </div>
              </div>
            </div>
            {liveProgress && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs mt-3">
                <div className="p-2.5 rounded bg-muted/30 border border-border/60">
                  <div className="text-muted-foreground">{t('scanExecution.activePagesLabel')}</div>
                  <div className="font-bold mt-0.5">{liveProgress.activePages}</div>
                </div>
                <div className="p-2.5 rounded bg-muted/30 border border-border/60">
                  <div className="text-muted-foreground">{t('scanExecution.queuedPagesLabel')}</div>
                  <div className="font-bold mt-0.5">{liveProgress.queuedPages}</div>
                </div>
                <div className="p-2.5 rounded bg-muted/30 border border-border/60">
                  <div className="text-muted-foreground">{t('scanExecution.failedPagesLabel')}</div>
                  <div className="font-bold mt-0.5">{liveProgress.failedPages}</div>
                </div>
                <div className="p-2.5 rounded bg-muted/30 border border-border/60">
                  <div className="text-muted-foreground">{t('scanExecution.skippedPagesLabel')}</div>
                  <div className="font-bold mt-0.5">{liveProgress.skippedPages}</div>
                </div>
                <div className="p-2.5 rounded bg-muted/30 border border-border/60">
                  <div className="text-muted-foreground">{t('scanExecution.progressSequence')}</div>
                  <div className="font-mono font-bold mt-0.5" dir="ltr">#{liveProgress.sequence}</div>
                </div>
              </div>
            )}
          </div>

          {/* Page Discovery Tree + Selected Page Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Page Discovery Tree */}
            <div className="lg:col-span-6 bg-card border border-border rounded-lg p-5 space-y-4 min-w-0">
              <SectionHeader
                title={t('scanExecution.pageDiscoveryTree')}
                actions={
                  flatNodes.length > 0 ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={expandAll}
                        className="text-xs text-primary hover:underline"
                      >
                        {t('scanExecution.expandAll')}
                      </button>
                      <button
                        type="button"
                        onClick={collapseAll}
                        className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                      >
                        {t('scanExecution.collapseAll')}
                      </button>
                    </div>
                  ) : undefined
                }
              />

              {pageTree.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
                  <GitBranch className="w-6 h-6 opacity-50" aria-hidden="true" />
                  <span>{t('scanExecution.noPagesDiscoveredYet')}</span>
                </div>
              ) : (
                <div
                  role="tree"
                  aria-label={t('scanExecution.technicalView')}
                  className="space-y-1 max-h-[420px] overflow-y-auto overflow-x-auto"
                >
                  {pageTree.map((root) => renderTreeNode(root, 0))}
                </div>
              )}
            </div>

            {/* Selected Page Inspector & Visual Evidence */}
            <div className="lg:col-span-6 bg-card border border-border rounded-lg p-5 space-y-4 min-w-0">
              <SectionHeader title={t('scanExecution.selectedPageInspector')} />

              {!selectedNode ? (
                <p className="text-sm text-muted-foreground py-8 text-center">
                  {t('scanExecution.selectPagePrompt')}
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="p-3 rounded-md bg-muted/40 border border-border/60 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <StatusBadge status={selectedNode.status} />
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>
                          {t('scanExecution.depthLabel')}: {selectedNode.depth}
                        </span>
                        {selectedNode.discoverySource && (
                          <span>
                            · {t('scanExecution.sourceLabel')}: {selectedNode.discoverySource}
                          </span>
                        )}
                        {typeof selectedNode.pageNumber === 'number' && (
                          <span>
                            · {t('scanExecution.pageIndexLabel')}
                            {selectedNode.pageNumber}
                          </span>
                        )}
                      </div>
                    </div>
                    {selectedNode.title && (
                      <div className="text-sm font-semibold text-foreground">{selectedNode.title}</div>
                    )}
                    <div className="text-xs font-mono text-primary break-all" dir="ltr">
                      {selectedNode.url}
                    </div>
                  </div>

                  {/* Layer Evaluation & Findings Counts */}
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded border border-border">
                      <div className="text-muted-foreground">{t('scanExecution.persistedFindingsCount')}</div>
                      <div className="text-lg font-bold mt-0.5">
                        {selectedNode.findingsCount ?? '—'}
                      </div>
                    </div>
                    <div className="p-3 rounded border border-border">
                      <div className="text-muted-foreground">{t('scanExecution.visionFindingsCount')}</div>
                      <div className="text-lg font-bold mt-0.5">
                        {selectedNode.visionCount ?? '—'}
                      </div>
                    </div>
                  </div>

                  {/* Layer Status */}
                  <div className="text-xs space-y-1.5">
                    <div className="text-muted-foreground font-medium">{t('scanExecution.layerEvaluation')}</div>
                    <div className="flex flex-wrap gap-2">
                      {(['L1', 'L2', 'L3'] as const).map((layerKey) => (
                        <span
                          key={layerKey}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-muted/30 font-mono"
                        >
                          <span>{layerKey}:</span>
                          <StatusBadge status={selectedNode.layers[layerKey]} />
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Scanner Full-Page Capture (Authenticated Artifact Access) */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      {t('scanExecution.scannerScreenshotLabel')}
                    </div>
                    <AuthenticatedScreenshotPreview
                      artifactUrl={buildAuthenticatedScreenshotUrl(scanDetail.scanId, selectedNode)}
                      alt={selectedNode.title || selectedNode.url}
                      unavailableLabel={t('scanExecution.screenshotUnavailable')}
                      errorLabel={t('scanExecution.screenshotLoadError')}
                      inspectLabel={t('scanExecution.openFullSize')}
                    />
                  </div>

                  {selectedNode.error && (
                    <AlertBanner variant="error" message={selectedNode.error} />
                  )}

                  {/* Expandable Raw Technical Metadata */}
                  <details className="rounded-md border border-border p-3 text-xs">
                    <summary className="cursor-pointer font-medium text-foreground">
                      {t('scanExecution.technicalMetadata')}
                    </summary>
                    <pre className="mt-2 overflow-x-auto text-[11px] bg-muted/40 p-2 rounded" dir="ltr">
                      {JSON.stringify(
                        {
                          url: selectedNode.url,
                          parentUrl: selectedNode.parentUrl,
                          depth: selectedNode.depth,
                          pageNumber: selectedNode.pageNumber ?? null,
                          discoverySource: selectedNode.discoverySource ?? null,
                          discoveredAt: selectedNode.discoveredAt ?? null,
                          startedAt: selectedNode.startedAt ?? null,
                          completedAt: selectedNode.completedAt ?? null,
                          screenshotCapturedAt: selectedNode.screenshotCapturedAt ?? null,
                          layers: selectedNode.layers,
                        },
                        null,
                        2
                      )}
                    </pre>
                  </details>
                </div>
              )}
            </div>
          </div>

          {/* Chronological Scanner Activity Timeline */}
          <div className="bg-card border border-border rounded-lg p-5 space-y-3">
            <SectionHeader title={t('scanExecution.activityTimeline')} />
            {recentTimeline.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                {t('scanExecution.noActivityYet')}
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {recentTimeline.map((ev, idx) => (
                  <details
                    key={`${ev.timestamp}-${ev.type}-${idx}`}
                    className="rounded-md border border-border/70 bg-muted/20 p-2.5 text-xs"
                  >
                    <summary className="cursor-pointer flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded bg-muted font-mono font-medium shrink-0" dir="ltr">
                          {ev.type}
                        </span>
                        {ev.url && (
                          <span className="font-mono text-muted-foreground truncate" dir="ltr">
                            {ev.url}
                          </span>
                        )}
                        {ev.message && !ev.url && (
                          <span className="text-foreground truncate">{ev.message}</span>
                        )}
                      </div>
                      <span className="text-muted-foreground shrink-0">
                        {formatDateTime(ev.timestamp, locale, '')}
                      </span>
                    </summary>
                    <pre className="mt-2 overflow-x-auto bg-muted/40 p-2 rounded text-[11px]" dir="ltr">
                      {JSON.stringify(ev, null, 2)}
                    </pre>
                  </details>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </PageContainer>
  );
}
