import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { PrismaClient, ScanContext } from '@prisma/client';
import {
  getWCAGRuleTitle,
  getLocalizedFindingMessage,
  type UnifiedScanReport,
} from '@raawi-x/core';
import { config } from '../config.js';
import { buildUnifiedScanReport, type UnifiedReportSourceScan } from './unified-report-builder.js';
import { loadAuthScanContext } from '../utils/auth-scan-context.js';
import { loadAnalysisAgentPageSummaries } from '../utils/analysis-agent-summary.js';
import { resolveScanArtifactFile } from '../utils/artifact-path.js';
import { validateEvidenceImageBuffer } from '../utils/image-evidence-validator.js';
import { publicReportStorage } from './public-report-storage.js';

export class EvidenceViewerError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'EvidenceViewerError';
  }
}

export interface AuthorizedEvidenceContext {
  scanId: string;
  reportProfile: 'executive' | 'technical';
  accessMode: 'token' | 'public_token' | 'dashboard_jwt';
  publicRequestId: string | null;
  accessRecordId?: string | null;
}

export function getDefaultEvidenceRetentionDays(): number {
  const envVal = process.env.REPORT_EVIDENCE_RETENTION_DAYS;
  if (envVal !== undefined && envVal.trim() !== '') {
    const parsed = parseInt(envVal, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      return parsed;
    }
  }
  return config.reportEvidence?.retentionDays ?? 180;
}

export function hashEvidenceToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function issueReportEvidenceToken(
  prisma: PrismaClient,
  params: {
    scanId: string;
    scanContext: ScanContext;
    entityId?: string | null;
    propertyId?: string | null;
    publicRequestId?: string | null;
    reportProfile: 'executive' | 'technical';
    expiresAt?: Date;
    createdByUserId?: string | null;
  }
): Promise<{ token: string; expiresAt: Date }> {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = hashEvidenceToken(rawToken);
  const retentionDays = getDefaultEvidenceRetentionDays();
  const expiresAt =
    params.expiresAt ??
    new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);

  await prisma.reportEvidenceAccess.create({
    data: {
      tokenHash,
      scanId: params.scanId,
      scanContext: params.scanContext,
      entityId: params.entityId ?? null,
      propertyId: params.propertyId ?? null,
      publicRequestId: params.publicRequestId ?? null,
      reportProfile: params.reportProfile,
      expiresAt,
      createdByUserId: params.createdByUserId ?? null,
    },
  });

  return { token: rawToken, expiresAt };
}

export async function revokeScanEvidenceAccess(
  prisma: PrismaClient,
  scanId: string
): Promise<{ revokedTokens: number }> {
  const now = new Date();
  const res = await prisma.reportEvidenceAccess.updateMany({
    where: {
      scanId,
      revokedAt: null,
    },
    data: {
      revokedAt: now,
    },
  });

  await prisma.publicAssessmentRequest.updateMany({
    where: { scanId },
    data: {
      downloadTokenHash: null,
      downloadTokenExpiresAt: new Date(0),
    },
  });

  return { revokedTokens: res.count };
}

