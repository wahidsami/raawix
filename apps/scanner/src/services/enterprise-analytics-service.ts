import { deriveRuleSeverity } from '@raawi-x/core';
import type { PrismaClient } from '@prisma/client';

export type DatePreset = '7d' | '30d' | '90d' | '6m' | '12m' | 'all' | 'custom';

export interface AnalyticsFilterParams {
  datePreset?: DatePreset;
  dateFrom?: string;
  dateTo?: string;
  entityId?: string;
  entityType?: string;
  propertyId?: string;
  scanStatus?: string;
  scanContext?: string;
  scanOrigin?: string;
  wcagLevel?: string;
  severity?: string;
  findingStatus?: string;
  freshnessDays?: number;
  userRole?: string;
}

export interface RawAnalyticsDataset {
  entities: Array<{
    id: string;
    code: string;
    nameEn: string;
    nameAr: string | null;
    type: string;
    logoPath?: string | null;
    createdAt: Date;
    properties: Array<{
      id: string;
      entityId: string;
      domain: string;
      displayNameEn?: string | null;
      displayNameAr?: string | null;
      isPrimary: boolean;
      createdAt: Date;
    }>;
  }>;
  scans: Array<{
    scanId: string;
    name?: string | null;
    seedUrl: string;
    hostname: string;
    status: string;
    startedAt: Date;
    completedAt?: Date | null;
    entityId?: string | null;
    propertyId?: string | null;
    scanContext: string;
    scanOrigin: string;
    scoreA?: number | null;
    scoreAA?: number | null;
    scoreAAA?: number | null;
    needsReviewRate?: number | null;
    summaryJson?: any;
    pagesCount: number;
    agentFindingsCount: number;
  }>;
  findings: Array<{
    id: string;
    scanId: string;
    wcagId?: string | null;
    ruleId: string;
    level: string | null;
    status: string;
    severity?: string | null;
    evidenceJson?: any;
  }>;
  publicAssessments: Array<{
    id: string;
    requestCode: string;
    fullName: string;
    email: string;
    organization?: string | null;
    websiteUrl: string;
    hostname: string;
    locale: string;
    requestStatus: string;
    pdfStatus: string;
    excelStatus: string;
    emailStatus: string;
    resendAttemptCount: number;
    scanId?: string | null;
    createdAt: Date;
  }>;
  widgetAggregates: Array<{
    siteId: string;
    domain: string;
    date: Date;
    pageViews: number;
    widgetOpens: number;
    voiceEnabled: number;
    commandsUsed: number;
  }>;
  sites: Array<{
    id: string;
    domain: string;
    pageVersionsCount: number;
    assistiveMapsCount: number;
    latestMapAt?: Date | null;
  }>;
  users: Array<{
    id: string;
    email: string;
    role: string;
    createdAt: Date;
  }>;
}

