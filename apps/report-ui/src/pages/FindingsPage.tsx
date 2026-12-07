import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient } from '../lib/api';
import { Search, ExternalLink, AlertTriangle, X, FileText, Camera } from 'lucide-react';
import GlobalEntityScopeBanner from '../components/GlobalEntityScopeBanner';
import { getWCAGRuleDescription, type TechnicalEvidenceBundle } from '@raawi-x/core';
import { getLocalizedIssueTitle, getLocalizedIssueMessage } from '../utils/localization-helpers';
import { useClientPagination } from '../hooks/useClientPagination';
import TablePagination from '../components/TablePagination';
import { compareFindingsSeverity } from '../utils/finding-sorting';
import { TechnicalEvidencePanel } from '../components/TechnicalEvidencePanel';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { AlertBanner } from '../components/ui/AlertBanner';

interface Finding {
  id: string;
  occurrenceId?: string;
  parentFindingId?: string;
  occurrenceIndex?: number;
  ruleId: string;
  wcagId?: string;
  level?: string;
  severity?: string;
  status: string;
  confidence: string;
  message?: string;
  selector?: string | null;
  bbox?: {
    x: number;
    y: number;
    width: number;
    height: number;
    screenshotWidth?: number;
    screenshotHeight?: number;
  } | null;
  site?: string;
  scanId?: string;
  pageUrl?: string;
  pageNumber?: number;
  screenshotPath?: string;
  howToVerify?: string;
  evidence?: any[];
  metadata?: Record<string, unknown> | null;
  isHistoricalFallback?: boolean;
  technicalEvidence?: TechnicalEvidenceBundle | null;
  rule?: {
    name?: string;
    description?: string;
  };
}

