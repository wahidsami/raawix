import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  apiClient,
  type ScanComparisonResult,
  type ComparedFinding,
  type FindingComparisonStatus,
} from '../lib/api';
import {
  ArrowLeft,
  ArrowRight,
  GitCompare,
  AlertTriangle,
  CheckCircle2,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  ExternalLink,
  X,
  Info,
  Globe,
} from 'lucide-react';
import { useLanguage } from '../hooks/useLanguage';
import {
  getLocalizedFindingMessage,
  getLocalizedIssueTitle,
  getLocalizedSeverity,
  getLocalizedRemediation,
} from '../utils/localization-helpers';
import { getScanDisplayName } from '../utils/scan-display';
import { formatDateTime } from '../utils/date-format';

interface SiteScanItem {
  scanId: string;
  name?: string | null;
  seedUrl: string;
  status: string;
  startedAt: string;
  completedAt?: string;
  hostname: string;
  auditMode?: string;
  scoreA?: number | null;
  scoreAA?: number | null;
  scoreAAA?: number | null;
  totalFindings?: number;
  summary?: {
    totalPages: number;
    aFailures: number;
    aaFailures: number;
  };
}

const CLASSIFICATION_ORDER: FindingComparisonStatus[] = [
  'REAPPEARED',
  'NEW',
  'CHANGED',
  'PERSISTENT',
  'RESOLVED',
];

