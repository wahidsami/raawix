import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { Globe, AlertTriangle, ExternalLink, Search, GitCompare } from 'lucide-react';
import GlobalEntityScopeBanner from '../components/GlobalEntityScopeBanner';
import { useClientPagination } from '../hooks/useClientPagination';
import { filterAndSortSites } from '../utils/site-filtering';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { TableToolbar } from '../components/ui/TableToolbar';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLanguage } from '../hooks/useLanguage';
import { formatDate } from '../utils/date-format';

interface Site {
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

export default function SitesPage() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const locale = language === 'ar' ? 'ar' : 'en';
  const navigate = useNavigate();
  const [sites, setSites] = useState<Site[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<string>('');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    fetchSites();
  }, []);

  const fetchSites = async () => {
    try {
      setLoading(true);
      const response = await apiClient.getSites();
      setSites(response.sites);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch sites');
    } finally {
      setLoading(false);
    }
  };

  const filteredAndSortedSites = useMemo(() => {
    return filterAndSortSites(sites, {
      searchQuery,
      sortField,
      sortDirection,
    });
  }, [sites, searchQuery, sortField, sortDirection]);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const {
    page: sitePage,
    setPage: setSitePage,
    pageSize: sitePageSize,
    setPageSize: setSitePageSize,
    totalPages: siteTotalPages,
    total: siteListTotal,
    pageItems: pagedSites,
  } = useClientPagination(filteredAndSortedSites, `${searchQuery}-${sortField}-${sortDirection}`);

  const columns: DataTableColumn<Site>[] = [
    {
      id: 'domain',
      header: t('sites.domain'),
      sortable: true,
      sortKey: 'domain',
      accessor: (site) => (
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="font-medium text-foreground truncate">{site.domain}</span>
        </div>
      ),
    },
    {
      id: 'lastScan',
      header: t('sites.lastScan'),
      sortable: true,
      sortKey: 'lastScan',
      accessor: (site) =>
        site.lastScan ? (
          <div className="text-sm text-muted-foreground">
            <div className="text-foreground">
              {formatDate(site.lastScan.completedAt, locale, t('common.dateUnavailable'))}
            </div>
            <div className="text-xs">
              {site.lastScan.totalPages} {t('scans.pages')}
            </div>
          </div>
        ) : (
          <StatusBadge status="queued" label={t('scans.pending')} />
        ),
    },
    {
      id: 'totalScans',
      header: t('sites.totalScans'),
      sortable: true,
      sortKey: 'totalScans',
      align: 'center',
      accessor: (site) => <span className="font-medium text-foreground">{site.totalScans}</span>,
    },
    {
      id: 'issues',
      header: t('sites.issueSummary'),
      sortable: true,
      sortKey: 'issues',
      accessor: (site) => (
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-destructive shrink-0" aria-hidden="true" />
          <span className="text-sm text-foreground">
            {site.issueSummary.total} {t('findings.title').toLowerCase()}
            {site.issueSummary.critical > 0 && (
              <span className="text-destructive ms-1">
                ({site.issueSummary.critical} {t('unifiedReport.severityCritical').toLowerCase()})
              </span>
            )}
          </span>
        </div>
      ),
    },
    {
      id: 'actions',
      header: t('common.actions'),
      align: 'end',
      accessor: (site) => (
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            aria-label={`${t('sites.openDetails')} — ${site.domain}`}
            onClick={() => navigate(`/sites/${site.id}`)}
            className="text-primary hover:underline text-sm font-medium whitespace-nowrap"
          >
            {t('sites.openDetails')}
          </button>
          <button
            type="button"
            aria-label={`${t('compare.compareScans')} — ${site.domain}`}
            onClick={() => navigate(`/sites/${site.id}/compare`)}
            className="text-primary hover:underline text-sm inline-flex items-center gap-1 font-medium whitespace-nowrap"
          >
            <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('compare.compareScans')}</span>
          </button>
          <button
            type="button"
            aria-label={`${t('common.view')} ${t('nav.scans')} — ${site.domain}`}
            onClick={() => navigate(`/scans?hostname=${encodeURIComponent(site.domain)}`)}
            className="text-muted-foreground hover:text-foreground hover:underline text-sm inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>{t('common.view')}</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('sites.title')}
        description={t('sites.subtitle')}
        breadcrumbs={[{ label: t('nav.overview'), to: '/' }, { label: t('nav.websites') }]}
      />

      <GlobalEntityScopeBanner />

      <DataTable
        data={pagedSites}
        columns={columns}
        rowKey={(site) => site.id}
        loading={loading}
        error={error}
        onRetry={fetchSites}
        ariaLabel={t('sites.title')}
        sortField={sortField}
        sortDirection={sortDirection}
        onSort={handleSort}
        toolbar={
          sites.length > 0 ? (
            <TableToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchLabel={t('sites.search') || t('common.search')}
              searchPlaceholder={t('sites.search') || t('common.search')}
              activeFilterCount={searchQuery ? 1 : 0}
              onClearFilters={() => setSearchQuery('')}
            />
          ) : undefined
        }
        emptyState={
          sites.length === 0
            ? {
                icon: Globe,
                title: t('sites.noSites'),
              }
            : {
                icon: Search,
                title: t('common.noResults'),
                description: t('common.tryAdjustingFilters'),
              }
        }
        pagination={
          filteredAndSortedSites.length > 0
            ? {
                page: sitePage,
                totalPages: siteTotalPages,
                totalItems: siteListTotal,
                pageSize: sitePageSize,
                onPageChange: setSitePage,
                onPageSizeChange: setSitePageSize,
              }
            : undefined
        }
      />
    </PageContainer>
  );
}
