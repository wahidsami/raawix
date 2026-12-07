import { createHash } from 'node:crypto';
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { getPrismaClient } from '../db/client.js';
import {
  publicAssessmentService,
  PublicAssessmentError,
  verifyResendWebhookSignature,
} from '../services/public-assessment-service.js';

const router: Router = Router();

let jobQueueGetter: (() => any) | null = null;
export function setPublicAssessmentJobQueueGetter(getter: () => any): void {
  jobQueueGetter = getter;
}

const publicSubmissionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: config.publicAssessment.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many assessment requests from this IP. Please try again later.',
  },
});

export const submitSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(254),
  organization: z.string().trim().max(200).optional(),
  websiteUrl: z.string().trim().min(4).max(2048),
  consentAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Privacy and data-processing consent is required.' }),
  }),
  locale: z.enum(['en', 'ar']).optional().default('en'),
  idempotencyKey: z.string().trim().max(128).optional(),
  turnstileToken: z.string().trim().max(4096).optional(),
});

/**
 * POST /api/public/assessments
 * Public unauthenticated endpoint to request an initial accessibility assessment.
 */
router.post('/assessments', publicSubmissionLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = submitSchema.parse(req.body);
    const jobQueue = jobQueueGetter ? jobQueueGetter() : null;
    if (!jobQueue) {
      return res.status(503).json({ error: 'Scanner queue is currently unavailable.' });
    }

    const result = await publicAssessmentService.submitRequest(
      {
        ...parsed,
        clientIp: req.ip,
      },
      async (scanParams) => {
        return jobQueue.addJob({
          seedUrl: scanParams.seedUrl,
          maxPages: scanParams.maxPages,
          maxDepth: scanParams.maxDepth,
          name: scanParams.name,
          auditMode: 'classic',
          scanContext: 'ON_THE_FLY',
          scanOrigin: 'PUBLIC_ASSESSMENT',
          scanPipeline: scanParams.scanPipeline,
        });
      }
    );

    res.status(result.duplicate ? 200 : 202).json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        error: error.errors[0]?.message || 'Invalid assessment request details.',
      });
    }
    if (error instanceof PublicAssessmentError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[PUBLIC-ASSESSMENT] Submission failed:', error);
    res.status(500).json({ error: 'Unable to submit assessment request.' });
  }
});

/**
 * GET /api/public/assessments/download/:token?format=pdf|excel
 * Secure expiring token download endpoint (used only when attachments exceed size threshold).
 */
