import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { ScanSearch, PlusCircle } from 'lucide-react';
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
import { formatDateTime } from '../utils/date-format';
import { getScanDisplayName } from '../utils/scan-display';

interface Scan {
  scanId: string;
  name?: string | null;
  seedUrl: string;
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'canceled' | 'discovering';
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
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [scans, setScans] = useState<Scan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    try {
      await apiClient.startScan({
        entityId: scanFormData.entityId || undefined,
        propertyId: scanFormData.propertyId || undefined,
        seedUrl: scanFormData.seedUrl,
        maxPages: scanFormData.maxPages,
        maxDepth: scanFormData.maxDepth,
        scanPipeline: {
          layer1: true,
          layer2: true,
          layer3: true,
          analysisAgent: true,
          screenshotMode: 'full',
        },
      });
      setShowStartScanModal(false);
      setScanFormData({
        entityId: '',
        propertyId: '',
        seedUrl: '',
        maxPages: 25,
        maxDepth: 2,
      });
      fetchScans();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start scan');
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
      accessor: (scan) => <StatusBadge status={scan.status} />,
    },
    {
      id: 'scanId',
      header: t('reportsCenter.colScan'),
      accessor: (scan) => (
        <div className="flex flex-col gap-1 min-w-0">
          <span className="font-semibold text-sm text-foreground truncate max-w-xs">
            {getScanDisplayName(scan, locale)}
          </span>
          <code className="text-[11px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded w-fit" dir="ltr">
            {scan.scanId}
          </code>
        </div>
      ),
    },
    {
      id: 'url',
      header: 'URL',
      accessor: (scan) => (
        <a
          href={scan.seedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary hover:underline text-sm truncate max-w-xs block"
          dir="ltr"
          onClick={(e) => e.stopPropagation()}
        >
          {scan.seedUrl}
        </a>
      ),
    },
    {
      id: 'startedAt',
      header: t('scans.startedAt'),
      hideOnMobile: true,
      accessor: (scan) => (
        <span className="text-sm text-muted-foreground whitespace-nowrap">
          {formatDateTime(scan.startedAt, locale, t('scans.startTimeUnavailable'))}
        </span>
      ),
    },
    {
      id: 'completedAt',
      header: t('scans.completedAt'),
      hideOnMobile: true,
      accessor: (scan) => (
        <span className="text-sm text-muted-foreground whitespace-nowrap">
          {scan.completedAt ? formatDateTime(scan.completedAt, locale, '-') : '-'}
        </span>
      ),
    },
    {
      id: 'pages',
      header: t('scans.pages'),
      accessor: (scan) =>
        scan.summary ? (
          <div className="text-sm">
            <div className="text-foreground">
              {scan.summary.totalPages} {t('scans.pages')}
            </div>
            {scan.summary.aFailures > 0 && (
              <div className="text-xs text-destructive">
                {scan.summary.aFailures} A {t('overview.wcagAFailures')}
              </div>
            )}
          </div>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
    {
      id: 'actions',
      header: t('common.actions'),
      align: 'end',
      accessor: (scan) => (
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/scans/${scan.scanId}`);
            }}
            className="text-primary hover:underline text-sm font-medium whitespace-nowrap"
          >
            {t('common.view')}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/findings?scanId=${scan.scanId}`);
            }}
            className="text-primary hover:underline text-sm whitespace-nowrap"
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
        secondaryActions={
          <button
            type="button"
            onClick={() => setShowStartScanModal(true)}
            className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2 px-2 py-1.5"
          >
            {t('scans.advancedStartHere')}
          </button>
        }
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

      <DataTable
        data={pagedScans}
        columns={columns}
        rowKey={(scan) => scan.scanId}
        loading={loading}
        error={error}
        onRetry={fetchScans}
        onRowClick={(scan) => navigate(`/scans/${scan.scanId}`)}
        toolbar={
          <div className="bg-card border border-border rounded-lg p-4">
            <TableToolbar
              searchValue={filters.domain}
              onSearchChange={(val) => setFilters({ ...filters, domain: val })}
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
                      { value: 'running', label: t('scans.running') },
                      { value: 'paused', label: t('scans.paused') },
                      { value: 'completed', label: t('scans.completed') },
                      { value: 'failed', label: t('scans.failed') },
                      { value: 'canceled', label: t('scans.canceled') },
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

      {/* Start Scan Modal using shared Modal primitive */}
      <Modal
        open={showStartScanModal}
        onClose={() => setShowStartScanModal(false)}
        title={t('dashboard.newScan')}
        size="md"
      >
        <form id="start-scan-modal-form" onSubmit={handleStartScan} className="space-y-4">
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
              id="start-scan-seed-url"
              type="url"
              required
              value={scanFormData.seedUrl}
              onChange={(e) => setScanFormData({ ...scanFormData, seedUrl: e.target.value })}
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

          <div className="flex gap-2 justify-end pt-4">
            <button
              type="button"
              onClick={() => setShowStartScanModal(false)}
              className="px-4 py-2 border border-border rounded-md hover:bg-muted"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
            >
              {t('dashboard.newScan')}
            </button>
          </div>
        </form>
      </Modal>
    </PageContainer>
  );
}