export async function resolveEvidenceAuthorization(
  prisma: PrismaClient,
  params: {
    token?: string;
    scanId?: string;
    jwtUser?: { userId: string; email: string; role: string } | null;
  }
): Promise<AuthorizedEvidenceContext> {
  const rawToken = typeof params.token === 'string' ? params.token.trim() : '';

  if (rawToken) {
    if (!/^[a-fA-F0-9]{32,128}$/.test(rawToken)) {
      throw new EvidenceViewerError(400, 'Invalid evidence access token.');
    }

    const tokenHash = hashEvidenceToken(rawToken);
    const now = new Date();

    const access = await prisma.reportEvidenceAccess.findUnique({
      where: { tokenHash },
      include: {
        scan: {
          select: {
            scanId: true,
            scanContext: true,
            entityId: true,
            propertyId: true,
            publicAssessmentRequest: {
              select: {
                id: true,
                downloadTokenHash: true,
                downloadTokenExpiresAt: true,
              },
            },
          },
        },
      },
    });

    if (access) {
      if (access.revokedAt) {
        throw new EvidenceViewerError(403, 'Evidence access has been revoked.');
      }
      if (access.expiresAt <= now) {
        throw new EvidenceViewerError(403, 'Evidence access link has expired.');
      }
      if (params.scanId && params.scanId !== access.scanId) {
        throw new EvidenceViewerError(403, 'Forbidden: evidence token does not match requested scan.');
      }
      const scan = access.scan;
      if (!scan) {
        throw new EvidenceViewerError(404, 'Scan not found.');
      }
      if (scan.scanContext !== access.scanContext) {
        throw new EvidenceViewerError(403, 'Forbidden: scan context mismatch.');
      }
      if (
        access.scanContext === 'ENTITY_PROPERTY' &&
        (scan.entityId !== access.entityId || scan.propertyId !== access.propertyId)
      ) {
        throw new EvidenceViewerError(403, 'Forbidden: entity/property ownership mismatch.');
      }
      if (access.publicRequestId) {
        const pub = scan.publicAssessmentRequest;
        if (
          !pub ||
          pub.id !== access.publicRequestId ||
          !pub.downloadTokenHash ||
          (pub.downloadTokenExpiresAt && pub.downloadTokenExpiresAt <= now)
        ) {
          throw new EvidenceViewerError(403, 'Public assessment evidence access has expired or been revoked.');
        }
      }

      return {
        scanId: access.scanId,
        reportProfile: access.reportProfile === 'executive' ? 'executive' : 'technical',
        accessMode: 'token',
        publicRequestId: access.publicRequestId ?? null,
        accessRecordId: access.id,
      };
    }

    // Backward-compatible lookup against PublicAssessmentRequest.downloadTokenHash
    const publicReq = await prisma.publicAssessmentRequest.findUnique({
      where: { downloadTokenHash: tokenHash },
      select: {
        id: true,
        scanId: true,
        downloadTokenExpiresAt: true,
      },
    });

    if (!publicReq || !publicReq.downloadTokenExpiresAt || publicReq.downloadTokenExpiresAt <= now) {
      throw new EvidenceViewerError(403, 'Evidence access link is invalid, expired, or revoked.');
    }
    if (!publicReq.scanId) {
      throw new EvidenceViewerError(404, 'Evidence is not available for this assessment.');
    }
    if (params.scanId && params.scanId !== publicReq.scanId) {
      throw new EvidenceViewerError(403, 'Forbidden: evidence token does not match requested scan.');
    }

    return {
      scanId: publicReq.scanId,
      reportProfile: 'executive',
      accessMode: 'public_token',
      publicRequestId: publicReq.id,
    };
  }

  // Dashboard JWT session path
  if (params.jwtUser) {
    const requestedScanId = typeof params.scanId === 'string' ? params.scanId.trim() : '';
    if (!requestedScanId || !/^scan_[a-zA-Z0-9_-]+$/.test(requestedScanId)) {
      throw new EvidenceViewerError(400, 'Valid scanId is required.');
    }

    const scan = await prisma.scan.findUnique({
      where: { scanId: requestedScanId },
      select: {
        scanId: true,
        publicAssessmentRequest: { select: { id: true } },
      },
    });
    if (!scan) {
      throw new EvidenceViewerError(404, 'Scan not found.');
    }

    return {
      scanId: scan.scanId,
      reportProfile: 'technical',
      accessMode: 'dashboard_jwt',
      publicRequestId: scan.publicAssessmentRequest?.id ?? null,
    };
  }

  throw new EvidenceViewerError(401, 'Authentication or valid evidence token is required.');
}