export default function FindingsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const currentLanguage = i18n.language === 'ar' ? 'ar' : 'en';
  const [findings, setFindings] = useState<Finding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFinding, setSelectedFinding] = useState<Finding | null>(null);
  const [screenshotModal, setScreenshotModal] = useState<{
    url: string;
    finding: Finding;
    naturalWidth?: number;
    naturalHeight?: number;
  } | null>(null);
  const [scansForFilter, setScansForFilter] = useState<
    Array<{ scanId: string; hostname: string; startedAt: string }>
  >([]);
  const [filters, setFilters] = useState({
    site: searchParams.get('site') || '',
    scan: searchParams.get('scanId') || '',
    wcagId: searchParams.get('wcagId') || '',
    status: searchParams.get('status') || '',
    severity: searchParams.get('severity') || searchParams.get('level') || '',
    confidence: searchParams.get('confidence') || '',
    search: searchParams.get('q') || '',
  });

  useEffect(() => {
    const nextScan = searchParams.get('scanId') || '';
    const nextSite = searchParams.get('site') || '';
    const nextWcag = searchParams.get('wcagId') || '';
    const nextStatus = searchParams.get('status') || '';
    const nextSeverity = searchParams.get('severity') || searchParams.get('level') || '';
    const nextQ = searchParams.get('q') || '';
    setFilters((prev) => {
      if (
        prev.scan === nextScan &&
        prev.site === nextSite &&
        prev.wcagId === nextWcag &&
        prev.status === nextStatus &&
        prev.severity === nextSeverity &&
        prev.search === nextQ
      ) {
        return prev;
      }
      return {
        ...prev,
        scan: nextScan,
        site: nextSite,
        wcagId: nextWcag,
        status: nextStatus,
        severity: nextSeverity,
        search: nextQ,
      };
    });
  }, [searchParams]);

  useEffect(() => {
    fetchFindings();
  }, [filters]);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .getScans({ limit: 100 })
      .then((res) => {
        if (!cancelled) setScansForFilter(res.scans);
      })
      .catch(() => {
        if (!cancelled) setScansForFilter([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const scanSelectOptions = useMemo(() => {
    const byId = new Map<string, { scanId: string; hostname: string; startedAt: string }>();
    for (const s of scansForFilter) {
      byId.set(s.scanId, s);
    }
    if (filters.scan && !byId.has(filters.scan)) {
      byId.set(filters.scan, { scanId: filters.scan, hostname: '—', startedAt: '' });
    }
    if (selectedFinding?.scanId && !byId.has(selectedFinding.scanId)) {
      byId.set(selectedFinding.scanId, {
        scanId: selectedFinding.scanId,
        hostname: selectedFinding.site || '—',
        startedAt: '',
      });
    }
    return Array.from(byId.values());
  }, [scansForFilter, filters.scan, selectedFinding?.scanId, selectedFinding?.site]);

  const findingsPaginationKey = useMemo(() => JSON.stringify(filters), [filters]);
  const {
    page: findingPage,
    setPage: setFindingPage,
    pageSize: findingPageSize,
    setPageSize: setFindingPageSize,
    totalPages: findingTotalPages,
    total: findingListTotal,
    pageItems: pagedFindings,
  } = useClientPagination(findings, findingsPaginationKey);

  const fetchFindings = async () => {
    try {
      setLoading(true);
      const response = await apiClient.getFindings({
        site: filters.site || undefined,
        scanId: filters.scan || undefined,
        wcagId: filters.wcagId || undefined,
        status: filters.status || undefined,
        confidence: filters.confidence || undefined,
        limit: 500,
        offset: 0,
      });

      // Filter by severity/level if provided
      let filteredFindings = response.findings;
      if (filters.severity) {
        const sevLower = filters.severity.toLowerCase();
        filteredFindings = filteredFindings.filter((f) => {
          const fSev = (f.severity || '').toLowerCase();
          const fLevel = (f.level || '').toLowerCase();
          if (sevLower === 'critical') return fSev === 'critical';
          if (sevLower === 'serious' || sevLower === 'important') {
            return fSev === 'serious' || fSev === 'important' || fSev === 'high';
          }
          return fSev === sevLower || fLevel === sevLower;
        });
      }

      // Filter by search term if provided
      if (filters.search) {
        const searchLower = filters.search.toLowerCase();
        filteredFindings = filteredFindings.filter(
          (f) =>
            f.occurrenceId?.toLowerCase().includes(searchLower) ||
            f.message?.toLowerCase().includes(searchLower) ||
            f.wcagId?.toLowerCase().includes(searchLower) ||
            f.ruleId.toLowerCase().includes(searchLower) ||
            f.selector?.toLowerCase().includes(searchLower) ||
            f.pageUrl?.toLowerCase().includes(searchLower)
        );
      }
      // DGA-18: Severity-first sorting (Critical -> Serious/High -> Moderate -> Low -> Passed)
      filteredFindings.sort(compareFindingsSeverity);

      setFindings(filteredFindings);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch findings');
    } finally {
      setLoading(false);
    }
  };

  const getConfidenceColor = (confidence: string) => {
    switch (confidence) {
      case 'high':
        return 'text-emerald-700 dark:text-emerald-400';
      case 'medium':
        return 'text-yellow-600';
      case 'low':
        return 'text-red-600';
      default:
        return 'text-muted-foreground';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'fail':
        return 'bg-destructive text-destructive-foreground';
      case 'pass':
        return 'bg-green-600 text-white';
      case 'needs_review':
        return 'bg-yellow-600 text-white';
      default:
        return 'bg-muted text-muted-foreground';
    }
  };

  if (loading) {
    return (
      <PageContainer>
        <PageHeader
          title={t('unifiedReport.findingsWorkspaceTitle')}
          description={t('unifiedReport.findingsWorkspaceSubtitle')}
        />
        <LoadingSkeleton variant="table" rows={6} />
      </PageContainer>
    );
  }

  if (error) {
    return (
      <PageContainer>
        <PageHeader
          title={t('unifiedReport.findingsWorkspaceTitle')}
          description={t('unifiedReport.findingsWorkspaceSubtitle')}
        />
        <AlertBanner
          variant="error"
          message={error}
          action={
            <button
              type="button"
              onClick={fetchFindings}
              className="px-3 py-1.5 rounded-md bg-background border border-border text-xs font-medium text-foreground hover:bg-muted"
            >
              {t('common.retry')}
            </button>
          }
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title={t('unifiedReport.findingsWorkspaceTitle')}
        description={t('unifiedReport.findingsWorkspaceSubtitle')}
        breadcrumbs={[
          { label: t('nav.overview'), to: '/' },
          { label: t('nav.findings') },
        ]}
      />

      <GlobalEntityScopeBanner />

      {/* Filters */}
      <div className="bg-card border border-border rounded-lg p-4 space-y-4">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex-1 min-w-[200px]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                aria-label={t('common.search')}
                value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                placeholder={t('common.search')}
                className="w-full pl-10 pr-3 py-2 border border-input rounded-md bg-background"
              />
            </div>
          </div>
          <div>
            <select
              aria-label={t('findings.filterByScan')}
              value={filters.scan}
              onChange={(e) => setFilters({ ...filters, scan: e.target.value })}
              className="px-3 py-2 border border-input rounded-md bg-background min-w-[200px] max-w-[280px]"
              title={t('findings.filterByScan')}
            >
              <option value="">{t('findings.allScans')}</option>
              {scanSelectOptions.map((s) => (
                <option key={s.scanId} value={s.scanId}>
                  {s.scanId.length > 28 ? `${s.scanId.slice(0, 14)}…${s.scanId.slice(-10)}` : s.scanId} · {s.hostname}
                </option>
              ))}
            </select>
          </div>
          <div>
            <select
              aria-label={t('findings.site')}
              value={filters.site}
              onChange={(e) => setFilters({ ...filters, site: e.target.value })}
              className="px-3 py-2 border border-input rounded-md bg-background"
            >
              <option value="">{t('findings.site')}</option>
              {Array.from(new Set(scanSelectOptions.map((s) => s.hostname).filter(Boolean))).map((host) => (
                <option key={host} value={host}>
                  {host}
                </option>
              ))}
            </select>
          </div>
          <div>
            <select
              aria-label={t('findings.status')}
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              className="px-3 py-2 border border-input rounded-md bg-background"
            >
              <option value="">{t('findings.status')}</option>
              <option value="fail">{t('scans.failed')}</option>
              <option value="pass">{t('common.success')}</option>
              <option value="needs_review">{t('overview.needsReview')}</option>
            </select>
          </div>
          <div>
            <select
              aria-label={t('findings.severity') || 'Severity'}
              value={filters.severity}
              onChange={(e) => setFilters({ ...filters, severity: e.target.value })}
              className="px-3 py-2 border border-input rounded-md bg-background"
            >
              <option value="">{t('findings.severity') || 'Severity'}</option>
              <option value="critical">{t('severity.critical')}</option>
              <option value="serious">{t('severity.serious')}</option>
              <option value="moderate">{t('severity.moderate')}</option>
              <option value="minor">{t('severity.minor')}</option>
            </select>
          </div>
          <div>
            <select
              aria-label={t('findings.confidence')}
              value={filters.confidence}
              onChange={(e) => setFilters({ ...filters, confidence: e.target.value })}
              className="px-3 py-2 border border-input rounded-md bg-background"
            >
              <option value="">{t('findings.confidence')}</option>
              <option value="high">{t('findings.high')}</option>
              <option value="medium">{t('findings.medium')}</option>
              <option value="low">{t('findings.low')}</option>
            </select>
          </div>
          <div>
            <input
              type="text"
              aria-label={t('findings.wcagIdPlaceholder')}
              value={filters.wcagId}
              onChange={(e) => setFilters({ ...filters, wcagId: e.target.value })}
              placeholder={t('findings.wcagIdPlaceholder')}
              className="px-3 py-2 border border-input rounded-md bg-background"
            />
          </div>
        </div>
      </div>

      <div className={`grid grid-cols-1 ${selectedFinding ? 'lg:grid-cols-3' : ''} gap-6`}>
        {/* Findings List */}
        <div className={selectedFinding ? 'lg:col-span-1' : 'w-full'}>
          {findings.length === 0 ? (
            <div className="bg-card border border-border rounded-lg p-8 text-center">
              <AlertTriangle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-muted-foreground">{t('findings.noFindings')}</p>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <table className="w-full">
                <thead className="bg-muted">
                  <tr>
                    <th scope="col" className="px-6 py-3 text-start text-sm font-medium">{t('findings.wcagId')}</th>
                    <th scope="col" className="px-6 py-3 text-start text-sm font-medium">{t('findings.status')}</th>
                    <th scope="col" className="px-6 py-3 text-start text-sm font-medium">{t('findings.confidence')}</th>
                    <th scope="col" className="px-6 py-3 text-start text-sm font-medium">{t('findings.message')}</th>
                    <th scope="col" className="px-6 py-3 text-start text-sm font-medium">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagedFindings.map((finding) => (
                    <tr
                      key={finding.id}
                      className={`hover:bg-muted/50 ${selectedFinding?.id === finding.id ? 'bg-muted' : ''}`}
                    >
                      <td className="px-6 py-4">
                        <div>
                          <div className="font-medium">
                            {getLocalizedIssueTitle(finding, t, currentLanguage)}
                          </div>
                          {(() => {
                            const ruleDescription = getWCAGRuleDescription(finding.wcagId, currentLanguage);
                            if (finding.rule?.description || ruleDescription) {
                              return (
                                <div className="text-xs text-muted-foreground mt-1">{finding.rule?.description || ruleDescription}</div>
                              );
                            }
                            return null;
                          })()}
                          {finding.level && (
                            <div className="text-xs text-muted-foreground">{t('findings.level')} {finding.level}</div>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`px-2 py-1 rounded text-xs ${getStatusColor(finding.status)}`}>
                          {finding.status === 'fail' ? t('findings.statusFail') :
                            finding.status === 'pass' ? t('findings.statusPass') :
                              finding.status === 'needs_review' ? t('findings.statusNeedsReview') :
                                finding.status}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`text-sm ${getConfidenceColor(finding.confidence)}`}>
                          {t(`findings.${finding.confidence}` as any)}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm">
                        <div>{getLocalizedIssueMessage(finding.message, t) || '-'}</div>
                        {finding.selector && (
                          <code className="mt-1 inline-block max-w-[260px] truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                            {finding.selector}
                          </code>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <button
                          type="button"
                          onClick={() => setSelectedFinding(finding)}
                          aria-label={`${t('common.view')} ${getLocalizedIssueTitle(finding, t, currentLanguage)}`}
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
                page={findingPage}
                totalPages={findingTotalPages}
                totalItems={findingListTotal}
                pageSize={findingPageSize}
                onPageChange={setFindingPage}
                onPageSizeChange={setFindingPageSize}
              />
            </div>
          )}
        </div>

        {/* Finding Detail Panel */}
        {selectedFinding && (
          <div className="lg:col-span-2 bg-card border border-border rounded-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold">{t('findings.detailsTitle')}</h2>
              <button
                onClick={() => setSelectedFinding(null)}
                className="text-muted-foreground hover:text-foreground"
                aria-label={t('common.close')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(selectedFinding.scanId || selectedFinding.site) && (
              <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-3 mb-4">
                <div className="text-sm space-y-1.5">
                  {selectedFinding.scanId ? (
                    <div>
                      <span className="text-muted-foreground">{t('findings.scanContext')}</span>
                      <div className="mt-1">
                        <code className="text-xs bg-background border border-border px-2 py-1 rounded break-all">
                          {selectedFinding.scanId}
                        </code>
                      </div>
                    </div>
                  ) : null}
                  {selectedFinding.site ? (
                    <div>
                      <span className="text-muted-foreground">{t('findings.site')}: </span>
                      <span className="text-foreground">{selectedFinding.site}</span>
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedFinding.scanId ? (
                    <>
                      <button
                        type="button"
                        onClick={() => navigate(`/scans/${encodeURIComponent(selectedFinding.scanId!)}`)}
                        className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                      >
                        <FileText className="w-4 h-4 shrink-0" aria-hidden />
                        {t('findings.openScanReport')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFindingPage(1);
                          setFilters((f) => ({ ...f, scan: selectedFinding.scanId! }));
                        }}
                        className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-border bg-background text-sm font-medium hover:bg-muted/80"
                      >
                        {t('findings.filterToThisScan')}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            )}

            <dl className="space-y-4">
              <div>
                <dt className="text-sm font-medium text-muted-foreground">{t('findings.wcagId')}</dt>
                <dd className="mt-1">
                  <code className="text-sm bg-muted px-2 py-1 rounded">
                    {getLocalizedIssueTitle(selectedFinding, t, currentLanguage)}
                  </code>
                  {(() => {
                    const ruleDescription = getWCAGRuleDescription(selectedFinding.wcagId, currentLanguage);
                    if (selectedFinding.rule?.description || ruleDescription) {
                      return (
                        <div className="text-sm text-muted-foreground mt-1">
                          {selectedFinding.rule?.description || ruleDescription}
                        </div>
                      );
                    }
                    return null;
                  })()}
                </dd>
              </div>

              <div>
                <dt className="text-sm font-medium text-muted-foreground">{t('findings.status')}</dt>
                <dd className="mt-1">
                  <span className={`px-2 py-1 rounded text-sm ${getStatusColor(selectedFinding.status)}`}>
                    {selectedFinding.status === 'fail' ? t('findings.statusFail') :
                      selectedFinding.status === 'pass' ? t('findings.statusPass') :
                        selectedFinding.status === 'needs_review' ? t('findings.statusNeedsReview') :
                          selectedFinding.status}
                  </span>
                </dd>
              </div>

              <div>
                <dt className="text-sm font-medium text-muted-foreground">{t('findings.confidence')}</dt>
                <dd className="mt-1">
                  <span className={`text-sm ${getConfidenceColor(selectedFinding.confidence)}`}>
                    {t(`findings.${selectedFinding.confidence}` as any)}
                  </span>
                </dd>
              </div>

              {selectedFinding.message && (
                <div>
                  <dt className="text-sm font-medium text-muted-foreground">{t('findings.message')}</dt>
                  <dd className="mt-1">{getLocalizedIssueMessage(selectedFinding.message, t)}</dd>
                </div>
              )}

              {selectedFinding.pageUrl && (
                <div>
                  <dt className="text-sm font-medium text-muted-foreground">{t('findings.pageUrl')}</dt>
                  <dd className="mt-1">
                    <a
                      href={selectedFinding.pageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline flex items-center gap-1"
                    >
                      {selectedFinding.pageUrl}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </dd>
                </div>
              )}

              {selectedFinding.selector && (
                <div>
                  <dt className="text-sm font-medium text-muted-foreground">{t('findings.selector')}</dt>
                  <dd className="mt-1">
                    <code className="text-xs font-mono bg-muted px-2 py-1 rounded break-all">
                      {selectedFinding.selector}
                    </code>
                  </dd>
                </div>
              )}

              {selectedFinding.howToVerify && (
                <div>
                  <dt className="text-sm font-medium text-muted-foreground">{t('findings.howToVerify')}</dt>
                  <dd className="mt-1 text-sm">{selectedFinding.howToVerify === 'HTML content not available for this page' ? t('scanMonitor.htmlContentNotAvailable') || 'HTML content not available for this page' : selectedFinding.howToVerify}</dd>
                </div>
              )}

              {(selectedFinding.screenshotPath || (selectedFinding.scanId && selectedFinding.pageNumber)) && (
                <div>
                  <dt className="text-sm font-medium text-muted-foreground">{t('findings.evidence')} (Screenshot)</dt>
                  <dd className="mt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
                        const scanId = selectedFinding.scanId || '';
                        const rel = (selectedFinding.screenshotPath || `pages/${selectedFinding.pageNumber || 1}/screenshot.png`).replace(/\\/g, '/');
                        const artifactIdx = rel.indexOf('pages/');
                        const subPath = artifactIdx >= 0 ? rel.slice(artifactIdx) : rel;
                        const rawUrl = rel.startsWith('http')
                          ? rel
                          : `${apiUrl}/api/scan/${encodeURIComponent(scanId)}/artifact/${subPath}`;
                        const token = localStorage.getItem('raawix_token') || localStorage.getItem('token');
                        const resp = await fetch(rawUrl, {
                          headers: token ? { Authorization: `Bearer ${token}` } : {},
                        }).catch(() => null);
                        if (resp && resp.ok) {
                          const blob = await resp.blob();
                          const blobUrl = URL.createObjectURL(blob);
                          setScreenshotModal({ url: blobUrl, finding: selectedFinding });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-background hover:bg-muted text-sm font-medium text-primary"
                    >
                      <Camera className="w-4 h-4" />
                      {t('findings.viewScreenshotEvidence')}
                    </button>
                  </dd>
                </div>
              )}

              {selectedFinding.evidence && selectedFinding.evidence.length > 0 && (
                <div className="pt-4 border-t border-border">
                  <h3 className="font-medium mb-2">{t('findings.evidence')}</h3>
                  <div className="space-y-2">
                    {selectedFinding.evidence.map((evidence: any, idx: number) => (
                      <div key={idx} className="bg-muted p-3 rounded text-sm">
                        {evidence.description && (
                          <div className="font-medium mb-1">{evidence.description}</div>
                        )}
                        {evidence.selector && (
                          <div className="text-xs font-mono text-muted-foreground mb-1">
                            {t('findings.selector')}: {evidence.selector}
                          </div>
                        )}
                        {evidence.value && (
                          <div className="text-xs font-mono bg-background p-2 rounded mt-1 overflow-auto max-h-32">
                            {evidence.value.substring(0, 500)}
                            {evidence.value.length > 500 && '...'}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-border">
                <h3 className="font-medium mb-2">
                  {currentLanguage === 'ar' ? 'الأدلة التقنية وتشخيص المطور' : 'Technical Evidence & Developer Diagnostics'}
                </h3>
                <TechnicalEvidencePanel
                  occurrenceId={selectedFinding.occurrenceId || selectedFinding.id}
                  parentFindingId={selectedFinding.parentFindingId}
                  wcagId={selectedFinding.wcagId}
                  ruleId={selectedFinding.ruleId}
                  severity={selectedFinding.severity}
                  status={selectedFinding.status}
                  pageUrl={selectedFinding.pageUrl || ''}
                  selector={selectedFinding.selector}
                  diagnostic={getLocalizedIssueMessage(
                    selectedFinding.message || selectedFinding.ruleId,
                    t
                  )}
                  screenshotPath={selectedFinding.screenshotPath}
                  bbox={selectedFinding.bbox}
                  bundle={selectedFinding.technicalEvidence}
                  locale={currentLanguage}
                />
              </div>
            </dl>
          </div>
        )}
      </div>

      {screenshotModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setScreenshotModal(null)}
        >
          <div
            className="relative max-w-5xl w-full max-h-[90vh] overflow-auto rounded-lg bg-card border border-border p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-semibold text-base truncate">
                  {getLocalizedIssueTitle(screenshotModal.finding, t, currentLanguage)}
                </h3>
                {screenshotModal.finding.selector && (
                  <code className="text-xs font-mono text-muted-foreground break-all">
                    {screenshotModal.finding.selector}
                  </code>
                )}
              </div>
              <button
                type="button"
                onClick={() => setScreenshotModal(null)}
                aria-label={t('common.close')}
                className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="relative inline-block bg-muted/30 rounded overflow-visible">
              <img
                src={screenshotModal.url}
                alt={screenshotModal.finding.selector || 'Screenshot evidence'}
                className="max-w-full max-h-[75vh] w-auto h-auto block rounded"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    setScreenshotModal((prev) =>
                      prev
                        ? { ...prev, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight }
                        : null
                    );
                  }
                }}
              />
              {screenshotModal.finding.bbox && (() => {
                const bbox = screenshotModal.finding.bbox;
                const refW = bbox.screenshotWidth || screenshotModal.naturalWidth || 1280;
                const refH = bbox.screenshotHeight || screenshotModal.naturalHeight || 720;
                if (bbox.x < 0 || bbox.y < 0 || bbox.x + bbox.width > refW + 8 || bbox.y + bbox.height > refH + 8) {
                  return null;
                }
                const leftPct = Math.max(0, Math.min(95, (bbox.x / refW) * 100));
                const topPct = Math.max(0, Math.min(95, (bbox.y / refH) * 100));
                const labelText = `${screenshotModal.finding.wcagId ? `WCAG ${screenshotModal.finding.wcagId}` : screenshotModal.finding.ruleId}`;
                return (
                  <div
                    className="pointer-events-none absolute border-2 border-red-600 bg-transparent rounded-[2px] shadow-[0_0_0_1px_rgba(255,255,255,0.85)]"
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      width: `${Math.max(2, Math.min(100, (bbox.width / refW) * 100))}%`,
                      height: `${Math.max(2, Math.min(100, (bbox.height / refH) * 100))}%`,
                    }}
                  >
                    <span
                      dir="ltr"
                      className={`absolute ${topPct >= 4 ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${leftPct > 75 ? 'right-0' : 'left-0'} whitespace-nowrap w-max bg-red-600 text-white text-[11px] font-semibold leading-tight px-2 py-0.5 rounded shadow-md`}
                    >
                      {labelText}
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  );
}

