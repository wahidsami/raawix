import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { getPrismaClient } from '../db/client.js';
import { requireAuth, requireAdmin, type AuthRequest } from '../middleware/auth.js';
import {
  EvidenceViewerError,
  getEvidenceScreenshotBuffer,
  getEvidenceViewerPayload,
  resolveEvidenceAuthorization,
  revokeScanEvidenceAccess,
} from '../services/evidence-viewer-service.js';

const router: Router = Router();

const evidenceViewerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_EVIDENCE_MAX || '600', 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many evidence viewer requests. Please try again later.' },
});

function extractOptionalJwtUser(req: Request): AuthRequest['user'] | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.substring(7);
  try {
    return jwt.verify(token, config.jwtSecret) as {
      userId: string;
      email: string;
      role: string;
    };
  } catch {
    return null;
  }
}

router.use(evidenceViewerLimiter);
router.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; frame-ancestors 'none'");
  next();
});

/**
 * GET /api/evidence/view?token=...&occ=OCC-001
 * OR (authenticated dashboard) GET /api/evidence/view?scanId=...&occ=OCC-001
 */
router.get('/view', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    const scanId = typeof req.query.scanId === 'string' ? req.query.scanId : undefined;
    const occ = typeof req.query.occ === 'string' ? req.query.occ.trim() : undefined;
    const pageNumber =
      typeof req.query.page === 'string' ? parseInt(req.query.page, 10) || undefined : undefined;
    const jwtUser = token ? null : extractOptionalJwtUser(req);

    const auth = await resolveEvidenceAuthorization(prisma, {
      token,
      scanId,
      jwtUser,
    });

    const payload = await getEvidenceViewerPayload(prisma, {
      auth,
      occ,
      pageNumber,
      rawToken: token,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    res.json(payload);
  } catch (error) {
    if (error instanceof EvidenceViewerError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[EVIDENCE-VIEWER] Error fetching evidence view:', error);
    res.status(500).json({ error: 'Failed to retrieve finding evidence.' });
  }
});

/**
 * GET /api/evidence/screenshot?token=...&page=1
 * OR (authenticated dashboard) GET /api/evidence/screenshot?scanId=...&page=1
 */
router.get('/screenshot', async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const token = typeof req.query.token === 'string' ? req.query.token : undefined;
    const scanId = typeof req.query.scanId === 'string' ? req.query.scanId : undefined;
    const pageNumber = parseInt(String(req.query.page || ''), 10);
    const jwtUser = token ? null : extractOptionalJwtUser(req);

    const auth = await resolveEvidenceAuthorization(prisma, {
      token,
      scanId,
      jwtUser,
    });

    const { buffer, contentType } = await getEvidenceScreenshotBuffer({
      auth,
      pageNumber,
    });

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  } catch (error) {
    if (error instanceof EvidenceViewerError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[EVIDENCE-VIEWER] Error fetching screenshot:', error);
    res.status(500).json({ error: 'Failed to retrieve screenshot.' });
  }
});

/**
 * POST /api/evidence/scans/:scanId/revoke
 * Revoke all active report evidence tokens for a scan (admin only).
 */
router.post('/scans/:scanId/revoke', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const { scanId } = req.params;
    if (!/^scan_[a-zA-Z0-9_-]+$/.test(scanId)) {
      return res.status(400).json({ error: 'Invalid scanId.' });
    }
    const result = await revokeScanEvidenceAccess(prisma, scanId);
    res.json({ scanId, ...result });
  } catch (error) {
    console.error('[EVIDENCE-VIEWER] Error revoking evidence tokens:', error);
    res.status(500).json({ error: 'Failed to revoke evidence access.' });
  }
});

export default router;
