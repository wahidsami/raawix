// Load environment variables from .env file
import 'dotenv/config';

import { setDefaultResultOrder } from 'node:dns';
// Prefer IPv4 in Docker/VPS where IPv6 egress can fail while IPv4 works
setDefaultResultOrder('ipv4first');

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, resolve } from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { config, validateAiProviderConfig } from './config.js';
import { normalizeArtifactRelativePath, resolveScanArtifactFile } from './utils/artifact-path.js';
import { createCorsOptions } from './security/cors-config.js';
import { apiKeyAuth, requireAuth } from './middleware/auth.js';
import { resolveAndValidateTenant } from './security/tenant-validator.js';
import authRouter from './api/auth.js';
import dashboardRouter from './api/dashboard.js';
import analyticsRouter from './api/analytics.js';
import entitiesRouter from './api/entities.js';
import complianceRouter from './api/compliance.js';
import scanDetailRouter, { setJobQueueGetter } from './api/scan-detail.js';
import { legacyApiSwitch } from './middleware/legacy-api.js';
import pdfExportRouter from './api/pdf-export.js';
import evidenceViewerRouter from './api/evidence-viewer.js';
import excelExportRouter from './api/excel-export.js';
import scanEventsRouter from './api/scan-events.js';
import scannerConfigRouter from './api/scanner-config.js';
import authProfilesRouter from './api/auth-profiles.js';
import usersRouter from './api/users.js';
import settingsRouter from './api/settings.js';
import uploadRouter from './api/upload.js';
import { validateScanRequest } from './middleware/validation.js';
import { auditLogging } from './middleware/audit.js';
import { JobQueue } from './job-queue.js';
import { scanRunToApiResponse } from './api/response-adapter.js';
import { widgetService } from './api/widget-service.js';
import { normalizeUrl } from './crawler/url-utils.js';
import { retentionManager } from './utils/retention.js';
import { scanRepository } from './db/scan-repository.js';
import { disconnectPrisma, getPrismaClient } from './db/client.js';
import { dbScanToApiResponse } from './api/db-adapter.js';
import { GeminiTranslator } from './api/gemini-translator.js';
import { conversationalService } from './api/conversational-service.js';
import { DashboardVoiceIntentService, voiceIntentRequestSchema } from './api/voice-intent.js';
import { translationCache } from './api/translation-cache.js';
import { scanEventEmitter } from './events/scan-events.js';
import { appendWidgetFeedbackEvent } from './utils/widget-feedback-log.js';
import { z } from 'zod';
import type { ScanRun } from '@raawi-x/core';

const app = express();
export const jobQueue = new JobQueue();

const voiceIntentService = new DashboardVoiceIntentService(async (systemPrompt, userPrompt, tenantId) =>
  conversationalService.completeConstrainedJson(systemPrompt, userPrompt, tenantId),
);

import { createWorker } from './queue/scan-worker.js';
const worker = createWorker();

function assertAuditModeEnabled(auditMode: unknown): void {
  if (auditMode === 'raawi-agent' && !config.raawi.enabled) {
    throw new Error('Raawi agent mode is currently disabled by configuration.');
  }
}

function enforceProductionSecrets(): void {
  if (process.env.NODE_ENV !== 'production') return;

  const weakJwtSecrets = new Set(['', 'dev-secret-change-in-production']);
  const weakApiKeys = new Set(['', 'dev-api-key-change-in-production']);

  if (weakJwtSecrets.has(config.jwtSecret)) {
    throw new Error('JWT_SECRET must be set to a strong non-default value in production');
  }
  if (weakApiKeys.has(config.apiKey)) {
    throw new Error('API_KEY must be set to a strong non-default value in production');
  }
}

enforceProductionSecrets();

const aiProviderValidation = validateAiProviderConfig();
if (!aiProviderValidation.valid) {
  throw new Error(`AI Provider configuration error: ${aiProviderValidation.error}`);
}

// Coolify/Nginx runs scanner behind a reverse proxy.
// Trust first proxy so rate limiting and client IP detection work correctly.
app.set('trust proxy', 1);

// Security middleware
app.use(helmet());

// Ensure Vary: Origin header is set on all responses to prevent proxy cache poisoning
app.use((_req, res, next) => {
  res.header('Vary', 'Origin');
  next();
});

// CORS - strict exact-match allowlist, rejecting 'null' and arbitrary reflection
app.use(cors(createCorsOptions()));

// Rate limiting
const limiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many requests from this IP, please try again later.',
});

// Higher rate limit for authenticated dashboard users (e.g. multi-page scan detail & exports)
const authenticatedApiLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: parseInt(process.env.RATE_LIMIT_AUTH_MAX || '1000', 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many authenticated requests, please try again later.',
});

// Dedicated higher budget for authenticated scan artifact reads (31+ page screenshots/crops)
const authenticatedArtifactLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: parseInt(process.env.RATE_LIMIT_ARTIFACT_MAX || '1500', 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many artifact requests, please try again later.',
});

// Translation rate limiting (stricter - 50 requests per 15 minutes)
const translationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 50, // 50 requests per window
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many translation requests from this IP, please try again later.',
});

// Conversational intelligence rate limiting (60 requests per 15 minutes)
const conversationalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many conversational requests from this IP, please try again later.',
});

// Telemetry event rate limiting (120 requests per minute per IP)
const telemetryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many telemetry events, please try again later.' },
});

// Apply tiered rate limiting to all API routes except auth/SSE (auth has its own limiter)
// Authenticated dashboard sessions and artifact reads receive higher budgets to support multi-page scans
app.use('/api', (req, res, next) => {
  // Skip rate limiting for SSE endpoints (they're long-lived connections)
  if (req.path.includes('/events')) {
    return next();
  }
  // Skip rate limiting for auth endpoints (they have their own limiter)
  if (req.path.startsWith('/auth')) {
    return next();
  }
  // Skip global IP limiter for /api/evidence (it enforces its own dedicated evidenceViewerLimiter)
  if (req.path.startsWith('/evidence')) {
    return next();
  }
  const hasAuthHeader = Boolean(req.headers.authorization || req.headers['x-api-key']);
  if (hasAuthHeader && req.method === 'GET' && /^\/scan\/[^/]+\/artifact\//.test(req.path)) {
    return authenticatedArtifactLimiter(req, res, next);
  }
  if (hasAuthHeader) {
    return authenticatedApiLimiter(req, res, next);
  }
  limiter(req, res, next);
});

// Audit logging (after rate limiting, before routes)
app.use(auditLogging);

