import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { SectionHeader } from '../components/ui/SectionHeader';
import { Tabs } from '../components/ui/Tabs';
import { compareFindingsSeverity } from '../utils/finding-sorting';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { SeverityBadge } from '../components/ui/SeverityBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { AlertBanner } from '../components/ui/AlertBanner';
import { useToast } from '../components/ui/Toast';
import { useLanguage } from '../hooks/useLanguage';
import { formatDate, formatDateTime } from '../utils/date-format';
import { getScanDisplayName } from '../utils/scan-display';
import {
  Globe,
  GitCompare,
  PlusCircle,
  ScanSearch,
  AlertTriangle,
  FileText,
  Map as MapIcon,
  Download,
} from 'lucide-react';

interface SiteDetailRecord {
  id: string;
  domain: string;
  createdAt: string;
  lastScan?: {
    scanId: string;
    completedAt: string;
    totalPages: number;
    aFailures: number;
    aaFailures: number;
  };
  totalScans: number;
  issueSummary: {
    total: number;
    critical: number;
    important: number;
  };
}

export default function WebsiteDetailPage() {
  const { siteId } = useParams<{ siteId: string }>();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [site, setSite] = useState<SiteDetailRecord | null>(null);
  const [scans, setScans] = useState<any[]>([]);
  const [findings, setFindings] = useState<any[]>([]);
  const [maps, setMaps] = useState<any[]>([]);
  const [latestComparison, setLatestComparison] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  useEffect(() => {
    loadWebsiteData();
  }, [siteId]);

  const loadWebsiteData = async () => {
    try {
      setLoading(true);
      const sitesRes = await apiClient.getSites();
      const matched = sitesRes.sites.find((s) => s.id === siteId) || null;
      setSite(matched);

      if (matched) {
        const [scansRes, findingsRes, mapsRes] = await Promise.all([
          apiClient.getScans({ hostname: matched.domain, limit: 50 }).catch(() => ({ scans: [] })),
          apiClient.getFindings({ site: matched.domain, limit: 50 }).catch(() => ({ findings: [] })),
          apiClient.getAssistiveMaps().catch(() => ({ maps: [] })),
        ]);
        const loadedScans = scansRes.scans || [];
        setScans(loadedScans);
        setFindings(findingsRes.findings || []);
        setMaps(
          (mapsRes.maps || []).filter((m: any) =>
            (m.domain || m.canonicalUrl || m.url || '')
              .toLowerCase()
              .includes(matched.domain.toLowerCase())
          )
        );

        const completed = loadedScans.filter((s: any) => s.status === 'completed');
        if (completed.length >= 2) {
          const cmp = await apiClient
            .compareScans(completed[1].scanId, completed[0].scanId)
            .catch(() => null);
          setLatestComparison(cmp);
        } else {
          setLatestComparison(null);
        }
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load website details');
    } finally {
      setLoading(false);
    }
  };

  const completedScans = useMemo(
    () => scans.filter((s) => s.status === 'completed'),
    [scans]
  );

  const priorityFindings = useMemo(() => {
    const actionable = findings.filter((f) => f.status === 'fail' || f.status === 'needs_review');
    return [...actionable].sort(compareFindingsSeverity).slice(0, 5);
  }, [findings]);

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExport = async (
    scanId: string,
    kind: 'executive' | 'technical' | 'excel'
  ) => {
    const key = `${scanId}-${kind}`;
    try {
      setExportingKey(key);
      const locale = language === 'ar' ? 'ar' : 'en';
      if (kind === 'excel') {
        const blob = await apiClient.exportExcel(scanId, locale);
        triggerDownload(blob, `raawi-report-${scanId}-${locale}.xlsx`);
      } else {
        const blob = await apiClient.exportPDF(scanId, locale, kind);
        triggerDownload(blob, `raawi-${kind}-${scanId}-${locale}.pdf`);
      }
      showToast(t('reportsCenter.downloadSuccess'), 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t('reportsCenter.downloadError'),
        'error'
      );
    } finally {
      setExportingKey(null);
    }
  };

  if (loading) {
    return (
      <PageContainer>
        <LoadingSkeleton variant="detail" rows={6} />
      </PageContainer>
    );
  }

  if (error) {
    return (
      <PageContainer>
        <AlertBanner variant="error" message={error} />
      </PageContainer>
    );
  }

  if (!site) {
    return (
      <PageContainer>
        <EmptyState
          icon={Globe}
          title={t('websiteDetail.notFound')}
          description={t('websiteDetail.notFoundDesc')}
          action={
            <button
              type="button"
              onClick={() => navigate('/sites')}
              className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium"
            >
              {t('websiteDetail.backToWebsites')}
            </button>
          }
        />
      </PageContainer>
    );
  }

  const scanColumns: DataTableColumn<any>[] = [
    {
      id: 'status',
      header: t('scans.status'),
      accessor: (row) => <StatusBadge status={row.status} />,
    },
    {
      id: 'scanId',
      header: t('reportsCenter.colScan'),
      accessor: (row) => (
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-medium text-sm text-foreground truncate max-w-xs">
            {getScanDisplayName(
              { ...row, hostname: row.hostname || site.domain },
              language === 'ar' ? 'ar' : 'en'
            )}
          </span>
          <code className="text-[11px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded w-fit" dir="ltr">
            {row.scanId}
          </code>
        </div>
      ),
    },
    {
      id: 'startedAt',
      header: t('scans.startedAt'),
      accessor: (row) => (
        <span className="text-sm text-muted-foreground">
          {formatDateTime(
            row.startedAt,
            language === 'ar' ? 'ar' : 'en',
            t('scans.startTimeUnavailable')
          )}
        </span>
      ),
    },
    {
      id: 'pages',
      header: t('scans.pages'),
      align: 'center',
      accessor: (row) => <span>{row.summary?.totalPages ?? '-'}</span>,
    },
    {
      id: 'actions',
      header: t('common.actions'),
      align: 'end',
      accessor: (row) => (
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate(`/scans/${row.scanId}`)}
            className="text-primary hover:underline text-sm font-medium"
          >
            {t('common.view')}
          </button>
          <button
            type="button"
            onClick={() => navigate(`/findings?scanId=${row.scanId}`)}
            className="text-primary hover:underline text-sm"
          >
            {t('findings.title')}
          </button>
        </div>
      ),
    },
  ];

  const findingColumns: DataTableColumn<any>[] = [
    {
      id: 'severity',
      header: t('findings.severity') || 'Severity',
      accessor: (row) => <SeverityBadge severity={row.severity || 'moderate'} />,
    },
    {
      id: 'status',
      header: t('common.status'),
      accessor: (row) => <StatusBadge status={row.status} />,
    },
    {
      id: 'wcag',
      header: 'WCAG',
      accessor: (row) => (
        <span className="text-xs font-mono" dir="ltr">
          {row.wcagId || row.ruleId} {row.level ? `(${row.level})` : ''}
        </span>
      ),
    },
    {
      id: 'message',
      header: t('findings.description') || 'Issue',
      accessor: (row) => (
        <span className="text-sm text-foreground line-clamp-2 max-w-md">
          {row.message || row.ruleId}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('common.actions'),
      align: 'end',
      accessor: (row) => (
        <button
          type="button"
          onClick={() =>
            navigate(
              `/findings?site=${encodeURIComponent(site.domain)}${
                row.scanId ? `&scanId=${encodeURIComponent(row.scanId)}` : ''
              }`
            )
          }
          className="text-primary hover:underline text-sm font-medium"
        >
          {t('common.details')}
        </button>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={site.domain}
        description={t('sites.subtitle')}
        breadcrumbs={[
          { label: t('nav.overview'), to: '/' },
          { label: t('nav.websites'), to: '/sites' },
          { label: site.domain },
        ]}
        secondaryActions={
          <button
            type="button"
            onClick={() => navigate(`/sites/${site.id}/compare`)}
            className="px-3.5 py-2 rounded-md border border-border bg-card text-sm font-medium text-foreground hover:bg-muted inline-flex items-center gap-2"
          >
            <GitCompare className="w-4 h-4" aria-hidden="true" />
            <span>{t('compare.compareScans')}</span>
          </button>
        }
        actions={
          <button
            type="button"
            onClick={() => navigate(`/scans/new?domain=${encodeURIComponent(site.domain)}`)}
            className="bg-primary text-primary-foreground px-4 py-2 rounded-md hover:bg-primary/90 inline-flex items-center gap-2 text-sm font-medium"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            <span>{t('websiteDetail.startScan')}</span>
          </button>
        }
        tabs={
          <Tabs
            idPrefix="website-detail"
            ariaLabel={t('websiteDetail.title', 'Website details sections')}
            activeId={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'overview', label: t('websiteDetail.overviewTab'), icon: Globe },
              { id: 'scans', label: t('websiteDetail.scansTab'), count: scans.length, icon: ScanSearch },
              { id: 'findings', label: t('websiteDetail.findingsTab'), count: findings.length, icon: AlertTriangle },
              { id: 'reports', label: t('websiteDetail.reportsTab'), count: completedScans.length, icon: FileText },
              { id: 'assistiveMaps', label: t('websiteDetail.assistiveMapsTab'), count: maps.length, icon: MapIcon },
            ]}
          />
        }
      />

      <div
        role="tabpanel"
        id={`website-detail-panel-${activeTab}`}
        aria-labelledby={`website-detail-tab-${activeTab}`}
        tabIndex={0}
      >
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Accessibility Health & Scan Coverage Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-card border border-border rounded-lg p-5">
              <div className="text-sm text-muted-foreground">{t('sites.totalScans')}</div>
              <div className="text-2xl font-bold mt-1">{site.totalScans}</div>
              <div className="text-xs text-muted-foreground mt-1">
                {completedScans.length} {t('websiteDetail.completedScansCount')}
              </div>
            </div>
            <div className="bg-card border border-border rounded-lg p-5">
              <div className="text-sm text-muted-foreground">{t('sites.issueSummary')}</div>
              <div className="text-2xl font-bold mt-1">{site.issueSummary.total}</div>
              <div className="text-xs text-destructive mt-1">
                {site.issueSummary.critical} {t('unifiedReport.severityCritical')} ·{' '}
                {site.issueSummary.important} {t('severity.important')}
              </div>
            </div>
            <div className="bg-card border border-border rounded-lg p-5">
              <div className="text-sm text-muted-foreground">{t('websiteDetail.latestScanStatus')}</div>
              <div className="text-base font-semibold mt-1">
                {site.lastScan
                  ? formatDate(
                      site.lastScan.completedAt,
                      language === 'ar' ? 'ar' : 'en',
                      t('common.dateUnavailable')
                    )
                  : '-'}
              </div>
              {site.lastScan ? (
                <div className="text-xs text-muted-foreground mt-1">
                  {site.lastScan.totalPages} {t('websiteDetail.pagesLatestScan')} · A:{' '}
                  {site.lastScan.aFailures} · AA: {site.lastScan.aaFailures}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground mt-1">{t('websiteDetail.noScansYet')}</div>
              )}
            </div>
            <div className="bg-card border border-border rounded-lg p-5">
              <div className="text-sm text-muted-foreground">{t('websiteDetail.scanCoverage')}</div>
              <div className="text-2xl font-bold mt-1">{maps.length}</div>
              <div className="text-xs text-muted-foreground mt-1">
                {t('websiteDetail.assistiveMapsTab')}
              </div>
            </div>
          </div>

          {/* Recent Scan Activity & Priority Findings */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <SectionHeader
                title={t('websiteDetail.recentScanActivity')}
                actions={
                  scans.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('scans')}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {t('websiteDetail.viewAll')}
                    </button>
                  ) : undefined
                }
              />
              {scans.length === 0 ? (
                <EmptyState
                  icon={ScanSearch}
                  title={t('websiteDetail.noScansYet')}
                  className="border-0 p-6"
                />
              ) : (
                <div className="divide-y divide-border">
                  {scans.slice(0, 5).map((scan) => (
                    <div
                      key={scan.scanId}
                      onClick={() => navigate(`/scans/${scan.scanId}`)}
                      className="py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-muted/40 px-2 rounded transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-foreground truncate">
                          {getScanDisplayName(
                            { ...scan, hostname: scan.hostname || site.domain },
                            language === 'ar' ? 'ar' : 'en'
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {formatDateTime(
                            scan.startedAt,
                            language === 'ar' ? 'ar' : 'en',
                            t('scans.startTimeUnavailable')
                          )}
                          {scan.summary ? ` · ${scan.summary.totalPages} ${t('scans.pages')}` : ''}
                        </div>
                      </div>
                      <StatusBadge status={scan.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <SectionHeader
                title={t('websiteDetail.priorityFindings')}
                actions={
                  findings.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('findings')}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {t('websiteDetail.viewAll')}
                    </button>
                  ) : undefined
                }
              />
              {priorityFindings.length === 0 ? (
                <EmptyState
                  icon={AlertTriangle}
                  title={t('websiteDetail.noFindingsYet')}
                  className="border-0 p-6"
                />
              ) : (
                <div className="divide-y divide-border">
                  {priorityFindings.map((f) => (
                    <div
                      key={f.occurrenceId || f.id}
                      onClick={() =>
                        navigate(
                          `/findings?site=${encodeURIComponent(site.domain)}${
                            f.scanId ? `&scanId=${encodeURIComponent(f.scanId)}` : ''
                          }`
                        )
                      }
                      className="py-3 flex items-start justify-between gap-3 cursor-pointer hover:bg-muted/40 px-2 rounded transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <SeverityBadge severity={f.severity || 'moderate'} />
                          <span className="text-xs font-mono text-muted-foreground" dir="ltr">
                            {f.wcagId || f.ruleId}
                          </span>
                        </div>
                        <p className="text-sm text-foreground line-clamp-1">{f.message || f.ruleId}</p>
                      </div>
                      <StatusBadge status={f.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Latest Scan Changes & Available Reports */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <SectionHeader
                title={t('websiteDetail.latestScanChanges')}
                actions={
                  completedScans.length >= 2 ? (
                    <button
                      type="button"
                      onClick={() => navigate(`/sites/${site.id}/compare`)}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {t('compare.compareScans')}
                    </button>
                  ) : undefined
                }
              />
              {!latestComparison?.summary ? (
                <EmptyState
                  icon={GitCompare}
                  title={t('websiteDetail.needsTwoScans')}
                  className="border-0 p-6"
                />
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-md bg-destructive/10 border border-destructive/20 text-center">
                    <div className="text-lg font-bold text-destructive">
                      +{latestComparison.summary.newCount}
                    </div>
                    <div className="text-xs text-muted-foreground">{t('websiteDetail.newIssues')}</div>
                  </div>
                  <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-center">
                    <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      -{latestComparison.summary.resolvedCount}
                    </div>
                    <div className="text-xs text-muted-foreground">{t('websiteDetail.resolvedIssues')}</div>
                  </div>
                  <div className="p-3 rounded-md bg-muted border border-border text-center">
                    <div className="text-lg font-bold text-foreground">
                      {latestComparison.summary.persistentCount}
                    </div>
                    <div className="text-xs text-muted-foreground">{t('websiteDetail.persistentIssues')}</div>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-card border border-border rounded-lg p-5 space-y-4">
              <SectionHeader
                title={t('websiteDetail.availableReports')}
                actions={
                  completedScans.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('reports')}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {t('websiteDetail.viewAll')}
                    </button>
                  ) : undefined
                }
              />
              {completedScans.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title={t('reportsCenter.noCompletedScans')}
                  className="border-0 p-6"
                />
              ) : (
                <div className="space-y-3">
                  <div className="text-xs text-muted-foreground">
                    <code className="bg-muted px-2 py-0.5 rounded me-2" dir="ltr">
                      {completedScans[0].scanId}
                    </code>
                    {formatDateTime(
                      completedScans[0].completedAt || completedScans[0].startedAt,
                      language === 'ar' ? 'ar' : 'en',
                      t('scans.startTimeUnavailable')
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={exportingKey === `${completedScans[0].scanId}-executive`}
                      onClick={() => handleExport(completedScans[0].scanId, 'executive')}
                      className="px-3 py-1.5 rounded-md border border-border text-xs font-medium hover:bg-muted inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('reportsCenter.executivePdf')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingKey === `${completedScans[0].scanId}-technical`}
                      onClick={() => handleExport(completedScans[0].scanId, 'technical')}
                      className="px-3 py-1.5 rounded-md border border-border text-xs font-medium hover:bg-muted inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('reportsCenter.technicalPdf')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingKey === `${completedScans[0].scanId}-excel`}
                      onClick={() => handleExport(completedScans[0].scanId, 'excel')}
                      className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('reportsCenter.excelWorkbook')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'scans' && (
        <DataTable
          ariaLabel={t('websiteDetail.scansTab')}
          data={scans}
          columns={scanColumns}
          rowKey={(row) => row.scanId}
          emptyState={{ icon: ScanSearch, title: t('websiteDetail.noScansYet') }}
        />
      )}

      {activeTab === 'findings' && (
        <DataTable
          data={findings}
          columns={findingColumns}
          rowKey={(row) => row.occurrenceId || row.id}
          emptyState={{ icon: AlertTriangle, title: t('websiteDetail.noFindingsYet') }}
        />
      )}

      {activeTab === 'reports' && (
        completedScans.length === 0 ? (
          <EmptyState icon={FileText} title={t('reportsCenter.noCompletedScans')} />
        ) : (
          <div className="space-y-3">
            <AlertBanner variant="info" message={t('reportsCenter.onDemandNotice')} />
            <div className="bg-card border border-border rounded-lg divide-y divide-border">
              {completedScans.map((scan) => (
                <div
                  key={scan.scanId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <code className="text-xs bg-muted px-2 py-0.5 rounded" dir="ltr">
                      {scan.scanId}
                    </code>
                    <div className="text-xs text-muted-foreground mt-1">
                      {formatDateTime(
                        scan.completedAt || scan.startedAt,
                        language === 'ar' ? 'ar' : 'en',
                        t('scans.startTimeUnavailable')
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={exportingKey === `${scan.scanId}-executive`}
                      onClick={() => handleExport(scan.scanId, 'executive')}
                      className="px-3 py-1.5 rounded-md border border-border text-xs font-medium hover:bg-muted inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('reportsCenter.executivePdf')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingKey === `${scan.scanId}-technical`}
                      onClick={() => handleExport(scan.scanId, 'technical')}
                      className="px-3 py-1.5 rounded-md border border-border text-xs font-medium hover:bg-muted inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('reportsCenter.technicalPdf')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingKey === `${scan.scanId}-excel`}
                      onClick={() => handleExport(scan.scanId, 'excel')}
                      className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('reportsCenter.excelWorkbook')}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      )}

      {activeTab === 'assistiveMaps' && (
        maps.length === 0 ? (
          <EmptyState icon={MapIcon} title={t('websiteDetail.noMapsYet')} />
        ) : (
          <div className="bg-card border border-border rounded-lg divide-y divide-border">
            {maps.map((m: any) => (
              <div key={m.id} className="p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate" dir="ltr">
                    {m.canonicalUrl || m.url || m.domain}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {formatDateTime(
                      m.generatedAt || m.createdAt,
                      language === 'ar' ? 'ar' : 'en',
                      t('common.dateUnavailable')
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/assistive-maps')}
                  className="text-primary hover:underline text-sm font-medium shrink-0"
                >
                  {t('common.view')}
                </button>
              </div>
            ))}
          </div>
        )
      )}
      </div>
    </PageContainer>
  );
}
