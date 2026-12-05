import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getPrismaClient } from '../db/client.js';
import {
  publicAssessmentService,
  PublicAssessmentError,
} from '../services/public-assessment-service.js';

const router: Router = Router();

/**
 * GET /api/admin/public-assessments
 * List public assessment requests with search, filtering, and pagination.
 */
router.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const search = (req.query.search as string | undefined)?.trim();
    const requestStatus = req.query.requestStatus as string | undefined;
    const emailStatus = req.query.emailStatus as string | undefined;
    const dateFrom = req.query.dateFrom as string | undefined;
    const dateTo = req.query.dateTo as string | undefined;
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '25'), 10) || 25, 1), 100);
    const offset = Math.max(parseInt(String(req.query.offset || '0'), 10) || 0, 0);

    const where: any = {};
    if (requestStatus) where.requestStatus = requestStatus;
    if (emailStatus) where.emailStatus = emailStatus;
    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo) where.createdAt.lte = new Date(dateTo);
    }
    if (search) {
      where.OR = [
        { requestCode: { contains: search, mode: 'insensitive' } },
        { fullName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { organization: { contains: search, mode: 'insensitive' } },
        { hostname: { contains: search, mode: 'insensitive' } },
        { websiteUrl: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [requests, total] = await Promise.all([
      prisma.publicAssessmentRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        include: {
          scan: {
            select: {
              scanId: true,
              status: true,
              startedAt: true,
              completedAt: true,
              scoreA: true,
              scoreAA: true,
              _count: {
                select: {
                  pages: true,
                  findings: true,
                },
              },
            },
          },
        },
      }),
      prisma.publicAssessmentRequest.count({ where }),
    ]);

    res.json({ requests, total, limit, offset });
  } catch (error) {
    console.error('[PUBLIC-ASSESSMENT-ADMIN] Error listing requests:', error);
    res.status(500).json({ error: 'Failed to load public assessment requests' });
  }
});

/**
 * GET /api/admin/public-assessments/:id
 * Full details + chronological audit timeline for a single public assessment request.
 */
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const request = await prisma.publicAssessmentRequest.findUnique({
      where: { id: req.params.id },
      include: {
        scan: {
          select: {
            scanId: true,
            seedUrl: true,
            status: true,
            startedAt: true,
            completedAt: true,
            scoreA: true,
            scoreAA: true,
            scoreAAA: true,
            _count: {
              select: {
                pages: true,
                findings: true,
              },
            },
          },
        },
        auditEvents: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!request) {
      return res.status(404).json({ error: 'Public assessment request not found' });
    }

    res.json({ request });
  } catch (error) {
    console.error('[PUBLIC-ASSESSMENT-ADMIN] Error loading request detail:', error);
    res.status(500).json({ error: 'Failed to load public assessment request details' });
  }
});

/**
 * GET /api/admin/public-assessments/:id/reports/:format
 * Staff download for generated PDF or Excel report.
 */
router.get('/:id/reports/:format', requireAuth, async (req: Request, res: Response) => {
  try {
    const format = req.params.format === 'excel' ? 'excel' : 'pdf';
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database not available' });
    }

    const request = await prisma.publicAssessmentRequest.findUnique({
      where: { id: req.params.id },
    });
    if (!request) {
      return res.status(404).json({ error: 'Public assessment request not found' });
    }

    const user = (req as any).user;
    const artifact = await publicAssessmentService.getReportArtifactForDownload(request.id, format, {
      actorType: 'STAFF',
      actorId: user?.id || null,
      actorLabel: user?.email || 'Staff',
    });
    res.setHeader('Content-Type', artifact.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="basir-assessment-${request.requestCode}.${format === 'excel' ? 'xlsx' : 'pdf'}"`
    );
    res.setHeader('Content-Length', artifact.sizeBytes.toString());
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(artifact.buffer);
  } catch (error) {
    if (error instanceof PublicAssessmentError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[PUBLIC-ASSESSMENT-ADMIN] Error downloading report:', error);
    res.status(500).json({ error: 'Failed to download report' });
  }
});

/**
 * POST /api/admin/public-assessments/:id/retry-reports
 * Safely retries failed PDF/Excel report generation without rerunning the scan.
 */
router.post('/:id/retry-reports', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const actor = {
      actorType: 'STAFF' as const,
      actorId: user?.id || null,
      actorLabel: user?.email || 'Staff',
    };

    const result = await publicAssessmentService.generateReportsForRequest(req.params.id, actor);
    if (result.pdfReady && result.excelReady) {
      const { publicAssessmentQueueApi } = await import('../queue/public-assessment-queue.js');
      await publicAssessmentQueueApi.enqueueEmailDelivery(req.params.id, false, actor).catch(() => {});
    }
    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof PublicAssessmentError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[PUBLIC-ASSESSMENT-ADMIN] Retry reports error:', error);
    res.status(500).json({ error: 'Failed to retry report generation' });
  }
});

/**
 * POST /api/admin/public-assessments/:id/resend
 * Staff-initiated manual email resend (requires both PDF and Excel READY).
 */
router.post('/:id/resend', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const actor = {
      actorType: 'STAFF' as const,
      actorId: user?.id || null,
      actorLabel: user?.email || 'Staff',
    };

    const result = await publicAssessmentService.deliverReportEmail(req.params.id, actor, true);
    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof PublicAssessmentError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[PUBLIC-ASSESSMENT-ADMIN] Manual resend error:', error);
    res.status(500).json({ error: 'Failed to resend assessment report' });
  }
});

export default router;
