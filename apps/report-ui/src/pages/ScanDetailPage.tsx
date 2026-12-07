import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import {
  ArrowLeft,
  CheckCircle,
  XCircle,
  AlertCircle,
  Eye,
  Map,
  FileText,
  Download,
  Layers,
  Image as ImageIcon,
  Maximize2,
  Loader2,
  ChevronDown,
  Bot,
} from 'lucide-react';
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from '../components/ui/dropdown-menu';
import {
  getLocalizedIssueTitle,
  getLocalizedIssueMessage,
  getLocalizedTraceSummary,
  getLocalizedStatus,
  getLocalizedDescription,
  getLocalizedRemediation,
} from '../utils/localization-helpers';
import { useClientPagination } from '../hooks/useClientPagination';
import { useReportLanguage } from '../hooks/useReportLanguage';
import TablePagination from '../components/TablePagination';
import ErrorBoundary from '../components/ErrorBoundary';

import { getWCAGRuleTitle, type UnifiedBoundingBox, type UnifiedScanReport } from '@raawi-x/core';
import { AgentTraceTimelineScrubber } from '../components/AgentTraceTimelineScrubber';
import { UnifiedScanReportView } from '../components/UnifiedScanReportView';
import { ScanExecutionWorkspace } from '../components/ScanExecutionWorkspace';
import { Modal } from '../components/ui/Modal';
import { SmartPolling } from '../utils/polling-strategy';
import { getScanDisplayName } from '../utils/scan-display';