// Body parsing (preserve rawBody for Resend/Svix webhook signature verification)
app.use(
  express.json({
    limit: '10mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);

// Health check (no auth required)
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Auth routes (no auth required for login)
app.use('/api/auth', authRouter);

// Dashboard routes (require auth)
app.use('/api', dashboardRouter);
app.use('/api/analytics', analyticsRouter);

// Entities routes (require auth)
app.use('/api/entities', entitiesRouter);

// Compliance scoring routes (require auth)
app.use('/api/compliance', complianceRouter);

// Scan detail routes (require auth)
// Set job queue getter for scan-detail router
setJobQueueGetter(() => jobQueue);

app.use('/api/scans', scanDetailRouter);

// Scan events routes (SSE, require auth)
app.use('/api', scanEventsRouter);

// Scanner config routes (no auth - safe values only)
app.use('/api', scannerConfigRouter);

// Auth profiles routes (require auth)
app.use('/api', authProfilesRouter);

// Users routes (require auth + admin)
app.use('/api', usersRouter);

// Settings routes (require auth)
app.use('/api', settingsRouter);

// PDF export routes (require auth)
app.use('/api/reports', pdfExportRouter);

// Shared Evidence Viewer routes (JWT or report-scoped revocable token)
app.use('/api/evidence', evidenceViewerRouter);

// Excel export routes (require auth)
app.use('/api/scans', excelExportRouter);

// Public Assessment Portal routes (public submission, token download, signed Resend webhooks)
import publicAssessmentRouter, { setPublicAssessmentJobQueueGetter } from './api/public-assessment.js';
import publicAssessmentAdminRouter from './api/public-assessment-admin.js';
setPublicAssessmentJobQueueGetter(() => jobQueue);
app.use('/api/public', publicAssessmentRouter);
app.use('/api', publicAssessmentRouter); // mounts /api/webhooks/resend
app.use('/api/admin/public-assessments', publicAssessmentAdminRouter);

// Upload routes (require auth)
app.use('/api/upload', uploadRouter);

// Serve uploaded files (static)
app.use('/uploads', express.static(resolve('uploads')));

// API routes (require auth for dashboard, apiKeyAuth for external)
// Dashboard scan endpoint (requires JWT auth)
// On-the-fly scan start endpoint (never accepts entityId or propertyId)
app.post('/api/scans/start', requireAuth, validateScanRequest, async (req, res) => {
  try {
    const requestBody = req.body as any;
    const {
      validateOnTheFlyScanInput,
      ScanContextValidationError,
    } = await import('./api/scan-context.js');

    let onTheFlyContext: { scanContext: 'ON_THE_FLY'; entityId: undefined; propertyId: undefined };
    try {
      onTheFlyContext = validateOnTheFlyScanInput(requestBody);
    } catch (ctxErr) {
      if (ctxErr instanceof ScanContextValidationError) {
        res.status(ctxErr.statusCode).json({ error: ctxErr.message });
        return;
      }
      throw ctxErr;
    }

    const existingScanId = requestBody.scanId;
    assertAuditModeEnabled(requestBody.auditMode);

    let scanId: string;

    if (existingScanId) {
      scanId = existingScanId;
      const { getPrismaClient } = await import('./db/client.js');
      const prisma = await getPrismaClient();
      if (prisma) {
        const existingScan = await prisma.scan.findUnique({
          where: { scanId },
        });

        if (!existingScan) {
          res.status(404).json({ error: 'Scan not found. Please start discovery first.' });
          return;
        }

        if (existingScan.scanContext !== 'ON_THE_FLY') {
          res.status(403).json({
            error: 'Registered entity scans must be started via the entity property scan endpoint.',
          });
          return;
        }

        if (!['awaiting_selection', 'queued'].includes(existingScan.status)) {
          res.status(409).json({ error: `Scan cannot be started from status ${existingScan.status}.` });
          return;
        }

        await prisma.scan.update({
          where: { scanId },
          data: {
            auditMode: requestBody.auditMode === 'raawi-agent' ? 'raawi-agent' : 'classic',
            ...(typeof requestBody.name === 'string' && requestBody.name.trim()
              ? { name: requestBody.name.trim() }
              : {}),
            updatedAt: new Date(),
          },
        });
      }

      await jobQueue.addJobForExistingScan(scanId, {
        ...requestBody,
        entityId: undefined,
        propertyId: undefined,
        scanContext: onTheFlyContext.scanContext,
      } as any);
    } else {
      scanId = await jobQueue.addJob({
        ...requestBody,
        entityId: undefined,
        propertyId: undefined,
        scanContext: onTheFlyContext.scanContext,
      } as any);
    }

    const isDryRun = requestBody.dryRun || false;
    res.status(202).json({
      scanId,
      scanContext: onTheFlyContext.scanContext,
      status: isDryRun ? 'completed' : 'accepted',
      message: isDryRun ? 'Dry run validation completed' : 'On-the-fly scan job queued',
    });
  } catch (error) {
    console.error('Error queuing scan:', error);
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to queue scan',
    });
  }
});
// External scan endpoint (requires API key, strictly ON_THE_FLY)
app.post('/api/scan', legacyApiSwitch, apiKeyAuth, validateScanRequest, async (req, res) => {
  try {
    const requestBody = req.body as any;
    const {
      validateOnTheFlyScanInput,
      ScanContextValidationError,
    } = await import('./api/scan-context.js');
    try {
      validateOnTheFlyScanInput(requestBody);
    } catch (ctxErr) {
      if (ctxErr instanceof ScanContextValidationError) {
        res.status(ctxErr.statusCode).json({ error: ctxErr.message });
        return;
      }
      throw ctxErr;
    }

    const scanId = await jobQueue.addJob({
      ...requestBody,
      entityId: undefined,
      propertyId: undefined,
      scanContext: 'ON_THE_FLY',
    } as any);
    const isDryRun = requestBody.dryRun || false;
    res.status(202).json({
      scanId,
      scanContext: 'ON_THE_FLY',
      status: isDryRun ? 'completed' : 'accepted',
      message: isDryRun ? 'Dry run validation completed' : 'Scan job queued',
    });
  } catch (error) {
    console.error('Error queuing scan:', error);
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to queue scan',
    });
  }
});

// Initialize On-the-fly scan endpoint (creates scan record without starting job)
app.post('/api/scans/:scanId/init', requireAuth, async (req, res) => {
  try {
    const { scanId } = req.params;
    const {
      validateOnTheFlyScanInput,
      ScanContextValidationError,
    } = await import('./api/scan-context.js');
    try {
      validateOnTheFlyScanInput(req.body || {});
    } catch (ctxErr) {
      if (ctxErr instanceof ScanContextValidationError) {
        res.status(ctxErr.statusCode).json({ error: ctxErr.message });
        return;
      }
      throw ctxErr;
    }

    const {
      seedUrl,
      maxPages = 25,
      maxDepth = 5,
      auditMode = 'classic',
      name,
      wcagVersion,
      conformanceLevel,
      rulesetVersion,
    } = req.body;
    assertAuditModeEnabled(auditMode);

    if (!seedUrl) {
      res.status(400).json({ error: 'seedUrl is required' });
      return;
    }

    const { scanRepository } = await import('./db/scan-repository.js');
    const { getHostname } = await import('./crawler/url-utils.js');

    const hostname = getHostname(seedUrl);
    const boundedMaxPages = Math.min(maxPages || 25, config.quotas.maxPagesHardLimit);
    const boundedMaxDepth = Math.min(maxDepth || 5, config.quotas.maxDepthHardLimit);
    try {
      await scanRepository.createScan(
        scanId,
        seedUrl,
        boundedMaxPages,
        boundedMaxDepth,
        hostname,
        undefined,
        undefined,
        auditMode === 'raawi-agent' ? 'raawi-agent' : 'classic',
        {
          name,
          wcagVersion,
          conformanceLevel,
          rulesetVersion,
          scanContext: 'ON_THE_FLY',
        }
      );
    } catch (createError: any) {
      if (createError?.code !== 'P2002') {
        throw createError;
      }
      console.warn(`[API] Duplicate init ignored for scanId=${scanId}`);
    }

    await scanRepository.updateScanStatus(scanId, 'discovering', undefined);

    res.status(200).json({
      scanId,
      scanContext: 'ON_THE_FLY',
      status: 'discovering',
      message: 'On-the-fly scan initialized for discovery',
    });
  } catch (error) {
    console.error('Error initializing scan:', error);
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to initialize scan',
    });
  }
});

