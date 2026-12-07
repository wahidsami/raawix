import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bot,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Code2,
  Eye,
  FileCheck2,
  Info,
  Layers,
  Search,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  getLocalizedAuthCoverage,
  getLocalizedFindingMessage,
  getWCAGRuleTitle,
  type UnifiedBoundingBox,
  type UnifiedFindingOccurrence,
  type UnifiedScanReport,
  type UnifiedSeverity,
} from '@raawi-x/core';
import { TechnicalEvidencePanel } from './TechnicalEvidencePanel';

export interface UnifiedScanReportViewProps {
  report: UnifiedScanReport;
  viewMode: 'executive' | 'technical';
  onViewModeChange: (mode: 'executive' | 'technical') => void;
  onInspectScreenshot: (
    screenshotPath: string,
    bbox: UnifiedBoundingBox | null,
    label?: string
  ) => void;
  renderScreenshotThumb: (screenshotPath: string, alt: string, bbox?: UnifiedBoundingBox | null) => React.ReactNode;
  agentTraceSection?: React.ReactNode;
  pagesSection?: React.ReactNode;
}

function severityBadgeClass(severity: UnifiedSeverity): string {
  switch (severity) {
    case 'critical':
      return 'bg-red-500/15 text-red-700 border-red-500/30';
    case 'high':
      return 'bg-orange-500/15 text-orange-700 border-orange-500/30';
    case 'moderate':
      return 'bg-amber-500/15 text-amber-700 border-amber-500/30';
    case 'low':
      return 'bg-sky-500/15 text-sky-700 border-sky-500/30';
    case 'info':
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

export const UnifiedScanReportView: React.FC<UnifiedScanReportViewProps> = ({
  report,
  viewMode,
  onViewModeChange,
  onInspectScreenshot,
  renderScreenshotThumb,
  agentTraceSection,
  pagesSection,
}) => {
  const { t, i18n } = useTranslation();
  const locale: 'en' | 'ar' = i18n.language === 'ar' ? 'ar' : 'en';
  const isRTL = locale === 'ar';
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [findingFilter, setFindingFilter] = useState<'non_pass' | 'all'>('non_pass');
  const [occSearch, setOccSearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [allExpanded, setAllExpanded] = useState(true);
  const [expandedDiag, setExpandedDiag] = useState<Record<string, boolean>>({});

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  const severityLabel = (sev: UnifiedSeverity): string => {
    switch (sev) {
      case 'critical':
        return t('unifiedReport.severityCritical');
      case 'high':
        return t('unifiedReport.severityHigh');
      case 'moderate':
        return t('unifiedReport.severityModerate');
      case 'low':
        return t('unifiedReport.severityLow');
      case 'info':
      default:
        return t('unifiedReport.severityInfo');
    }
  };

  const statusLabel = (status: string): string => {
    if (status === 'fail') return t('findings.statusFail');
    if (status === 'needs_review') return t('findings.statusNeedsReview');
    if (status === 'pass') return t('findings.statusPass');
    return 'N/A';
  };

  const nonPassFindings = report.findings.filter((f) => f.status === 'fail' || f.status === 'needs_review');

  const visualEvidenceById = useMemo(
    () => new Map(report.visualEvidence.map((v) => [v.evidenceId, v])),
    [report.visualEvidence]
  );
  const pageScreenshotByNumber = useMemo(
    () => new Map(report.pages.map((p) => [p.pageNumber, p.screenshotPath])),
    [report.pages]
  );

  const allOccurrences: UnifiedFindingOccurrence[] = useMemo(() => {
    if (report.occurrences && report.occurrences.length > 0) {
      return report.occurrences;
    }
    return report.findings.map((f) => ({
      occurrenceId: f.id,
      identityVersion: 'occ-v1',
      targetFingerprint: f.id,
      findingId: f.id,
      findingCode: f.findingCode,
      scanId: report.scanId,
      pageNumber: f.pageNumber,
      pageUrl: f.pageUrl,
      wcagId: f.wcagId,
      ruleId: f.ruleId,
      level: f.level,
      severity: f.severity,
      status: f.status,
      selector: f.selector,
      domPath: null,
      elementTag: null,
      accessibleName: null,
      domSnippet: f.domSnippet,
      diagnostic: f.message,
      howToVerify: f.howToVerify,
      recommendedAction: f.recommendation,
      boundingBox: f.bbox,
      evidenceIds: f.visualEvidenceId ? [f.visualEvidenceId] : [],
      isHistoricalFallback: true,
    }));
  }, [report.occurrences, report.findings, report.scanId]);

  const nonPassOccurrences = useMemo(
    () => allOccurrences.filter((o) => o.status === 'fail' || o.status === 'needs_review'),
    [allOccurrences]
  );

  const uniqueDomTargetsCount = useMemo(
    () =>
      new Set(
        nonPassOccurrences.map((o) => `${o.pageNumber}::${o.domPath || o.selector || o.occurrenceId}`)
      ).size,
    [nonPassOccurrences]
  );

  const visibleOccurrences = useMemo(() => {
    const base = findingFilter === 'non_pass' ? nonPassOccurrences : allOccurrences;
    const q = occSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (o) =>
        o.occurrenceId.toLowerCase().includes(q) ||
        (o.wcagId || '').toLowerCase().includes(q) ||
        o.ruleId.toLowerCase().includes(q) ||
        (o.selector || '').toLowerCase().includes(q) ||
        o.diagnostic.toLowerCase().includes(q) ||
        o.pageUrl.toLowerCase().includes(q)
    );
  }, [allOccurrences, nonPassOccurrences, findingFilter, occSearch]);

  const groupedOccurrences = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        wcagId: string | null;
        ruleId: string;
        level: string | null;
        severity: UnifiedSeverity;
        status: string;
        items: UnifiedFindingOccurrence[];
      }
    >();
    for (const occ of visibleOccurrences) {
      const key = `${occ.wcagId || occ.ruleId}::${occ.status}`;
      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, {
          key,
          wcagId: occ.wcagId,
          ruleId: occ.ruleId,
          level: occ.level,
          severity: occ.severity,
          status: occ.status,
          items: [occ],
        });
      } else {
        existing.items.push(occ);
      }
    }
    return Array.from(groups.values());
  }, [visibleOccurrences]);

  const toggleAllGroups = () => {
    const nextExpanded = !allExpanded;
    setAllExpanded(nextExpanded);
    const nextState: Record<string, boolean> = {};
    if (!nextExpanded) {
      for (const g of groupedOccurrences) nextState[g.key] = true;
    }
    setCollapsedGroups(nextState);
  };

  const hasAgentSection = report.agentAnalysis.enabled || report.agentAnalysis.observationCount > 0;
  const hasVisualEvidence = report.visualEvidence.length > 0;

  const navItems = [
    { id: 'section-overview', label: t('unifiedReport.navOverview'), show: true },
    { id: 'section-findings', label: t('unifiedReport.navFindings'), show: true },
    { id: 'section-visual-evidence', label: t('unifiedReport.navVisualEvidence'), show: hasVisualEvidence },
    { id: 'section-agent', label: t('unifiedReport.navAgentAnalysis'), show: hasAgentSection },
    { id: 'section-recommendations', label: t('unifiedReport.navRecommendations'), show: report.recommendations.length > 0 },
    { id: 'section-methodology', label: t('unifiedReport.navMethodology'), show: true },
  ].filter((item) => item.show);

  const entityName = isRTL && report.entity?.nameAr ? report.entity.nameAr : report.entity?.nameEn || '—';
  const propertyName =
    isRTL && report.property?.displayNameAr
      ? report.property.displayNameAr
      : report.property?.displayNameEn || report.property?.domain || report.hostname;
  const authLoc = getLocalizedAuthCoverage(
    report.coverage.authentication.status,
    report.coverage.authentication.method,
    report.coverage.authentication.message,
    locale
  );

  return (
    <div className="space-y-6 max-w-full overflow-x-hidden" dir={isRTL ? 'rtl' : 'ltr'}>
      {/* Unified Audience Switcher + Section Navigation */}
      <div className="bg-card border border-border rounded-lg p-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label={isRTL ? 'عرض التقرير' : 'Report audience view'}
          className="inline-flex rounded-lg border border-border bg-muted/40 p-1 w-fit"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'executive'}
            onClick={() => onViewModeChange('executive')}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              viewMode === 'executive'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('unifiedReport.executiveView')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'technical'}
            onClick={() => onViewModeChange('technical')}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              viewMode === 'technical'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('unifiedReport.technicalView')}
          </button>
        </div>

        <nav aria-label={isRTL ? 'أقسام التقرير' : 'Report sections'} className="flex flex-wrap gap-2">
          {navItems.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="px-3 py-1.5 rounded-full text-xs font-medium border border-border bg-background hover:bg-muted transition-colors"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>

      {/* SECTION 1 & 2: OVERVIEW & ACCESSIBILITY SUMMARY (Always authoritative) */}
      <section id="section-overview" className="bg-card border border-border rounded-lg p-6 space-y-6">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-bold flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-primary" />
              {t('unifiedReport.assessmentOverview')}
            </h2>
            <p className="text-sm text-muted-foreground mt-1 break-words">
              {entityName} • {propertyName} (<span dir="ltr" className="break-all">{report.seedUrl}</span>)
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-full border border-border bg-muted font-medium" dir="ltr">
              WCAG {report.wcagVersion} {report.conformanceLevel}
            </span>
            <span className="px-2.5 py-1 rounded-full border border-border bg-muted font-medium">
              {report.auditMode === 'raawi-agent' ? 'Raawi Agent + Rules' : 'Classic Automated'}
            </span>
            <span className="px-2.5 py-1 rounded-full border border-border bg-muted font-medium">
              {report.status}
            </span>
          </div>
        </div>

        {/* Independent WCAG A / AA / AAA & Needs Review Scorecards */}
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-3">
            {t('unifiedReport.accessibilitySummary')}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-lg border border-border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t('unifiedReport.wcagAScore')}</div>
              <div className="text-3xl font-bold mt-1" dir="ltr">
                {report.scores.scoreA !== null ? `${report.scores.scoreA.toFixed(1)}%` : 'N/A'}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {report.scores.aCounts.passed}/{report.scores.aCounts.total} {isRTL ? 'نجح' : 'passed'}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t('unifiedReport.wcagAAScore')}</div>
              <div className="text-3xl font-bold mt-1" dir="ltr">
                {report.scores.scoreAA !== null ? `${report.scores.scoreAA.toFixed(1)}%` : 'N/A'}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {report.scores.aaCounts.passed}/{report.scores.aaCounts.total} {isRTL ? 'نجح' : 'passed'}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t('unifiedReport.wcagAAAScore')}</div>
              <div className="text-3xl font-bold mt-1" dir="ltr">
                {report.scores.scoreAAA !== null ? `${report.scores.scoreAAA.toFixed(1)}%` : 'N/A'}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {report.scores.aaaCounts.passed}/{report.scores.aaaCounts.total} {isRTL ? 'نجح' : 'passed'}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background p-4">
              <div className="text-xs text-muted-foreground">{t('unifiedReport.needsReviewSummary')}</div>
              <div className="text-3xl font-bold mt-1 text-amber-600" dir="ltr">
                {report.scores.needsReviewRate.toFixed(1)}%
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {report.counts.needsReviewResults} {isRTL ? 'يحتاج مراجعة' : 'needs review'}
              </div>
            </div>
          </div>
        </div>

        {/* DGA-18 Severity Distribution & Coverage Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-border bg-background p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
              {t('unifiedReport.severityDistribution')}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded p-2 bg-red-500/10 border border-red-500/20">
                <div className="text-lg font-bold text-red-700">{report.counts.severityBreakdown.critical}</div>
                <div className="text-[11px] text-red-700">{t('unifiedReport.severityCritical')}</div>
              </div>
              <div className="rounded p-2 bg-orange-500/10 border border-orange-500/20">
                <div className="text-lg font-bold text-orange-700">{report.counts.severityBreakdown.high}</div>
                <div className="text-[11px] text-orange-700">{t('unifiedReport.severityHigh')}</div>
              </div>
              <div className="rounded p-2 bg-amber-500/10 border border-amber-500/20">
                <div className="text-lg font-bold text-amber-700">{report.counts.severityBreakdown.moderate}</div>
                <div className="text-[11px] text-amber-700">{t('unifiedReport.severityModerate')}</div>
              </div>
              <div className="rounded p-2 bg-sky-500/10 border border-sky-500/20">
                <div className="text-lg font-bold text-sky-700">{report.counts.severityBreakdown.low}</div>
                <div className="text-[11px] text-sky-700">{t('unifiedReport.severityLow')}</div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">{t('unifiedReport.pagesEvaluated')}</div>
              <div className="text-xl font-bold mt-1">{report.coverage.pagesEvaluated}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{isRTL ? 'التكرارات الفردية القابلة للإجراء' : 'Actionable Occurrences'}</div>
              <div className="text-xl font-bold mt-1">
                {report.occurrenceCounts?.actionableOccurrences ?? report.counts.actionableFindings}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {report.occurrenceCounts
                  ? isRTL
                    ? `${report.occurrenceCounts.failedOccurrences} فشل · ${report.occurrenceCounts.needsReviewOccurrences} مراجعة · ${report.occurrenceCounts.totalOccurrences} إجمالي`
                    : `${report.occurrenceCounts.failedOccurrences} fail · ${report.occurrenceCounts.needsReviewOccurrences} review · ${report.occurrenceCounts.totalOccurrences} total`
                  : `${report.counts.actionableFindings} ${isRTL ? 'مجموعة قواعد' : 'rule groups'}`}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{isRTL ? 'تقييمات القواعد (بدون N/A)' : 'Rule Evaluations (excl. N/A)'}</div>
              <div className="text-xl font-bold mt-1">{report.counts.ruleEvaluationRecords}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{isRTL ? 'مجموعات القواعد القابلة للإجراء' : 'Actionable Rule Groups'}</div>
              <div className="text-xl font-bold mt-1">{report.counts.actionableFindings}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {report.counts.uniqueFindingTypes} {isRTL ? 'نوعاً فريداً' : 'unique types'}
              </div>
            </div>
          </div>
        </div>

        {/* Automated Assessment vs Certification Disclaimer */}
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>{t('unifiedReport.automatedDisclaimerTitle')}: </strong>
            {isRTL ? report.methodology.disclaimerAr : report.methodology.disclaimerEn}
          </div>
        </div>
      </section>

      {/* SECTION 3: PRIORITY / TECHNICAL FINDINGS */}
      <section id="section-findings" className="bg-card border border-border rounded-lg p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-primary" />
            {viewMode === 'executive' ? t('unifiedReport.priorityFindings') : t('unifiedReport.navFindings')}
          </h2>

          {viewMode === 'technical' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={occSearch}
                  onChange={(e) => setOccSearch(e.target.value)}
                  placeholder={isRTL ? 'بحث في المحدد أو المعيار...' : 'Filter selector, WCAG, URL...'}
                  aria-label={isRTL ? 'بحث في التكرارات' : 'Filter occurrences'}
                  className="ps-8 pe-3 py-1.5 rounded-md text-xs border border-border bg-background w-48 sm:w-56"
                />
              </div>
              <button
                type="button"
                aria-pressed={findingFilter === 'non_pass'}
                onClick={() => setFindingFilter('non_pass')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border ${
                  findingFilter === 'non_pass'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background border-border'
                }`}
              >
                {isRTL ? `المشاكل والمراجعة (${nonPassOccurrences.length})` : `Issues & Review (${nonPassOccurrences.length})`}
              </button>
              <button
                type="button"
                aria-pressed={findingFilter === 'all'}
                onClick={() => setFindingFilter('all')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border ${
                  findingFilter === 'all'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background border-border'
                }`}
              >
                {isRTL ? `الكل (${allOccurrences.length})` : `All (${allOccurrences.length})`}
              </button>
              {groupedOccurrences.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAllGroups}
                  className="px-3 py-1.5 rounded-md text-xs font-medium border border-border bg-background hover:bg-muted"
                >
                  {allExpanded
                    ? isRTL
                      ? 'طي الكل'
                      : 'Collapse All'
                    : isRTL
                      ? 'توسيع الكل'
                      : 'Expand All'}
                </button>
              )}
            </div>
          )}
        </div>

        {viewMode === 'executive' ? (
          <div className="space-y-3">
            {nonPassFindings.slice(0, 10).length === 0 ? (
              <div className="p-4 rounded-lg border border-border bg-background text-sm text-muted-foreground flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                {isRTL ? 'لم يتم رصد إخفاقات آلية في هذا المسح.' : 'No automated accessibility failures observed in this scan.'}
              </div>
            ) : (
              nonPassFindings.slice(0, 10).map((f) => {
                const wcagTitle = f.wcagId ? getWCAGRuleTitle(f.wcagId, locale) : null;
                return (
                  <div key={f.id} className="rounded-lg border border-border bg-background p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded border text-xs font-semibold ${severityBadgeClass(f.severity)}`}>
                          {severityLabel(f.severity)}
                        </span>
                        <span className="text-xs font-mono text-muted-foreground" dir="ltr">
                          {f.wcagId || f.ruleId} ({f.level || 'N/A'})
                        </span>
                        {wcagTitle && <span className="text-sm font-semibold">{wcagTitle}</span>}
                      </div>
                      <span className="text-xs text-muted-foreground" dir="ltr">
                        #{f.pageNumber} • {f.pageUrl}
                      </span>
                    </div>
                    <p className="text-sm">{getLocalizedFindingMessage(f.message, locale)}</p>
                    <p className="text-xs text-muted-foreground">
                      <strong>{isRTL ? 'الإجراء الموصى به:' : 'Recommended Action:'} </strong>
                      {getLocalizedFindingMessage(f.recommendation, locale)}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-xs text-muted-foreground bg-muted/30 border border-border rounded-md px-3 py-2">
              {isRTL
                ? `عرض ${visibleOccurrences.length} سجل تكرار للمعايير عبر ${uniqueDomTargetsCount} عنصر DOM فريد (${report.counts.ruleEvaluationRecords} تقييم قواعد يشمل الناجحة في "الكل").`
                : `Showing ${visibleOccurrences.length} criterion occurrence record(s) across ${uniqueDomTargetsCount} unique physical DOM target(s) (${report.counts.ruleEvaluationRecords} rule evaluations incl. passing checks in "All").`}
            </div>
            {groupedOccurrences.length === 0 ? (
              <div className="p-4 rounded-lg border border-border bg-background text-sm text-muted-foreground">
                {isRTL ? 'لا توجد تكرارات مطابقة.' : 'No matching finding occurrences.'}
              </div>
            ) : (
              groupedOccurrences.map((group) => {
                const isCollapsed = Boolean(collapsedGroups[group.key]);
                const wcagTitle = group.wcagId ? getWCAGRuleTitle(group.wcagId, locale) : null;
                return (
                  <div key={group.key} className="rounded-lg border border-border bg-background overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                      }
                      aria-expanded={!isCollapsed}
                      className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-muted/40 hover:bg-muted/70 text-start border-b border-border"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                        )}
                        <span className={`px-2 py-0.5 rounded border text-xs font-semibold ${severityBadgeClass(group.severity)}`}>
                          {severityLabel(group.severity)}
                        </span>
                        <span className="font-mono text-xs font-semibold" dir="ltr">
                          {group.wcagId || group.ruleId} ({group.level || 'N/A'})
                        </span>
                        {wcagTitle && <span className="text-sm font-semibold">{wcagTitle}</span>}
                        <span className="text-xs text-muted-foreground">• {statusLabel(group.status)}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                        {group.items.length}{' '}
                        {isRTL
                          ? group.items.length === 1
                            ? 'تكرار'
                            : 'تكرارات'
                          : group.items.length === 1
                            ? 'occurrence'
                            : 'occurrences'}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <>
                        {/* Desktop Technical Table */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-sm border-collapse">
                            <thead>
                              <tr className="border-b border-border text-start text-xs text-muted-foreground">
                                <th scope="col" className="py-2.5 px-3">{isRTL ? 'المعرف' : 'ID'}</th>
                                <th scope="col" className="py-2.5 px-3">{isRTL ? 'الشدة' : 'Severity'}</th>
                                <th scope="col" className="py-2.5 px-3">WCAG</th>
                                <th scope="col" className="py-2.5 px-3">{isRTL ? 'الحالة' : 'Status'}</th>
                                <th scope="col" className="py-2.5 px-3">{isRTL ? 'التشخيص والمحدد' : 'Diagnostic & Selector'}</th>
                                <th scope="col" className="py-2.5 px-3">{isRTL ? 'الصفحة' : 'Page'}</th>
                                <th scope="col" className="py-2.5 px-3">{isRTL ? 'الأدلة' : 'Evidence'}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {group.items.slice(0, 100).map((f) => {
                                const evItem = f.evidenceIds[0] ? visualEvidenceById.get(f.evidenceIds[0]) : undefined;
                                const occScreenshotPath =
                                  evItem?.screenshotPath ?? pageScreenshotByNumber.get(f.pageNumber) ?? null;
                                const occBbox = evItem?.bbox ?? f.boundingBox ?? null;
                                const isDiagOpen = Boolean(expandedDiag[f.occurrenceId]);
                                return (
                                <React.Fragment key={f.occurrenceId}>
                                <tr className="hover:bg-muted/30 align-top">
                                  <td className="py-3 px-3 font-mono text-xs whitespace-nowrap" dir="ltr">
                                    <div>{f.occurrenceId}</div>
                                    <button
                                      type="button"
                                      onClick={() => copyText(`id-${f.occurrenceId}`, f.occurrenceId)}
                                      className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                                    >
                                      {copiedId === `id-${f.occurrenceId}` ? <Check className="w-3 h-3 text-emerald-600" /> : <ClipboardCopy className="w-3 h-3" />}
                                      {copiedId === `id-${f.occurrenceId}` ? t('unifiedReport.copied') : t('unifiedReport.copyId')}
                                    </button>
                                  </td>
                                  <td className="py-3 px-3 whitespace-nowrap">
                                    <span className={`px-2 py-0.5 rounded border text-xs font-semibold ${severityBadgeClass(f.severity)}`}>
                                      {severityLabel(f.severity)}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3 whitespace-nowrap text-xs" dir="ltr">
                                    <div className="font-semibold">{f.wcagId || f.ruleId}</div>
                                    <div className="text-muted-foreground">{f.level || 'N/A'}</div>
                                  </td>
                                  <td className="py-3 px-3 whitespace-nowrap text-xs">{statusLabel(f.status)}</td>
                                  <td className="py-3 px-3 space-y-1 max-w-md">
                                    <div>{getLocalizedFindingMessage(f.diagnostic, locale)}</div>
                                    {f.selector && (
                                      <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground" dir="ltr">
                                        <span className="truncate max-w-[260px]" title={f.selector}>{f.selector}</span>
                                        <button
                                          type="button"
                                          onClick={() => copyText(`sel-${f.occurrenceId}`, f.selector!)}
                                          className="inline-flex items-center gap-1 hover:text-foreground shrink-0"
                                          title={t('unifiedReport.copySelector')}
                                          aria-label={`${t('unifiedReport.copySelector')} ${f.selector}`}
                                        >
                                          {copiedId === `sel-${f.occurrenceId}` ? <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" /> : <ClipboardCopy className="w-3 h-3" aria-hidden="true" />}
                                        </button>
                                        {copiedId === `sel-${f.occurrenceId}` && (
                                          <span role="status" aria-live="polite" className="sr-only">
                                            {t('unifiedReport.copied')}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    {f.howToVerify && (
                                      <div className="text-xs text-muted-foreground">
                                        <strong>{t('unifiedReport.howToVerify')}: </strong>
                                        {getLocalizedFindingMessage(f.howToVerify, locale)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-3 text-xs" dir="ltr">
                                    <div>#{f.pageNumber}</div>
                                    <div className="text-muted-foreground truncate max-w-[180px]" title={f.pageUrl}>
                                      {f.pageUrl}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3 whitespace-nowrap">
                                    <div className="flex flex-col gap-1.5 items-start">
                                      {occScreenshotPath ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onInspectScreenshot(
                                              occScreenshotPath,
                                              occBbox,
                                              `${f.evidenceIds[0] ? `${f.evidenceIds[0]} · ` : ''}${f.wcagId ? `WCAG ${f.wcagId}` : f.ruleId}`
                                            )
                                          }
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-background hover:bg-muted text-xs"
                                        >
                                          <Camera className="w-3.5 h-3.5" />
                                          {t('unifiedReport.inspectScreenshot')}
                                        </button>
                                      ) : (
                                        <span className="text-xs text-muted-foreground">—</span>
                                      )}
                                      <button
                                        type="button"
                                        aria-expanded={isDiagOpen}
                                        onClick={() =>
                                          setExpandedDiag((prev) => ({
                                            ...prev,
                                            [f.occurrenceId]: !prev[f.occurrenceId],
                                          }))
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-primary/30 bg-primary/5 hover:bg-primary/15 text-xs text-primary font-medium"
                                      >
                                        <Code2 className="w-3.5 h-3.5" />
                                        {isRTL ? 'الأدلة التقنية' : 'Diagnostics'}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                                {isDiagOpen && (
                                  <tr>
                                    <td colSpan={7} className="p-3 bg-muted/10">
                                      <TechnicalEvidencePanel
                                        occurrenceId={f.occurrenceId}
                                        parentFindingId={f.findingId}
                                        wcagId={f.wcagId}
                                        ruleId={f.ruleId}
                                        severity={f.severity}
                                        status={f.status}
                                        pageUrl={f.pageUrl}
                                        selector={f.selector}
                                        diagnostic={getLocalizedFindingMessage(f.diagnostic, locale)}
                                        screenshotPath={occScreenshotPath}
                                        bbox={occBbox}
                                        evidenceId={f.evidenceIds[0] || null}
                                        bundle={f.technicalEvidence}
                                        locale={locale}
                                        onInspectScreenshot={onInspectScreenshot}
                                      />
                                    </td>
                                  </tr>
                                )}
                                </React.Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile / Tablet Stacked Cards */}
                        <div className="md:hidden divide-y divide-border">
                          {group.items.slice(0, 60).map((f) => {
                            const evItem = f.evidenceIds[0] ? visualEvidenceById.get(f.evidenceIds[0]) : undefined;
                            const occScreenshotPath =
                              evItem?.screenshotPath ?? pageScreenshotByNumber.get(f.pageNumber) ?? null;
                            const occBbox = evItem?.bbox ?? f.boundingBox ?? null;
                            return (
                            <div key={f.occurrenceId} className="p-4 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs" dir="ltr">{f.occurrenceId}</span>
                                <span className={`px-2 py-0.5 rounded border text-xs font-semibold ${severityBadgeClass(f.severity)}`}>
                                  {severityLabel(f.severity)}
                                </span>
                              </div>
                              <div className="text-xs text-muted-foreground" dir="ltr">
                                {f.wcagId || f.ruleId} ({f.level || 'N/A'}) • #{f.pageNumber} {f.pageUrl}
                              </div>
                              <p className="text-sm">{getLocalizedFindingMessage(f.diagnostic, locale)}</p>
                              {f.selector && (
                                <code className="block text-xs bg-muted p-2 rounded overflow-x-auto" dir="ltr">
                                  {f.selector}
                                </code>
                              )}
                              {occScreenshotPath && (
                                <button
                                  type="button"
                                  onClick={() => onInspectScreenshot(occScreenshotPath, occBbox, f.occurrenceId)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-border text-xs font-medium"
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  {t('unifiedReport.inspectScreenshot')}
                                </button>
                              )}
                            </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </section>

      {/* SECTION 4: DGA VISUAL SCREENSHOT EVIDENCE */}
      {hasVisualEvidence && (
        <section id="section-visual-evidence" className="bg-card border border-border rounded-lg p-6 space-y-4">
          <div>
            <h2 className="text-xl font-bold flex items-center gap-2">
              <Camera className="w-5 h-5 text-primary" />
              {t('unifiedReport.visualEvidenceTitle')}
            </h2>
            <p className="text-sm text-muted-foreground mt-1">{t('unifiedReport.visualEvidenceSubtitle')}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {report.visualEvidence.slice(0, viewMode === 'executive' ? 6 : 48).map((ev) => (
              <div key={ev.evidenceId} className="rounded-lg border border-border bg-background p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold" dir="ltr">
                    {ev.evidenceId} • {ev.findingCode}
                  </span>
                  <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${severityBadgeClass(ev.severity)}`}>
                    {severityLabel(ev.severity)}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground" dir="ltr">
                  {ev.wcagId || 'Visual'} • Page #{ev.pageNumber}
                </div>

                {ev.available && ev.screenshotPath ? (
                  <button
                    type="button"
                    onClick={() =>
                      onInspectScreenshot(
                        ev.screenshotPath!,
                        ev.bbox,
                        `${ev.evidenceId} · ${ev.wcagId ? `WCAG ${ev.wcagId}` : ev.source}`
                      )
                    }
                    className="block w-full text-start rounded border border-border overflow-hidden hover:ring-2 hover:ring-primary/50 transition"
                  >
                    {renderScreenshotThumb(
                      ev.screenshotPath,
                      `${ev.evidenceId} screenshot on page ${ev.pageNumber}`,
                      ev.bbox
                    )}
                  </button>
                ) : (
                  <div className="rounded border border-dashed border-border p-4 text-xs text-muted-foreground">
                    {ev.unavailableReason
                      ? getLocalizedFindingMessage(ev.unavailableReason, locale)
                      : t('unifiedReport.evidenceUnavailable')}
                  </div>
                )}

                <p className="text-xs">{getLocalizedFindingMessage(ev.diagnostic, locale)}</p>
                {ev.selector && (
                  <div className="text-[11px] font-mono text-muted-foreground truncate" dir="ltr" title={ev.selector}>
                    {ev.selector}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* SECTION 5: RAAWI AGENT & USER JOURNEY ANALYSIS */}
      {hasAgentSection && (
        <section id="section-agent" className="bg-card border border-border rounded-lg p-6 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <Bot className="w-5 h-5 text-emerald-600" />
              {t('unifiedReport.aiUserJourney')}
            </h2>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 border border-emerald-500/25 w-fit">
              <Sparkles className="w-3.5 h-3.5" />
              {t('unifiedReport.aiAssistedBadge')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-lg border border-border bg-background p-4">
              <div className="text-xs text-muted-foreground">{isRTL ? 'ملاحظات الوكيل' : 'Agent Observations'}</div>
              <div className="text-2xl font-bold mt-1">{report.agentAnalysis.observationCount}</div>
            </div>
            <div className="rounded-lg border border-border bg-background p-4">
              <div className="text-xs text-muted-foreground">{isRTL ? 'صفحات اختبرها الوكيل' : 'Pages Evaluated by Agent'}</div>
              <div className="text-2xl font-bold mt-1">{report.agentAnalysis.pagesEvaluatedWithAgent}</div>
            </div>
            <div className="rounded-lg border border-border bg-background p-4">
              <div className="text-xs text-muted-foreground">{isRTL ? 'صفحات لم تجتز المحاكاة' : 'Pages Not Passing Agent'}</div>
              <div className="text-2xl font-bold mt-1">{report.agentAnalysis.pagesFailedAgent}</div>
            </div>
          </div>

          {viewMode === 'technical' && agentTraceSection}
        </section>
      )}

      {/* SECTION 6: REMEDIATION RECOMMENDATIONS */}
      {report.recommendations.length > 0 && (
        <section id="section-recommendations" className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Wrench className="w-5 h-5 text-primary" />
            {t('unifiedReport.nextActions')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report.recommendations.slice(0, viewMode === 'executive' ? 6 : 20).map((rec) => (
              <div key={rec.id} className="rounded-lg border border-border bg-background p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">#{rec.priority}</span>
                  <span className={`px-2 py-0.5 rounded border text-xs font-semibold ${severityBadgeClass(rec.severity)}`}>
                    {severityLabel(rec.severity)}
                  </span>
                </div>
                <div className="font-semibold text-sm">
                  {rec.wcagId ? <span className="font-mono me-1.5" dir="ltr">{rec.wcagId}</span> : null}
                  {isRTL ? rec.titleAr : rec.titleEn}
                </div>
                <p className="text-xs text-muted-foreground">{isRTL ? rec.actionAr : rec.actionEn}</p>
                <div className="text-xs text-muted-foreground">
                  {rec.affectedOccurrences} {isRTL ? 'تكرار عبر' : 'occurrences across'} {rec.affectedPages}{' '}
                  {isRTL ? 'صفحة' : 'pages'}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Technical View: Vision & Pages Breakdown */}
      {viewMode === 'technical' && report.visionFindings.length > 0 && (
        <section className="bg-card border border-border rounded-lg p-6 space-y-4">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Eye className="w-5 h-5 text-primary" />
            {isRTL ? 'ملاحظات الرؤية الحاسوبية' : 'Vision AI Observations'} ({report.visionFindings.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {report.visionFindings.slice(0, 40).map((vf) => (
              <div key={vf.id} className="rounded-lg border border-border bg-background p-3 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono" dir="ltr">{vf.findingCode} • {vf.kind}</span>
                  <span className={`px-2 py-0.5 rounded border font-semibold ${severityBadgeClass(vf.severity)}`}>
                    {severityLabel(vf.severity)}
                  </span>
                </div>
                <div className="text-sm">{vf.detectedText ? getLocalizedFindingMessage(vf.detectedText, locale) : vf.kind}</div>
                <div className="text-xs text-muted-foreground" dir="ltr">#{vf.pageNumber} • {vf.pageUrl}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {viewMode === 'technical' && pagesSection}

      {/* SECTION 7: METHODOLOGY, DEFINITIONS & LIMITATIONS */}
      <section id="section-methodology" className="bg-card border border-border rounded-lg p-6 space-y-4">
        <h2 className="text-xl font-bold flex items-center gap-2">
          <Layers className="w-5 h-5 text-primary" />
          {t('unifiedReport.methodologyTitle')}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div className="rounded-lg border border-border bg-background p-4 space-y-2">
            <div className="font-semibold">{report.methodology.standard}</div>
            <div className="text-xs text-muted-foreground">
              <strong>{t('unifiedReport.technologiesReliedUpon')}: </strong>
              {report.methodology.technologiesReliedUpon.join(', ')}
            </div>
            <div className="text-xs text-muted-foreground">
              <strong>{isRTL ? 'تغطية المصادقة:' : 'Authentication:'} </strong>
              {authLoc.statusLabel} ({authLoc.methodLabel}) — {authLoc.messageLabel}
            </div>
            <ul className="list-disc ps-5 text-xs text-muted-foreground space-y-1 pt-1">
              {(isRTL ? report.methodology.limitationsAr : report.methodology.limitationsEn).map((lim, i) => (
                <li key={i}>{lim}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-border bg-background p-4 space-y-2">
            <div className="font-semibold text-sm">{t('unifiedReport.countDefinitions')}</div>
            <div className="space-y-2 text-xs">
              {report.counts.definitions.map((def) => (
                <div key={def.key} className="border-b border-border/60 pb-1.5 last:border-0">
                  <div className="flex items-center justify-between font-medium">
                    <span>{isRTL ? def.labelAr : def.labelEn}</span>
                    <span className="font-mono" dir="ltr">
                      {String((report.counts as unknown as Record<string, unknown>)[def.key] ?? 0)}
                    </span>
                  </div>
                  <div className="text-muted-foreground mt-0.5">
                    {isRTL ? def.definitionAr : def.definitionEn}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