export default function SiteComparePage() {
  const { siteId } = useParams<{ siteId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t, i18n } = useTranslation();
  const { isRTL } = useLanguage();
  const locale = i18n.language === 'ar' ? 'ar' : 'en';

  const [siteDomain, setSiteDomain] = useState<string>('');
  const [scans, setScans] = useState<SiteScanItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [baseScanId, setBaseScanId] = useState<string>('');
  const [targetScanId, setTargetScanId] = useState<string>('');
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ScanComparisonResult | null>(null);

  // Filters
  const [classificationFilter, setClassificationFilter] = useState<string>('ALL');
  const [severityFilter, setSeverityFilter] = useState<string>('ALL');
  const [wcagFilter, setWcagFilter] = useState<string>('');
  const [urlFilter, setUrlFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  const [selectedFinding, setSelectedFinding] = useState<ComparedFinding | null>(null);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedFinding) {
        setSelectedFinding(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [selectedFinding]);

  useEffect(() => {
    loadWebsiteAndScans();
  }, [siteId]);

  const loadWebsiteAndScans = async () => {
    if (!siteId) return;
    try {
      setLoadingHistory(true);
      setHistoryError(null);
      const sitesRes = await apiClient.getSites();
      const matched = sitesRes.sites.find(
        (s) => s.id === siteId || s.domain.toLowerCase() === decodeURIComponent(siteId).toLowerCase()
      );
      const domain = matched?.domain || decodeURIComponent(siteId);
      setSiteDomain(domain);

      const scansRes = await apiClient.getScans({ hostname: domain, limit: 100, offset: 0 });
      const siteScans = (scansRes.scans as SiteScanItem[]).sort(
        (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
      );
      setScans(siteScans);

      const completedScans = siteScans.filter((s) => s.status === 'completed');
      const qpBase = searchParams.get('base');
      const qpTarget = searchParams.get('target');

      if (completedScans.length >= 2) {
        let initialTarget = completedScans[0].scanId;
        let initialBase = completedScans[1].scanId;

        if (qpTarget && completedScans.some((s) => s.scanId === qpTarget)) {
          initialTarget = qpTarget;
          const other = completedScans.find((s) => s.scanId !== qpTarget);
          if (other) initialBase = other.scanId;
        }
        if (qpBase && completedScans.some((s) => s.scanId === qpBase) && qpBase !== initialTarget) {
          initialBase = qpBase;
        }

        setBaseScanId(initialBase);
        setTargetScanId(initialTarget);
        await runComparison(initialBase, initialTarget);
      } else if (completedScans.length === 1) {
        setTargetScanId(completedScans[0].scanId);
        setBaseScanId('');
        setComparison(null);
      } else {
        setBaseScanId('');
        setTargetScanId('');
        setComparison(null);
      }
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to load website scan history');
    } finally {
      setLoadingHistory(false);
    }
  };

  const runComparison = async (baseId = baseScanId, targetId = targetScanId) => {
    if (!baseId || !targetId) return;
    if (baseId === targetId) {
      setCompareError(t('compare.sameScanError'));
      return;
    }
    try {
      setComparing(true);
      setCompareError(null);
      const res = await apiClient.compareScans(baseId, targetId);
      setComparison(res);
    } catch (err) {
      setCompareError(err instanceof Error ? err.message : 'Failed to compare scans');
      setComparison(null);
    } finally {
      setComparing(false);
    }
  };

  const completedScans = useMemo(
    () => scans.filter((s) => s.status === 'completed'),
    [scans]
  );

  const hasInProgressOrFailed = useMemo(
    () => scans.some((s) => s.status !== 'completed'),
    [scans]
  );

  const uniqueWcagOptions = useMemo(() => {
    if (!comparison) return [];
    return Array.from(
      new Set(comparison.findings.map((f) => f.wcagId).filter((w): w is string => Boolean(w)))
    ).sort();
  }, [comparison]);

  const uniqueUrlOptions = useMemo(() => {
    if (!comparison) return [];
    return Array.from(
      new Set(comparison.findings.map((f) => f.pageUrl).filter(Boolean))
    ).sort();
  }, [comparison]);

  const filteredFindings = useMemo(() => {
    if (!comparison) return [];
    return comparison.findings
      .filter((f) => {
        if (classificationFilter !== 'ALL' && f.status !== classificationFilter) return false;
        const sev = f.targetFinding?.severity || f.baseFinding?.severity || 'medium';
        if (severityFilter !== 'ALL' && sev !== severityFilter) return false;
        if (wcagFilter && f.wcagId !== wcagFilter) return false;
        if (urlFilter && f.pageUrl !== urlFilter) return false;
        if (categoryFilter !== 'ALL' && (f.category || 'rule') !== categoryFilter) return false;
        return true;
      })
      .sort(
        (a, b) =>
          CLASSIFICATION_ORDER.indexOf(a.status) - CLASSIFICATION_ORDER.indexOf(b.status)
      );
  }, [comparison, classificationFilter, severityFilter, wcagFilter, urlFilter, categoryFilter]);

  const formatScore = (val?: number | null) =>
    val !== null && val !== undefined ? `${val.toFixed(1)}%` : '—';

  const formatDelta = (delta: number | null) => {
    if (delta === null || delta === undefined) return '—';
    const sign = delta > 0 ? '+' : '';
    return `${sign}${delta.toFixed(1)} ${t('compare.percentagePoints')}`;
  };

  const getDeltaColor = (delta: number | null) => {
    if (delta === null || delta === 0) return 'text-muted-foreground';
    return delta > 0 ? 'text-emerald-500' : 'text-destructive';
  };

  const getClassificationBadge = (status: FindingComparisonStatus) => {
    switch (status) {
      case 'RESOLVED':
        return {
          label: t('compare.statusResolved'),
          cls: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30',
          icon: CheckCircle2,
        };
      case 'NEW':
        return {
          label: t('compare.statusNew'),
          cls: 'bg-red-500/15 text-red-600 dark:text-red-300 ring-1 ring-red-500/30',
          icon: PlusCircle,
        };
      case 'REAPPEARED':
        return {
          label: t('compare.statusReappeared'),
          cls: 'bg-rose-600/20 text-rose-700 dark:text-rose-200 ring-1 ring-rose-500/40',
          icon: RotateCcw,
        };
      case 'CHANGED':
        return {
          label: t('compare.statusChanged'),
          cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 ring-1 ring-amber-500/30',
          icon: RefreshCw,
        };
      case 'PERSISTENT':
      default:
        return {
          label: t('compare.statusPersistent'),
          cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 ring-1 ring-slate-500/30',
          icon: AlertTriangle,
        };
    }
  };

  const warningLabel = (code: string) => {
    switch (code) {
      case 'AUDIT_MODE_MISMATCH':
        return t('compare.warnAuditMode');
      case 'RULE_VERSION_MISMATCH':
        return t('compare.warnRuleVersion');
      case 'COVERAGE_SCOPE_DIFFERS':
        return t('compare.warnCoverage');
      case 'CRAWL_DEPTH_DIFFERS':
        return t('compare.warnDepth');
      default:
        return code;
    }
  };

  const BackArrow = isRTL ? ArrowRight : ArrowLeft;

  if (loadingHistory) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-muted-foreground">{t('common.loading')}</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Back Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/sites')}
            className="p-2 rounded-md border border-border hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
            aria-label={t('compare.backToWebsites')}
          >
            <BackArrow className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-primary" />
              <h1 className="text-2xl font-bold">{siteDomain || t('compare.title')}</h1>
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">{t('compare.subtitle')}</p>
          </div>
        </div>
      </div>

      {historyError && (
        <div role="alert" className="bg-destructive/10 text-destructive p-4 rounded-md text-sm">
          {historyError}
        </div>
      )}

      {/* Website Scan History */}
      <section aria-labelledby="site-history-heading" className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <h2 id="site-history-heading" className="text-lg font-semibold">
            {t('compare.scanHistory')} ({scans.length})
          </h2>
        </div>

        {scans.length === 0 ? (
          <div className="p-8 text-center">
            <GitCompare className="w-10 h-10 mx-auto mb-3 text-muted-foreground" />
            <h3 className="text-base font-semibold mb-1">{t('compare.emptyNoScansTitle')}</h3>
            <p className="text-sm text-muted-foreground">{t('compare.emptyNoScansDesc')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t('compare.scanName')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('compare.dateTime')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('compare.status')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('compare.scoreA')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('compare.scoreAA')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('compare.scoreAAA')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('compare.pagesEvaluated')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('compare.totalFindings')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {scans.map((scan) => (
                  <tr key={scan.scanId} className="hover:bg-muted/40">
                    <td className="px-4 py-3 font-medium">
                      <Link to={`/scans/${scan.scanId}`} className="text-primary hover:underline">
                        {getScanDisplayName(
                          { ...scan, hostname: siteDomain || scan.hostname },
                          locale === 'ar' ? 'ar' : 'en'
                        )}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDateTime(
                        scan.completedAt || scan.startedAt,
                        locale === 'ar' ? 'ar' : 'en',
                        t('scans.startTimeUnavailable')
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                          scan.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                            : scan.status === 'failed'
                              ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                              : 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                        }`}
                      >
                        {t(`scans.${scan.status}`, scan.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3">{formatScore(scan.scoreA)}</td>
                    <td className="px-4 py-3">{formatScore(scan.scoreAA)}</td>
                    <td className="px-4 py-3">{formatScore(scan.scoreAAA)}</td>
                    <td className="px-4 py-3">{scan.summary?.totalPages ?? 0}</td>
                    <td className="px-4 py-3">{scan.totalFindings ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Non-comparable Empty States */}
      {scans.length > 0 && completedScans.length < 2 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-6 flex items-start gap-3">
          <Info className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <h3 className="font-semibold text-foreground">
              {completedScans.length === 1
                ? t('compare.emptyOneScanTitle')
                : t('compare.emptyNoScansTitle')}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {completedScans.length === 1
                ? t('compare.emptyOneScanDesc')
                : t('compare.emptyNoScansDesc')}
            </p>
            {hasInProgressOrFailed && (
              <p className="text-sm text-amber-600 dark:text-amber-300 mt-2">
                {t('compare.emptyRunningOrFailed')}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Two-Scan Selector */}
      {completedScans.length >= 2 && (
        <section aria-labelledby="select-scans-heading" className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h2 id="select-scans-heading" className="text-lg font-semibold">
            {t('compare.selectScansTitle')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div>
              <label htmlFor="baseline-scan-select" className="block text-sm font-medium mb-1">
                {t('compare.baselineScan')}
              </label>
              <select
                id="baseline-scan-select"
                value={baseScanId}
                onChange={(e) => setBaseScanId(e.target.value)}
                className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
              >
                {completedScans.map((s) => (
                  <option key={s.scanId} value={s.scanId}>
                    {getScanDisplayName(
                      { ...s, hostname: siteDomain || s.hostname },
                      locale === 'ar' ? 'ar' : 'en'
                    )}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="target-scan-select" className="block text-sm font-medium mb-1">
                {t('compare.targetScan')}
              </label>
              <select
                id="target-scan-select"
                value={targetScanId}
                onChange={(e) => setTargetScanId(e.target.value)}
                className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
              >
                {completedScans.map((s) => (
                  <option key={s.scanId} value={s.scanId}>
                    {getScanDisplayName(
                      { ...s, hostname: siteDomain || s.hostname },
                      locale === 'ar' ? 'ar' : 'en'
                    )}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <button
                type="button"
                disabled={comparing || !baseScanId || !targetScanId}
                onClick={() => runComparison(baseScanId, targetScanId)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 disabled:opacity-50"
              >
                <GitCompare className="w-4 h-4" />
                <span>{comparing ? t('compare.comparing') : t('compare.runComparison')}</span>
              </button>
            </div>
          </div>

          {compareError && (
            <div role="alert" className="bg-destructive/10 text-destructive p-3 rounded-md text-sm">
              {compareError}
            </div>
          )}
        </section>
      )}

      {/* Comparison Results */}
      {comparison && (
        <div className="space-y-6">
          {/* Compatibility Warnings */}
          {comparison.compatibility && comparison.compatibility.warnings.length > 0 && (
            <div
              role="status"
              className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-4 flex items-start gap-3"
            >
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold text-foreground">
                  {t('compare.compatibilityWarningTitle')}
                </p>
                <ul className="list-disc ps-5 mt-1 space-y-1 text-muted-foreground">
                  {comparison.compatibility.warnings.map((w) => (
                    <li key={w}>{warningLabel(w)}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Direct Links to Both Original Reports */}
          <div className="flex flex-wrap gap-3">
            <Link
              to={`/scans/${comparison.summary.baseScanId}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted"
            >
              <span>{t('compare.openBaselineReport')}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <Link
              to={`/scans/${comparison.summary.targetScanId}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted"
            >
              <span>{t('compare.openTargetReport')}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Executive Summary Score Deltas & Coverage */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs text-muted-foreground">{t('compare.scoreChangeA')}</p>
              <p className={`text-xl font-bold mt-1 ${getDeltaColor(comparison.summary.scoreDeltaA)}`}>
                {formatDelta(comparison.summary.scoreDeltaA)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                <span dir="ltr" className="inline-block">
                  {formatScore(comparison.baseScan?.scoreA)} → {formatScore(comparison.targetScan?.scoreA)}
                </span>
              </p>
            </div>

            <div className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs text-muted-foreground">{t('compare.scoreChangeAA')}</p>
              <p className={`text-xl font-bold mt-1 ${getDeltaColor(comparison.summary.scoreDeltaAA)}`}>
                {formatDelta(comparison.summary.scoreDeltaAA)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                <span dir="ltr" className="inline-block">
                  {formatScore(comparison.baseScan?.scoreAA)} → {formatScore(comparison.targetScan?.scoreAA)}
                </span>
              </p>
            </div>

            <div className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs text-muted-foreground">{t('compare.scoreChangeAAA')}</p>
              <p className={`text-xl font-bold mt-1 ${getDeltaColor(comparison.summary.scoreDeltaAAA)}`}>
                {formatDelta(comparison.summary.scoreDeltaAAA)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                <span dir="ltr" className="inline-block">
                  {formatScore(comparison.baseScan?.scoreAAA)} → {formatScore(comparison.targetScan?.scoreAAA)}
                </span>
              </p>
            </div>

            <div className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs text-muted-foreground">{t('compare.crawlCoverage')}</p>
              <p className="text-xl font-bold mt-1">
                <span dir="ltr" className="inline-block">
                  {comparison.compatibility?.baseCoverageCount ?? 0} →{' '}
                  {comparison.compatibility?.targetCoverageCount ?? 0}
                </span>
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {t('compare.pagesCountLabel', {
                  base: comparison.compatibility?.baseCoverageCount ?? 0,
                  target: comparison.compatibility?.targetCoverageCount ?? 0,
                })}
              </p>
            </div>
          </div>

          {/* 5 Classification Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { key: 'RESOLVED', count: comparison.summary.resolvedCount, label: t('compare.statusResolved'), color: 'text-emerald-500' },
              { key: 'NEW', count: comparison.summary.newCount, label: t('compare.statusNew'), color: 'text-red-500' },
              { key: 'REAPPEARED', count: comparison.summary.reappearedCount, label: t('compare.statusReappeared'), color: 'text-rose-500' },
              { key: 'CHANGED', count: comparison.summary.changedCount, label: t('compare.statusChanged'), color: 'text-amber-500' },
              { key: 'PERSISTENT', count: comparison.summary.persistentCount, label: t('compare.statusPersistent'), color: 'text-slate-400' },
            ].map((card) => (
              <button
                key={card.key}
                type="button"
                onClick={() =>
                  setClassificationFilter((prev) => (prev === card.key ? 'ALL' : card.key))
                }
                className={`bg-card border rounded-lg p-4 text-start transition-colors ${
                  classificationFilter === card.key ? 'border-primary ring-1 ring-primary' : 'border-border hover:bg-muted/40'
                }`}
              >
                <p className="text-xs text-muted-foreground">{card.label}</p>
                <p className={`text-2xl font-bold mt-1 ${card.color}`}>{card.count}</p>
              </button>
            ))}
          </div>

          {/* Filters */}
          <div className="bg-card border border-border rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label htmlFor="filter-classification" className="block text-xs font-medium mb-1">
                {t('compare.filterClassification')}
              </label>
              <select
                id="filter-classification"
                value={classificationFilter}
                onChange={(e) => setClassificationFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-input rounded-md bg-background text-sm"
              >
                <option value="ALL">{t('compare.allClassifications')}</option>
                <option value="RESOLVED">{t('compare.statusResolved')} ({comparison.summary.resolvedCount})</option>
                <option value="NEW">{t('compare.statusNew')} ({comparison.summary.newCount})</option>
                <option value="REAPPEARED">{t('compare.statusReappeared')} ({comparison.summary.reappearedCount})</option>
                <option value="CHANGED">{t('compare.statusChanged')} ({comparison.summary.changedCount})</option>
                <option value="PERSISTENT">{t('compare.statusPersistent')} ({comparison.summary.persistentCount})</option>
              </select>
            </div>

            <div>
              <label htmlFor="filter-severity" className="block text-xs font-medium mb-1">
                {t('compare.filterSeverity')}
              </label>
              <select
                id="filter-severity"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-input rounded-md bg-background text-sm"
              >
                <option value="ALL">{t('compare.allSeverities')}</option>
                <option value="critical">{getLocalizedSeverity('critical', locale)}</option>
                <option value="important">{getLocalizedSeverity('important', locale)}</option>
                <option value="moderate">{getLocalizedSeverity('moderate', locale)}</option>
                <option value="minor">{getLocalizedSeverity('minor', locale)}</option>
              </select>
            </div>

            <div>
              <label htmlFor="filter-wcag" className="block text-xs font-medium mb-1">
                {t('compare.filterWcag')}
              </label>
              <select
                id="filter-wcag"
                value={wcagFilter}
                onChange={(e) => setWcagFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-input rounded-md bg-background text-sm"
              >
                <option value="">{t('compare.allWcagCriteria')}</option>
                {uniqueWcagOptions.map((w) => (
                  <option key={w} value={w}>
                    WCAG {w}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-url" className="block text-xs font-medium mb-1">
                {t('compare.filterUrl')}
              </label>
              <select
                id="filter-url"
                value={urlFilter}
                onChange={(e) => setUrlFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-input rounded-md bg-background text-sm"
              >
                <option value="">{t('compare.allPages')}</option>
                {uniqueUrlOptions.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-category" className="block text-xs font-medium mb-1">
                {t('compare.filterCategory')}
              </label>
              <select
                id="filter-category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-input rounded-md bg-background text-sm"
              >
                <option value="ALL">{t('compare.allCategories')}</option>
                <option value="rule">{t('compare.categoryRule')}</option>
                <option value="vision">{t('compare.categoryVision')}</option>
              </select>
            </div>
          </div>

          {/* Findings Comparison Table */}
          <section aria-labelledby="findings-diff-heading" className="bg-card border border-border rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between">
              <h2 id="findings-diff-heading" className="text-lg font-semibold">
                {t('compare.findingsBreakdown')} ({filteredFindings.length})
              </h2>
            </div>

            {filteredFindings.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                {t('compare.noMatchingFindings')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted">
                    <tr>
                      <th className="px-4 py-3 text-start font-medium">{t('compare.filterClassification')}</th>
                      <th className="px-4 py-3 text-start font-medium">{t('compare.wcagCriterion')}</th>
                      <th className="px-4 py-3 text-start font-medium">{t('compare.diagnostic')}</th>
                      <th className="px-4 py-3 text-start font-medium">{t('compare.url')}</th>
                      <th className="px-4 py-3 text-start font-medium">{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredFindings.map((f) => {
                      const badge = getClassificationBadge(f.status);
                      const BadgeIcon = badge.icon;
                      const localizedTitle = f.wcagId
                        ? getLocalizedIssueTitle(
                            {
                              source: f.category === 'vision' ? 'vision' : 'dom',
                              wcagId: f.wcagId,
                              message: f.title,
                              kind: f.category === 'vision' ? f.ruleId : undefined,
                            },
                            t,
                            locale
                          )
                        : getLocalizedFindingMessage(f.title, locale);
                      const rawDiagnostic =
                        f.targetFinding?.message || f.baseFinding?.message || f.title;
                      const localizedDiagnostic = getLocalizedFindingMessage(rawDiagnostic, locale);
                      return (
                        <tr key={`${f.fingerprint}-${f.status}`} className="hover:bg-muted/40">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${badge.cls}`}>
                              <BadgeIcon className="w-3.5 h-3.5" />
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap font-mono text-xs">
                            {f.wcagId || f.ruleId || '—'}
                          </td>
                          <td className="px-4 py-3 max-w-md">
                            <div className="font-medium">{localizedTitle}</div>
                            {localizedDiagnostic && localizedDiagnostic !== localizedTitle && (
                              <div className="text-xs text-muted-foreground mt-0.5">
                                {localizedDiagnostic}
                              </div>
                            )}
                            {f.selector && (
                              <div className="font-mono text-xs text-muted-foreground truncate mt-0.5" dir="ltr">
                                {f.selector}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs max-w-xs truncate" dir="ltr">
                            {f.pageUrl}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedFinding(f)}
                              className="text-primary hover:underline text-sm font-medium"
                            >
                              {t('compare.inspectComparison')}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Side-by-Side Detailed Finding Comparison Modal */}
      {selectedFinding && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="finding-compare-modal-title"
            className="bg-card border border-border rounded-lg w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 id="finding-compare-modal-title" className="text-xl font-bold">
                {t('compare.detailTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedFinding(null)}
                aria-label={t('common.close')}
                className="p-1.5 rounded-md hover:bg-muted"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border border-border rounded-md">
                <thead className="bg-muted">
                  <tr>
                    <th className="px-4 py-2 text-start font-medium w-1/5">{t('common.details')}</th>
                    <th className="px-4 py-2 text-start font-medium w-2/5">{t('compare.baselineColumn')}</th>
                    <th className="px-4 py-2 text-start font-medium w-2/5">{t('compare.latestColumn')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr>
                    <td className="px-4 py-2 font-medium">{t('compare.diagnostic')}</td>
                    <td className="px-4 py-2">
                      {selectedFinding.baseFinding
                        ? getLocalizedFindingMessage(selectedFinding.baseFinding.message || selectedFinding.title, locale)
                        : t('compare.notPresentInScan')}
                    </td>
                    <td className="px-4 py-2">
                      {selectedFinding.targetFinding
                        ? getLocalizedFindingMessage(selectedFinding.targetFinding.message || selectedFinding.title, locale)
                        : t('compare.notPresentInScan')}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium">{t('compare.severity')}</td>
                    <td className="px-4 py-2">
                      {selectedFinding.baseFinding?.severity
                        ? getLocalizedSeverity(selectedFinding.baseFinding.severity, locale)
                        : '—'}
                    </td>
                    <td className="px-4 py-2">
                      {selectedFinding.targetFinding?.severity
                        ? getLocalizedSeverity(selectedFinding.targetFinding.severity, locale)
                        : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium">{t('compare.howToVerify')}</td>
                    <td className="px-4 py-2">
                      {selectedFinding.baseFinding
                        ? getLocalizedRemediation(
                            {
                              wcagId: selectedFinding.wcagId,
                              ruleId: selectedFinding.ruleId,
                              howToVerify: selectedFinding.baseFinding.howToVerify,
                            },
                            locale
                          ) || '—'
                        : '—'}
                    </td>
                    <td className="px-4 py-2">
                      {selectedFinding.targetFinding
                        ? getLocalizedRemediation(
                            {
                              wcagId: selectedFinding.wcagId,
                              ruleId: selectedFinding.ruleId,
                              howToVerify: selectedFinding.targetFinding.howToVerify,
                            },
                            locale
                          ) || '—'
                        : '—'}
                    </td>
                  </tr>
                  {(selectedFinding.baseFinding?.screenshotUrl || selectedFinding.targetFinding?.screenshotUrl) && (
                    <tr>
                      <td className="px-4 py-2 font-medium">{t('compare.screenshotEvidence')}</td>
                      <td className="px-4 py-2 font-mono text-xs break-all" dir="ltr">
                        {selectedFinding.baseFinding?.screenshotUrl || '—'}
                      </td>
                      <td className="px-4 py-2 font-mono text-xs break-all" dir="ltr">
                        {selectedFinding.targetFinding?.screenshotUrl || '—'}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="px-4 py-2 font-medium">{t('compare.wcagCriterion')}</td>
                    <td className="px-4 py-2 font-mono text-xs">{selectedFinding.wcagId || selectedFinding.ruleId || '—'}</td>
                    <td className="px-4 py-2 font-mono text-xs">{selectedFinding.wcagId || selectedFinding.ruleId || '—'}</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium">{t('compare.url')}</td>
                    <td className="px-4 py-2 font-mono text-xs break-all" dir="ltr">
                      {selectedFinding.baseFinding ? selectedFinding.pageUrl : '—'}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs break-all" dir="ltr">
                      {selectedFinding.targetFinding ? selectedFinding.pageUrl : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium">{t('compare.selector')}</td>
                    <td className="px-4 py-2 font-mono text-xs break-all" dir="ltr">
                      {selectedFinding.baseFinding ? (selectedFinding.selector || '—') : '—'}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs break-all" dir="ltr">
                      {selectedFinding.targetFinding ? (selectedFinding.selector || '—') : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium">{t('compare.evidence')}</td>
                    <td className="px-4 py-2 font-mono text-xs whitespace-pre-wrap break-all" dir="ltr">
                      {selectedFinding.baseFinding?.evidence?.length
                        ? JSON.stringify(selectedFinding.baseFinding.evidence[0], null, 2)
                        : '—'}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs whitespace-pre-wrap break-all" dir="ltr">
                      {selectedFinding.targetFinding?.evidence?.length
                        ? JSON.stringify(selectedFinding.targetFinding.evidence[0], null, 2)
                        : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
