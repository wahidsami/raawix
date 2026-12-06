import { Router, Request, Response } from 'express';
import { getPrismaClient } from '../db/client.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import {
  getEnterpriseAnalytics,
  type AnalyticsFilterParams,
  type DatePreset,
} from '../services/enterprise-analytics-service.js';

const router: Router = Router();

function parseFilters(req: Request): AnalyticsFilterParams {
  const q = req.query;
  const authReq = req as AuthRequest;
  return {
    datePreset: (typeof q.datePreset === 'string' ? q.datePreset : '30d') as DatePreset,
    dateFrom: typeof q.dateFrom === 'string' ? q.dateFrom : undefined,
    dateTo: typeof q.dateTo === 'string' ? q.dateTo : undefined,
    entityId: typeof q.entityId === 'string' && q.entityId !== 'all' ? q.entityId : undefined,
    entityType: typeof q.entityType === 'string' && q.entityType !== 'all' ? q.entityType : undefined,
    propertyId: typeof q.propertyId === 'string' && q.propertyId !== 'all' ? q.propertyId : undefined,
    scanStatus: typeof q.scanStatus === 'string' ? q.scanStatus : 'all',
    scanContext: typeof q.scanContext === 'string' ? q.scanContext : 'all',
    scanOrigin: typeof q.scanOrigin === 'string' ? q.scanOrigin : 'all',
    wcagLevel: typeof q.wcagLevel === 'string' ? q.wcagLevel : 'all',
    severity: typeof q.severity === 'string' ? q.severity : 'all',
    findingStatus: typeof q.findingStatus === 'string' ? q.findingStatus : 'all',
    freshnessDays: typeof q.freshnessDays === 'string' ? parseInt(q.freshnessDays, 10) || 30 : 30,
    userRole: authReq.user?.role || 'viewer',
  };
}

/**
 * GET /api/analytics/enterprise
 * Full aggregated analytics payload across all 8 tabs (cached 30s).
 */
router.get('/enterprise', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }
    const payload = await getEnterpriseAnalytics(prisma, parseFilters(req));
    res.json(payload);
  } catch (error) {
    console.error('[ANALYTICS] Enterprise overview error:', error);
    res.status(500).json({ error: 'Failed to load enterprise analytics' });
  }
});

/**
 * GET /api/analytics/export/organizations.csv
 * Export organization performance rankings as CSV.
 */
router.get('/export/organizations.csv', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }
    const payload = await getEnterpriseAnalytics(prisma, parseFilters(req));
    const header = [
      'Code',
      'Organization (EN)',
      'Organization (AR)',
      'Type',
      'Total Properties',
      'Assessed Properties',
      'Coverage (%)',
      'Score A',
      'Score AA',
      'Composite Score',
      'Delta (pp)',
      'Critical',
      'High',
      'Needs Review',
      'Last Scan',
    ].join(',');
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = payload.organizations.rows.map((r) =>
      [
        esc(r.code),
        esc(r.nameEn),
        esc(r.nameAr),
        esc(r.type),
        r.totalProperties,
        r.assessedProperties,
        r.assessmentCoveragePct,
        r.latestScoreA ?? '',
        r.latestScoreAA ?? '',
        r.compositeScore ?? '',
        r.scoreDeltaPoints ?? '',
        r.criticalCount,
        r.highCount,
        r.needsReviewCount,
        esc(r.lastScanAt ?? ''),
      ].join(',')
    );

    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="basir-organization-rankings.csv"');
    res.send('\uFEFF' + csv);
  } catch (error) {
    console.error('[ANALYTICS] CSV export error:', error);
    res.status(500).json({ error: 'Failed to export organization rankings' });
  }
});

export default router;
