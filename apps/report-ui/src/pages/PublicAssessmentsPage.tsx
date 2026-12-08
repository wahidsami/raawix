import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { Modal } from '../components/ui/Modal';
import { AlertBanner } from '../components/ui/AlertBanner';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';
import { formatDate } from '../utils/date-format';
import {
  Search,
  Eye,
  FileText,
  FileSpreadsheet,
  Send,
  RefreshCw,
  ExternalLink,
  Clock,
  User,
  Bot,
  Webhook,
} from 'lucide-react';

interface PublicRequestItem {
  id: string;
  requestCode: string;
  fullName: string;
  email: string;
  organization?: string | null;
  websiteUrl: string;
  hostname: string;
  locale: string;
  requestStatus: string;
  scanId?: string | null;
  pdfStatus: string;
  pdfError?: string | null;
  pdfGeneratedAt?: string | null;
  excelStatus: string;
  excelError?: string | null;
  excelGeneratedAt?: string | null;
  emailStatus: string;
  resendMessageId?: string | null;
  emailSentAt?: string | null;
  emailDeliveredAt?: string | null;
  emailFailedAt?: string | null;
  emailError?: string | null;
  resendAttemptCount: number;
  failureReason?: string | null;
  createdAt: string;
  scan?: {
    scanId: string;
    status: string;
    startedAt: string;
    completedAt?: string | null;
    scoreA?: number | null;
    scoreAA?: number | null;
    _count?: { pages: number; findings: number };
  } | null;
  auditEvents?: Array<{
    id: string;
    eventType: string;
    actorType: string;
    actorId?: string | null;
    actorLabel: string;
    detailsJson?: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

export default function PublicAssessmentsPage() {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const locale = i18n.language === 'ar' ? 'ar' : 'en';

  const [requests, setRequests] = useState<PublicRequestItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [requestStatus, setRequestStatus] = useState('');
  const [emailStatus, setEmailStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(0);
  const pageSize = 20;

  const [selectedRequest, setSelectedRequest] = useState<PublicRequestItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [confirmResendOpen, setConfirmResendOpen] = useState(false);

  const fetchRequests = async () => {
    try {
      setLoading(true);
      const res = await apiClient.getPublicAssessments({
        search: search.trim() || undefined,
        requestStatus: requestStatus || undefined,
        emailStatus: emailStatus || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        limit: pageSize,
        offset: page * pageSize,
      });
      setRequests(res.requests || []);
      setTotal(res.total || 0);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('publicAssessmentsAdmin.loadError'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, [page, requestStatus, emailStatus, dateFrom, dateTo]);

  const openDetails = async (id: string) => {
    try {
      setDetailLoading(true);
      const res = await apiClient.getPublicAssessmentDetail(id);
      setSelectedRequest(res.request);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('publicAssessmentsAdmin.loadError'), 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDownload = async (id: string, format: 'pdf' | 'excel', requestCode: string) => {
    try {
      setActionLoading(`download-${format}`);
      const blob = await apiClient.downloadPublicAssessmentReport(id, format);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `basir-assessment-${requestCode}.${format === 'excel' ? 'xlsx' : 'pdf'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed', 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handleRetryReports = async (id: string) => {
    try {
      setActionLoading('retry-reports');
      await apiClient.retryPublicAssessmentReports(id);
      showToast(t('publicAssessmentsAdmin.retryReportsSuccess'), 'success');
      await openDetails(id);
      await fetchRequests();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('publicAssessmentsAdmin.retryReportsError'), 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const handleResendEmail = async (id: string) => {
    try {
      setActionLoading('resend');
      await apiClient.resendPublicAssessmentEmail(id);
      setConfirmResendOpen(false);
      showToast(t('publicAssessmentsAdmin.resendSuccess'), 'success');
      await openDetails(id);
      await fetchRequests();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('publicAssessmentsAdmin.resendError'), 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const getStatusLabel = (status: string) => {
    const key = status.toUpperCase();
    const translated = t(`publicAssessmentsAdmin.statuses.${key}`, { defaultValue: '' });
    return translated || status;
  };

  const getEventLabel = (eventType: string) => {
    const translated = t(`publicAssessmentsAdmin.events.${eventType}`, { defaultValue: '' });
    return translated || eventType;
  };

  const getActorLabel = (actorType: string, actorLabel: string) => {
    if (actorType === 'STAFF' && actorLabel) {
      return actorLabel;
    }
    const translated = t(`publicAssessmentsAdmin.actors.${actorType}`, { defaultValue: '' });
    return translated || actorLabel;
  };

  const renderStatusPill = (status: string) => {
    const s = status.toUpperCase();
    const mapped =
      s === 'DELIVERED' || s === 'READY' || s === 'COMPLETED' || s === 'ACCEPTED'
        ? 'completed'
        : s === 'FAILED' || s === 'BOUNCED' || s === 'RECONCILIATION_REQUIRED'
        ? 'failed'
        : s === 'SCANNING' || s === 'GENERATING' || s === 'GENERATING_REPORTS' || s === 'SENDING' || s === 'RUNNING'
        ? 'running'
        : 'queued';
    return <StatusBadge status={mapped as any} label={getStatusLabel(status)} />;
  };

  const renderActorIcon = (actorType: string) => {
    if (actorType === 'STAFF') return <User className="w-4 h-4 text-primary" aria-hidden="true" />;
    if (actorType === 'PROVIDER_WEBHOOK') return <Webhook className="w-4 h-4 text-emerald-600" aria-hidden="true" />;
    if (actorType === 'VISITOR') return <User className="w-4 h-4 text-muted-foreground" aria-hidden="true" />;
    return <Bot className="w-4 h-4 text-muted-foreground" aria-hidden="true" />;
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const formatClassifiedError = (err?: string | null) => {
    if (!err) return null;
    const match = err.match(/^\[(REPORT_GENERATION_FAILED|REPORT_STORAGE_FAILED|REPORT_RETRIEVAL_FAILED|EMAIL_DELIVERY_FAILED)\]\s*(.*)$/);
    if (!match) return err;
    const label = t(`publicAssessmentsAdmin.failureCodes.${match[1]}`);
    return match[2] ? `${label}: ${match[2]}` : label;
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('publicAssessmentsAdmin.title')}
        description={t('publicAssessmentsAdmin.subtitle')}
        breadcrumbs={[
          { label: t('nav.overview'), to: '/' },
          { label: t('nav.publicAssessments') },
        ]}
        actions={
          <button
            type="button"
            onClick={fetchRequests}
            className="px-3 py-2 rounded-md border border-border hover:bg-muted inline-flex items-center gap-2 text-sm font-medium"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>{t('common.refresh')}</span>
          </button>
        }
      />

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {/* Filters */}
      <div className="bg-card border border-border rounded-lg p-4 mb-6 grid grid-cols-1 md:grid-cols-5 gap-3">
        <div className="md:col-span-2 flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute top-2.5 start-3" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setPage(0);
                  fetchRequests();
                }
              }}
              placeholder={t('publicAssessmentsAdmin.searchPlaceholder')}
              className="w-full ps-9 pe-3 py-2 border border-input rounded-md bg-background text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setPage(0);
              fetchRequests();
            }}
            className="px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium"
          >
            {t('common.search')}
          </button>
        </div>

        <select
          value={requestStatus}
          onChange={(e) => {
            setRequestStatus(e.target.value);
            setPage(0);
          }}
          className="px-3 py-2 border border-input rounded-md bg-background text-sm"
          aria-label={t('publicAssessmentsAdmin.filterScanStatus')}
        >
          <option value="">{t('publicAssessmentsAdmin.allRequestStatuses')}</option>
          {['RECEIVED', 'QUEUED', 'SCANNING', 'GENERATING_REPORTS', 'READY_TO_SEND', 'DELIVERED', 'FAILED'].map((s) => (
            <option key={s} value={s}>{getStatusLabel(s)}</option>
          ))}
        </select>

        <select
          value={emailStatus}
          onChange={(e) => {
            setEmailStatus(e.target.value);
            setPage(0);
          }}
          className="px-3 py-2 border border-input rounded-md bg-background text-sm"
          aria-label={t('publicAssessmentsAdmin.filterEmailStatus')}
        >
          <option value="">{t('publicAssessmentsAdmin.allEmailStatuses')}</option>
          {['PENDING', 'SENDING', 'ACCEPTED', 'DELIVERED', 'FAILED', 'BOUNCED', 'RETRY_REQUESTED', 'RECONCILIATION_REQUIRED'].map((s) => (
            <option key={s} value={s}>{getStatusLabel(s)}</option>
          ))}
        </select>

        <div className="flex gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(0);
            }}
            className="w-full px-2 py-2 border border-input rounded-md bg-background text-xs"
            aria-label={t('common.dateFrom')}
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(0);
            }}
            className="w-full px-2 py-2 border border-input rounded-md bg-background text-xs"
            aria-label={t('common.dateTo')}
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-card border border-border rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">{t('common.loading')}</div>
        ) : requests.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">{t('publicAssessmentsAdmin.empty')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colRequestId')}</th>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colName')}</th>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colEmail')}</th>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colWebsite')}</th>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colSubmittedAt')}</th>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colScanStatus')}</th>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colPdf')}</th>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colExcel')}</th>
                  <th className="py-3 px-4 text-start font-medium">{t('publicAssessmentsAdmin.colEmailStatus')}</th>
                  <th className="py-3 px-4 text-end font-medium">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {requests.map((r) => (
                  <tr key={r.id} data-reader-row-id={r.id} className="hover:bg-muted/30">
                    <td className="py-3 px-4 font-mono text-xs font-medium" dir="ltr">{r.requestCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium">{r.fullName}</div>
                      {r.organization && <div className="text-xs text-muted-foreground">{r.organization}</div>}
                    </td>
                    <td className="py-3 px-4 text-xs" dir="ltr">{r.email}</td>
                    <td className="py-3 px-4 text-xs" dir="ltr">{r.hostname}</td>
                    <td className="py-3 px-4 text-xs text-muted-foreground">
                      {formatDate(r.createdAt, locale)}
                    </td>
                    <td className="py-3 px-4">{renderStatusPill(r.scan?.status || r.requestStatus)}</td>
                    <td className="py-3 px-4">{renderStatusPill(r.pdfStatus)}</td>
                    <td className="py-3 px-4">{renderStatusPill(r.excelStatus)}</td>
                    <td className="py-3 px-4">{renderStatusPill(r.emailStatus)}</td>
                    <td className="py-3 px-4 text-end">
                      <button
                        type="button"
                        onClick={() => openDetails(r.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-border hover:bg-muted text-xs font-medium"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('publicAssessmentsAdmin.viewDetails')}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
          <span>{t('publicAssessmentsAdmin.totalCount', { count: total })}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-2.5 py-1 rounded border border-border disabled:opacity-40"
            >
              {t('common.previous')}
            </button>
            <span>{page + 1} / {totalPages}</span>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded border border-border disabled:opacity-40"
            >
              {t('common.next')}
            </button>
          </div>
        </div>
      </div>

      {/* Details Modal */}
      <Modal
        open={Boolean(selectedRequest)}
        onClose={() => {
          setSelectedRequest(null);
          setConfirmResendOpen(false);
        }}
        title={selectedRequest ? `${t('publicAssessmentsAdmin.detailsTitle')} — ${selectedRequest.requestCode}` : ''}
      >
        {detailLoading || !selectedRequest ? (
          <div className="py-8 text-center text-sm text-muted-foreground">{t('common.loading')}</div>
        ) : (
          <div className="space-y-6 text-sm max-h-[75vh] overflow-y-auto pe-1">
            {selectedRequest.failureReason && (
              <AlertBanner
                variant="error"
                message={formatClassifiedError(selectedRequest.failureReason) || selectedRequest.failureReason}
              />
            )}
            {/* Visitor & Scan Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-border space-y-1.5">
                <h3 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">
                  {t('publicAssessmentsAdmin.visitorInfo')}
                </h3>
                <div><strong>{selectedRequest.fullName}</strong></div>
                <div dir="ltr" className="text-xs">{selectedRequest.email}</div>
                {selectedRequest.organization && <div className="text-xs text-muted-foreground">{selectedRequest.organization}</div>}
                <div dir="ltr" className="text-xs text-primary">{selectedRequest.websiteUrl}</div>
                <div className="text-xs text-muted-foreground">{formatDate(selectedRequest.createdAt, locale)}</div>
              </div>

              <div className="p-4 rounded-lg border border-border space-y-1.5">
                <h3 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">
                  {t('publicAssessmentsAdmin.scanInfo')}
                </h3>
                {selectedRequest.scan ? (
                  <>
                    <div className="font-mono text-xs" dir="ltr">{selectedRequest.scan.scanId}</div>
                    <div>{renderStatusPill(selectedRequest.scan.status)}</div>
                    <div className="text-xs text-muted-foreground">
                      {t('scans.pages')}: {selectedRequest.scan._count?.pages ?? 0} | {t('nav.findings')}: {selectedRequest.scan._count?.findings ?? 0}
                    </div>
                    <Link
                      to={`/scans/${selectedRequest.scan.scanId}`}
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline pt-1"
                    >
                      <span>{t('publicAssessmentsAdmin.openScanReport')}</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </Link>
                  </>
                ) : (
                  <div className="text-xs text-muted-foreground">{t('publicAssessmentsAdmin.noScanYet')}</div>
                )}
              </div>
            </div>

            {/* Reports & Delivery */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-border space-y-2.5">
                <h3 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">
                  {t('publicAssessmentsAdmin.reportInfo')}
                </h3>
                <div className="flex items-center justify-between">
                  <span>PDF</span>
                  <div className="flex items-center gap-2">
                    {renderStatusPill(selectedRequest.pdfStatus)}
                    {selectedRequest.pdfStatus === 'READY' && (
                      <button
                        type="button"
                        onClick={() => handleDownload(selectedRequest.id, 'pdf', selectedRequest.requestCode)}
                        disabled={actionLoading !== null}
                        className="p-1.5 rounded border border-border hover:bg-muted"
                        title={t('publicAssessmentsAdmin.downloadPdf')}
                        aria-label={t('publicAssessmentsAdmin.downloadPdf')}
                      >
                        <FileText className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {selectedRequest.pdfError && (
                  <div className="text-xs text-destructive">{formatClassifiedError(selectedRequest.pdfError)}</div>
                )}
                <div className="flex items-center justify-between">
                  <span>Excel</span>
                  <div className="flex items-center gap-2">
                    {renderStatusPill(selectedRequest.excelStatus)}
                    {selectedRequest.excelStatus === 'READY' && (
                      <button
                        type="button"
                        onClick={() => handleDownload(selectedRequest.id, 'excel', selectedRequest.requestCode)}
                        disabled={actionLoading !== null}
                        className="p-1.5 rounded border border-border hover:bg-muted"
                        title={t('publicAssessmentsAdmin.downloadExcel')}
                        aria-label={t('publicAssessmentsAdmin.downloadExcel')}
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {selectedRequest.excelError && (
                  <div className="text-xs text-destructive">{formatClassifiedError(selectedRequest.excelError)}</div>
                )}
                {(selectedRequest.pdfStatus !== 'READY' || selectedRequest.excelStatus !== 'READY') &&
                  selectedRequest.scan?.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => handleRetryReports(selectedRequest.id)}
                      disabled={actionLoading !== null}
                      className="w-full mt-2 px-3 py-1.5 rounded-md border border-border hover:bg-muted text-xs font-medium inline-flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('publicAssessmentsAdmin.retryReportsBtn')}</span>
                    </button>
                  )}
              </div>

              <div className="p-4 rounded-lg border border-border space-y-2">
                <h3 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">
                  {t('publicAssessmentsAdmin.deliveryInfo')}
                </h3>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">{t('publicAssessmentsAdmin.colEmailStatus')}</span>
                  {renderStatusPill(selectedRequest.emailStatus)}
                </div>
                <div className="text-xs">
                  <span className="text-muted-foreground">{t('publicAssessmentsAdmin.recipient')}: </span>
                  <span dir="ltr" className="font-medium">{selectedRequest.email}</span>
                </div>
                {selectedRequest.resendMessageId && (
                  <div className="text-xs">
                    <span className="text-muted-foreground">{t('publicAssessmentsAdmin.resendIdLabel')}: </span>
                    <code dir="ltr" className="font-mono">{selectedRequest.resendMessageId}</code>
                  </div>
                )}
                <div className="text-xs text-muted-foreground">
                  {t('publicAssessmentsAdmin.attempts')}: {selectedRequest.resendAttemptCount}
                </div>
                {selectedRequest.emailError && (
                  <div className="text-xs text-destructive">{formatClassifiedError(selectedRequest.emailError)}</div>
                )}

                {selectedRequest.pdfStatus === 'READY' && selectedRequest.excelStatus === 'READY' && (
                  <div className="pt-2">
                    {!confirmResendOpen ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResendOpen(true)}
                        disabled={actionLoading !== null}
                        className="w-full px-3 py-1.5 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('publicAssessmentsAdmin.resendEmailBtn')}</span>
                      </button>
                    ) : (
                      <div className="p-2.5 rounded-md border border-border bg-muted/50 space-y-2">
                        <div className="text-xs">
                          {t('publicAssessmentsAdmin.confirmResendText', { email: selectedRequest.email })}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleResendEmail(selectedRequest.id)}
                            disabled={actionLoading !== null}
                            className="flex-1 px-2.5 py-1 rounded bg-primary text-primary-foreground text-xs font-medium"
                          >
                            {t('common.confirm')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmResendOpen(false)}
                            className="flex-1 px-2.5 py-1 rounded border border-border text-xs"
                          >
                            {t('common.cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Activity / Audit Timeline */}
            <div className="p-4 rounded-lg border border-border space-y-3">
              <h3 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('publicAssessmentsAdmin.timelineTitle')}</span>
              </h3>
              <div className="space-y-3">
                {(selectedRequest.auditEvents || []).map((ev) => (
                  <div key={ev.id} className="flex items-start gap-3 text-xs border-s-2 border-border ps-3">
                    <div className="mt-0.5">{renderActorIcon(ev.actorType)}</div>
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{getEventLabel(ev.eventType)}</span>
                        <span className="text-muted-foreground">{formatDate(ev.createdAt, locale)}</span>
                      </div>
                      <div className="text-muted-foreground mt-0.5">
                        {t('publicAssessmentsAdmin.actorLabel')}: <strong>{getActorLabel(ev.actorType, ev.actorLabel)}</strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </PageContainer>
  );
}
