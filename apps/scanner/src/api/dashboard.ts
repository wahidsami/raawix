import { Router, Request, Response } from 'express';
import {
  buildTechnicalEvidenceBundle,
  deriveRuleSeverity,
  generateOccurrenceId,
  generateTargetFingerprint,
  redactSensitiveHtmlSnippet,
} from '@raawi-x/core';
import { getPrismaClient } from '../db/client.js';
import { requireAuth } from '../middleware/auth.js';
import { dbScanToApiResponse } from './db-adapter.js';
import { calculateComplianceScores, aggregateScores, type ComplianceScores } from '../utils/compliance-scoring.js';
import { normalizeArtifactRelativePath } from '../utils/artifact-path.js';
import { reconcileStaleDiscoveries } from '../services/discovery-lifecycle.js';

const router: Router = Router();

/**
 * GET /api/scans
 * List all scans with optional filters
 * Query params: status, hostname, dateFrom, dateTo, limit, offset
 */
router.get('/scans', requireAuth, async (req: Request, res: Response) => {
  try {
    await reconcileStaleDiscoveries();
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const {
      status,
      hostname,
      dateFrom,
      dateTo,
      limit = '50',
      offset = '0',
    } = req.query;

    const where: any = {};

    if (req.query.active === 'true') {
      where.status = { in: ['queued', 'running', 'paused', 'discovering'] };
    }

    if (status && req.query.active !== 'true') {
      where.status = status;
    }

    if (hostname) {
      where.hostname = { contains: hostname as string, mode: 'insensitive' };
    }

    // Support entityId filter
    const entityId = req.query.entityId as string | undefined;
    if (entityId) {
      where.entityId = entityId;
    }

    // Support propertyId filter
    const propertyId = req.query.propertyId as string | undefined;
    if (propertyId) {
      where.propertyId = propertyId;
    }

    // Enforce scanContext separation
    const scanContextParam = req.query.scanContext as string | undefined;
    if (
      scanContextParam === 'ON_THE_FLY' ||
      scanContextParam === 'ENTITY_PROPERTY' ||
      scanContextParam === 'LEGACY_UNCLASSIFIED'
    ) {
      where.scanContext = scanContextParam;
    } else if (entityId || propertyId) {
      // Entity/property queries only return authorized ENTITY_PROPERTY scans by default
      where.scanContext = 'ENTITY_PROPERTY';
    }

    const scanOriginParam = req.query.scanOrigin as string | undefined;
    if (
      scanOriginParam === 'USER_DASHBOARD' ||
      scanOriginParam === 'API_LEGACY' ||
      scanOriginParam === 'PUBLIC_ASSESSMENT'
    ) {
      where.scanOrigin = scanOriginParam;
    }

    if (dateFrom || dateTo) {
      where.startedAt = {};
      if (dateFrom) {
        where.startedAt.gte = new Date(dateFrom as string);
      }
      if (dateTo) {
        where.startedAt.lte = new Date(dateTo as string);
      }
    }

    const [scans, total] = await Promise.all([
      prisma.scan.findMany({
        where,
        orderBy: { startedAt: 'desc' },
        take: parseInt(limit as string, 10),
        skip: parseInt(offset as string, 10),
        include: {
          pages: {
            select: {
              pageNumber: true,
              url: true,
              title: true,
            },
          },
          _count: {
            select: {
              findings: true,
              visionFindings: true,
            },
          },
        },
      }),
      prisma.scan.count({ where }),
    ]);

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const scansWithSummary = await Promise.all(
      scans.map(async (scan: any) => {
        // Calculate summary from summaryJson if available
        let summary: any = {
          totalPages: scan.pages.length,
          aFailures: 0,
          aaFailures: 0,
        };

        if (scan.summaryJson) {
          const summaryData = scan.summaryJson as any;
          summary = {
            totalPages: scan.pages.length,
            aFailures: summaryData.byLevel?.A?.fail || 0,
            aaFailures: summaryData.byLevel?.AA?.fail || 0,
            needsReview: summaryData.byStatus?.needs_review || 0,
          };
        }

        return {
          scanId: scan.scanId,
          name: (scan as any).name ?? null,
          wcagVersion: (scan as any).wcagVersion ?? '2.1',
          conformanceLevel: (scan as any).conformanceLevel ?? 'AA',
          rulesetVersion: (scan as any).rulesetVersion ?? '1.0.0',
          auditMode: scan.auditMode ?? 'classic',
          maxPages: scan.maxPages,
          maxDepth: scan.maxDepth,
          scoreA: scan.scoreA ?? null,
          scoreAA: scan.scoreAA ?? null,
          scoreAAA: scan.scoreAAA ?? null,
          totalFindings: scan._count?.findings ?? 0,
          seedUrl: scan.seedUrl,
          status: scan.status,
          startedAt: scan.startedAt.toISOString(),
          completedAt: scan.completedAt?.toISOString(),
          updatedAt: scan.updatedAt.toISOString(),
          hostname: scan.hostname,
          entityId: scan.entityId,
          propertyId: scan.propertyId,
          scanContext: scan.scanContext ?? 'LEGACY_UNCLASSIFIED',
          scanOrigin: scan.scanOrigin ?? 'USER_DASHBOARD',
          entity: scan.entity,
          property: scan.property,
          summary,
        };
      })
    );

    res.json({
      scans: scansWithSummary,
      total,
      limit: parseInt(limit as string, 10),
      offset: parseInt(offset as string, 10),
    });
  } catch (error) {
    console.error('[DASHBOARD] Error fetching scans:', error);
    res.status(500).json({ error: 'Failed to fetch scans' });
  }
});