export async function getEvidenceViewerPayload(
  prisma: PrismaClient,
  params: {
    auth: AuthorizedEvidenceContext;
    occ?: string;
    pageNumber?: number;
    rawToken?: string;
  }
) {
  const { auth, occ, pageNumber, rawToken } = params;
  const scan = await prisma.scan.findUnique({
    where: { scanId: auth.scanId },
    include: {
      entity: {
        select: {
          code: true,
          nameEn: true,
          nameAr: true,
          type: true,
        },
      },
      property: {
        select: {
          domain: true,
          displayNameEn: true,
          displayNameAr: true,
        },
      },
      pages: {
        include: {
          findings: {
            orderBy: [{ level: 'asc' }, { status: 'asc' }, { wcagId: 'asc' }],
          },
          visionFindings: {
            orderBy: [{ createdAt: 'asc' }],
          },
          agentFindings: {
            orderBy: [{ createdAt: 'asc' }],
          },
        },
        orderBy: { pageNumber: 'asc' },
      },
    },
  });

  if (!scan) {
    throw new EvidenceViewerError(404, 'Scan not found.');
  }

  const scanOutputDir = join(resolve(config.outputDir), auth.scanId);
  const authCtx = await loadAuthScanContext(scanOutputDir).catch(() => null);
  const agentPageSummaries = await loadAnalysisAgentPageSummaries(
    (scan.pages as Array<{ pageNumber: number; url: string; agentPath?: string | null; agentFindings?: unknown[] }>).map((p) => ({
      pageNumber: p.pageNumber,
      pageUrl: p.url,
      agentPath: p.agentPath,
      findingsCount: p.agentFindings?.length ?? 0,
    }))
  ).catch(() => []);

  const unifiedReport: UnifiedScanReport = buildUnifiedScanReport(
    scan as unknown as UnifiedReportSourceScan,
    { authContext: authCtx, agentPageSummaries }
  );

  const actionableOccurrences = unifiedReport.occurrences.filter(
    (o) => o.status !== 'pass' && o.status !== 'na'
  );
  const pool = actionableOccurrences.length > 0 ? actionableOccurrences : unifiedReport.occurrences;

  let targetIdx = 0;
  if (occ) {
    targetIdx = pool.findIndex((o) => o.occurrenceId === occ);
    if (targetIdx === -1) {
      throw new EvidenceViewerError(404, 'Requested finding occurrence was not found in this scan.');
    }
  } else if (pageNumber && pageNumber > 0) {
    const idxByPage = pool.findIndex((o) => o.pageNumber === pageNumber);
    targetIdx = idxByPage >= 0 ? idxByPage : 0;
  }

  const target = pool[targetIdx];
  if (!target) {
    throw new EvidenceViewerError(404, 'No finding occurrences are available for this scan.');
  }

  const primaryEvidenceId = target.evidenceIds?.[0] ?? null;
  const ev =
    unifiedReport.visualEvidence.find((v) => v.occurrenceId === target.occurrenceId) ||
    (primaryEvidenceId
      ? unifiedReport.visualEvidence.find((v) => v.evidenceId === primaryEvidenceId)
      : undefined) ||
    unifiedReport.visualEvidence.find((v) => v.pageNumber === target.pageNumber);

  // Verify real screenshot availability (disk or durable PostgreSQL) without fabricating
  let screenshotActuallyAvailable = false;
  if (ev?.available || target.pageNumber > 0) {
    const relPath = ev?.screenshotPath || `pages/${target.pageNumber}/screenshot.png`;
    const resolved = resolveScanArtifactFile(config.outputDir, auth.scanId, relPath);
    if (resolved) {
      screenshotActuallyAvailable = true;
    } else {
      try {
        await publicReportStorage.retrievePageEvidenceScreenshot({
          scanId: auth.scanId,
          pageNumber: target.pageNumber,
          requestId: auth.publicRequestId,
        });
        screenshotActuallyAvailable = true;
      } catch {
        screenshotActuallyAvailable = false;
      }
    }
  }

  const screenshotQuery = rawToken
    ? `token=${encodeURIComponent(rawToken)}&page=${target.pageNumber}`
    : `scanId=${encodeURIComponent(auth.scanId)}&page=${target.pageNumber}`;

  const rawMsg = target.diagnostic || '';
  const wcagTitleEn = target.wcagId ? getWCAGRuleTitle(target.wcagId, 'en') : null;
  const wcagTitleAr = target.wcagId ? getWCAGRuleTitle(target.wcagId, 'ar') : null;
  const prevOcc = targetIdx > 0 ? pool[targetIdx - 1].occurrenceId : null;
  const nextOcc = targetIdx < pool.length - 1 ? pool[targetIdx + 1].occurrenceId : null;

  return {
    scan: {
      scanId: unifiedReport.scanId,
      seedUrl: unifiedReport.seedUrl,
      hostname: unifiedReport.hostname,
      scanContext: scan.scanContext,
      scanOrigin: scan.scanOrigin,
      completedAt: unifiedReport.completedAt,
      reportProfile: auth.reportProfile,
      accessMode: auth.accessMode,
      entityNameEn: unifiedReport.entity?.nameEn ?? null,
      entityNameAr: unifiedReport.entity?.nameAr ?? null,
      propertyDomain: unifiedReport.property?.domain ?? null,
    },
    occurrence: {
      occurrenceId: target.occurrenceId,
      findingCode: target.findingCode,
      source: ev?.source || 'dom',
      wcagId: target.wcagId ?? null,
      ruleId: target.ruleId,
      level: target.level ?? null,
      status: target.status,
      severity: target.severity,
      confidence: (target as { confidence?: string }).confidence ?? 'high',
      pageNumber: target.pageNumber,
      pageUrl: target.pageUrl,
      selector: target.selector ?? null,
      titleEn: wcagTitleEn || target.ruleId,
      titleAr: wcagTitleAr || target.ruleId,
      descriptionEn: getLocalizedFindingMessage(rawMsg, 'en'),
      descriptionAr: getLocalizedFindingMessage(rawMsg, 'ar'),
      remediationEn: target.recommendedAction || 'Review and remediate according to WCAG 2.2.',
      remediationAr: target.recommendedAction || 'يرجى المراجعة والمعالجة وفقاً لمعيار WCAG 2.2.',
      boundingBox: target.boundingBox ?? ev?.bbox ?? null,
      technicalEvidence: target.technicalEvidence ?? null,
    },
    visualEvidence: {
      evidenceId: ev?.evidenceId ?? primaryEvidenceId ?? null,
      available: screenshotActuallyAvailable,
      unavailableReason: screenshotActuallyAvailable
        ? null
        : ev?.unavailableReason || 'Screenshot was not captured or is unavailable for this page.',
      screenshotUrl: screenshotActuallyAvailable
        ? `/api/evidence/screenshot?${screenshotQuery}`
        : null,
      bbox: target.boundingBox ?? ev?.bbox ?? null,
    },
    navigation: {
      index: targetIdx + 1,
      total: pool.length,
      prevOccurrenceId: prevOcc,
      nextOccurrenceId: nextOcc,
      occurrences: pool.map((o) => ({
        occurrenceId: o.occurrenceId,
        pageNumber: o.pageNumber,
        severity: o.severity,
        wcagId: o.wcagId ?? o.ruleId,
      })),
    },
  };
}