// Dedicated Registered Entity Property Scan Initialization
app.post('/api/entities/:id/properties/:propertyId/scans/init', requireAuth, async (req, res) => {
  try {
    const { id: entityId, propertyId } = req.params;
    const {
      scanId,
      seedUrl,
      maxPages = 25,
      maxDepth = 5,
      auditMode = 'classic',
      name,
      wcagVersion,
      conformanceLevel,
      rulesetVersion,
    } = req.body || {};
    assertAuditModeEnabled(auditMode);

    if (!scanId || typeof scanId !== 'string') {
      res.status(400).json({ error: 'scanId is required' });
      return;
    }

    const { getPrismaClient } = await import('./db/client.js');
    const prisma = await getPrismaClient();
    const {
      validateEntityPropertyScanInput,
      ScanContextValidationError,
    } = await import('./api/scan-context.js');

    let validated;
    try {
      validated = await validateEntityPropertyScanInput({
        prisma,
        entityId,
        propertyId,
        seedUrl,
      });
    } catch (ctxErr) {
      if (ctxErr instanceof ScanContextValidationError) {
        res.status(ctxErr.statusCode).json({ error: ctxErr.message });
        return;
      }
      throw ctxErr;
    }

    const { scanRepository } = await import('./db/scan-repository.js');
    const { getHostname } = await import('./crawler/url-utils.js');
    const hostname = getHostname(seedUrl);
    const boundedMaxPages = Math.min(maxPages || 25, config.quotas.maxPagesHardLimit);
    const boundedMaxDepth = Math.min(maxDepth || 5, config.quotas.maxDepthHardLimit);

    try {
      await scanRepository.createScan(
        scanId,
        seedUrl,
        boundedMaxPages,
        boundedMaxDepth,
        hostname,
        validated.entityId,
        validated.propertyId,
        auditMode === 'raawi-agent' ? 'raawi-agent' : 'classic',
        {
          name,
          wcagVersion,
          conformanceLevel,
          rulesetVersion,
          scanContext: validated.scanContext,
        }
      );
    } catch (createError: any) {
      if (createError?.code !== 'P2002') {
        throw createError;
      }
    }

    await scanRepository.updateScanStatus(scanId, 'discovering', undefined);

    res.status(200).json({
      scanId,
      scanContext: validated.scanContext,
      entityId: validated.entityId,
      propertyId: validated.propertyId,
      status: 'discovering',
      message: 'Entity property scan initialized for discovery',
    });
  } catch (error) {
    console.error('Error initializing entity property scan:', error);
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to initialize entity property scan',
    });
  }
});

// Dedicated Registered Entity Property Scan Start
app.post('/api/entities/:id/properties/:propertyId/scans/start', requireAuth, validateScanRequest, async (req, res) => {
  try {
    const { id: entityId, propertyId } = req.params;
    const requestBody = req.body as any;
    const seedUrl = requestBody.seedUrl || requestBody.url;
    assertAuditModeEnabled(requestBody.auditMode);

    const { getPrismaClient } = await import('./db/client.js');
    const prisma = await getPrismaClient();
    const {
      validateEntityPropertyScanInput,
      ScanContextValidationError,
    } = await import('./api/scan-context.js');

    let validated;
    try {
      validated = await validateEntityPropertyScanInput({
        prisma,
        entityId,
        propertyId,
        seedUrl,
      });
    } catch (ctxErr) {
      if (ctxErr instanceof ScanContextValidationError) {
        res.status(ctxErr.statusCode).json({ error: ctxErr.message });
        return;
      }
      throw ctxErr;
    }

    const existingScanId = requestBody.scanId;
    let scanId: string;

    if (existingScanId) {
      scanId = existingScanId;
      const existingScan = await prisma!.scan.findUnique({ where: { scanId } });
      if (!existingScan) {
        res.status(404).json({ error: 'Scan not found. Please start discovery first.' });
        return;
      }
      if (
        existingScan.scanContext !== 'ENTITY_PROPERTY' ||
        existingScan.entityId !== validated.entityId ||
        existingScan.propertyId !== validated.propertyId
      ) {
        res.status(403).json({
          error: 'Scan does not belong to the specified entity and property.',
        });
        return;
      }

      if (!['awaiting_selection', 'queued'].includes(existingScan.status)) {
        res.status(409).json({ error: `Scan cannot be started from status ${existingScan.status}.` });
        return;
      }

      await prisma!.scan.update({
        where: { scanId },
        data: {
          auditMode: requestBody.auditMode === 'raawi-agent' ? 'raawi-agent' : 'classic',
          ...(typeof requestBody.name === 'string' && requestBody.name.trim()
            ? { name: requestBody.name.trim() }
            : {}),
          updatedAt: new Date(),
        },
      });

      await jobQueue.addJobForExistingScan(scanId, {
        ...requestBody,
        entityId: validated.entityId,
        propertyId: validated.propertyId,
        scanContext: validated.scanContext,
      } as any);
    } else {
      scanId = await jobQueue.addJob({
        ...requestBody,
        entityId: validated.entityId,
        propertyId: validated.propertyId,
        scanContext: validated.scanContext,
      } as any);
    }

    const isDryRun = requestBody.dryRun || false;
    res.status(202).json({
      scanId,
      scanContext: validated.scanContext,
      entityId: validated.entityId,
      propertyId: validated.propertyId,
      status: isDryRun ? 'completed' : 'accepted',
      message: isDryRun ? 'Dry run validation completed' : 'Entity property scan job queued',
    });
  } catch (error) {
    console.error('Error starting entity property scan:', error);
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to start entity property scan',
    });
  }
});

// Discovery endpoint (Phase 1: Discover pages only, no scanning)
app.post('/api/scans/:scanId/discover', requireAuth, async (req, res) => {
  try {
    const { scanId } = req.params;
    const { seedUrl, maxPages = 25, maxDepth = 5, includePatterns, excludePatterns, seedUrls, sitemapUrl, scanMode = 'domain' } = req.body; // Increased default depth for better discovery

    if (!seedUrl) {
      res.status(400).json({ error: 'seedUrl is required' });
      return;
    }

    const effectiveMaxPages = Math.min(maxPages, config.quotas.maxPagesHardLimit);
    const effectiveMaxDepth = Math.min(maxDepth, config.quotas.maxDepthHardLimit);
    const includeCount = Array.isArray(includePatterns) ? includePatterns.length : 0;
    const excludeCount = Array.isArray(excludePatterns) ? excludePatterns.length : 0;
    console.log(
      `[DISCOVERY] Request scanId=${scanId} seedUrl=${seedUrl} scanMode=${scanMode} ` +
        `maxPages=${effectiveMaxPages} (requested ${maxPages}, cap ${config.quotas.maxPagesHardLimit}) ` +
        `maxDepth=${effectiveMaxDepth} (requested ${maxDepth}, cap ${config.quotas.maxDepthHardLimit}) ` +
        `includePatterns=${includeCount} excludePatterns=${excludeCount}`
    );

    // Import PageDiscovery
    const { PageDiscovery } = await import('./crawler/page-discovery.js');

    const discovery = new PageDiscovery(
      seedUrl,
      effectiveMaxPages,
      effectiveMaxDepth,
      includePatterns,
      excludePatterns,
      scanId,
      scanMode as 'domain' | 'single',
      config.quotas.maxRuntimeMs
    );

    // Start discovery in background (non-blocking)
    // IMPORTANT: This does NOT create a scan job - it only discovers pages
    void discovery.discover().then(async () => {
       scanEventEmitter.emitEvent(scanId, {
        type: 'discovery_completed_state',
        scanId,
        status: 'awaiting_selection',
        timestamp: new Date().toISOString(),
      });
    }).catch(async (error) => {
      console.error(`[DISCOVERY] Discovery failed for ${scanId}:`, error);
      const expired = error instanceof Error && error.name === 'DiscoveryExpiredError';
      if (expired) {
        const prisma = await getPrismaClient();
        await prisma?.scan.updateMany({
          where: { scanId, status: 'discovering' },
          data: { status: 'expired', updatedAt: new Date() },
        });
      } else {
        const { failDiscovery } = await import('./services/discovery-lifecycle.js');
        await failDiscovery(scanId);
      }
      scanEventEmitter.emitEvent(scanId, {
        type: expired ? 'discovery_expired' : 'discovery_failed',
        scanId,
        message: `Discovery ${expired ? 'expired' : 'failed'}: ${error instanceof Error ? error.message : 'Unknown error'}`,
        timestamp: new Date().toISOString(),
      });
    });

    res.status(202).json({
      scanId,
      status: 'discovering',
      message: 'Discovery started',
    });
  } catch (error) {
    console.error('Error starting discovery:', error);
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to start discovery',
    });
  }
});