/**
 * GET /api/sites
 * List all sites with scan statistics
 */
router.get('/sites', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const sites = await prisma.site.findMany({
      include: {
        _count: {
          select: {
            pageVersions: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    const sitesWithStats = await Promise.all(
      sites.map(async (site: any) => {
        // Get scan count for this site
        const scanCount = await prisma.scan.count({
          where: { hostname: site.domain },
        });

        // Get latest scan
        const latestScan = await prisma.scan.findFirst({
          where: {
            hostname: site.domain,
            status: 'completed',
          },
          orderBy: {
            completedAt: 'desc',
          },
          include: {
            pages: {
              select: {
                pageNumber: true,
              },
            },
            findings: {
              where: { status: { in: ['fail', 'needs_review'] } },
              select: {
                status: true,
                wcagId: true,
                ruleId: true,
                confidence: true,
              },
            },
            _count: {
              select: {
                findings: true,
              },
            },
          },
        });

        // Calculate issue summary from latest scan using DGA-18 rule-impact severity (never WCAG A/AA level)
        let issueSummary = { total: 0, critical: 0, important: 0 };
        if (latestScan) {
          let criticalCount = 0;
          let highCount = 0;
          for (const f of (latestScan as any).findings || []) {
            const sev = deriveRuleSeverity({
              status: f.status,
              wcagId: f.wcagId,
              ruleId: f.ruleId,
              confidence: f.confidence,
            });
            if (sev === 'critical') criticalCount++;
            else if (sev === 'high') highCount++;
          }
          issueSummary = {
            total: latestScan._count.findings,
            critical: criticalCount,
            important: highCount,
          };
        }

        return {
          id: site.id,
          domain: site.domain,
          createdAt: site.createdAt.toISOString(),
          lastScan: latestScan
            ? {
              scanId: latestScan.scanId,
              completedAt: latestScan.completedAt?.toISOString(),
              totalPages: latestScan.pages?.length || 0,
              aFailures: (latestScan.summaryJson as any)?.byLevel?.A?.fail || 0,
              aaFailures: (latestScan.summaryJson as any)?.byLevel?.AA?.fail || 0,
            }
            : undefined,
          totalScans: scanCount,
          issueSummary,
        };
      })
    );

    res.json({ sites: sitesWithStats });
  } catch (error) {
    console.error('[DASHBOARD] Error fetching sites:', error);
    res.status(500).json({ error: 'Failed to fetch sites' });
  }
});

export function expandFindingToWorkspaceOccurrences(finding: any): Array<Record<string, unknown>> {
  const scanId = finding.scan?.scanId || '';
  const pageUrl = finding.page?.url || '';
  const pageNumber = finding.page?.pageNumber ?? 1;
  const pageScreenshot = normalizeArtifactRelativePath(finding.page?.screenshotPath, scanId);

  let evidenceArr: any[] = [];
  if (finding.evidenceJson) {
    try {
      const parsed =
        typeof finding.evidenceJson === 'string' ? JSON.parse(finding.evidenceJson) : finding.evidenceJson;
      evidenceArr = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
    } catch {
      evidenceArr = [];
    }
  }

  const elementItems = evidenceArr.filter(
    (e: any) => e && typeof e === 'object' && (e.selector || e.value || e.bbox || e.description || e.metadata)
  );

  const severity = deriveRuleSeverity({
    status: finding.status,
    wcagId: finding.wcagId,
    ruleId: finding.ruleId,
    confidence: finding.confidence,
  });

  if (elementItems.length === 0) {
    const targetFingerprint = generateTargetFingerprint({
      pageNumber,
      ruleId: finding.ruleId,
      selector: null,
      domPath: null,
      domSnippet: null,
    });
    const occurrenceId = generateOccurrenceId(finding.id, 1, targetFingerprint);
    return [
      {
        id: finding.id,
        occurrenceId,
        parentFindingId: finding.id,
        occurrenceIndex: 0,
        ruleId: finding.ruleId,
        wcagId: finding.wcagId,
        level: finding.level,
        severity,
        status: finding.status,
        confidence: finding.confidence,
        message: finding.message,
        howToVerify: finding.howToVerify,
        selector: null,
        bbox: null,
        screenshotPath: pageScreenshot,
        evidence: evidenceArr,
        site: finding.scan?.hostname,
        scanId,
        pageUrl,
        pageNumber,
        isHistoricalFallback: true,
      },
    ];
  }

  return elementItems.map((ev: any, idx: number) => {
    const selector = typeof ev.selector === 'string' && ev.selector.trim() ? ev.selector.trim() : null;
    const bbox =
      ev.bbox && typeof ev.bbox === 'object' && Number(ev.bbox.width) > 0 && Number(ev.bbox.height) > 0
        ? ev.bbox
        : null;
    const domSnippet = typeof ev.value === 'string' ? ev.value.slice(0, 300) : null;
    const targetFingerprint = generateTargetFingerprint({
      pageNumber,
      ruleId: finding.ruleId,
      selector,
      domPath: typeof ev.domPath === 'string' ? ev.domPath : null,
      domSnippet,
    });
    const occurrenceId = generateOccurrenceId(finding.id, idx + 1, targetFingerprint);
    const occScreenshot =
      normalizeArtifactRelativePath(
        typeof ev.screenshotPath === 'string' ? ev.screenshotPath : finding.page?.screenshotPath,
        scanId
      ) || pageScreenshot;

    const safeSnippet = redactSensitiveHtmlSnippet(domSnippet);
    const technicalEvidence = buildTechnicalEvidenceBundle({
      occurrenceId,
      findingId: finding.id,
      scanId,
      pageNumber,
      pageUrl,
      wcagId: finding.wcagId || null,
      ruleId: finding.ruleId,
      status: finding.status,
      selector,
      domPath: typeof ev.domPath === 'string' ? ev.domPath : null,
      elementTag: typeof ev.elementTag === 'string' ? ev.elementTag : null,
      accessibleName: typeof ev.accessibleName === 'string' ? ev.accessibleName : null,
      domSnippet: safeSnippet,
      diagnostic: (typeof ev.description === 'string' && ev.description.trim()) || finding.message || finding.ruleId,
      howToVerify: finding.howToVerify || '',
      recommendedAction: finding.howToVerify || 'Remediate according to WCAG 2.2 criteria.',
      boundingBox: bbox,
      evidenceIds: [],
      metadata: ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : undefined,
      isHistoricalFallback: false,
    });

    return {
      id: occurrenceId,
      occurrenceId,
      parentFindingId: finding.id,
      occurrenceIndex: idx,
      ruleId: finding.ruleId,
      wcagId: finding.wcagId,
      level: finding.level,
      severity,
      status: finding.status,
      confidence: finding.confidence,
      message: (typeof ev.description === 'string' && ev.description.trim()) || finding.message,
      howToVerify: finding.howToVerify,
      selector,
      domPath: typeof ev.domPath === 'string' ? ev.domPath : null,
      elementTag: typeof ev.elementTag === 'string' ? ev.elementTag : null,
      accessibleName: typeof ev.accessibleName === 'string' ? ev.accessibleName : null,
      bbox,
      metadata: ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : null,
      screenshotPath: occScreenshot,
      evidence: [ev],
      technicalEvidence,
      site: finding.scan?.hostname,
      scanId,
      pageUrl,
      pageNumber,
      isHistoricalFallback: false,
    };
  });
}

/**
 * GET /api/findings
 * List all findings with optional filters
 * Query params: site, scanId, entityId, wcagId, status, confidence, limit, offset
 *
 * Ordering: newest scan first, then page number, then WCAG id / rule id (stable, readable).
 * Previously: createdAt desc only — findings from different scans/pages were interleaved.
 */
router.get('/findings', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const {
      site,
      scanId,
      entityId,
      wcagId,
      status,
      confidence,
      limit = '100',
      offset = '0',
    } = req.query;

    const where: any = {};
    const entityIdStr = typeof entityId === 'string' && entityId.length > 0 ? entityId : undefined;

    if (scanId) {
      const scan = await prisma.scan.findUnique({
        where: { scanId: scanId as string },
        select: { id: true, entityId: true },
      });
      if (!scan) {
        return res.json({ findings: [], total: 0 });
      }
      if (entityIdStr && scan.entityId !== entityIdStr) {
        return res.json({ findings: [], total: 0 });
      }
      where.scanId = scan.id;
    } else {
      const scanWhere: Record<string, unknown> = {};
      if (entityIdStr) {
        scanWhere.entityId = entityIdStr;
      }
      if (site) {
        scanWhere.hostname = site as string;
      }
      if (Object.keys(scanWhere).length > 0) {
        where.scan = scanWhere;
      }
    }

    if (wcagId) {
      where.wcagId = wcagId as string;
    }

    if (status) {
      where.status = status;
    }

    if (confidence) {
      where.confidence = confidence;
    }

    const [findings, total] = await Promise.all([
      prisma.finding.findMany({
        where,
        include: {
          scan: {
            select: {
              scanId: true,
              hostname: true,
              startedAt: true,
            },
          },
          page: {
            select: {
              url: true,
              pageNumber: true,
              screenshotPath: true,
            },
          },
        },
        orderBy: [
          { scan: { startedAt: 'desc' } },
          { page: { pageNumber: 'asc' } },
          { wcagId: 'asc' },
          { ruleId: 'asc' },
        ],
        take: parseInt(limit as string, 10),
        skip: parseInt(offset as string, 10),
      }),
      prisma.finding.count({ where }),
    ]);

    const findingsFormatted = findings.flatMap((finding: any) =>
      expandFindingToWorkspaceOccurrences(finding)
    );

    res.json({
      findings: findingsFormatted,
      total: findingsFormatted.length,
      ruleEvaluationTotal: total,
      limit: parseInt(limit as string, 10),
      offset: parseInt(offset as string, 10),
    });
  } catch (error) {
    console.error('[DASHBOARD] Error fetching findings:', error);
    res.status(500).json({ error: 'Failed to fetch findings' });
  }
});

/**
 * GET /api/overview
 * Get dashboard overview statistics and KPIs
 */
router.get('/overview', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    // Get total counts
    const [totalSites, totalScans, totalPages, totalFindings] = await Promise.all([
      prisma.site.count(),
      prisma.scan.count(),
      prisma.page.count(),
      prisma.finding.count(),
    ]);

    // Get WCAG failure counts
    const [aFailures, aaFailures, needsReview, visionFindings] = await Promise.all([
      prisma.finding.count({
        where: {
          level: 'A',
          status: 'fail',
        },
      }),
      prisma.finding.count({
        where: {
          level: 'AA',
          status: 'fail',
        },
      }),
      prisma.finding.count({
        where: {
          status: 'needs_review',
        },
      }),
      prisma.visionFinding.count(),
    ]);

    // Scans over last N days (UTC), then fill every calendar day so charts always have a series
    const scanWindowDays = 90;
    const windowStart = new Date();
    windowStart.setUTCDate(windowStart.getUTCDate() - scanWindowDays);

    const recentScans = await prisma.scan.findMany({
      where: {
        startedAt: {
          gte: windowStart,
        },
      },
      select: {
        startedAt: true,
        status: true,
      },
      orderBy: {
        startedAt: 'asc',
      },
    });

    const scansByDate = new Map<string, number>();
    recentScans.forEach((scan: any) => {
      const date = scan.startedAt.toISOString().split('T')[0];
      scansByDate.set(date, (scansByDate.get(date) || 0) + 1);
    });

    const scansOverTime: Array<{ date: string; count: number }> = [];
    const todayUtc = new Date();
    for (let i = scanWindowDays - 1; i >= 0; i--) {
      const d = new Date(
        Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate() - i)
      );
      const key = d.toISOString().split('T')[0];
      scansOverTime.push({ date: key, count: scansByDate.get(key) || 0 });
    }

    // Chart: open issues per WCAG level (fail + needs_review — matches how scans store Gemini/heuristic output)
    const openIssueStatuses = ['fail', 'needs_review'] as const;
    const [aOpen, aaOpen, aaaOpen, otherOpen] = await Promise.all([
      prisma.finding.count({
        where: { level: 'A', status: { in: [...openIssueStatuses] } },
      }),
      prisma.finding.count({
        where: { level: 'AA', status: { in: [...openIssueStatuses] } },
      }),
      prisma.finding.count({
        where: { level: 'AAA', status: { in: [...openIssueStatuses] } },
      }),
      prisma.finding.count({
        where: {
          status: { in: [...openIssueStatuses] },
          OR: [
            { level: { equals: null } },
            { level: { notIn: ['A', 'AA', 'AAA'] } },
          ],
        },
      }),
    ]);

    const failuresByLevel = [
      { level: 'A', failures: aOpen },
      { level: 'AA', failures: aaOpen },
      { level: 'AAA', failures: aaaOpen },
      { level: 'Other', failures: otherOpen },
    ];

    // Top rules: prefer wcagId; fall back to ruleId when wcagId is null (heuristics, etc.)
    const [topByWcagRaw, topByRuleRaw] = await Promise.all([
      prisma.finding.groupBy({
        by: ['wcagId'],
        where: {
          status: { in: [...openIssueStatuses] },
          wcagId: { not: { equals: null } },
        },
        _count: { wcagId: true },
      }),
      prisma.finding.groupBy({
        by: ['ruleId'],
        where: {
          status: { in: [...openIssueStatuses] },
          wcagId: { equals: null },
        },
        _count: { ruleId: true },
      }),
    ]);
    const topByWcag = [...topByWcagRaw]
      .sort((a, b) => (b._count.wcagId ?? 0) - (a._count.wcagId ?? 0))
      .slice(0, 25);
    const topByRule = [...topByRuleRaw]
      .sort((a, b) => (b._count.ruleId ?? 0) - (a._count.ruleId ?? 0))
      .slice(0, 25);

    const ruleIssueCounts = new Map<string, number>();
    for (const row of topByWcag) {
      if (row.wcagId) {
        ruleIssueCounts.set(row.wcagId, row._count.wcagId);
      }
    }
    for (const row of topByRule) {
      const prev = ruleIssueCounts.get(row.ruleId) ?? 0;
      ruleIssueCounts.set(row.ruleId, prev + row._count.ruleId);
    }

    const topFailingRulesFormatted = Array.from(ruleIssueCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([rule, failures]) => ({ rule, failures }));

    // Top hostnames by open issues — avoid orderBy/take on _count._all (runtime issues on some Prisma/DB combos)
    const issuesByScanRaw = await prisma.finding.groupBy({
      by: ['scanId'],
      where: { status: { in: [...openIssueStatuses] } },
      _count: { _all: true },
    });
    const issuesByScan = [...issuesByScanRaw]
      .sort((a, b) => (b._count._all ?? 0) - (a._count._all ?? 0))
      .slice(0, 100);

    let topAffectedSitesFormatted: Array<{ domain: string; issues: number }> = [];
    if (issuesByScan.length > 0) {
      const scanRows = await prisma.scan.findMany({
        where: { id: { in: issuesByScan.map((r: { scanId: string }) => r.scanId) } },
        select: { id: true, hostname: true },
      });
      const scanIdToHost = new Map<string, string>(
        scanRows.map((s: { id: string; hostname: string }) => [s.id, s.hostname])
      );
      const hostTotals = new Map<string, number>();
      for (const row of issuesByScan) {
        const host = scanIdToHost.get(row.scanId);
        if (!host) continue;
        hostTotals.set(host, (hostTotals.get(host) ?? 0) + row._count._all);
      }
      topAffectedSitesFormatted = Array.from(hostTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([domain, issues]) => ({ domain, issues }));
    }

    res.json({
      kpis: {
        totalSites,
        totalScans,
        pagesScanned: totalPages,
        wcagAFailures: aFailures,
        wcagAAFailures: aaFailures,
        needsReview,
        visionFindings,
      },
      charts: {
        scansOverTime,
        failuresByLevel,
        topFailingRules: topFailingRulesFormatted,
        topAffectedSites: topAffectedSitesFormatted,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[DASHBOARD] Error fetching overview:', message, error);
    res.status(500).json({ error: 'Failed to fetch overview data' });
  }
});

/**
 * GET /api/analytics/widget
 * Get widget usage analytics with strict tenant/site scope isolation (Mission 05.3)
 */
router.get('/analytics/widget', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const {
      entityId,
      entityCode,
      siteId,
      dateFrom,
      dateTo,
    } = req.query;

    // 1. Resolve authorized tenant & site scope
    let allowedSiteIds: string[] = [];
    let targetEntityId = entityId as string | undefined;

    if (!targetEntityId && entityCode) {
      const ent = await prisma.entity.findUnique({
        where: { code: (entityCode as string).trim() },
        select: { id: true },
      });
      if (ent) targetEntityId = ent.id;
    }

    if (targetEntityId) {
      const entitySites = await prisma.site.findMany({
        where: { entityId: targetEntityId },
        select: { id: true },
      });
      allowedSiteIds = entitySites.map((s: any) => s.id);
    }

    // 2. Build tenant-isolated query filters
    const eventWhere: any = {};
    const aggregateWhere: any = {};

    if (allowedSiteIds.length > 0) {
      if (siteId) {
        if (!allowedSiteIds.includes(siteId as string)) {
          // Requested site does not belong to requested entity
          return res.status(403).json({ error: 'Site does not belong to authorized entity' });
        }
        eventWhere.siteId = siteId as string;
        aggregateWhere.siteId = siteId as string;
      } else {
        eventWhere.siteId = { in: allowedSiteIds };
        aggregateWhere.siteId = { in: allowedSiteIds };
      }
    } else if (siteId) {
      eventWhere.siteId = siteId as string;
      aggregateWhere.siteId = siteId as string;
    }

    // 3. Date range filters
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const dateGte = dateFrom ? new Date(dateFrom as string) : thirtyDaysAgo;
    const dateLte = dateTo ? new Date(dateTo as string) : new Date();

    eventWhere.createdAt = { gte: dateGte, lte: dateLte };
    aggregateWhere.date = { gte: dateGte, lte: dateLte };

    let uniqueSessionsCount = 0;
    let widgetOpens = 0;
    let voiceEvents = 0;
    let topPages: any[] = [];
    let dailyUsage: Array<{ date: string; sessions: number; opens: number }> = [];
    let commandUsage: any[] = [];

    try {
      // 4. Retrieve events to compute accurate distinct sessions
      const eventsForSessions = await prisma.widgetEvent.findMany({
        where: eventWhere,
        select: {
          eventType: true,
          metadata: true,
          pageUrl: true,
          createdAt: true,
        },
      });

      const sessionSet = new Set<string>();
      eventsForSessions.forEach((event: any) => {
        const meta = event.metadata as Record<string, unknown> | null;
        if (meta && typeof meta.sessionId === 'string' && meta.sessionId) {
          sessionSet.add(meta.sessionId);
        } else if (event.eventType === 'session_start' || event.eventType === 'page_view') {
          const dateStr = event.createdAt.toISOString().split('T')[0];
          sessionSet.add(`${event.pageUrl}_${dateStr}`);
        }
      });
      uniqueSessionsCount = sessionSet.size;

      // 5. Get widget opens
      widgetOpens = await prisma.widgetEvent.count({
        where: {
          ...eventWhere,
          eventType: 'widget_open',
        },
      });

      // 6. Get voice usage
      voiceEvents = await prisma.widgetEvent.count({
        where: {
          ...eventWhere,
          eventType: 'voice_enabled',
        },
      });

      // 7. Get top pages
      topPages = await prisma.widgetEvent.groupBy({
        by: ['pageUrl'],
        where: {
          ...eventWhere,
          eventType: 'page_view',
        },
        _count: {
          pageUrl: true,
        },
        orderBy: {
          _count: {
            pageUrl: 'desc',
          },
        },
        take: 10,
      });

      // 8. Daily usage: Try dailyAggregates first; fall back to event breakdown for immediate staging display
      const dailyAggregates = await prisma.widgetDailyAggregate.findMany({
        where: aggregateWhere,
        orderBy: { date: 'asc' },
      });

      if (dailyAggregates.length > 0) {
        dailyUsage = dailyAggregates.map((agg: any) => ({
          date: agg.date.toISOString().split('T')[0],
          sessions: agg.uniqueSessions,
          opens: agg.widgetOpens,
        }));
      } else {
        const dailyMap = new Map<string, { sessions: Set<string>; opens: number }>();
        eventsForSessions.forEach((event: any) => {
          const dateStr = event.createdAt.toISOString().split('T')[0];
          if (!dailyMap.has(dateStr)) {
            dailyMap.set(dateStr, { sessions: new Set(), opens: 0 });
          }
          const entry = dailyMap.get(dateStr)!;
          const meta = event.metadata as Record<string, unknown> | null;
          if (meta?.sessionId) {
            entry.sessions.add(String(meta.sessionId));
          } else {
            entry.sessions.add(`${event.pageUrl}_${dateStr}`);
          }
          if (event.eventType === 'widget_open') {
            entry.opens++;
          }
        });

        dailyUsage = Array.from(dailyMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, val]) => ({
            date,
            sessions: val.sessions.size,
            opens: val.opens,
          }));
      }

      // 9. Command usage distribution
      commandUsage = await prisma.widgetEvent.groupBy({
        by: ['eventType'],
        where: {
          ...eventWhere,
          eventType: {
            startsWith: 'command_',
          },
        },
        _count: {
          eventType: true,
        },
        orderBy: {
          _count: {
            eventType: 'desc',
          },
        },
      });
    } catch (dbError) {
      console.warn('[DASHBOARD] Widget analytics tables may be empty or not exist:', dbError);
    }

    const voiceUsage = uniqueSessionsCount > 0
      ? Math.round((voiceEvents / uniqueSessionsCount) * 100)
      : 0;

    res.json({
      uniqueSessions: uniqueSessionsCount,
      widgetOpens,
      voiceUsage,
      topPages: topPages.map((p) => ({
        url: p.pageUrl || 'unknown',
        count: p._count.pageUrl,
      })),
      dailyUsage,
      commandUsage: commandUsage.map((c) => ({
        command: c.eventType.replace('command_', ''),
        count: c._count.eventType,
      })),
    });
  } catch (error) {
    console.error('[DASHBOARD] Error fetching widget analytics:', error);
    res.status(500).json({ error: 'Failed to fetch widget analytics' });
  }
});

