import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  ExternalLink,
  ImageOff,
  Languages,
  Maximize2,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiClient, API_URL } from '../lib/api';

interface EvidenceOccurrence {
  occurrenceId: string;
  findingCode: string;
  source: string;
  wcagId: string | null;
  ruleId: string;
  level: string | null;
  status: string;
  severity: string;
  confidence: string;
  pageNumber: number;
  pageUrl: string;
  selector: string | null;
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
  remediationEn: string;
  remediationAr: string;
  boundingBox: {
    x: number;
    y: number;
    width: number;
    height: number;
    screenshotWidth?: number;
    screenshotHeight?: number;
  } | null;
  technicalEvidence: {
    domEvidence?: {
      renderedHtmlSnippet?: string;
    };
    accessibilityEvidence?: {
      role?: string | null;
      accessibleName?: string | null;
      namingMechanism?: string | null;
      verificationNote?: string | null;
      computedBy?: string | null;
    };
    cssEvidence?: {
      relevantStyles?: Record<string, string>;
    };
    interactionTrace?: {
      steps?: Array<{
        order: number;
        action: string;
        observed?: string;
        resultLabel?: string;
      }>;
    };
    remediation?: {
      recommendedApproach?: string;
      exampleCode?: { code?: string; language?: string };
    };
  } | null;
}

interface EvidenceViewResponse {
  scan: {
    scanId: string;
    seedUrl: string;
    hostname: string;
    scanContext: string;
    scanOrigin: string;
    completedAt: string | null;
    reportProfile: 'executive' | 'technical';
    accessMode: string;
    entityNameEn: string | null;
    entityNameAr: string | null;
    propertyDomain: string | null;
  };
  occurrence: EvidenceOccurrence;
  visualEvidence: {
    evidenceId: string | null;
    available: boolean;
    unavailableReason: string | null;
    screenshotUrl: string | null;
    bbox: EvidenceOccurrence['boundingBox'];
  };
  navigation: {
    index: number;
    total: number;
    prevOccurrenceId: string | null;
    nextOccurrenceId: string | null;
    occurrences: Array<{
      occurrenceId: string;
      pageNumber: number;
      severity: string;
      wcagId: string;
    }>;
  };
}

const SEVERITY_CLASSES: Record<string, string> = {
  critical: 'bg-red-100 text-red-800 border-red-200',
  high: 'bg-orange-100 text-orange-800 border-orange-200',
  moderate: 'bg-amber-100 text-amber-800 border-amber-200',
  low: 'bg-blue-100 text-blue-800 border-blue-200',
  info: 'bg-slate-100 text-slate-700 border-slate-200',
};

const EVIDENCE_TOKEN_STORAGE_KEY = 'basir_evidence_token';

