import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { useLanguage } from '../hooks/useLanguage';
import { useClientPagination } from '../hooks/useClientPagination';
import { useReportLanguage } from '../hooks/useReportLanguage';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { TableToolbar } from '../components/ui/TableToolbar';
import { FilterBar, FilterSelect } from '../components/ui/FilterBar';
import { AlertBanner } from '../components/ui/AlertBanner';
import { useToast } from '../components/ui/Toast';
import { formatDateTime } from '../utils/date-format';
import { getScanDisplayName } from '../utils/scan-display';
import { FileText, FileSpreadsheet, Download, Loader2 } from 'lucide-react';

interface CompletedScanRow {
  scanId: string;
  name?: string | null;
  hostname: string;
  seedUrl: string;
  status: string;
  startedAt: string;
  completedAt?: string;
  summary?: {
    totalPages: number;
    aFailures: number;
    aaFailures: number;
  };
}

export default function ReportsCenterPage() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [scans, setScans] = useState<CompletedScanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const { reportLanguage: reportLocale, setReportLanguage: setReportLocale } = useReportLanguage(language);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);

  useEffect(() => {
    fetchCompletedScans();
  }, []);

  const fetchCompletedScans = async () => {
    try {
      setLoading(true);
      const res = await apiClient.getScans({ status: 'completed', limit: 100, offset: 0 });
      setScans(((res.scans || []) as CompletedScanRow[]).filter((s) => s.status === 'completed'));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load completed scans');
    } finally {
      setLoading(false);
    }
  };

  const filteredScans = useMemo(() => {
    if (!searchQuery.trim()) return scans;
    const q = searchQuery.toLowerCase();
    return scans.filter(
      (s) =>
        s.scanId.toLowerCase().includes(q) ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.hostname || '').toLowerCase().includes(q) ||
        (s.seedUrl || '').toLowerCase().includes(q)
    );
  }, [scans, searchQuery]);

  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    total,
    pageItems,
  } = useClientPagination(filteredScans, searchQuery);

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

  const handleGenerate = async (
    scanId: string,
    kind: 'executive' | 'technical' | 'excel'
  ) => {
    const opKey = `${scanId}-${kind}`;
    try {
      setGeneratingKey(opKey);
      if (kind === 'excel') {
        const blob = await apiClient.exportExcel(scanId, reportLocale);
        triggerDownload(blob, `raawi-report-${scanId}-${reportLocale}.xlsx`);
      } else {
        const blob = await apiClient.exportPDF(scanId, reportLocale, kind);
        triggerDownload(blob, `raawi-${kind}-${scanId}-${reportLocale}.pdf`);
      }
      showToast(t('reportsCenter.downloadSuccess'), 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t('reportsCenter.downloadError'),
        'error'
      );
    } finally {
      setGeneratingKey(null);
    }
  };

  const columns: DataTableColumn<CompletedScanRow>[] = [
    {
      id: 'scan',
      header: t('reportsCenter.colScan'),
      accessor: (scan) => (
        <div className="flex flex-col gap-1 min-w-0">
          <span className="font-semibold text-sm text-foreground truncate max-w-xs">
            {getScanDisplayName(scan, language === 'ar' ? 'ar' : 'en')}
          </span>
          <button
            type="button"
            onClick={() => navigate(`/scans/${scan.scanId}`)}
            className="text-start"
          >
            <code className="text-[11px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded hover:text-primary" dir="ltr">
              {scan.scanId}
            </code>
          </button>
        </div>
      ),
    },
    {
      id: 'website',
      header: t('reportsCenter.colWebsite'),
      accessor: (scan) => (
        <div className="min-w-0">
          <div className="font-medium text-sm text-foreground truncate max-w-xs" dir="ltr">
            {scan.hostname || scan.seedUrl}
          </div>
          {scan.summary && (
            <div className="text-xs text-muted-foreground">
              {scan.summary.totalPages} {t('scans.pages')}
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'scanDate',
      header: t('reportsCenter.colScanDate'),
      hideOnMobile: true,
      accessor: (scan) => (
        <span className="text-sm text-muted-foreground whitespace-nowrap">
          {formatDateTime(
            scan.completedAt || scan.startedAt,
            language === 'ar' ? 'ar' : 'en',
            t('scans.startTimeUnavailable')
          )}
        </span>
      ),
    },
    {
      id: 'profiles',
      header: t('reportsCenter.colProfiles'),
      hideOnMobile: true,
      accessor: () => (
        <div className="flex flex-wrap gap-1">
          <span className="px-2 py-0.5 rounded bg-muted text-xs text-foreground">
            {t('reportsCenter.executivePdf')}
          </span>
          <span className="px-2 py-0.5 rounded bg-muted text-xs text-foreground">
            {t('reportsCenter.technicalPdf')}
          </span>
          <span className="px-2 py-0.5 rounded bg-muted text-xs text-foreground">
            {t('reportsCenter.excelWorkbook')}
          </span>
        </div>
      ),
    },
    {
      id: 'actions',
      header: t('reportsCenter.colActions'),
      align: 'end',
      accessor: (scan) => {
        const execBusy = generatingKey === `${scan.scanId}-executive`;
        const techBusy = generatingKey === `${scan.scanId}-technical`;
        const excelBusy = generatingKey === `${scan.scanId}-excel`;
        const anyBusy = generatingKey !== null;

        return (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={anyBusy}
              onClick={() => handleGenerate(scan.scanId, 'executive')}
              aria-label={`${t('reportsCenter.executivePdf')} — ${scan.hostname || scan.scanId}`}
              className="px-2.5 py-1.5 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              {execBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{execBusy ? t('reportsCenter.generating') : t('reportsCenter.executivePdf')}</span>
            </button>

            <button
              type="button"
              disabled={anyBusy}
              onClick={() => handleGenerate(scan.scanId, 'technical')}
              aria-label={`${t('reportsCenter.technicalPdf')} — ${scan.hostname || scan.scanId}`}
              className="px-2.5 py-1.5 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              {techBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{techBusy ? t('reportsCenter.generating') : t('reportsCenter.technicalPdf')}</span>
            </button>

            <button
              type="button"
              disabled={anyBusy}
              onClick={() => handleGenerate(scan.scanId, 'excel')}
              aria-label={`${t('reportsCenter.excelWorkbook')} — ${scan.hostname || scan.scanId}`}
              className="px-2.5 py-1.5 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              {excelBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{excelBusy ? t('reportsCenter.generating') : t('reportsCenter.excelWorkbook')}</span>
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('reportsCenter.title')}
        description={t('reportsCenter.subtitle')}
        breadcrumbs={[
          { label: t('nav.overview'), to: '/' },
          { label: t('nav.reportsCenter') },
        ]}
      />

      <AlertBanner variant="info" message={t('reportsCenter.onDemandNotice')} />

      <DataTable
        data={pageItems}
        columns={columns}
        rowKey={(scan) => scan.scanId}
        loading={loading}
        error={error}
        onRetry={fetchCompletedScans}
        toolbar={
          <div className="bg-card border border-border rounded-lg p-4">
            <TableToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t('common.search')}
              activeFilterCount={searchQuery ? 1 : 0}
              onClearFilters={() => setSearchQuery('')}
              filters={
                <FilterBar>
                  <FilterSelect
                    id="reports-center-language"
                    label={t('common.reportLanguage')}
                    value={reportLocale}
                    onChange={(val) => setReportLocale(val as 'en' | 'ar')}
                    options={[
                      { value: 'en', label: t('common.english') },
                      { value: 'ar', label: t('common.arabic') },
                    ]}
                  />
                </FilterBar>
              }
            />
          </div>
        }
        emptyState={{
          icon: FileText,
          title: t('reportsCenter.noCompletedScans'),
          description: t('reportsCenter.noCompletedScansDesc'),
        }}
        pagination={
          filteredScans.length > 0
            ? {
                page,
                totalPages,
                totalItems: total,
                pageSize,
                onPageChange: setPage,
                onPageSizeChange: setPageSize,
              }
            : undefined
        }
      />
    </PageContainer>
  );
}