/**
 * GET /api/assistive-maps
 * List all assistive maps
 */
router.get('/assistive-maps', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const entityIdFilter = req.query.entityId as string | undefined;
    const propertyIdFilter = req.query.propertyId as string | undefined;

    const where: any = {};
    if (entityIdFilter || propertyIdFilter) {
      where.pageVersion = {
        site: {
          ...(entityIdFilter ? { entityId: entityIdFilter } : {}),
          ...(propertyIdFilter ? { propertyId: propertyIdFilter } : {}),
        },
      };
    }

    // Get all assistive maps with related data
    const assistiveMaps = await prisma.assistiveMap.findMany({
      where,
      include: {
        pageVersion: {
          include: {
            site: {
              select: {
                domain: true,
                entityId: true,
                propertyId: true,
              },
            },
          },
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });

    const mapsFormatted = assistiveMaps.map((map: any) => {
      const confidenceSummary = map.confidenceSummary as any || {
        labelOverrides: { high: 0, medium: 0, low: 0 },
        imageDescriptions: { high: 0, medium: 0, low: 0 },
        actionIntents: { high: 0, medium: 0, low: 0 },
      };

      // Aggregate confidence counts across all categories
      const high = (confidenceSummary.labelOverrides?.high || 0) +
        (confidenceSummary.imageDescriptions?.high || 0) +
        (confidenceSummary.actionIntents?.high || 0);
      const medium = (confidenceSummary.labelOverrides?.medium || 0) +
        (confidenceSummary.imageDescriptions?.medium || 0) +
        (confidenceSummary.actionIntents?.medium || 0);
      const low = (confidenceSummary.labelOverrides?.low || 0) +
        (confidenceSummary.imageDescriptions?.low || 0) +
        (confidenceSummary.actionIntents?.low || 0);

      return {
        id: map.id,
        siteId: map.pageVersion.siteId,
        entityId: map.pageVersion.site.entityId ?? null,
        propertyId: map.pageVersion.site.propertyId ?? null,
        domain: map.pageVersion.site.domain,
        canonicalUrl: map.pageVersion.canonicalUrl,
        generatedAt: map.pageVersion.generatedAt.toISOString(),
        confidenceSummary: {
          high,
          medium,
          low,
        },
        pageVersionId: map.pageVersionId,
      };
    });

    res.json({ maps: mapsFormatted });
  } catch (error) {
    console.error('[DASHBOARD] Error fetching assistive maps:', error);
    res.status(500).json({ error: 'Failed to fetch assistive maps' });
  }
});