export async function getEvidenceScreenshotBuffer(
  params: {
    auth: AuthorizedEvidenceContext;
    pageNumber: number;
  }
): Promise<{ buffer: Buffer; contentType: string }> {
  const { auth, pageNumber } = params;
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 10000) {
    throw new EvidenceViewerError(400, 'Invalid page number.');
  }

  const relPath = `pages/${pageNumber}/screenshot.png`;
  let buf: Buffer | null = null;

  const resolved = resolveScanArtifactFile(config.outputDir, auth.scanId, relPath);
  if (resolved) {
    try {
      buf = await readFile(resolved.resolvedPath);
    } catch {
      buf = null;
    }
  }

  if (!buf) {
    try {
      const durable = await publicReportStorage.retrievePageEvidenceScreenshot({
        scanId: auth.scanId,
        pageNumber,
        requestId: auth.publicRequestId,
      });
      buf = durable.buffer;
    } catch {
      buf = null;
    }
  }

  if (!buf) {
    throw new EvidenceViewerError(404, 'Screenshot is unavailable for this page.');
  }

  const validation = validateEvidenceImageBuffer(buf);
  if (!validation.valid || !validation.format) {
    throw new EvidenceViewerError(404, 'Stored screenshot is invalid or corrupted.');
  }

  return {
    buffer: buf,
    contentType: validation.format === 'jpeg' ? 'image/jpeg' : 'image/png',
  };
}