export interface OrganizationPerformanceRow {
  entityId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  type: string;
  logoPath: string | null;
  totalProperties: number;
  assessedProperties: number;
  unassessedProperties: number;
  overdueProperties: number;
  assessmentCoveragePct: number;
  totalPagesAssessed: number;
  latestScoreA: number | null;
  latestScoreAA: number | null;
  latestScoreAAA: number | null;
  compositeScore: number | null;
  previousScore: number | null;
  scoreDeltaPoints: number | null;
  totalOccurrences: number;
  criticalCount: number;
  highCount: number;
  moderateCount: number;
  lowCount: number;
  needsReviewCount: number;
  lastScanAt: string | null;
  attentionReasons: string[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return round2(nums.reduce((a, b) => a + b, 0) / nums.length);
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? round2((sorted[mid - 1] + sorted[mid]) / 2) : round2(sorted[mid]);
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function resolveDateWindow(filters: AnalyticsFilterParams): {
  from: Date | null;
  to: Date;
  preset: DatePreset;
} {
  const preset: DatePreset = filters.datePreset || '30d';
  const now = new Date();
  if (preset === 'all') {
    return { from: null, to: now, preset };
  }
  if (preset === 'custom') {
    const from = filters.dateFrom ? new Date(filters.dateFrom) : null;
    const to = filters.dateTo ? new Date(filters.dateTo) : now;
    return {
      from: from && !Number.isNaN(from.getTime()) ? from : null,
      to: !Number.isNaN(to.getTime()) ? to : now,
      preset,
    };
  }
  const daysMap: Record<Exclude<DatePreset, 'all' | 'custom'>, number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
    '6m': 180,
    '12m': 365,
  };
  const days = daysMap[preset] ?? 30;
  return {
    from: new Date(now.getTime() - days * 24 * 60 * 60 * 1000),
    to: now,
    preset,
  };
}

function scoreBandOf(score: number | null): '90-100' | '75-89' | '50-74' | '<50' | 'unassessed' {
  if (score === null) return 'unassessed';
  if (score >= 90) return '90-100';
  if (score >= 75) return '75-89';
  if (score >= 50) return '50-74';
  return '<50';
}

function getWcagPrinciple(wcagId: string | null | undefined): 'Perceivable' | 'Operable' | 'Understandable' | 'Robust' | 'Other' {
  if (!wcagId) return 'Other';
  const first = wcagId.trim().charAt(0);
  if (first === '1') return 'Perceivable';
  if (first === '2') return 'Operable';
  if (first === '3') return 'Understandable';
  if (first === '4') return 'Robust';
  return 'Other';
}

function resolveFindingSeverity(f: RawAnalyticsDataset['findings'][number]): 'critical' | 'high' | 'moderate' | 'low' | 'info' {
  if (f.severity && ['critical', 'high', 'moderate', 'low', 'info'].includes(f.severity)) {
    return f.severity as 'critical' | 'high' | 'moderate' | 'low' | 'info';
  }
  const derived = deriveRuleSeverity({
    ruleId: f.ruleId,
    status: f.status,
    wcagId: f.wcagId,
  });
  return (['critical', 'high', 'moderate', 'low', 'info'].includes(derived) ? derived : 'moderate') as
    | 'critical'
    | 'high'
    | 'moderate'
    | 'low'
    | 'info';
}

export function computeEnterpriseAnalyticsFromData(
  dataset: RawAnalyticsDataset,
  filters: AnalyticsFilterParams = {}
) {
  const { from, to, preset } = resolveDateWindow(filters);
  const freshnessDays = filters.freshnessDays && filters.freshnessDays > 0 ? filters.freshnessDays : 30;
  const freshnessCutoff = new Date(Date.now() - freshnessDays * 24 * 60 * 60 * 1000);
  const isAdmin = filters.userRole === 'admin';

  // 1. Filter registered Entities & Properties
  const filteredEntities = dataset.entities.filter((e) => {
    if (filters.entityId && e.id !== filters.entityId) return false;
    if (filters.entityType && filters.entityType !== 'all' && e.type !== filters.entityType) return false;
    return true;
  });

  const filteredEntityIds = new Set(filteredEntities.map((e) => e.id));

  // Group all ENTITY_PROPERTY scans by propertyId (chronological desc)
  const completedEntityScansByProperty = new Map<string, RawAnalyticsDataset['scans']>();
  for (const s of dataset.scans) {
    if (s.scanContext !== 'ENTITY_PROPERTY' || !s.propertyId || !s.entityId) continue;
    if (!filteredEntityIds.has(s.entityId)) continue;
    if (filters.propertyId && s.propertyId !== filters.propertyId) continue;
    if (s.status !== 'completed') continue;
    const list = completedEntityScansByProperty.get(s.propertyId) || [];
    list.push(s);
    completedEntityScansByProperty.set(s.propertyId, list);
  }
  for (const list of completedEntityScansByProperty.values()) {
    list.sort(
      (a, b) =>
        new Date(b.completedAt || b.startedAt).getTime() -
        new Date(a.completedAt || a.startedAt).getTime()
    );
  }

  // Group findings by scanId
  const findingsByScan = new Map<string, RawAnalyticsDataset['findings']>();
  for (const f of dataset.findings) {
    if (filters.wcagLevel && filters.wcagLevel !== 'all' && f.level !== filters.wcagLevel) continue;
    if (filters.findingStatus && filters.findingStatus !== 'all' && f.status !== filters.findingStatus) continue;
    const sev = resolveFindingSeverity(f);
    if (filters.severity && filters.severity !== 'all' && sev !== filters.severity) continue;
    const list = findingsByScan.get(f.scanId) || [];
    list.push(f);
    findingsByScan.set(f.scanId, list);
  }

  // 2. Build Property snapshots (latest eligible completed scan per Property) & Organization rows
  const latestSnapshotScanIds = new Set<string>();
  const propertySnapshots: Array<{
    propertyId: string;
    entityId: string;
    entityNameEn: string;
    entityNameAr: string;
    domain: string;
    latestScan: RawAnalyticsDataset['scans'][number] | null;
    previousScan: RawAnalyticsDataset['scans'][number] | null;
    latestComposite: number | null;
    previousComposite: number | null;
    deltaPoints: number | null;
    isOverdue: boolean;
    totalOccurrences: number;
    critical: number;
    high: number;
    moderate: number;
    low: number;
    needsReview: number;
  }> = [];

  const organizations: OrganizationPerformanceRow[] = [];

  for (const entity of filteredEntities) {
    const props = entity.properties.filter((p) => !filters.propertyId || p.id === filters.propertyId);
    let assessedProperties = 0;
    let overdueProperties = 0;
    let totalPagesAssessed = 0;
    const scoresA: number[] = [];
    const scoresAA: number[] = [];
    const scoresAAA: number[] = [];
    const composites: number[] = [];
    const prevComposites: number[] = [];
    const propDeltas: number[] = [];
    let criticalCount = 0;
    let highCount = 0;
    let moderateCount = 0;
    let lowCount = 0;
    let needsReviewCount = 0;
    let totalOccurrences = 0;
    let lastScanTime = 0;

    for (const prop of props) {
      const propScans = completedEntityScansByProperty.get(prop.id) || [];
      const latest = propScans[0] ?? null;
      const previous = propScans[1] ?? null;

      let latestComp: number | null = null;
      let prevComp: number | null = null;
      let propCrit = 0;
      let propHigh = 0;
      let propMod = 0;
      let propLow = 0;
      let propReview = 0;
      let propOcc = 0;
      let isOverdue = false;

      if (latest) {
        assessedProperties += 1;
        latestSnapshotScanIds.add(latest.scanId);
        totalPagesAssessed += latest.pagesCount;
        const ts = new Date(latest.completedAt || latest.startedAt).getTime();
        if (ts > lastScanTime) lastScanTime = ts;
        if (ts < freshnessCutoff.getTime()) {
          overdueProperties += 1;
          isOverdue = true;
        }
        if (typeof latest.scoreA === 'number') scoresA.push(latest.scoreA);
        if (typeof latest.scoreAA === 'number') scoresAA.push(latest.scoreAA);
        if (typeof latest.scoreAAA === 'number') scoresAAA.push(latest.scoreAAA);
        latestComp = latest.scoreAA ?? latest.scoreA ?? null;
        if (latestComp !== null) composites.push(latestComp);

        if (previous) {
          prevComp = previous.scoreAA ?? previous.scoreA ?? null;
          if (prevComp !== null) {
            prevComposites.push(prevComp);
            if (latestComp !== null) {
              propDeltas.push(round2(latestComp - prevComp));
            }
          }
        }

        const scanFindings = findingsByScan.get(latest.scanId) || [];
        for (const f of scanFindings) {
          if (f.status === 'pass' || f.status === 'na') continue;
          const occCount = Array.isArray(f.evidenceJson) && f.evidenceJson.length > 0 ? f.evidenceJson.length : 1;
          propOcc += occCount;
          if (f.status === 'needs_review') {
            propReview += occCount;
          }
          const sev = resolveFindingSeverity(f);
          if (sev === 'critical') propCrit += occCount;
          else if (sev === 'high') propHigh += occCount;
          else if (sev === 'moderate') propMod += occCount;
          else if (sev === 'low') propLow += occCount;
        }
      } else {
        overdueProperties += 1;
        isOverdue = true;
      }

      criticalCount += propCrit;
      highCount += propHigh;
      moderateCount += propMod;
      lowCount += propLow;
      needsReviewCount += propReview;
      totalOccurrences += propOcc;

      propertySnapshots.push({
        propertyId: prop.id,
        entityId: entity.id,
        entityNameEn: entity.nameEn,
        entityNameAr: entity.nameAr || entity.nameEn,
        domain: prop.domain,
        latestScan: latest,
        previousScan: previous,
        latestComposite: latestComp,
        previousComposite: prevComp,
        deltaPoints: latestComp !== null && prevComp !== null ? round2(latestComp - prevComp) : null,
        isOverdue,
        totalOccurrences: propOcc,
        critical: propCrit,
        high: propHigh,
        moderate: propMod,
        low: propLow,
        needsReview: propReview,
      });
    }

    const latestScoreA = avg(scoresA);
    const latestScoreAA = avg(scoresAA);
    const latestScoreAAA = avg(scoresAAA);
    const compositeScore = avg(composites);
    const previousScore = prevComposites.length > 0 ? avg(prevComposites) : null;
    const scoreDeltaPoints = propDeltas.length > 0 ? avg(propDeltas) : null;

    const attentionReasons: string[] = [];
    if (compositeScore !== null && compositeScore < 60) attentionReasons.push('low_score');
    if (criticalCount > 0) attentionReasons.push('critical_findings');
    if (scoreDeltaPoints !== null && scoreDeltaPoints <= -3) attentionReasons.push('score_deterioration');
    if (overdueProperties > 0 && assessedProperties > 0) attentionReasons.push('overdue_properties');
    if (props.length > 0 && assessedProperties === 0) attentionReasons.push('unassessed_properties');

    organizations.push({
      entityId: entity.id,
      code: entity.code,
      nameEn: entity.nameEn,
      nameAr: entity.nameAr || entity.nameEn,
      type: entity.type,
      logoPath: entity.logoPath ?? null,
      totalProperties: props.length,
      assessedProperties,
      unassessedProperties: Math.max(0, props.length - assessedProperties),
      overdueProperties,
      assessmentCoveragePct: props.length > 0 ? round2((assessedProperties / props.length) * 100) : 0,
      totalPagesAssessed,
      latestScoreA,
      latestScoreAA,
      latestScoreAAA,
      compositeScore,
      previousScore,
      scoreDeltaPoints,
      totalOccurrences,
      criticalCount,
      highCount,
      moderateCount,
      lowCount,
      needsReviewCount,
      lastScanAt: lastScanTime > 0 ? new Date(lastScanTime).toISOString() : null,
      attentionReasons,
    });
  }

  // Rankings (transparent, explainable)
  const highestPerforming = [...organizations]
    .filter((o) => o.compositeScore !== null)
    .sort((a, b) => {
      const scoreDiff = (b.compositeScore ?? 0) - (a.compositeScore ?? 0);
      if (Math.abs(scoreDiff) > 0.01) return scoreDiff;
      return b.assessmentCoveragePct - a.assessmentCoveragePct;
    })
    .slice(0, 10);

  const mostImproved = [...organizations]
    .filter((o) => o.scoreDeltaPoints !== null && o.scoreDeltaPoints > 0)
    .sort((a, b) => (b.scoreDeltaPoints ?? 0) - (a.scoreDeltaPoints ?? 0))
    .slice(0, 10);

  const needsAttention = [...organizations]
    .filter((o) => o.attentionReasons.length > 0)
    .sort((a, b) => {
      if (b.criticalCount !== a.criticalCount) return b.criticalCount - a.criticalCount;
      return (a.compositeScore ?? 100) - (b.compositeScore ?? 100);
    })
    .slice(0, 10);

  // 3. Portfolio Activity (date-windowed scans)
  const scansInWindow = dataset.scans.filter((s) => {
    const t = new Date(s.startedAt).getTime();
    if (from && t < from.getTime()) return false;
    if (t > to.getTime()) return false;
    if (filters.entityId && s.entityId !== filters.entityId) return false;
    if (filters.propertyId && s.propertyId !== filters.propertyId) return false;
    if (filters.scanStatus && filters.scanStatus !== 'all' && s.status !== filters.scanStatus) return false;
    if (filters.scanContext && filters.scanContext !== 'all' && s.scanContext !== filters.scanContext) return false;
    if (filters.scanOrigin && filters.scanOrigin !== 'all' && s.scanOrigin !== filters.scanOrigin) return false;
    return true;
  });

  // Activity trend by day (completed scans, websites assessed, public assessments)
  const trendBucketMap = new Map<
    string,
    { date: string; completedScans: number; websitesAssessed: Set<string>; publicRequests: number }
  >();
  for (const s of scansInWindow) {
    const day = new Date(s.startedAt).toISOString().slice(0, 10);
    const entry = trendBucketMap.get(day) || {
      date: day,
      completedScans: 0,
      websitesAssessed: new Set<string>(),
      publicRequests: 0,
    };
    if (s.status === 'completed') {
      entry.completedScans += 1;
      entry.websitesAssessed.add(s.propertyId || s.hostname);
    }
    trendBucketMap.set(day, entry);
  }

  // 4. External Assessments (PublicAssessmentRequest) & Quick Scans (ON_THE_FLY USER_DASHBOARD)
  const publicInWindow = dataset.publicAssessments.filter((p) => {
    const t = new Date(p.createdAt).getTime();
    if (from && t < from.getTime()) return false;
    if (t > to.getTime()) return false;
    return true;
  });
  for (const p of publicInWindow) {
    const day = new Date(p.createdAt).toISOString().slice(0, 10);
    const entry = trendBucketMap.get(day) || {
      date: day,
      completedScans: 0,
      websitesAssessed: new Set<string>(),
      publicRequests: 0,
    };
    entry.publicRequests += 1;
    trendBucketMap.set(day, entry);
  }

  const activityTrend = Array.from(trendBucketMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => ({
      date: b.date,
      completedScans: b.completedScans,
      websitesAssessed: b.websitesAssessed.size,
      publicRequests: b.publicRequests,
    }));

  const quickScansAll = dataset.scans.filter(
    (s) => s.scanContext === 'ON_THE_FLY' && s.scanOrigin !== 'PUBLIC_ASSESSMENT'
  );
  const quickScansInWindow = scansInWindow.filter(
    (s) => s.scanContext === 'ON_THE_FLY' && s.scanOrigin !== 'PUBLIC_ASSESSMENT'
  );
  const quickScanDomains = new Map<string, number>();
  for (const qs of quickScansInWindow) {
    quickScanDomains.set(qs.hostname, (quickScanDomains.get(qs.hostname) || 0) + 1);
  }

  // 5. Findings & WCAG Insights (strictly across latestSnapshotScanIds — zero double-counting)
  const severityDist = { critical: 0, high: 0, moderate: 0, low: 0, info: 0 };
  const wcagPrincipleDist = { Perceivable: 0, Operable: 0, Understandable: 0, Robust: 0, Other: 0 };
  const wcagLevelDist = { A: 0, AA: 0, AAA: 0, Other: 0 };
  const patternMap = new Map<
    string,
    {
      ruleId: string;
      wcagId: string | null;
      level: string;
      severity: 'critical' | 'high' | 'moderate' | 'low' | 'info';
      occurrences: number;
      scans: Set<string>;
    }
  >();

  let snapshotNeedsReview = 0;
  let snapshotOccurrences = 0;

  for (const scanId of latestSnapshotScanIds) {
    const scanFindings = findingsByScan.get(scanId) || [];
    for (const f of scanFindings) {
      if (f.status === 'pass' || f.status === 'na') continue;
      const occCount = Array.isArray(f.evidenceJson) && f.evidenceJson.length > 0 ? f.evidenceJson.length : 1;
      snapshotOccurrences += occCount;
      if (f.status === 'needs_review') snapshotNeedsReview += occCount;

      const sev = resolveFindingSeverity(f);
      severityDist[sev] += occCount;

      const principle = getWcagPrinciple(f.wcagId);
      wcagPrincipleDist[principle] += occCount;

      if (f.level === 'A' || f.level === 'AA' || f.level === 'AAA') {
        wcagLevelDist[f.level] += occCount;
      } else {
        wcagLevelDist.Other += occCount;
      }

      const patKey = `${f.wcagId || f.ruleId}::${f.ruleId}`;
      const existing = patternMap.get(patKey) || {
        ruleId: f.ruleId,
        wcagId: f.wcagId ?? null,
        level: f.level || 'Review',
        severity: sev,
        occurrences: 0,
        scans: new Set<string>(),
      };
      existing.occurrences += occCount;
      existing.scans.add(scanId);
      patternMap.set(patKey, existing);
    }
  }

  const topPatterns = Array.from(patternMap.values())
    .sort((a, b) => b.occurrences - a.occurrences)
    .slice(0, 15)
    .map((p) => ({
      ruleId: p.ruleId,
      wcagId: p.wcagId,
      level: p.level,
      severity: p.severity,
      occurrences: p.occurrences,
      affectedScans: p.scans.size,
    }));

  // 6. Score Distribution Bands & Historical Score Trend
  const orgScoreBands = { '90-100': 0, '75-89': 0, '50-74': 0, '<50': 0, unassessed: 0 };
  for (const org of organizations) {
    orgScoreBands[scoreBandOf(org.compositeScore)] += 1;
  }
  const propScoreBands = { '90-100': 0, '75-89': 0, '50-74': 0, '<50': 0, unassessed: 0 };
  for (const prop of propertySnapshots) {
    propScoreBands[scoreBandOf(prop.latestComposite)] += 1;
  }

  const scoreTrendBuckets = new Map<string, { date: string; scoresA: number[]; scoresAA: number[]; count: number }>();
  for (const s of dataset.scans) {
    if (s.scanContext !== 'ENTITY_PROPERTY' || s.status !== 'completed') continue;
    if (s.entityId && !filteredEntityIds.has(s.entityId)) continue;
    const t = new Date(s.completedAt || s.startedAt).getTime();
    if (from && t < from.getTime()) continue;
    if (t > to.getTime()) continue;
    const day = new Date(s.completedAt || s.startedAt).toISOString().slice(0, 10);
    const b = scoreTrendBuckets.get(day) || { date: day, scoresA: [], scoresAA: [], count: 0 };
    if (typeof s.scoreA === 'number') b.scoresA.push(s.scoreA);
    if (typeof s.scoreAA === 'number') b.scoresAA.push(s.scoreAA);
    b.count += 1;
    scoreTrendBuckets.set(day, b);
  }
  const historicalScoreTrend = Array.from(scoreTrendBuckets.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => ({
      date: b.date,
      avgScoreA: avg(b.scoresA),
      avgScoreAA: avg(b.scoresAA),
      assessmentsCount: b.count,
    }));

  // 7. Widget & AssistiveMap Analytics
  const widgetInWindow = dataset.widgetAggregates.filter((w) => {
    const t = new Date(w.date).getTime();
    if (from && t < from.getTime()) return false;
    if (t > to.getTime()) return false;
    return true;
  });
  const widgetBySite = new Map<string, { domain: string; pageViews: number; widgetOpens: number; voiceEnabled: number; commandsUsed: number }>();
  const widgetTrendMap = new Map<string, { date: string; pageViews: number; widgetOpens: number; voiceEnabled: number; commandsUsed: number }>();
  let totalPageViews = 0;
  let totalWidgetOpens = 0;
  let totalVoiceEnabled = 0;
  let totalCommandsUsed = 0;

  for (const w of widgetInWindow) {
    totalPageViews += w.pageViews;
    totalWidgetOpens += w.widgetOpens;
    totalVoiceEnabled += w.voiceEnabled;
    totalCommandsUsed += w.commandsUsed;

    const sEntry = widgetBySite.get(w.siteId) || { domain: w.domain, pageViews: 0, widgetOpens: 0, voiceEnabled: 0, commandsUsed: 0 };
    sEntry.pageViews += w.pageViews;
    sEntry.widgetOpens += w.widgetOpens;
    sEntry.voiceEnabled += w.voiceEnabled;
    sEntry.commandsUsed += w.commandsUsed;
    widgetBySite.set(w.siteId, sEntry);

    const day = new Date(w.date).toISOString().slice(0, 10);
    const dEntry = widgetTrendMap.get(day) || { date: day, pageViews: 0, widgetOpens: 0, voiceEnabled: 0, commandsUsed: 0 };
    dEntry.pageViews += w.pageViews;
    dEntry.widgetOpens += w.widgetOpens;
    dEntry.voiceEnabled += w.voiceEnabled;
    dEntry.commandsUsed += w.commandsUsed;
    widgetTrendMap.set(day, dEntry);
  }

  // 8. Portfolio-level KPIs
  const allPropScoresA = propertySnapshots.map((p) => p.latestScan?.scoreA).filter((v): v is number => typeof v === 'number');
  const allPropScoresAA = propertySnapshots.map((p) => p.latestScan?.scoreAA).filter((v): v is number => typeof v === 'number');
  const allPropScoresAAA = propertySnapshots.map((p) => p.latestScan?.scoreAAA).filter((v): v is number => typeof v === 'number');
  const allPropComposites = propertySnapshots.map((p) => p.latestComposite).filter((v): v is number => typeof v === 'number');

  const completedInWindow = scansInWindow.filter((s) => s.status === 'completed');
  const durationsMs = completedInWindow
    .filter((s) => s.completedAt)
    .map((s) => Math.max(0, new Date(s.completedAt!).getTime() - new Date(s.startedAt).getTime()));

  return {
    metadata: {
      calculatedAt: new Date().toISOString(),
      datePreset: preset,
      dateFrom: from ? from.toISOString() : null,
      dateTo: to.toISOString(),
      freshnessDays,
      registeredOrganizationsCount: organizations.length,
      registeredPropertiesCount: propertySnapshots.length,
      assessedPropertiesCount: propertySnapshots.filter((p) => p.latestScan !== null).length,
      unassessedPropertiesCount: propertySnapshots.filter((p) => p.latestScan === null).length,
    },
    overview: {
      kpis: {
        totalOrganizations: organizations.length,
        totalProperties: propertySnapshots.length,
        organizationsAssessed: organizations.filter((o) => o.assessedProperties > 0).length,
        organizationsNeverAssessed: organizations.filter((o) => o.assessedProperties === 0).length,
        websitesAssessed: propertySnapshots.filter((p) => p.latestScan !== null).length,
        websitesNotAssessed: propertySnapshots.filter((p) => p.latestScan === null).length,
        organizationsImproving: organizations.filter((o) => (o.scoreDeltaPoints ?? 0) > 0).length,
        organizationsDeclining: organizations.filter((o) => (o.scoreDeltaPoints ?? 0) < 0).length,
        organizationsNeedingAttention: needsAttention.length,
        avgScoreA: avg(allPropScoresA),
        avgScoreAA: avg(allPropScoresAA),
        avgScoreAAA: avg(allPropScoresAAA),
        medianCompositeScore: median(allPropComposites),
        totalOccurrences: snapshotOccurrences,
        criticalFindings: severityDist.critical,
        highFindings: severityDist.high,
        needsReviewFindings: snapshotNeedsReview,
        totalScansAllTime: dataset.scans.length,
        scansInPeriod: scansInWindow.length,
        completedScansInPeriod: completedInWindow.length,
        runningScans: dataset.scans.filter((s) => ['running', 'queued', 'paused', 'discovering'].includes(s.status)).length,
        failedScansInPeriod: scansInWindow.filter((s) => s.status === 'failed').length,
        totalPagesAssessedInPeriod: scansInWindow.reduce((sum, s) => sum + s.pagesCount, 0),
        publicRequestsInPeriod: publicInWindow.length,
        publicCompletedInPeriod: publicInWindow.filter((p) => p.requestStatus === 'COMPLETED').length,
        publicPendingInPeriod: publicInWindow.filter((p) => !['COMPLETED', 'FAILED'].includes(p.requestStatus)).length,
        publicFailedInPeriod: publicInWindow.filter((p) => p.requestStatus === 'FAILED').length,
        publicEmailsDelivered: publicInWindow.filter((p) => p.emailStatus === 'DELIVERED' || p.emailStatus === 'SENT').length,
        quickScansInPeriod: quickScansInWindow.length,
      },
      orgScoreBands,
      propScoreBands,
      activityTrend,
      highestPerforming: highestPerforming.slice(0, 5),
      mostImproved: mostImproved.slice(0, 5),
      needsAttention: needsAttention.slice(0, 5),
    },
    organizations: {
      rows: organizations,
      highestPerforming,
      mostImproved,
      needsAttention,
    },
    accessibility: {
      avgScoreA: avg(allPropScoresA),
      avgScoreAA: avg(allPropScoresAA),
      avgScoreAAA: avg(allPropScoresAAA),
      medianCompositeScore: median(allPropComposites),
      highestScore: allPropComposites.length > 0 ? Math.max(...allPropComposites) : null,
      lowestScore: allPropComposites.length > 0 ? Math.min(...allPropComposites) : null,
      orgScoreBands,
      propScoreBands,
      propertySnapshots: propertySnapshots.map((p) => ({
        propertyId: p.propertyId,
        entityId: p.entityId,
        entityNameEn: p.entityNameEn,
        entityNameAr: p.entityNameAr,
        domain: p.domain,
        scoreA: p.latestScan?.scoreA ?? null,
        scoreAA: p.latestScan?.scoreAA ?? null,
        compositeScore: p.latestComposite,
        deltaPoints: p.deltaPoints,
        isOverdue: p.isOverdue,
        lastScanAt: p.latestScan ? (p.latestScan.completedAt || p.latestScan.startedAt).toISOString() : null,
        pagesAssessed: p.latestScan?.pagesCount ?? 0,
      })),
    },
    findings: {
      totalOccurrences: snapshotOccurrences,
      uniquePatternsCount: patternMap.size,
      needsReviewCount: snapshotNeedsReview,
      severityDist,
      wcagPrincipleDist,
      wcagLevelDist,
      topPatterns,
    },
    trends: {
      historicalScoreTrend,
      improvingCount: organizations.filter((o) => (o.scoreDeltaPoints ?? 0) > 0).length,
      decliningCount: organizations.filter((o) => (o.scoreDeltaPoints ?? 0) < 0).length,
      stableCount: organizations.filter((o) => o.scoreDeltaPoints === 0).length,
      avgImprovementPoints: avg(
        organizations.map((o) => o.scoreDeltaPoints).filter((v): v is number => v !== null)
      ),
      topImprovers: propertySnapshots
        .filter((p) => p.deltaPoints !== null && p.deltaPoints > 0)
        .sort((a, b) => (b.deltaPoints ?? 0) - (a.deltaPoints ?? 0))
        .slice(0, 10),
      topDecliners: propertySnapshots
        .filter((p) => p.deltaPoints !== null && p.deltaPoints < 0)
        .sort((a, b) => (a.deltaPoints ?? 0) - (b.deltaPoints ?? 0))
        .slice(0, 10),
    },
    externalAssessments: {
      kpis: {
        totalRequestsAllTime: dataset.publicAssessments.length,
        requestsInPeriod: publicInWindow.length,
        completed: publicInWindow.filter((p) => p.requestStatus === 'COMPLETED').length,
        pending: publicInWindow.filter((p) => !['COMPLETED', 'FAILED'].includes(p.requestStatus)).length,
        failed: publicInWindow.filter((p) => p.requestStatus === 'FAILED').length,
        emailsDelivered: publicInWindow.filter((p) => p.emailStatus === 'DELIVERED' || p.emailStatus === 'SENT').length,
        emailsFailed: publicInWindow.filter((p) => p.emailStatus === 'FAILED').length,
        manualResends: publicInWindow.reduce((sum, p) => sum + p.resendAttemptCount, 0),
        localeEn: publicInWindow.filter((p) => p.locale === 'en').length,
        localeAr: publicInWindow.filter((p) => p.locale === 'ar').length,
      },
      prospects: publicInWindow.slice(0, 50).map((p) => ({
        id: p.id,
        requestCode: p.requestCode,
        fullName: p.fullName,
        organization: p.organization ?? null,
        email: isAdmin ? p.email : maskEmail(p.email),
        websiteUrl: p.websiteUrl,
        hostname: p.hostname,
        locale: p.locale,
        requestStatus: p.requestStatus,
        pdfStatus: p.pdfStatus,
        excelStatus: p.excelStatus,
        emailStatus: p.emailStatus,
        createdAt: p.createdAt.toISOString(),
      })),
      quickScans: {
        totalAllTime: quickScansAll.length,
        inPeriod: quickScansInWindow.length,
        completed: quickScansInWindow.filter((s) => s.status === 'completed').length,
        failed: quickScansInWindow.filter((s) => s.status === 'failed').length,
        running: quickScansInWindow.filter((s) => ['running', 'queued', 'paused', 'discovering'].includes(s.status)).length,
        uniqueDomains: quickScanDomains.size,
        pagesAssessed: quickScansInWindow.reduce((sum, s) => sum + s.pagesCount, 0),
        topDomains: Array.from(quickScanDomains.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([domain, count]) => ({ domain, count })),
      },
    },
    widgetExperience: {
      kpis: {
        partnerSitesTotal: dataset.sites.length,
        sitesWithAssistiveMaps: dataset.sites.filter((s) => s.assistiveMapsCount > 0).length,
        totalPageVersions: dataset.sites.reduce((sum, s) => sum + s.pageVersionsCount, 0),
        totalAssistiveMaps: dataset.sites.reduce((sum, s) => sum + s.assistiveMapsCount, 0),
        pageViews: totalPageViews,
        widgetOpens: totalWidgetOpens,
        voiceEnabled: totalVoiceEnabled,
        commandsUsed: totalCommandsUsed,
      },
      usageTrend: Array.from(widgetTrendMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      topSites: Array.from(widgetBySite.values())
        .sort((a, b) => b.widgetOpens - a.widgetOpens)
        .slice(0, 10),
      assistiveMapCoverage: dataset.sites.map((s) => ({
        siteId: s.id,
        domain: s.domain,
        pageVersionsCount: s.pageVersionsCount,
        assistiveMapsCount: s.assistiveMapsCount,
        latestMapAt: s.latestMapAt ? s.latestMapAt.toISOString() : null,
      })),
    },
    operations: {
      scanOps: {
        totalScansAllTime: dataset.scans.length,
        scansInPeriod: scansInWindow.length,
        running: dataset.scans.filter((s) => ['running', 'queued', 'paused', 'discovering'].includes(s.status)).length,
        completed: completedInWindow.length,
        failed: scansInWindow.filter((s) => s.status === 'failed').length,
        canceled: scansInWindow.filter((s) => s.status === 'canceled').length,
        successRatePct:
          scansInWindow.length > 0 ? round2((completedInWindow.length / scansInWindow.length) * 100) : null,
        avgDurationMs: avg(durationsMs),
        pagesProcessed: scansInWindow.reduce((sum, s) => sum + s.pagesCount, 0),
      },
      reportOps: {
        publicPdfsReady: dataset.publicAssessments.filter((p) => p.pdfStatus === 'READY').length,
        publicExcelsReady: dataset.publicAssessments.filter((p) => p.excelStatus === 'READY').length,
        publicEmailsDelivered: dataset.publicAssessments.filter(
          (p) => p.emailStatus === 'DELIVERED' || p.emailStatus === 'SENT'
        ).length,
        publicEmailsFailed: dataset.publicAssessments.filter((p) => p.emailStatus === 'FAILED').length,
      },
      users: {
        totalAccounts: dataset.users.length,
        adminCount: dataset.users.filter((u) => u.role === 'admin').length,
        viewerCount: dataset.users.filter((u) => u.role === 'viewer').length,
        recentAccounts: isAdmin
          ? dataset.users
              .slice()
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
              .slice(0, 5)
              .map((u) => ({ email: u.email, role: u.role, createdAt: u.createdAt.toISOString() }))
          : [],
      },
    },
  };
}

const analyticsCache = new Map<string, { expiresAt: number; payload: ReturnType<typeof computeEnterpriseAnalyticsFromData> }>();
const CACHE_TTL_MS = 30_000;

export async function getEnterpriseAnalytics(
  prisma: PrismaClient,
  filters: AnalyticsFilterParams
) {
  const { reconcileStaleDiscoveries } = await import('./discovery-lifecycle.js');
  await reconcileStaleDiscoveries();
  const cacheKey = JSON.stringify(filters);
  const hit = analyticsCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.payload;
  }

  const [entities, scansRaw, findingsRaw, publicAssessments, widgetAggsRaw, sitesRaw, users] = await Promise.all([
    prisma.entity.findMany({
      include: {
        properties: true,
      },
      orderBy: { nameEn: 'asc' },
    }),
    prisma.scan.findMany({
      select: {
        scanId: true,
        name: true,
        seedUrl: true,
        hostname: true,
        status: true,
        startedAt: true,
        completedAt: true,
        entityId: true,
        propertyId: true,
        scanContext: true,
        scanOrigin: true,
        scoreA: true,
        scoreAA: true,
        scoreAAA: true,
        needsReviewRate: true,
        summaryJson: true,
        _count: {
          select: {
            pages: true,
            agentFindings: true,
          },
        },
      },
      orderBy: { startedAt: 'desc' },
    }),
    prisma.finding.findMany({
      where: {
        status: { in: ['fail', 'needs_review'] },
      },
      select: {
        id: true,
        scanId: true,
        wcagId: true,
        ruleId: true,
        level: true,
        status: true,
        evidenceJson: true,
      },
    }),
    prisma.publicAssessmentRequest.findMany({
      orderBy: { createdAt: 'desc' },
    }),
    prisma.widgetDailyAggregate.findMany({
      include: {
        site: { select: { domain: true } },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.site.findMany({
      include: {
        pageVersions: {
          select: {
            id: true,
            assistiveMap: {
              select: { id: true, createdAt: true },
            },
          },
        },
      },
    }),
    prisma.adminUser.findMany({
      select: { id: true, email: true, role: true, createdAt: true },
    }),
  ]);

  const dataset: RawAnalyticsDataset = {
    entities,
    scans: scansRaw.map((s) => ({
      ...s,
      pagesCount: s._count.pages,
      agentFindingsCount: s._count.agentFindings,
    })),
    findings: findingsRaw,
    publicAssessments,
    widgetAggregates: widgetAggsRaw.map((w) => ({
      siteId: w.siteId,
      domain: w.site.domain,
      date: w.date,
      pageViews: w.uniqueSessions,
      widgetOpens: w.widgetOpens,
      voiceEnabled: w.voiceEnabled,
      commandsUsed: w.commandUsed,
    })),
    sites: sitesRaw.map((site) => {
      const maps = site.pageVersions
        .map((pv) => pv.assistiveMap)
        .filter((m): m is { id: string; createdAt: Date } => Boolean(m));
      const latestMapAt =
        maps.length > 0
          ? new Date(Math.max(...maps.map((m) => new Date(m.createdAt).getTime())))
          : null;
      return {
        id: site.id,
        domain: site.domain,
        pageVersionsCount: site.pageVersions.length,
        assistiveMapsCount: maps.length,
        latestMapAt,
      };
    }),
    users,
  };

  const payload = computeEnterpriseAnalyticsFromData(dataset, filters);
  analyticsCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
  return payload;
}

export function clearEnterpriseAnalyticsCache(): void {
  analyticsCache.clear();
}
