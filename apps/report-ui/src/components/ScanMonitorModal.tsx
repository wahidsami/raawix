import { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { X, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { apiClient } from '../lib/api';
import { useNavigate } from 'react-router-dom';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

function screenshotArtifactUrl(scanId: string, pageNumber: number): string {
  return `${API_BASE}/api/scan/${encodeURIComponent(scanId)}/artifact/pages/${pageNumber}/screenshot.png`;
}

async function blobLooksLikePng(blob: Blob): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  return (
    head.length >= 8 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47
  );
}

async function readApiErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const payload = await response.json();
    if (payload && typeof payload.error === 'string' && payload.error.trim()) {
      return payload.error;
    }
  } catch {
    // Fall back to the provided message when the response is not JSON.
  }
  return fallback;
}

interface ScanEvent {
  type: string;
  scanId: string;
  url?: string;
  pageNumber?: number;
  layer?: 'L1' | 'L2' | 'L3';
  status?: 'pending' | 'running' | 'done' | 'failed';
  meta?: { title?: string; findingsCount?: number; visionCount?: number };
  timestamp: string;
  [key: string]: any;
}

interface TreeNode {
  url: string;
  title?: string;
  children: TreeNode[];
  status: 'not_scanned' | 'in_progress' | 'scanned' | 'failed';
  layers: {
    L1: 'pending' | 'running' | 'done' | 'failed';
    L2: 'pending' | 'running' | 'done' | 'failed';
    L3: 'pending' | 'running' | 'done' | 'failed';
  };
  pageNumber?: number;
  counts?: {
    findingsCount?: number;
    visionCount?: number;
    assistive?: {
      images?: number;
      labels?: number;
      actions?: number;
    };
  };
  parentUrl?: string; // Track parent for delayed linking
  discoverySource?: 'seed' | 'crawl' | 'sitemap' | 'post_login_seed';
  depth?: number; // Track depth for hierarchy
  selected?: boolean; // For selection phase
}

interface ScanMonitorModalProps {
  scanId: string;
  seedUrl: string;
  scanMode?: 'domain' | 'single';
  maxPages?: number;
  maxDepth?: number;
  entityId?: string;
  propertyId?: string;
  onClose: () => void;
  onComplete?: () => void;
}

interface ManualCheckpointState {
  kind: 'verification_code';
  pageNumber: number;
  pageUrl: string;
  message: string;
  formPurpose?: 'login' | 'register' | 'contact' | 'search' | 'generic';
  checkpointHeading?: string | null;
  otpLikeFields?: number;
  hasResendCode?: boolean;
  hasForgotPassword?: boolean;
}

interface PropertyAuthProfileState {
  id: string;
  propertyId: string;
  authType: 'none' | 'cookie' | 'scripted_login';
  loginUrl?: string | null;
  successUrlPrefix?: string | null;
  successSelector?: string | null;
  usernameSelector?: string | null;
  passwordSelector?: string | null;
  submitSelector?: string | null;
  usernameSecretSource?: 'missing' | 'stored' | 'env';
  passwordSecretSource?: 'missing' | 'stored' | 'env';
  usernameEnvVarName?: string | null;
  passwordEnvVarName?: string | null;
  usernameEnvVarPresent?: boolean | null;
  passwordEnvVarPresent?: boolean | null;
  hasUsernameValue?: boolean;
  hasPasswordValue?: boolean;
  secretHealth?: 'ready' | 'missing_env';
  postLoginSeedPaths?: string[] | null;
  isActive: boolean;
  lastTestedAt?: string | null;
  lastTestResult?: string | null;
  lastTestError?: string | null;
}

interface AuthProfileEditorState {
  authType: 'none' | 'cookie' | 'scripted_login';
  loginUrl: string;
  successUrlPrefix: string;
  successSelector: string;
  usernameSelector: string;
  passwordSelector: string;
  submitSelector: string;
  usernameValue: string;
  passwordValue: string;
  usernameEnvVarName: string;
  passwordEnvVarName: string;
  postLoginSeedPathsText: string;
  isActive: boolean;
}

interface AuthProfileDetectionState {
  success: boolean;
  message: string;
  error?: string;
  loginSucceeded: boolean;
  verificationCheckpointDetected: boolean;
  detected: {
    loginUrl: string;
    usernameSelector?: string;
    passwordSelector?: string;
    submitSelector?: string;
    successUrlPrefix?: string | null;
    successSelector?: string | null;
    postLoginSeedPaths: string[];
    confidence: 'high' | 'medium' | 'low';
    notes: string[];
  };
}

function createEmptyAuthProfileEditor(): AuthProfileEditorState {
  return {
    authType: 'scripted_login',
    loginUrl: '',
    successUrlPrefix: '',
    successSelector: '',
    usernameSelector: '',
    passwordSelector: '',
    submitSelector: '',
    usernameValue: '',
    passwordValue: '',
    usernameEnvVarName: '',
    passwordEnvVarName: '',
    postLoginSeedPathsText: '',
    isActive: true,
  };
}