/**
 * GET /api/assistive-maps/:id
 * Retrieve a specific assistive map by its ID or pageVersionId
 */
router.get('/assistive-maps/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const { id } = req.params;
    if (!id || typeof id !== 'string') {
      return res.status(400).json({ error: 'Invalid map ID' });
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    let map: any = null;
    if (isUuid) {
      map = await prisma.assistiveMap.findFirst({
        where: {
          OR: [
            { id },
            { pageVersionId: id },
          ],
        },
        include: {
          pageVersion: {
            include: {
              site: {
                select: {
                  domain: true,
                },
              },
            },
          },
        },
      });
    }

    if (!map) {
      return res.status(404).json({ error: 'Assistive map not found' });
    }

    const confidenceSummary = (map.confidenceSummary as any) || {
      labelOverrides: { high: 0, medium: 0, low: 0 },
      imageDescriptions: { high: 0, medium: 0, low: 0 },
      actionIntents: { high: 0, medium: 0, low: 0 },
    };

    const high = (confidenceSummary.labelOverrides?.high || 0) +
      (confidenceSummary.imageDescriptions?.high || 0) +
      (confidenceSummary.actionIntents?.high || 0);
    const medium = (confidenceSummary.labelOverrides?.medium || 0) +
      (confidenceSummary.imageDescriptions?.medium || 0) +
      (confidenceSummary.actionIntents?.medium || 0);
    const low = (confidenceSummary.labelOverrides?.low || 0) +
      (confidenceSummary.imageDescriptions?.low || 0) +
      (confidenceSummary.actionIntents?.low || 0);

    const mapFormatted = {
      id: map.id,
      pageVersionId: map.pageVersionId,
      siteId: map.pageVersion?.siteId,
      domain: map.pageVersion?.site?.domain,
      canonicalUrl: map.pageVersion?.canonicalUrl,
      finalUrl: map.pageVersion?.finalUrl,
      fingerprintHash: map.pageVersion?.fingerprintHash,
      scanId: map.pageVersion?.scanId,
      generatedAt: map.pageVersion?.generatedAt?.toISOString?.() || map.pageVersion?.generatedAt,
      createdAt: map.createdAt?.toISOString?.() || map.createdAt,
      updatedAt: map.updatedAt?.toISOString?.() || map.updatedAt,
      confidenceSummary: {
        ...confidenceSummary,
        totals: { high, medium, low },
        high,
        medium,
        low,
      },
      data: map.json,
      json: map.json,
    };

    res.json({ map: mapFormatted });
  } catch (error) {
    console.error('[DASHBOARD] Error fetching assistive map by ID:', error);
    res.status(500).json({ error: 'Failed to fetch assistive map' });
  }
});

export default router;

