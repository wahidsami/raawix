import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../hooks/useLanguage';
import { apiClient } from '../lib/api';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  Globe,
  ScanSearch,
  FileText,
  AlertTriangle,
  Eye,
  Clock,
  PlusCircle,
  FileSpreadsheet,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { SectionHeader } from '../components/ui/SectionHeader';
import { LoadingSkeleton } from '../components/ui/LoadingSkeleton';
import { AlertBanner } from '../components/ui/AlertBanner';
import { StatusBadge } from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { formatDateTime } from '../utils/date-format';
import { getScanDisplayName } from '../utils/scan-display';

interface RecentScanItem {
  scanId: string;
  hostname: string;
  seedUrl: string;
  status: string;
  startedAt: string;
  summary?: {
    totalPages: number;
    aFailures: number;
    aaFailures: number;
  };
}

export default function OverviewPage() {
  const { t } = useTranslation();
  const { isRTL, language } = useLanguage();
  const locale = language === 'ar' ? 'ar' : 'en';
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kpis, setKpis] = useState([
    { label: 'overview.totalSites', value: '0', icon: Globe, color: 'text-sky-500' },
    { label: 'overview.totalScans', value: '0', icon: ScanSearch, color: 'text-emerald-500' },
    { label: 'overview.pagesScanned', value: '0', icon: FileText, color: 'text-violet-500' },
    { label: 'overview.wcagAFailures', value: '0', icon: AlertTriangle, color: 'text-red-500' },
    { label: 'overview.wcagAAFailures', value: '0', icon: AlertTriangle, color: 'text-orange-500' },
    { label: 'overview.needsReview', value: '0', icon: Clock, color: 'text-amber-500' },
    { label: 'overview.visionFindings', value: '0', icon: Eye, color: 'text-indigo-500' },
  ]);
  const [scansOverTime, setScansOverTime] = useState<Array<{ date: string; count: number }>>([]);
  const [failuresByLevel, setFailuresByLevel] = useState<Array<{ level: string; failures: number }>>([]);
  const [topFailingRules, setTopFailingRules] = useState<Array<{ rule: string; failures: number }>>([]);
  const [topAffectedSites, setTopAffectedSites] = useState<Array<{ domain: string; issues: number }>>([]);
  const [recentScans, setRecentScans] = useState<RecentScanItem[]>([]);
  const [domainToLogoMap, setDomainToLogoMap] = useState<Record<string, string>>({});

  useEffect(() => {
    fetchOverview();
  }, []);

  const fetchOverview = async () => {
    try {
      setLoading(true);
      const [data, entitiesResponse, scansResponse] = await Promise.all([
        apiClient.getOverview(),
        apiClient.getEntities().catch(() => ({ entities: [] })),
        apiClient.getScans({ limit: 6, offset: 0 }).catch(() => ({ scans: [] })),
      ]);

      const logoMap: Record<string, string> = {};
      entitiesResponse.entities.forEach((entity) => {
        const logoPath = (entity as any).logoPath;
        if (logoPath && entity.properties) {
          entity.properties.forEach((prop) => {
            logoMap[prop.domain] = logoPath;
          });
        }
      });
      setDomainToLogoMap(logoMap);

      setKpis([
        { label: 'overview.totalSites', value: data.kpis.totalSites.toLocaleString(), icon: Globe, color: 'text-sky-500' },
        { label: 'overview.totalScans', value: data.kpis.totalScans.toLocaleString(), icon: ScanSearch, color: 'text-emerald-500' },
        { label: 'overview.pagesScanned', value: data.kpis.pagesScanned.toLocaleString(), icon: FileText, color: 'text-violet-500' },
        { label: 'overview.wcagAFailures', value: data.kpis.wcagAFailures.toLocaleString(), icon: AlertTriangle, color: 'text-red-500' },
        { label: 'overview.wcagAAFailures', value: data.kpis.wcagAAFailures.toLocaleString(), icon: AlertTriangle, color: 'text-orange-500' },
        { label: 'overview.needsReview', value: data.kpis.needsReview.toLocaleString(), icon: Clock, color: 'text-amber-500' },
        { label: 'overview.visionFindings', value: data.kpis.visionFindings.toLocaleString(), icon: Eye, color: 'text-indigo-500' },
      ]);

      setScansOverTime(data.charts.scansOverTime);
      setFailuresByLevel(data.charts.failuresByLevel);
      setTopFailingRules(data.charts.topFailingRules);
      setTopAffectedSites(data.charts.topAffectedSites);
      setRecentScans((scansResponse.scans || []) as RecentScanItem[]);

      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch overview data');
    } finally {
      setLoading(false);
    }
  };

  const ArrowIcon = isRTL ? ArrowLeft : ArrowRight;

  if (loading) {
    return (
      <PageContainer>
        <PageHeader title={t('overview.title')} description={t('dashboard.subtitle')} />
        <LoadingSkeleton variant="cards" rows={4} />
        <LoadingSkeleton variant="table" rows={5} />
      </PageContainer>
    );
  }

  if (error) {
    return (
      <PageContainer>
        <PageHeader title={t('overview.title')} description={t('dashboard.subtitle')} />
        <AlertBanner
          variant="error"
          message={error}
          action={
            <button
              type="button"
              onClick={fetchOverview}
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
        title={t('overview.title')}
        description={t('dashboard.subtitle')}
        secondaryActions={
          <button
            type="button"
            onClick={() => navigate('/reports')}
            className="px-3.5 py-2 rounded-md border border-border bg-card text-sm font-medium text-foreground hover:bg-muted inline-flex items-center gap-2 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            <span>{t('nav.reportsCenter')}</span>
          </button>
        }
        actions={
          <button
            type="button"
            onClick={() => navigate('/scans/new')}
            className="bg-primary text-primary-foreground px-4 py-2 rounded-md hover:bg-primary/90 inline-flex items-center gap-2 text-sm font-medium transition-colors"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            <span>{t('overview.newScan')}</span>
          </button>
        }
      />

      {/* Quick Actions */}
      <div className="bg-card border border-border rounded-lg p-5">
        <SectionHeader title={t('overview.quickActions')} className="mb-4" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Link
            to="/scans/new"
            className="flex flex-col items-center justify-center p-4 border border-input rounded-md hover:bg-muted/50 transition-colors gap-2 text-center"
          >
            <ScanSearch className="w-6 h-6 text-emerald-500" aria-hidden="true" />
            <span className="text-sm font-medium">{t('overview.newScan')}</span>
          </Link>
          <Link
            to="/findings?level=critical"
            className="flex flex-col items-center justify-center p-4 border border-input rounded-md hover:bg-muted/50 transition-colors gap-2 text-center"
          >
            <AlertTriangle className="w-6 h-6 text-destructive" aria-hidden="true" />
            <span className="text-sm font-medium">{t('overview.criticalIssues')}</span>
          </Link>
          <Link
            to="/findings?status=needs_review"
            className="flex flex-col items-center justify-center p-4 border border-input rounded-md hover:bg-muted/50 transition-colors gap-2 text-center"
          >
            <Clock className="w-6 h-6 text-amber-500" aria-hidden="true" />
            <span className="text-sm font-medium">{t('overview.needsReview')}</span>
          </Link>
          <Link
            to="/sites"
            className="flex flex-col items-center justify-center p-4 border border-input rounded-md hover:bg-muted/50 transition-colors gap-2 text-center"
          >
            <Globe className="w-6 h-6 text-sky-500" aria-hidden="true" />
            <span className="text-sm font-medium">{t('nav.websites')}</span>
          </Link>
        </div>
      </div>

      {/* KPIs Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="bg-card border border-border rounded-lg p-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-muted-foreground">{t(kpi.label)}</span>
                <Icon className={`w-5 h-5 ${kpi.color}`} aria-hidden="true" />
              </div>
              <div className="text-2xl font-bold text-foreground">{kpi.value}</div>
            </div>
          );
        })}
      </div>

      {/* Recent Scans & Top Affected Sites */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Scans Activity */}
        <div className="bg-card border border-border rounded-lg p-5">
          <SectionHeader
            title={t('scans.title')}
            className="mb-4"
            actions={
              <Link
                to="/scans"
                className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
              >
                <span>{t('common.view')}</span>
                <ArrowIcon className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            }
          />
          {recentScans.length === 0 ? (
            <EmptyState icon={ScanSearch} title={t('scans.noScans')} className="border-0 p-6" />
          ) : (
            <div className="space-y-2.5">
              {recentScans.map((scan) => (
                <div
                  key={scan.scanId}
                  onClick={() => navigate(`/scans/${scan.scanId}`)}
                  className="flex items-center justify-between gap-3 p-3 rounded-md bg-muted/40 hover:bg-muted transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-sm text-foreground truncate">
                      {getScanDisplayName(scan, locale)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatDateTime(scan.startedAt, locale, t('scans.startTimeUnavailable'))}
                      {scan.summary ? ` · ${scan.summary.totalPages} ${t('scans.pages')}` : ''}
                    </div>
                  </div>
                  <StatusBadge status={scan.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top Affected Sites */}
        <div className="bg-card border border-border rounded-lg p-5">
          <SectionHeader
            title={t('overview.topAffectedSites')}
            className="mb-4"
            actions={
              <Link
                to="/sites"
                className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1"
              >
                <span>{t('nav.websites')}</span>
                <ArrowIcon className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            }
          />
          <div className="space-y-2.5">
            {topAffectedSites.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{t('overview.chartNoSites')}</p>
            ) : (
              topAffectedSites.map((site, index) => {
                const logoPath = domainToLogoMap[site.domain];
                return (
                  <div
                    key={index}
                    onClick={() => navigate(`/scans?hostname=${encodeURIComponent(site.domain)}`)}
                    className="flex items-center justify-between p-3 bg-muted/40 hover:bg-muted rounded-md cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-3 overflow-hidden pe-2">
                      <div className="w-8 h-8 shrink-0 bg-background border border-border rounded-md flex items-center justify-center overflow-hidden">
                        {logoPath ? (
                          <img
                            src={`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/${logoPath}`}
                            alt=""
                            className="w-full h-full object-contain"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display = 'none';
                              e.currentTarget.parentElement?.querySelector('svg')?.classList.remove('hidden');
                            }}
                          />
                        ) : null}
                        <Globe className={`w-4 h-4 text-muted-foreground ${logoPath ? 'hidden' : ''}`} />
                      </div>
                      <span className="font-medium truncate">{site.domain}</span>
                    </div>
                    <span className="text-sm text-muted-foreground shrink-0">
                      {site.issues} {t('overview.chartIssues').toLowerCase()}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Scans Over Time */}
        <div className="bg-card border border-border rounded-lg p-6">
          <SectionHeader title={t('overview.scansOverTime')} className="mb-3" />
          {!scansOverTime.some((d) => d.count > 0) ? (
            <p className="text-sm text-muted-foreground py-12 text-center">{t('overview.chartNoScansInRange')}</p>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={scansOverTime} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.55} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                  tickFormatter={(v) => String(v).slice(5)}
                  minTickGap={32}
                  style={{ direction: isRTL ? 'rtl' : 'ltr' }}
                />
                <YAxis tick={{ fill: 'currentColor' }} allowDecimals={false} width={36} />
                <Tooltip
                  labelFormatter={(label) => String(label)}
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 'var(--radius)',
                  }}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="count"
                  name={t('overview.chartScansPerDay')}
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                  dot={{ r: 2 }}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Open issues by WCAG level */}
        <div className="bg-card border border-border rounded-lg p-6">
          <SectionHeader
            title={t('overview.failuresByLevel')}
            description={t('overview.failuresByLevelHint')}
            className="mb-3"
          />
          {!failuresByLevel.some((d) => d.failures > 0) ? (
            <p className="text-sm text-muted-foreground py-12 text-center">{t('overview.chartNoIssuesByLevel')}</p>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={failuresByLevel} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.55} />
                <XAxis
                  dataKey="level"
                  tick={{ fill: 'hsl(var(--muted-foreground))' }}
                  tickFormatter={(v) => (v === 'Other' ? t('overview.levelOther') : String(v))}
                  style={{ direction: isRTL ? 'rtl' : 'ltr' }}
                />
                <YAxis tick={{ fill: 'currentColor' }} allowDecimals={false} width={36} />
                <Tooltip
                  labelFormatter={(v) => (v === 'Other' ? t('overview.levelOther') : String(v))}
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 'var(--radius)',
                  }}
                />
                <Bar dataKey="failures" name={t('overview.chartIssues')} fill="hsl(var(--primary))" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Top rules */}
        <div className="bg-card border border-border rounded-lg p-6 lg:col-span-2">
          <SectionHeader title={t('overview.topFailingRules')} className="mb-4" />
          {topFailingRules.length === 0 ? (
            <p className="text-sm text-muted-foreground py-12 text-center">{t('overview.chartNoRules')}</p>
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(260, topFailingRules.length * 36)}>
              <BarChart
                layout="vertical"
                data={topFailingRules}
                margin={{ top: 8, right: 24, left: 8, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.55} />
                <XAxis type="number" tick={{ fill: 'hsl(var(--muted-foreground))' }} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="rule"
                  width={isRTL ? 110 : 160}
                  tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 'var(--radius)',
                    color: 'hsl(var(--foreground))',
                  }}
                />
                <Bar dataKey="failures" name={t('overview.chartIssues')} fill="hsl(var(--destructive))" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
