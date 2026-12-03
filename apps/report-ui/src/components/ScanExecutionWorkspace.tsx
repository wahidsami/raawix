import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { useLanguage } from '../hooks/useLanguage';
import { PageContainer } from './ui/PageContainer';
import { PageHeader } from './ui/PageHeader';
import { SectionHeader } from './ui/SectionHeader';
import { StatusBadge } from './ui/StatusBadge';
import { AlertBanner } from './ui/AlertBanner';
import { formatDateTime } from '../utils/date-format';
import { getScanDisplayName, getScanWebsiteLabel } from '../utils/scan-display';
import { deriveExecutionStages } from '../utils/scan-execution';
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
  }>;
  manualCheckpoint?: {
    message?: string;
    pageUrl?: string;
  } | null;
}

interface LiveEventItem {
  id: string;
  type: string;
  message: string;
  timestamp: string;
}

interface ScanExecutionWorkspaceProps {
  scanDetail: ExecutionScanDetail;
  onRefreshDetail: () => Promise<void> | void;
  onCancelScan?: () => Promise<void>;
  pollWarning?: boolean;
}

function formatElapsed(startedAt: string | undefined, nowMs: number): string {
  if (!startedAt) return '00:00';
  const startMs = new Date(startedAt).getTime();
  if (Number.isNaN(startMs)) return '00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function ScanExecutionWorkspace({
  scanDetail,
  onRefreshDetail,
  onCancelScan,
  pollWarning = false,
}: ScanExecutionWorkspaceProps) {
  const { t } = useTranslation();
  const { isRTL, language } = useLanguage();
  const locale = language === 'ar' ? 'ar' : 'en';
  const navigate = useNavigate();

  const status = (scanDetail.status || 'queued').toLowerCase();
  const isActive = ['queued', 'discovering', 'running', 'paused'].includes(status);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [canceling, setCanceling] = useState(false);
  const [discoveredUrls, setDiscoveredUrls] = useState<string[]>([]);
  const [completedPageNumbers, setCompletedPageNumbers] = useState<number[]>([]);
  const [currentUrl, setCurrentUrl] = useState<string | null>(null);
  const [currentLayer, setCurrentLayer] = useState<string | null>(null);
  const [sseError, setSseError] = useState<string | null>(null);
  const [activityFeed, setActivityFeed] = useState<LiveEventItem[]>([]);

  // Elapsed timer while scan is active
  useEffect(() => {
    if (!isActive) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isActive]);

  // Subscribe to existing SSE /api/scans/:scanId/events stream when active
  useEffect(() => {
    if (!isActive || !scanDetail.scanId) return;
    const token = apiClient.getToken();
    if (!token || typeof EventSource === 'undefined') return;

    const url = `${API_URL}/api/scans/${encodeURIComponent(scanDetail.scanId)}/events?token=${encodeURIComponent(token)}`;
    let es: EventSource | null = null;

    try {
      es = new EventSource(url);
      es.onmessage = (msg) => {
        try {
          const ev = JSON.parse(msg.data);
          if (!ev || !ev.type || ev.type === 'connected') return;

          const ts = ev.timestamp || new Date().toISOString();

          if (ev.type === 'crawl_discovered' && ev.url) {
            setDiscoveredUrls((prev) => (prev.includes(ev.url) ? prev : [...prev, ev.url]));
            setActivityFeed((prev) => [
              { id: `${ts}-disc-${prev.length}`, type: ev.type, message: ev.url, timestamp: ts },
              ...prev.slice(0, 14),
            ]);
          } else if (ev.type === 'page_started' && ev.url) {
            setCurrentUrl(ev.url);
            setActivityFeed((prev) => [
              {
                id: `${ts}-start-${prev.length}`,
                type: ev.type,
                message: `#${ev.pageNumber ?? ''} ${ev.url}`.trim(),
                timestamp: ts,
              },
              ...prev.slice(0, 14),
            ]);
          } else if (ev.type === 'layer_status') {
            setCurrentLayer(ev.layer || null);
          } else if (ev.type === 'page_done') {
            if (typeof ev.pageNumber === 'number') {
              setCompletedPageNumbers((prev) =>
                prev.includes(ev.pageNumber) ? prev : [...prev, ev.pageNumber]
              );
            }
            setActivityFeed((prev) => [
              {
                id: `${ts}-done-${prev.length}`,
                type: ev.type,
                message: `${ev.url || ''} (${ev.summary?.findingsCount ?? 0} findings)`.trim(),
                timestamp: ts,
              },
              ...prev.slice(0, 14),
            ]);
            void onRefreshDetail();
          } else if (ev.type === 'agent_started' || ev.type === 'analyst_started') {
            setCurrentLayer('Agent');
          } else if (ev.type === 'error') {
            setSseError(ev.message || null);
            void onRefreshDetail();
          } else if (ev.type === 'scan_done' || ev.type === 'scan_canceled' || ev.type === 'manual_checkpoint') {
            void onRefreshDetail();
          }
        } catch {
          // Ignore malformed event payloads
        }
      };
      es.onerror = () => {
        // Polling fallback handles status updates if SSE closes/unavailable
        es?.close();
      };
    } catch {
      // EventSource unsupported or blocked; SmartPolling remains active
    }

    return () => {
      es?.close();
    };
  }, [isActive, scanDetail.scanId]);

  const pagesPersisted = scanDetail.pages?.length ?? 0;
  const pagesCompleted = Math.max(pagesPersisted, completedPageNumbers.length);
  const pagesDiscovered = Math.max(discoveredUrls.length, pagesCompleted);
  const pagesPending = Math.max(0, pagesDiscovered - pagesCompleted);

  const websiteLabel = getScanWebsiteLabel(scanDetail, locale) || scanDetail.seedUrl;
  const scanDisplayName = getScanDisplayName(scanDetail, locale);
  const BackArrow = isRTL ? ArrowRight : ArrowLeft;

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
          isActive && onCancelScan ? (
            <button
              type="button"
              disabled={canceling}
              onClick={handleCancel}
              className="px-4 py-2 rounded-md border border-destructive/40 text-destructive hover:bg-destructive/10 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
            >
              <StopCircle className="w-4 h-4" aria-hidden="true" />
              <span>{canceling ? t('scanExecution.canceling') : t('scanExecution.cancelScan')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate(`/scans/new?domain=${encodeURIComponent(websiteLabel)}`)}
              className="bg-primary text-primary-foreground px-4 py-2 rounded-md hover:bg-primary/90 text-sm font-medium inline-flex items-center gap-2"
            >
              <PlusCircle className="w-4 h-4" aria-hidden="true" />
              <span>{t('scanExecution.rerunScan')}</span>
            </button>
          )
        }
      />

      {pollWarning && <AlertBanner variant="warning" message={t('scanExecution.pollWarning')} />}

      <AlertBanner
        variant={statusExplanation.variant}
        title={statusExplanation.title}
        message={statusExplanation.desc}
      />

      {/* Genuine Stage Stepper (No fake percentages) */}
      <div className="bg-card border border-border rounded-lg p-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {stageSteps.map((step, index) => (
            <div
              key={step.id}
              data-stage-id={step.id}
              data-stage-state={step.state}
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
              <span className="text-sm font-medium truncate">{step.label}</span>
            </div>
          ))}
        </div>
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
            {formatElapsed(scanDetail.startedAt, nowMs)}
          </div>
        </div>
      </div>

      {/* Scan Metadata & Live Activity */}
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
          {activityFeed.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              {t('scanExecution.noActivityYet')}
            </p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {activityFeed.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 text-xs p-2 rounded bg-muted/40"
                >
                  <span className="truncate font-mono" dir="ltr">
                    {item.message}
                  </span>
                  <span className="text-muted-foreground shrink-0">
                    {formatDateTime(item.timestamp, locale, '')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
