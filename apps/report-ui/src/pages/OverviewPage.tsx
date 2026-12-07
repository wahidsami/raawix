import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../hooks/useLanguage';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../lib/api';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { SectionHeader } from '../components/ui/SectionHeader';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { AlertBanner } from '../components/ui/AlertBanner';
import { StatusBadge } from '../components/ui/StatusBadge';
import { SeverityBadge } from '../components/ui/SeverityBadge';
import { Tabs } from '../components/ui/Tabs';
import {
  ANALYTICS_COPY,
  ANALYTICS_TABS,
  type AnalyticsTabId,
} from '../components/analytics/analyticsCopy';
import {
  DonutBreakdownChart,
  HorizontalRankingBarChart,
  MultiAreaTrendChart,
  MultiLineScoreChart,
  VerticalBarComparisonChart,
} from '../components/analytics/AnalyticsCharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Download,
  FileSpreadsheet,
  Filter,
  Mail,
  PlusCircle,
  Search,
} from 'lucide-react';

function KpiCard({
  label,
  value,
  sublabel,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info';
  onClick?: () => void;
}) {
  const toneBorder =
    tone === 'success'
      ? 'border-emerald-500/30'
      : tone === 'warning'
        ? 'border-amber-500/30'
        : tone === 'danger'
          ? 'border-red-500/30'
          : tone === 'info'
            ? 'border-sky-500/30'
            : 'border-border';

  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-start bg-card border ${toneBorder} rounded-lg p-4 shadow-sm transition-colors ${
        onClick ? 'hover:border-primary/50 cursor-pointer' : ''
      }`}
    >
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="text-2xl font-bold text-foreground mt-1 tabular-nums">{value}</div>
      {sublabel && <div className="text-[11px] text-muted-foreground mt-1">{sublabel}</div>}
    </Tag>
  );
}

export default function OverviewPage() {
  const { isRTL, language } = useLanguage();
  const locale: 'en' | 'ar' = language === 'ar' ? 'ar' : 'en';
  const copy = ANALYTICS_COPY[locale];
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab') as AnalyticsTabId | null;
  const activeTab: AnalyticsTabId =
    tabParam && (ANALYTICS_TABS as readonly string[]).includes(tabParam) ? tabParam : 'overview';

  const [filters, setFilters] = useState({
    datePreset: '30d',
    dateFrom: '',
    dateTo: '',
    entityId: 'all',
    entityType: 'all',
    wcagLevel: 'all',
    severity: 'all',
  });

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Organizations table state
  const [orgSearch, setOrgSearch] = useState('');
  const [orgSort, setOrgSort] = useState<'score_desc' | 'score_asc' | 'critical_desc' | 'delta_desc' | 'last_scan'>('score_desc');
  const [orgPage, setOrgPage] = useState(1);
  const ORG_PAGE_SIZE = 10;

  // Performance comparison state
  const [compareOrgA, setCompareOrgA] = useState('');
  const [compareOrgB, setCompareOrgB] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const res = await apiClient.getEnterpriseAnalytics(filters);
        if (active) {
          setData(res);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load analytics');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [filters]);

  const setTab = (tab: AnalyticsTabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next);
  };

  const handleExportCsv = async () => {
    try {
      setExportingCsv(true);
      const blob = await apiClient.downloadOrganizationRankingsCsv(filters);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'basir-organization-rankings.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    } finally {
      setExportingCsv(false);
    }
  };

  const orgRows = useMemo(() => {
    const rows = (data?.organizations?.rows || []) as any[];
    const q = orgSearch.trim().toLowerCase();
    const filtered = q
      ? rows.filter(
          (r) =>
            r.nameEn.toLowerCase().includes(q) ||
            r.nameAr.toLowerCase().includes(q) ||
            r.code.toLowerCase().includes(q)
        )
      : rows;

    return [...filtered].sort((a, b) => {
      if (orgSort === 'score_desc') return (b.compositeScore ?? -1) - (a.compositeScore ?? -1);
      if (orgSort === 'score_asc') return (a.compositeScore ?? 999) - (b.compositeScore ?? 999);
      if (orgSort === 'critical_desc') return b.criticalCount - a.criticalCount;
      if (orgSort === 'delta_desc') return (b.scoreDeltaPoints ?? -999) - (a.scoreDeltaPoints ?? -999);
      return new Date(b.lastScanAt || 0).getTime() - new Date(a.lastScanAt || 0).getTime();
    });
  }, [data?.organizations?.rows, orgSearch, orgSort]);

  const totalOrgPages = Math.max(1, Math.ceil(orgRows.length / ORG_PAGE_SIZE));
  const pagedOrgRows = orgRows.slice((orgPage - 1) * ORG_PAGE_SIZE, orgPage * ORG_PAGE_SIZE);

  if (loading && !data) {
    return (
      <PageContainer>
        <PageHeader title={copy.pageTitle} description={copy.pageSubtitle} />
        <LoadingSkeleton variant="cards" />
      </PageContainer>
    );
  }

  const kpis = data?.overview?.kpis || {};
  const orgEntitiesList = (data?.organizations?.rows || []) as any[];

  const scoreBandChartData = [
    { name: copy.bands['90-100'], value: data?.overview?.orgScoreBands?.['90-100'] || 0, color: '#10b981' },
    { name: copy.bands['75-89'], value: data?.overview?.orgScoreBands?.['75-89'] || 0, color: '#3b82f6' },
    { name: copy.bands['50-74'], value: data?.overview?.orgScoreBands?.['50-74'] || 0, color: '#f59e0b' },
    { name: copy.bands['<50'], value: data?.overview?.orgScoreBands?.['<50'] || 0, color: '#ef4444' },
    { name: copy.bands.unassessed, value: data?.overview?.orgScoreBands?.unassessed || 0, color: '#94a3b8' },
  ];

  const severityChartData = [
    { name: isRTL ? 'حرج' : 'Critical', value: data?.findings?.severityDist?.critical || 0, color: '#dc2626', filterKey: 'critical' },
    { name: isRTL ? 'مرتفع' : 'High', value: data?.findings?.severityDist?.high || 0, color: '#ea580c', filterKey: 'high' },
    { name: isRTL ? 'متوسط' : 'Moderate', value: data?.findings?.severityDist?.moderate || 0, color: '#d97706', filterKey: 'moderate' },
    { name: isRTL ? 'منخفض' : 'Low', value: data?.findings?.severityDist?.low || 0, color: '#2563eb', filterKey: 'low' },
    { name: isRTL ? 'معلومة' : 'Info', value: data?.findings?.severityDist?.info || 0, color: '#64748b', filterKey: 'info' },
  ];

  const orgComparisonA = orgEntitiesList.find((o) => o.entityId === compareOrgA);
  const orgComparisonB = orgEntitiesList.find((o) => o.entityId === compareOrgB);

  return (
    <PageContainer>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
        <PageHeader title={copy.pageTitle} description={copy.pageSubtitle} />
        <button
          type="button"
          disabled={exportingCsv}
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-card text-xs font-medium hover:bg-muted disabled:opacity-50"
        >
          <Download className="w-4 h-4 text-primary" />
          <span>{copy.exportCsv}</span>
        </button>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {/* Global Analytics Filter Bar */}
      <div className="bg-card border border-border rounded-lg p-3.5 mb-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="overview-filter-date-preset" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{copy.filters.dateRange}:</span>
          </label>
          <select
            id="overview-filter-date-preset"
            aria-label={copy.filters.dateRange}
            value={filters.datePreset}
            onChange={(e) => setFilters((f) => ({ ...f, datePreset: e.target.value }))}
            className="px-2.5 py-1.5 rounded-md border border-input bg-background text-xs"
          >
            <option value="7d">{copy.filters.d7}</option>
            <option value="30d">{copy.filters.d30}</option>
            <option value="90d">{copy.filters.d90}</option>
            <option value="6m">{copy.filters.m6}</option>
            <option value="12m">{copy.filters.m12}</option>
            <option value="all">{copy.filters.allTime}</option>
            <option value="custom">{copy.filters.custom}</option>
          </select>

          {filters.datePreset === 'custom' && (
            <div className="flex items-center gap-2">
              <label htmlFor="overview-filter-date-from" className="sr-only">
                {isRTL ? 'من تاريخ' : 'From date'}
              </label>
              <input
                id="overview-filter-date-from"
                type="date"
                aria-label={isRTL ? 'من تاريخ' : 'From date'}
                value={filters.dateFrom}
                onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
                className="px-2 py-1 rounded-md border border-input bg-background text-xs"
              />
              <label htmlFor="overview-filter-date-to" className="sr-only">
                {isRTL ? 'إلى تاريخ' : 'To date'}
              </label>
              <input
                id="overview-filter-date-to"
                type="date"
                aria-label={isRTL ? 'إلى تاريخ' : 'To date'}
                value={filters.dateTo}
                onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
                className="px-2 py-1 rounded-md border border-input bg-background text-xs"
              />
            </div>
          )}

          <label htmlFor="overview-filter-entity-type" className="sr-only">
            {isRTL ? 'نوع الجهة' : 'Organization type'}
          </label>
          <select
            id="overview-filter-entity-type"
            aria-label={isRTL ? 'نوع الجهة' : 'Organization type'}
            value={filters.entityType}
            onChange={(e) => setFilters((f) => ({ ...f, entityType: e.target.value }))}
            className="px-2.5 py-1.5 rounded-md border border-input bg-background text-xs"
          >
            <option value="all">{copy.filters.allTypes}</option>
            <option value="government">{copy.filters.government}</option>
            <option value="private">{copy.filters.private}</option>
          </select>

          <label htmlFor="overview-filter-entity-id" className="sr-only">
            {isRTL ? 'تصفية حسب الجهة' : 'Filter by organization'}
          </label>
          <select
            id="overview-filter-entity-id"
            aria-label={isRTL ? 'تصفية حسب الجهة' : 'Filter by organization'}
            value={filters.entityId}
            onChange={(e) => setFilters((f) => ({ ...f, entityId: e.target.value }))}
            className="px-2.5 py-1.5 rounded-md border border-input bg-background text-xs max-w-[200px]"
          >
            <option value="all">{copy.filters.allEntities}</option>
            {orgEntitiesList.map((e) => (
              <option key={e.entityId} value={e.entityId}>
                {isRTL ? e.nameAr : e.nameEn}
              </option>
            ))}
          </select>

          <label htmlFor="overview-filter-wcag-level" className="sr-only">
            {isRTL ? 'مستوى WCAG' : 'WCAG Level'}
          </label>
          <select
            id="overview-filter-wcag-level"
            aria-label={isRTL ? 'مستوى WCAG' : 'WCAG Level'}
            value={filters.wcagLevel}
            onChange={(e) => setFilters((f) => ({ ...f, wcagLevel: e.target.value }))}
            className="px-2.5 py-1.5 rounded-md border border-input bg-background text-xs"
          >
            <option value="all">{copy.filters.allLevels}</option>
            <option value="A">WCAG A</option>
            <option value="AA">WCAG AA</option>
            <option value="AAA">WCAG AAA</option>
          </select>

          <label htmlFor="overview-filter-severity" className="sr-only">
            {isRTL ? 'شدة الخطورة' : 'Severity'}
          </label>
          <select
            id="overview-filter-severity"
            aria-label={isRTL ? 'شدة الخطورة' : 'Severity'}
            value={filters.severity}
            onChange={(e) => setFilters((f) => ({ ...f, severity: e.target.value }))}
            className="px-2.5 py-1.5 rounded-md border border-input bg-background text-xs"
          >
            <option value="all">{copy.filters.allSeverities}</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="moderate">Moderate</option>
            <option value="low">Low</option>
          </select>

          <button
            type="button"
            onClick={() =>
              setFilters({
                datePreset: '30d',
                dateFrom: '',
                dateTo: '',
                entityId: 'all',
                entityType: 'all',
                wcagLevel: 'all',
                severity: 'all',
              })
            }
            className="text-xs text-primary hover:underline ms-auto"
          >
            {copy.filters.reset}
          </button>
        </div>
        <p className="text-[11px] text-muted-foreground mt-2">{copy.snapshotNote}</p>
      </div>

      {/* 8-Tab Navigation */}
      <Tabs
        items={ANALYTICS_TABS.map((tabId) => ({ id: tabId, label: copy.tabs[tabId] }))}
        activeId={activeTab}
        onChange={(id) => setTab(id as AnalyticsTabId)}
        variant="pills"
        idPrefix="overview"
        ariaLabel={isRTL ? 'أقسام لوحة التحليلات' : 'Analytics sections'}
        className="mb-6"
      />
      <div className="sr-only" aria-live="polite">
        {copy.tabs[activeTab]}
      </div>

      <div
        role="tabpanel"
        id={`overview-panel-${activeTab}`}
        aria-labelledby={`overview-tab-${activeTab}`}
        tabIndex={0}
        className="focus:outline-none"
      >
      {/* TAB 1: EXECUTIVE OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-9 space-y-6">
            {/* Grouped KPI Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <KpiCard
                label={isRTL ? 'الجهات المسجلة' : 'Registered Organizations'}
                value={kpis.totalOrganizations ?? 0}
                sublabel={`${kpis.organizationsAssessed ?? 0} ${isRTL ? 'مقيّمة' : 'assessed'}`}
                onClick={() => setTab('organizations')}
              />
              <KpiCard
                label={isRTL ? 'الأصول المسجلة' : 'Registered Properties'}
                value={kpis.totalProperties ?? 0}
                sublabel={`${kpis.websitesAssessed ?? 0} ${isRTL ? 'مفحوصة' : 'assessed'} · ${kpis.websitesNotAssessed ?? 0} ${isRTL ? 'غير مفحوصة' : 'pending'}`}
                onClick={() => setTab('accessibility')}
              />
              <KpiCard
                label={isRTL ? 'متوسط WCAG A / AA' : 'Avg WCAG A / AA'}
                value={`${kpis.avgScoreA ?? '—'}% / ${kpis.avgScoreAA ?? '—'}%`}
                sublabel={isRTL ? 'درجة آلية للمحفظة' : 'Automated portfolio avg'}
                tone="info"
                onClick={() => setTab('accessibility')}
              />
              <KpiCard
                label={isRTL ? 'النتائج الحرجة / المرتفعة' : 'Critical / High Findings'}
                value={`${kpis.criticalFindings ?? 0} / ${kpis.highFindings ?? 0}`}
                sublabel={`${kpis.needsReviewFindings ?? 0} ${isRTL ? 'تحتاج مراجعة' : 'needs review'}`}
                tone={kpis.criticalFindings > 0 ? 'danger' : 'default'}
                onClick={() => setTab('findings')}
              />
              <KpiCard
                label={isRTL ? 'جهات تتحسن / تحتاج انتباه' : 'Improving / Needs Attention'}
                value={`${kpis.organizationsImproving ?? 0} / ${kpis.organizationsNeedingAttention ?? 0}`}
                tone="warning"
                onClick={() => setTab('trends')}
              />
              <KpiCard
                label={isRTL ? 'الفحوصات في الفترة' : 'Scans in Period'}
                value={kpis.scansInPeriod ?? 0}
                sublabel={`${kpis.completedScansInPeriod ?? 0} ${isRTL ? 'مكتمل' : 'completed'} · ${kpis.runningScans ?? 0} ${isRTL ? 'قيد التشغيل' : 'running'}`}
                onClick={() => setTab('operations')}
              />
              <KpiCard
                label={isRTL ? 'التقييمات العامة (الزوار)' : 'Public Assessments'}
                value={kpis.publicRequestsInPeriod ?? 0}
                sublabel={`${kpis.publicEmailsDelivered ?? 0} ${isRTL ? 'تم التسليم' : 'delivered'}`}
                tone="success"
                onClick={() => setTab('external')}
              />
              <KpiCard
                label={isRTL ? 'الفحوصات السريعة (On-the-fly)' : 'Quick Scans (On-the-fly)'}
                value={kpis.quickScansInPeriod ?? 0}
                sublabel={isRTL ? 'نشاط مستخدمي اللوحة' : 'Dashboard user scans'}
                onClick={() => setTab('external')}
              />
            </div>

            {/* Portfolio Snapshot + Activity Trend */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
                <SectionHeader
                  title={isRTL ? 'توزيع الجهات حسب نطاق الدرجة' : 'Organizations by Score Band'}
                />
                <DonutBreakdownChart
                  data={scoreBandChartData}
                  emptyTitle={copy.noData}
                  emptyHint={copy.noDataHint}
                />
              </div>

              <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
                <SectionHeader
                  title={isRTL ? 'اتجاه نشاط المحفظة والتقييمات' : 'Portfolio Activity Trend'}
                />
                <MultiAreaTrendChart
                  data={data?.overview?.activityTrend || []}
                  series={[
                    { key: 'completedScans', label: isRTL ? 'فحوصات مكتملة' : 'Completed Scans', color: '#059669' },
                    { key: 'websitesAssessed', label: isRTL ? 'مواقع مفحوصة' : 'Websites Assessed', color: '#2563eb' },
                    { key: 'publicRequests', label: isRTL ? 'طلبات عامة' : 'Public Requests', color: '#d97706' },
                  ]}
                  emptyTitle={copy.noData}
                  emptyHint={copy.noDataHint}
                />
              </div>
            </div>

            {/* Leaderboard Preview */}
            <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <SectionHeader title={isRTL ? 'معاينة تصنيف الجهات' : 'Customer Leaderboard Preview'} />
                <button
                  type="button"
                  onClick={() => setTab('organizations')}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {copy.viewAll} →
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  {
                    title: isRTL ? 'الأعلى أداءً' : 'Highest Performing',
                    list: data?.overview?.highestPerforming || [],
                    mode: 'score',
                  },
                  {
                    title: isRTL ? 'الأكثر تحسناً' : 'Most Improved',
                    list: data?.overview?.mostImproved || [],
                    mode: 'delta',
                  },
                  {
                    title: isRTL ? 'تحتاج انتباه' : 'Needs Attention',
                    list: data?.overview?.needsAttention || [],
                    mode: 'attention',
                  },
                ].map((col, idx) => (
                  <div key={idx} className="border border-border rounded-lg p-3 bg-muted/20 space-y-2">
                    <div className="text-xs font-semibold text-foreground">{col.title}</div>
                    {col.list.length === 0 ? (
                      <div className="text-xs text-muted-foreground py-3">{copy.noData}</div>
                    ) : (
                      col.list.map((o: any) => (
                        <Link
                          key={o.entityId}
                          to={`/entities/${o.entityId}`}
                          className="flex items-center justify-between text-xs p-2 rounded bg-card border border-border/60 hover:border-primary/40"
                        >
                          <span className="truncate font-medium me-2">
                            {isRTL ? o.nameAr : o.nameEn}
                          </span>
                          <span className="font-mono font-semibold shrink-0">
                            {col.mode === 'delta'
                              ? `+${o.scoreDeltaPoints} pp`
                              : col.mode === 'attention'
                                ? `${o.criticalCount} crit`
                                : `${o.compositeScore ?? '—'}%`}
                          </span>
                        </Link>
                      ))
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Compact Quick Actions Side Panel (Desktop right/end, Mobile below) */}
          <aside className="xl:col-span-3 space-y-4">
            <div className="bg-card border border-border rounded-lg p-4 shadow-sm space-y-2.5">
              <div className="text-sm font-semibold text-foreground mb-2">{copy.quickActions}</div>
              <Link
                to="/scans/new"
                className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border hover:bg-muted text-xs font-medium"
              >
                <PlusCircle className="w-4 h-4 text-primary" />
                <span>{isRTL ? 'فحص سريع جديد' : 'New Quick Scan'}</span>
              </Link>
              {isAdmin && (
                <Link
                  to="/entities"
                  className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border hover:bg-muted text-xs font-medium"
                >
                  <Building2 className="w-4 h-4 text-sky-600" />
                  <span>{isRTL ? 'تسجيل جهة جديدة' : 'Register Entity'}</span>
                </Link>
              )}
              <Link
                to="/reports"
                className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border hover:bg-muted text-xs font-medium"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>{isRTL ? 'مركز التقارير' : 'Open Reports Center'}</span>
              </Link>
              <Link
                to="/public-assessments"
                className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border hover:bg-muted text-xs font-medium"
              >
                <Mail className="w-4 h-4 text-amber-600" />
                <span>{isRTL ? 'التقييمات العامة' : 'Open Public Assessments'}</span>
              </Link>
            </div>
            <div className="bg-muted/30 border border-border rounded-lg p-3.5 text-[11px] text-muted-foreground">
              {copy.automatedDisclaimer}
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: REGISTERED ORGANIZATIONS */}
      {activeTab === 'organizations' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard label={isRTL ? 'إجمالي الجهات' : 'Total Organizations'} value={kpis.totalOrganizations ?? 0} />
            <KpiCard label={isRTL ? 'جهات مقيّمة' : 'Assessed Organizations'} value={kpis.organizationsAssessed ?? 0} tone="success" />
            <KpiCard label={isRTL ? 'جهات غير مقيّمة' : 'Never Assessed'} value={kpis.organizationsNeverAssessed ?? 0} tone="warning" />
            <KpiCard label={isRTL ? 'جهات تتحسن' : 'Improving Organizations'} value={kpis.organizationsImproving ?? 0} tone="info" />
          </div>

          {/* Search & Sort Controls */}
          <div className="bg-card border border-border rounded-lg p-4 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-muted-foreground absolute start-3 top-2.5" aria-hidden="true" />
                <label htmlFor="overview-org-search" className="sr-only">
                  {isRTL ? 'ابحث باسم الجهة أو الرمز' : 'Search organization name or code'}
                </label>
                <input
                  id="overview-org-search"
                  type="text"
                  aria-label={isRTL ? 'ابحث باسم الجهة أو الرمز' : 'Search organization name or code'}
                  value={orgSearch}
                  onChange={(e) => {
                    setOrgSearch(e.target.value);
                    setOrgPage(1);
                  }}
                  placeholder={isRTL ? 'ابحث باسم الجهة أو الرمز...' : 'Search organization name or code...'}
                  className="w-full ps-9 pe-3 py-1.5 rounded-md border border-input bg-background text-xs"
                />
              </div>
              <label htmlFor="overview-org-sort" className="sr-only">
                {isRTL ? 'ترتيب الجهات' : 'Sort organizations'}
              </label>
              <select
                id="overview-org-sort"
                aria-label={isRTL ? 'ترتيب الجهات' : 'Sort organizations'}
                value={orgSort}
                onChange={(e) => setOrgSort(e.target.value as any)}
                className="px-3 py-1.5 rounded-md border border-input bg-background text-xs"
              >
                <option value="score_desc">{isRTL ? 'الأعلى درجة' : 'Highest Score'}</option>
                <option value="score_asc">{isRTL ? 'الأقل درجة' : 'Lowest Score'}</option>
                <option value="critical_desc">{isRTL ? 'الأكثر نتائج حرجة' : 'Most Critical Issues'}</option>
                <option value="delta_desc">{isRTL ? 'الأكثر تحسناً' : 'Most Improved'}</option>
                <option value="last_scan">{isRTL ? 'أحدث فحص' : 'Latest Assessment'}</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border">
                  <tr>
                    <th scope="col" className="text-start p-2.5 font-semibold">{isRTL ? 'الجهة' : 'Organization'}</th>
                    <th scope="col" className="text-start p-2.5 font-semibold">{isRTL ? 'النوع' : 'Type'}</th>
                    <th scope="col" className="text-end p-2.5 font-semibold">{isRTL ? 'الأصول' : 'Websites'}</th>
                    <th scope="col" className="text-end p-2.5 font-semibold">{isRTL ? 'آخر درجة' : 'Latest Score'}</th>
                    <th scope="col" className="text-end p-2.5 font-semibold">{isRTL ? 'حرج' : 'Critical'}</th>
                    <th scope="col" className="text-end p-2.5 font-semibold">{isRTL ? 'مرتفع' : 'High'}</th>
                    <th scope="col" className="text-end p-2.5 font-semibold">{isRTL ? 'التحسن' : 'Trend'}</th>
                    <th scope="col" className="text-start p-2.5 font-semibold">{isRTL ? 'أسباب الانتباه' : 'Attention Signals'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagedOrgRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-muted-foreground">
                        {copy.noData}
                      </td>
                    </tr>
                  ) : (
                    pagedOrgRows.map((o) => (
                      <tr key={o.entityId} className="hover:bg-muted/30">
                        <td className="p-2.5 font-medium">
                          <Link to={`/entities/${o.entityId}`} className="text-primary hover:underline">
                            {isRTL ? o.nameAr : o.nameEn}
                          </Link>
                          <div className="text-[10px] text-muted-foreground" dir="ltr">
                            {o.code}
                          </div>
                        </td>
                        <td className="p-2.5 capitalize">{o.type}</td>
                        <td className="p-2.5 text-end tabular-nums">
                          {o.assessedProperties}/{o.totalProperties}
                        </td>
                        <td className="p-2.5 text-end font-semibold tabular-nums">
                          {o.compositeScore !== null ? `${o.compositeScore}%` : '—'}
                        </td>
                        <td className="p-2.5 text-end tabular-nums text-red-600 font-medium">{o.criticalCount}</td>
                        <td className="p-2.5 text-end tabular-nums text-orange-600">{o.highCount}</td>
                        <td className="p-2.5 text-end tabular-nums">
                          {o.scoreDeltaPoints !== null ? (
                            <span className={o.scoreDeltaPoints >= 0 ? 'text-emerald-600' : 'text-red-600'}>
                              {o.scoreDeltaPoints >= 0 ? `+${o.scoreDeltaPoints}` : o.scoreDeltaPoints} pp
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="p-2.5">
                          <div className="flex flex-wrap gap-1">
                            {o.attentionReasons.map((r: string) => (
                              <span
                                key={r}
                                className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px]"
                              >
                                {(copy.reasons as Record<string, string>)[r] || r}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {totalOrgPages > 1 && (
              <div className="flex items-center justify-between text-xs pt-2">
                <span className="text-muted-foreground">
                  {orgPage} / {totalOrgPages} ({orgRows.length})
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={orgPage <= 1}
                    onClick={() => setOrgPage((p) => p - 1)}
                    className="px-2.5 py-1 rounded border border-border disabled:opacity-40"
                  >
                    {isRTL ? 'السابق' : 'Prev'}
                  </button>
                  <button
                    disabled={orgPage >= totalOrgPages}
                    onClick={() => setOrgPage((p) => p + 1)}
                    className="px-2.5 py-1 rounded border border-border disabled:opacity-40"
                  >
                    {isRTL ? 'التالي' : 'Next'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ACCESSIBILITY PERFORMANCE */}
      {activeTab === 'accessibility' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard label="WCAG Level A" value={data?.accessibility?.avgScoreA !== null ? `${data.accessibility.avgScoreA}%` : '—'} />
            <KpiCard label="WCAG Level AA" value={data?.accessibility?.avgScoreAA !== null ? `${data.accessibility.avgScoreAA}%` : '—'} tone="info" />
            <KpiCard label={isRTL ? 'الوسيط' : 'Median Score'} value={data?.accessibility?.medianCompositeScore !== null ? `${data.accessibility.medianCompositeScore}%` : '—'} />
            <KpiCard
              label={isRTL ? 'نسبة التغطية' : 'Assessment Coverage'}
              value={`${data?.metadata?.assessedPropertiesCount || 0} / ${data?.metadata?.registeredPropertiesCount || 0}`}
              sublabel={isRTL ? 'أصول مفحوصة / إجمالي الأصول' : 'Assessed / Registered Properties'}
              tone="success"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
              <SectionHeader title={isRTL ? 'درجات الجهات (انقر للتفاصيل)' : 'Accessibility Score by Organization'} />
              <HorizontalRankingBarChart
                data={orgEntitiesList
                  .filter((o) => o.compositeScore !== null)
                  .slice(0, 12)
                  .map((o) => ({
                    id: o.entityId,
                    name: isRTL ? o.nameAr : o.nameEn,
                    value: o.compositeScore,
                  }))}
                valueLabel={isRTL ? 'الدرجة %' : 'Score %'}
                emptyTitle={copy.noData}
                emptyHint={copy.noDataHint}
                onSelectBar={(id) => navigate(`/entities/${id}`)}
              />
            </div>

            <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
              <SectionHeader title={isRTL ? 'توزيع درجات الأصول' : 'Website Score Distribution'} />
              <VerticalBarComparisonChart
                data={[
                  { band: '90-100', count: data?.accessibility?.propScoreBands?.['90-100'] || 0 },
                  { band: '75-89', count: data?.accessibility?.propScoreBands?.['75-89'] || 0 },
                  { band: '50-74', count: data?.accessibility?.propScoreBands?.['50-74'] || 0 },
                  { band: '<50', count: data?.accessibility?.propScoreBands?.['<50'] || 0 },
                ]}
                xKey="band"
                bars={[{ key: 'count', label: isRTL ? 'عدد المواقع' : 'Properties', color: '#2563eb' }]}
                emptyTitle={copy.noData}
                emptyHint={copy.noDataHint}
              />
            </div>
          </div>

          {/* Organization Side-by-Side Comparison */}
          <div className="bg-card border border-border rounded-lg p-5 shadow-sm space-y-4">
            <SectionHeader title={isRTL ? 'مقارنة أداء جهتين' : 'Compare Two Organizations'} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="overview-compare-org-a" className="sr-only">
                  {isRTL ? 'الجهة الأولى للمقارنة' : 'Organization A for comparison'}
                </label>
                <select
                  id="overview-compare-org-a"
                  aria-label={isRTL ? 'الجهة الأولى للمقارنة' : 'Organization A for comparison'}
                  value={compareOrgA}
                  onChange={(e) => setCompareOrgA(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border border-input bg-background text-xs"
                >
                  <option value="">{isRTL ? 'اختر الجهة الأولى' : 'Select Organization A'}</option>
                  {orgEntitiesList.map((o) => (
                    <option key={o.entityId} value={o.entityId}>{isRTL ? o.nameAr : o.nameEn}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="overview-compare-org-b" className="sr-only">
                  {isRTL ? 'الجهة الثانية للمقارنة' : 'Organization B for comparison'}
                </label>
                <select
                  id="overview-compare-org-b"
                  aria-label={isRTL ? 'الجهة الثانية للمقارنة' : 'Organization B for comparison'}
                  value={compareOrgB}
                  onChange={(e) => setCompareOrgB(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border border-input bg-background text-xs"
                >
                  <option value="">{isRTL ? 'اختر الجهة الثانية' : 'Select Organization B'}</option>
                  {orgEntitiesList.map((o) => (
                    <option key={o.entityId} value={o.entityId}>{isRTL ? o.nameAr : o.nameEn}</option>
                  ))}
                </select>
              </div>
            </div>
            {orgComparisonA && orgComparisonB && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {[orgComparisonA, orgComparisonB].map((item) => (
                  <div key={item.entityId} className="border border-border rounded-lg p-4 bg-muted/20 space-y-1.5">
                    <div className="font-bold text-sm">{isRTL ? item.nameAr : item.nameEn}</div>
                    <div>{isRTL ? 'الدرجة المجمعة:' : 'Composite Score:'} <strong>{item.compositeScore ?? '—'}%</strong></div>
                    <div>{isRTL ? 'التغطية:' : 'Coverage:'} {item.assessedProperties}/{item.totalProperties} ({item.assessmentCoveragePct}%)</div>
                    <div>{isRTL ? 'حرج / مرتفع:' : 'Critical / High:'} {item.criticalCount} / {item.highCount}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: FINDINGS & WCAG INSIGHTS */}
      {activeTab === 'findings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard label={isRTL ? 'إجمالي التكرارات (اللقطة الحالية)' : 'Total Occurrences (Snapshot)'} value={data?.findings?.totalOccurrences ?? 0} />
            <KpiCard label={isRTL ? 'الأنماط الفريدة' : 'Unique Issue Patterns'} value={data?.findings?.uniquePatternsCount ?? 0} tone="info" />
            <KpiCard label={isRTL ? 'حرج' : 'Critical'} value={data?.findings?.severityDist?.critical ?? 0} tone="danger" />
            <KpiCard label={isRTL ? 'يحتاج مراجعة' : 'Needs Review'} value={data?.findings?.needsReviewCount ?? 0} tone="warning" onClick={() => navigate('/findings?status=needs_review')} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
              <SectionHeader title={isRTL ? 'توزيع الشدة (انقر للتصفية)' : 'Severity Distribution (Click to Drill Down)'} />
              <DonutBreakdownChart
                data={severityChartData}
                emptyTitle={copy.noData}
                emptyHint={copy.noDataHint}
                onSelectSlice={(item) => item.filterKey && navigate(`/findings?severity=${item.filterKey}`)}
              />
            </div>

            <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
              <SectionHeader title={isRTL ? 'النتائج حسب مبادئ WCAG' : 'Findings by WCAG Principle'} />
              <VerticalBarComparisonChart
                data={[
                  { principle: 'Perceivable', count: data?.findings?.wcagPrincipleDist?.Perceivable || 0 },
                  { principle: 'Operable', count: data?.findings?.wcagPrincipleDist?.Operable || 0 },
                  { principle: 'Understandable', count: data?.findings?.wcagPrincipleDist?.Understandable || 0 },
                  { principle: 'Robust', count: data?.findings?.wcagPrincipleDist?.Robust || 0 },
                ]}
                xKey="principle"
                bars={[{ key: 'count', label: isRTL ? 'التكرارات' : 'Occurrences', color: '#7c3aed' }]}
                emptyTitle={copy.noData}
                emptyHint={copy.noDataHint}
              />
            </div>
          </div>

          <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
            <SectionHeader title={isRTL ? 'مقارنة الشدة عبر الجهات' : 'Severity Comparison Across Organizations'} />
            <VerticalBarComparisonChart
              data={orgEntitiesList.slice(0, 10).map((o) => ({
                name: (isRTL ? o.nameAr : o.nameEn).slice(0, 18),
                critical: o.criticalCount,
                high: o.highCount,
                moderate: o.moderateCount,
                low: o.lowCount,
              }))}
              xKey="name"
              stacked
              bars={[
                { key: 'critical', label: isRTL ? 'حرج' : 'Critical', color: '#dc2626' },
                { key: 'high', label: isRTL ? 'مرتفع' : 'High', color: '#ea580c' },
                { key: 'moderate', label: isRTL ? 'متوسط' : 'Moderate', color: '#d97706' },
                { key: 'low', label: isRTL ? 'منخفض' : 'Low', color: '#2563eb' },
              ]}
              emptyTitle={copy.noData}
              emptyHint={copy.noDataHint}
            />
          </div>

          <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
            <SectionHeader title={isRTL ? 'أكثر الأنماط تكراراً' : 'Top Recurring Issue Patterns'} />
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border">
                  <tr>
                    <th scope="col" className="text-start p-2.5">Rule / WCAG</th>
                    <th scope="col" className="text-start p-2.5">{isRTL ? 'المستوى' : 'Level'}</th>
                    <th scope="col" className="text-start p-2.5">{isRTL ? 'الشدة' : 'Severity'}</th>
                    <th scope="col" className="text-end p-2.5">{isRTL ? 'التكرارات' : 'Occurrences'}</th>
                    <th scope="col" className="text-end p-2.5">{isRTL ? 'الفحوصات المتأثرة' : 'Affected Scans'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(data?.findings?.topPatterns || []).map((p: any, idx: number) => (
                    <tr key={idx} className="hover:bg-muted/40">
                      <td className="p-2.5 font-mono" dir="ltr">
                        <button
                          type="button"
                          onClick={() => navigate(`/findings?wcagId=${encodeURIComponent(p.wcagId || p.ruleId)}`)}
                          className="text-primary hover:underline text-start font-mono"
                        >
                          {p.wcagId || p.ruleId} ({p.ruleId})
                        </button>
                      </td>
                      <td className="p-2.5">{p.level}</td>
                      <td className="p-2.5"><SeverityBadge severity={p.severity} /></td>
                      <td className="p-2.5 text-end font-semibold">{p.occurrences}</td>
                      <td className="p-2.5 text-end">{p.affectedScans}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: TRENDS & IMPROVEMENTS */}
      {activeTab === 'trends' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard label={isRTL ? 'جهات تتحسن' : 'Improving Organizations'} value={data?.trends?.improvingCount ?? 0} tone="success" />
            <KpiCard label={isRTL ? 'جهات تتراجع' : 'Declining Organizations'} value={data?.trends?.decliningCount ?? 0} tone="danger" />
            <KpiCard label={isRTL ? 'جهات مستقرة' : 'Stable Organizations'} value={data?.trends?.stableCount ?? 0} />
            <KpiCard
              label={isRTL ? 'متوسط التغير (نقطة مئوية)' : 'Avg Change (Percentage Points)'}
              value={data?.trends?.avgImprovementPoints !== null ? `${data.trends.avgImprovementPoints > 0 ? '+' : ''}${data.trends.avgImprovementPoints} pp` : '—'}
              tone="info"
            />
          </div>

          <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
            <SectionHeader title={isRTL ? 'تطور متوسط درجات WCAG A و AA' : 'Historical WCAG A & AA Score Trend'} />
            <MultiLineScoreChart
              data={data?.trends?.historicalScoreTrend || []}
              series={[
                { key: 'avgScoreA', label: 'WCAG A', color: '#059669' },
                { key: 'avgScoreAA', label: 'WCAG AA', color: '#2563eb' },
              ]}
              emptyTitle={copy.noData}
              emptyHint={copy.noDataHint}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
              <SectionHeader title={isRTL ? 'الأكثر تحسناً (نقاط مئوية)' : 'Greatest Property Improvements (pp)'} />
              {(data?.trends?.topImprovers || []).length === 0 ? (
                <div className="text-xs text-muted-foreground py-4">{copy.noData}</div>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.trends.topImprovers.map((p: any) => (
                    <div key={p.propertyId} className="flex items-center justify-between p-2.5 rounded border border-border">
                      <div>
                        <div className="font-semibold" dir="ltr">{p.domain}</div>
                        <div className="text-[11px] text-muted-foreground">{p.previousComposite}% → {p.latestComposite}%</div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                        <ArrowUpRight className="w-3.5 h-3.5" />+{p.deltaPoints} pp
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
              <SectionHeader title={isRTL ? 'الأكثر تراجعاً (نقاط مئوية)' : 'Greatest Property Deteriorations (pp)'} />
              {(data?.trends?.topDecliners || []).length === 0 ? (
                <div className="text-xs text-muted-foreground py-4">{copy.noData}</div>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.trends.topDecliners.map((p: any) => (
                    <div key={p.propertyId} className="flex items-center justify-between p-2.5 rounded border border-border">
                      <div>
                        <div className="font-semibold" dir="ltr">{p.domain}</div>
                        <div className="text-[11px] text-muted-foreground">{p.previousComposite}% → {p.latestComposite}%</div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-red-600 font-bold">
                        <ArrowDownRight className="w-3.5 h-3.5" />{p.deltaPoints} pp
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: EXTERNAL ASSESSMENTS */}
      {activeTab === 'external' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard label={isRTL ? 'طلبات التقييم العام' : 'Public Requests (Period)'} value={data?.externalAssessments?.kpis?.requestsInPeriod ?? 0} />
            <KpiCard label={isRTL ? 'مكتملة' : 'Completed'} value={data?.externalAssessments?.kpis?.completed ?? 0} tone="success" />
            <KpiCard label={isRTL ? 'رسائل البريد المسلمة' : 'Emails Delivered'} value={data?.externalAssessments?.kpis?.emailsDelivered ?? 0} tone="info" />
            <KpiCard label={isRTL ? 'الفحوصات السريعة (On-the-fly)' : 'Quick Scans (Dashboard)'} value={data?.externalAssessments?.quickScans?.inPeriod ?? 0} sublabel={`${data?.externalAssessments?.quickScans?.uniqueDomains ?? 0} ${isRTL ? 'نطاقات فريدة' : 'unique domains'}`} />
          </div>

          <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
            <SectionHeader title={isRTL ? 'سجل الزوار والجهات المحتملة (التقييم العام)' : 'External Prospect Requests (Public Assessment)'} />
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b border-border">
                  <tr>
                    <th scope="col" className="text-start p-2.5">{isRTL ? 'الرمز' : 'Code'}</th>
                    <th scope="col" className="text-start p-2.5">{isRTL ? 'الاسم / الجهة' : 'Visitor / Organization'}</th>
                    <th scope="col" className="text-start p-2.5">{isRTL ? 'البريد' : 'Email'}</th>
                    <th scope="col" className="text-start p-2.5">{isRTL ? 'الموقع' : 'Website'}</th>
                    <th scope="col" className="text-start p-2.5">{isRTL ? 'الحالة' : 'Status'}</th>
                    <th scope="col" className="text-start p-2.5">{isRTL ? 'البريد' : 'Email Delivery'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(data?.externalAssessments?.prospects || []).length === 0 ? (
                    <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">{copy.noData}</td></tr>
                  ) : (
                    data.externalAssessments.prospects.map((p: any) => (
                      <tr key={p.id} className="hover:bg-muted/30">
                        <td className="p-2.5 font-mono" dir="ltr">{p.requestCode}</td>
                        <td className="p-2.5">{p.organization || p.fullName}</td>
                        <td className="p-2.5 font-mono" dir="ltr">{p.email}</td>
                        <td className="p-2.5 font-mono" dir="ltr">{p.hostname}</td>
                        <td className="p-2.5"><StatusBadge status={p.requestStatus.toLowerCase()} /></td>
                        <td className="p-2.5">{p.emailStatus}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: WIDGET & ASSISTIVE EXPERIENCE */}
      {activeTab === 'widget' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard label={isRTL ? 'مواقع الشركاء' : 'Partner Sites'} value={data?.widgetExperience?.kpis?.partnerSitesTotal ?? 0} />
            <KpiCard label={isRTL ? 'مواقع بخرائط مساعدة' : 'Sites with AssistiveMaps'} value={data?.widgetExperience?.kpis?.sitesWithAssistiveMaps ?? 0} tone="success" />
            <KpiCard label={isRTL ? 'مرات فتح الأداة' : 'Widget Opens (Events)'} value={data?.widgetExperience?.kpis?.widgetOpens ?? 0} tone="info" />
            <KpiCard label={isRTL ? 'تفعيل الصوت / الأوامر' : 'Voice / Commands'} value={`${data?.widgetExperience?.kpis?.voiceEnabled ?? 0} / ${data?.widgetExperience?.kpis?.commandsUsed ?? 0}`} />
          </div>

          <div className="bg-card border border-border rounded-lg p-5 shadow-sm">
            <SectionHeader title={isRTL ? 'اتجاه استخدام الأداة المساعدة' : 'Widget Usage Trend (Event Totals)'} />
            <MultiAreaTrendChart
              data={data?.widgetExperience?.usageTrend || []}
              series={[
                { key: 'pageViews', label: isRTL ? 'جلسات فريدة' : 'Unique Sessions', color: '#64748b' },
                { key: 'widgetOpens', label: isRTL ? 'فتح الأداة' : 'Widget Opens', color: '#059669' },
                { key: 'voiceEnabled', label: isRTL ? 'تفعيل الصوت' : 'Voice Enabled', color: '#2563eb' },
                { key: 'commandsUsed', label: isRTL ? 'استخدام الأوامر' : 'Commands Used', color: '#d97706' },
              ]}
              emptyTitle={copy.noData}
              emptyHint={copy.noDataHint}
            />
          </div>
        </div>
      )}

      {/* TAB 8: PLATFORM OPERATIONS */}
      {activeTab === 'operations' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <KpiCard label={isRTL ? 'فحوصات قيد التشغيل' : 'Running / Queued Scans'} value={data?.operations?.scanOps?.running ?? 0} tone="info" />
            <KpiCard
              label={isRTL ? 'معدل نجاح الفحص' : 'Scan Success Rate'}
              value={data?.operations?.scanOps?.successRatePct !== null ? `${data.operations.scanOps.successRatePct}%` : '—'}
              tone="success"
            />
            <KpiCard
              label={isRTL ? 'متوسط مدة الفحص' : 'Avg Scan Duration'}
              value={
                data?.operations?.scanOps?.avgDurationMs !== null
                  ? `${Math.round(data.operations.scanOps.avgDurationMs / 1000)}s`
                  : '—'
              }
            />
            <KpiCard
              label={isRTL ? 'حسابات لوحة التحكم' : 'Dashboard Accounts'}
              value={`${data?.operations?.users?.totalAccounts ?? 0} (${data?.operations?.users?.adminCount ?? 0} admin)`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-card border border-border rounded-lg p-5 shadow-sm space-y-2 text-xs">
              <SectionHeader title={isRTL ? 'عمليات التقارير والبريد' : 'Report & Delivery Operations'} />
              <div className="flex justify-between py-1.5 border-b border-border">
                <span>{isRTL ? 'ملفات PDF العامة الجاهزة' : 'Public PDFs Ready'}</span>
                <strong>{data?.operations?.reportOps?.publicPdfsReady ?? 0}</strong>
              </div>
              <div className="flex justify-between py-1.5 border-b border-border">
                <span>{isRTL ? 'ملفات Excel العامة الجاهزة' : 'Public Excels Ready'}</span>
                <strong>{data?.operations?.reportOps?.publicExcelsReady ?? 0}</strong>
              </div>
              <div className="flex justify-between py-1.5 border-b border-border">
                <span>{isRTL ? 'رسائل البريد المسلمة' : 'Public Emails Delivered'}</span>
                <strong className="text-emerald-600">{data?.operations?.reportOps?.publicEmailsDelivered ?? 0}</strong>
              </div>
              <div className="flex justify-between py-1.5">
                <span>{isRTL ? 'رسائل البريد الفاشلة' : 'Public Emails Failed'}</span>
                <strong className="text-red-600">{data?.operations?.reportOps?.publicEmailsFailed ?? 0}</strong>
              </div>
            </div>

            {isAdmin && (data?.operations?.users?.recentAccounts || []).length > 0 && (
              <div className="bg-card border border-border rounded-lg p-5 shadow-sm space-y-2 text-xs">
                <SectionHeader title={isRTL ? 'أحدث الحسابات المضافة' : 'Recently Provisioned Accounts (Admin)'} />
                {data.operations.users.recentAccounts.map((u: any, idx: number) => (
                  <div key={idx} className="flex items-center justify-between py-1.5 border-b border-border last:border-0">
                    <span className="font-mono" dir="ltr">{u.email}</span>
                    <span className="px-2 py-0.5 rounded bg-muted uppercase text-[10px] font-semibold">{u.role}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </PageContainer>
  );
}
