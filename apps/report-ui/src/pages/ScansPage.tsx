import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { ScanSearch, PlusCircle, Copy, Check, ExternalLink } from 'lucide-react';
import GlobalEntityScopeBanner from '../components/GlobalEntityScopeBanner';
import { useClientPagination } from '../hooks/useClientPagination';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { TableToolbar } from '../components/ui/TableToolbar';
import { FilterBar, FilterSelect, FilterDateInput } from '../components/ui/FilterBar';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Modal } from '../components/ui/Modal';
import { Tabs } from '../components/ui/Tabs';
import { useLanguage } from '../hooks/useLanguage';
import { useToast } from '../components/ui/Toast';
import { formatDateTime } from '../utils/date-format';
import { getScanDisplayName } from '../utils/scan-display';

interface Scan {
  scanId: string;
  name?: string | null;
  seedUrl: string;
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'canceled' | 'discovering' | 'awaiting_selection' | 'expired';
  startedAt: string;
  completedAt?: string;
  hostname: string;
  summary?: {
    totalPages: number;
    aFailures: number;
    aaFailures: number;
  };
}

export default function ScansPage() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const locale = language === 'ar' ? 'ar' : 'en';
  const { showToast } = useToast();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleCopy = (e: React.MouseEvent, value: string, key: string) => {
    e.stopPropagation();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value).catch(() => {});
    }
    setCopiedKey(key);
    showToast(t('common.copied') || 'Copied', 'success');
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };
  const [searchParams, setSearchParams] = useSearchParams();

  const [scans, setScans] = useState<Scan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [submittingScan, setSubmittingScan] = useState(false);
  const modalSeedUrlRef = useRef<HTMLInputElement>(null);

  const [filters, setFilters] = useState({
    status: searchParams.get('status') || '',
    domain: searchParams.get('hostname') || '',
    dateFrom: searchParams.get('dateFrom') || '',
    dateTo: searchParams.get('dateTo') || '',
  });

  // Sync URL ?hostname= / ?status= changes into filters
  useEffect(() => {
    const urlHostname = searchParams.get('hostname') || '';
    const urlStatus = searchParams.get('status') || '';
    setFilters((prev) => {
      if (prev.domain === urlHostname && prev.status === urlStatus) return prev;
      return { ...prev, domain: urlHostname, status: urlStatus };
    });
  }, [searchParams]);

  const [showStartScanModal, setShowStartScanModal] = useState(false);
  const [scanFormData, setScanFormData] = useState({
    entityId: '',
    propertyId: '',
    seedUrl: '',
    maxPages: 25,
    maxDepth: 2,
  });
  const [availableEntities, setAvailableEntities] = useState<Array<{ id: string; nameEn: string }>>([]);
  const [availableProperties, setAvailableProperties] = useState<
    Array<{ id: string; domain: string; displayNameEn?: string }>
  >([]);

  useEffect(() => {
    fetchScans();
  }, [filters]);

  const [statusTab, setStatusTab] = useState<'all' | 'active' | 'completed' | 'failed'>('all');

  const tabFilteredScans = useMemo(() => {
    if (statusTab === 'all') return scans;
    if (statusTab === 'active') {
      return scans.filter((s) =>
        ['queued', 'discovering', 'running', 'paused'].includes(s.status)
      );
    }
    return scans.filter((s) => s.status === statusTab);
  }, [scans, statusTab]);

  const scansPaginationKey = useMemo(
    () => `${statusTab}-${JSON.stringify(filters)}`,
    [statusTab, filters]
  );
  const {
    page: scanPage,
    setPage: setScanPage,
    pageSize: scanPageSize,
    setPageSize: setScanPageSize,
    totalPages: scanTotalPages,
    total: scanListTotal,
    pageItems: pagedScans,
  } = useClientPagination(tabFilteredScans, scansPaginationKey);

  useEffect(() => {
    if (showStartScanModal) {
      fetchEntitiesForScan();
    }
  }, [showStartScanModal, scanFormData.entityId]);

  const fetchScans = async () => {
    try {
      setLoading(true);
      const response = await apiClient.getScans({
        status: filters.status || undefined,
        hostname: filters.domain || undefined,
        scanContext: 'ON_THE_FLY',
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        limit: 50,
        offset: 0,
      });
      setScans(response.scans.map((s: any) => ({ ...s, status: s.status as Scan['status'] })));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch scans');
    } finally {
      setLoading(false);
    }
  };

  const fetchEntitiesForScan = async () => {
    try {
      const response = await apiClient.getEntities();
      setAvailableEntities(response.entities);

      if (scanFormData.entityId) {
        const propertiesResponse = await apiClient.getProperties({ entityId: scanFormData.entityId });
        setAvailableProperties(propertiesResponse.properties);
      } else {
        setAvailableProperties([]);
      }
    } catch (err) {
      console.error('Failed to fetch entities:', err);
    }
  };

  const handleStartScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const trimmedUrl = scanFormData.seedUrl.trim();
    let validUrl = false;
    try {
      const parsed = new URL(trimmedUrl);
      validUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      validUrl = false;
    }

    if (!validUrl) {
      setModalError(t('newScanWizard.launchError') || 'Please enter a valid http:// or https:// URL.');
      modalSeedUrlRef.current?.focus();
      return;
    }

    try {
      setSubmittingScan(true);
      await apiClient.startScan({
        seedUrl: trimmedUrl,
        maxPages: scanFormData.maxPages,
        maxDepth: scanFormData.maxDepth,
        scanPipeline: {
          layer1: true,
          layer2: true,
          layer3: false,
          analysisAgent: true,
          screenshotMode: 'full',
        },
      });
      setShowStartScanModal(false);
      setModalError(null);
      setScanFormData({
        entityId: '',
        propertyId: '',
        seedUrl: '',
        maxPages: 25,
        maxDepth: 2,
      });
      showToast(t('newScanWizard.launchSuccess') || 'Scan started', 'success');
      fetchScans();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to start scan';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmittingScan(false);
    }
  };

  const activeFilterCount = [filters.status, filters.domain, filters.dateFrom, filters.dateTo].filter(Boolean).length;

  const clearFilters = () => {
    setFilters({ status: '', domain: '', dateFrom: '', dateTo: '' });
    setSearchParams({});
  };

  const columns: DataTableColumn<Scan>[] = [
    {
      id: 'status',
      header: t('scans.status'),
      widthClass: 'w-[125px] min-w-[125px] whitespace-nowrap',
      accessor: (scan) => <StatusBadge status={scan.status} />,
    },
    {
      id: 'scanId',
      header: t('reportsCenter.colScan'),
      widthClass: 'min-w-[220px] max-w-[280px]',
      accessor: (scan) => {
        const displayName = getScanDisplayName(scan, locale);
        const copyIdKey = `id:${scan.scanId}`;
        return (
          <div className="flex flex-col gap-1 min-w-0">
            <span
              className="font-semibold text-sm text-foreground truncate block"
              title={displayName}
            >
              {displayName}
            </span>
            <div className="flex items-center gap-1.5 min-w-0">
              <code
                className="text-[11px] font-mono text-muted-foreground bg-muted/70 px-1.5 py-0.5 rounded truncate max-w-[190px]"
                dir="ltr"
                title={scan.scanId}
              >
                {scan.scanId}
              </code>
              <button
                type="button"
                onClick={(e) => handleCopy(e, scan.scanId, copyIdKey)}
                aria-label={`${t('common.copy') || 'Copy'} ${scan.scanId}`}
                title={scan.scanId}
                className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
              >
                {copiedKey === copyIdKey ? (
                  <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        );
      },
    },
    {
      id: 'url',
      header: 'URL',
      widthClass: 'min-w-[200px] max-w-[260px]',
      accessor: (scan) => {
        const copyUrlKey = `url:${scan.scanId}`;
        return (
          <div className="flex items-center gap-1.5 min-w-0" dir="ltr">
            <a
              href={scan.seedUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={scan.seedUrl}
              className="text-primary hover:underline text-sm truncate block min-w-0 flex-1 text-start"
              onClick={(e) => e.stopPropagation()}
            >
              {scan.seedUrl}
            </a>
            <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={(e) => handleCopy(e, scan.seedUrl, copyUrlKey)}
              aria-label={`${t('common.copy') || 'Copy'} ${scan.seedUrl}`}
              title={scan.seedUrl}
              className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
            >
              {copiedKey === copyUrlKey ? (
                <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3" aria-hidden="true" />
              )}
            </button>
          </div>
        );
      },
    },
    {
      id: 'startedAt',
      header: t('scans.startedAt'),
      hideOnMobile: true,
      widthClass: 'min-w-[165px] whitespace-nowrap',
      accessor: (scan) => (
        <span className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap tabular-nums">
          {formatDateTime(scan.startedAt, locale, t('scans.startTimeUnavailable'))}
        </span>
      ),
    },
    {
      id: 'completedAt',
      header: t('scans.completedAt'),
      hideOnMobile: true,
      widthClass: 'min-w-[165px] whitespace-nowrap',
      accessor: (scan) => (
        <span className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap tabular-nums">
          {scan.completedAt ? formatDateTime(scan.completedAt, locale, '—') : '—'}
        </span>
      ),
    },
    {
      id: 'pages',
      header: t('scans.pages'),
      widthClass: 'min-w-[190px] whitespace-nowrap',
      accessor: (scan) =>
        scan.summary ? (
          <div className="flex flex-col items-start gap-1.5">
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-foreground text-xs font-medium whitespace-nowrap">
              {scan.summary.totalPages} {t('scans.pages')}
            </span>
            {(scan.summary.aFailures > 0 || scan.summary.aaFailures > 0) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {scan.summary.aFailures > 0 && (
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-destructive/10 text-destructive text-xs font-medium whitespace-nowrap"
                    title={`${scan.summary.aFailures} ${t('overview.wcagAFailures')}`}
                  >
                    {scan.summary.aFailures} WCAG A
                  </span>
                )}
                {scan.summary.aaFailures > 0 && (
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs font-medium whitespace-nowrap"
                    title={`${scan.summary.aaFailures} WCAG AA`}
                  >
                    {scan.summary.aaFailures} WCAG AA
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: 'actions',
      header: t('common.actions'),
      align: 'end',
      widthClass: 'min-w-[155px] whitespace-nowrap',
      accessor: (scan) => (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/scans/${scan.scanId}`);
            }}
            aria-label={`${t('common.view')} ${getScanDisplayName(scan, locale)}`}
            className="px-2.5 py-1 rounded-md border border-border bg-background hover:bg-muted text-foreground text-xs font-medium whitespace-nowrap transition-colors"
          >
            {t('common.view')}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/findings?scanId=${scan.scanId}`);
            }}
            aria-label={`${t('findings.title')} ${getScanDisplayName(scan, locale)}`}
            className="px-2.5 py-1 rounded-md border border-border bg-background hover:bg-muted text-primary text-xs font-medium whitespace-nowrap transition-colors"
          >
            {t('findings.title')}
          </button>
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('scans.title')}
        description={t('scans.subtitle')}
        breadcrumbs={[{ label: t('nav.overview'), to: '/' }, { label: t('nav.scans') }]}
        actions={
          <button
            type="button"
            onClick={() => navigate('/scans/new')}
            className="bg-primary text-primary-foreground px-4 py-2 rounded-md hover:bg-primary/90 inline-flex items-center gap-2 text-sm font-medium"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            <span>{t('dashboard.newScan')}</span>
          </button>
        }
        tabs={
          <Tabs
            idPrefix="scans-status"
            ariaLabel={t('scans.statusFilter', 'Scan status tabs')}
            activeId={statusTab}
            onChange={(id) => setStatusTab(id as typeof statusTab)}
            items={[
              { id: 'all', label: t('nav.scans'), count: scans.length },
              {
                id: 'active',
                label: t('scans.running'),
                count: scans.filter((s) =>
                  ['queued', 'discovering', 'running', 'paused'].includes(s.status)
                ).length,
              },
              {
                id: 'completed',
                label: t('scans.completed'),
                count: scans.filter((s) => s.status === 'completed').length,
              },
              {
                id: 'failed',
                label: t('scans.failed'),
                count: scans.filter((s) => s.status === 'failed').length,
              },
            ]}
          />
        }
      />

      <GlobalEntityScopeBanner />

      <div
        role="tabpanel"
        id={`scans-status-panel-${statusTab}`}
        aria-labelledby={`scans-status-tab-${statusTab}`}
        tabIndex={0}
      >
        <DataTable
          ariaLabel={t('nav.scans')}
          data={pagedScans}
          columns={columns}
          rowKey={(scan) => scan.scanId}
          loading={loading}
          error={error}
          onRetry={fetchScans}
          toolbar={
            <div className="bg-card border border-border rounded-lg p-4">
              <TableToolbar
                searchValue={filters.domain}
                onSearchChange={(val) => setFilters({ ...filters, domain: val })}
                searchLabel={t('scans.searchByDomain', 'Search scans by domain or URL')}
                searchPlaceholder="example.com"
              activeFilterCount={activeFilterCount}
              onClearFilters={clearFilters}
              filters={
                <FilterBar>
                  <FilterSelect
                    id="scans-filter-status"
                    label={t('scans.status')}
                    value={filters.status}
                    onChange={(val) => setFilters({ ...filters, status: val })}
                    placeholder={t('common.allStatuses')}
                    options={[
                      { value: 'queued', label: t('scans.queued') },
                      { value: 'discovering', label: t('scans.discovering') },
                      { value: 'awaiting_selection', label: t('scans.awaiting_selection') },
                      { value: 'running', label: t('scans.running') },
                      { value: 'paused', label: t('scans.paused') },
                      { value: 'completed', label: t('scans.completed') },
                      { value: 'failed', label: t('scans.failed') },
                      { value: 'canceled', label: t('scans.canceled') },
                      { value: 'expired', label: t('scans.expired') },
                    ]}
                  />
                  <FilterDateInput
                    id="scans-filter-date-from"
                    label={`${t('common.date')} ${t('common.from')}`}
                    value={filters.dateFrom}
                    onChange={(val) => setFilters({ ...filters, dateFrom: val })}
                  />
                  <FilterDateInput
                    id="scans-filter-date-to"
                    label={`${t('common.date')} ${t('common.to')}`}
                    value={filters.dateTo}
                    onChange={(val) => setFilters({ ...filters, dateTo: val })}
                  />
                </FilterBar>
              }
            />
          </div>
        }
        emptyState={{
          icon: ScanSearch,
          title: t('scans.noScans'),
          description: activeFilterCount > 0 ? t('common.tryAdjustingFilters') : undefined,
        }}
        pagination={
          scans.length > 0
            ? {
                page: scanPage,
                totalPages: scanTotalPages,
                totalItems: scanListTotal,
                pageSize: scanPageSize,
                onPageChange: setScanPage,
                onPageSizeChange: setScanPageSize,
              }
            : undefined
        }
      />
      </div>

      {/* Start Scan Modal using shared Modal primitive */}
      <Modal
        open={showStartScanModal}
        onClose={() => {
          setShowStartScanModal(false);
          setModalError(null);
        }}
        title={t('dashboard.newScan')}
        size="md"
      >
        <form id="start-scan-modal-form" onSubmit={handleStartScan} noValidate className="space-y-4">
          {modalError && (
            <div
              id="start-scan-modal-error"
              role="alert"
              className="p-3 rounded-md border border-status-danger-border bg-status-danger-bg text-status-danger-fg text-sm"
            >
              {modalError}
            </div>
          )}

          <fieldset className="space-y-4">
            <legend className="sr-only">{t('dashboard.newScan')}</legend>
            <div>
              <label htmlFor="start-scan-entity" className="block text-sm font-medium mb-1">
                {t('entities.title')} ({t('common.optional')})
              </label>
              <select
                id="start-scan-entity"
                value={scanFormData.entityId}
                onChange={(e) => {
                  setScanFormData({ ...scanFormData, entityId: e.target.value, propertyId: '' });
                }}
                className="w-full px-3 py-2 border border-input rounded-md bg-background"
              >
                <option value="">{t('common.select') || 'Select entity...'}</option>
                {availableEntities.map((entity) => (
                  <option key={entity.id} value={entity.id}>
                    {entity.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {scanFormData.entityId && availableProperties.length > 0 && (
              <div>
                <label htmlFor="start-scan-property" className="block text-sm font-medium mb-1">
                  {t('entities.properties')} ({t('common.optional')})
                </label>
                <select
                  id="start-scan-property"
                  value={scanFormData.propertyId}
                  onChange={(e) => {
                    const selectedProp = availableProperties.find((p) => p.id === e.target.value);
                    setScanFormData({
                      ...scanFormData,
                      propertyId: e.target.value,
                      seedUrl: selectedProp ? `https://${selectedProp.domain}` : scanFormData.seedUrl,
                    });
                  }}
                  className="w-full px-3 py-2 border border-input rounded-md bg-background"
                >
                  <option value="">{t('common.select') || 'Select property...'}</option>
                  {availableProperties.map((prop) => (
                    <option key={prop.id} value={prop.id}>
                      {prop.displayNameEn || prop.domain}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="start-scan-seed-url" className="block text-sm font-medium mb-1">
                Seed URL *
              </label>
              <input
                ref={modalSeedUrlRef}
                id="start-scan-seed-url"
                type="url"
                required
                aria-required="true"
                aria-invalid={!!modalError}
                aria-describedby={modalError ? 'start-scan-modal-error' : undefined}
                value={scanFormData.seedUrl}
                onChange={(e) => {
                  setScanFormData({ ...scanFormData, seedUrl: e.target.value });
                  if (modalError) setModalError(null);
                }}
                placeholder="https://example.com"
                className="w-full px-3 py-2 border border-input rounded-md bg-background"
                dir="ltr"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="start-scan-max-pages" className="block text-sm font-medium mb-1">
                  Max Pages
                </label>
                <input
                  id="start-scan-max-pages"
                  type="number"
                  min="1"
                  max="100"
                  value={scanFormData.maxPages}
                  onChange={(e) =>
                    setScanFormData({ ...scanFormData, maxPages: parseInt(e.target.value, 10) || 25 })
                  }
                  className="w-full px-3 py-2 border border-input rounded-md bg-background"
                />
              </div>
              <div>
                <label htmlFor="start-scan-max-depth" className="block text-sm font-medium mb-1">
                  Max Depth
                </label>
                <input
                  id="start-scan-max-depth"
                  type="number"
                  min="0"
                  max="5"
                  value={scanFormData.maxDepth}
                  onChange={(e) =>
                    setScanFormData({ ...scanFormData, maxDepth: parseInt(e.target.value, 10) || 2 })
                  }
                  className="w-full px-3 py-2 border border-input rounded-md bg-background"
                />
              </div>
            </div>
          </fieldset>

          <div className="flex gap-2 justify-end pt-4">
            <button
              type="button"
              onClick={() => {
                setShowStartScanModal(false);
                setModalError(null);
              }}
              className="px-4 py-2 border border-border rounded-md hover:bg-muted"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={submittingScan}
              aria-busy={submittingScan}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
            >
              {t('dashboard.newScan')}
            </button>
          </div>
        </form>
      </Modal>
    </PageContainer>
  );
}