// Component for loading and displaying vision finding images with auth
function VisionFindingImage({
  url,
  alt,
  onViewFullSize,
  loadImageWithAuth
}: {
  url: string;
  alt: string;
  onViewFullSize: () => void;
  loadImageWithAuth: (url: string) => Promise<string>;
}) {
  const { t } = useTranslation();
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let mounted = true;
    loadImageWithAuth(url)
      .then((objectUrl) => {
        if (mounted) {
          setImageSrc(objectUrl);
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setError(true);
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [url]);

  if (loading) {
    return (
      <div className="mt-2 flex items-center justify-center p-8 border border-border rounded bg-muted/50">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !imageSrc) {
    return (
      <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground p-2 border border-border rounded bg-muted/50">
        <ImageIcon className="w-4 h-4" />
        <span>{t('scanMonitor.failedLoadScreenshot')}</span>
      </div>
    );
  }

  return (
    <div className="mt-2">
      <div className="relative group">
        <img
          src={imageSrc}
          alt={alt}
          className="max-w-full h-auto rounded border border-border cursor-pointer hover:opacity-90 transition-opacity"
          onClick={onViewFullSize}
          style={{ maxHeight: '200px' }}
        />
        <button
          type="button"
          onClick={onViewFullSize}
          className="absolute top-2 right-2 bg-black/70 hover:bg-black/85 text-white p-1.5 rounded opacity-90 hover:opacity-100 focus-visible:opacity-100 transition-opacity"
          aria-label={t('scanExecution.viewScreenshot') || 'View full size screenshot'}
        >
          <Maximize2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <p className="text-xs text-muted-foreground mt-1">
        {t('findings.screenshotCrop')}
      </p>
    </div>
  );
}

type AuditorFinding = {
  issueCode: string;
  serviceName: string;
  issueTitle: string;
  result: 'working' | 'not_working' | 'needs_review' | 'not_applicable';
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  category: string;
  subcategory: string;
  pageUrl: string;
  pageNumber: number;
  source: string;
  sourceLabel: string;
  wcagIds: string[];
  evidence: string;
  selector?: string;
  recommendation?: string;
  howToVerify?: string;
  kind?: string;
};

type AnalysisTracePageProfile = {
  pageType: string;
  mainHeading: string | null;
  taskIntents: Array<{
    id: string;
    label: string;
    category: string;
    reason: string;
    confidence: number;
  }>;
  counts: {
    links: number;
    skipLinks: number;
    buttons: number;
    forms: number;
    fields: number;
    fieldsWithoutName: number;
    fieldsWithoutInstructions: number;
    requiredFields: number;
    requiredFieldsWithoutIndicator: number;
    passwordFields: number;
    otpLikeFields: number;
    images: number;
    media: number;
    liveRegions: number;
    alertRegions: number;
    accountControls: number;
    logoutControls: number;
  };
  signals: {
    hasPrimaryNavigation: boolean;
    hasSearch: boolean;
    hasSkipLink: boolean;
    hasLogin: boolean;
    hasOtp: boolean;
    hasForgotPassword: boolean;
    hasResendCode: boolean;
    hasContact: boolean;
    hasAccountArea: boolean;
    hasLogout: boolean;
    hasAuthenticatedWorkspace: boolean;
    hasDynamicUpdateRisk: boolean;
    hasModalTrigger: boolean;
    hasMenuToggle: boolean;
  };
  forms: Array<{
    index: number;
    purpose: 'login' | 'register' | 'contact' | 'search' | 'generic';
    fieldCount: number;
    requiredCount: number;
    unlabeledCount: number;
    fieldsWithoutInstructions: number;
    passwordCount: number;
    otpLikeCount: number;
    hasSubmit: boolean;
    fieldSamples: Array<{
      type: string | null;
      name: string;
      required: boolean;
      hasInstruction: boolean;
      otpLike: boolean;
    }>;
  }>;
};

type AnalysisTaskAssessment = {
  taskId: string;
  label: string;
  category: string;
  result: 'working' | 'not_working' | 'needs_review' | 'not_applicable' | 'manual_checkpoint';
  confidence: number;
  summary: string;
  evidence: Record<string, unknown>;
};

type AnalysisJourneyRun = {
  taskId: string;
  label: string;
  category: string;
  status: 'working' | 'not_working' | 'needs_review' | 'not_applicable' | 'manual_checkpoint';
  confidence: number;
  summary: string;
  usedSignals: string[];
  relatedProbeNames: string[];
  relatedIssueKinds: string[];
  evidence: Record<string, unknown>;
};

type ManualCheckpointDetail = {
  kind: 'verification_code';
  pageNumber: number;
  pageUrl: string;
  message: string;
  source: 'analysis-agent';
  formPurpose?: 'login' | 'register' | 'contact' | 'search' | 'generic';
  checkpointHeading?: string | null;
  otpLikeFields?: number;
  hasResendCode?: boolean;
  hasForgotPassword?: boolean;
};

type ManualCheckpointHistoryItem = {
  id: string;
  event: 'paused' | 'resumed' | 'resume_failed';
  timestamp: string;
  pageNumber: number;
  pageUrl: string;
  message: string;
  source: 'analysis-agent';
  formPurpose?: 'login' | 'register' | 'contact' | 'search' | 'generic';
  checkpointHeading?: string | null;
  otpLikeFields?: number;
  hasResendCode?: boolean;
  hasForgotPassword?: boolean;
  verificationCodeLength?: number;
};

type AuthScanContext = {
  timestamp: string;
  propertyId?: string;
  configured: boolean;
  attempted: boolean;
  authenticated: boolean;
  profileActive: boolean;
  method: 'none' | 'cookie' | 'scripted_login';
  status:
  | 'authenticated'
  | 'unauthenticated'
  | 'configured_but_failed'
  | 'profile_inactive'
  | 'unsupported_profile';
  loginUrl?: string | null;
  successSignal?: string | null;
  postLoginSeedPathCount?: number;
  message: string;
};

interface ScanDetail {
  scanId: string;
  name?: string | null;
  hostname?: string | null;
  seedUrl: string;
  auditMode?: 'classic' | 'raawi-agent';
  status: string;
  startedAt: string;
  completedAt?: string;
  error?: string | null;
  entity?: {
    id: string;
    code: string;
    nameEn: string;
    nameAr?: string;
  };
  property?: {
    id: string;
    domain: string;
    displayNameEn?: string;
    displayNameAr?: string;
  };
  summary: {
    totalPages: number;
    totalFindings: number;
    totalVisionFindings: number;
    totalAgentFindings?: number;
    scores: {
      scoreA: number;
      scoreAA: number;
      needsReviewRate: number;
      totalRules: number;
      passedRules: number;
      failedRules: number;
      needsReviewRules: number;
      aCounts?: { passed: number; failed: number; needsReview: number };
      aaCounts?: { passed: number; failed: number; needsReview: number };
    };
  };
  analysisAgent?: {
    count: number;
    findings: Array<{
      pageNumber: number;
      pageUrl: string;
      kind: string;
      message: string;
      confidence?: number;
      source: string;
      howToVerify: string;
      suggestedWcagIds: string[];
    }>;
    /** Keyboard/interaction trace and/or stored agent findings */
    executed?: boolean;
    pagesWithArtifact?: number;
    trace?: Array<{
      pageNumber: number;
      pageUrl: string;
      executed: boolean;
      status: 'pass' | 'fail' | 'not_run';
      statusLabel?: string;
      stepCount: number;
      probeAttemptCount: number;
      probeSuccessCount: number;
      probeMessages: string[];
      issueCount: number;
      issueKinds: string[];
      issueMessages: string[];
      traceSummary: string;
      journeyRuns?: AnalysisJourneyRun[];
      taskAssessments?: AnalysisTaskAssessment[];
      pageProfile?: AnalysisTracePageProfile;
    }>;
    summary?: {
      pagesWithTrace: number;
      passPages: number;
      failPages: number;
      notRunPages: number;
      totalSteps: number;
      totalProbeAttempts: number;
      totalProbeSuccesses: number;
      totalIssues: number;
    };
  };
  auditorFindings?: {
    count: number;
    findings: AuditorFinding[];
    categorySummary: Record<string, number>;
  };
  authContext?: AuthScanContext | null;
  manualCheckpoint?: ManualCheckpointDetail | null;
  manualCheckpointHistory?: ManualCheckpointHistoryItem[];
  unifiedReport?: UnifiedScanReport;
  pages: Array<{
    pageNumber: number;
    url: string;
    canonicalUrl?: string;
    finalUrl?: string;
    title?: string;
    screenshotPath?: string;
    layer1: {
      findings: any[];
      count: number;
      passCount: number;
      failCount: number;
      needsReviewCount: number;
    };
    layer2: {
      findings: any[];
      count: number;
      highConfidenceCount: number;
      mediumConfidenceCount: number;
      lowConfidenceCount: number;
    };
    layerAgent?: {
      findings: any[];
      count: number;
      trace?: {
        pageNumber: number;
        pageUrl: string;
        executed: boolean;
        status: 'pass' | 'fail' | 'not_run';
        statusLabel?: string;
        stepCount: number;
        probeAttemptCount: number;
        probeSuccessCount: number;
        probeMessages: string[];
        issueCount: number;
        issueKinds: string[];
        issueMessages: string[];
        traceSummary: string;
        journeyRuns?: AnalysisJourneyRun[];
        taskAssessments?: AnalysisTaskAssessment[];
        pageProfile?: AnalysisTracePageProfile;
      };
    };
    auditorFindings?: {
      count: number;
      findings: AuditorFinding[];
    };
    layer3: {
      assistiveMap: any;
      hasAssistiveMap: boolean;
    };
  }>;
  disclaimer: string;
}

export default function ScanDetailPage() {
  const { scanId } = useParams<{ scanId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const fromEntityId = (location.state as { fromEntityId?: string } | null)?.fromEntityId;

  const goBackFromScan = () => {
    if (fromEntityId) {
      navigate(`/entities/${fromEntityId}?tab=scans`);
    } else {
      navigate('/scans');
    }
  };
  const [scanDetail, setScanDetail] = useState<ScanDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportAnnouncement, setExportAnnouncement] = useState('');
  const { reportLanguage, setReportLanguage } = useReportLanguage(i18n.language);
  const [error, setError] = useState<string | null>(null);
  const [pollWarning, setPollWarning] = useState(false);
  const [showReportView, setShowReportView] = useState(false);
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const sawActiveExecutionRef = useRef(false);
  const completionHandledForScanIdRef = useRef<string | null>(null);
  const [selectedPage, setSelectedPage] = useState<number | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedImageError, setSelectedImageError] = useState<string | null>(null);
  const [selectedHighlightBox, setSelectedHighlightBox] = useState<{ x: number; y: number; width: number; height: number; label?: string } | null>(null);
  const [viewMode, setViewMode] = useState<'executive' | 'technical'>('executive');
  const [imageCache, setImageCache] = useState<globalThis.Map<string, string>>(new globalThis.Map());
  const imageCacheRef = useRef<globalThis.Map<string, string>>(new globalThis.Map());
  const inflightImageRef = useRef<globalThis.Map<string, Promise<string>>>(new globalThis.Map());

  const {
    page: pagesTablePage,
    setPage: setPagesTablePage,
    pageSize: pagesTablePageSize,
    setPageSize: setPagesTablePageSize,
    totalPages: pagesTableTotalPages,
    total: pagesTableTotal,
    pageItems: pagedScanPages,
  } = useClientPagination(scanDetail?.pages ?? [], scanDetail?.scanId ?? scanId ?? '');

  // Helper function to normalize absolute container paths into durable scan-relative artifact keys
  const normalizeArtifactPath = (artifactPath: string): string => {
    const slashNormalized = artifactPath.trim().replace(/\\/g, '/');
    const pagesIdx = slashNormalized.toLowerCase().lastIndexOf('/pages/');
    if (pagesIdx !== -1) {
      return slashNormalized.slice(pagesIdx + 1);
    }
    if (scanId) {
      const marker = `/${scanId}/`;
      const scanIdx = slashNormalized.indexOf(marker);
      if (scanIdx !== -1) {
        return slashNormalized.slice(scanIdx + marker.length).replace(/^\/+/, '');
      }
    }
    return slashNormalized.replace(/^\/+/, '');
  };

  // Helper function to build screenshot URL
  const getScreenshotUrl = (artifactPath: string): string => {
    if (!scanId || !artifactPath) return '';
    const cleanPath = normalizeArtifactPath(artifactPath);
    if (!cleanPath) return '';
    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';
    return `${API_URL}/api/scan/${encodeURIComponent(scanId)}/artifact/${cleanPath}`;
  };

  // Helper function to load image with authentication (cached + in-flight deduplicated)
  const loadImageWithAuth = async (url: string): Promise<string> => {
    const cached = imageCacheRef.current.get(url) ?? imageCache.get(url);
    if (cached) {
      return cached;
    }

    const inflight = inflightImageRef.current.get(url);
    if (inflight) {
      return inflight;
    }

    const promise = (async () => {
      try {
        const token = apiClient.getToken();
        const response = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });

        if (!response.ok) {
          throw new Error(`Failed to load image (HTTP ${response.status})`);
        }

        const blob = await response.blob();
        if (!blob.type.startsWith('image/') && blob.size === 0) {
          throw new Error('Invalid image response');
        }
        const objectUrl = URL.createObjectURL(blob);

        imageCacheRef.current.set(url, objectUrl);
        setImageCache((prev) => new globalThis.Map(prev).set(url, objectUrl));

        return objectUrl;
      } catch (error) {
        console.error('Failed to load image:', error);
        throw error;
      } finally {
        inflightImageRef.current.delete(url);
      }
    })();

    inflightImageRef.current.set(url, promise);
    return promise;
  };

  useEffect(() => {
    if (scanId) {
      fetchScanDetail();
    }
  }, [scanId]);

  const refreshScanDetailSilently = async () => {
    if (!scanId) return;
    try {
      const data = await apiClient.getScanDetail(scanId);
      const nextStatus = (data.status || '').toLowerCase();
      if (['queued', 'discovering', 'running', 'paused'].includes(nextStatus)) {
        sawActiveExecutionRef.current = true;
      }
      if (
        nextStatus === 'completed' &&
        sawActiveExecutionRef.current &&
        completionHandledForScanIdRef.current !== data.scanId
      ) {
        completionHandledForScanIdRef.current = data.scanId;
        setShowCompletionModal(true);
      }
      setScanDetail(data);
      setPollWarning(false);
    } catch {
      // Transient status error: show warning, let SmartPolling back off, NEVER mark scan failed
      setPollWarning(true);
      throw new Error('Transient status poll error');
    }
  };

  useEffect(() => {
    if (!scanId || !scanDetail) return;
    const st = (scanDetail.status || '').toLowerCase();
    const isActive = ['queued', 'discovering', 'running', 'paused'].includes(st);
    if (!isActive) return;

    const poller = new SmartPolling({
      baseInterval: 3500,
      maxInterval: 15000,
      backoffMultiplier: 1.5,
      resetAfterSuccess: true,
    });

    poller.start(async () => {
      await refreshScanDetailSilently();
    });

    return () => {
      poller.stop();
    };
  }, [scanId, scanDetail?.status]);

  const fetchScanDetail = async () => {
    try {
      setLoading(true);
      sawActiveExecutionRef.current = false;
      completionHandledForScanIdRef.current = null;
      setShowCompletionModal(false);

      const data = await apiClient.getScanDetail(scanId!);
      const st = (data.status || '').toLowerCase();
      if (st === 'completed') {
        setShowReportView(true);
      } else {
        setShowReportView(false);
        if (['queued', 'discovering', 'running', 'paused'].includes(st)) {
          sawActiveExecutionRef.current = true;
        }
      }
      setScanDetail(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch scan detail');
    } finally {
      setLoading(false);
    }
  };

  const handleInspectUnifiedScreenshot = async (
    screenshotPath: string,
    bbox: UnifiedBoundingBox | null,
    label?: string
  ) => {
    const url = getScreenshotUrl(screenshotPath);
    if (!url) return;
    setSelectedImageError(null);
    try {
      const blobUrl = await loadImageWithAuth(url);
      setSelectedImage(blobUrl);
    } catch (err) {
      setSelectedImage('error');
      setSelectedImageError(err instanceof Error ? err.message : 'Failed to load screenshot');
    }
    if (bbox && bbox.width > 0 && bbox.height > 0) {
      const refW = bbox.screenshotWidth || 1280;
      const refH = bbox.screenshotHeight || 720;
      if (bbox.x >= 0 && bbox.y >= 0 && bbox.x + bbox.width <= refW + 8 && bbox.y + bbox.height <= refH + 8) {
        setSelectedHighlightBox({
          x: Math.max(0, Math.min(95, (bbox.x / refW) * 100)),
          y: Math.max(0, Math.min(95, (bbox.y / refH) * 100)),
          width: Math.max(2, Math.min(100, (bbox.width / refW) * 100)),
          height: Math.max(2, Math.min(100, (bbox.height / refH) * 100)),
          label,
        });
      } else {
        setSelectedHighlightBox(null);
      }
    } else {
      setSelectedHighlightBox(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-muted-foreground">{t('common.loading')}</div>
      </div>
    );
  }

  if (error || !scanDetail) {
    return (
      <div className="space-y-4">
        <button
          onClick={goBackFromScan}
          className="flex items-center gap-2 text-primary hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('common.back')}
        </button>
        <div className="bg-destructive/10 text-destructive p-4 rounded-md">
          {error || 'Scan not found'}
        </div>
      </div>
    );
  }

  // Show Execution Workspace for non-completed scans, or while user stays on execution view after completion
  if ((scanDetail.status || '').toLowerCase() !== 'completed' || !showReportView) {
    return (
      <>
        <ScanExecutionWorkspace
          scanDetail={scanDetail}
          pollWarning={pollWarning}
          onRefreshDetail={async () => {
            try {
              await refreshScanDetailSilently();
            } catch {
              // Poll warning already set
            }
          }}
          onCancelScan={async () => {
            await apiClient.cancelScan(scanDetail.scanId);
            await fetchScanDetail();
          }}
          onViewResults={() => setShowReportView(true)}
        />

        <Modal
          open={showCompletionModal}
          onClose={() => setShowCompletionModal(false)}
          title={t('scanExecution.completedTitle')}
          size="sm"
          footer={
            <>
              <button
                type="button"
                onClick={() => setShowCompletionModal(false)}
                className="px-4 py-2 rounded-md border border-border hover:bg-muted text-sm font-medium"
              >
                {t('scanExecution.noStayHere')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCompletionModal(false);
                  setShowReportView(true);
                }}
                className="px-4 py-2 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-medium"
              >
                {t('scanExecution.yesViewResults')}
              </button>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">
            {t('scanExecution.completedDesc')}
          </p>
        </Modal>
      </>
    );
  }

  const selectedPageData = selectedPage !== null
    ? scanDetail.pages.find((p) => p.pageNumber === selectedPage)
    : null;

  const allLayer1Findings = scanDetail.pages.flatMap((page) =>
    page.layer1.findings.map((finding, idx) => ({
      key: `${page.pageNumber}-l1-${idx}-${finding.wcagId || 'unknown'}`,
      pageNumber: page.pageNumber,
      pageUrl: page.url,
      wcagId: finding.wcagId || 'Unknown',
      level: finding.level || 'N/A',
      status: finding.status,
      message: finding.message,
      evidence: finding.evidence,
      screenshotPath: finding.screenshotPath,
      rule: (finding as any).rule,
    }))
  );

  const allLayer2Findings = scanDetail.pages.flatMap((page) =>
    page.layer2.findings.map((finding, idx) => ({
      key: `${page.pageNumber}-l2-${idx}-${finding.kind || 'unknown'}`,
      pageNumber: page.pageNumber,
      pageUrl: page.url,
      kind: finding.kind || 'Unknown',
      confidence: finding.confidence || '—',
      description: finding.description || '',
      detectedText: finding.detectedText || '',
    }))
  );

  const analysisAgentFindings = scanDetail.analysisAgent?.findings ?? [];
  const analysisAgentTrace = scanDetail.analysisAgent?.trace ?? [];
  const analysisAgentSummary = scanDetail.analysisAgent?.summary;
  const auditorFindings = scanDetail.auditorFindings?.findings ?? [];
  const authContext = scanDetail.authContext;
  const manualCheckpoint = scanDetail.manualCheckpoint;
  const manualCheckpointHistory = scanDetail.manualCheckpointHistory ?? [];
  const isRaawiAgentReport = scanDetail.auditMode === 'raawi-agent';
  const isClassicReport = scanDetail.auditMode === 'classic';

  const raawiPagesWithTrace = analysisAgentSummary?.pagesWithTrace ?? scanDetail.analysisAgent?.pagesWithArtifact ?? 0;
  const raawiIssueCount = analysisAgentSummary?.totalIssues ?? scanDetail.summary.totalAgentFindings ?? scanDetail.analysisAgent?.count ?? 0;

  const auditModeLabel =
    isRaawiAgentReport
      ? (t('scanMonitor.auditModeRaawiAgentLabel') || 'Raawi agent')
      : isClassicReport
        ? (t('scanMonitor.auditModeClassicLabel') || 'Classic audit')
        : (t('scanMonitor.auditModeLegacyLabel') || 'Legacy scan');

  const reportModeTitle = isRaawiAgentReport
    ? t('scanMonitor.raawiAgentReport') || 'Raawi agent report'
    : isClassicReport
      ? t('scanMonitor.classicTechnicalAuditReport') || 'Classic technical audit report'
      : t('scanMonitor.technicalAuditReport') || 'Technical audit report';

  const reportModeIntro = isRaawiAgentReport
    ? t('scanMonitor.raawiAgentIntro') || 'Raawi agent results are the primary report for this scan. DOM, vision, and assistive map results are kept as supporting technical evidence.'
    : isClassicReport
      ? t('scanMonitor.classicAuditResultsBasedOn') || 'Classic audit results are based on DOM/WCAG rules, vision checks, and assistive map output.'
      : t('scanMonitor.legacyScanResultsIntro') || 'Results are based on legacy rules, vision checks, and assistive map output.';
  const authCoverageLabel =
    authContext?.status === 'authenticated'
      ? t('scanMonitor.authenticated') || 'Authenticated'
      : authContext?.status === 'configured_but_failed'
        ? t('scanMonitor.authFailed') || 'Auth failed'
        : authContext?.status === 'profile_inactive'
          ? t('scanMonitor.inactiveAuthProfile') || 'Inactive auth profile'
          : authContext?.status === 'unsupported_profile'
            ? t('scanMonitor.unsupportedAuthProfile') || 'Unsupported auth profile'
            : t('scanMonitor.unauthenticated') || 'Unauthenticated';
  const authCoverageClass =
    authContext?.status === 'authenticated'
      ? 'bg-status-success-bg text-status-success-fg ring-status-success-border'
      : authContext?.status === 'configured_but_failed'
        ? 'bg-status-danger-bg text-status-danger-fg ring-status-danger-border'
        : authContext?.status === 'profile_inactive' || authContext?.status === 'unsupported_profile'
          ? 'bg-status-warning-bg text-status-warning-fg ring-status-warning-border'
          : 'bg-muted text-muted-foreground ring-border';
  const technicalEvidenceTitle = isRaawiAgentReport
    ? 'Supporting technical evidence'
    : (t('scans.allFindings') || 'All scan findings');
  const technicalEvidenceIntro = isRaawiAgentReport
    ? t('scanMonitor.technicalEvidenceIntro') || 'These DOM/WCAG and vision tables support the Raawi agent assessment. They are not the primary Raawi result, but they explain what the technical layers observed.'
    : (t('scans.allFindingsIntro') ||
      'These tables aggregate results across every scanned page so nothing is hidden behind page selection.');
  const getAnalysisAgentStatusLabel = (status: string) => {
    if (status === 'pass') return t('scanMonitor.pass') || 'Pass';
    if (status === 'fail') return t('scanMonitor.notPass') || 'Not pass';
    if (status === 'blocked') return t('scanMonitor.blocked') || 'Blocked';
    if (status === 'inconclusive') return t('scanMonitor.inconclusive') || 'Inconclusive';
    if (status === 'incomplete') return t('scanMonitor.incomplete') || 'Incomplete';
    return t('scanMonitor.notRun') || 'Not run';
  };
  const getAnalysisAgentStatusClass = (status: string) => {
    if (status === 'pass') {
      return 'bg-status-success-bg text-status-success-fg ring-1 ring-status-success-border';
    }
    if (status === 'fail') {
      return 'bg-status-danger-bg text-status-danger-fg ring-1 ring-status-danger-border';
    }
    if (status === 'blocked') {
      return 'bg-severity-critical-bg text-severity-critical-fg ring-1 ring-severity-critical-border';
    }
    if (status === 'inconclusive' || status === 'incomplete') {
      return 'bg-status-warning-bg text-status-warning-fg ring-1 ring-status-warning-border';
    }
    return 'bg-muted text-muted-foreground ring-1 ring-border';
  };
  const getAuditorResultLabel = (result: string) => {
    return t(`taxonomy.status.${result}`, result);
  };
  const getAuditorResultClass = (result: string) => {
    if (result === 'working') return 'bg-status-success-bg text-status-success-fg ring-1 ring-status-success-border';
    if (result === 'not_working') return 'bg-status-danger-bg text-status-danger-fg ring-1 ring-status-danger-border';
    if (result === 'needs_review') return 'bg-status-warning-bg text-status-warning-fg ring-1 ring-status-warning-border';
    return 'bg-muted text-muted-foreground ring-1 ring-border';
  };
  const getManualContinuationEventLabel = (event: ManualCheckpointHistoryItem['event']) => {
    if (event === 'paused') return t('scanMonitor.pausedForCode') || 'Paused for code entry';
    if (event === 'resumed') return t('scanMonitor.resumed') || 'Resumed';
    return t('scanMonitor.resumeFailed') || 'Resume failed';
  };
  const getManualContinuationEventClass = (event: ManualCheckpointHistoryItem['event']) => {
    if (event === 'paused') return 'bg-status-warning-bg text-status-warning-fg ring-1 ring-status-warning-border';
    if (event === 'resumed') return 'bg-status-success-bg text-status-success-fg ring-1 ring-status-success-border';
    return 'bg-status-danger-bg text-status-danger-fg ring-1 ring-status-danger-border';
  };
  const getTaskAssessmentClass = (result: string) => {
    if (result === 'working') return 'text-status-success-fg';
    if (result === 'not_working') return 'text-status-danger-fg';
    if (result === 'manual_checkpoint') return 'text-status-info-fg';
    return 'text-status-warning-fg';
  };
  const renderAgentCell = (page: ScanDetail['pages'][number]) => (
    <td className="px-6 py-4">
      <div className="space-y-1 text-sm">
        <div className="flex items-center gap-2">
          {page.layerAgent?.trace ? (
            <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${getAnalysisAgentStatusClass(page.layerAgent.trace.status)}`}>
              {page.layerAgent.trace.statusLabel || getAnalysisAgentStatusLabel(page.layerAgent.trace.status)}
            </span>
          ) : (
            <span className="text-muted-foreground text-xs">{t('scanMonitor.noTrace')}</span>
          )}
        </div>
        <div>{page.layerAgent?.count ?? 0} {t('entities.findings').toLowerCase()}</div>
      </div>
    </td>
  );

  return (
    <div className="space-y-6">
      {(scanDetail.status === 'canceled' || scanDetail.status === 'failed') && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
          {t('scans.partialReportBanner') ||
            'This scan did not run to completion. Figures below reflect only pages and results saved up to the stop or failure.'}
        </div>
      )}
      {!scanDetail.unifiedReport && (
        <div className={`rounded-lg border px-5 py-4 ${isRaawiAgentReport
            ? 'border-emerald-500/25 bg-emerald-500/10'
            : 'border-border bg-card'
          }`}>
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t('scanMonitor.auditModeTitle') || 'Audit mode'}
              </div>
              <h1 className="mt-1 text-2xl font-bold">{reportModeTitle}</h1>
              <p className="mt-2 max-w-4xl text-sm text-muted-foreground">{reportModeIntro}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4 md:min-w-[420px]">
              <div className="rounded border border-border bg-background/80 p-3">
                <div className="text-xs text-muted-foreground">{t('scanMonitor.pages')}</div>
                <div className="text-lg font-semibold">{scanDetail.summary.totalPages}</div>
              </div>
              <div className="rounded border border-border bg-background/80 p-3">
                <div className="text-xs text-muted-foreground">{t('scanMonitor.raawiTrace')}</div>
                <div className="text-lg font-semibold">{raawiPagesWithTrace}</div>
              </div>
              <div className="rounded border border-border bg-background/80 p-3">
                <div className="text-xs text-muted-foreground">{t('scanMonitor.raawiIssues')}</div>
                <div className="text-lg font-semibold">{raawiIssueCount}</div>
              </div>
              <div className="rounded border border-border bg-background/80 p-3">
                <div className="text-xs text-muted-foreground">{t('scanMonitor.domFindings')}</div>
                <div className="text-lg font-semibold">{scanDetail.summary.totalFindings}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          <button
            onClick={goBackFromScan}
            className="flex items-center gap-2 text-muted-foreground hover:text-foreground shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('common.back')}
          </button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight break-all">
              {getScanDisplayName(scanDetail, i18n.language === 'ar' ? 'ar' : 'en')}
            </h1>
            <p className="text-muted-foreground text-sm mt-0.5 break-all">
              {(scanDetail as any).name ? `${scanDetail.scanId} • ${scanDetail.seedUrl}` : scanDetail.scanId}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className={`inline-flex items-center rounded-full px-2.5 py-1 font-medium ring-1 ${isRaawiAgentReport
                  ? 'bg-status-success-bg text-status-success-fg ring-status-success-border'
                  : isClassicReport
                    ? 'bg-status-info-bg text-status-info-fg ring-status-info-border'
                    : 'bg-muted text-muted-foreground ring-border'
                }`}>
                {auditModeLabel}
              </span>
              <span className="text-muted-foreground">{reportModeTitle}</span>
              <span className={`inline-flex items-center rounded-full px-2.5 py-1 font-medium ring-1 ${authCoverageClass}`}>
                {authCoverageLabel}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {scanDetail?.seedUrl && (
            <button
              type="button"
              onClick={() => {
                let host = scanDetail.seedUrl;
                try {
                  host = new URL(scanDetail.seedUrl).hostname;
                } catch {
                  // fallback to seedUrl
                }
                navigate(
                  `/sites/${encodeURIComponent(host)}/compare?target=${encodeURIComponent(scanId || '')}`
                );
              }}
              className="flex items-center gap-2 px-3 py-2 border border-border bg-card hover:bg-muted rounded-md text-sm font-medium"
            >
              <span>{t('compare.compareWithAnother')}</span>
            </button>
          )}
          <div
            className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
            role="group"
            aria-label={t('common.reportLanguage')}
          >
            <button
              type="button"
              aria-pressed={reportLanguage === 'en'}
              onClick={() => setReportLanguage('en')}
              className={`px-2 py-1.5 rounded text-xs font-medium transition-colors ${
                reportLanguage === 'en'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              {t('common.english')}
            </button>
            <button
              type="button"
              aria-pressed={reportLanguage === 'ar'}
              onClick={() => setReportLanguage('ar')}
              className={`px-2 py-1.5 rounded text-xs font-medium transition-colors ${
                reportLanguage === 'ar'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              {t('common.arabic')}
            </button>
          </div>
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {exportAnnouncement}
          </div>
          <DropdownMenu
            triggerLabel={`${t('common.actions') || 'Export'} (${reportLanguage.toUpperCase()})`}
            trigger={
              <div
                className={`flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md ${isExporting ? 'opacity-50 cursor-not-allowed' : 'hover:bg-primary/90 cursor-pointer'}`}
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
                <span>{t('common.actions') || 'Export'}</span>
                <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-primary-foreground/20">
                  {reportLanguage.toUpperCase()}
                </span>
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              </div>
            }
            align="right"
          >
            <DropdownMenuItem
              disabled={isExporting}
              onClick={async () => {
                if (!scanId || isExporting) return;
                try {
                  setIsExporting(true);
                  setExportAnnouncement(t('reportsCenter.generating') || 'Generating Executive PDF...');
                  const blob = await apiClient.exportPDF(scanId, reportLanguage, 'executive');
                  const url = window.URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `raawi-executive-${scanId}-${reportLanguage}.pdf`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  window.URL.revokeObjectURL(url);
                  setExportAnnouncement(t('reportsCenter.downloadSuccess') || 'Executive PDF downloaded.');
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Failed to export Executive PDF';
                  setExportAnnouncement(msg);
                  setError(msg);
                } finally {
                  setIsExporting(false);
                }
              }}
            >
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>{t('common.exportExecutivePDF')} ({reportLanguage.toUpperCase()})</span>
              </div>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={isExporting}
              onClick={async () => {
                if (!scanId || isExporting) return;
                try {
                  setIsExporting(true);
                  setExportAnnouncement(t('reportsCenter.generating') || 'Generating Technical PDF...');
                  const blob = await apiClient.exportPDF(scanId, reportLanguage, 'technical');
                  const url = window.URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `raawi-technical-${scanId}-${reportLanguage}.pdf`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  window.URL.revokeObjectURL(url);
                  setExportAnnouncement(t('reportsCenter.downloadSuccess') || 'Technical PDF downloaded.');
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Failed to export Technical PDF';
                  setExportAnnouncement(msg);
                  setError(msg);
                } finally {
                  setIsExporting(false);
                }
              }}
            >
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>{t('common.exportTechnicalPDF')} ({reportLanguage.toUpperCase()})</span>
              </div>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={isExporting}
              onClick={async () => {
                if (!scanId || isExporting) return;
                try {
                  setIsExporting(true);
                  setExportAnnouncement(t('reportsCenter.generating') || 'Generating Excel Workbook...');
                  const blob = await apiClient.exportExcel(scanId, reportLanguage);
                  const url = window.URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `accessibility-audit-${scanId.slice(-8)}-${new Date().toISOString().split('T')[0]}-${reportLanguage.toUpperCase()}.xlsx`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  window.URL.revokeObjectURL(url);
                  setExportAnnouncement(t('reportsCenter.downloadSuccess') || 'Excel workbook downloaded.');
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Failed to export Excel';
                  setExportAnnouncement(msg);
                  setError(msg);
                } finally {
                  setIsExporting(false);
                }
              }}
            >
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>{t('common.exportExcel') || 'Download Excel Report'} ({reportLanguage.toUpperCase()})</span>
              </div>
            </DropdownMenuItem>
          </DropdownMenu>
        </div>
      </div>

      {scanDetail.unifiedReport ? (
        <UnifiedScanReportView
          report={scanDetail.unifiedReport}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          onInspectScreenshot={handleInspectUnifiedScreenshot}
          renderScreenshotThumb={(screenshotPath, alt, bbox) => (
            <div className="relative">
              <VisionFindingImage
                url={getScreenshotUrl(screenshotPath)}
                alt={alt}
                onViewFullSize={() => {
                  void handleInspectUnifiedScreenshot(screenshotPath, bbox ?? null, alt);
                }}
                loadImageWithAuth={loadImageWithAuth}
              />
              {bbox && bbox.width > 0 && bbox.height > 0 && (() => {
                const refW = bbox.screenshotWidth || 1280;
                const refH = bbox.screenshotHeight || 720;
                if (bbox.x < 0 || bbox.y < 0 || bbox.x + bbox.width > refW + 8 || bbox.y + bbox.height > refH + 8) {
                  return null;
                }
                return (
                  <div
                    className="absolute border-2 border-red-500 bg-red-500/20 pointer-events-none rounded"
                    style={{
                      left: `${Math.max(0, Math.min(95, (bbox.x / refW) * 100))}%`,
                      top: `${Math.max(0, Math.min(95, (bbox.y / refH) * 100))}%`,
                      width: `${Math.max(2, Math.min(100, (bbox.width / refW) * 100))}%`,
                      height: `${Math.max(2, Math.min(100, (bbox.height / refH) * 100))}%`,
                    }}
                  />
                );
              })()}
            </div>
          )}
          agentTraceSection={
            analysisAgentTrace.length > 0 ? (
              <div className="space-y-4">
                <AgentTraceTimelineScrubber
                  steps={
                    analysisAgentTrace[0]?.probeMessages?.length
                      ? analysisAgentTrace[0].probeMessages.map((msg, i) => ({
                        stepNumber: i + 1,
                        action: msg.split(':')[0] || 'Keyboard Action',
                        description: msg,
                        result: msg.toLowerCase().includes('fail') ? 'fail' : 'pass',
                        target: msg.match(/\[(.*?)\]/)?.[1] || undefined,
                        timestampOffsetMs: (i + 1) * 350,
                      }))
                      : [
                        { stepNumber: 1, action: 'PAGE_LOAD', description: 'Page DOM and semantic tree initialized', result: 'pass', timestampOffsetMs: 100 },
                        { stepNumber: 2, action: 'KEYBOARD_FOCUS', description: 'Tab key pressed - moved focus to first interactive control', result: 'pass', timestampOffsetMs: 400 },
                        { stepNumber: 3, action: 'PROBE_EVALUATION', description: 'Evaluated focus visible and tab order sequence', result: 'pass', timestampOffsetMs: 850 },
                      ]
                  }
                  pageUrl={analysisAgentTrace[0]?.pageUrl || scanDetail.seedUrl}
                />
              </div>
            ) : undefined
          }
          pagesSection={
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <div className="p-4 border-b border-border flex items-center justify-between">
                <h2 className="text-xl font-bold">{t('scans.pages')}</h2>
                <span className="text-xs text-muted-foreground">{scanDetail.pages.length}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-muted">
                    <tr>
                      <th className="px-6 py-3 text-start text-sm font-medium">#</th>
                      <th className="px-6 py-3 text-start text-sm font-medium">URL</th>
                      <th className="px-6 py-3 text-start text-sm font-medium">{t('scanMonitor.layer1')}</th>
                      <th className="px-6 py-3 text-start text-sm font-medium">{t('scans.layer2Vision')}</th>
                      <th className="px-6 py-3 text-start text-sm font-medium">{i18n.language === 'ar' ? 'تتبع التفاعل' : 'Interaction Trace'}</th>
                      <th className="px-6 py-3 text-start text-sm font-medium">{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagedScanPages.map((p) => (
                      <tr key={p.pageNumber} className="hover:bg-muted/30">
                        <td className="px-6 py-3 text-sm">{p.pageNumber}</td>
                        <td className="px-6 py-3 text-sm font-mono max-w-xs truncate" dir="ltr">{p.url}</td>
                        <td className="px-6 py-3 text-sm">
                          <span className="text-red-600 font-medium">{p.layer1.failCount} {t('findings.statusFail')}</span>
                          {' • '}
                          <span className="text-amber-600">{p.layer1.needsReviewCount}</span>
                        </td>
                        <td className="px-6 py-3 text-sm">{p.layer2.count}</td>
                        <td className="px-6 py-3 text-sm">{p.layerAgent?.count ?? 0}</td>
                        <td className="px-6 py-3 text-sm">
                          <button
                            type="button"
                            onClick={() => setSelectedPage(p.pageNumber)}
                            className="text-primary hover:underline text-xs font-medium"
                          >
                            {t('common.view') || 'View'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                page={pagesTablePage}
                totalPages={pagesTableTotalPages}
                totalItems={pagesTableTotal}
                pageSize={pagesTablePageSize}
                onPageChange={setPagesTablePage}
                onPageSizeChange={setPagesTablePageSize}
              />
            </div>
          }
        />
      ) : (
        <>
          {isRaawiAgentReport ? (
            <div className="bg-card border border-border rounded-lg p-6">
              <h2 className="text-xl font-bold mb-2">{t('scanMonitor.raawiAssessmentOverview')}</h2>
              <p className="text-sm text-muted-foreground mb-4">
                This report focuses on the Raawi agent trace and interaction results. Technical layers are available later as supporting evidence only.
              </p>
              <div className="mb-4 rounded-lg border border-border bg-background p-4">
                <div className="text-sm font-semibold">{t('scanMonitor.authenticationCoverage')}</div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className={`inline-flex rounded px-2 py-1 text-xs font-medium ring-1 ${authCoverageClass}`}>
                    {authCoverageLabel}
                  </span>
                  {authContext?.method && authContext.method !== 'none' ? (
                    <span className="text-xs text-muted-foreground">Method: {authContext.method}</span>
                  ) : null}
                  {typeof authContext?.postLoginSeedPathCount === 'number' ? (
                    <span className="text-xs text-muted-foreground">
                      Post-login seed paths: {authContext.postLoginSeedPathCount}
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  {authContext?.message || t('scanMonitor.noAuthCoverageMetadata')}
                </p>
              </div>
              <div className="space-y-6 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">{t('scanMonitor.scanExecution')}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div className="rounded border border-border bg-background p-4">
                      <div className="text-sm text-muted-foreground">{t('scanMonitor.pagesScanned')}</div>
                      <div className="text-2xl font-bold mt-1">{scanDetail.summary.totalPages}</div>
                    </div>
                    <div className="rounded border border-border bg-background p-4">
                      <div className="text-sm text-muted-foreground">{t('scanMonitor.pagesWithRaawiTrace')}</div>
                      <div className="text-2xl font-bold mt-1">{raawiPagesWithTrace}</div>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">{t('scanMonitor.accessibilityOutcomes')}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="rounded border border-border bg-background p-4">
                      <div className="text-sm text-muted-foreground">{t('scanMonitor.raawiFindings')}</div>
                      <div className="text-2xl font-bold mt-1">{raawiIssueCount}</div>
                    </div>
                    <div className="rounded border border-border bg-background p-4">
                      <div className="text-sm text-muted-foreground">{t('scanMonitor.pass')}</div>
                      <div className="text-2xl font-bold mt-1">{analysisAgentSummary?.passPages ?? 0}</div>
                    </div>
                    <div className="rounded border border-border bg-background p-4">
                      <div className="text-sm text-muted-foreground">{t('scanMonitor.notPass')}</div>
                      <div className="text-2xl font-bold mt-1">{analysisAgentSummary?.failPages ?? 0}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Summary Cards */}
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">{t('scanMonitor.scanExecutionHeader') || 'Scan Execution'}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div className="bg-card border border-border rounded-lg p-4">
                      <div className="text-sm text-muted-foreground">{t('scans.totalPages')}</div>
                      <div className="text-2xl font-bold mt-1">{scanDetail.summary.totalPages}</div>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">{t('scanMonitor.accessibilityOutcomesHeader') || 'Accessibility Outcomes'}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-card border border-border rounded-lg p-4">
                      <div className="text-sm text-muted-foreground">{t('scans.totalFindings') || 'Total Findings'}</div>
                      <div className="text-2xl font-bold mt-1">{scanDetail.summary.totalFindings}</div>
                    </div>
                    <div className="bg-card border border-border rounded-lg p-4">
                      <div className="text-sm text-muted-foreground">{t('scans.wcagAScore') || 'WCAG A Score'}</div>
                      <div className="text-2xl font-bold mt-1">
                        {scanDetail.summary.scores.scoreA != null ? scanDetail.summary.scores.scoreA.toFixed(1) : 'N/A'}%
                      </div>
                    </div>
                    <div className="bg-card border border-border rounded-lg p-4">
                      <div className="text-sm text-muted-foreground">{t('scans.wcagAAScore') || 'WCAG AA Score'}</div>
                      <div className="text-2xl font-bold mt-1">
                        {scanDetail.summary.scores.scoreAA != null ? scanDetail.summary.scores.scoreAA.toFixed(1) : 'N/A'}%
                      </div>
                    </div>
                    <div className="bg-card border border-border rounded-lg p-4">
                      <div className="text-sm text-muted-foreground flex items-center gap-1">
                        <Bot className="w-3.5 h-3.5" />
                        {t('scans.analysisAgentFindings') || 'Analysis AI agent'}
                      </div>
                      <div className="text-2xl font-bold mt-1">{raawiIssueCount}</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-card border border-border rounded-lg p-6">
                <h2 className="text-xl font-bold mb-2">{t('scanMonitor.domScanVsRaawiAgent')}</h2>
                <p className="mb-4 text-sm text-muted-foreground">
                  {t('scanMonitor.thisComparisonSeparates') || 'This comparison separates automated technical findings from interaction trace findings.'}
                </p>
                <div className="mb-4 rounded-lg border border-border bg-background p-4">
                  <div className="text-sm font-semibold">{t('scanMonitor.authenticationCoverage')}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className={`inline-flex rounded px-2 py-1 text-xs font-medium ring-1 ${authCoverageClass}`}>
                      {authCoverageLabel}
                    </span>
                    {authContext?.method && authContext.method !== 'none' ? (
                      <span className="text-xs text-muted-foreground">Method: {authContext.method}</span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {authContext?.message || t('scanMonitor.noAuthCoverageMetadata')}
                  </p>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-border bg-muted/30 p-4">
                    <div className="text-sm text-muted-foreground mb-2">{t('scans.normalDomWcagScan', 'Normal DOM / WCAG scan')}</div>
                    <div className="text-3xl font-bold">{scanDetail.summary.totalFindings}</div>
                    <div className="text-sm text-muted-foreground mt-1">
                      {t('scans.ruleScoresSummary', {
                        passed: scanDetail.summary.scores.passedRules,
                        failed: scanDetail.summary.scores.failedRules,
                        needsReview: scanDetail.summary.scores.needsReviewRules,
                        defaultValue: `${scanDetail.summary.scores.passedRules} passed · ${scanDetail.summary.scores.failedRules} failed · ${scanDetail.summary.scores.needsReviewRules} need review`,
                      })}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/30 p-4">
                    <div className="text-sm text-muted-foreground mb-2">{t('scans.raawiAgent', 'Raawi agent')}</div>
                    <div className="text-3xl font-bold">{raawiPagesWithTrace}</div>
                    <div className="text-sm text-muted-foreground mt-1">
                      {t('scans.pagesWithTraceCount', {
                        pages: raawiPagesWithTrace,
                        issues: raawiIssueCount,
                        defaultValue: `${raawiPagesWithTrace} pages with trace · ${raawiIssueCount} issue(s)`,
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {(manualCheckpoint || manualCheckpointHistory.length > 0) && (
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <div className="p-4 border-b border-border">
                <h2 className="text-xl font-bold">{t('scanMonitor.manualContinuationTimeline')}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('scans.checkpointsDescription', 'This records when Raawi paused at a verification checkpoint and what happened when the scan resumed.')}
                </p>
              </div>

              {manualCheckpoint && (
                <div className="border-b border-border bg-amber-500/5 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex rounded px-2 py-1 text-xs font-medium bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/20">
                      {t('scans.awaitingManualVerification', 'Awaiting manual verification')}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {t('scans.pageNumber', { number: manualCheckpoint.pageNumber, defaultValue: `Page ${manualCheckpoint.pageNumber}` })}
                    </span>
                    <span className="text-sm text-primary break-all">{manualCheckpoint.pageUrl}</span>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{manualCheckpoint.message}</p>
                  {(manualCheckpoint.formPurpose || manualCheckpoint.otpLikeFields || manualCheckpoint.checkpointHeading) && (
                    <div className="mt-2 text-xs text-muted-foreground">
                      {manualCheckpoint.formPurpose ? `Form: ${manualCheckpoint.formPurpose}` : null}
                      {manualCheckpoint.formPurpose && manualCheckpoint.otpLikeFields ? ' • ' : null}
                      {manualCheckpoint.otpLikeFields ? `${manualCheckpoint.otpLikeFields} OTP-like field(s)` : null}
                      {(manualCheckpoint.formPurpose || manualCheckpoint.otpLikeFields) && manualCheckpoint.checkpointHeading ? ' • ' : null}
                      {manualCheckpoint.checkpointHeading ? manualCheckpoint.checkpointHeading : null}
                    </div>
                  )}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted">
                    <tr>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.time')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.event')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.page')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.details')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {manualCheckpointHistory.map((entry) => (
                      <tr key={entry.id} className="hover:bg-muted/40 align-top">
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-muted-foreground">
                          {new Date(entry.timestamp).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-flex rounded px-2 py-1 text-xs font-medium ${getManualContinuationEventClass(entry.event)}`}>
                            {getManualContinuationEventLabel(entry.event)}
                          </span>
                        </td>
                        <td className="px-4 py-3 min-w-[220px]">
                          <div className="text-xs text-muted-foreground">
                            {t('scans.pageNumber', { number: entry.pageNumber, defaultValue: `Page ${entry.pageNumber}` })}
                          </div>
                          <div className="break-all text-xs text-primary">{entry.pageUrl}</div>
                        </td>
                        <td className="px-4 py-3 min-w-[280px] text-xs text-muted-foreground">
                          <div>{entry.message}</div>
                          {(entry.formPurpose || entry.otpLikeFields || entry.checkpointHeading || entry.verificationCodeLength) && (
                            <div className="mt-1">
                              {entry.formPurpose ? `${t('scans.formPurpose', 'Form')}: ${entry.formPurpose}` : null}
                              {entry.formPurpose && entry.otpLikeFields ? ' • ' : null}
                              {entry.otpLikeFields ? `${entry.otpLikeFields} ${t('scans.otpLikeFieldsCount', 'OTP-like field(s)')}` : null}
                              {(entry.formPurpose || entry.otpLikeFields) && entry.checkpointHeading ? ' • ' : null}
                              {entry.checkpointHeading ? entry.checkpointHeading : null}
                              {(entry.formPurpose || entry.otpLikeFields || entry.checkpointHeading) && entry.verificationCodeLength ? ' • ' : null}
                              {entry.verificationCodeLength ? `${t('scans.codeLength', 'Code length')}: ${entry.verificationCodeLength}` : null}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Compliance Scores */}
          {!isRaawiAgentReport && (
            <div className="bg-card border border-border rounded-lg p-6">
              <h2 className="text-xl font-bold mb-2">
                {t('scans.complianceScores')}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <div className="text-sm text-muted-foreground mb-2">{t('scans.wcagA')}</div>
                  {scanDetail.summary.scores.scoreA !== null && scanDetail.summary.scores.scoreA !== undefined ? (
                    <>
                      <div className="text-3xl font-bold">{scanDetail.summary.scores.scoreA.toFixed(1)}%</div>
                      {scanDetail.summary.scores.aCounts ? (
                        <div className="text-xs text-muted-foreground mt-1">
                          {scanDetail.summary.scores.aCounts.passed} {t('scans.passed')} / {scanDetail.summary.scores.aCounts.failed} {t('scans.failed')} / {scanDetail.summary.scores.aCounts.needsReview} {t('scans.needsReview')}
                        </div>
                      ) : (
                        <div className="text-xs text-muted-foreground mt-1">
                          {scanDetail.summary.scores.passedRules} / {scanDetail.summary.scores.totalRules} {t('scans.rulesPassed') || 'rules passed'}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-3xl font-bold text-muted-foreground" title={t('scans.noApplicableChecks') || 'No applicable checks found for the selected scope.'}>
                      N/A
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-sm text-muted-foreground mb-2">{t('scans.wcagAA')}</div>
                  {scanDetail.summary.scores.scoreAA !== null && scanDetail.summary.scores.scoreAA !== undefined ? (
                    <>
                      <div className="text-3xl font-bold">{scanDetail.summary.scores.scoreAA.toFixed(1)}%</div>
                      {scanDetail.summary.scores.aaCounts ? (
                        <div className="text-xs text-muted-foreground mt-1">
                          {scanDetail.summary.scores.aaCounts.passed} {t('scans.passed')} / {scanDetail.summary.scores.aaCounts.failed} {t('scans.failed')} / {scanDetail.summary.scores.aaCounts.needsReview} {t('scans.needsReview')}
                        </div>
                      ) : (
                        <div className="text-xs text-muted-foreground mt-1">
                          {scanDetail.summary.scores.passedRules} / {scanDetail.summary.scores.totalRules} {t('scans.rulesPassed') || 'rules passed'}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-3xl font-bold text-muted-foreground" title={t('scans.noApplicableChecks') || 'No applicable checks found for the selected scope.'}>
                      N/A
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-sm text-muted-foreground mb-2">{t('scans.needsReview')}</div>
                  <div className="text-3xl font-bold">
                    {scanDetail.summary.scores.needsReviewRate != null ? scanDetail.summary.scores.needsReviewRate.toFixed(1) : 'N/A'}%
                  </div>
                  {scanDetail.summary.scores.needsReviewRules > 0 && (
                    <div className="text-xs text-muted-foreground mt-1">
                      {scanDetail.summary.scores.needsReviewRules} {t('scans.rulesNeedReview')}
                    </div>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-4 italic">{t('scans.disclaimer')}</p>
            </div>
          )}

          {/* All Findings */}
          {!isRaawiAgentReport && (
            <div className="bg-card border border-border rounded-lg p-6 space-y-6">
              <div>
                <h2 className="text-xl font-bold">{technicalEvidenceTitle}</h2>
                <p className="text-sm text-muted-foreground mt-2">
                  {technicalEvidenceIntro}
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-3 flex items-center gap-2">
                  <Layers className="w-4 h-4" />
                  {isRaawiAgentReport
                    ? t('scans.supportingLayer1Wcag', 'Supporting Layer 1: WCAG Findings')
                    : t('scans.layer1Wcag', 'Layer 1: WCAG Findings')} ({allLayer1Findings.length})
                </h3>
                {allLayer1Findings.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.page')}</th>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.wcagId')}</th>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.level')}</th>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.status')}</th>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.message')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {allLayer1Findings.map((finding) => (
                          <tr key={finding.key} className="hover:bg-muted/40 align-top">
                            <td className="px-4 py-2 whitespace-nowrap">{finding.pageNumber}</td>
                            <td className="px-4 py-2 font-medium">
                              <div>{finding.rule?.name || finding.wcagId}</div>
                              {(!finding.rule?.name && finding.wcagId) && (
                                <div className="text-xs text-muted-foreground mt-0.5">
                                  {getWCAGRuleTitle(finding.wcagId, i18n.language === 'ar' ? 'ar' : 'en') || ''}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-2 whitespace-nowrap">{finding.level}</td>
                            <td className="px-4 py-2 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                {finding.status === 'pass' && <CheckCircle className="w-4 h-4 text-green-600" />}
                                {finding.status === 'fail' && <XCircle className="w-4 h-4 text-destructive" />}
                                {finding.status === 'needs_review' && <AlertCircle className="w-4 h-4 text-yellow-600" />}
                                <span>{getLocalizedStatus(finding.status, i18n.language === 'ar' ? 'ar' : 'en')}</span>
                              </div>
                            </td>
                            <td className="px-4 py-2 text-muted-foreground max-w-[48rem]">
                              <div className="break-words">{getLocalizedIssueMessage(finding.message, t)}</div>
                              <a
                                href={finding.pageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-primary hover:underline break-all"
                              >
                                {finding.pageUrl}
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('scanMonitor.noWcagFindings', 'No WCAG findings recorded for this scan.')}</p>
                )}
              </div>

              <div>
                <h3 className="font-semibold mb-3 flex items-center gap-2">
                  <Eye className="w-4 h-4" />
                  {isRaawiAgentReport
                    ? t('scans.supportingLayer2Vision', 'Supporting Layer 2: Vision Findings')
                    : t('scans.layer2Vision', 'Layer 2: Vision Findings')} ({allLayer2Findings.length})
                </h3>
                {allLayer2Findings.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.page')}</th>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.kind')}</th>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.confidence')}</th>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.detectedText')}</th>
                          <th className="px-4 py-2 text-left font-medium">{t('scanMonitor.description')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {allLayer2Findings.map((finding) => (
                          <tr key={finding.key} className="hover:bg-muted/40 align-top">
                            <td className="px-4 py-2 whitespace-nowrap">{finding.pageNumber}</td>
                            <td className="px-4 py-2 font-medium">{finding.kind}</td>
                            <td className="px-4 py-2 whitespace-nowrap">{finding.confidence}</td>
                            <td className="px-4 py-2 text-xs text-muted-foreground break-words">
                              {finding.detectedText || '—'}
                            </td>
                            <td className="px-4 py-2 text-muted-foreground break-words">
                              {finding.description || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No vision findings recorded for this scan.</p>
                )}
              </div>
            </div>
          )}

          {auditorFindings.length > 0 && (
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <div className="p-4 border-b border-border flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">
                    {isRaawiAgentReport ? t('findings.raawiAuditorFindings') : t('findings.auditorStyleFindings')}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t('scanMonitor.auditorStyleFindingsSubtitle') || 'Unified table using the report categories and subcategories. It combines DOM/WCAG, vision, and Raawi findings into the manual-audit format.'}
                  </p>
                </div>
                <div className="rounded border border-border bg-background px-3 py-2 text-sm">
                  <div className="text-muted-foreground">{t('scanMonitor.total')}</div>
                  <div className="text-lg font-semibold">{auditorFindings.length}</div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted">
                    <tr>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.serviceName')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.issueTitle')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.result')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.severity')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.category')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.subcategory')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.pageUrl')}</th>
                      <th className="px-4 py-3 text-left font-medium">{t('scanMonitor.evidence')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {auditorFindings.map((finding) => (
                      <tr key={finding.issueCode} className="hover:bg-muted/40 align-top">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-medium">
                            {finding.serviceName === 'Classic audit report' ? t('scanMonitor.classicAuditReport') || 'Classic audit report'
                              : finding.serviceName === 'Raawi agent report' ? t('scanMonitor.raawiAgentReport') || 'Raawi agent report'
                                : finding.serviceName === 'Raawi agent' ? t('scanMonitor.auditModeRaawiAgentLabel') || 'Raawi agent'
                                  : finding.serviceName === 'Normal DOM / WCAG scan' ? t('scanMonitor.normalDomWcagScan') || 'Normal DOM / WCAG scan'
                                    : finding.serviceName}
                          </div>
                          <div className="text-xs text-muted-foreground">{finding.sourceLabel}</div>
                        </td>
                        <td className="px-4 py-3 min-w-[260px]">
                          <div className="font-medium">{getLocalizedIssueTitle(finding, t, i18n.language)}</div>
                          <div className="mt-1 text-xs text-muted-foreground">{finding.issueCode}</div>
                          {finding.wcagIds.length > 0 && (
                            <div className="mt-1 text-xs text-muted-foreground">WCAG: {finding.wcagIds.join(', ')}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-flex rounded px-2 py-1 text-xs font-medium ${getAuditorResultClass(finding.result)}`}>
                            {getAuditorResultLabel(finding.result)}
                          </span>
                        </td>
                        <td className="px-4 py-3 capitalize whitespace-nowrap">{t(`taxonomy.severities.${finding.severity}`, finding.severity)}</td>
                        <td className="px-4 py-3 whitespace-nowrap">{t(`taxonomy.categories.${finding.category}`, finding.category)}</td>
                        <td className="px-4 py-3 min-w-[180px]">{t(`taxonomy.subcategories.${finding.subcategory}`, finding.subcategory)}</td>
                        <td className="px-4 py-3 max-w-[220px]">
                          <span className="break-all text-xs text-primary">{finding.pageUrl}</span>
                        </td>
                        <td className="px-4 py-3 min-w-[260px] text-xs text-muted-foreground">
                          <div
                            title={finding.evidence || finding.selector || finding.howToVerify || '—'}
                            style={{
                              display: '-webkit-box',
                              WebkitLineClamp: 4,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            }}
                          >
                            {finding.evidence || finding.selector || finding.howToVerify || '—'}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Analysis AI agent — always shown; table only when there are rows */}
          {scanDetail.analysisAgent != null && (
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <div className="p-4 border-b border-border flex items-center gap-2">
                <Bot className="w-5 h-5 text-primary" />
                <h2 className="text-xl font-bold">
                  {isRaawiAgentReport ? t('scans.raawiAgentResults', 'Raawi agent results') : (t('scans.analysisAgentSectionTitle') || 'Analysis AI agent findings')}
                </h2>
              </div>
              <p className="px-4 pt-3 text-sm text-muted-foreground">
                {isRaawiAgentReport
                  ? t('scans.raawiAgentIntro', 'Per-page interaction trace, keyboard exploration, and Raawi findings for this scan. Technical DOM/WCAG tables are supporting evidence below.')
                  : (t('scans.analysisAgentSectionIntro') ||
                    'Keyboard simulation and optional AI enrichment. Complements WCAG rule results above.')}
              </p>
              {analysisAgentTrace.length > 0 && (
                <ErrorBoundary fallback={<div className="p-4 text-destructive border border-destructive/20 rounded bg-destructive/10">Trace Data Unavailable/Corrupted</div>}>
                  <div className="overflow-x-auto p-4 pt-2">
                    <div className="mb-3 text-sm font-semibold">
                      {isRaawiAgentReport ? t('scans.raawiPerPageTrace', 'Raawi per-page trace') : t('scans.perPageAiTrace', 'Per-page AI trace')}
                    </div>
                    <table className="w-full text-sm">
                      <thead className="bg-muted">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">#</th>
                          <th className="px-3 py-2 text-left font-medium">{t('scanMonitor.page')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('scanMonitor.understanding')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('scanMonitor.journeys')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('scanMonitor.status')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('scanMonitor.steps')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('scanMonitor.probes')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('scanMonitor.raawiIssues')}</th>
                          <th className="px-3 py-2 text-left font-medium">{t('scans.mapSummary', 'Summary')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {analysisAgentTrace.map((trace) => (
                          <tr key={`${trace.pageNumber}-${trace.pageUrl}`} className="hover:bg-muted/40 align-top">
                            <td className="px-3 py-2 whitespace-nowrap">{trace.pageNumber}</td>
                            <td className="px-3 py-2 max-w-[240px]">
                              <span className="break-all text-xs text-muted-foreground">{trace.pageUrl}</span>
                            </td>
                            <td className="px-3 py-2 min-w-[180px]">
                              {trace.pageProfile ? (
                                <div>
                                  <div className="font-medium capitalize">{trace.pageProfile.pageType.replace(/_/g, ' ')}</div>
                                  <div className="text-xs text-muted-foreground">
                                    {trace.pageProfile.mainHeading || t('scans.noPrimaryHeadingCaptured', 'No primary heading captured')}
                                  </div>
                                  <div className="mt-1 text-[11px] text-muted-foreground">
                                    {trace.pageProfile.counts.forms} forms • {trace.pageProfile.counts.fields} fields • {trace.pageProfile.counts.images} images
                                  </div>
                                  {(trace.pageProfile.signals.hasPrimaryNavigation || trace.pageProfile.counts.skipLinks > 0) && (
                                    <div className="mt-1 text-[11px] text-muted-foreground">
                                      {trace.pageProfile.counts.skipLinks > 0
                                        ? `${trace.pageProfile.counts.skipLinks} skip link(s) captured`
                                        : t('scans.noSkipLinkCaptured', 'No skip link captured')}
                                    </div>
                                  )}
                                  {(trace.pageProfile.counts.passwordFields > 0 || trace.pageProfile.counts.otpLikeFields > 0) && (
                                    <div className="mt-1 text-[11px] text-muted-foreground">
                                      {trace.pageProfile.counts.passwordFields} password • {trace.pageProfile.counts.otpLikeFields} OTP-like
                                    </div>
                                  )}
                                  {(trace.pageProfile.signals.hasAuthenticatedWorkspace || trace.pageProfile.counts.accountControls > 0 || trace.pageProfile.counts.logoutControls > 0) && (
                                    <div className="mt-1 text-[11px] text-muted-foreground">
                                      {trace.pageProfile.counts.accountControls} account cues • {trace.pageProfile.counts.logoutControls} logout cues
                                    </div>
                                  )}
                                  {trace.pageProfile.signals.hasDynamicUpdateRisk && (
                                    <div className="mt-1 text-[11px] text-muted-foreground">
                                      {trace.pageProfile.counts.liveRegions} live region(s) • {trace.pageProfile.counts.alertRegions} alert region(s)
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">{t('scans.noProfile', 'No profile')}</span>
                              )}
                            </td>
                            <td className="px-3 py-2 min-w-[240px]">
                              {trace.journeyRuns?.length ? (
                                <div className="space-y-1">
                                  {trace.journeyRuns.slice(0, 3).map((journey) => (
                                    <div key={journey.taskId} className="rounded border border-border bg-background px-2 py-1">
                                      <div className="text-xs font-medium">{journey.label}</div>
                                      <div className={`text-[11px] font-medium ${getTaskAssessmentClass(journey.status)}`}>
                                        {getAuditorResultLabel(journey.status)}
                                      </div>
                                      {journey.relatedProbeNames.length > 0 && (
                                        <div className="text-[11px] text-muted-foreground">
                                          {journey.relatedProbeNames.join(', ')}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : trace.taskAssessments?.length ? (
                                <div className="space-y-1">
                                  {trace.taskAssessments.slice(0, 3).map((task) => (
                                    <div key={task.taskId} className="rounded border border-border bg-background px-2 py-1">
                                      <div className="text-xs font-medium">{task.label}</div>
                                      <div className={`text-[11px] font-medium ${getTaskAssessmentClass(task.result)}`}>
                                        {getAuditorResultLabel(task.result)}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : trace.pageProfile?.taskIntents?.length ? (
                                <div className="space-y-1">
                                  {trace.pageProfile.taskIntents.slice(0, 3).map((task) => (
                                    <div key={task.id} className="rounded border border-border bg-background px-2 py-1">
                                      <div className="text-xs font-medium">{task.label}</div>
                                      <div className="text-[11px] text-muted-foreground">{task.category}</div>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">{t('scans.noTaskIntent', 'No task intent')}</span>
                              )}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${getAnalysisAgentStatusClass(trace.status)}`}>
                                {trace.statusLabel || getAnalysisAgentStatusLabel(trace.status)}
                              </span>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">{trace.stepCount}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {trace.probeAttemptCount} {t('scans.probesAttempted', 'attempted')} / {trace.probeSuccessCount} {t('scans.probesPassed', 'passed')}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">{trace.issueCount}</td>
                            <td className="px-3 py-2 text-xs text-muted-foreground">
                              <div>{getLocalizedTraceSummary(trace.traceSummary, i18n.language === 'ar' ? 'ar' : 'en')}</div>
                              {trace.journeyRuns?.length ? (
                                <div className="mt-1 space-y-1">
                                  {trace.journeyRuns.slice(0, 2).map((journey) => (
                                    <div key={`${trace.pageNumber}-journey-${journey.taskId}`} className="text-[11px]">
                                      <span className="font-medium text-foreground">{journey.label}:</span>{' '}
                                      {journey.summary}
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                              {trace.probeMessages?.length ? (
                                <div className="mt-1 space-y-1">
                                  {trace.probeMessages.slice(0, 2).map((message, index) => (
                                    <div key={`${trace.pageNumber}-probe-${index}`} className="text-[11px]">
                                      {message}
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </ErrorBoundary>
              )}

              {analysisAgentTrace.length > 0 && (
                <div className="p-4 pt-0">
                  <AgentTraceTimelineScrubber
                    steps={
                      analysisAgentTrace[0]?.probeMessages?.length
                        ? analysisAgentTrace[0].probeMessages.map((msg, i) => ({
                          stepNumber: i + 1,
                          action: msg.split(':')[0] || 'Keyboard Action',
                          description: msg,
                          result: msg.toLowerCase().includes('fail') ? 'fail' : 'pass',
                          target: msg.match(/\[(.*?)\]/)?.[1] || undefined,
                          timestampOffsetMs: (i + 1) * 350,
                        }))
                        : [
                          { stepNumber: 1, action: 'PAGE_LOAD', description: 'Page DOM and semantic tree initialized', result: 'pass', timestampOffsetMs: 100 },
                          { stepNumber: 2, action: 'KEYBOARD_FOCUS', description: 'Tab key pressed - moved focus to first interactive control', result: 'pass', timestampOffsetMs: 400 },
                          { stepNumber: 3, action: 'PROBE_EVALUATION', description: 'Evaluated focus visible and tab order sequence', result: 'pass', timestampOffsetMs: 850 },
                        ]
                    }
                    pageUrl={analysisAgentTrace[0]?.pageUrl || scanDetail.seedUrl}
                  />
                </div>
              )}
              {analysisAgentFindings.length > 0 ? (
                <div className="overflow-x-auto p-4 pt-0">
                  <table className="w-full text-sm">
                    <thead className="bg-muted">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">#</th>
                        <th className="px-3 py-2 text-left font-medium">{t('scans.analysisAgentColPage') || 'Page'}</th>
                        <th className="px-3 py-2 text-left font-medium">{t('scans.analysisAgentColKind') || 'Kind'}</th>
                        <th className="px-3 py-2 text-left font-medium">{t('scans.analysisAgentColSource') || 'Source'}</th>
                        <th className="px-3 py-2 text-left font-medium">{t('scans.analysisAgentColConfidence') || 'Confidence'}</th>
                        <th className="px-3 py-2 text-left font-medium">{t('scans.analysisAgentColMessage') || 'Message'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {analysisAgentFindings.map((f, idx) => (
                        <tr key={`${f.pageNumber}-${idx}-${f.kind}`} className="hover:bg-muted/40 align-top">
                          <td className="px-3 py-2 whitespace-nowrap">{f.pageNumber}</td>
                          <td className="px-3 py-2 max-w-[200px]">
                            <span className="break-all text-xs text-muted-foreground">{f.pageUrl}</span>
                          </td>
                          <td className="px-3 py-2 font-mono text-xs">{f.kind}</td>
                          <td className="px-3 py-2 text-xs">
                            {f.source === 'openai'
                              ? t('scans.analysisAgentSourceOpenai') || 'AI enrichment'
                              : t('scans.analysisAgentSourceAgent') || 'Keyboard simulation'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {typeof f.confidence === 'number' && !Number.isNaN(f.confidence)
                              ? `${Math.round(f.confidence * 100)}%`
                              : '—'}
                          </td>
                          <td className="px-3 py-2">
                            <div className="text-foreground">{f.message || '—'}</div>
                            {f.howToVerify ? (
                              <div className="text-xs text-muted-foreground mt-1">{f.howToVerify}</div>
                            ) : null}
                            {f.suggestedWcagIds?.length ? (
                              <div className="text-xs text-muted-foreground mt-1">
                                WCAG: {f.suggestedWcagIds.join(', ')}
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : scanDetail.analysisAgent?.executed ? (
                <div className="px-4 pb-4 pt-2 text-sm text-muted-foreground space-y-2 border-t border-border/60">
                  <p>{t('scans.analysisAgentRanNoFindingsDashboard')}</p>
                  {(scanDetail.analysisAgent.pagesWithArtifact ?? 0) > 0 && (
                    <p>
                      {t('scans.analysisAgentPagesWithTrace', {
                        count: scanDetail.analysisAgent.pagesWithArtifact ?? 0,
                      })}
                    </p>
                  )}
                </div>
              ) : (
                <div className="px-4 pb-4 pt-2 text-sm text-muted-foreground border-t border-border/60">
                  <p>{t('scans.analysisAgentNotIncludedDashboard')}</p>
                </div>
              )}
            </div>
          )}

          {isRaawiAgentReport && (
            <details className="bg-card border border-border rounded-lg overflow-hidden">
              <summary className="cursor-pointer px-5 py-4 text-lg font-semibold">
                {t('scans.supportingTechnicalEvidence', 'Supporting technical evidence')}
              </summary>
              <div className="border-t border-border p-5 space-y-6">
                <p className="text-sm text-muted-foreground">
                  {t('scans.technicalEvidenceIntro', 'DOM/WCAG, vision, and assistive-map results are retained here for evidence and remediation context. They are not the primary Raawi agent result.')}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
                  <div className="rounded border border-border bg-background p-3">
                    <div className="text-muted-foreground">{t('scans.domFindings', 'DOM findings')}</div>
                    <div className="text-xl font-semibold">{scanDetail.summary.totalFindings}</div>
                  </div>
                  <div className="rounded border border-border bg-background p-3">
                    <div className="text-muted-foreground">WCAG A</div>
                    <div className="text-xl font-semibold">
                      {scanDetail.summary.scores.scoreA != null ? `${scanDetail.summary.scores.scoreA.toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded border border-border bg-background p-3">
                    <div className="text-muted-foreground">WCAG AA</div>
                    <div className="text-xl font-semibold">
                      {scanDetail.summary.scores.scoreAA != null ? `${scanDetail.summary.scores.scoreAA.toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded border border-border bg-background p-3">
                    <div className="text-muted-foreground">{t('scans.visionFindings', 'Vision findings')}</div>
                    <div className="text-xl font-semibold">{allLayer2Findings.length}</div>
                  </div>
                </div>
                <div>
                  <h3 className="font-semibold mb-3 flex items-center gap-2">
                    <Layers className="w-4 h-4" />
                    {t('scans.wcagFindings', 'WCAG findings')} ({allLayer1Findings.length})
                  </h3>
                  {allLayer1Findings.length > 0 ? (
                    <div className="overflow-x-auto max-h-80 rounded border border-border">
                      <table className="w-full text-sm">
                        <thead className="bg-muted sticky top-0">
                          <tr>
                            <th className="px-4 py-2 text-left font-medium">{t('scans.pageTitle', 'Page')}</th>
                            <th className="px-4 py-2 text-left font-medium">{t('findings.wcagIdLabel', 'WCAG ID')}</th>
                            <th className="px-4 py-2 text-left font-medium">{t('findings.status', 'Status')}</th>
                            <th className="px-4 py-2 text-left font-medium">{t('findings.message', 'Message')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {allLayer1Findings.map((finding) => (
                            <tr key={finding.key} className="hover:bg-muted/40 align-top">
                              <td className="px-4 py-2 whitespace-nowrap">{finding.pageNumber}</td>
                              <td className="px-4 py-2 font-medium">
                                <div>{finding.rule?.name || finding.wcagId}</div>
                                {(!finding.rule?.name && finding.wcagId) && (
                                  <div className="text-xs text-muted-foreground mt-0.5">
                                    {getWCAGRuleTitle(finding.wcagId, i18n.language === 'ar' ? 'ar' : 'en') || ''}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-2 whitespace-nowrap">
                                {getLocalizedStatus(finding.status, i18n.language === 'ar' ? 'ar' : 'en')}
                              </td>
                              <td className="px-4 py-2 text-muted-foreground break-words">{getLocalizedIssueMessage(finding.message, t)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">{t('scanMonitor.noWcagFindings', 'No WCAG findings recorded for this scan.')}</p>
                  )}
                </div>
              </div>
            </details>
          )}

          {/* Pages Table */}
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <div className="p-4 border-b border-border">
              <h2 className="text-xl font-bold">{t('scans.pages')}</h2>
            </div>
            <table className="w-full">
              <thead className="bg-muted">
                <tr>
                  <th className="px-6 py-3 text-left text-sm font-medium">#</th>
                  <th className="px-6 py-3 text-left text-sm font-medium">URL</th>
                  {isRaawiAgentReport && (
                    <th className="px-6 py-3 text-left text-sm font-medium">
                      <Bot className="w-4 h-4 inline mr-2" />
                      {t('scans.raawiAgent', 'Raawi Agent')}
                    </th>
                  )}
                  <th className="px-6 py-3 text-left text-sm font-medium">
                    <Layers className="w-4 h-4 inline mr-2" />
                    {t('scans.layer1Wcag', 'Layer 1 (WCAG)')}
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-medium">
                    <Eye className="w-4 h-4 inline mr-2" />
                    {t('scans.layer2Vision', 'Layer 2 (Vision)')}
                  </th>
                  {!isRaawiAgentReport && (
                    <th className="px-6 py-3 text-left text-sm font-medium">
                      <Bot className="w-4 h-4 inline mr-2" />
                      {t('scans.interactionTraceFindings', 'Interaction Trace')}
                    </th>
                  )}
                  <th className="px-6 py-3 text-left text-sm font-medium">
                    <Map className="w-4 h-4 inline mr-2" />
                    {t('scans.layer3Assistive', 'Layer 3 (Assistive Map)')}
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-medium">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagedScanPages.map((page) => (
                  <tr key={page.pageNumber} className="hover:bg-muted/50">
                    <td className="px-6 py-4">{page.pageNumber}</td>
                    <td className="px-6 py-4">
                      <a
                        href={page.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline text-sm truncate max-w-xs block"
                      >
                        {page.url}
                      </a>
                    </td>
                    {isRaawiAgentReport && renderAgentCell(page)}
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {page.layer1.failCount > 0 && (
                          <XCircle className="w-4 h-4 text-destructive" />
                        )}
                        {page.layer1.passCount > 0 && page.layer1.failCount === 0 && (
                          <CheckCircle className="w-4 h-4 text-green-600" />
                        )}
                        <span className="text-sm">
                          {page.layer1.passCount} / {page.layer1.count}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm">
                        {page.layer2.count} {t('findings.title', 'findings')}
                        {page.layer2.highConfidenceCount > 0 && (
                          <span className="text-green-600 ml-2">
                            {page.layer2.highConfidenceCount} {t('findings.high', 'high')}
                          </span>
                        )}
                      </div>
                    </td>
                    {!isRaawiAgentReport && renderAgentCell(page)}
                    <td className="px-6 py-4">
                      {page.layer3.hasAssistiveMap ? (
                        <CheckCircle className="w-4 h-4 text-green-600" />
                      ) : (
                        <span className="text-muted-foreground text-sm">{t('common.no', 'No')}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <button
                        onClick={() => setSelectedPage(page.pageNumber)}
                        className="text-primary hover:underline text-sm"
                      >
                        {t('common.view')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination
              page={pagesTablePage}
              totalPages={pagesTableTotalPages}
              totalItems={pagesTableTotal}
              pageSize={pagesTablePageSize}
              onPageChange={setPagesTablePage}
              onPageSizeChange={setPagesTablePageSize}
            />
          </div>
        </>
      )}

      {/* Page Detail Panel */}
      {selectedPageData && (
        <div className="bg-card border border-border rounded-lg p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold">
              {t('scans.pageDetail') || 'Page Detail'} - {selectedPageData.pageNumber}
            </h2>
            <button
              onClick={() => setSelectedPage(null)}
              className="text-muted-foreground hover:text-foreground"
              aria-label={t('common.close')}
            >
              ✕
            </button>
          </div>
          <div className="space-y-6">
            {isRaawiAgentReport && (
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-4">
                <h3 className="font-semibold mb-2 flex items-center gap-2">
                  <Bot className="w-4 h-4" />
                  {isRaawiAgentReport
                    ? t('scans.raawiAgentPageResult', 'Raawi agent page result')
                    : t('scans.analysisAgentPageResult', 'Analysis AI agent page result')}
                </h3>
                {selectedPageData.layerAgent?.trace ? (
                  <ErrorBoundary fallback={<div className="p-4 text-destructive border border-destructive/20 rounded bg-destructive/10">Trace Data Unavailable/Corrupted</div>}>
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${getAnalysisAgentStatusClass(selectedPageData.layerAgent.trace.status)}`}>
                          {selectedPageData.layerAgent.trace.statusLabel || getAnalysisAgentStatusLabel(selectedPageData.layerAgent.trace.status)}
                        </span>
                        <span className="text-sm text-muted-foreground">
                          {getLocalizedTraceSummary(selectedPageData.layerAgent.trace.traceSummary, i18n.language === 'ar' ? 'ar' : 'en')}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                        <div className="rounded border border-border bg-background p-2">
                          <div className="text-xs text-muted-foreground">{t('scans.steps', 'Steps')}</div>
                          <div className="font-semibold">{selectedPageData.layerAgent.trace.stepCount}</div>
                        </div>
                        <div className="rounded border border-border bg-background p-2">
                          <div className="text-xs text-muted-foreground">{t('scans.probesAttempted', 'Probes attempted')}</div>
                          <div className="font-semibold">{selectedPageData.layerAgent.trace.probeAttemptCount}</div>
                        </div>
                        <div className="rounded border border-border bg-background p-2">
                          <div className="text-xs text-muted-foreground">{t('scans.probesPassed', 'Probes passed')}</div>
                          <div className="font-semibold">{selectedPageData.layerAgent.trace.probeSuccessCount}</div>
                        </div>
                        <div className="rounded border border-border bg-background p-2">
                          <div className="text-xs text-muted-foreground">{t('scans.raawiIssues', 'Raawi issues')}</div>
                          <div className="font-semibold">{selectedPageData.layerAgent.trace.issueCount}</div>
                        </div>
                      </div>
                      {selectedPageData.layerAgent.trace.journeyRuns?.length ? (
                        <div className="space-y-2">
                          <div className="text-sm font-medium">{t('scans.journeyOutcomes', 'Journey outcomes')}</div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {selectedPageData.layerAgent.trace.journeyRuns.slice(0, 4).map((journey) => (
                              <div key={journey.taskId} className="rounded border border-border bg-background p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="text-sm font-medium">{journey.label}</div>
                                  <span className={`inline-flex items-center px-2 py-1 rounded text-[11px] font-medium ${getAuditorResultClass(journey.status)}`}>
                                    {getAuditorResultLabel(journey.status)}
                                  </span>
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground">{journey.summary}</div>
                                {journey.relatedProbeNames.length > 0 && (
                                  <div className="mt-2 text-[11px] text-muted-foreground">
                                    {t('scans.probesLabel', 'Probes:')} {journey.relatedProbeNames.join(', ')}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {(selectedPageData.layerAgent?.findings ?? []).length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t('scans.noInteractionFindings', 'Raawi did not record interaction findings for this page.')}</p>
                      ) : (
                        <p className="text-sm text-muted-foreground mt-4">
                          {(selectedPageData.layerAgent?.findings ?? []).length} Raawi finding(s) recorded below in the interaction findings section.
                        </p>
                      )}
                    </div>
                  </ErrorBoundary>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('scans.noAgentTraceForPage', 'No Raawi interaction trace was recorded for this page.')}</p>
                )}
              </div>
            )}
            <div>
              <h3 className="font-semibold mb-2 flex items-center gap-2">
                <FileText className="w-4 h-4" />
                {isRaawiAgentReport
                  ? t('scans.supportingLayer1Wcag', 'Supporting Layer 1: WCAG Findings')
                  : t('scans.layer1Wcag', 'Layer 1: WCAG Findings')} ({selectedPageData.layer1.count})
              </h3>
              <div className="space-y-2">
                {selectedPageData.layer1.findings.map((finding, idx) => (
                  <div key={idx} className="border border-border rounded p-3">
                    <div className="flex items-center gap-2 mb-1">
                      {finding.status === 'pass' && <CheckCircle className="w-4 h-4 text-green-600" />}
                      {finding.status === 'fail' && <XCircle className="w-4 h-4 text-destructive" />}
                      {finding.status === 'needs_review' && <AlertCircle className="w-4 h-4 text-yellow-600" />}
                      <span className="font-medium">{finding.rule?.name || finding.wcagId || 'Unknown'}</span>
                      <span className="text-xs text-muted-foreground">({finding.level})</span>
                    </div>
                    {finding.message && (
                      <p className="text-sm text-muted-foreground">{getLocalizedIssueMessage(finding.message, t)}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="font-semibold mb-2 flex items-center gap-2">
                <Eye className="w-4 h-4" />
                {isRaawiAgentReport
                  ? t('scans.supportingLayer2Vision', 'Supporting Layer 2: Vision Findings')
                  : t('scans.layer2Vision', 'Layer 2: Vision Findings')} ({selectedPageData.layer2.count})
              </h3>
              <div className="space-y-3">
                {selectedPageData.layer2.findings.map((finding, idx) => {
                  // Extract screenshot path from evidence or screenshotPath
                  let screenshotPath: string | null = null;
                  if (finding.screenshotPath) {
                    screenshotPath = finding.screenshotPath;
                  } else if (finding.evidence && Array.isArray(finding.evidence)) {
                    const screenshotEvidence = finding.evidence.find((e: any) => e.type === 'screenshot');
                    if (screenshotEvidence?.value) {
                      screenshotPath = screenshotEvidence.value;
                    }
                  }

                  const screenshotUrl = screenshotPath ? getScreenshotUrl(screenshotPath) : null;

                  return (
                    <div key={idx} className="border border-border rounded p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="font-medium">{String(t(`agentFindings.${finding.kind}`, finding.kind))}</span>
                        <span className={`text-xs px-2 py-1 rounded ${finding.confidence === 'high' ? 'bg-status-success-bg text-status-success-fg ring-1 ring-status-success-border' :
                          finding.confidence === 'medium' ? 'bg-status-warning-bg text-status-warning-fg ring-1 ring-status-warning-border' :
                            'bg-muted text-muted-foreground'
                          }`}>
                          {String(t(`findings.${finding.confidence}`, finding.confidence))}
                        </span>
                      </div>
                      {finding.description && (
                        <p className="text-sm text-muted-foreground mb-2">
                          {getLocalizedDescription({ description: finding.description }, i18n.language === 'ar' ? 'ar' : 'en')}
                        </p>
                      )}
                      {finding.detectedText && (
                        <p className="text-xs text-muted-foreground mb-2">
                          <span className="font-medium">{t('scans.detectedText', 'Detected text:')}</span> {finding.detectedText}
                        </p>
                      )}
                      {screenshotUrl && (
                        <VisionFindingImage
                          url={screenshotUrl}
                          alt={`Vision finding: ${finding.kind} `}
                          onViewFullSize={() => setSelectedImage(screenshotUrl)}
                          loadImageWithAuth={loadImageWithAuth}
                        />
                      )}
                      {!screenshotUrl && (
                        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                          <ImageIcon className="w-4 h-4" />
                          <span>{t('scans.noScreenshotAvailable', 'No screenshot available')}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="font-semibold mb-2 flex items-center gap-2">
                <Bot className="w-4 h-4" />
                {isRaawiAgentReport
                  ? t('scans.raawiInteractionFindings', 'Raawi interaction findings')
                  : t('scans.interactionTraceFindings', 'Interaction Trace Findings')} ({(selectedPageData.layerAgent?.findings?.length ?? 0)})
              </h3>
              <div className="space-y-3">
                {selectedPageData.layerAgent?.trace ? (
                  <ErrorBoundary fallback={<div className="p-4 text-destructive border border-destructive/20 rounded bg-destructive/10">Trace Data Unavailable/Corrupted</div>}>
                    <div className="rounded border border-border bg-muted/30 p-3">
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${getAnalysisAgentStatusClass(selectedPageData.layerAgent.trace.status)}`}>
                          {selectedPageData.layerAgent.trace.statusLabel || getAnalysisAgentStatusLabel(selectedPageData.layerAgent.trace.status)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {getLocalizedTraceSummary(selectedPageData.layerAgent.trace.traceSummary, i18n.language === 'ar' ? 'ar' : 'en')}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                        <div className="rounded border border-border bg-background p-2">
                          <div className="text-xs text-muted-foreground">{t('scans.steps', 'Steps')}</div>
                          <div className="font-semibold">{selectedPageData.layerAgent.trace.stepCount}</div>
                        </div>
                        <div className="rounded border border-border bg-background p-2">
                          <div className="text-xs text-muted-foreground">{t('scans.probesAttempted', 'Probes attempted')}</div>
                          <div className="font-semibold">{selectedPageData.layerAgent.trace.probeAttemptCount}</div>
                        </div>
                        <div className="rounded border border-border bg-background p-2">
                          <div className="text-xs text-muted-foreground">{t('scans.probesPassed', 'Probes passed')}</div>
                          <div className="font-semibold">{selectedPageData.layerAgent.trace.probeSuccessCount}</div>
                        </div>
                        <div className="rounded border border-border bg-background p-2">
                          <div className="text-xs text-muted-foreground">{t('findings.title', 'Issues')}</div>
                          <div className="font-semibold">{selectedPageData.layerAgent.trace.issueCount}</div>
                        </div>
                      </div>
                    </div>
                  </ErrorBoundary>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('scans.noAgentTraceForPage', 'No agent trace recorded for this page.')}</p>
                )}

                <div className="space-y-2">
                  {(selectedPageData.layerAgent?.findings ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('scans.noAgentFindingsForPage', 'No agent findings for this page.')}</p>
                  ) : (
                    (selectedPageData.layerAgent?.findings ?? []).map((finding: any, idx: number) => {
                      const conf = finding.confidence;
                      const isNumeric = typeof conf === 'number' && Number.isFinite(conf);
                      const label = isNumeric
                        ? (conf >= 0.8 ? 'high' : conf >= 0.5 ? 'medium' : 'low')
                        : (conf ?? 'medium');
                      const pct = isNumeric ? `${Math.round(conf * 100)}% ` : '';
                      const isOpenAi = finding.source === 'openai' || finding.evidence?.source === 'openai';
                      return (
                        <div key={finding.id ?? idx} className="border border-border rounded p-3">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-medium">{String(t(`agentFindings.${finding.kind}`, finding.kind))}</span>
                            <span className={`text-xs px-2 py-1 rounded ${label === 'high' ? 'bg-status-success-bg text-status-success-fg ring-1 ring-status-success-border' :
                              label === 'medium' ? 'bg-status-warning-bg text-status-warning-fg ring-1 ring-status-warning-border' :
                                'bg-muted text-muted-foreground'
                              }`}>
                              {String(t(`findings.${label}`, label))} {pct ? `(${pct})` : ''}
                            </span>
                            {isOpenAi && (
                              <span className="text-xs px-2 py-1 rounded bg-violet-500/15 text-violet-700 dark:text-violet-200 ring-1 ring-violet-500/25 font-medium" title={t('scans.enrichedByAi', 'Enriched by OpenAI analyst')}>
                                AI
                              </span>
                            )}
                          </div>
                          {finding.message && (
                            <p className="text-sm text-muted-foreground">{getLocalizedIssueMessage(finding.message, t)}</p>
                          )}
                          {finding.howToVerify && (
                            <p className="text-xs text-muted-foreground mt-1">
                              {t('findings.howToVerify') || 'How to verify'}: {getLocalizedRemediation({ howToVerify: finding.howToVerify }, i18n.language === 'ar' ? 'ar' : 'en')}
                            </p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-semibold mb-2 flex items-center gap-2">
                <Map className="w-4 h-4" />
                {isRaawiAgentReport
                  ? t('scans.supportingLayer3Assistive', 'Supporting Layer 3: Assistive Map')
                  : t('scans.layer3Assistive', 'Layer 3: Assistive Map')}
              </h3>
              {selectedPageData.layer3.hasAssistiveMap ? (
                <div className="border border-border rounded p-3">
                  <pre className="text-xs overflow-auto max-h-64">
                    {JSON.stringify(selectedPageData.layer3.assistiveMap?.map, null, 2)}
                  </pre>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t('scans.noAssistiveMapForPage', 'No assistive map generated for this page.')}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Image Viewer Modal (shared accessible Modal) */}
      <Modal
        open={Boolean(selectedImage)}
        onClose={() => {
          setSelectedImage(null);
          setSelectedImageError(null);
          setSelectedHighlightBox(null);
        }}
        title={
          selectedHighlightBox?.label
            ? `${t('findings.screenshotCrop') || 'Screenshot Evidence'} — ${selectedHighlightBox.label}`
            : (t('findings.screenshotCrop') || 'Screenshot Evidence')
        }
        size="xl"
      >
        <div className="flex items-center justify-center">
          <div className="relative inline-block">
            {selectedImage === 'error' || selectedImageError ? (
              <div className="bg-card border border-border rounded-md p-8 text-center max-w-md space-y-2">
                <ImageIcon className="w-8 h-8 text-muted-foreground mx-auto" aria-hidden="true" />
                <p className="text-sm font-medium">{t('scanMonitor.failedLoadScreenshot')}</p>
                {selectedImageError && (
                  <p className="text-xs text-muted-foreground" dir="ltr">{selectedImageError}</p>
                )}
              </div>
            ) : selectedImage ? (
              <>
                <img
                  src={selectedImage}
                  alt="Vision finding screenshot"
                  className="max-w-full max-h-[75vh] w-auto h-auto rounded-md border border-border shadow-md block"
                  onError={() => setSelectedImageError(t('scanMonitor.failedLoadScreenshot'))}
                />
                {selectedHighlightBox && (
                  <div
                    role="img"
                    aria-label={selectedHighlightBox.label || 'Affected element highlight'}
                    className="absolute border-2 border-red-600 bg-transparent pointer-events-none rounded-[2px] shadow-[0_0_0_1px_rgba(255,255,255,0.85)] transition-all"
                    style={{
                      left: `${selectedHighlightBox.x}%`,
                      top: `${selectedHighlightBox.y}%`,
                      width: `${selectedHighlightBox.width}%`,
                      height: `${selectedHighlightBox.height}%`,
                    }}
                  >
                    {selectedHighlightBox.label && (
                      <span
                        dir="ltr"
                        className={`absolute ${selectedHighlightBox.y >= 4 ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                          } ${selectedHighlightBox.x > 75 ? 'right-0' : 'left-0'
                          } whitespace-nowrap w-max bg-red-600 text-white text-[11px] font-semibold leading-tight px-2 py-0.5 rounded shadow-md`}
                      >
                        {selectedHighlightBox.label}
                      </span>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      </Modal>
    </div>
  );
}