export default function ScanMonitorModal({ scanId, seedUrl, scanMode = 'domain', maxPages, maxDepth, entityId, propertyId, onClose, onComplete }: ScanMonitorModalProps) {
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === 'ar';
  const navigate = useNavigate();
  // Phase management: 'discovery' | 'selection' | 'scanning'
  const [phase, setPhase] = useState<'discovery' | 'selection' | 'scanning'>('discovery');
  const [isScanning, setIsScanning] = useState(false); // Changed default to false
  const [liveStatus, setLiveStatus] = useState<string>('Scan initialized');

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  useEffect(() => {
    if (phase === 'discovery') setLiveStatus(t('scanMonitor.discovering') || 'Discovering Pages...');
    if (phase === 'selection') setLiveStatus(t('scanMonitor.selectPages') || 'Select Pages to Scan');
    if (phase === 'scanning') setLiveStatus(isScanning ? (t('scanMonitor.title') || 'Scanning in progress') : 'Scan finished');
  }, [phase, isScanning, t]);
  const [tree, setTree] = useState<Map<string, TreeNode>>(() => new globalThis.Map<string, TreeNode>());

  // Use refs to ensure event handlers always have latest state values (fix stale closures)
  const phaseRef = useRef(phase);
  const isScanningRef = useRef(isScanning);

  // Keep refs in sync with state
  useEffect(() => {
    phaseRef.current = phase;
    isScanningRef.current = isScanning;
    console.log('[STATE-SYNC] Updated refs:', { phase, isScanning });
  }, [phase, isScanning]);

  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set());
  /** Per-layer toggles (sent as scanPipeline on /api/scans/start). At least L1 or L2 required for sequential scans. */
  const [pipelineLayer1, setPipelineLayer1] = useState(true);
  const [pipelineLayer2, setPipelineLayer2] = useState(true);
  const [pipelineLayer3, setPipelineLayer3] = useState(true);
  const [pipelineAnalysisAgent, setPipelineAnalysisAgent] = useState(true);
  const [pipelineFastMode, setPipelineFastMode] = useState(false);
  const [pipelineScreenshotMode, setPipelineScreenshotMode] = useState<'full' | 'viewport'>('full');
  const [auditMode, setAuditMode] = useState<'classic' | 'raawi-agent'>('classic');
  const [raawiAgentEnabled, setRaawiAgentEnabled] = useState(true);
  const isRaawiAgentMode = auditMode === 'raawi-agent';
  const [authProfile, setAuthProfile] = useState<PropertyAuthProfileState | null>(null);
  const [authProfileLoading, setAuthProfileLoading] = useState(false);
  const [authProfileError, setAuthProfileError] = useState<string | null>(null);
  const [useSavedAuthProfile, setUseSavedAuthProfile] = useState(true);
  const [showAuthProfileEditor, setShowAuthProfileEditor] = useState(false);
  const [authProfileEditor, setAuthProfileEditor] = useState<AuthProfileEditorState>(createEmptyAuthProfileEditor());
  const [authProfileSaving, setAuthProfileSaving] = useState(false);
  const [authProfileTesting, setAuthProfileTesting] = useState(false);
  const [authProfileDetecting, setAuthProfileDetecting] = useState(false);
  const [showAuthProfileAdvanced, setShowAuthProfileAdvanced] = useState(false);
  const [authProfileDetection, setAuthProfileDetection] = useState<AuthProfileDetectionState | null>(null);
  const propertyDefaultsAppliedRef = useRef(false);
  const scanPipelineInvalid = !pipelineLayer1 && !pipelineLayer2;

  useEffect(() => {
    propertyDefaultsAppliedRef.current = false;
  }, [scanId]);

  useEffect(() => {
    let cancelled = false;

    apiClient
      .getScannerConfig()
      .then((scannerConfig) => {
        if (cancelled) return;
        setRaawiAgentEnabled(scannerConfig.raawiAgentEnabled !== false);
      })
      .catch(() => {
        if (!cancelled) {
          setRaawiAgentEnabled(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (raawiAgentEnabled || auditMode !== 'raawi-agent') return;
    setAuditMode('classic');
  }, [raawiAgentEnabled, auditMode]);

  useEffect(() => {
    if (!propertyId || !entityId || propertyDefaultsAppliedRef.current) return;
    let cancelled = false;
    apiClient
      .getProperties({ entityId })
      .then((res) => {
        if (cancelled) return;
        const prop = res.properties.find((p) => p.id === propertyId);
        const raw = prop?.defaultScanPipeline;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
        const d = raw as Record<string, unknown>;
        propertyDefaultsAppliedRef.current = true;
        if (d.scanPreset === 'fast') {
          setPipelineFastMode(true);
          setPipelineLayer1(true);
          setPipelineLayer2(false);
          setPipelineLayer3(false);
          setPipelineAnalysisAgent(false);
          return;
        }
        setPipelineFastMode(false);
        if (typeof d.layer1 === 'boolean') setPipelineLayer1(d.layer1);
        if (typeof d.layer2 === 'boolean') setPipelineLayer2(d.layer2);
        if (typeof d.layer3 === 'boolean') setPipelineLayer3(d.layer3);
        if (typeof d.analysisAgent === 'boolean') setPipelineAnalysisAgent(d.analysisAgent);
        if (d.screenshotMode === 'viewport' || d.screenshotMode === 'full') {
          setPipelineScreenshotMode(d.screenshotMode);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [propertyId, entityId, scanId]);

  useEffect(() => {
    if (!propertyId) {
      setAuthProfile(null);
      setAuthProfileError(null);
      setAuthProfileLoading(false);
      setUseSavedAuthProfile(false);
      return;
    }

    let cancelled = false;
    setAuthProfileLoading(true);
    setAuthProfileError(null);

    apiClient
      .getPropertyAuthProfile(propertyId)
      .then((profile) => {
        if (cancelled) return;
        setAuthProfile(profile);
        setUseSavedAuthProfile(profile.isActive && profile.authType === 'scripted_login');
      })
      .catch((error) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : 'Failed to load auth profile';
        if (/404/.test(message) || /not found/i.test(message)) {
          setAuthProfile(null);
          setUseSavedAuthProfile(false);
          setAuthProfileError(null);
        } else {
          setAuthProfile(null);
          setUseSavedAuthProfile(false);
          setAuthProfileError(message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAuthProfileLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  useEffect(() => {
    if (authProfile) {
      setAuthProfileEditor({
        authType: authProfile.authType,
        loginUrl: authProfile.loginUrl || '',
        successUrlPrefix: authProfile.successUrlPrefix || '',
        successSelector: authProfile.successSelector || '',
        usernameSelector: authProfile.usernameSelector || '',
        passwordSelector: '',
        submitSelector: authProfile.submitSelector || '',
        usernameValue: '',
        passwordValue: '',
        usernameEnvVarName: authProfile.usernameEnvVarName || '',
        passwordEnvVarName: authProfile.passwordEnvVarName || '',
        postLoginSeedPathsText: (authProfile.postLoginSeedPaths || []).join('\n'),
        isActive: authProfile.isActive,
      });
    } else {
      setAuthProfileEditor(createEmptyAuthProfileEditor());
    }
    setAuthProfileDetection(null);
    setShowAuthProfileAdvanced(false);
  }, [authProfile]);

  const [currentPage, setCurrentPage] = useState<string | null>(null);
  /** Scan output folder index — used to load screenshot.png while the scan runs */
  const [activeScanPageNumber, setActiveScanPageNumber] = useState<number | null>(null);
  const [previewRequestedPageNumber, setPreviewRequestedPageNumber] = useState<number | null>(null);
  const [activeScanPageTitle, setActiveScanPageTitle] = useState<string | null>(null);
  const [pagePreviewObjectUrl, setPagePreviewObjectUrl] = useState<string | null>(null);
  const activeScanPageNumberRef = useRef<number | null>(null);

  useEffect(() => {
    activeScanPageNumberRef.current = activeScanPageNumber;
  }, [activeScanPageNumber]);

  useEffect(() => {
    if (!currentPage) {
      setActiveScanPageNumber(null);
      setPreviewRequestedPageNumber(null);
      setActiveScanPageTitle(null);
    }
  }, [currentPage]);

  const fetchScreenshotPreview = useCallback(
    async (pageNumber: number): Promise<boolean> => {
      const token = apiClient.getToken();
      const url = `${screenshotArtifactUrl(scanId, pageNumber)}?t=${Date.now()}`;
      try {
        const res = await fetch(url, {
          cache: 'no-store',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) return false;
        const blob = await res.blob();
        if (!(await blobLooksLikePng(blob))) return false;
        if (activeScanPageNumberRef.current !== pageNumber) return true;
        const next = URL.createObjectURL(blob);
        setPagePreviewObjectUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return next;
        });
        return true;
      } catch {
        return false;
      }
    },
    [scanId],
  );

  useEffect(() => {
    if (phase !== 'scanning' || !isScanning || previewRequestedPageNumber == null || !pipelineLayer2) {
      setPagePreviewObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    let alive = true;
    let interval: ReturnType<typeof setInterval> | undefined;
    let initialDelay: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const maxAttempts = 20;
    const pageNumber = previewRequestedPageNumber;

    const tick = async () => {
      if (!alive) return;
      attempts += 1;
      const ok = await fetchScreenshotPreview(pageNumber);
      if ((ok || attempts >= maxAttempts) && interval) {
        clearInterval(interval);
        interval = undefined;
      }
    };

    setPagePreviewObjectUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    initialDelay = setTimeout(() => {
      interval = setInterval(tick, 3000);
      void tick();
    }, 1500);

    return () => {
      alive = false;
      if (initialDelay) clearTimeout(initialDelay);
      if (interval) clearInterval(interval);
      setPagePreviewObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [scanId, previewRequestedPageNumber, phase, isScanning, pipelineLayer2, fetchScreenshotPreview]);
  const [, setCurrentStep] = useState<string>('');
  const [currentActivity, setCurrentActivity] = useState<string>(''); // New: user-friendly activity description
  const [stats, setStats] = useState({
    pagesDiscovered: 0,
    pagesScanned: 0,
    fails: 0,
    needsReview: 0,
  });
  // Collect all scanned pages during scanning (for tree building after completion)
  const [scannedPages, setScannedPages] = useState<Map<string, { url: string; status: 'scanned' | 'failed'; pageNumber?: number; counts?: any; layers: { L1: string; L2: string; L3: string } }>>(() => new globalThis.Map());
  const [scanCompleted, setScanCompleted] = useState(false);
  const [recentEvents, setRecentEvents] = useState<ScanEvent[]>([]);
  const eventSourceRef = useRef<EventSource | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'error' | 'closed'>('connecting');
  const [debugLogs, setDebugLogs] = useState<Array<{ time: string; type: string; message: string }>>([]);
  const [showDebug, setShowDebug] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'info' | 'success' | 'warning' | 'error'; message: string } | null>(null);
  const [scanPaused, setScanPaused] = useState(false);
  const [manualCheckpoint, setManualCheckpoint] = useState<ManualCheckpointState | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [isResumingCheckpoint, setIsResumingCheckpoint] = useState(false);
  const scanStartedAtRef = useRef<number>(Date.now());
  const [elapsedMs, setElapsedMs] = useState(0);
  const [simulation, setSimulation] = useState<{
    status: 'not_started' | 'running' | 'done';
    pagesStarted: number;
    pagesDone: number;
    issues: number;
    lastStep?: { stepIndex: number; maxSteps: number; pagePath: string };
    analyst?: { status: 'not_started' | 'running' | 'done'; pagesPlanned: number; pagesAnalyzed: number; findingsAdded: number };
  }>({
    status: 'not_started',
    pagesStarted: 0,
    pagesDone: 0,
    issues: 0,
    analyst: { status: 'not_started', pagesPlanned: 0, pagesAnalyzed: 0, findingsAdded: 0 },
  });
  /** True after POST /init succeeds — required because GET .../events returns 404 until a Scan row exists. */
  const [scanRecordReady, setScanRecordReady] = useState(false);

  const addDebugLog = (type: string, message: string) => {
    const time = new Date().toLocaleTimeString();
    setDebugLogs((prev) => [{ time, type, message }, ...prev].slice(0, 50)); // Keep last 50 logs
  };

  const friendlyUrlPath = (url: string): string => {
    try {
      return new URL(url).pathname || '/';
    } catch {
      return url;
    }
  };

  const estimatedRemainingLabel = useMemo(() => {
    if (phase !== 'scanning') return null;
    if (stats.pagesScanned <= 0 || stats.pagesDiscovered <= 0) return null;
    const elapsedMs = Date.now() - scanStartedAtRef.current;
    if (elapsedMs < 15000) return null;
    const perMin = stats.pagesScanned / (elapsedMs / 60000);
    if (!Number.isFinite(perMin) || perMin <= 0) return null;
    const remaining = Math.max(0, stats.pagesDiscovered - stats.pagesScanned);
    const remainingMin = remaining / perMin;
    if (!Number.isFinite(remainingMin) || remainingMin <= 0) return null;
    const rounded = remainingMin < 2 ? 1 : Math.round(remainingMin);
    return `~${rounded} min`;
  }, [phase, stats.pagesScanned, stats.pagesDiscovered]);

  const authProfileSecretsReady = authProfile?.secretHealth !== 'missing_env';
  const canUseSavedAuthProfile =
    !!authProfile &&
    authProfile.isActive &&
    authProfile.authType === 'scripted_login' &&
    authProfileSecretsReady;
  const authCoveragePreviewLabel = canUseSavedAuthProfile && useSavedAuthProfile
    ? 'Authenticated scan planned'
    : authProfile?.isActive && authProfile.authType !== 'scripted_login'
      ? 'Saved profile not yet automatable'
      : authProfile?.secretHealth === 'missing_env'
        ? 'Missing env secret'
      : authProfile && !authProfile.isActive
        ? 'Saved profile is inactive'
        : 'Unauthenticated scan';
  const raawiModeUnavailableMessage =
    t('scanMonitor.auditModeRaawiAgentDisabled') ||
    'Raawi agent is disabled for this environment right now. Classic audit remains available.';

  const refreshAuthProfile = useCallback(async () => {
    if (!propertyId) {
      setAuthProfile(null);
      setUseSavedAuthProfile(false);
      return;
    }

    setAuthProfileLoading(true);
    setAuthProfileError(null);
    try {
      const profile = await apiClient.getPropertyAuthProfile(propertyId);
      setAuthProfile(profile);
      setUseSavedAuthProfile(profile.isActive && profile.authType === 'scripted_login');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load auth profile';
      if (/404/.test(message) || /not found/i.test(message)) {
        setAuthProfile(null);
        setUseSavedAuthProfile(false);
        setAuthProfileError(null);
      } else {
        setAuthProfile(null);
        setUseSavedAuthProfile(false);
        setAuthProfileError(message);
      }
    } finally {
      setAuthProfileLoading(false);
    }
  }, [propertyId]);

  const parsePostLoginSeedPaths = (): string[] =>
    authProfileEditor.postLoginSeedPathsText
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);

  const formatEnvSecretRef = (name: string): string | undefined => {
    const trimmed = name.trim();
    return trimmed ? `\${env:${trimmed}}` : undefined;
  };

  const handleSaveAuthProfile = async (runTestAfterSave = false) => {
    if (!propertyId) return;
    try {
      setAuthProfileSaving(true);
      setBanner(null);
      const payload = {
        authType: authProfileEditor.authType,
        loginUrl: authProfileEditor.loginUrl.trim() || undefined,
        successUrlPrefix: authProfileEditor.successUrlPrefix.trim() || undefined,
        successSelector: authProfileEditor.successSelector.trim() || undefined,
        usernameSelector: authProfileEditor.usernameSelector.trim() || undefined,
        passwordSelector: authProfileEditor.passwordSelector.trim() || undefined,
        submitSelector: authProfileEditor.submitSelector.trim() || undefined,
        usernameValue:
          formatEnvSecretRef(authProfileEditor.usernameEnvVarName) ||
          authProfileEditor.usernameValue.trim() ||
          undefined,
        passwordValue:
          formatEnvSecretRef(authProfileEditor.passwordEnvVarName) ||
          authProfileEditor.passwordValue.trim() ||
          undefined,
        postLoginSeedPaths: parsePostLoginSeedPaths(),
        isActive: authProfileEditor.isActive,
      };
      const saved = await apiClient.savePropertyAuthProfile(propertyId, payload);
      setAuthProfile(saved);
      setUseSavedAuthProfile(saved.isActive && saved.authType === 'scripted_login');
      setShowAuthProfileEditor(false);
      setBanner({ tone: 'success', message: 'Saved login profile for this property.' });

      if (runTestAfterSave) {
        setAuthProfileTesting(true);
        const result = await apiClient.testPropertyAuthProfile(propertyId);
        await refreshAuthProfile();
        setBanner({
          tone: result.success ? 'success' : 'warning',
          message: result.message,
        });
      }
    } catch (error) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Failed to save login profile.',
      });
    } finally {
      setAuthProfileSaving(false);
      setAuthProfileTesting(false);
    }
  };

  const handleTestAuthProfile = async () => {
    if (!propertyId) return;
    try {
      setAuthProfileTesting(true);
      setBanner(null);
      const result = await apiClient.testPropertyAuthProfile(propertyId);
      await refreshAuthProfile();
      setBanner({
        tone: result.success ? 'success' : 'warning',
        message: result.message,
      });
    } catch (error) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Failed to test login profile.',
      });
    } finally {
      setAuthProfileTesting(false);
    }
  };

  const handleDetectAuthProfile = async () => {
    if (!propertyId) return;
    try {
      setAuthProfileDetecting(true);
      setBanner(null);
      setAuthProfileDetection(null);
      const result = await apiClient.detectPropertyAuthProfile(propertyId, {
        loginUrl: authProfileEditor.loginUrl.trim(),
        usernameValue: authProfileEditor.usernameValue.trim(),
        passwordValue: authProfileEditor.passwordValue.trim() || undefined,
      });
      setAuthProfileDetection(result);
      setAuthProfileEditor((prev) => ({
        ...prev,
        loginUrl: result.detected.loginUrl || prev.loginUrl,
        usernameSelector: result.detected.usernameSelector || prev.usernameSelector,
        passwordSelector: result.detected.passwordSelector || prev.passwordSelector,
        submitSelector: result.detected.submitSelector || prev.submitSelector,
        successUrlPrefix: result.detected.successUrlPrefix || '',
        successSelector: result.detected.successSelector || '',
        postLoginSeedPathsText: result.detected.postLoginSeedPaths.join('\n'),
      }));
      setBanner({
        tone: result.success ? 'success' : 'warning',
        message: result.message,
      });
      if (!result.success) {
        setShowAuthProfileAdvanced(true);
      }
    } catch (error) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Failed to detect the login flow.',
      });
    } finally {
      setAuthProfileDetecting(false);
    }
  };

  const handleDeleteAuthProfile = async () => {
    if (!propertyId) return;
    try {
      await apiClient.deletePropertyAuthProfile(propertyId);
      setAuthProfile(null);
      setUseSavedAuthProfile(false);
      setShowAuthProfileEditor(false);
      setBanner({ tone: 'success', message: 'Removed the saved login profile for this property.' });
    } catch (error) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Failed to remove login profile.',
      });
    }
  };

  const elapsedLabel = useMemo(() => {
    const totalSeconds = Math.floor(Math.max(0, elapsedMs) / 1000);
    const hh = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
    const mm = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    const ss = String(totalSeconds % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }, [elapsedMs]);

  const freezeElapsedTimer = () => {
    setElapsedMs(Date.now() - scanStartedAtRef.current);
  };

  useEffect(() => {
    if (!isScanning) return;
    const tick = () => setElapsedMs(Date.now() - scanStartedAtRef.current);
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [isScanning]);

  const formatRecentEventLabel = (event: ScanEvent): string => {
    try {
      switch (event.type) {
        case 'crawl_discovered':
          return t('scanMonitor.eventDiscoveredPage') || 'Found a page';
        case 'page_started':
          return t('scanMonitor.eventPageStarted') || 'Scanning page';
        case 'screenshot_ready':
          return t('scanMonitor.eventScreenshotReady') || 'Page screenshot ready';
        case 'layer_status': {
          const layer = (event as any).layer as string | undefined;
          if (layer === 'L1') return t('scanMonitor.eventLayerL1') || 'Checking page structure';
          if (layer === 'L2') return t('scanMonitor.eventLayerL2') || 'Analyzing screenshot';
          if (layer === 'L3') return t('scanMonitor.eventLayerL3') || 'Building assistive map';
          return t('scanMonitor.activityLabel') || 'Activity';
        }
        case 'page_done':
          return t('scanMonitor.eventPageDone') || 'Finished page';
        case 'scan_done':
          return t('scanMonitor.eventScanDone') || 'Report ready';
        case 'scan_canceled':
          return t('scanMonitor.eventScanCanceled') || 'Stopped (partial report saved)';
        case 'manual_checkpoint':
          return t('scanMonitor.eventManualCheckpoint') || 'Manual checkpoint detected';
        case 'agent_started':
          return t('scanMonitor.eventAgentStarted') || 'Starting keyboard simulation';
        case 'agent_progress':
          return t('scanMonitor.eventAgentProgress') || 'Keyboard simulation in progress';
        case 'agent_done':
          if ((event as { skipped?: boolean }).skipped) {
            return t('scanMonitor.eventAgentSkipped') || 'Analysis AI agent skipped (off for this scan)';
          }
          return t('scanMonitor.eventAgentDone') || 'Finished keyboard simulation';
        case 'analyst_started':
          return t('scanMonitor.eventAnalystStarted') || 'AI analyst started';
        case 'analyst_done':
          return t('scanMonitor.eventAnalystDone') || 'AI analyst completed';
        case 'error':
          return t('common.error') || 'Error';
        default:
          return event.type;
      }
    } catch {
      return event.type;
    }
  };

  // Create DB row before discovery + SSE (SSE handler requires scan to exist)
  useEffect(() => {
    setScanRecordReady(false);
    let cancelled = false;

    const runInit = async () => {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
      const token = localStorage.getItem('raawix_token');
      if (!token) {
        addDebugLog('error', 'No auth token found');
        setConnectionStatus('error');
        return;
      }

      addDebugLog('info', 'Creating scan record for discovery (init)...');
      try {
        const initUrl =
          entityId && propertyId
            ? `${apiUrl}/api/entities/${entityId}/properties/${propertyId}/scans/init`
            : `${apiUrl}/api/scans/${scanId}/init`;
        const initResponse = await fetch(initUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            ...(entityId && propertyId ? { scanId } : {}),
            seedUrl,
            maxPages: maxPages || 50,
            maxDepth: maxDepth || 3,
          }),
        });
        if (cancelled) return;
        if (!initResponse.ok) {
          const errText = await initResponse.text().catch(() => '');
          addDebugLog('error', `Init failed: ${initResponse.status} ${errText}`);
          setConnectionStatus('error');
          return;
        }
        addDebugLog('success', 'Scan record ready; discovery and SSE can proceed');
        setScanRecordReady(true);
      } catch (e) {
        if (cancelled) return;
        addDebugLog('error', `Init request failed: ${e instanceof Error ? e.message : 'Unknown'}`);
        setConnectionStatus('error');
      }
    };

    runInit();
    return () => {
      cancelled = true;
    };
  }, [scanId, seedUrl, maxPages, maxDepth, entityId, propertyId]);

  // Auto-start discovery when modal opens (after DB row exists)
  useEffect(() => {
    if (phase === 'discovery' && scanRecordReady) {
      const startDiscovery = async () => {
        try {
          const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
          const token = localStorage.getItem('raawix_token');

          if (!token) {
            addDebugLog('error', 'No auth token found');
            return;
          }

          addDebugLog('info', 'Starting discovery phase...');
          setIsScanning(true);
          setScanPaused(false);
          setManualCheckpoint(null);
          setBanner({ tone: 'info', message: (t('scanMonitor.stageDiscovering') as string) || 'Discovering pages' });
          scanStartedAtRef.current = Date.now();
          setElapsedMs(0);

          const response = await fetch(`${apiUrl}/api/scans/${scanId}/discover`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({
              seedUrl,
              maxPages: maxPages || 50,
              maxDepth: maxDepth || 3,
              scanMode, // Pass scan mode to backend
              auditMode,
            }),
          });

          if (!response.ok) {
            throw new Error(`Failed to start discovery: ${response.statusText}`);
          }

          addDebugLog('success', 'Discovery started successfully');
        } catch (error) {
          addDebugLog('error', `Failed to start discovery: ${error instanceof Error ? error.message : 'Unknown error'}`);
          setIsScanning(false);
          setBanner({ tone: 'error', message: error instanceof Error ? error.message : 'Failed to start discovery' });
        }
      };

      startDiscovery();
    }
  }, [phase, scanId, seedUrl, scanRecordReady, maxPages, maxDepth, scanMode, auditMode]);

  useEffect(() => {
    // Connect to SSE endpoint
    // Note: EventSource doesn't support custom headers, so we pass token via query param
    if (!scanRecordReady) {
      return;
    }

    const token = localStorage.getItem('raawix_token');
    if (!token) {
      addDebugLog('error', 'No auth token found in localStorage');
      setConnectionStatus('error');
      return;
    }

    // Don't reconnect if we're already connected
    if (eventSourceRef.current && eventSourceRef.current.readyState === EventSource.OPEN) {
      addDebugLog('info', 'SSE connection already open, skipping reconnect');
      return;
    }

    addDebugLog('info', `Connecting to SSE endpoint for scan ${scanId}`);
    setConnectionStatus('connecting');

    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
    const eventUrl = `${apiUrl}/api/scans/${scanId}/events?token=${encodeURIComponent(token)}`;
    addDebugLog('info', `SSE URL: ${eventUrl.replace(/token=[^&]+/, 'token=***')}`);

    const eventSource = new EventSource(eventUrl, {
      withCredentials: true,
    });

    eventSourceRef.current = eventSource;

    eventSource.onopen = () => {
      addDebugLog('success', 'SSE connection opened successfully');
      setConnectionStatus('connected');
    };

    eventSource.onmessage = (event) => {
      try {
        // Skip heartbeat messages
        if (event.data.trim() === ': heartbeat' || event.data.startsWith(':')) {
          return;
        }

        const data = JSON.parse(event.data);
        addDebugLog('event', `Received event: ${data.type}${data.url ? ` (${new URL(data.url).pathname})` : ''}`);
        handleEvent(data);
      } catch (error) {
        addDebugLog('error', `Failed to parse SSE event: ${error instanceof Error ? error.message : 'Unknown error'}`);
        console.error('Failed to parse SSE event:', error);
      }
    };

    eventSource.onerror = () => {
      const state = eventSource.readyState;
      if (state === EventSource.CONNECTING) {
        addDebugLog('warning', 'SSE connection in progress...');
        setConnectionStatus('connecting');
      } else if (state === EventSource.OPEN) {
        addDebugLog('warning', 'SSE connection error (but still open)');
      } else {
        addDebugLog('error', `SSE connection closed/error. ReadyState: ${state}`);
        setConnectionStatus('error');

        // Don't auto-reconnect - let user manually retry or wait for scan to complete
        // Auto-reconnect was causing the connection to close immediately
      }
    };

    return () => {
      // Only close if we're actually cleaning up (component unmount or scanId change)
      if (eventSourceRef.current === eventSource) {
        addDebugLog('info', 'Closing SSE connection (cleanup)');
        setConnectionStatus('closed');
        eventSource.close();
        eventSourceRef.current = null;
      }
    };
  }, [scanId, scanRecordReady]);

  const handleEvent = (event: ScanEvent) => {
    // Skip heartbeat and connection messages
    if (event.type === 'connected' || event.type === 'heartbeat') {
      return;
    }

    // Add to recent events (keep last 10)
    setRecentEvents((prev) => {
      const newEvents = [event, ...prev].slice(0, 10);
      return newEvents;
    });

    switch (event.type) {
      case 'crawl_discovered':
        handleCrawlDiscovered(event);
        break;
      case 'page_started':
        handlePageStarted(event);
        break;
      case 'screenshot_ready':
        if (event.scanId === scanId && typeof event.pageNumber === 'number' && Number.isFinite(event.pageNumber)) {
          setPreviewRequestedPageNumber(event.pageNumber);
          void fetchScreenshotPreview(event.pageNumber);
        }
        break;
      case 'layer_status':
        handleLayerStatus(event);
        break;
      case 'page_done':
        handlePageDone(event);
        break;
      case 'scan_done':
        handleScanDone(event);
        break;
      case 'discovery_done':
        handleScanDone({ ...event, type: 'scan_done' });
        break;
      case 'discovery_failed':
      case 'discovery_expired':
        setIsScanning(false);
        setBanner({ tone: 'error', message: event.message || 'Discovery did not complete.' });
        setConnectionStatus('error');
        break;
      case 'manual_checkpoint': {
        addDebugLog('warning', `Manual checkpoint detected on ${event.url ? friendlyUrlPath(event.url) : 'current page'}`);
        freezeElapsedTimer();
        setIsScanning(false);
        setScanPaused(true);
        setScanCompleted(false);
        setCurrentStep((t('scanMonitor.manualCheckpointTitle') as string) || 'Manual checkpoint required');
        setCurrentActivity((t('scanMonitor.manualCheckpointActivity') as string) || 'Scan paused for verification-code checkpoint');
        setCurrentPage(event.url || null);
        if (event.pageNumber != null) {
          setActiveScanPageNumber(event.pageNumber);
        }
        setManualCheckpoint({
          kind: 'verification_code',
          pageNumber: event.pageNumber || 0,
          pageUrl: event.url || seedUrl,
          message: event.message || 'Verification-code checkpoint detected.',
          formPurpose: (event as any).checkpoint?.formPurpose,
          checkpointHeading: (event as any).checkpoint?.checkpointHeading,
          otpLikeFields: (event as any).checkpoint?.otpLikeFields,
          hasResendCode: (event as any).checkpoint?.hasResendCode,
          hasForgotPassword: (event as any).checkpoint?.hasForgotPassword,
        });
        setVerificationCode('');
        setBanner({
          tone: 'warning',
          message:
            (t('scanMonitor.manualCheckpointBanner') as string) ||
            'Scan paused at a manual verification checkpoint. Partial findings were saved.',
        });
        if ((event as any).totals?.scanned) {
          setStats((prev) => ({
            ...prev,
            pagesScanned: (event as any).totals.scanned,
          }));
        }
        break;
      }
      case 'agent_started': {
        const pagePath = event.url ? friendlyUrlPath(event.url) : '/';
        setSimulation((prev) => ({
          ...prev,
          status: 'running',
          pagesStarted: prev.pagesStarted + 1,
          lastStep: prev.lastStep ? { ...prev.lastStep, pagePath } : { stepIndex: 0, maxSteps: 0, pagePath },
        }));
        break;
      }
      case 'agent_progress': {
        const pagePath = event.url ? friendlyUrlPath(event.url) : '/';
        setSimulation((prev) => ({
          ...prev,
          status: 'running',
          lastStep: { stepIndex: event.stepIndex ?? 0, maxSteps: event.maxSteps ?? 0, pagePath },
        }));
        break;
      }
      case 'agent_done': {
        if ((event as { skipped?: boolean }).skipped) break;
        setSimulation((prev) => ({
          ...prev,
          status: 'done',
          pagesDone: prev.pagesDone + 1,
          issues: prev.issues + (event.issuesCount ?? 0),
        }));
        break;
      }
      case 'analyst_started': {
        setSimulation((prev) => ({
          ...prev,
          analyst: {
            status: 'running',
            pagesPlanned: event.pagesPlanned ?? prev.analyst?.pagesPlanned ?? 0,
            pagesAnalyzed: 0,
            findingsAdded: 0,
          },
        }));
        break;
      }
      case 'analyst_done': {
        setSimulation((prev) => ({
          ...prev,
          analyst: {
            status: 'done',
            pagesPlanned: prev.analyst?.pagesPlanned ?? 0,
            pagesAnalyzed: event.pagesAnalyzed ?? 0,
            findingsAdded: event.findingsAdded ?? 0,
          },
        }));
        break;
      }
      case 'scan_canceled': {
        addDebugLog('warning', `Scan canceled: ${(event as any).message || 'Canceled by user'}`);
    freezeElapsedTimer();
    setIsScanning(false);
    setScanPaused(false);
    setScanCompleted(true);
        setCurrentPage(null);
        setCurrentActivity('');
        setCurrentStep(t('scanMonitor.stopped') || 'Stopped');
        setBanner({ tone: 'warning', message: (t('scanMonitor.scanSavedPartial') as string) || 'Scan stopped. A partial report was saved.' });

        // Close SSE connection
        if (eventSourceRef.current) {
          eventSourceRef.current.close();
          eventSourceRef.current = null;
        }

        // Do NOT delete the scan — keep partial results if any
        break;
      }
      case 'error':
        handleError(event);
        break;
      default:
        addDebugLog('info', `Unknown event type: ${event.type}`);
    }
  };

  const handleCrawlDiscovered = (event: ScanEvent) => {
    const url = event.url!;
    const parentUrl = event.parentUrl;
    const depth = event.depth ?? 0;
    const discoverySource = (event as any).metadata?.source || (event as any).source || 'crawl';

    addDebugLog('info', `Crawl discovered: ${new URL(url).pathname} (depth: ${depth}, parent: ${parentUrl ? new URL(parentUrl).pathname : 'none'})`);

    setTree((prev) => {
      const newTree = new globalThis.Map(prev);

      // Create or update node
      let node: TreeNode;
      if (newTree.has(url)) {
        node = newTree.get(url)!;
        // Update existing node with new info
        if (!node.parentUrl && parentUrl) {
          node.parentUrl = parentUrl;
        }
        if (node.depth === undefined) {
          node.depth = depth;
        }
        if (!node.discoverySource) {
          node.discoverySource = discoverySource;
        }
      } else {
        node = {
          url,
          children: [],
          status: 'not_scanned',
          layers: {
            L1: 'pending',
            L2: 'pending',
            L3: 'pending',
          },
          parentUrl,
          depth,
          discoverySource,
        };
        newTree.set(url, node);
        addDebugLog('success', `Added new page to tree: ${new URL(url).pathname} (depth: ${depth}, source: ${discoverySource})`);
      }

      // Link to parent if parent exists
      if (parentUrl) {
        if (newTree.has(parentUrl)) {
          const parent = newTree.get(parentUrl)!;
          // Check if child is already in parent's children
          if (!parent.children.find((c) => c.url === url)) {
            parent.children.push(node);
            addDebugLog('info', `Linked ${new URL(url).pathname} to parent ${new URL(parentUrl).pathname}`);
          }
        } else {
          // Parent doesn't exist yet - will be linked later when parent is discovered
          addDebugLog('warning', `Parent ${new URL(parentUrl).pathname} not found yet, will link when discovered`);
        }
      }

      // Check for any orphaned children that should be linked to this node
      for (const [childUrl, childNode] of newTree.entries()) {
        if (childNode.parentUrl === url && !node.children.find((c) => c.url === childUrl)) {
          node.children.push(childNode);
          addDebugLog('info', `Linked orphaned child ${new URL(childUrl).pathname} to parent ${new URL(url).pathname}`);
        }
      }

      setStats((prev) => ({
        ...prev,
        pagesDiscovered: newTree.size,
      }));

      return newTree;
    });
  };

  const handlePageStarted = (event: ScanEvent) => {
    const url = event.url!;
    // Use refs to get latest state values (avoids stale closures)
    const currentPhase = phaseRef.current;
    const currentIsScanning = isScanningRef.current;
    console.log('[SCAN] page_started event received', { url: new URL(url).pathname, pageNumber: event.pageNumber, phase: currentPhase, isScanning: currentIsScanning });
    setCurrentPage(url);
    setActiveScanPageNumber(
      typeof event.pageNumber === 'number' && Number.isFinite(event.pageNumber) ? event.pageNumber : null,
    );
    setPreviewRequestedPageNumber(null);
    setActiveScanPageTitle(null);
    setPagePreviewObjectUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCurrentStep(`Scanning page ${event.pageNumber}...`);
    setCurrentActivity((t('scanMonitor.activityMessages.loading') as string) || 'Loading page...');
    addDebugLog('info', `Page started scanning: ${new URL(url).pathname} (page #${event.pageNumber})`);
    setBanner({ tone: 'info', message: `${(t('scanMonitor.stageScanning') as string) || 'Scanning pages'} • ${friendlyUrlPath(url)}` });

    // During scanning phase, collect pages but don't build tree yet (build after completion)
    // Use isScanning flag as well to catch events even if phase is out of sync
    if (currentPhase === 'scanning' || currentIsScanning) {
      setScannedPages((prev) => {
        const newMap = new globalThis.Map(prev);
        if (!newMap.has(url)) {
          newMap.set(url, {
            url,
            status: 'in_progress' as any, // Will be updated to 'scanned' or 'failed' in handlePageDone
            pageNumber: event.pageNumber,
            layers: { L1: 'pending', L2: 'pending', L3: 'pending' },
          });
        }
        console.log('[SCAN] Updated scannedPages Map (page_started), size:', newMap.size, { phase: currentPhase, isScanning: currentIsScanning });
        return newMap;
      });
    } else {
      console.warn('[SCAN] page_started event ignored - not scanning', { phase: currentPhase, isScanning: currentIsScanning });
    }

    setTree((prev) => {
      const newTree = new globalThis.Map(prev);

      // ALWAYS ensure page exists in tree (even if crawl_discovered wasn't received)
      let node: TreeNode;
      if (!newTree.has(url)) {
        // Create node - try to infer parent from URL structure
        const urlObj = new URL(url);
        const pathParts = urlObj.pathname.split('/').filter(p => p);
        const parentPath = pathParts.length > 1
          ? `${urlObj.origin}/${pathParts.slice(0, -1).join('/')}`
          : urlObj.origin + '/';

        node = {
          url,
          children: [],
          status: 'in_progress',
          layers: {
            L1: 'pending',
            L2: 'pending',
            L3: 'pending',
          },
          pageNumber: event.pageNumber,
          depth: pathParts.length, // Infer depth from path
          parentUrl: parentPath !== url ? parentPath : undefined,
        };
        newTree.set(url, node);
        addDebugLog('warning', `Created tree node for page_started (crawl_discovered missed): ${new URL(url).pathname}`);

        // Try to link to parent if parent exists
        if (node.parentUrl && newTree.has(node.parentUrl)) {
          const parent = newTree.get(node.parentUrl)!;
          if (!parent.children.find((c) => c.url === url)) {
            parent.children.push(node);
            addDebugLog('info', `Linked ${new URL(url).pathname} to inferred parent ${new URL(node.parentUrl).pathname}`);
          }
        }

        // Update stats
        setStats((prev) => ({
          ...prev,
          pagesDiscovered: newTree.size,
        }));
      } else {
        node = newTree.get(url)!;
        node.status = 'in_progress';
        node.pageNumber = event.pageNumber;
        newTree.set(url, node);
        addDebugLog('info', `Updated tree node status to in_progress: ${new URL(url).pathname}`);
      }

      return newTree;
    });
  };

  const handleLayerStatus = (event: ScanEvent) => {
    const url = event.url!;
    const layer = event.layer!;
    const status = event.status!;

    // Update current activity with user-friendly message
    if (status === 'running') {
      const activityMessages = {
        L1: (t('scanMonitor.activityMessages.scanningDOM') as string) || 'Scanning page structure...',
        L2: (t('scanMonitor.activityMessages.analyzingScreenshot') as string) || 'Analyzing screenshot...',
        L3: (t('scanMonitor.activityMessages.buildingAssistiveMap') as string) || 'Building assistive map...',
      };
      setCurrentActivity(activityMessages[layer] || `Processing ${layer}...`);
      const docTitle = typeof event.meta?.title === 'string' ? event.meta.title.trim() : '';
      if (docTitle) {
        setActiveScanPageTitle(docTitle);
      }
    }

    addDebugLog('info', `Layer status: ${layer} = ${status} for ${new URL(url).pathname}`);

    setTree((prev) => {
      const newTree = new globalThis.Map(prev);

      // ALWAYS ensure page exists in tree (even if page_started wasn't received)
      if (!newTree.has(url)) {
        addDebugLog('warning', `Layer status event for unknown page: ${new URL(url).pathname}, creating node`);
        // Create node with inferred structure
        const urlObj = new URL(url);
        const pathParts = urlObj.pathname.split('/').filter(p => p);
        const parentPath = pathParts.length > 1
          ? `${urlObj.origin}/${pathParts.slice(0, -1).join('/')}`
          : urlObj.origin + '/';

        const metaTitle = typeof event.meta?.title === 'string' ? event.meta.title.trim() : '';

        const node: TreeNode = {
          url,
          children: [],
          status: status === 'running' ? 'in_progress' : 'not_scanned',
          layers: {
            L1: layer === 'L1' ? status : 'pending',
            L2: layer === 'L2' ? status : 'pending',
            L3: layer === 'L3' ? status : 'pending',
          },
          pageNumber: event.pageNumber,
          depth: pathParts.length,
          parentUrl: parentPath !== url ? parentPath : undefined,
          ...(metaTitle ? { title: metaTitle } : {}),
        };
        newTree.set(url, node);

        // Try to link to parent
        if (node.parentUrl && newTree.has(node.parentUrl)) {
          const parent = newTree.get(node.parentUrl)!;
          if (!parent.children.find((c) => c.url === url)) {
            parent.children.push(node);
          }
        }

        // Update stats
        setStats((prev) => ({
          ...prev,
          pagesDiscovered: newTree.size,
        }));
      }

      if (newTree.has(url)) {
        const node = newTree.get(url)!;
        node.layers[layer] = status;

        // Update current step when layer starts running
        if (status === 'running') {
          const stepMap: Record<string, string> = {
            L1: t('scanMonitor.layer1'),
            L2: t('scanMonitor.layer2'),
            L3: t('scanMonitor.layer3'),
          };
          setCurrentStep(stepMap[layer] || '');
          setCurrentPage(url); // Highlight current page
          if (typeof event.pageNumber === 'number' && Number.isFinite(event.pageNumber)) {
            setActiveScanPageNumber(event.pageNumber);
            if (layer === 'L2') {
              setPreviewRequestedPageNumber(event.pageNumber);
            }
          }
          const docTitle = typeof event.meta?.title === 'string' ? event.meta.title.trim() : '';
          if (docTitle) {
            node.title = docTitle;
          }

          // Update page status to in_progress if it was not_scanned
          if (node.status === 'not_scanned') {
            node.status = 'in_progress';
          }
        }

        // If any layer is running, page should be in_progress
        if (status === 'running') {
          node.status = 'in_progress';
        }

        // If layer failed, mark page as failed
        if (status === 'failed') {
          node.status = 'failed';
        }
        // Check if all layers are done - mark page as scanned immediately
        else if (status === 'done') {
          // Check if L1 and L2 are done (L3 can be pending if no assistive map was generated)
          const l1Done = node.layers.L1 === 'done' || node.layers.L1 === 'failed';
          const l2Done = node.layers.L2 === 'done' || node.layers.L2 === 'failed';
          const l3Done = node.layers.L3 === 'done' || node.layers.L3 === 'failed' || node.layers.L3 === 'pending';

          // If all required layers are done, mark page as scanned
          if (l1Done && l2Done && l3Done && node.status !== 'scanned') {
            node.status = 'scanned';
            addDebugLog('success', `Page marked as scanned: ${new URL(url).pathname} (all layers done)`);
            // Update stats
            setStats((prev) => ({
              ...prev,
              pagesScanned: Array.from(newTree.values()).filter((n) => n.status === 'scanned').length,
            }));
          }
        }

        newTree.set(url, node);
      } else {
        // Node doesn't exist - create it
        addDebugLog('warning', `Layer status event for unknown page: ${new URL(url).pathname}, creating node`);
        const node: TreeNode = {
          url,
          children: [],
          status: status === 'running' ? 'in_progress' : 'not_scanned',
          layers: {
            L1: layer === 'L1' ? status : 'pending',
            L2: layer === 'L2' ? status : 'pending',
            L3: layer === 'L3' ? status : 'pending',
          },
          pageNumber: event.pageNumber,
        };
        newTree.set(url, node);
      }
      return newTree;
    });
  };

  const handlePageDone = (event: ScanEvent) => {
    const url = event.url!;
    // Use refs to get latest state values (avoids stale closures)
    const currentPhase = phaseRef.current;
    const currentIsScanning = isScanningRef.current;
    console.log('[SCAN] page_done event received', { url: new URL(url).pathname, pageNumber: event.pageNumber, phase: currentPhase, isScanning: currentIsScanning, findings: event.summary?.findingsCount });
    addDebugLog('success', `Page done: ${new URL(url).pathname} - ${event.summary?.findingsCount || 0} findings, ${event.summary?.visionCount || 0} vision`);

    // Collect scanned page data
    // Use isScanning flag as well to catch events even if phase is out of sync
    if (currentPhase === 'scanning' || currentIsScanning) {
      setScannedPages((prev) => {
        const newMap = new globalThis.Map(prev);
        const layers = {
          L1: 'done' as const,
          L2: 'done' as const,
          L3: (event.summary?.assistive && (event.summary.assistive.images > 0 || event.summary.assistive.labels > 0 || event.summary.assistive.actions > 0)) ? 'done' as const : 'pending' as const,
        };
        newMap.set(url, {
          url,
          status: 'scanned',
          pageNumber: event.pageNumber,
          counts: event.summary,
          layers,
        });
        console.log('[SCAN] Updated scannedPages Map, size:', newMap.size);
        return newMap;
      });
    } else {
      console.warn('[SCAN] page_done event ignored - not scanning', { phase: currentPhase, isScanning: currentIsScanning });
    }

    // Update tree for real-time feedback
    setTree((prev) => {
      const newTree = new globalThis.Map(prev);
      if (newTree.has(url)) {
        const node = newTree.get(url)!;
        // FORCE status to scanned when page_done event is received
        node.status = 'scanned';
        node.counts = event.summary;
        // Ensure all layers are marked as done (unless they failed)
        if (node.layers.L1 !== 'failed') node.layers.L1 = 'done';
        if (node.layers.L2 !== 'failed') node.layers.L2 = 'done';
        // L3 is done if assistive map was generated, otherwise it stays pending (which is OK)
        if (event.summary?.assistive && (event.summary.assistive.images > 0 || event.summary.assistive.labels > 0 || event.summary.assistive.actions > 0)) {
          node.layers.L3 = 'done';
        } else {
          // L3 can be pending if no assistive map was generated - that's OK
          if (node.layers.L3 !== 'failed') {
            node.layers.L3 = 'pending';
          }
        }
        newTree.set(url, node);
        addDebugLog('info', `Updated page status to scanned: ${new URL(url).pathname}`);
      } else {
        // Create node if it doesn't exist
        addDebugLog('warning', `Page_done event for unknown page: ${new URL(url).pathname}, creating node`);
        newTree.set(url, {
          url,
          children: [],
          status: 'scanned',
          layers: {
            L1: 'done',
            L2: 'done',
            L3: event.summary?.assistive ? 'done' : 'pending',
          },
          pageNumber: event.pageNumber,
          counts: event.summary,
        });
      }

      // Update stats immediately
      const scannedCount = Array.from(newTree.values()).filter((n) => n.status === 'scanned').length;
      console.log('[SCAN] Updating pagesScanned stat:', scannedCount);
      setStats((prev) => ({
        ...prev,
        pagesScanned: scannedCount,
      }));

      return newTree;
    });

    // Clear current page and activity if this was the one being scanned
    setCurrentPage((current) => (current === url ? null : current));
    setCurrentActivity('');
  };

  const handleScanDone = (event: ScanEvent) => {
    // Use refs to get latest state values (avoids stale closures)
    const currentPhase = phaseRef.current;
    const currentIsScanning = isScanningRef.current;
    console.log('[SCAN] scan_done event received', {
      phase: currentPhase,
      isScanning: currentIsScanning,
      totals: event.totals,
      scannedPagesSize: scannedPages.size,
      hasDiscoveredUrls: !!(event as any).discoveredUrls
    });
    addDebugLog('info', `Scan completed: ${event.totals?.pages || 0} pages, ${event.totals?.fails || 0} failures`);

    // Check if this is a discovery scan_done (has discoveredUrls array) or actual scan completion
    const isDiscoveryDone = !!(event as any).discoveredUrls;

    // If in discovery phase, transition to selection phase
    if (currentPhase === 'discovery' || isDiscoveryDone) {
      console.log('[SCAN] Transitioning from discovery to selection phase');
      setPhase('selection');
      setIsScanning(false);
      setCurrentStep('');

      // Get all discovered URLs from event (if provided) to ensure we have all pages
      const discoveredUrls = (event as any).discoveredUrls || [];

      console.log('[DISCOVERY] scan_done event received:', {
        totals: event.totals,
        discoveredUrlsCount: discoveredUrls.length,
        discoveredUrls: discoveredUrls,
        hasDiscoveredUrls: !!(event as any).discoveredUrls,
      });

      addDebugLog('info', `Discovery complete event received: ${discoveredUrls.length} URLs in event, ${event.totals?.pages || 0} total pages expected`);

      if (discoveredUrls.length === 0 && event.totals?.pages && event.totals.pages > 0) {
        addDebugLog('error', `WARNING: discoveredUrls array is empty but ${event.totals.pages} pages were expected!`);
        console.error('[DISCOVERY] discoveredUrls array is missing from scan_done event!', event);
      }

      // Mark all discovered pages as selected by default
      setTree((prev) => {
        const newTree = new globalThis.Map(prev);
        const newSelected = new Set<string>();
        let addedCount = 0;
        const missingUrls: string[] = [];

        // Normalize URLs for comparison (remove trailing slashes, ensure consistent format)
        const normalizeUrlForComparison = (url: string): string => {
          try {
            const urlObj = new URL(url);
            // Remove trailing slash except for root
            let pathname = urlObj.pathname;
            if (pathname !== '/' && pathname.endsWith('/')) {
              pathname = pathname.slice(0, -1);
            }
            return `${urlObj.origin}${pathname}${urlObj.search}${urlObj.hash}`;
          } catch {
            return url;
          }
        };

        // Create a normalized map of tree URLs for comparison
        const normalizedTreeUrls = new Map<string, string>();
        for (const [url] of newTree.entries()) {
          const normalized = normalizeUrlForComparison(url);
          normalizedTreeUrls.set(normalized, url);
        }

        // If we have the full list of discovered URLs, ensure all are in the tree
        if (discoveredUrls.length > 0) {
          console.log(`[DISCOVERY] Processing ${discoveredUrls.length} discovered URLs, tree currently has ${newTree.size} pages`);

          for (const url of discoveredUrls) {
            const normalizedUrl = normalizeUrlForComparison(url);

            // Check if URL exists in tree (by exact match or normalized match)
            let treeUrl = url;
            let urlExists = newTree.has(url);

            if (!urlExists) {
              // Try to find by normalized URL
              if (normalizedTreeUrls.has(normalizedUrl)) {
                treeUrl = normalizedTreeUrls.get(normalizedUrl)!;
                urlExists = true;
                console.log(`[DISCOVERY] Found URL by normalization: ${new URL(url).pathname} -> ${new URL(treeUrl).pathname}`);
                addDebugLog('info', `Found URL by normalization: ${new URL(url).pathname} -> ${new URL(treeUrl).pathname}`);
              }
            }

            if (!urlExists) {
              // URL is missing - add it
              const urlObj = new URL(url);
              const pathParts = urlObj.pathname.split('/').filter(p => p);
              const parentPath = pathParts.length > 1
                ? `${urlObj.origin}/${pathParts.slice(0, -1).join('/')}`
                : urlObj.origin + '/';

              const node: TreeNode = {
                url,
                children: [],
                status: 'not_scanned',
                layers: {
                  L1: 'pending',
                  L2: 'pending',
                  L3: 'pending',
                },
                parentUrl: parentPath !== url ? parentPath : undefined,
                depth: pathParts.length,
                discoverySource: 'crawl',
                selected: true,
              };
              newTree.set(url, node);
              normalizedTreeUrls.set(normalizedUrl, url);
              addedCount++;
              missingUrls.push(new URL(url).pathname);
              console.log(`[DISCOVERY] Added missing page: ${new URL(url).pathname}`);
              addDebugLog('warning', `Added missing discovered page to tree: ${new URL(url).pathname}`);
            }

            // Mark as selected
            const node = newTree.get(treeUrl)!;
            node.selected = true;
            newSelected.add(treeUrl);
            newTree.set(treeUrl, node);
          }

          console.log(`[DISCOVERY] After processing: ${newTree.size} pages in tree, added ${addedCount} missing pages`);

          if (addedCount > 0) {
            addDebugLog('success', `Added ${addedCount} missing pages to tree: ${missingUrls.slice(0, 5).join(', ')}${missingUrls.length > 5 ? '...' : ''}`);
          }
        } else {
          // Fallback: mark all existing pages as selected
          addDebugLog('warning', 'No discoveredUrls in event, using existing tree pages only');
          for (const [url, node] of newTree.entries()) {
            node.selected = true;
            newSelected.add(url);
            newTree.set(url, node);
          }
        }

        setSelectedUrls(newSelected);

        // Verify page count matches expected total
        const expectedCount = event.totals?.pages || 0;
        const actualCount = newTree.size;

        // Find which URLs are missing
        if (discoveredUrls.length > 0 && actualCount !== discoveredUrls.length) {
          const treeUrlsSet = new Set(Array.from(newTree.keys()).map(u => normalizeUrlForComparison(u)));
          const missingUrls: string[] = [];

          for (const url of discoveredUrls) {
            const normalized = normalizeUrlForComparison(url);
            if (!treeUrlsSet.has(normalized)) {
              missingUrls.push(url);
            }
          }

          console.error(`[DISCOVERY] Count mismatch: Expected ${discoveredUrls.length}, got ${actualCount} in tree. Missing ${discoveredUrls.length - actualCount} pages.`);
          console.error(`[DISCOVERY] Missing URLs:`, missingUrls.map((u: string) => new URL(u).pathname));
          console.error(`[DISCOVERY] Tree URLs (${actualCount}):`, Array.from(newTree.keys()).map(u => new URL(u).pathname).sort());
          console.error(`[DISCOVERY] Event URLs (${discoveredUrls.length}):`, discoveredUrls.map((u: string) => new URL(u).pathname).sort());

          addDebugLog('error', `Discovery count mismatch: Expected ${discoveredUrls.length} pages, but tree has ${actualCount} pages. Missing ${discoveredUrls.length - actualCount} pages.`);

          // Try to add missing URLs one more time with more aggressive matching
          if (missingUrls.length > 0) {
            console.log(`[DISCOVERY] Attempting to add ${missingUrls.length} missing URLs...`);
            for (const url of missingUrls) {
              const urlObj = new URL(url);
              const pathParts = urlObj.pathname.split('/').filter(p => p);
              const parentPath = pathParts.length > 1
                ? `${urlObj.origin}/${pathParts.slice(0, -1).join('/')}`
                : urlObj.origin + '/';

              const node: TreeNode = {
                url,
                children: [],
                status: 'not_scanned',
                layers: {
                  L1: 'pending',
                  L2: 'pending',
                  L3: 'pending',
                },
                parentUrl: parentPath !== url ? parentPath : undefined,
                depth: pathParts.length,
                discoverySource: 'crawl',
                selected: true,
              };
              newTree.set(url, node);
              newSelected.add(url);
              console.log(`[DISCOVERY] Force-added missing URL: ${new URL(url).pathname}`);
            }

            // Update counts after force-adding
            const finalCount = newTree.size;
            console.log(`[DISCOVERY] After force-adding: ${finalCount} pages in tree`);
            if (finalCount === discoveredUrls.length) {
              addDebugLog('success', `All ${discoveredUrls.length} pages now in tree after force-adding missing URLs.`);
            } else {
              addDebugLog('error', `Still missing ${discoveredUrls.length - finalCount} pages after force-adding.`);
            }
          }
        } else if (expectedCount > 0 && actualCount === expectedCount) {
          addDebugLog('success', `All ${expectedCount} discovered pages are in the tree.`);
        }

        return newTree;
      });

      // Update stats with the expected count from event
      setStats((prev) => ({
        ...prev,
        pagesDiscovered: event.totals?.pages || prev.pagesDiscovered,
      }));

      addDebugLog('success', `Discovery complete. ${event.totals?.pages || tree.size} pages found. Please select pages to scan.`);
      return;
    }

    // If in scanning phase OR if this is actual scan completion (not discovery)
    // Check multiple conditions to ensure we catch scan completion
    if (currentPhase === 'scanning' || (currentIsScanning && !isDiscoveryDone)) {
      console.log('[SCAN] Scan completed during scanning phase, marking as complete', {
        phase: currentPhase,
        isScanning: currentIsScanning,
        isDiscoveryDone,
        totals: event.totals
      });
      setIsScanning(false);
      setScanPaused(false);
      setCurrentPage(null);
      setCurrentActivity(''); // Clear activity
      setCurrentStep(t('scanMonitor.completed'));
      setScanCompleted(true);
      freezeElapsedTimer();
      console.log('[SCAN] State after completion:', { isScanning: false, phase: 'scanning', scanCompleted: true });

      // Update final stats
      setStats((prev) => ({
        ...prev,
        pagesScanned: event.totals?.pages || scannedPages.size,
        fails: event.totals?.fails || prev.fails,
        needsReview: event.totals?.needsReview || prev.needsReview,
      }));
      console.log('[SCAN] Final stats updated:', { pagesScanned: event.totals?.pages || scannedPages.size, fails: event.totals?.fails });

      // Rebuild tree from ALL discovered pages (not just scanned ones)
      setTree((prev) => {
        // Start with ALL pages from discovery phase (prev tree)
        const allPages = new globalThis.Map<string, { url: string; status: 'scanned' | 'failed' | 'not_scanned'; pageNumber?: number; counts?: any; layers: { L1: string; L2: string; L3: string } }>();

        // First, add ALL discovered pages from the tree (preserve discovery phase pages)
        for (const [url, node] of prev.entries()) {
          allPages.set(url, {
            url,
            status: node.status === 'failed' ? 'failed' : (node.status === 'scanned' ? 'scanned' : 'not_scanned'),
            pageNumber: node.pageNumber,
            counts: node.counts,
            layers: {
              L1: node.layers.L1,
              L2: node.layers.L2,
              L3: node.layers.L3,
            },
          });
        }

        // Then, update with scanned pages data (overwrites with actual scan results)
        for (const [url, scannedData] of scannedPages.entries()) {
          allPages.set(url, scannedData);
        }

        // Build complete tree from all pages
        const newTree = buildTreeFromScannedPages(allPages);

        addDebugLog('success', `Tree rebuilt with ${newTree.size} pages after scan completion (discovered: ${prev.size}, scanned: ${scannedPages.size}, total: ${allPages.size})`);

        return newTree;
      });

      // Update stats with the correct scanned count
      setStats((prev) => ({
        ...prev,
        fails: event.totals?.fails || 0,
        needsReview: event.totals?.needsReview || 0,
        pagesScanned: event.totals?.pages || scannedPages.size, // Use total pages from event or scannedPages
      }));
    }
  };

  // Build tree from all discovered/scanned pages after scan completes
  const buildTreeFromScannedPages = (pages: Map<string, { url: string; status: 'scanned' | 'failed' | 'not_scanned'; pageNumber?: number; counts?: any; layers: { L1: string; L2: string; L3: string } }>) => {
    const newTree = new globalThis.Map<string, TreeNode>();
    const urlList = Array.from(pages.keys());

    // Sort URLs by path depth for proper hierarchy
    urlList.sort((a, b) => {
      const pathA = new URL(a).pathname;
      const pathB = new URL(b).pathname;
      const depthA = pathA.split('/').filter(p => p).length;
      const depthB = pathB.split('/').filter(p => p).length;
      if (depthA !== depthB) return depthA - depthB;
      return pathA.localeCompare(pathB);
    });

    // Build tree structure
    for (const url of urlList) {
      const pageData = pages.get(url)!;
      const urlObj = new URL(url);
      const pathParts = urlObj.pathname.split('/').filter(p => p);

      // Find parent URL
      let parentUrl: string | undefined;
      if (pathParts.length > 1) {
        const parentPath = `/${pathParts.slice(0, -1).join('/')}`;
        parentUrl = urlObj.origin + parentPath;
        // Normalize parent URL (ensure it exists in our list or use root)
        if (!pages.has(parentUrl)) {
          // Check if root exists
          const rootUrl = urlObj.origin + '/';
          if (pages.has(rootUrl)) {
            parentUrl = rootUrl;
          } else {
            parentUrl = undefined; // No parent found
          }
        }
      } else if (pathParts.length === 1) {
        // Direct child of root
        const rootUrl = urlObj.origin + '/';
        if (pages.has(rootUrl)) {
          parentUrl = rootUrl;
        }
      }

      const node: TreeNode = {
        url,
        children: [],
        status: pageData.status === 'failed' ? 'failed' : (pageData.status === 'scanned' ? 'scanned' : 'not_scanned'),
        layers: {
          L1: pageData.layers.L1 as any,
          L2: pageData.layers.L2 as any,
          L3: pageData.layers.L3 as any,
        },
        pageNumber: pageData.pageNumber,
        counts: pageData.counts,
        parentUrl,
      };

      newTree.set(url, node);

      // Link to parent
      if (parentUrl && newTree.has(parentUrl)) {
        const parent = newTree.get(parentUrl)!;
        if (!parent.children.find(c => c.url === url)) {
          parent.children.push(node);
        }
      }
    }

    return newTree;
  };

  const handleError = (event: ScanEvent) => {
    const errorMessage = (event as any).error || event.message || 'Unknown error occurred';
    const isTimeout = (event as any).isTimeout || false;
    const isPageScopedError = Boolean(event.url);
    const currentPhase = phaseRef.current;
    const currentIsScanning = isScanningRef.current;

    console.error('[SCAN] Error event received:', { error: errorMessage, isTimeout, event });

    if (isPageScopedError && (currentPhase === 'scanning' || currentIsScanning)) {
      const failedUrl = event.url!;
      addDebugLog('warning', `Page failed, scan continuing: ${friendlyUrlPath(failedUrl)} - ${errorMessage}`);
      setBanner({
        tone: 'warning',
        message:
          (t('scanMonitor.pageFailedContinuing') as string) ||
          `A page failed and the scan is continuing: ${friendlyUrlPath(failedUrl)}`,
      });

      setTree((prev) => {
        const newTree = new globalThis.Map(prev);
        if (newTree.has(failedUrl)) {
          const node = newTree.get(failedUrl)!;
          node.status = 'failed';
          node.layers.L1 = node.layers.L1 === 'running' ? 'failed' : node.layers.L1;
          node.layers.L2 = node.layers.L2 === 'running' ? 'failed' : node.layers.L2;
          node.layers.L3 = node.layers.L3 === 'running' ? 'failed' : node.layers.L3;
          newTree.set(failedUrl, node);
        }
        return newTree;
      });

      setScannedPages((prev) => {
        const next = new globalThis.Map(prev);
        const existing = next.get(failedUrl);
        next.set(failedUrl, {
          url: failedUrl,
          status: 'failed',
          pageNumber: event.pageNumber,
          counts: existing?.counts,
          layers: existing?.layers ?? { L1: 'failed', L2: 'failed', L3: 'failed' },
        });
        return next;
      });

      setStats((prev) => ({
        ...prev,
        fails: prev.fails + 1,
      }));

      if (currentPage === failedUrl) {
        setCurrentActivity((t('scanMonitor.activityMessages.recoveringAfterPageError') as string) || 'Continuing with the next page...');
      }
      return;
    }

    // Stop scanning state
    freezeElapsedTimer();
    setIsScanning(false);
    setScanPaused(false);
    setScanCompleted(true);
    setCurrentPage(null);
    setCurrentActivity('');

    // Show error in debug log
    const displayMessage = isTimeout
      ? `Scan timed out: ${errorMessage}`
      : `Scan failed: ${errorMessage}`;
    addDebugLog('error', displayMessage);

    // Update current step to show error
    setCurrentStep(isTimeout ? t('scanMonitor.timeout') || 'Timeout' : t('scanMonitor.failed') || 'Failed');

    // Mark page as failed if URL is provided
    if (event.url) {
      const failedUrl = event.url;
      setTree((prev) => {
        const newTree = new globalThis.Map(prev);
        if (newTree.has(failedUrl)) {
          const node = newTree.get(failedUrl)!;
          node.status = 'failed';
          newTree.set(failedUrl, node);
        }
        return newTree;
      });
    }

    // Client UX: avoid blocking alert dialogs; show banner instead
    setBanner({
      tone: 'error',
      message: displayMessage,
    });
  };

  const handleStopScan = async () => {
    const confirmMessage = t('scanMonitor.confirmStop') ||
      'Are you sure you want to stop this scan? Any pages already scanned will be saved as a partial report.';

    if (!window.confirm(confirmMessage)) {
      return; // User cancelled
    }

    try {
      addDebugLog('info', 'Stopping scan...');
      await apiClient.cancelScan(scanId);
      addDebugLog('success', 'Scan stopped successfully');
      freezeElapsedTimer();
      setIsScanning(false);
      setCurrentStep(t('scanMonitor.stopped') || 'Stopped');

      // Close SSE connection
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }

      // Keep scan record so partial results can be viewed/exported

      // Refresh scans list
      if (onComplete) {
        onComplete();
      }

      // Close modal
      onClose();
    } catch (error) {
      addDebugLog('error', `Failed to stop scan: ${error instanceof Error ? error.message : 'Unknown error'}`);
      console.error('Failed to stop scan:', error);
      setBanner({ tone: 'error', message: t('scanMonitor.stopError') || 'Failed to stop scan. Please try again.' });
    }
  };

  const handleSaveFindings = async () => {
    // Scan is already persisted, just refresh and navigate
    if (onComplete) {
      onComplete();
    }
    onClose();
    if (phase === 'scanning' && (scanCompleted || scanPaused)) {
      navigate(`/scans/${scanId}`);
    }
  };

  const handleResumeCheckpoint = async () => {
    if (!verificationCode.trim()) {
      setBanner({ tone: 'error', message: 'Verification code is required.' });
      return;
    }

    try {
      setIsResumingCheckpoint(true);
      const result = await apiClient.resumeScan(scanId, verificationCode.trim());
      setScanPaused(false);
      setManualCheckpoint(null);
      setIsScanning(true);
      setCurrentActivity(result.message || 'Resuming scan after verification...');
      setBanner({
        tone: 'success',
        message: result.message || 'Verification code accepted. Scan resumed.',
      });
      setVerificationCode('');
    } catch (error) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Failed to resume paused scan.',
      });
    } finally {
      setIsResumingCheckpoint(false);
    }
  };

  // Handle modal close with confirmation if scan is active
  const handleClose = () => {
    // If scan is in progress or discovery is active, show confirmation
    if (isScanning || (phase === 'discovery' && tree.size > 0)) {
      const confirmMessage = phase === 'discovery'
        ? (t('scanMonitor.confirmCloseDiscovery') || 'Discovery is in progress. If you close now, all discovery progress will be lost. Do you want to continue?')
        : (t('scanMonitor.confirmCloseScanning') || 'Scan is in progress. If you close now, all scan progress will be lost. Do you want to continue?');

      if (!window.confirm(confirmMessage)) {
        return; // User cancelled - don't close
      }

      // User confirmed - cancel scan and delete record
      if (isScanning) {
        // Cancel the scan (async, don't wait)
        apiClient.cancelScan(scanId).catch(err => {
          console.warn('Failed to cancel scan on close:', err);
        });
      }

      // Delete scan record if it exists (async, don't wait)
      apiClient.deleteScan(scanId).catch(err => {
        console.warn('Failed to delete scan record on close:', err);
        // Non-critical
      });

      // Close SSE connection
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }

      // Refresh scans list
      if (onComplete) {
        onComplete();
      }
    }

    // Close modal
    onClose();
  };

  const toggleNode = (url: string) => {
    setExpandedNodes((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(url)) {
        newSet.delete(url);
      } else {
        newSet.add(url);
      }
      return newSet;
    });
  };

  const togglePageSelection = (url: string) => {
    setSelectedUrls((prev) => {
      const newSet = new Set(prev);
      const wasSelected = newSet.has(url);
      if (wasSelected) {
        newSet.delete(url);
      } else {
        newSet.add(url);
      }

      // Update tree node to keep in sync
      setTree((prevTree) => {
        const newTree = new globalThis.Map(prevTree);
        if (newTree.has(url)) {
          const node = newTree.get(url)!;
          node.selected = !wasSelected;
          newTree.set(url, node);
        }
        return newTree;
      });

      return newSet;
    });
  };

  const selectAllPages = () => {
    const newSelected = new Set<string>();
    setTree((prev) => {
      const newTree = new globalThis.Map(prev);
      for (const [url, node] of newTree.entries()) {
        node.selected = true;
        newSelected.add(url);
        newTree.set(url, node);
      }
      return newTree;
    });
    setSelectedUrls(newSelected);
  };

  const deselectAllPages = () => {
    setTree((prev) => {
      const newTree = new globalThis.Map(prev);
      for (const [url, node] of newTree.entries()) {
        node.selected = false;
        newTree.set(url, node);
      }
      return newTree;
    });
    setSelectedUrls(new Set());
  };

  const handleStartScanning = async () => {
    if (selectedUrls.size === 0) {
      setBanner({ tone: 'warning', message: t('scanMonitor.noPagesSelected') || 'Please select at least one page to scan.' });
      return;
    }
    if (auditMode === 'raawi-agent' && !raawiAgentEnabled) {
      setAuditMode('classic');
      setBanner({ tone: 'warning', message: raawiModeUnavailableMessage });
      return;
    }
    if (scanPipelineInvalid) {
      setBanner({
        tone: 'warning',
        message: t('scanMonitor.scanPipelineNeedLayer12') || 'Enable page structure or vision — at least one is required.',
      });
      return;
    }

    try {
      addDebugLog('info', `Starting scan of ${selectedUrls.size} selected pages`);
      setPhase('scanning');
      setIsScanning(true);
      setScanCompleted(false);
      setScanPaused(false);
      setCurrentStep(t('scanMonitor.crawling'));
      scanStartedAtRef.current = Date.now();
      setElapsedMs(0);

      // Create scan record in DB NOW (only when user clicks "Start Scanning")
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
      const token = localStorage.getItem('raawix_token');

      // First, create the scan record
      try {
        const initUrl =
          entityId && propertyId
            ? `${apiUrl}/api/entities/${entityId}/properties/${propertyId}/scans/init`
            : `${apiUrl}/api/scans/${scanId}/init`;
        const initResponse = await fetch(initUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            ...(entityId && propertyId ? { scanId } : {}),
            seedUrl,
            selectedUrls: Array.from(selectedUrls),
            maxPages: selectedUrls.size,
            maxDepth: maxDepth || 3,
            scanMode, // Pass scan mode to backend
            auditMode,
            authProfileId: canUseSavedAuthProfile && useSavedAuthProfile ? propertyId : undefined,
          }),
        });

        if (!initResponse.ok) {
          throw new Error(await readApiErrorMessage(initResponse, 'Failed to create scan record'));
        }
        addDebugLog('success', 'Scan record created in database');
      } catch (err) {
        addDebugLog('error', `Failed to create scan record: ${err instanceof Error ? err.message : 'Unknown error'}`);
        // Continue anyway - scan can still work
      }

      // Then, start the scan job
      const requestPayload = {
        scanId, // Pass the scanId so we can update the existing scan record
        seedUrl,
        selectedUrls: Array.from(selectedUrls),
        maxPages: selectedUrls.size,
        maxDepth: 3,
        auditMode,
        authProfileId: canUseSavedAuthProfile && useSavedAuthProfile ? propertyId : undefined,
        scanPipeline: isRaawiAgentMode
          ? {
              layer1: true,
              layer2: true,
              layer3: true,
              analysisAgent: true,
              screenshotMode: 'full' as const,
            }
          : pipelineFastMode
          ? { scanPreset: 'fast' }
          : {
              layer1: pipelineLayer1,
              layer2: pipelineLayer2,
              layer3: pipelineLayer3,
              analysisAgent: pipelineAnalysisAgent,
              ...(pipelineLayer2 ? { screenshotMode: pipelineScreenshotMode } : {}),
            },
      };

      const startUrl =
        entityId && propertyId
          ? `${apiUrl}/api/entities/${entityId}/properties/${propertyId}/scans/start`
          : `${apiUrl}/api/scans/start`;
      console.log(`[FRONTEND] Calling ${startUrl} with:`, requestPayload);
      addDebugLog('info', `Sending ${requestPayload.selectedUrls.length} selectedUrls to backend`);

      const response = await fetch(startUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(requestPayload),
      });

      if (!response.ok) {
        throw new Error(await readApiErrorMessage(response, `Failed to start scan: ${response.statusText}`));
      }

      const result = await response.json();
      addDebugLog('success', `Scan started: ${result.scanId}`);

      // The SSE connection will handle the rest
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      addDebugLog('error', `Failed to start scan: ${message}`);
      setBanner({ tone: 'error', message: message || t('scanMonitor.startScanError') || 'Failed to start scan. Please try again.' });
      setPhase('selection'); // Go back to selection phase
      setIsScanning(false);
    }
  };

  // Flatten tree to get all visible nodes in order (for numbering)
  const getAllVisibleNodes = (nodes: TreeNode[]): TreeNode[] => {
    const result: TreeNode[] = [];
    const traverse = (node: TreeNode) => {
      result.push(node);
      // Only include children if parent is expanded
      if (expandedNodes.has(node.url)) {
        node.children.forEach(traverse);
      }
    };
    nodes.forEach(traverse);
    return result;
  };

  // Create a map of page numbers for all visible nodes
  const getPageNumberMap = (): Map<string, number> => {
    const visibleNodes = getAllVisibleNodes(rootNodes);
    const numberMap = new Map<string, number>();
    visibleNodes.forEach((node, index) => {
      numberMap.set(node.url, index + 1);
    });
    return numberMap;
  };

  const renderTreeNode = (node: TreeNode, depth: number = 0, pageNumberMap?: Map<string, number>): JSX.Element => {
    const isExpanded = expandedNodes.has(node.url);
    const hasChildren = node.children.length > 0;
    const routePath = new URL(node.url).pathname || '/';

    return (
      <div key={node.url} className="select-none">
        <div
          className={`flex items-center gap-2 py-1 px-2 hover:bg-muted rounded ${node.url === currentPage ? 'bg-primary/15' : ''
            }`}
          style={{ paddingLeft: `${depth * 20 + 8}px` }}
          onClick={(e) => {
            // Only handle click if clicking on the row itself, not on interactive elements
            const target = e.target as HTMLElement;
            if (target.tagName === 'INPUT' || target.tagName === 'BUTTON' || target.closest('input') || target.closest('button')) {
              return; // Let the checkbox/button handle its own click
            }
            // If in selection phase, clicking the row toggles selection
            if (phase === 'selection') {
              togglePageSelection(node.url);
            }
          }}
        >
          {hasChildren && (
            <button
              onClick={() => toggleNode(node.url)}
              className="w-4 h-4 flex items-center justify-center text-muted-foreground hover:text-foreground"
            >
              {isExpanded ? '▼' : '▶'}
            </button>
          )}
          {!hasChildren && <div className="w-4" />}

          {/* Page number counter */}
          {pageNumberMap && pageNumberMap.has(node.url) && (
            <span className="text-xs font-semibold text-muted-foreground w-8 text-right flex-shrink-0">
              {pageNumberMap.get(node.url)}.
            </span>
          )}

          {/* Checkbox for selection phase */}
          {phase === 'selection' && (
            <input
              type="checkbox"
              checked={selectedUrls.has(node.url)}
              onChange={(e) => {
                e.stopPropagation(); // Prevent triggering parent click handlers
                // Don't preventDefault - let checkbox update naturally
                togglePageSelection(node.url);
              }}
              onClick={(e) => {
                e.stopPropagation(); // Stop propagation to prevent parent handler
              }}
              onMouseDown={(e) => {
                e.stopPropagation(); // Also stop on mousedown
              }}
              className="w-4 h-4 text-primary border-border rounded focus:ring-primary cursor-pointer relative z-10 flex-shrink-0"
              style={{ pointerEvents: 'auto', zIndex: 10 }}
            />
          )}

          {/* Status icon (only show when not in selection phase) */}
          {phase !== 'selection' && (
            <>
              {node.status === 'scanned' && <CheckCircle2 className="w-4 h-4 text-green-500" />}
              {node.status === 'in_progress' && <Loader2 className="w-4 h-4 text-primary animate-spin" />}
              {node.status === 'failed' && <XCircle className="w-4 h-4 text-red-500" />}
              {node.status === 'not_scanned' && <XCircle className="w-4 h-4 text-muted-foreground" />}
            </>
          )}

          {/* Route path */}
          <span className="text-sm font-mono flex-1 truncate" title={node.url}>
            {routePath}
          </span>
          {/* Discovery source badge */}
          {node.discoverySource && node.discoverySource !== 'crawl' && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-200 ring-1 ring-sky-500/20 ml-2">
              {node.discoverySource === 'seed' ? 'Seed' :
                node.discoverySource === 'sitemap' ? 'Sitemap' :
                  node.discoverySource === 'post_login_seed' ? 'Post-Login' : 'Unknown'}
            </span>
          )}

          {/* Layer icons */}
          <div className="flex items-center gap-1">
            <div
              className={`w-3 h-3 rounded ${node.layers.L1 === 'done'
                ? 'bg-green-500'
                : node.layers.L1 === 'running'
                  ? 'bg-blue-500 animate-pulse'
                  : node.layers.L1 === 'failed'
                    ? 'bg-red-500'
                    : 'bg-muted'
                }`}
              title="L1: DOM"
            />
            <div
              className={`w-3 h-3 rounded ${node.layers.L2 === 'done'
                ? 'bg-green-500'
                : node.layers.L2 === 'running'
                  ? 'bg-blue-500 animate-pulse'
                  : node.layers.L2 === 'failed'
                    ? 'bg-red-500'
                    : 'bg-muted'
                }`}
              title="L2: Vision"
            />
            <div
              className={`w-3 h-3 rounded ${node.layers.L3 === 'done'
                ? 'bg-green-500'
                : node.layers.L3 === 'running'
                  ? 'bg-blue-500 animate-pulse'
                  : node.layers.L3 === 'failed'
                    ? 'bg-red-500'
                    : 'bg-muted'
                }`}
              title="L3: Assistive Map"
            />
          </div>
        </div>

        {isExpanded && hasChildren && (
          <div>
            {node.children.map((child) => renderTreeNode(child, depth + 1, pageNumberMap))}
          </div>
        )}
      </div>
    );
  };

  // Build root nodes - show ALL nodes (flat list for now to ensure all pages are visible)
  // TODO: Fix parent-child linking to show proper hierarchy
  // For now, show all nodes as root nodes so users can see and select all discovered pages
  const rootNodes = Array.from(tree.values());

  // Sort root nodes by depth (0 first) and then by URL
  rootNodes.sort((a, b) => {
    const depthA = a.depth ?? 0;
    const depthB = b.depth ?? 0;
    if (depthA !== depthB) {
      return depthA - depthB;
    }
    return a.url.localeCompare(b.url);
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm">
      <div className="sr-only" aria-live="polite" role="status">
        {liveStatus}
      </div>
      <div
        className={`bg-card text-card-foreground rounded-lg border border-border shadow-md w-[95vw] max-w-[1200px] h-[90vh] flex flex-col ${isRTL ? 'text-right' : 'text-left'
          }`}
        dir={isRTL ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-monitor-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-3">
            {(isScanning || phase === 'discovery') && <Loader2 className="w-5 h-5 text-primary animate-spin" />}
            <h2 id="scan-monitor-title" className="text-xl font-semibold text-foreground">
              {phase === 'discovery' && (t('scanMonitor.discovering') || 'Discovering Pages...')}
              {phase === 'selection' && (t('scanMonitor.selectPages') || 'Select Pages to Scan')}
              {phase === 'scanning' && (t('scanMonitor.title') || 'Scanning in progress')}
            </h2>
            <span className="text-sm text-muted-foreground">
              {new URL(seedUrl).hostname} • {elapsedLabel} • {stats.pagesDiscovered} {t('scanMonitor.pagesDiscovered')}
              {phase === 'selection' && (() => {
                const visibleNodes = getAllVisibleNodes(rootNodes);
                const totalVisible = visibleNodes.length;
                return totalVisible !== stats.pagesDiscovered
                  ? ` (${totalVisible} total visible)`
                  : '';
              })()}
              {phase === 'scanning' && ` • ${stats.pagesScanned} ${t('scanMonitor.pagesScanned')}`}
              {phase === 'selection' && ` • ${selectedUrls.size} ${t('scanMonitor.selected') || 'selected'}`}
            </span>
            {/* Connection + view toggles */}
            <div className="flex items-center gap-2">
              <div
                className={`w-2 h-2 rounded-full ${connectionStatus === 'connected'
                  ? 'bg-green-500'
                  : connectionStatus === 'connecting'
                    ? 'bg-yellow-500 animate-pulse'
                    : 'bg-red-500'
                  }`}
                title={connectionStatus}
              />

              {phase !== 'selection' && (
                <button
                  onClick={() => setShowDetails((v) => !v)}
                  className="text-xs px-2 py-1 bg-muted hover:bg-muted/80 rounded text-foreground"
                >
                  {showDetails ? (t('scanMonitor.hideDetails') || 'Hide details') : (t('scanMonitor.showDetails') || 'Show details')}
                </button>
              )}

              <button
                onClick={() => setShowDebug((v) => !v)}
                className="text-xs px-2 py-1 bg-muted hover:bg-muted/80 rounded text-foreground"
              >
                {t('scanMonitor.technicalLogs') || 'Technical logs'}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isScanning && (
              <button
                onClick={handleStopScan}
                className="px-3 py-1.5 text-sm bg-destructive text-destructive-foreground rounded hover:bg-destructive/90 flex items-center gap-2"
                aria-label={t('scanMonitor.stopScan') || 'Stop Scan'}
              >
                <XCircle className="w-4 h-4" />
                {t('scanMonitor.stopScan') || 'Stop Scan'}
              </button>
            )}
            <button
              onClick={handleClose}
              className="p-2 hover:bg-muted rounded"
              aria-label={t('common.close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Banner (client-friendly status/errors) */}
        {banner && (
          <div
            className={`px-4 py-3 border-b text-sm flex items-center justify-between ${banner.tone === 'success'
              ? 'bg-status-success-bg border-status-success-border text-status-success-fg'
              : banner.tone === 'warning'
                ? 'bg-status-warning-bg border-status-warning-border text-status-warning-fg'
                : banner.tone === 'error'
                  ? 'bg-status-danger-bg border-status-danger-border text-status-danger-fg'
                  : 'bg-status-info-bg border-status-info-border text-status-info-fg'
              }`}
          >
            <div className="min-w-0">
              <span className="font-medium">{banner.message}</span>
            </div>
            <button
              onClick={() => setBanner(null)}
              className="ml-3 text-xs px-2 py-1 rounded bg-muted/80 hover:bg-muted"
            >
              {t('common.close') || 'Close'}
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 flex overflow-hidden">
          {(() => {
            const effectiveShowDetails = showDetails || phase === 'selection';

            if (!effectiveShowDetails) {
              return (
                <div className="flex-1 overflow-y-auto p-6">
                  <div className="max-w-[900px] mx-auto space-y-6">
                    <div>
                      <div className="text-lg font-semibold text-foreground">
                        {isRaawiAgentMode
                          ? (t('scanMonitor.raawiScanTitle') || 'Raawi agent scan in progress')
                          : (t('scanMonitor.summaryTitle') || 'Scan progress')}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {isRaawiAgentMode
                          ? (t('scanMonitor.raawiScanSubtitle') ||
                            'Raawi is combining page structure, visual review, assistive mapping, and keyboard interaction trace.')
                          : (t('scanMonitor.summarySubtitle') || 'We’ll update this in real time as pages are processed.')}
                      </div>
                    </div>

                    {/* Primary metrics */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div className="p-4 rounded-lg border border-border bg-card">
                        <div className="text-xs text-muted-foreground">{t('scanMonitor.pagesDiscovered')}</div>
                        <div className="text-2xl font-semibold text-foreground">{stats.pagesDiscovered}</div>
                      </div>
                      <div className="p-4 rounded-lg border border-border bg-card">
                        <div className="text-xs text-muted-foreground">{t('scanMonitor.pagesScanned')}</div>
                        <div className="text-2xl font-semibold text-foreground">{stats.pagesScanned}</div>
                      </div>
                      <div className="p-4 rounded-lg border border-border bg-card">
                        <div className="text-xs text-muted-foreground">{t('scanMonitor.fails')}</div>
                        <div className="text-2xl font-semibold text-red-400">{stats.fails}</div>
                      </div>
                      <div className="p-4 rounded-lg border border-border bg-card">
                        <div className="text-xs text-muted-foreground">{t('scanMonitor.needsReview')}</div>
                        <div className="text-2xl font-semibold text-amber-300">{stats.needsReview}</div>
                      </div>
                    </div>

                    {/* Activity */}
                    <div className="p-4 rounded-lg border border-border bg-card space-y-2">
                      <div className="text-sm text-foreground">
                        <span className="font-medium">Time:</span>{' '}
                        <span className="font-mono text-xs text-foreground">{elapsedLabel}</span>
                      </div>
                      <div className="text-sm text-foreground">
                        <span className="font-medium">{t('scanMonitor.currentPage') || 'Current Page'}: </span>
                        <span className="font-mono text-xs text-foreground">{currentPage ? friendlyUrlPath(currentPage) : '-'}</span>
                      </div>
                      <div className="text-sm text-foreground">
                        <span className="font-medium">{t('scanMonitor.activityLabel') || 'Activity'}: </span>
                        <span className="text-foreground">{currentActivity || '-'}</span>
                      </div>
                      {estimatedRemainingLabel && (
                        <div className="text-sm text-foreground">
                          <span className="font-medium">{t('scanMonitor.estimatedRemaining') || 'Estimated remaining'}: </span>
                          <span className="text-foreground">{estimatedRemainingLabel}</span>
                        </div>
                      )}
                    </div>

                    {scanPaused && manualCheckpoint && (
                      <div className="p-4 rounded-lg border border-amber-400/30 bg-amber-500/10 space-y-2">
                        <div className="text-sm font-semibold text-foreground">
                          {t('scanMonitor.manualCheckpointTitle') || 'Manual checkpoint required'}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {manualCheckpoint.message}
                        </div>
                        <div className="text-xs text-foreground">
                          <span className="font-medium">{t('scanMonitor.currentPage') || 'Current Page'}:</span>{' '}
                          <span className="font-mono">{friendlyUrlPath(manualCheckpoint.pageUrl)}</span>
                        </div>
                        {(manualCheckpoint.formPurpose || manualCheckpoint.otpLikeFields || manualCheckpoint.checkpointHeading) && (
                          <div className="text-xs text-muted-foreground">
                            {manualCheckpoint.formPurpose ? `Form: ${manualCheckpoint.formPurpose}` : null}
                            {manualCheckpoint.formPurpose && manualCheckpoint.otpLikeFields ? ' • ' : null}
                            {manualCheckpoint.otpLikeFields ? `${manualCheckpoint.otpLikeFields} OTP-like field(s)` : null}
                            {(manualCheckpoint.formPurpose || manualCheckpoint.otpLikeFields) && manualCheckpoint.checkpointHeading ? ' • ' : null}
                            {manualCheckpoint.checkpointHeading ? manualCheckpoint.checkpointHeading : null}
                          </div>
                        )}
                        <div className="text-xs text-muted-foreground">
                          {(t('scanMonitor.manualCheckpointNextStep') as string) ||
                            'Enter the verification code to continue this live scan session.'}
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            value={verificationCode}
                            onChange={(e) => setVerificationCode(e.target.value)}
                            placeholder={(t('scanMonitor.manualCheckpointCodePlaceholder') as string) || 'Enter verification code'}
                            className="w-full sm:w-72 rounded border border-border bg-background px-3 py-2 text-sm text-foreground"
                            disabled={isResumingCheckpoint}
                          />
                          <button
                            onClick={handleResumeCheckpoint}
                            disabled={isResumingCheckpoint || !verificationCode.trim()}
                            className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {isResumingCheckpoint
                              ? ((t('scanMonitor.manualCheckpointResuming') as string) || 'Resuming...')
                              : ((t('scanMonitor.manualCheckpointResume') as string) || 'Resume scan')}
                          </button>
                        </div>
                      </div>
                    )}

                    {phase === 'scanning' && isScanning && (
                      <div className="p-4 rounded-lg border border-border bg-card space-y-3">
                        <div>
                          <div className="text-sm font-semibold text-foreground">
                            {t('scanMonitor.pagePreviewTitle') || 'Live page preview'}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {t('scanMonitor.pagePreviewSubtitle') ||
                              'Full-page capture from the scanner (updates as each page is processed).'}
                          </div>
                        </div>
                        <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-5">
                          <div className="order-2 md:order-1 min-w-0 flex-1 space-y-2">
                            {currentPage && (
                              <div className="text-xs font-mono text-foreground break-all">
                                {friendlyUrlPath(currentPage)}
                              </div>
                            )}
                            {(activeScanPageTitle || activeScanPageNumber != null) && (
                              <div className="text-sm text-foreground">
                                {activeScanPageTitle ? (
                                  <div
                                    className="font-semibold leading-snug line-clamp-3"
                                    title={activeScanPageTitle}
                                  >
                                    {activeScanPageTitle}
                                  </div>
                                ) : (
                                  <div className="text-xs text-muted-foreground">
                                    {t('scanMonitor.pagePreviewTitlePending') || 'Getting page title…'}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="order-1 md:order-2 w-full md:w-[min(42%,280px)] shrink-0 self-center md:self-start rounded-md border border-border bg-muted/30 overflow-hidden flex items-center justify-center min-h-[130px] max-h-[min(40vh,320px)]">
                            {pagePreviewObjectUrl ? (
                              <img
                                src={pagePreviewObjectUrl}
                                alt=""
                                className="w-full h-full max-h-[min(40vh,320px)] object-contain object-top bg-background"
                              />
                            ) : !pipelineLayer2 ? (
                              <div className="text-sm text-muted-foreground p-4 text-center">
                                {pipelineFastMode
                                  ? t('scanMonitor.pagePreviewFastMode')
                                  : t('scanMonitor.pagePreviewNoLayer2')}
                              </div>
                            ) : activeScanPageNumber != null ? (
                              <div className="text-sm text-muted-foreground p-4 text-center">
                                {t('scanMonitor.pagePreviewWaiting') || 'Waiting for screenshot…'}
                              </div>
                            ) : (
                              <div className="text-sm text-muted-foreground p-4 text-center">
                                {t('scanMonitor.pagePreviewUnavailable') ||
                                  'Preview will appear shortly after the page loads.'}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Raawi agent / interaction trace */}
                    <div className="p-4 rounded-lg border border-border bg-card space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-foreground">
                            {isRaawiAgentMode
                              ? (t('scanMonitor.raawiTraceTitle') || 'Raawi interaction trace')
                              : (t('scanMonitor.simulationTitle') || 'Accessibility simulation (keyboard user)')}
                          </div>
                          <div className="text-sm text-muted-foreground mt-1">
                            {simulation.status === 'running'
                              ? (t('scanMonitor.simulationStatusRunning') || 'Running')
                              : simulation.pagesDone > 0 || simulation.status === 'done'
                                ? (t('scanMonitor.simulationStatusDone') || 'Completed')
                                : (t('scanMonitor.simulationStatusNotStarted') || 'Not started yet')}
                          </div>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {simulation.pagesDone}/{Math.max(simulation.pagesStarted, simulation.pagesDone)} pages
                        </div>
                      </div>

                      {simulation.lastStep && simulation.lastStep.maxSteps > 0 && (
                        <div className="text-sm text-foreground">
                          <span className="font-medium">{t('scanMonitor.simulationNow') || 'Now'}:</span>{' '}
                          <span className="font-mono text-xs">{simulation.lastStep.pagePath}</span>{' '}
                          <span className="text-muted-foreground">
                            (step {simulation.lastStep.stepIndex}/{simulation.lastStep.maxSteps})
                          </span>
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-3 rounded border bg-muted/50">
                          <div className="text-[11px] text-muted-foreground">{t('scanMonitor.simulationPagesTested') || 'Pages tested'}</div>
                          <div className="text-lg font-semibold text-foreground">{simulation.pagesDone}</div>
                        </div>
                        <div className="p-3 rounded border bg-muted/50">
                          <div className="text-[11px] text-muted-foreground">{t('scanMonitor.simulationPotentialIssues') || 'Potential issues'}</div>
                          <div className="text-lg font-semibold text-foreground">{simulation.issues}</div>
                        </div>
                        <div className="p-3 rounded border bg-muted/50">
                          <div className="text-[11px] text-muted-foreground">{t('scanMonitor.simulationAnalyst') || 'Analyst'}</div>
                          <div className="text-lg font-semibold text-foreground">
                            {simulation.analyst?.status === 'running'
                              ? (t('scanMonitor.simulationAnalystRunning') || 'Running')
                              : simulation.analyst?.status === 'done'
                                ? (t('scanMonitor.simulationAnalystDone') || 'Done')
                                : '—'}
                          </div>
                        </div>
                      </div>

                      {simulation.analyst && simulation.analyst.status !== 'not_started' && (
                        <div className="text-sm text-foreground">
                          <span className="font-medium">{t('scanMonitor.simulationAnalyst') || 'Analyst'}:</span>{' '}
                          {simulation.analyst.pagesAnalyzed}/{simulation.analyst.pagesPlanned} pages • {simulation.analyst.findingsAdded} findings
                        </div>
                      )}
                    </div>

                    {/* Completion CTA */}
                    {(scanCompleted || scanPaused || phase === 'scanning') && (
                      <div className="flex items-center gap-2">
                        {(scanCompleted || scanPaused) && (
                          <button
                            onClick={() => {
                              if (onComplete) onComplete();
                              onClose();
                              navigate(`/scans/${scanId}`);
                            }}
                            className="px-4 py-2 rounded bg-primary text-primary-foreground hover:bg-primary/90"
                          >
                            {t('scanMonitor.viewReport') || 'View report'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <>
                {/* Left: Tree (60%) */}
                <div className="flex-1 border-r border-border overflow-y-auto p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold text-foreground">{t('scanMonitor.websiteTree')}</h3>
              {phase === 'selection' && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={selectAllPages}
                    className="text-xs px-2 py-1 bg-primary/20 hover:bg-primary/30 text-foreground rounded"
                  >
                    {t('scanMonitor.selectAll') || 'Select All'}
                  </button>
                  <button
                    onClick={deselectAllPages}
                    className="text-xs px-2 py-1 bg-muted hover:bg-muted/80 text-foreground rounded"
                  >
                    {t('scanMonitor.deselectAll') || 'Deselect All'}
                  </button>
                </div>
              )}
            </div>
            {rootNodes.length === 0 ? (
              <div className="text-muted-foreground text-center py-8">
                {phase === 'discovery' && (t('scanMonitor.discoveringPages') || 'Discovering pages...')}
                {phase !== 'discovery' && t('scanMonitor.noPagesDiscovered')}
                {connectionStatus === 'error' && (
                  <div className="mt-2 text-red-400 text-sm">
                    Connection error - check debug panel
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                {(() => {
                  const pageNumberMap = getPageNumberMap();
                  return rootNodes.map((node) => renderTreeNode(node, 0, pageNumberMap));
                })()}
              </div>
            )}
                </div>

                {/* Right: Status (40%) */}
                <div className="w-[40%] p-4 overflow-y-auto">
            {phase === 'selection' ? (
              <>
                <h3 className="font-semibold mb-4 text-foreground">
                  {t('scanMonitor.selectPages') || 'Select Pages to Scan'}
                </h3>
                <div className="mb-4 p-4 bg-sky-500/10 border border-sky-500/25 rounded-lg">
                  <p className="text-sm text-foreground mb-2">
                    {t('scanMonitor.selectionInstructions') ||
                      'Select the pages you want to scan. Click "Start Scanning" when ready.'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-semibold">{selectedUrls.size}</span> of{' '}
                    <span className="font-semibold">{stats.pagesDiscovered}</span> pages selected
                  </p>
                </div>
                <div
                  className={`mb-4 p-4 rounded-lg border space-y-3 ${scanPipelineInvalid ? 'border-amber-500/40 bg-amber-500/5' : 'border-border bg-muted/20'}`}
                  dir={isRTL ? 'rtl' : 'ltr'}
                >
                  <h4 className="text-sm font-semibold text-foreground">
                    {t('scanMonitor.scanPipelineTitle') || 'Scan options'}
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {t('scanMonitor.scanPipelineIntro') ||
                      'Turn off layers you do not need to speed up large scans.'}
                  </p>
                  <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t('scanMonitor.auditModeTitle') || 'Audit mode'}
                    </div>
                    <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                      <input
                        type="radio"
                        name={`audit-mode-${scanId}`}
                        className="mt-1"
                        checked={auditMode === 'classic'}
                        onChange={() => setAuditMode('classic')}
                      />
                      <span>
                        <span className="font-medium">
                          {t('scanMonitor.auditModeClassicLabel') || 'Classic audit'}
                        </span>
                        <span className="block text-xs text-muted-foreground font-normal">
                          {t('scanMonitor.auditModeClassicHint') ||
                            'Current layered scan: page structure, vision, assistive map, and optional interaction trace.'}
                        </span>
                      </span>
                    </label>
                    <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                      <input
                        type="radio"
                        name={`audit-mode-${scanId}`}
                        className="mt-1"
                        checked={auditMode === 'raawi-agent'}
                        disabled={!raawiAgentEnabled}
                        onChange={() => {
                          setAuditMode('raawi-agent');
                          setPipelineFastMode(false);
                          setPipelineLayer1(true);
                          setPipelineLayer2(true);
                          setPipelineLayer3(true);
                          setPipelineAnalysisAgent(true);
                          setPipelineScreenshotMode('full');
                        }}
                      />
                      <span>
                        <span className="font-medium">
                          {t('scanMonitor.auditModeRaawiAgentLabel') || 'Raawi agent'}
                        </span>
                        <span className="block text-xs text-muted-foreground font-normal">
                          {raawiAgentEnabled
                            ? (t('scanMonitor.auditModeRaawiAgentHint') ||
                              'Runs the full layered scan and marks the report for the Raawi agent methodology.')
                            : raawiModeUnavailableMessage}
                        </span>
                      </span>
                    </label>
                    {!raawiAgentEnabled && (
                      <div className="rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-xs text-status-warning-fg">
                        {raawiModeUnavailableMessage}
                      </div>
                    )}
                  </div>
                  <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Authentication
                    </div>
                    {authProfileLoading ? (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Checking saved login profile...</span>
                      </div>
                    ) : authProfileError ? (
                      <div className="rounded border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
                        Could not load the saved login profile. The scan can still run unauthenticated.
                      </div>
                    ) : authProfile ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex rounded px-2 py-1 text-xs font-medium ring-1 ${
                            canUseSavedAuthProfile
                              ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/20'
                              : authProfile.isActive
                                ? 'bg-amber-500/15 text-amber-700 ring-amber-500/20'
                                : 'bg-muted text-muted-foreground ring-border'
                          }`}>
                            {authCoveragePreviewLabel}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            Type: {authProfile.authType}
                          </span>
                          {authProfile.lastTestResult ? (
                            <span className="text-xs text-muted-foreground">
                              Last test: {authProfile.lastTestResult}
                            </span>
                          ) : null}
                        </div>
                        {authProfile.loginUrl ? (
                          <div className="text-xs text-muted-foreground break-all">
                            Login URL: {authProfile.loginUrl}
                          </div>
                        ) : null}
                        {typeof authProfile.postLoginSeedPaths?.length === 'number' && authProfile.postLoginSeedPaths.length > 0 ? (
                          <div className="text-xs text-muted-foreground">
                            Post-login seed paths: {authProfile.postLoginSeedPaths.length}
                          </div>
                        ) : null}
                        <div className="grid grid-cols-1 gap-2 text-xs text-muted-foreground md:grid-cols-2">
                          <div>
                            Username secret: {authProfile.usernameSecretSource || 'missing'}
                            {authProfile.usernameEnvVarName ? ` (${authProfile.usernameEnvVarName})` : ''}
                            {authProfile.usernameSecretSource === 'env'
                              ? authProfile.usernameEnvVarPresent
                                ? ' [present]'
                                : ' [missing]'
                              : ''}
                          </div>
                          <div>
                            Password secret: {authProfile.passwordSecretSource || 'missing'}
                            {authProfile.passwordEnvVarName ? ` (${authProfile.passwordEnvVarName})` : ''}
                            {authProfile.passwordSecretSource === 'env'
                              ? authProfile.passwordEnvVarPresent
                                ? ' [present]'
                                : ' [missing]'
                              : ''}
                          </div>
                        </div>
                        {authProfile.secretHealth === 'missing_env' ? (
                          <div className="rounded border border-status-warning-border bg-status-warning-bg p-2 text-xs text-status-warning-fg">
                            One or more referenced env secrets are missing on the server. Authenticated scanning is disabled until they are added.
                          </div>
                        ) : null}
                        {authProfile.lastTestError ? (
                          <div className="text-xs text-status-warning-fg">
                            Last test error: {authProfile.lastTestError}
                          </div>
                        ) : null}
                        <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            className="mt-0.5 rounded border-border"
                            checked={useSavedAuthProfile}
                            disabled={!canUseSavedAuthProfile}
                            onChange={(e) => setUseSavedAuthProfile(e.target.checked)}
                          />
                          <span>
                            <span className="font-medium">Use saved login profile for this scan</span>
                            <span className="block text-xs text-muted-foreground font-normal">
                              {canUseSavedAuthProfile
                                ? 'The scanner will sign in before crawling and the report will mark this run as authenticated.'
                                : authProfile.secretHealth === 'missing_env'
                                  ? 'This profile uses env-backed secrets, but one or more referenced env vars are missing on the server.'
                                : authProfile.authType !== 'scripted_login'
                                  ? 'This saved auth profile exists, but only scripted login profiles are automated right now.'
                                  : 'This saved auth profile is inactive, so this run will stay unauthenticated.'}
                            </span>
                          </span>
                        </label>
                        {isRaawiAgentMode && canUseSavedAuthProfile && useSavedAuthProfile ? (
                          <div className="rounded border border-sky-500/25 bg-sky-500/5 p-2 text-xs text-muted-foreground">
                            If the signed-in flow reaches a verification code step, Raawi can pause and ask for the code before continuing.
                          </div>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setShowAuthProfileEditor((prev) => {
                                const next = !prev;
                                if (!next) {
                                  setAuthProfileDetection(null);
                                  setShowAuthProfileAdvanced(false);
                                }
                                return next;
                              })
                            }
                            className="rounded border border-input px-3 py-1.5 text-xs hover:bg-muted"
                          >
                            {showAuthProfileEditor ? 'Close login profile' : 'Edit login profile'}
                          </button>
                          <button
                            type="button"
                            onClick={handleTestAuthProfile}
                            disabled={authProfileTesting || !authProfile.isActive || authProfile.authType !== 'scripted_login'}
                            className="rounded border border-input px-3 py-1.5 text-xs hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {authProfileTesting ? 'Testing...' : 'Test login'}
                          </button>
                          <button
                            type="button"
                            onClick={handleDeleteAuthProfile}
                            className="rounded border border-red-500/30 px-3 py-1.5 text-xs text-red-700 hover:bg-red-500/5"
                          >
                            Remove profile
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="rounded border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
                          No saved login profile was found for this property. This scan will run unauthenticated.
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setShowAuthProfileEditor((prev) => {
                              const next = !prev;
                              if (!next) {
                                setAuthProfileDetection(null);
                                setShowAuthProfileAdvanced(false);
                              }
                              return next;
                            })
                          }
                          className="rounded border border-input px-3 py-1.5 text-xs hover:bg-muted"
                        >
                          {showAuthProfileEditor ? 'Close login profile' : 'Create login profile'}
                        </button>
                      </div>
                    )}
                    {showAuthProfileEditor && propertyId ? (
                      <div className="rounded-md border border-border bg-background/70 p-3 space-y-3">
                        <div className="text-sm font-semibold text-foreground">
                          {authProfile ? 'Edit saved login profile' : 'Create login profile'}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Start with the login URL, username, and password. The system can auto-detect the
                          technical selectors, then you can open advanced settings only if something needs manual correction.
                        </p>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <label className="flex items-center gap-2 rounded border border-border px-3 py-2 text-sm">
                            <input
                              type="checkbox"
                              checked={authProfileEditor.isActive}
                              onChange={(e) =>
                                setAuthProfileEditor((prev) => ({ ...prev, isActive: e.target.checked }))
                              }
                            />
                            <span>Profile is active for future scans</span>
                          </label>
                          <div className="rounded border border-sky-500/20 bg-sky-500/5 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
                            The profile will be saved as scripted login. Raawi can pause later if the authenticated flow reaches a verification code step.
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground">Login URL</label>
                            <input
                              value={authProfileEditor.loginUrl}
                              onChange={(e) =>
                                setAuthProfileEditor((prev) => ({ ...prev, loginUrl: e.target.value }))
                              }
                              className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                              placeholder="https://example.com/login"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground">Username</label>
                            <input
                              value={authProfileEditor.usernameValue}
                              onChange={(e) =>
                                setAuthProfileEditor((prev) => ({ ...prev, usernameValue: e.target.value }))
                              }
                              className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                              placeholder="user@example.com"
                            />
                            <div className="mt-1 text-xs text-muted-foreground">
                              Leave blank only if you are using a saved or env-backed secret.
                            </div>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground">Password</label>
                            <input
                              type="password"
                              value={authProfileEditor.passwordValue}
                              onChange={(e) =>
                                setAuthProfileEditor((prev) => ({ ...prev, passwordValue: e.target.value }))
                              }
                              className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                              placeholder="Enter password"
                            />
                            <div className="mt-1 text-xs text-muted-foreground">
                              Leave blank only if you are keeping an existing saved/env secret.
                            </div>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground">Auth type</label>
                            <select
                              value={authProfileEditor.authType}
                              onChange={(e) =>
                                setAuthProfileEditor((prev) => ({
                                  ...prev,
                                  authType: e.target.value as AuthProfileEditorState['authType'],
                                }))
                              }
                              className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                            >
                              <option value="scripted_login">Scripted login</option>
                              <option value="none">None</option>
                              <option value="cookie">Cookie</option>
                            </select>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleDetectAuthProfile()}
                            disabled={
                              authProfileDetecting ||
                              authProfileSaving ||
                              authProfileEditor.authType !== 'scripted_login' ||
                              !authProfileEditor.loginUrl.trim() ||
                              !(authProfileEditor.usernameValue.trim() || authProfile?.hasUsernameValue)
                            }
                            className="rounded border border-input px-4 py-2 text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {authProfileDetecting ? 'Detecting...' : 'Detect login flow'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowAuthProfileAdvanced((prev) => !prev)}
                            className="rounded border border-input px-4 py-2 text-sm hover:bg-muted"
                          >
                            {showAuthProfileAdvanced ? 'Hide advanced settings' : 'Show advanced settings'}
                          </button>
                        </div>
                        {authProfileDetection ? (
                          <div className="rounded-md border border-border bg-muted/20 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <div className="text-sm font-semibold">Detected login flow</div>
                                <div className="text-xs text-muted-foreground">
                                  Confidence: {authProfileDetection.detected.confidence}
                                </div>
                              </div>
                              <div
                                className={`rounded-full px-2 py-1 text-xs font-medium ${
                                  authProfileDetection.success
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {authProfileDetection.loginSucceeded
                                  ? 'Login confirmed'
                                  : authProfileDetection.verificationCheckpointDetected
                                    ? 'Verification checkpoint reached'
                                    : 'Review needed'}
                              </div>
                            </div>
                            <div className="mt-3 grid gap-3 md:grid-cols-2">
                              <div className="rounded border border-border bg-background px-3 py-2 text-xs">
                                <div className="font-medium text-foreground">Detected username field</div>
                                <div className="mt-1 text-muted-foreground">
                                  {authProfileDetection.detected.usernameSelector || 'Not detected'}
                                </div>
                              </div>
                              <div className="rounded border border-border bg-background px-3 py-2 text-xs">
                                <div className="font-medium text-foreground">Detected submit action</div>
                                <div className="mt-1 text-muted-foreground">
                                  {authProfileDetection.detected.submitSelector || 'Not detected'}
                                </div>
                              </div>
                              <div className="rounded border border-border bg-background px-3 py-2 text-xs">
                                <div className="font-medium text-foreground">Detected password field</div>
                                <div className="mt-1 text-muted-foreground">
                                  {authProfileDetection.detected.passwordSelector || 'Not detected'}
                                </div>
                              </div>
                              <div className="rounded border border-border bg-background px-3 py-2 text-xs">
                                <div className="font-medium text-foreground">Detected success signal</div>
                                <div className="mt-1 text-muted-foreground">
                                  {authProfileDetection.detected.successUrlPrefix ||
                                    authProfileDetection.detected.successSelector ||
                                    'Fallback heuristics only'}
                                </div>
                              </div>
                            </div>
                            {authProfileDetection.detected.notes.length > 0 ? (
                              <div className="mt-3 space-y-1">
                                {authProfileDetection.detected.notes.map((note) => (
                                  <div key={note} className="text-xs text-muted-foreground">
                                    - {note}
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        {showAuthProfileAdvanced ? (
                          <>
                            <div className="rounded-md border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                              Advanced settings are only needed if auto-detect misses something or you want to use env-backed secrets instead of typing credentials here.
                            </div>
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">Success URL prefix</label>
                                <input
                                  value={authProfileEditor.successUrlPrefix}
                                  onChange={(e) =>
                                    setAuthProfileEditor((prev) => ({ ...prev, successUrlPrefix: e.target.value }))
                                  }
                                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                                  placeholder="https://example.com/app"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">Success selector</label>
                                <input
                                  value={authProfileEditor.successSelector}
                                  onChange={(e) =>
                                    setAuthProfileEditor((prev) => ({ ...prev, successSelector: e.target.value }))
                                  }
                                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                                  placeholder="[data-testid='dashboard']"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">Submit selector</label>
                                <input
                                  value={authProfileEditor.submitSelector}
                                  onChange={(e) =>
                                    setAuthProfileEditor((prev) => ({ ...prev, submitSelector: e.target.value }))
                                  }
                                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                                  placeholder="button[type='submit']"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">Username selector</label>
                                <input
                                  value={authProfileEditor.usernameSelector}
                                  onChange={(e) =>
                                    setAuthProfileEditor((prev) => ({ ...prev, usernameSelector: e.target.value }))
                                  }
                                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                                  placeholder="input[name='email']"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">Password selector</label>
                                <input
                                  value={authProfileEditor.passwordSelector}
                                  onChange={(e) =>
                                    setAuthProfileEditor((prev) => ({ ...prev, passwordSelector: e.target.value }))
                                  }
                                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                                  placeholder="input[name='password']"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">Username env var</label>
                                <input
                                  value={authProfileEditor.usernameEnvVarName}
                                  onChange={(e) =>
                                    setAuthProfileEditor((prev) => ({ ...prev, usernameEnvVarName: e.target.value }))
                                  }
                                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                                  placeholder="SCAN_LOGIN_USERNAME"
                                />
                                <div className="mt-1 text-xs text-muted-foreground">
                                  Current source:{' '}
                                  {authProfile?.usernameSecretSource === 'env'
                                    ? `env (${authProfile.usernameEnvVarName || 'unnamed'})`
                                    : authProfile?.usernameSecretSource === 'stored'
                                      ? 'stored'
                                      : 'missing'}
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground">
                                  Server status:{' '}
                                  {authProfile?.usernameSecretSource === 'env'
                                    ? authProfile.usernameEnvVarPresent
                                      ? 'present'
                                      : 'missing'
                                    : 'set to use env on next save'}
                                </div>
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">Password env var</label>
                                <input
                                  value={authProfileEditor.passwordEnvVarName}
                                  onChange={(e) =>
                                    setAuthProfileEditor((prev) => ({ ...prev, passwordEnvVarName: e.target.value }))
                                  }
                                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                                  placeholder="SCAN_LOGIN_PASSWORD"
                                />
                                <div className="mt-1 text-xs text-muted-foreground">
                                  Current source:{' '}
                                  {authProfile?.passwordSecretSource === 'env'
                                    ? `env (${authProfile.passwordEnvVarName || 'unnamed'})`
                                    : authProfile?.passwordSecretSource === 'stored'
                                      ? 'stored'
                                      : 'missing'}
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground">
                                  Server status:{' '}
                                  {authProfile?.passwordSecretSource === 'env'
                                    ? authProfile.passwordEnvVarPresent
                                      ? 'present'
                                      : 'missing'
                                    : 'set to use env on next save'}
                                </div>
                              </div>
                              <div className="md:col-span-2">
                                <label className="mb-1 block text-xs font-medium text-foreground">
                                  Post-login seed paths
                                </label>
                                <textarea
                                  value={authProfileEditor.postLoginSeedPathsText}
                                  onChange={(e) =>
                                    setAuthProfileEditor((prev) => ({
                                      ...prev,
                                      postLoginSeedPathsText: e.target.value,
                                    }))
                                  }
                                  rows={4}
                                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm"
                                  placeholder={'/dashboard\n/account'}
                                />
                                <div className="mt-1 text-xs text-muted-foreground">
                                  One path per line. These help authenticated discovery start in the signed-in area.
                                </div>
                              </div>
                            </div>
                          </>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSaveAuthProfile(false)}
                            disabled={authProfileSaving || authProfileTesting}
                            className="rounded bg-primary px-3 py-1.5 text-xs text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {authProfileSaving ? 'Saving...' : 'Save profile'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveAuthProfile(true)}
                            disabled={authProfileSaving || authProfileTesting}
                            className="rounded border border-input px-3 py-1.5 text-xs hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {authProfileTesting ? 'Saving & testing...' : 'Save and test'}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  {isRaawiAgentMode ? (
                    <div className="rounded-md border border-emerald-500/25 bg-emerald-500/5 p-3">
                      <div className="text-sm font-semibold text-foreground">
                        {t('scanMonitor.raawiIncludedTitle') || 'Raawi agent includes'}
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-muted-foreground">
                        <div className="rounded border border-border bg-background/70 p-2">
                          <span className="font-medium text-foreground">{t('scanMonitor.pipelineLayer1Label') || 'Page structure'}</span>
                          <span className="block">{t('scanMonitor.raawiIncludedDom') || 'DOM rules, accessible names, landmarks, forms, links, and WCAG checks.'}</span>
                        </div>
                        <div className="rounded border border-border bg-background/70 p-2">
                          <span className="font-medium text-foreground">{t('scanMonitor.pipelineLayer2Label') || 'Screenshot & vision'}</span>
                          <span className="block">{t('scanMonitor.raawiIncludedVision') || 'Full-page screenshots for visual and content interpretation.'}</span>
                        </div>
                        <div className="rounded border border-border bg-background/70 p-2">
                          <span className="font-medium text-foreground">{t('scanMonitor.pipelineLayer3Label') || 'Assistive map'}</span>
                          <span className="block">{t('scanMonitor.raawiIncludedMap') || 'Assistive map generation for navigation and widget guidance.'}</span>
                        </div>
                        <div className="rounded border border-border bg-background/70 p-2">
                          <span className="font-medium text-foreground">{t('scanMonitor.raawiTraceTitle') || 'Raawi interaction trace'}</span>
                          <span className="block">{t('scanMonitor.raawiIncludedKeyboard') || 'Keyboard navigation simulation and optional AI enrichment are included in this mode.'}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {scanPipelineInvalid && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          {t('scanMonitor.scanPipelineNeedLayer12') ||
                            'Enable page structure or vision — at least one is required.'}
                        </p>
                      )}
                      <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 rounded border-border"
                          checked={pipelineFastMode}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setPipelineFastMode(on);
                            if (on) {
                              setPipelineLayer1(true);
                              setPipelineLayer2(false);
                              setPipelineLayer3(false);
                              setPipelineAnalysisAgent(false);
                            } else {
                              setPipelineLayer1(true);
                              setPipelineLayer2(true);
                              setPipelineLayer3(true);
                              setPipelineAnalysisAgent(true);
                              setPipelineScreenshotMode('full');
                            }
                          }}
                        />
                        <span>
                          <span className="font-medium">
                            {t('scanMonitor.pipelineFastModeLabel') || 'Fast mode'}
                          </span>
                          <span className="block text-xs text-muted-foreground font-normal">
                            {t('scanMonitor.pipelineFastModeHint') ||
                              'DOM and rule checks only — no screenshots, vision, assistive map, or agent (fastest).'}
                          </span>
                        </span>
                      </label>
                      <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 rounded border-border"
                          checked={pipelineLayer1}
                          disabled={pipelineFastMode}
                          onChange={(e) => setPipelineLayer1(e.target.checked)}
                        />
                        <span>
                          <span className="font-medium">{t('scanMonitor.pipelineLayer1Label') || 'Page structure'}</span>
                          <span className="block text-xs text-muted-foreground font-normal">
                            {t('scanMonitor.pipelineLayer1Hint') || 'HTML, links, and accessibility snapshot'}
                          </span>
                        </span>
                      </label>
                      <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 rounded border-border"
                          checked={pipelineLayer2}
                          disabled={pipelineFastMode}
                          onChange={(e) => setPipelineLayer2(e.target.checked)}
                        />
                        <span>
                          <span className="font-medium">{t('scanMonitor.pipelineLayer2Label') || 'Screenshot & vision'}</span>
                          <span className="block text-xs text-muted-foreground font-normal">
                            {t('scanMonitor.pipelineLayer2Hint') || 'Full-page capture and AI vision review'}
                          </span>
                        </span>
                      </label>
                      {pipelineLayer2 && !pipelineFastMode && (
                        <div className="ms-6 space-y-1.5 text-xs text-foreground">
                          <span className="font-medium block">
                            {t('scanMonitor.screenshotModeTitle') || 'Screenshot area'}
                          </span>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="radio"
                              name={`screenshot-mode-${scanId}`}
                              checked={pipelineScreenshotMode === 'full'}
                              onChange={() => setPipelineScreenshotMode('full')}
                            />
                            {t('scanMonitor.screenshotModeFull') || 'Full page'}
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="radio"
                              name={`screenshot-mode-${scanId}`}
                              checked={pipelineScreenshotMode === 'viewport'}
                              onChange={() => setPipelineScreenshotMode('viewport')}
                            />
                            {t('scanMonitor.screenshotModeViewport') || 'Viewport only'}
                          </label>
                        </div>
                      )}
                      <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 rounded border-border"
                          checked={pipelineLayer3}
                          disabled={pipelineFastMode}
                          onChange={(e) => setPipelineLayer3(e.target.checked)}
                        />
                        <span>
                          <span className="font-medium">{t('scanMonitor.pipelineLayer3Label') || 'Assistive map'}</span>
                          <span className="block text-xs text-muted-foreground font-normal">
                            {t('scanMonitor.pipelineLayer3Hint') || 'Built when the report is generated'}
                          </span>
                        </span>
                      </label>
                      <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 rounded border-border"
                          checked={pipelineAnalysisAgent}
                          disabled={pipelineFastMode}
                          onChange={(e) => setPipelineAnalysisAgent(e.target.checked)}
                        />
                        <span>
                          <span className="font-medium">
                            {t('scanMonitor.pipelineAnalysisAgentLabel') || 'Interaction trace'}
                          </span>
                          <span className="block text-xs text-muted-foreground font-normal">
                            {t('scanMonitor.pipelineAnalysisAgentHint') ||
                              'Keyboard interaction simulation and post-scan AI enrichment'}
                          </span>
                        </span>
                      </label>
                    </>
                  )}
                </div>
                <button
                  onClick={handleStartScanning}
                  disabled={selectedUrls.size === 0 || scanPipelineInvalid}
                  className="w-full px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:bg-muted disabled:opacity-50 disabled:cursor-not-allowed font-semibold"
                >
                  {t('scanMonitor.startScanning') || `Start Scanning (${selectedUrls.size} pages)`}
                </button>
              </>
                  ) : (
              <>
                <h3 className="font-semibold mb-4 text-foreground">
                  {isRaawiAgentMode
                    ? (t('scanMonitor.raawiScanTitle') || 'Raawi agent scan in progress')
                    : t('scanMonitor.nowScanning')}
                </h3>
                {isRaawiAgentMode && (
                  <div className="mb-4 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4 text-sm text-foreground">
                    <div className="font-semibold">{t('scanMonitor.raawiIncludedTitle') || 'Raawi agent includes'}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {t('scanMonitor.raawiScanSubtitle') ||
                        'Raawi is combining page structure, visual review, assistive mapping, and keyboard interaction trace.'}
                    </div>
                  </div>
                )}

                {/* Debug Panel */}
                {showDebug && (
                  <div className="mb-4 p-3 bg-amber-500/10 border border-amber-500/25 rounded-lg">
                    <h4 className="text-sm font-semibold mb-2 text-foreground">Debug Log</h4>
                    <div className="text-xs space-y-1 max-h-48 overflow-y-auto font-mono">
                      {debugLogs.length === 0 ? (
                        <div className="text-muted-foreground">No debug logs yet</div>
                      ) : (
                        debugLogs.map((log, idx) => (
                          <div
                            key={idx}
                            className={`p-1 rounded ${log.type === 'error'
                              ? 'bg-red-500/15 text-red-200'
                              : log.type === 'success'
                                ? 'bg-emerald-500/15 text-emerald-200'
                                : log.type === 'warning'
                                  ? 'bg-amber-500/15 text-amber-200'
                                  : 'bg-muted text-foreground'
                              }`}
                          >
                            <span className="text-muted-foreground">[{log.time}]</span> {log.type.toUpperCase()}: {log.message}
                          </div>
                        ))
                      )}
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      Connection: <span className="font-semibold">{connectionStatus}</span> | Events: {recentEvents.length} | Tree nodes: {tree.size}
                    </div>
                  </div>
                )}

                {/* Current Activity */}
                {(currentPage || currentActivity) && (
                  <div className="mb-4 p-4 bg-sky-500/10 border border-sky-500/25 rounded-lg">
                    <div className="space-y-2">
                      {currentPage && (
                        <div className="text-sm">
                          <span className="font-medium text-foreground">{t('scanMonitor.currentPage') || 'Current Page'}:</span>
                          <span className="ml-2 text-sky-300 font-mono text-xs break-all">
                            {new URL(currentPage).pathname}
                          </span>
                        </div>
                      )}
                      {currentActivity && (
                        <div className="text-sm">
                          <span className="font-medium text-foreground">{t('scanMonitor.activityLabel') || 'Activity'}:</span>
                          <span className="ml-2 text-sky-300">{currentActivity}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {phase === 'scanning' && isScanning && (
                  <div className="mb-4 p-4 rounded-lg border border-sky-500/25 bg-sky-500/5 space-y-3">
                    <div>
                      <div className="text-sm font-semibold text-foreground">
                        {t('scanMonitor.pagePreviewTitle') || 'Live page preview'}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {t('scanMonitor.pagePreviewSubtitle') ||
                          'Full-page capture from the scanner (updates as each page is processed).'}
                      </div>
                    </div>
                    <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-5">
                      <div className="order-2 md:order-1 min-w-0 flex-1 space-y-2">
                        {currentPage && (
                          <div className="text-xs font-mono text-status-info-fg break-all">
                            {friendlyUrlPath(currentPage)}
                          </div>
                        )}
                        {(activeScanPageTitle || activeScanPageNumber != null) && (
                          <div className="text-sm text-foreground">
                            {activeScanPageTitle ? (
                              <div
                                className="font-semibold leading-snug line-clamp-3 text-foreground"
                                title={activeScanPageTitle}
                              >
                                {activeScanPageTitle}
                              </div>
                            ) : (
                              <div className="text-xs text-muted-foreground">
                                {t('scanMonitor.pagePreviewTitlePending') || 'Getting page title…'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="order-1 md:order-2 w-full md:w-[min(42%,260px)] shrink-0 self-center md:self-start rounded-md border border-sky-500/20 overflow-hidden flex items-center justify-center min-h-[120px] max-h-[min(35vh,280px)] bg-background/50">
                        {pagePreviewObjectUrl ? (
                          <img
                            src={pagePreviewObjectUrl}
                            alt=""
                            className="w-full h-full max-h-[min(35vh,280px)] object-contain object-top"
                          />
                        ) : !pipelineLayer2 ? (
                          <div className="text-sm text-muted-foreground p-4 text-center">
                            {pipelineFastMode
                              ? t('scanMonitor.pagePreviewFastMode')
                              : t('scanMonitor.pagePreviewNoLayer2')}
                          </div>
                        ) : activeScanPageNumber != null ? (
                          <div className="text-sm text-muted-foreground p-4 text-center">
                            {t('scanMonitor.pagePreviewWaiting') || 'Waiting for screenshot…'}
                          </div>
                        ) : (
                          <div className="text-sm text-muted-foreground p-4 text-center">
                            {t('scanMonitor.pagePreviewUnavailable') ||
                              'Preview will appear shortly after the page loads.'}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Stats */}
                <div className="mb-4 space-y-2">
                  <div className="flex justify-between text-foreground">
                    <span>{t('scanMonitor.pagesDiscovered')}:</span>
                    <span className="font-semibold">{stats.pagesDiscovered}</span>
                  </div>
                  <div className="flex justify-between text-foreground">
                    <span>{t('scanMonitor.pagesScanned')}:</span>
                    <span className="font-semibold">{stats.pagesScanned}</span>
                  </div>
                  <div className="flex justify-between text-red-400">
                    <span>{t('scanMonitor.fails')}:</span>
                    <span className="font-semibold">{stats.fails}</span>
                  </div>
                  <div className="flex justify-between text-amber-400">
                    <span>{t('scanMonitor.needsReview')}:</span>
                    <span className="font-semibold">{stats.needsReview}</span>
                  </div>
                </div>

                {/* Recent activity (client-friendly) */}
                <div className="mt-4">
                  <h4 className="text-sm font-semibold mb-2 text-foreground">{t('scanMonitor.recentActivity') || t('scanMonitor.recentEvents')}</h4>
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {recentEvents.length === 0 ? (
                      <div className="text-sm text-muted-foreground">{t('scanMonitor.noEvents')}</div>
                    ) : (
                      recentEvents.map((event, idx) => (
                        <div key={idx} className="text-xs text-muted-foreground p-1">
                          <span className="font-medium">{formatRecentEventLabel(event)}</span>
                          {event.url && (
                            <span className="ml-2 font-mono text-[11px] text-muted-foreground">{friendlyUrlPath(event.url)}</span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
                  )}
                </div>
              </>
            );
          })()}
        </div>

        {/* Footer */}
        <div className="border-t border-border p-4 flex justify-end gap-2">
          {(() => {
            if (phase === 'selection') {
              return (
                <>
                  <button
                    onClick={handleClose}
                    className="px-4 py-2 border border-border rounded hover:bg-muted/50"
                  >
                    {t('common.close')}
                  </button>
                  <button
                    onClick={handleStartScanning}
                    disabled={selectedUrls.size === 0 || scanPipelineInvalid}
                    className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {t('scanMonitor.startScanning') || `Start Scanning (${selectedUrls.size})`}
                  </button>
                </>
              );
            } else if (phase === 'scanning' && isScanning) {
              return (
                <>
                  <button
                    onClick={handleStopScan}
                    className="px-4 py-2 bg-destructive text-destructive-foreground rounded hover:bg-destructive/90"
                  >
                    {t('scanMonitor.stopScan')}
                  </button>
                  <button
                    onClick={handleClose}
                    className="px-4 py-2 border border-border rounded hover:bg-muted/50"
                  >
                    {t('common.close')}
                  </button>
                </>
              );
            } else if (!isScanning && phase === 'scanning' && (scanCompleted || scanPaused)) {
              return (
                <>
                  <button
                    onClick={handleClose}
                    className="px-4 py-2 border border-border rounded hover:bg-muted/50"
                  >
                    {t('common.close')}
                  </button>
                  <button
                    onClick={handleSaveFindings}
                    className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90"
                  >
                    {scanPaused ? (t('scanMonitor.viewReport') || 'View report') : (t('scanMonitor.saveFindings') || 'Save Findings')}
                  </button>
                </>
              );
            } else {
              return (
                <button
                  onClick={handleClose}
                  className="px-4 py-2 border border-border rounded hover:bg-muted/50"
                >
                  {t('common.close')}
                </button>
              );
            }
          })()}
        </div>
      </div>
    </div >
  );
}