export default function EvidenceViewerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const urlToken = searchParams.get('token') || '';
  const [token] = useState<string>(() => {
    if (urlToken) {
      try {
        sessionStorage.setItem(EVIDENCE_TOKEN_STORAGE_KEY, urlToken);
      } catch {
        // ignore storage restrictions
      }
      return urlToken;
    }
    try {
      return sessionStorage.getItem(EVIDENCE_TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const scanId = searchParams.get('scanId') || '';
  const occ = searchParams.get('occ') || '';
  const pageParam = searchParams.get('page') || '';
  const initialLang = searchParams.get('lang') === 'ar' ? 'ar' : 'en';

  useEffect(() => {
    // Scrub raw token from browser address bar & history immediately after capture
    if (urlToken) {
      const scrubbed = new URLSearchParams(searchParams);
      scrubbed.delete('token');
      const nextUrl = `${window.location.pathname}${scrubbed.toString() ? `?${scrubbed.toString()}` : ''}`;
      window.history.replaceState(null, '', nextUrl);
    }

    // Enforce no-referrer policy in browser DOM for this view
    let meta = document.querySelector('meta[name="referrer"]') as HTMLMetaElement | null;
    const prevContent = meta?.content ?? null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'referrer';
      document.head.appendChild(meta);
    }
    meta.content = 'no-referrer';
    return () => {
      if (meta && prevContent !== null) {
        meta.content = prevContent;
      }
    };
  }, [urlToken]);

  const [locale, setLocale] = useState<'en' | 'ar'>(initialLang);
  const isRTL = locale === 'ar';

  const [data, setData] = useState<EvidenceViewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [screenshotSrc, setScreenshotSrc] = useState<string | null>(null);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [fitToWidth, setFitToWidth] = useState<boolean>(true);
  const [showHighlight, setShowHighlight] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);

      if (!token && !apiClient.getToken()) {
        navigate('/login', { replace: true });
        return;
      }

      try {
        const qs = new URLSearchParams();
        if (token) qs.set('token', token);
        if (scanId) qs.set('scanId', scanId);
        if (occ) qs.set('occ', occ);
        if (pageParam) qs.set('page', pageParam);

        const headers: Record<string, string> = {};
        if (!token && apiClient.getToken()) {
          headers['Authorization'] = `Bearer ${apiClient.getToken()}`;
        }

        const res = await fetch(`${API_URL}/api/evidence/view?${qs.toString()}`, { headers });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as EvidenceViewResponse;
        if (active) {
          setData(json);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load finding evidence.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [token, scanId, occ, pageParam, navigate]);

  useEffect(() => {
    let active = true;
    let createdObjectUrl: string | null = null;
    setScreenshotSrc(null);
    setScreenshotError(null);

    if (!data?.visualEvidence?.available || !data.visualEvidence.screenshotUrl) {
      return;
    }

    async function loadScreenshot() {
      try {
        const headers: Record<string, string> = {};
        if (!token && apiClient.getToken()) {
          headers['Authorization'] = `Bearer ${apiClient.getToken()}`;
        }
        const res = await fetch(`${API_URL}${data!.visualEvidence.screenshotUrl}`, { headers });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const blob = await res.blob();
        createdObjectUrl = URL.createObjectURL(blob);
        if (active) {
          setScreenshotSrc(createdObjectUrl);
        } else {
          URL.revokeObjectURL(createdObjectUrl);
        }
      } catch (err) {
        if (active) {
          setScreenshotError(
            err instanceof Error ? err.message : 'Unable to load original screenshot.'
          );
        }
      }
    }

    loadScreenshot();
    return () => {
      active = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [data?.visualEvidence?.screenshotUrl, data?.visualEvidence?.available, token]);

  const [occurrenceAnnouncement, setOccurrenceAnnouncement] = useState('');

  const navigateToOccurrence = (targetOccId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('occ', targetOccId);
    next.set('lang', locale);
    setSearchParams(next);
    setOccurrenceAnnouncement(
      isRTL ? `تم الانتقال إلى الدليل ${targetOccId}` : `Navigated to evidence ${targetOccId}`
    );
  };

  const toggleLocale = () => {
    const nextLang = locale === 'en' ? 'ar' : 'en';
    setLocale(nextLang);
    const next = new URLSearchParams(searchParams);
    next.set('lang', nextLang);
    setSearchParams(next, { replace: true });
  };

  const overlayBox = useMemo(() => {
    const bbox = data?.visualEvidence?.bbox;
    if (!bbox || bbox.width <= 0 || bbox.height <= 0) return null;
    const refW = bbox.screenshotWidth && bbox.screenshotWidth > 0 ? bbox.screenshotWidth : 1280;
    const refH = bbox.screenshotHeight && bbox.screenshotHeight > 0 ? bbox.screenshotHeight : 720;
    const leftPct = Math.max(0, Math.min(99, (bbox.x / refW) * 100));
    const topPct = Math.max(0, Math.min(99, (bbox.y / refH) * 100));
    const widthPct = Math.max(0.6, Math.min(100 - leftPct, (bbox.width / refW) * 100));
    const heightPct = Math.max(0.6, Math.min(100 - topPct, (bbox.height / refH) * 100));
    return { leftPct, topPct, widthPct, heightPct };
  }, [data?.visualEvidence?.bbox]);

  if (loading) {
    return (
      <div
        dir={isRTL ? 'rtl' : 'ltr'}
        className="min-h-screen bg-slate-50 flex items-center justify-center p-6"
      >
        <div className="text-slate-600 text-sm font-medium">
          {isRTL ? 'جارٍ تحميل دليل الفحص...' : 'Loading finding evidence...'}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        dir={isRTL ? 'rtl' : 'ltr'}
        className="min-h-screen bg-slate-50 flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full bg-white border border-red-200 rounded-xl p-6 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-red-700 font-semibold">
            <ShieldAlert className="w-5 h-5" />
            <span>{isRTL ? 'تعذر الوصول إلى الدليل' : 'Evidence Access Unavailable'}</span>
          </div>
          <p className="text-sm text-slate-600">{error || 'Unable to display evidence.'}</p>
          {apiClient.getToken() && (
            <button
              onClick={() => navigate('/scans')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline"
            >
              <ArrowLeft className="w-4 h-4" />
              {isRTL ? 'العودة إلى لوحة التحكم' : 'Return to Dashboard'}
            </button>
          )}
        </div>
      </div>
    );
  }

  const { occurrence, scan, visualEvidence, navigation } = data;
  const sevClass = SEVERITY_CLASSES[occurrence.severity] || SEVERITY_CLASSES.info;
  const isAuthenticatedDashboard = Boolean(apiClient.getToken());
  const te = occurrence.technicalEvidence;

  return (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      className={`min-h-screen bg-slate-50 text-slate-900 ${isRTL ? 'font-arabic' : ''}`}
      style={isRTL ? { fontFamily: "'BasirCairoLocal', 'Cairo', 'Segoe UI', Tahoma, sans-serif" } : undefined}
    >
      <style>{`
        @font-face {
          font-family: 'BasirCairoLocal';
          src: url('/fonts/Cairo-Regular.woff2') format('woff2');
          font-weight: 400;
          font-style: normal;
          font-display: swap;
        }
        @font-face {
          font-family: 'BasirCairoLocal';
          src: url('/fonts/Cairo-Bold.woff2') format('woff2');
          font-weight: 700;
          font-style: normal;
          font-display: swap;
        }
      `}</style>
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {isAuthenticatedDashboard && (
              <button
                onClick={() => navigate(`/scans/${scan.scanId}`)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isRTL ? 'التقرير' : 'Back to Report'}</span>
              </button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-emerald-800 text-sm">
                  {isRTL ? 'عارض الأدلة الموحد — راوي إكس' : 'Raawi X Evidence Viewer'}
                </span>
                <span dir="ltr" className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  {occurrence.occurrenceId}
                </span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${sevClass}`}>
                  {occurrence.severity.toUpperCase()}
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate" dir="ltr">
                {scan.hostname || scan.seedUrl} · {scan.scanId}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              <button
                disabled={!navigation.prevOccurrenceId}
                onClick={() =>
                  navigation.prevOccurrenceId && navigateToOccurrence(navigation.prevOccurrenceId)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium disabled:opacity-40 hover:bg-slate-50"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isRTL ? 'السابق' : 'Prev'}</span>
              </button>
              <select
                aria-label={isRTL ? 'اختر التكرار' : 'Select occurrence'}
                value={occurrence.occurrenceId}
                onChange={(e) => navigateToOccurrence(e.target.value)}
                dir="ltr"
                className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
              >
                {navigation.occurrences.map((item) => (
                  <option key={item.occurrenceId} value={item.occurrenceId}>
                    {item.occurrenceId} (P#{item.pageNumber} · {item.wcagId})
                  </option>
                ))}
              </select>
              <button
                disabled={!navigation.nextOccurrenceId}
                onClick={() =>
                  navigation.nextOccurrenceId && navigateToOccurrence(navigation.nextOccurrenceId)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium disabled:opacity-40 hover:bg-slate-50"
              >
                <span className="hidden sm:inline">{isRTL ? 'التالي' : 'Next'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick={toggleLocale}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium hover:bg-slate-50"
            >
              <Languages className="w-3.5 h-3.5 text-emerald-700" />
              <span>{isRTL ? 'English' : 'العربية'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="max-w-7xl mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Visual Screenshot Canvas */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
            <div className="text-xs font-semibold text-slate-700">
              {isRTL
                ? `لقطة الصفحة #${occurrence.pageNumber}`
                : `Original Page Screenshot · Page #${occurrence.pageNumber}`}
            </div>
            <div className="flex items-center gap-1.5">
              <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {occurrenceAnnouncement}
              </div>
              <button
                type="button"
                onClick={() => {
                  setFitToWidth(false);
                  setZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(2)));
                }}
                aria-label={isRTL ? 'تصغير لقطة الشاشة' : 'Zoom out screenshot'}
                title={isRTL ? 'تصغير' : 'Zoom out'}
                className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100"
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFitToWidth(true);
                  setZoom(1);
                }}
                className="px-2 py-1 rounded border border-slate-200 bg-white text-xs font-medium hover:bg-slate-100 inline-flex items-center gap-1"
              >
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                <span>{isRTL ? 'ملاءمة' : 'Fit'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFitToWidth(false);
                  setZoom((z) => Math.min(2.5, +(z + 0.2).toFixed(2)));
                }}
                aria-label={isRTL ? 'تكبير لقطة الشاشة' : 'Zoom in screenshot'}
                title={isRTL ? 'تكبير' : 'Zoom in'}
                className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100"
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              {overlayBox && (
                <button
                  type="button"
                  aria-pressed={showHighlight}
                  onClick={() => setShowHighlight((v) => !v)}
                  className={`px-2 py-1 rounded border text-xs font-medium inline-flex items-center gap-1 ${
                    showHighlight
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {showHighlight ? <Eye className="w-3 h-3" aria-hidden="true" /> : <EyeOff className="w-3 h-3" aria-hidden="true" />}
                  <span>{isRTL ? 'تمييز العنصر' : 'Highlight'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-auto p-4 bg-slate-100 min-h-[360px] max-h-[75vh]">
            {visualEvidence.available && screenshotSrc ? (
              <div
                className="relative inline-block border border-slate-300 bg-white shadow-sm"
                style={fitToWidth ? { width: '100%' } : { width: `${Math.round(zoom * 100)}%` }}
              >
                <img
                  src={screenshotSrc}
                  alt={
                    isRTL
                      ? `${occurrence.titleAr || occurrence.titleEn || occurrence.wcagId || occurrence.occurrenceId} — لقطة الصفحة #${occurrence.pageNumber}`
                      : `${occurrence.titleEn || occurrence.wcagId || occurrence.occurrenceId} — Page #${occurrence.pageNumber} screenshot`
                  }
                  className="block w-full h-auto select-none"
                />
                {showHighlight && overlayBox && (
                  <div
                    role="img"
                    aria-label={isRTL ? 'مربع تمييز العنصر المتأثر' : 'Affected element highlight'}
                    className="absolute border-2 border-red-600 bg-red-500/15 pointer-events-none"
                    style={{
                      left: `${overlayBox.leftPct}%`,
                      top: `${overlayBox.topPct}%`,
                      width: `${overlayBox.widthPct}%`,
                      height: `${overlayBox.heightPct}%`,
                      minWidth: '8px',
                      minHeight: '8px',
                    }}
                  >
                    <span
                      dir="ltr"
                      className="absolute -top-5 left-0 bg-red-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap"
                    >
                      {occurrence.occurrenceId}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center p-6 text-slate-700 space-y-2">
                <ImageOff className="w-8 h-8 text-slate-600" aria-hidden="true" />
                <div className="text-sm font-medium text-slate-700">
                  {isRTL ? 'لقطة الشاشة غير متاحة لهذه الصفحة' : 'Screenshot unavailable for this page'}
                </div>
                <p className="text-xs max-w-sm">
                  {screenshotError ||
                    visualEvidence.unavailableReason ||
                    (isRTL
                      ? 'لم يتم التقاط أو حفظ لقطة شاشة لهذه الصفحة أثناء الفحص.'
                      : 'No screenshot was captured or stored for this page during the scan.')}
                </p>
              </div>
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-200 bg-white text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>
              {overlayBox
                ? isRTL
                  ? `إحداثيات العنصر: x=${Math.round(visualEvidence.bbox!.x)}, y=${Math.round(visualEvidence.bbox!.y)}, ${Math.round(visualEvidence.bbox!.width)}×${Math.round(visualEvidence.bbox!.height)}px`
                  : `Element BBox: x=${Math.round(visualEvidence.bbox!.x)}, y=${Math.round(visualEvidence.bbox!.y)}, ${Math.round(visualEvidence.bbox!.width)}×${Math.round(visualEvidence.bbox!.height)}px`
                : isRTL
                  ? 'إحداثيات التحديد غير متوفرة لهذا التكرار (ملاحظة على مستوى الصفحة).'
                  : 'Element bounding-box coordinates unavailable (page-level or unlocated finding).'}
            </span>
            <span dir="ltr" className="text-slate-600">
              {navigation.index} / {navigation.total}
            </span>
          </div>
        </section>

        {/* Finding & Technical Diagnostics Panel */}
        <aside className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 mb-1" dir="ltr">
                <span>WCAG {occurrence.wcagId || occurrence.ruleId}</span>
                {occurrence.level && <span>· Level {occurrence.level}</span>}
                <span>· {occurrence.status}</span>
              </div>
              <h1 className="text-lg font-bold text-slate-900">
                {isRTL ? occurrence.titleAr : occurrence.titleEn}
              </h1>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase mb-1">
                {isRTL ? 'الصفحة المتأثرة' : 'Affected Page URL'}
              </div>
              <a
                href={occurrence.pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                dir="ltr"
                className="text-xs text-emerald-700 hover:underline break-all inline-flex items-center gap-1"
              >
                <span>{occurrence.pageUrl}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase mb-1">
                {isRTL ? 'وصف المشكلة' : 'Finding Description'}
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">
                {isRTL ? occurrence.descriptionAr : occurrence.descriptionEn}
              </p>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase mb-1">
                {isRTL ? 'التوجيه المقترح للمعالجة' : 'Recommended Remediation'}
              </div>
              <p className="text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3 leading-relaxed">
                {te?.remediation?.recommendedApproach ||
                  (isRTL ? occurrence.remediationAr : occurrence.remediationEn)}
              </p>
            </div>
          </div>

          {/* Technical Diagnostics */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              {isRTL ? 'التفاصيل التقنية والتشخيص' : 'Technical Diagnostics'}
            </h2>

            <div>
              <div className="text-xs font-semibold text-slate-500 mb-1">
                {isRTL ? 'محدد CSS' : 'CSS Selector'}
              </div>
              {occurrence.selector ? (
                <code
                  dir="ltr"
                  className="block text-xs bg-slate-100 border border-slate-200 rounded p-2 break-all text-slate-800"
                >
                  {occurrence.selector}
                </code>
              ) : (
                <span className="text-xs text-slate-500">
                  {isRTL ? 'غير متوفر (على مستوى الصفحة)' : 'Unavailable (page-level finding)'}
                </span>
              )}
            </div>

            {te?.domEvidence?.renderedHtmlSnippet && (
              <div>
                <div className="text-xs font-semibold text-slate-500 mb-1">
                  {isRTL ? 'DOM المرصود' : 'Rendered DOM Snippet'}
                </div>
                <pre
                  dir="ltr"
                  className="text-xs bg-slate-900 text-slate-100 rounded p-2.5 overflow-x-auto whitespace-pre-wrap break-all"
                >
                  {te.domEvidence.renderedHtmlSnippet}
                </pre>
              </div>
            )}

            {te?.accessibilityEvidence && (
              <div>
                <div className="text-xs font-semibold text-slate-500 mb-1">
                  {isRTL ? 'خصائص إمكانية الوصول' : 'Accessibility Properties'}
                </div>
                <div className="text-xs bg-slate-50 border border-slate-200 rounded p-2.5 space-y-1">
                  {te.accessibilityEvidence.role && (
                    <div>
                      <strong>Role:</strong> <code dir="ltr">{te.accessibilityEvidence.role}</code>
                    </div>
                  )}
                  <div>
                    <strong>Accessible Name:</strong>{' '}
                    <code dir="ltr">
                      {te.accessibilityEvidence.accessibleName || (isRTL ? '(فارغ)' : '(empty)')}
                    </code>
                  </div>
                  {te.accessibilityEvidence.namingMechanism && (
                    <div>
                      <strong>Mechanism:</strong>{' '}
                      <code dir="ltr">{te.accessibilityEvidence.namingMechanism}</code>
                    </div>
                  )}
                  {te.accessibilityEvidence.verificationNote && (
                    <div className="text-slate-600">{te.accessibilityEvidence.verificationNote}</div>
                  )}
                </div>
              </div>
            )}

            {te?.cssEvidence?.relevantStyles &&
              Object.keys(te.cssEvidence.relevantStyles).length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-slate-500 mb-1">
                    {isRTL ? 'الأنماط المحسوبة' : 'Computed Styles'}
                  </div>
                  <pre
                    dir="ltr"
                    className="text-xs bg-slate-100 border border-slate-200 rounded p-2 overflow-x-auto"
                  >
                    {Object.entries(te.cssEvidence.relevantStyles)
                      .map(([k, v]) => `${k}: ${v};`)
                      .join('\n')}
                  </pre>
                </div>
              )}

            {te?.interactionTrace?.steps && te.interactionTrace.steps.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-slate-500 mb-1">
                  {isRTL ? 'سجل خطوات التفاعل' : 'Interaction Trace'}
                </div>
                <ul className="text-xs space-y-1 bg-slate-50 border border-slate-200 rounded p-2.5">
                  {te.interactionTrace.steps.map((s) => (
                    <li key={s.order}>
                      <span dir="ltr" className="font-mono font-semibold">
                        #{s.order} {s.action}
                      </span>{' '}
                      → {s.observed || s.resultLabel}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {te?.remediation?.exampleCode?.code && (
              <div>
                <div className="text-xs font-semibold text-slate-500 mb-1">
                  {isRTL ? 'مثال تصحيحي توضيحي' : 'Illustrative Remediation Example'}
                </div>
                <pre
                  dir="ltr"
                  className="text-xs bg-slate-900 text-emerald-200 rounded p-2.5 overflow-x-auto whitespace-pre-wrap"
                >
                  {te.remediation.exampleCode.code}
                </pre>
              </div>
            )}

            {!te && (
              <div className="text-xs text-slate-500">
                {isRTL
                  ? 'لا توجد بيانات DOM أو أنماط إضافية مخزنة لهذا التكرار.'
                  : 'No additional DOM or computed-style diagnostics were stored for this occurrence.'}
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