// POST /api/scans/:scanId/cancel is handled by scan-detail router (updates DB + job queue).

// Legacy cancel endpoint (for API key auth)
app.post('/api/scan/:id/cancel', legacyApiSwitch, apiKeyAuth, async (req, res) => {
  const scanId = req.params.id;

  // Sanitize scanId
  if (!/^scan_[a-zA-Z0-9_-]+$/.test(scanId)) {
    res.status(400).json({ error: 'Invalid scan ID' });
    return;
  }

  try {
    const canceled = await jobQueue.cancelJob(scanId);

    // Also update database status
    const { scanRepository } = await import('./db/scan-repository.js');
    await scanRepository.updateScanStatus(scanId, 'canceled', new Date());

    if (canceled) {
      res.json({ scanId, status: 'canceled', message: 'Scan canceled successfully' });
    } else {
      res.json({ scanId, status: 'canceled', message: 'Scan marked as canceled' });
    }
  } catch (error) {
    console.error('Error canceling scan:', error);
    res.status(500).json({ error: 'Failed to cancel scan' });
  }
});

app.get('/api/scan/:id', legacyApiSwitch, apiKeyAuth, async (req, res) => {
  const scanId = req.params.id;

  // Sanitize scanId to prevent path traversal
  if (!/^scan_[a-zA-Z0-9_-]+$/.test(scanId)) {
    res.status(400).json({ error: 'Invalid scan ID' });
    return;
  }

  const reportPath = join(config.outputDir, scanId, 'report.json');
  const baseUrl = `${req.protocol}://${req.get('host')}`;

  try {
    // Always try to read from report.json first (source of truth)
    if (existsSync(reportPath)) {
      const reportData = await readFile(reportPath, 'utf-8');
      const scanRun: ScanRun = JSON.parse(reportData);

      // Convert to unified API response
      const response = scanRunToApiResponse(scanRun, baseUrl);
      res.json(response);
      return;
    }

    // If report.json doesn't exist, check job queue for in-progress scans
    const job = jobQueue.getJob(scanId);

    if (!job) {
      res.status(404).json({ error: 'Scan not found' });
      return;
    }

    // For queued/running scans, return minimal status
    if (job.status === 'queued' || job.status === 'running') {
      const seedUrl = job.request.seedUrl || job.request.url || 'unknown';
      const response: any = {
        scanId: job.id,
        seedUrl,
        status: job.status,
        startedAt: job.startedAt,
        summary: {
          totalPages: 0,
          totalRules: 0,
          aFailures: 0,
          aaFailures: 0,
          needsReview: 0,
          byStatus: { pass: 0, fail: 0, needs_review: 0, na: 0 },
        },
        pages: [],
        findings: [],
      };

      // If we have partial results, include them
      if (job.scanRun) {
        response.summary.totalPages = job.scanRun.pages?.length || 0;
        if (job.scanRun.summary) {
          response.summary.aFailures = job.scanRun.summary.byLevel.A.fail;
          response.summary.aaFailures = job.scanRun.summary.byLevel.AA.fail;
          response.summary.needsReview = job.scanRun.summary.byStatus.needs_review;
          response.summary.byStatus = job.scanRun.summary.byStatus;
        }

        // Convert partial scanRun to response format
        const partialResponse = scanRunToApiResponse(job.scanRun, baseUrl);
        response.pages = partialResponse.pages;
        response.findings = partialResponse.findings;
      }

      res.json(response);
      return;
    }

    // If job is completed/failed but report.json doesn't exist, that's an error
    res.status(500).json({ error: 'Scan result not available - report.json not found' });
  } catch (error) {
    console.error('Error reading scan result:', error);
    res.status(500).json({ error: 'Failed to read scan result' });
  }
});

// Serve raw report.json (canonical format)
// This endpoint returns the exact ScanRun structure from report.json
app.get('/api/scan/:id/report', apiKeyAuth, async (req, res) => {
  const scanId = req.params.id;
  const reportPath = join(config.outputDir, scanId, 'report.json');

  // Sanitize scanId to prevent path traversal
  if (!/^scan_[a-zA-Z0-9_-]+$/.test(scanId)) {
    res.status(400).json({ error: 'Invalid scan ID' });
    return;
  }

  try {
    if (!existsSync(reportPath)) {
      res.status(404).json({ error: 'Report not found' });
      return;
    }

    const reportData = await readFile(reportPath, 'utf-8');
    res.json(JSON.parse(reportData));
  } catch (error) {
    console.error('Error reading report:', error);
    res.status(500).json({ error: 'Failed to read report' });
  }
});

// Serve screenshots and other artifacts
// Use a catch-all route pattern
// Support both API key (for external) and JWT (for dashboard)
app.get('/api/scan/:id/artifact/*', async (req, res, next) => {
  // Try JWT first (for dashboard), fallback to API key (for external)
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    // Use JWT auth middleware
    requireAuth(req as any, res, next);
  } else {
    // Use API key auth middleware
    apiKeyAuth(req, res, next);
  }
}, async (req, res) => {
  const scanId = req.params.id;
  // Use pathname only (req.url can include query string; some proxies alter req.url)
  const pathname = (typeof req.path === 'string' && req.path.length > 0 ? req.path : req.url.split('?')[0]) || '';
  const match = pathname.match(/\/artifact\/(.+)$/);
  const rawArtifactPath = match ? decodeURIComponent(match[1]) : '';

  // Sanitize scanId and artifactPath
  if (!/^scan_[a-zA-Z0-9_-]+$/.test(scanId)) {
    res.status(400).json({ error: 'Invalid scan ID' });
    return;
  }

  // Reject path traversal
  if (!rawArtifactPath || rawArtifactPath.includes('..')) {
    res.status(400).json({ error: 'Invalid artifact path' });
    return;
  }

  const normalizedRel = normalizeArtifactRelativePath(rawArtifactPath, scanId);
  if (!normalizedRel) {
    res.status(400).json({ error: 'Invalid artifact path' });
    return;
  }

  const resolved = resolveScanArtifactFile(config.outputDir, scanId, normalizedRel);
  if (!resolved) {
    // Fallback to durable PostgreSQL page screenshot storage when container disk artifacts are absent
    const pageShotMatch = normalizedRel.match(/^pages\/(\d+)\/screenshot\.png$/);
    if (pageShotMatch) {
      try {
        const { publicReportStorage } = await import('./services/public-report-storage.js');
        const durable = await publicReportStorage.retrievePageEvidenceScreenshot({
          scanId,
          pageNumber: parseInt(pageShotMatch[1], 10),
        });
        res.type('image/png');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(durable.buffer);
        return;
      } catch {
        // Fall through to 404 when screenshot was never captured or stored
      }
    }
    res.status(404).json({ error: 'Artifact not found' });
    return;
  }
  const resolvedPath = resolved.resolvedPath;

  try {

    // Determine content type
    if (resolvedPath.endsWith('.png')) {
      res.type('image/png');
    } else if (resolvedPath.endsWith('.html')) {
      res.type('text/html');
    } else if (resolvedPath.endsWith('.json')) {
      res.type('application/json');
    }

    // SECURITY: Add Cache-Control: no-store to prevent caching of artifacts
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    // Stream large files instead of loading into memory
    // For files > 5MB, use streaming to avoid memory issues
    const fileStats = statSync(resolvedPath);
    const fileSizeMB = fileStats.size / (1024 * 1024);

    if (fileSizeMB > 5) {
      // Stream large files
      const stream = createReadStream(resolvedPath);
      stream.on('error', (err) => {
        console.error('Error streaming artifact:', err);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to read artifact' });
        }
      });
      stream.pipe(res);
    } else {
      // For smaller files, read into memory (faster for small files)
      const fileData = await readFile(resolvedPath);
      res.send(fileData);
    }
  } catch (error) {
    console.error('Error reading artifact:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to read artifact' });
    }
  }
});