router.get('/assessments/download/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    const format = req.query.format === 'excel' ? 'excel' : 'pdf';
    if (!token || token.length < 32) {
      return res.status(400).json({ error: 'Invalid download token.' });
    }

    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const request = await prisma.publicAssessmentRequest.findUnique({
      where: { downloadTokenHash: tokenHash },
    });

    if (!request || !request.downloadTokenExpiresAt || request.downloadTokenExpiresAt < new Date()) {
      return res.status(404).json({ error: 'Download link is invalid or has expired.' });
    }

    const artifact = await publicAssessmentService.getReportArtifactForDownload(request.id, format, {
      actorType: 'VISITOR',
      actorLabel: 'Expiring Download Link',
    });
    res.setHeader('Content-Type', artifact.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="raawi-x-assessment-${request.requestCode}.${format === 'excel' ? 'xlsx' : 'pdf'}"`
    );
    res.setHeader('Content-Length', artifact.sizeBytes.toString());
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(artifact.buffer);
  } catch (error) {
    if (error instanceof PublicAssessmentError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[PUBLIC-ASSESSMENT] Token download error:', error);
    res.status(500).json({ error: 'Failed to download report.' });
  }
});

/**
 * GET /api/public/assessments/evidence/:token?page=1&scanId=...&occ=...&bbox=x,y,w,h
 * Secure expiring token endpoint for full-resolution annotated visual evidence.
 * Scoped strictly to the token's own PublicAssessmentRequest and scanId.
 */
router.get('/assessments/evidence/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!token || token.length < 32) {
      return res.status(400).json({ error: 'Invalid evidence token.' });
    }

    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const request = await prisma.publicAssessmentRequest.findUnique({
      where: { downloadTokenHash: tokenHash },
      select: {
        id: true,
        requestCode: true,
        scanId: true,
        downloadTokenExpiresAt: true,
      },
    });

    if (!request || !request.downloadTokenExpiresAt || request.downloadTokenExpiresAt < new Date()) {
      return res.status(404).json({ error: 'Evidence link is invalid or has expired.' });
    }

    if (!request.scanId) {
      return res.status(404).json({ error: 'Evidence is not available for this request.' });
    }

    const requestedScanId = typeof req.query.scanId === 'string' ? req.query.scanId : request.scanId;
    if (requestedScanId !== request.scanId) {
      return res.status(403).json({ error: 'Forbidden: scan mismatch.' });
    }

    const pageNumber = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const occurrenceLabel = typeof req.query.occ === 'string' ? req.query.occ.slice(0, 40) : undefined;
    const rawBbox = typeof req.query.bbox === 'string' ? req.query.bbox : '';
    const bboxParts = rawBbox.split(',').map((n) => Number(n));
    const bbox =
      bboxParts.length === 4 && bboxParts.every((n) => Number.isFinite(n)) && bboxParts[2] > 0 && bboxParts[3] > 0
        ? { x: bboxParts[0], y: bboxParts[1], width: bboxParts[2], height: bboxParts[3] }
        : null;

    const { publicReportStorage } = await import('../services/public-report-storage.js');
    const evidence = await publicReportStorage.retrievePageEvidenceScreenshot({
      scanId: request.scanId,
      pageNumber,
      requestId: request.id,
    });

    let outputBuffer = evidence.buffer;
    if (bbox) {
      const { validateEvidenceImageBuffer } = await import('../utils/image-evidence-validator.js');
      const { renderFullResolutionAnnotatedScreenshot } = await import('../utils/thumbnail-highlighter.js');
      const validation = validateEvidenceImageBuffer(evidence.buffer);
      if (validation.valid && validation.format && validation.width && validation.height) {
        outputBuffer = await renderFullResolutionAnnotatedScreenshot({
          imageBuffer: evidence.buffer,
          format: validation.format,
          width: validation.width,
          height: validation.height,
          bbox,
          label: occurrenceLabel,
        });
      }
    }

    res.setHeader('Content-Type', 'image/png');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="raawi-x-evidence-${request.requestCode}-page-${pageNumber}.png"`
    );
    res.setHeader('Content-Length', outputBuffer.length.toString());
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(outputBuffer);
  } catch (error) {
    if (error instanceof PublicAssessmentError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[PUBLIC-ASSESSMENT] Evidence endpoint error:', error);
    res.status(404).json({ error: 'Visual evidence not found.' });
  }
});

/**
 * POST /api/webhooks/resend
 * Signed Resend/Svix delivery webhook handler.
 */
router.post('/webhooks/resend', async (req: Request, res: Response) => {
  try {
    const secret = config.publicAssessment.resendWebhookSecret;
    if (!secret) {
      return res.status(503).json({ error: 'Webhook verification secret is not configured.' });
    }

    const rawBody = (req as any).rawBody || JSON.stringify(req.body);
    const svixId = req.header('svix-id') || '';
    const svixTimestamp = req.header('svix-timestamp') || '';
    const svixSignature = req.header('svix-signature') || '';

    const valid = verifyResendWebhookSignature({
      rawBody,
      svixId,
      svixTimestamp,
      svixSignature,
      secret,
    });

    if (!valid) {
      return res.status(401).json({ error: 'Invalid webhook signature.' });
    }

    const eventType = String(req.body?.type || '');
    const emailId = String(req.body?.data?.email_id || '');
    const reason = req.body?.data?.bounce?.message || req.body?.data?.reason || undefined;

    const outcome = await publicAssessmentService.handleResendWebhookEvent({
      svixId,
      eventType,
      emailId,
      reason,
    });

    res.status(200).json({ ok: true, ...outcome });
  } catch (error) {
    console.error('[RESEND-WEBHOOK] Error processing webhook:', error);
    res.status(500).json({ error: 'Failed to process webhook.' });
  }
});

export default router;