// Widget endpoints (read-only, no auth required for public widget)
// GET /api/widget/guidance?url=...&scanId=...&lang=en
app.get('/api/widget/guidance', async (req, res) => {
  try {
    const url = req.query.url as string;
    const scanId = req.query.scanId as string | undefined;
    const lang = (req.query.lang as string) || 'en';

    if (!url) {
      res.status(400).json({ error: 'url parameter is required' });
      return;
    }

    // Get guidance (URL resolution happens inside service)
    const guidance = await widgetService.getPageGuidance(url, scanId);

    if (!guidance) {
      res.status(404).json({ error: 'Page guidance not found. This page may not have been scanned yet.' });
      return;
    }

    // Translate if needed (simplified - in production, use proper i18n)
    if (lang === 'ar') {
      // Basic Arabic translations (simplified)
      guidance.summary = translateToArabic(guidance.summary);
      guidance.landmarks = guidance.landmarks.map((l) => ({
        ...l,
        label: l.label ? translateToArabic(l.label) : undefined,
        description: l.description ? translateToArabic(l.description) : undefined,
      }));
      guidance.formSteps = guidance.formSteps.map((step) => ({
        ...step,
        label: translateToArabic(step.label),
        description: step.description ? translateToArabic(step.description) : undefined,
        fields: step.fields.map((f) => ({
          ...f,
          label: f.label ? translateToArabic(f.label) : undefined,
          description: f.description ? translateToArabic(f.description) : undefined,
        })),
      }));
      guidance.keyActions = guidance.keyActions.map((action) => ({
        ...action,
        label: translateToArabic(action.label),
        description: action.description ? translateToArabic(action.description) : undefined,
      }));
    }

    res.json(guidance);
  } catch (error) {
    console.error('Error fetching page guidance:', error);
    res.status(500).json({ error: 'Failed to fetch page guidance' });
  }
});

// GET /api/widget/issues?url=...&scanId=...&lang=en
app.get('/api/widget/issues', async (req, res) => {
  try {
    const url = req.query.url as string;
    const scanId = req.query.scanId as string | undefined;
    const lang = (req.query.lang as string) || 'en';

    if (!url) {
      res.status(400).json({ error: 'url parameter is required' });
      return;
    }

    // Get issues (URL resolution happens inside service)
    const issues = await widgetService.getPageIssues(url, scanId);

    if (!issues) {
      res.status(404).json({ error: 'Page issues not found. This page may not have been scanned yet.' });
      return;
    }

    // Translate if needed
    if (lang === 'ar') {
      issues.issues = issues.issues.map((issue) => ({
        ...issue,
        title: translateToArabic(issue.title),
        description: translateToArabic(issue.description),
        userImpact: translateToArabic(issue.userImpact),
        howToFix: issue.howToFix ? translateToArabic(issue.howToFix) : undefined,
      }));
    }

    res.json(issues);
  } catch (error) {
    console.error('Error fetching page issues:', error);
    res.status(500).json({ error: 'Failed to fetch page issues' });
  }
});

// GET /api/widget/config?scanId=...&domain=...
app.get('/api/widget/config', async (req, res) => {
  try {
    const scanId = req.query.scanId as string | undefined;
    const domain = req.query.domain as string | undefined;

    // Feature flags (can be extended)
    const featureFlags = {
      textSize: true,
      lineSpacing: true,
      contrastMode: true,
      focusHighlight: true,
      readingMode: true,
      pageGuidance: true,
      knownIssues: true,
      semanticModel: true,
      translation: GeminiTranslator.isEnabled(),
    };

    const { getScannerSettings } = await import('./config/scanner-settings.js');
    const { geminiTtsProvider } = await import('./services/tts-provider.js');
    const scannerSettings = await getScannerSettings();

    const widgetConfig = {
      scanId,
      domain,
      language: (req.query.lang as string) || 'en',
      featureFlags,
      voiceConfig: {
        ttsProvider: scannerSettings.ttsProvider,
        geminiAvailable: geminiTtsProvider.isConfigured(),
      },
      apiUrl: `${req.protocol}://${req.get('host')}`,
    };

    res.json(widgetConfig);
  } catch (error) {
    console.error('Error fetching widget config:', error);
    res.status(500).json({ error: 'Failed to fetch widget config' });
  }
});

// Translation request schema
const translateSchema = z.object({
  text: z.string().min(1).max(10000), // Max 10k chars before truncation
  targetLang: z.enum(['ar', 'en']),
  sourceLang: z.enum(['ar', 'en']).optional(),
});

const widgetFeedbackSchema = z.object({
  url: z.string().url(),
  event: z.string().min(1).max(120),
  scanId: z.string().min(1).max(120).optional(),
  locale: z.enum(['en', 'ar']).optional(),
  severity: z.enum(['info', 'warn', 'error']).optional(),
  payload: z.record(z.unknown()).optional(),
});

// POST /api/widget/translate
// Body: { text: string, targetLang: "ar"|"en", sourceLang?: string }
app.post('/api/widget/translate', translationLimiter, async (req, res) => {
  try {
    // Check if AI translation is enabled
    if (!GeminiTranslator.isEnabled()) {
      res.status(501).json({ error: 'Translation is disabled. Set OPENAI_ENABLED=true and OPENAI_API_KEY to enable.' });
      return;
    }

    // Validate input with zod
    const validationResult = translateSchema.safeParse(req.body);
    if (!validationResult.success) {
      res.status(400).json({
        error: 'Invalid request body',
        details: validationResult.error.errors
      });
      return;
    }

    const { text, targetLang, sourceLang } = validationResult.data;

    // Truncate text to maxChars
    const maxChars = config.openai.maxChars;
    const truncatedText = text.length > maxChars ? text.substring(0, maxChars) : text;

    // Check cache
    const textHash = GeminiTranslator.hashText(truncatedText, targetLang);
    const cached = translationCache.get(textHash, targetLang);

    if (cached) {
      res.json({ translatedText: cached });
      return;
    }

    // Translate using OpenAI
    const translator = new GeminiTranslator();
    const translatedText = await translator.translate(truncatedText, targetLang, sourceLang);

    // Cache result
    translationCache.set(textHash, targetLang, translatedText);

    res.json({ translatedText });
  } catch (error) {
    console.error('Error translating text:', error);
    res.status(500).json({
      error: 'Failed to translate text',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// POST /api/voice/interpret
app.post('/api/voice/interpret', conversationalLimiter, requireAuth, async (req: any, res) => {
  const parsed = voiceIntentRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid voice interpretation request' });
    return;
  }
  const tenantId = String(req.user?.userId || '').trim();
  if (!tenantId) {
    res.status(401).json({ error: 'No token provided' });
    return;
  }
  res.json(await voiceIntentService.interpret(parsed.data, `user:${tenantId}`));
});

// POST /api/widget/converse
// Grounded conversational website intelligence with multi-tenant cost governance (Mission 05.1 & 05.3)
app.post('/api/widget/converse', conversationalLimiter, async (req, res) => {
  try {
    const { query, locale, context, entityCode: bodyEntityCode, bypassCache } = req.body || {};
    if (!query || typeof query !== 'string' || !query.trim()) {
      res.status(400).json({ error: 'Query string is required' });
      return;
    }

    // Resolve authoritative tenant identifier (entityCode) from body, query, or custom header
    const headerCode = req.headers['x-entity-code'] as string | undefined;
    const queryCode = req.query.entityCode as string | undefined;
    const requestedEntityCode = (bodyEntityCode || headerCode || queryCode || '').trim();

    // Mission 05.3: Enforce authoritative tenant domain verification
    const validation = await resolveAndValidateTenant({
      entityCode: requestedEntityCode,
      origin: req.headers.origin || (req.headers.referer as string | undefined),
      referer: req.headers.referer as string | undefined,
      pageUrl: context?.pageUrl,
    });

    if (!validation.valid) {
      res.status(validation.statusCode || 403).json({
        error: validation.error || 'Tenant domain authorization failed',
      });
      return;
    }

    const response = await conversationalService.converse({
      query: query.trim(),
      locale: locale === 'ar' ? 'ar' : 'en',
      context: context || {},
      entityCode: validation.entityCode,
      bypassCache: Boolean(bypassCache),
    });

    res.json(response);
  } catch (error: any) {
    console.error('Error in /api/widget/converse:', error);
    res.status(500).json({
      error: 'Conversational service failed',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

const widgetTelemetrySchema = z.object({
  eventType: z.string().min(1).max(64),
  pageUrl: z.string().min(1).max(2048),
  sessionId: z.string().min(1).max(128).optional(),
  entityCode: z.string().min(1).max(64).optional(),
  metadata: z.record(z.unknown()).optional(),
});

const ALLOWED_TELEMETRY_EVENTS = new Set([
  'session_start',
  'widget_open',
  'page_view',
  'voice_enabled',
]);

function isAllowedTelemetryEvent(type: string): boolean {
  if (ALLOWED_TELEMETRY_EVENTS.has(type)) return true;
  if (type.startsWith('command_')) return true;
  return false;
}

// POST /api/widget/telemetry
// Privacy-safe widget analytics event ingestion (Mission 05.3)
app.post('/api/widget/telemetry', telemetryLimiter, async (req, res) => {
  try {
    const parseResult = widgetTelemetrySchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Invalid telemetry payload', details: parseResult.error.errors });
      return;
    }

    const { eventType, pageUrl, sessionId, entityCode: bodyEntityCode, metadata } = parseResult.data;

    if (!isAllowedTelemetryEvent(eventType)) {
      res.status(400).json({ error: `Disallowed telemetry eventType: ${eventType}` });
      return;
    }

    // Resolve tenant & domain
    const headerCode = req.headers['x-entity-code'] as string | undefined;
    const queryCode = req.query.entityCode as string | undefined;
    const entityCode = (bodyEntityCode || headerCode || queryCode || '').trim();

    const validation = await resolveAndValidateTenant({
      entityCode,
      origin: req.headers.origin || (req.headers.referer as string | undefined),
      referer: req.headers.referer as string | undefined,
      pageUrl,
    });

    if (!validation.valid) {
      res.status(validation.statusCode || 403).json({
        error: validation.error || 'Tenant domain authorization failed',
      });
      return;
    }

    // Clean pageUrl: Strip query strings and hash fragments for strict privacy
    const cleanUrl = pageUrl.split('?')[0].split('#')[0];

    // Sanitize metadata: No passwords, OTPs, form inputs, or raw prompts
    const sanitizedMeta: Record<string, unknown> = {};
    if (metadata && typeof metadata === 'object') {
      for (const [key, val] of Object.entries(metadata)) {
        if (/pass|secret|token|auth|key|credit|cvv|otp|pin|transcript|userinput|formdata/i.test(key)) {
          continue; // Strip sensitive keys
        }
        if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
          sanitizedMeta[key] = val;
        }
      }
    }
    if (sessionId) {
      sanitizedMeta.sessionId = sessionId;
    }

    const prisma = await getPrismaClient();
    if (prisma && validation.siteId) {
      // 1. Insert WidgetEvent
      await prisma.widgetEvent.create({
        data: {
          siteId: validation.siteId,
          eventType,
          pageUrl: cleanUrl,
          metadata: Object.keys(sanitizedMeta).length > 0 ? (sanitizedMeta as any) : undefined,
          createdAt: new Date(),
        },
      });

      // 2. Safe daily aggregate update for staging
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);

      const isSession = eventType === 'session_start' ? 1 : 0;
      const isWidgetOpen = eventType === 'widget_open' ? 1 : 0;
      const isVoiceEnabled = eventType === 'voice_enabled' ? 1 : 0;
      const isCommand = eventType.startsWith('command_') ? 1 : 0;

      await prisma.widgetDailyAggregate.upsert({
        where: {
          siteId_date: {
            siteId: validation.siteId,
            date: today,
          },
        },
        create: {
          siteId: validation.siteId,
          date: today,
          uniqueSessions: isSession,
          widgetOpens: isWidgetOpen,
          voiceEnabled: isVoiceEnabled,
          commandUsed: isCommand,
        },
        update: {
          uniqueSessions: isSession ? { increment: 1 } : undefined,
          widgetOpens: isWidgetOpen ? { increment: 1 } : undefined,
          voiceEnabled: isVoiceEnabled ? { increment: 1 } : undefined,
          commandUsed: isCommand ? { increment: 1 } : undefined,
        },
      });
    }

    res.status(202).json({ accepted: true, eventType, tenantId: validation.entityCode });
  } catch (error: any) {
    console.error('Error in /api/widget/telemetry:', error);
    res.status(500).json({
      error: 'Telemetry ingestion failed',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// POST /api/widget/feedback
// Lightweight, unauthenticated widget telemetry for failure/correction signals.
app.post('/api/widget/feedback', async (req, res) => {
  try {
    if (!config.feedback.enabled) {
      res.status(202).json({ accepted: false, reason: 'feedback_disabled' });
      return;
    }

    const parsed = widgetFeedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid feedback payload', details: parsed.error.errors });
      return;
    }

    await appendWidgetFeedbackEvent(config.outputDir, config.feedback.dir, {
      at: new Date().toISOString(),
      url: parsed.data.url,
      event: parsed.data.event,
      scanId: parsed.data.scanId,
      locale: parsed.data.locale,
      severity: parsed.data.severity || 'info',
      payload: parsed.data.payload,
      userAgent: req.get('user-agent') || undefined,
      ip: req.ip || undefined,
    });

    res.status(202).json({ accepted: true });
  } catch (error) {
    console.error('[WIDGET-FEEDBACK] Failed to append feedback:', error);
    res.status(500).json({ error: 'Failed to store feedback' });
  }
});

// GET /api/widget/feedback?scanId=...&limit=100
// Auth-protected retrieval for operations/debug.
app.get('/api/widget/feedback', requireAuth, async (req, res) => {
  try {
    const limitRaw = Number(req.query.limit || 100);
    const limit = Math.max(1, Math.min(Number.isFinite(limitRaw) ? limitRaw : 100, 1000));
    const scanId = typeof req.query.scanId === 'string' ? req.query.scanId : '';

    const feedbackFile = join(resolve(config.outputDir), config.feedback.dir, 'widget-feedback.jsonl');
    if (!existsSync(feedbackFile)) {
      res.json({ total: 0, items: [] });
      return;
    }

    const raw = await readFile(feedbackFile, 'utf-8');
    const rows = raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .filter((row): row is Record<string, unknown> => row !== null);

    const filtered = scanId
      ? rows.filter((row) => String(row.scanId || '') === scanId)
      : rows;

    const items = filtered.slice(-limit).reverse();
    res.json({ total: filtered.length, items });
  } catch (error) {
    console.error('[WIDGET-FEEDBACK] Failed to query feedback:', error);
    res.status(500).json({ error: 'Failed to read feedback' });
  }
});

// GET /api/widget/icon - Serve widget icon from server
app.get('/api/widget/icon', async (req, res) => {
  try {
    // Try to find icon in multiple locations
    const iconPaths = [
      join(process.cwd(), 'apps', 'widget', 'dist', 'RaawixIcon.png'),
      join(process.cwd(), 'apps', 'widget', 'public', 'RaawixIcon.png'),
      join(process.cwd(), 'apps', 'widget', 'RaawixIcon.png'),
      join(process.cwd(), 'RaawixIcon.png'),
    ];

    let iconPath: string | null = null;
    for (const path of iconPaths) {
      if (existsSync(path)) {
        iconPath = path;
        break;
      }
    }

    if (!iconPath) {
      res.status(404).json({ error: 'Widget icon not found' });
      return;
    }

    // Set appropriate headers
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // Cache for 1 year
    res.setHeader('Access-Control-Allow-Origin', '*'); // Allow CORS for widget

    // Stream the file
    const fileStream = createReadStream(iconPath);
    fileStream.pipe(res);
  } catch (error) {
    console.error('Error serving widget icon:', error);
    res.status(500).json({ error: 'Failed to serve widget icon' });
  }
});

// GET /api/widget/page-package?url=...&entityCode=... (or siteId/domain for legacy)
app.get('/api/widget/page-package', async (req, res) => {
  try {
    const url = req.query.url as string;
    const entityCode = req.query.entityCode as string | undefined;
    const siteId = req.query.siteId as string | undefined; // Legacy support
    const domain = req.query.domain as string | undefined; // Legacy support

    if (!url) {
      res.status(400).json({ error: 'url parameter is required' });
      return;
    }

    // Import services
    const { assistiveMapRepository } = await import('./db/assistive-map-repository.js');
    const { computeCanonicalUrl, getHostname, stripLanguageParams } = await import('./crawler/url-utils.js');
    const { getPrismaClient } = await import('./db/client.js');
    const { resolveLatestScanPageVersion, resolveProvenPageFingerprint } = await import('./api/widget-package-resolver.js');
    const prisma = await getPrismaClient();

    let requestDomain: string;
    let property: any = null;
    let entity: any = null;
    let latestScan: any = null;

    // NEW: Resolve by entityCode
    if (entityCode && prisma) {
      // Find entity by code (case-insensitive and trimmed)
      entity = await prisma.entity.findFirst({
        where: {
          code: {
            equals: entityCode.trim(),
            mode: 'insensitive',
          },
        },
        include: {
          properties: true,
        },
      });

      if (!entity) {
        res.status(404).json({ error: 'Entity not found for code: ' + entityCode });
        return;
      }

      // Resolve property by matching request domain to Property.domain
      requestDomain = getHostname(url);
      property = entity.properties.find((p: any) =>
        p.domain === requestDomain ||
        url.includes(p.domain) ||
        requestDomain.includes(p.domain)
      );

      if (!property) {
        res.status(404).json({
          error: 'Property not found for domain: ' + requestDomain,
          hint: 'Ensure the scanned domain matches a Property.domain for this entity'
        });
        return;
      }

      // Get latest completed ENTITY_PROPERTY scan for this exact property & entity (never ON_THE_FLY or hostname-only)
      latestScan = await prisma.scan.findFirst({
        where: {
          propertyId: property.id,
          entityId: entity.id,
          scanContext: 'ENTITY_PROPERTY',
          status: 'completed',
        },
        orderBy: { completedAt: 'desc' },
        select: {
          scanId: true,
          completedAt: true,
          summaryJson: true,
        },
      });
    } else {
      // Legacy: Use domain or siteId
      requestDomain = domain || getHostname(url);
    }

    const canonicalUrl = computeCanonicalUrl(url);
    const langAgnosticUrl = stripLanguageParams(canonicalUrl);

    // Find page version (prefer scan-based lookup if we have property + latestScan)
    let pageVersionMatch: any = null;
    if (latestScan && property && prisma) {
      pageVersionMatch = await resolveLatestScanPageVersion({
        prisma,
        latestScanId: latestScan.scanId,
        propertyId: property.id,
        requestDomain,
        requestUrl: url,
        canonicalUrl,
        langAgnosticUrl,
      });
    } else if (!entityCode) {
      // Legacy URL-based lookup ONLY when not using entityCode
      pageVersionMatch = await assistiveMapRepository.findPageVersionByUrl(
        requestDomain,
        url,
        canonicalUrl
      );
    }

    if (!pageVersionMatch && !entityCode && !latestScan) {
      res.status(404).json({
        error: 'Page package not found. This page may not have been scanned yet.',
        entityCode: entityCode || null,
        propertyDomain: property?.domain || null,
      });
      return;
    }

    // Get assistive map only when PageVersion provenance is established
    const assistiveMapData = pageVersionMatch
      ? await assistiveMapRepository.getAssistiveMap(pageVersionMatch.pageVersionId)
      : null;

    // Get guidance (use latestScan.scanId if available)
    const scanIdForGuidance = latestScan?.scanId || undefined;
    const guidance = await widgetService.getPageGuidance(url, scanIdForGuidance);

    // Get semantic model (if available)
    const semanticModel = await widgetService.getPageSemanticModel(url, scanIdForGuidance);

    // Get issues summary
    const issues = await widgetService.getPageIssues(url, scanIdForGuidance);
    const issuesSummary = issues ? {
      total: issues.issues.length,
      critical: issues.issues.filter(i => i.severity === 'critical').length,
      important: issues.issues.filter(i => i.severity === 'important').length,
    } : { total: 0, critical: 0, important: 0 };

    // Get page version details
    let pageVersion: any = null;
    if (prisma && pageVersionMatch) {
      pageVersion = await prisma.pageVersion.findUnique({
        where: { id: pageVersionMatch.pageVersionId },
        include: { site: true },
      });
    }

    const resolvedFingerprint = pageVersionMatch
      ? resolveProvenPageFingerprint({
          guidanceFingerprint: guidance?.pageFingerprint || null,
          matchedScanPage: pageVersionMatch?.matchedScanPage || null,
          matchedPageVersionUrl: pageVersionMatch?.matchedUrl || null,
        })
      : null;

    const { getScannerSettings } = await import('./config/scanner-settings.js');
    const { geminiTtsProvider } = await import('./services/tts-provider.js');
    const scannerSettings = await getScannerSettings();

    // Build response (when provenance is unverified, return unavailable map state rather than historical data)
    const response: any = {
      siteId: pageVersion?.siteId || null,
      entityId: entity?.id || null,
      entityCode: entity?.code || null,
      propertyId: property?.id || null,
      propertyDomain: property?.domain || null,
      url,
      matchedUrl: pageVersionMatch?.matchedUrl || canonicalUrl,
      matchConfidence: pageVersionMatch?.matchConfidence || 'low',
      generatedAt: pageVersion?.generatedAt || null,
      fingerprint: resolvedFingerprint,
      assistiveMap: assistiveMapData?.map || null,
      confidenceSummary: assistiveMapData?.confidenceSummary || null,
      semanticModel: semanticModel || null,
      guidance: guidance ? {
        summary: guidance.summary,
        landmarks: guidance.landmarks,
        formSteps: guidance.formSteps,
        keyActions: guidance.keyActions,
      } : null,
      issuesSummary,
      voiceConfig: {
        ttsProvider: scannerSettings.ttsProvider,
        geminiAvailable: geminiTtsProvider.isConfigured(),
      },
      scanTimestamp: latestScan?.completedAt?.toISOString() || guidance?.scanTimestamp || null,
    };

    res.json(response);
  } catch (error) {
    console.error('Error fetching page package:', error);
    res.status(500).json({ error: 'Failed to fetch page package' });
  }
});

// POST /api/widget/tts - Server-side Gemini TTS synthesis for the widget (when GEMINI is active)
const widgetTtsSchema = z.object({
  text: z.string().min(1).max(2000),
  locale: z.enum(['en', 'ar']).default('en'),
});

app.post('/api/widget/tts', conversationalLimiter, async (req, res) => {
  try {
    const parsed = widgetTtsSchema.parse(req.body);
    const { getScannerSettings } = await import('./config/scanner-settings.js');
    const { geminiTtsProvider, TtsProviderError } = await import('./services/tts-provider.js');

    const settings = await getScannerSettings();
    if (settings.ttsProvider !== 'GEMINI') {
      return res.status(409).json({
        error: 'Gemini TTS is not the active voice provider.',
        fallback: 'CURRENT',
      });
    }

    try {
      const result = await geminiTtsProvider.synthesize({
        text: parsed.text,
        locale: parsed.locale,
      });
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Content-Length', result.audioBuffer.length.toString());
      res.setHeader('Cache-Control', 'no-store');
      return res.send(result.audioBuffer);
    } catch (err) {
      if (err instanceof TtsProviderError) {
        return res.status(err.statusCode).json({ error: err.message, fallback: 'CURRENT' });
      }
      throw err;
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid TTS request', details: error.errors });
    }
    return res.status(503).json({ error: 'TTS service unavailable', fallback: 'CURRENT' });
  }
});

// GET /api/widget/semantic?url=...&scanId=...
app.get('/api/widget/semantic', async (req, res) => {
  try {
    const url = req.query.url as string;
    const scanId = req.query.scanId as string | undefined;

    if (!url) {
      res.status(400).json({ error: 'url parameter is required' });
      return;
    }

    const semanticModel = await widgetService.getPageSemanticModel(url, scanId);
    if (!semanticModel) {
      res.status(404).json({ error: 'Semantic model not found for this page.' });
      return;
    }

    res.json(semanticModel);
  } catch (error) {
    console.error('Error fetching semantic model:', error);
    res.status(500).json({ error: 'Failed to fetch semantic model' });
  }
});

// GET /api/semantic-page?url=...&scanId=...
// Semantic-first endpoint for widget/agent consumers.
app.get('/api/semantic-page', async (req, res) => {
  try {
    const url = req.query.url as string;
    const scanId = req.query.scanId as string | undefined;

    if (!url) {
      res.status(400).json({ error: 'url parameter is required' });
      return;
    }

    const semanticModel = await widgetService.getPageSemanticModel(url, scanId);
    if (!semanticModel) {
      res.status(404).json({ error: 'Semantic model not found for this page.' });
      return;
    }

    const sourceMix = (semanticModel as any).sourceMix || { dom: 0, vision: 0, ai: 0 };
    const confidence = (semanticModel as any).confidence ?? 'low';

    res.json({
      semantic: semanticModel,
      actions: Array.isArray((semanticModel as any).actions) ? (semanticModel as any).actions : [],
      confidence,
      sourceMix,
    });
  } catch (error) {
    console.error('Error fetching semantic page:', error);
    res.status(500).json({ error: 'Failed to fetch semantic page' });
  }
});

// Simple translation helper (simplified - in production, use proper i18n library)
function translateToArabic(text: string): string {
  // This is a placeholder - in production, use a proper translation service
  // For MVP, return English text with note that translation is needed
  return text; // TODO: Implement proper Arabic translation
}

// Error handling
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err && err.message && (err.message.includes('CORS') || err.message.includes('Not allowed by CORS'))) {
    res.status(403).json({ error: 'Forbidden by CORS policy', message: err.message });
    return;
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Start server
const server = app.listen(config.port, () => {
  console.log(`Scanner API server running on port ${config.port}`);
  console.log(`Report UI origin: ${config.reportUiOrigin}`);
  console.log(`Max concurrent scans: ${config.maxConcurrentScans}`);
  console.log(`Scan retention: ${config.retention.enabled ? `${config.retention.days} days` : 'disabled'}`);
  console.log(`Database: ${config.database.enabled ? 'enabled' : 'disabled'}`);

  void import('./services/discovery-lifecycle.js').then(({ startDiscoveryReconciliation }) => {
    startDiscoveryReconciliation();
  }).catch((error) => {
    console.error('Error starting discovery reconciliation:', error);
  });

  // Run initial retention cleanup on startup
  if (config.retention.enabled) {
    retentionManager.cleanupOldScans().catch((error) => {
      console.error('Initial retention cleanup failed:', error);
    });
  }
 });

// Graceful shutdown
let isShuttingDown = false;

const shutdown = async (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);

  try {
    await import('./services/discovery-lifecycle.js').then(({ stopDiscoveryReconciliation }) => {
      stopDiscoveryReconciliation();
    });
    // Stop accepting new HTTP requests
    await new Promise<void>((resolve) => {
      server.close((err) => {
        if (err) console.error('Error closing HTTP server:', err);
        else console.log('HTTP server closed');
        resolve();
      });
    });

    // Close worker
    console.log('Closing BullMQ worker...');
    await worker.close();

    // Close queue connections
    const { shutdownQueue } = await import('./queue/scan-queue.js');
    await shutdownQueue();
    console.log('BullMQ queue connections closed');

    // Close Redis connection
    const { redisConnection } = await import('./queue/redis-connection.js');
    redisConnection.quit();
    console.log('Redis connection closed');

    // Close shared PDF Chromium browser if running
    const { pdfBrowserManager } = await import('./services/pdf-browser-manager.js');
    await pdfBrowserManager.close().catch(() => undefined);

    // Close Prisma
    console.log('Closing Prisma connection...');
    await disconnectPrisma();

    console.log('Graceful shutdown completed successfully.');
    process.exit(0);
  } catch (error) {
    console.error('Error during graceful shutdown:', error);
    process.exit(1);
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
