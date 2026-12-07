import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Resend } from 'resend';
import { config } from '../config.js';
import { getPrismaClient } from '../db/client.js';
import { validateUrl } from '../security/ssrf.js';
import { checkUrlPolicy } from '../security/url-policy.js';
import { computeCanonicalUrl, getHostname } from '../crawler/url-utils.js';
import { exportScanPdfBuffer } from '../api/pdf-export.js';
import { ExcelReportGenerator } from './excel-report-generator.js';
import {
  formatFailureMessage,
  publicReportStorage,
  PublicReportStorageError,
  type PublicAssessmentFailureCode,
  type ReportArtifactFormat,
} from './public-report-storage.js';

export class PublicAssessmentError extends Error {
  public readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'PublicAssessmentError';
    this.statusCode = statusCode;
  }
}

export interface SubmitPublicAssessmentInput {
  fullName: string;
  email: string;
  organization?: string;
  websiteUrl: string;
  consentAccepted: boolean;
  locale?: 'en' | 'ar';
  idempotencyKey?: string;
  turnstileToken?: string;
  clientIp?: string;
}

export async function verifyTurnstileToken(params: {
  token?: string;
  secretKey: string;
  remoteIp?: string;
}): Promise<boolean> {
  if (!params.secretKey) return true; // Turnstile optional unless configured
  if (!params.token) return false;
  try {
    const body = new URLSearchParams({
      secret: params.secretKey,
      response: params.token,
      ...(params.remoteIp ? { remoteip: params.remoteIp } : {}),
    });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    return false;
  }
}

export interface AuditActor {
  actorType: 'VISITOR' | 'SYSTEM' | 'STAFF' | 'PROVIDER_WEBHOOK';
  actorId?: string | null;
  actorLabel: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Conservative 23h window within Resend's 24h Idempotency-Key retention period
export const RESEND_IDEMPOTENCY_WINDOW_MS = 23 * 60 * 60 * 1000;

function getTokenEncryptionKey(): Buffer {
  const material = config.jwtSecret || config.apiKey || 'basir-public-token-encryption-fallback';
  return createHash('sha256').update(material).digest();
}

export function encryptDownloadToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getTokenEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptDownloadToken(payload: string): string | null {
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return null;
    const decipher = createDecipheriv('aes-256-gcm', getTokenEncryptionKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function hashValue(val: string): string {
  return createHash('sha256').update(val).digest('hex');
}

function generateRequestCode(): string {
  const rand = randomBytes(4).toString('hex').toUpperCase();
  return `BASIR-PUB-${rand}`;
}

export function verifyResendWebhookSignature(params: {
  rawBody: string;
  svixId?: string;
  svixTimestamp?: string;
  svixSignature?: string;
  secret: string;
  nowMs?: number;
}): boolean {
  const { rawBody, svixId, svixTimestamp, svixSignature, secret, nowMs = Date.now() } = params;
  if (!secret || !svixId || !svixTimestamp || !svixSignature) {
    return false;
  }
  const tsSeconds = Number(svixTimestamp);
  if (!Number.isFinite(tsSeconds)) {
    return false;
  }
  // Reject stale signatures (> 5 minutes skew)
  if (Math.abs(Math.floor(nowMs / 1000) - tsSeconds) > 300) {
    return false;
  }

  const secretPart = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const key = secret.startsWith('whsec_')
    ? Buffer.from(secretPart, 'base64')
    : Buffer.from(secretPart, 'utf8');

  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedSig = createHmac('sha256', key).update(signedContent).digest('base64');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  const candidates = svixSignature.split(' ');
  for (const candidate of candidates) {
    const [version, sig] = candidate.split(',');
    if (version !== 'v1' || !sig) continue;
    const sigBuf = Buffer.from(sig, 'utf8');
    if (sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export class PublicAssessmentService {
  private async appendAuditEvent(
    requestId: string,
    eventType: string,
    actor: AuditActor,
    detailsJson?: Record<string, unknown>
  ): Promise<void> {
    const prisma = await getPrismaClient();
    if (!prisma) return;

    await prisma.publicAssessmentAuditEvent.create({
      data: {
        requestId,
        eventType,
        actorType: actor.actorType,
        actorId: actor.actorId ?? null,
        actorLabel: actor.actorLabel,
        detailsJson: (detailsJson ?? undefined) as any,
      },
    });
  }

  async submitRequest(
    input: SubmitPublicAssessmentInput,
    queueScan: (params: {
      seedUrl: string;
      maxPages: number;
      maxDepth: number;
      scanPipeline: Record<string, unknown>;
      name: string;
    }) => Promise<string>
  ): Promise<{
    requestCode: string;
    status: string;
    duplicate?: boolean;
    message: string;
  }> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      throw new PublicAssessmentError(503, 'Service temporarily unavailable');
    }

    const fullName = (input.fullName || '').trim();
    const email = (input.email || '').trim().toLowerCase();
    const organization = input.organization?.trim() || null;
    const rawUrl = (input.websiteUrl || '').trim();
    const locale: 'en' | 'ar' = input.locale === 'ar' ? 'ar' : 'en';

    if (!fullName || fullName.length < 2 || fullName.length > 150) {
      throw new PublicAssessmentError(400, 'Please provide your full name.');
    }
    if (!email || !EMAIL_REGEX.test(email) || /[\r\n]/.test(email)) {
      throw new PublicAssessmentError(400, 'Please provide a valid business email address.');
    }
    if (!input.consentAccepted) {
      throw new PublicAssessmentError(400, 'Privacy and data-processing consent is required.');
    }
    if (!rawUrl) {
      throw new PublicAssessmentError(400, 'Please provide a valid website URL.');
    }

    // Optional server-verified Cloudflare Turnstile check when TURNSTILE_SECRET_KEY is configured
    if (config.publicAssessment.turnstileSecretKey) {
      const turnstileOk = await verifyTurnstileToken({
        token: input.turnstileToken,
        secretKey: config.publicAssessment.turnstileSecretKey,
        remoteIp: input.clientIp,
      });
      if (!turnstileOk) {
        throw new PublicAssessmentError(400, 'Bot verification failed. Please complete the verification and retry.');
      }
    }

    // Backpressure: prevent public traffic from exhausting worker / Chromium capacity
    const activePublicCount = await prisma.publicAssessmentRequest.count({
      where: {
        requestStatus: { in: ['RECEIVED', 'QUEUED', 'SCANNING'] },
      },
    });
    if (activePublicCount >= config.publicAssessment.maxActiveQueue) {
      throw new PublicAssessmentError(
        429,
        'Public assessment queue is currently busy. Please try again in a few minutes.'
      );
    }

    const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;

    // SSRF & URL policy validation (never weaken scanner security)
    try {
      await validateUrl(normalizedUrl, config.allowedPorts);
    } catch {
      throw new PublicAssessmentError(400, 'The submitted URL is not eligible for public scanning.');
    }
    const policy = await checkUrlPolicy(normalizedUrl);
    if (!policy.allowed) {
      throw new PublicAssessmentError(400, 'The submitted URL is not eligible for public scanning.');
    }

    const canonicalUrl = computeCanonicalUrl(normalizedUrl);
    const hostname = getHostname(normalizedUrl);

    // Idempotency / duplicate submission guard
    if (input.idempotencyKey) {
      const existingByKey = await prisma.publicAssessmentRequest.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (existingByKey) {
        return {
          requestCode: existingByKey.requestCode,
          status: existingByKey.requestStatus,
          duplicate: true,
          message: 'Assessment request already received.',
        };
      }
    }

    const duplicateCutoff = new Date(Date.now() - config.publicAssessment.duplicateWindowMs);
    const recentDuplicate = await prisma.publicAssessmentRequest.findFirst({
      where: {
        email,
        canonicalUrl,
        createdAt: { gte: duplicateCutoff },
        requestStatus: { not: 'FAILED' },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (recentDuplicate) {
      return {
        requestCode: recentDuplicate.requestCode,
        status: recentDuplicate.requestStatus,
        duplicate: true,
        message: 'An assessment request for this website and email is already being processed.',
      };
    }

    const requestCode = generateRequestCode();
    const requestRecord = await prisma.publicAssessmentRequest.create({
      data: {
        requestCode,
        fullName,
        email,
        organization,
        websiteUrl: normalizedUrl,
        canonicalUrl,
        hostname,
        locale,
        consentAccepted: true,
        consentAcceptedAt: new Date(),
        consentVersion: '1.0',
        idempotencyKey: input.idempotencyKey || null,
        requestStatus: 'RECEIVED',
        submitterIpHash: input.clientIp ? hashValue(input.clientIp) : null,
      },
    });

    await this.appendAuditEvent(
      requestRecord.id,
      'REQUEST_SUBMITTED',
      { actorType: 'VISITOR', actorLabel: 'Visitor' },
      { hostname, locale }
    );

    try {
      const scanId = await queueScan({
        seedUrl: normalizedUrl,
        maxPages: config.publicAssessment.maxPages,
        maxDepth: config.publicAssessment.maxDepth,
        name: `Public Assessment: ${hostname} (${requestCode})`,
        scanPipeline: {
          layer1: true,
          layer2: true, // Screenshot evidence enabled
          layer3: false, // Never generate AssistiveMap
          analysisAgent: false,
          screenshotMode: 'full',
          disableAiVision: true, // Never run AI Vision
        },
      });

      await prisma.publicAssessmentRequest.update({
        where: { id: requestRecord.id },
        data: {
          scanId,
          requestStatus: 'QUEUED',
        },
      });

      await this.appendAuditEvent(
        requestRecord.id,
        'SCAN_QUEUED',
        { actorType: 'SYSTEM', actorLabel: 'System' },
        { scanId, maxPages: config.publicAssessment.maxPages, maxDepth: config.publicAssessment.maxDepth }
      );

      return {
        requestCode,
        status: 'QUEUED',
        message: 'Assessment request received. Your report will be emailed after processing completes.',
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Failed to queue scan';
      await prisma.publicAssessmentRequest.update({
        where: { id: requestRecord.id },
        data: {
          requestStatus: 'FAILED',
          failureReason: reason,
        },
      });
      await this.appendAuditEvent(
        requestRecord.id,
        'SCAN_QUEUE_FAILED',
        { actorType: 'SYSTEM', actorLabel: 'System' },
        { reason }
      );
      throw new PublicAssessmentError(500, 'Unable to queue assessment right now. Please try again later.');
    }
  }

  async handleScanLifecycleTransition(
    scanId: string,
    state: 'running' | 'completed' | 'failed',
    failureReason?: string
  ): Promise<void> {
    const prisma = await getPrismaClient();
    if (!prisma) return;

    const request = await prisma.publicAssessmentRequest.findUnique({
      where: { scanId },
    });
    if (!request) return;

    if (state === 'running') {
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: { requestStatus: 'SCANNING' },
      });
      await this.appendAuditEvent(
        request.id,
        'SCAN_STARTED',
        { actorType: 'SYSTEM', actorLabel: 'System' },
        { scanId }
      );
      return;
    }

    if (state === 'failed') {
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: {
          requestStatus: 'FAILED',
          failureReason: failureReason || 'Accessibility scan failed',
        },
      });
      await this.appendAuditEvent(
        request.id,
        'SCAN_FAILED',
        { actorType: 'SYSTEM', actorLabel: 'System' },
        { scanId, reason: failureReason || 'Unknown error' }
      );
      return;
    }

    if (state === 'completed') {
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: { requestStatus: 'GENERATING_REPORTS' },
      });
      await this.appendAuditEvent(
        request.id,
        'SCAN_COMPLETED',
        { actorType: 'SYSTEM', actorLabel: 'System' },
        { scanId }
      );

      // Enqueue durable BullMQ report generation job (survives API/worker restarts)
      const { publicAssessmentQueueApi } = await import('../queue/public-assessment-queue.js');
      await publicAssessmentQueueApi.enqueueReportGeneration(request.id, {
        actorType: 'SYSTEM',
        actorLabel: 'System',
      });
    }
  }

  async generateReportsForRequest(
    requestId: string,
    actor: AuditActor = { actorType: 'SYSTEM', actorLabel: 'System' }
  ): Promise<{ pdfReady: boolean; excelReady: boolean }> {
    const prisma = await getPrismaClient();
    if (!prisma) throw new PublicAssessmentError(503, 'Database not available');

    const request = await prisma.publicAssessmentRequest.findUnique({
      where: { id: requestId },
    });
    if (!request || !request.scanId) {
      throw new PublicAssessmentError(404, 'Public assessment request or scan not found');
    }

    const locale: 'en' | 'ar' = request.locale === 'ar' ? 'ar' : 'en';

    let pdfReady =
      request.pdfStatus === 'READY' &&
      (await publicReportStorage.hasValidArtifact(request.id, 'pdf', request.scanId, request.pdfSizeBytes));
    let excelReady =
      request.excelStatus === 'READY' &&
      (await publicReportStorage.hasValidArtifact(request.id, 'excel', request.scanId, request.excelSizeBytes));

    let pdfFailureCode: PublicAssessmentFailureCode | null = null;
    let excelFailureCode: PublicAssessmentFailureCode | null = null;

    // 1. PDF generation + durable storage upload + retrieval verification (isolated so Excel failure never discards PDF)
    if (!pdfReady) {
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: { pdfStatus: 'GENERATING', pdfError: null },
      });
      try {
        // Ensure a 7-day expiring token exists so Executive PDF "View Evidence" links remain authorized and durable
        const nowMs = Date.now();
        let evidenceToken: string | null =
          request.downloadTokenEncrypted &&
          request.downloadTokenExpiresAt &&
          new Date(request.downloadTokenExpiresAt).getTime() > nowMs
            ? decryptDownloadToken(request.downloadTokenEncrypted)
            : null;
        if (!evidenceToken) {
          evidenceToken = randomBytes(32).toString('hex');
          const tokenHash = createHash('sha256').update(evidenceToken).digest('hex');
          const tokenEncrypted = encryptDownloadToken(evidenceToken);
          const tokenExpiresAt = new Date(nowMs + config.publicAssessment.downloadTokenTtlMs);
          await prisma.publicAssessmentRequest.update({
            where: { id: request.id },
            data: {
              downloadTokenHash: tokenHash,
              downloadTokenEncrypted: tokenEncrypted,
              downloadTokenExpiresAt: tokenExpiresAt,
            },
          });
        }
        const reportUiOrigin = (
          config.reportUiOrigin ||
          config.publicAssessment.publicPortalUrl ||
          'https://test-api.unifinitylab.com'
        ).replace(/\/+$/, '');
        const evidenceBaseUrl = `${reportUiOrigin}/evidence?token=${encodeURIComponent(evidenceToken)}&lang=${locale}`;

        const { buffer } = await exportScanPdfBuffer({
          scanId: request.scanId,
          locale,
          includeScreenshots: true,
          profile: 'executive',
          evidenceBaseUrl,
          publicRequestId: request.id,
        });
        const stored = await publicReportStorage.storeAndVerifyArtifact({
          requestId: request.id,
          scanId: request.scanId,
          requestCode: request.requestCode,
          locale,
          format: 'pdf',
          buffer,
        });
        await prisma.publicAssessmentRequest.update({
          where: { id: request.id },
          data: {
            pdfStatus: 'READY',
            pdfPath: stored.objectKey,
            pdfSizeBytes: stored.sizeBytes,
            pdfGeneratedAt: new Date(),
            pdfError: null,
          },
        });
        await this.appendAuditEvent(request.id, 'PDF_GENERATED', actor, {
          sizeBytes: stored.sizeBytes,
          objectKey: stored.objectKey,
          sha256: stored.sha256,
          locale,
        });
        pdfReady = true;
      } catch (err) {
        const code: PublicAssessmentFailureCode =
          err instanceof PublicReportStorageError ? err.code : 'REPORT_GENERATION_FAILED';
        pdfFailureCode = code;
        const rawMsg = err instanceof Error ? err.message : 'PDF generation failed';
        const formattedErr = formatFailureMessage(code, rawMsg);
        await prisma.publicAssessmentRequest.update({
          where: { id: request.id },
          data: { pdfStatus: 'FAILED', pdfError: formattedErr },
        });
        await this.appendAuditEvent(request.id, 'PDF_FAILED', actor, {
          code,
          error: formattedErr,
        });
      }
    }

    // 2. Excel generation + durable storage upload + retrieval verification (isolated so PDF failure never discards Excel)
    if (!excelReady) {
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: { excelStatus: 'GENERATING', excelError: null },
      });
      try {
        const excelGenerator = new ExcelReportGenerator();
        const workbook = await excelGenerator.generateExcelReport(request.scanId, locale);
        const arrayBuf = await workbook.xlsx.writeBuffer();
        const buffer = Buffer.from(arrayBuf);
        const stored = await publicReportStorage.storeAndVerifyArtifact({
          requestId: request.id,
          scanId: request.scanId,
          requestCode: request.requestCode,
          locale,
          format: 'excel',
          buffer,
        });
        await prisma.publicAssessmentRequest.update({
          where: { id: request.id },
          data: {
            excelStatus: 'READY',
            excelPath: stored.objectKey,
            excelSizeBytes: stored.sizeBytes,
            excelGeneratedAt: new Date(),
            excelError: null,
          },
        });
        await this.appendAuditEvent(request.id, 'EXCEL_GENERATED', actor, {
          sizeBytes: stored.sizeBytes,
          objectKey: stored.objectKey,
          sha256: stored.sha256,
          locale,
        });
        excelReady = true;
      } catch (err) {
        const code: PublicAssessmentFailureCode =
          err instanceof PublicReportStorageError ? err.code : 'REPORT_GENERATION_FAILED';
        excelFailureCode = code;
        const rawMsg = err instanceof Error ? err.message : 'Excel generation failed';
        const formattedErr = formatFailureMessage(code, rawMsg);
        await prisma.publicAssessmentRequest.update({
          where: { id: request.id },
          data: { excelStatus: 'FAILED', excelError: formattedErr },
        });
        await this.appendAuditEvent(request.id, 'EXCEL_FAILED', actor, {
          code,
          error: formattedErr,
        });
      }
    }

    if (pdfReady && excelReady) {
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: { requestStatus: 'READY_TO_SEND', failureReason: null },
      });
    } else {
      const failureCode = pdfFailureCode || excelFailureCode || 'REPORT_GENERATION_FAILED';
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: {
          requestStatus: 'FAILED',
          failureReason: formatFailureMessage(
            failureCode,
            'One or more assessment reports failed to generate or persist.'
          ),
        },
      });
    }

    return { pdfReady, excelReady };
  }

  async generateReportsAndDeliver(requestId: string, actor: AuditActor): Promise<void> {
    const { pdfReady, excelReady } = await this.generateReportsForRequest(requestId, actor);
    if (pdfReady && excelReady) {
      await this.deliverReportEmail(requestId, actor, false);
    }
  }

  async deliverReportEmail(
    requestId: string,
    actor: AuditActor,
    isManualResend: boolean,
    options?: { nowMs?: number }
  ): Promise<{ resendMessageId: string | null; status: string }> {
    const prisma = await getPrismaClient();
    if (!prisma) throw new PublicAssessmentError(503, 'Database not available');

    const nowMs = options?.nowMs ?? Date.now();
    const request = await prisma.publicAssessmentRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) {
      throw new PublicAssessmentError(404, 'Public assessment request not found');
    }

    if (request.pdfStatus !== 'READY' || request.excelStatus !== 'READY' || !request.pdfPath || !request.excelPath) {
      throw new PublicAssessmentError(400, 'Both PDF and Excel reports must be generated before sending email.');
    }

    // Idempotency & bounce/complaint protection
    if (!isManualResend && (request.emailStatus === 'ACCEPTED' || request.emailStatus === 'DELIVERED')) {
      return { resendMessageId: request.resendMessageId, status: request.emailStatus };
    }
    if (request.emailStatus === 'BOUNCED') {
      throw new PublicAssessmentError(
        409,
        'Recipient previously bounced or complained; repeated delivery is blocked to protect sender reputation.'
      );
    }

    if (!isManualResend && request.emailStatus === 'RECONCILIATION_REQUIRED') {
      return { resendMessageId: request.resendMessageId, status: 'RECONCILIATION_REQUIRED' };
    }

    const existingKeyCreatedAtMs = request.emailIdempotencyCreatedAt
      ? new Date(request.emailIdempotencyCreatedAt).getTime()
      : null;
    const withinIdempotencyWindow =
      Boolean(request.emailIdempotencyKey) &&
      existingKeyCreatedAtMs !== null &&
      nowMs - existingKeyCreatedAtMs <= RESEND_IDEMPOTENCY_WINDOW_MS;

    // 24-hour expiry policy: if previous attempt is stuck in SENDING and provider retention window expired,
    // transition to RECONCILIATION_REQUIRED rather than blindly sending a potentially duplicate email.
    if (!isManualResend && request.emailStatus === 'SENDING' && request.emailIdempotencyKey && !withinIdempotencyWindow) {
      const msg =
        'Previous delivery status uncertain after Resend 24-hour idempotency window expired. Manual staff reconciliation required.';
      await prisma.publicAssessmentRequest.updateMany({
        where: { id: request.id, emailStatus: 'SENDING' },
        data: {
          emailStatus: 'RECONCILIATION_REQUIRED',
          emailError: msg,
        },
      });
      await this.appendAuditEvent(
        request.id,
        'EMAIL_RECONCILIATION_REQUIRED',
        { actorType: 'SYSTEM', actorLabel: 'System' },
        {
          previousIdempotencyKey: request.emailIdempotencyKey,
          emailIdempotencyCreatedAt: request.emailIdempotencyCreatedAt,
        }
      );
      return { resendMessageId: request.resendMessageId, status: 'RECONCILIATION_REQUIRED' };
    }

    if (isManualResend) {
      await this.appendAuditEvent(request.id, 'MANUAL_RESEND_REQUESTED', actor, {
        recipient: request.email,
      });
    }

    if (!config.resendApiKey) {
      const msg = 'RESEND_API_KEY is not configured on the server.';
      await prisma.publicAssessmentRequest.updateMany({
        where: { id: request.id, emailStatus: { notIn: ['DELIVERED', 'BOUNCED'] } },
        data: {
          emailStatus: 'FAILED',
          emailFailedAt: new Date(nowMs),
          emailError: msg,
        },
      });
      await this.appendAuditEvent(request.id, 'EMAIL_FAILED', { actorType: 'SYSTEM', actorLabel: 'System' }, {
        error: msg,
      });
      throw new PublicAssessmentError(503, msg);
    }

    let pdfBuffer: Buffer;
    let excelBuffer: Buffer;
    try {
      const [pdfArtifact, excelArtifact] = await Promise.all([
        publicReportStorage.retrieveVerifiedArtifact({
          requestId: request.id,
          scanId: request.scanId,
          format: 'pdf',
          expectedSizeBytes: request.pdfSizeBytes,
        }),
        publicReportStorage.retrieveVerifiedArtifact({
          requestId: request.id,
          scanId: request.scanId,
          format: 'excel',
          expectedSizeBytes: request.excelSizeBytes,
        }),
      ]);

      if (pdfArtifact.scanId !== excelArtifact.scanId) {
        throw new PublicReportStorageError(
          'REPORT_RETRIEVAL_FAILED',
          `PDF scanId (${pdfArtifact.scanId}) does not match Excel scanId (${excelArtifact.scanId})`
        );
      }

      pdfBuffer = pdfArtifact.buffer;
      excelBuffer = excelArtifact.buffer;
    } catch (err) {
      const msg = formatFailureMessage(
        'REPORT_RETRIEVAL_FAILED',
        err instanceof Error ? err.message : 'Failed to retrieve verified report artifacts from durable storage'
      );
      const [hasPdf, hasExcel] = await Promise.all([
        publicReportStorage.hasValidArtifact(request.id, 'pdf', request.scanId, request.pdfSizeBytes),
        publicReportStorage.hasValidArtifact(request.id, 'excel', request.scanId, request.excelSizeBytes),
      ]);
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: {
          requestStatus: 'FAILED',
          failureReason: msg,
          ...(hasPdf ? {} : { pdfStatus: 'FAILED', pdfError: msg }),
          ...(hasExcel ? {} : { excelStatus: 'FAILED', excelError: msg }),
        },
      });
      await this.appendAuditEvent(
        request.id,
        'REPORT_RETRIEVAL_FAILED',
        { actorType: 'SYSTEM', actorLabel: 'System' },
        {
          code: 'REPORT_RETRIEVAL_FAILED',
          error: msg,
          hasPdf,
          hasExcel,
          emailAttemptIncremented: false,
        }
      );
      throw new PublicAssessmentError(409, msg);
    }

    const totalAttachmentBytes = pdfBuffer.length + excelBuffer.length;
    const useExpiringLinks = totalAttachmentBytes > config.publicAssessment.maxAttachmentBytes;

    // Resolve stable or new idempotency key & download token BEFORE calling Resend
    const reuseAutomaticAttempt = !isManualResend && withinIdempotencyWindow;
    const activeAttempt = reuseAutomaticAttempt
      ? Math.max(1, request.emailDeliveryAttempt || 1)
      : (request.emailDeliveryAttempt || 0) + 1;
    const activeIdempotencyKey = reuseAutomaticAttempt
      ? request.emailIdempotencyKey!
      : `basir-pub-${request.id}-att-${activeAttempt}-${randomBytes(4).toString('hex')}`;
    const activeKeyCreatedAt = reuseAutomaticAttempt
      ? new Date(request.emailIdempotencyCreatedAt)
      : new Date(nowMs);

    let downloadToken: string | null = null;
    let tokenPatch: Record<string, unknown> = {};
    if (useExpiringLinks) {
      const existingToken =
        !isManualResend &&
        request.downloadTokenEncrypted &&
        request.downloadTokenExpiresAt &&
        new Date(request.downloadTokenExpiresAt).getTime() > nowMs
          ? decryptDownloadToken(request.downloadTokenEncrypted)
          : null;

      if (existingToken) {
        downloadToken = existingToken;
      } else {
        downloadToken = randomBytes(32).toString('hex');
        tokenPatch = {
          downloadTokenHash: hashValue(downloadToken),
          downloadTokenEncrypted: encryptDownloadToken(downloadToken),
          downloadTokenExpiresAt: new Date(nowMs + config.publicAssessment.downloadTokenTtlMs),
        };
      }
    }

    // Atomic conditional claim prevents concurrent workers from starting conflicting sends
    const claimResult = await prisma.publicAssessmentRequest.updateMany({
      where: {
        id: request.id,
        emailStatus: {
          notIn: isManualResend
            ? ['BOUNCED']
            : ['ACCEPTED', 'DELIVERED', 'BOUNCED', 'RECONCILIATION_REQUIRED'],
        },
        ...(request.emailIdempotencyKey
          ? { emailIdempotencyKey: request.emailIdempotencyKey }
          : { emailIdempotencyKey: null }),
      },
      data: {
        emailStatus: 'SENDING',
        emailIdempotencyKey: activeIdempotencyKey,
        emailIdempotencyCreatedAt: activeKeyCreatedAt,
        emailDeliveryAttempt: activeAttempt,
        emailError: null,
        ...tokenPatch,
      },
    });

    if (claimResult.count === 0) {
      throw new PublicAssessmentError(
        409,
        'Email delivery state changed concurrently; skipping duplicate send.'
      );
    }

    const isArabic = request.locale === 'ar';
    const subject = isArabic
      ? `تقرير تقييم إمكانية الوصول لموقع ${request.hostname} — راوي إكس (${request.requestCode})`
      : `Accessibility Assessment Report for ${request.hostname} — Raawi X (${request.requestCode})`;

    const basePublicApi = (config.publicAssessment.publicPortalUrl || config.reportUiOrigin).replace(/\/+$/, '');
    const pdfLink = downloadToken ? `${basePublicApi}/api/public/assessments/download/${downloadToken}?format=pdf` : '';
    const excelLink = downloadToken ? `${basePublicApi}/api/public/assessments/download/${downloadToken}?format=excel` : '';

    const html = isArabic
      ? `
        <div dir="rtl" style="font-family: 'Cairo', Arial, sans-serif; color: #0f172a; line-height: 1.7;">
          <h2>مرحباً ${request.fullName}،</h2>
          <p>تم إكمال الفحص الأولي لإمكانية الوصول الرقمي للموقع <strong>${request.websiteUrl}</strong> (رقم الطلب: <code>${request.requestCode}</code>).</p>
          ${
            useExpiringLinks
              ? `<p>نظراً لحجم التقريرين، يمكنك تحميلهما عبر الروابط الآمنة التالية (صالحة لمدة 7 أيام):</p>
                 <ul>
                   <li><a href="${pdfLink}">تحميل تقرير PDF</a></li>
                   <li><a href="${excelLink}">تحميل تقرير Excel</a></li>
                 </ul>`
              : `<p>تجد مرفقاً مع هذه الرسالة نسختي التقرير بصيغتي <strong>PDF</strong> و<strong>Excel</strong> متضمنتين النتائج والأدلة وتوصيات المعالجة.</p>`
          }
          <p>للاستفسارات أو لبدء التكامل الكامل مع منصة راوي إكس، يرجى الرد على هذه الرسالة.</p>
          <p>مع التحية،<br/>فريق راوي إكس</p>
        </div>
      `
      : `
        <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
          <h2>Hello ${request.fullName},</h2>
          <p>Your initial accessibility assessment for <strong>${request.websiteUrl}</strong> (Reference: <code>${request.requestCode}</code>) is complete.</p>
          ${
            useExpiringLinks
              ? `<p>Because the combined report size exceeds attachment limits, please download your reports using these secure expiring links (valid for 7 days):</p>
                 <ul>
                   <li><a href="${pdfLink}">Download PDF Report</a></li>
                   <li><a href="${excelLink}">Download Excel Report</a></li>
                 </ul>`
              : `<p>Attached to this email are both your <strong>PDF</strong> and <strong>Excel</strong> accessibility assessment reports, including findings, WCAG references, evidence, and remediation guidance.</p>`
          }
          <p>If you would like to discuss these findings or onboard your organization onto Raawi X, reply directly to this email.</p>
          <p>Best regards,<br/>Raawi X Accessibility Team</p>
        </div>
      `;

    const resend = new Resend(config.resendApiKey);
    const maxAttempts = 3;
    let lastError: string | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const result = await resend.emails.send(
          {
            from: config.resendFromEmail,
            to: request.email,
            subject,
            html,
            ...(useExpiringLinks
              ? {}
              : {
                  attachments: [
                    {
                      filename: `raawi-x-assessment-${request.requestCode}.pdf`,
                      content: pdfBuffer,
                    },
                    {
                      filename: `raawi-x-assessment-${request.requestCode}.xlsx`,
                      content: excelBuffer,
                    },
                  ],
                }),
          },
          { idempotencyKey: activeIdempotencyKey }
        );

        if ((result as any)?.error) {
          throw new Error((result as any).error.message || 'Resend API returned an error');
        }

        const messageId = (result as any)?.data?.id || (result as any)?.id || null;
        await prisma.publicAssessmentRequest.updateMany({
          where: { id: request.id, emailStatus: { notIn: ['DELIVERED', 'BOUNCED'] } },
          data: {
            emailStatus: 'ACCEPTED',
            resendMessageId: messageId,
            emailSentAt: new Date(nowMs),
            emailError: null,
            resendAttemptCount: { increment: 1 },
            lastResendAt: isManualResend ? new Date(nowMs) : request.lastResendAt,
          },
        });

        await this.appendAuditEvent(
          request.id,
          'EMAIL_SUBMITTED',
          actor,
          {
            resendMessageId: messageId,
            idempotencyKey: activeIdempotencyKey,
            deliveryAttempt: activeAttempt,
            recipient: request.email,
            deliveryMode: useExpiringLinks ? 'expiring_links' : 'attachments',
            attempt,
          }
        );

        return { resendMessageId: messageId, status: 'ACCEPTED' };
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Resend send failed';
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, attempt * 1000));
        }
      }
    }

    const formattedEmailError = formatFailureMessage('EMAIL_DELIVERY_FAILED', lastError || 'Failed to send email via Resend');
    await prisma.publicAssessmentRequest.updateMany({
      where: { id: request.id, emailStatus: { notIn: ['DELIVERED', 'BOUNCED'] } },
      data: {
        emailStatus: 'FAILED',
        emailFailedAt: new Date(nowMs),
        emailError: formattedEmailError,
        resendAttemptCount: { increment: 1 },
        lastResendAt: isManualResend ? new Date(nowMs) : request.lastResendAt,
      },
    });

    await this.appendAuditEvent(
      request.id,
      'EMAIL_FAILED',
      actor,
      {
        code: 'EMAIL_DELIVERY_FAILED',
        error: formattedEmailError,
        attempts: maxAttempts,
        idempotencyKey: activeIdempotencyKey,
        deliveryAttempt: activeAttempt,
      }
    );

    throw new PublicAssessmentError(502, formattedEmailError);
  }

  async handleResendWebhookEvent(params: {
    svixId: string;
    eventType: string;
    emailId: string;
    reason?: string;
  }): Promise<{ handled: boolean; duplicate?: boolean }> {
    const prisma = await getPrismaClient();
    if (!prisma || !params.emailId) {
      return { handled: false };
    }

    const request = await prisma.publicAssessmentRequest.findFirst({
      where: { resendMessageId: params.emailId },
    });
    if (!request) {
      return { handled: false };
    }

    // Deduplicate webhook delivery by svixId
    const existingEvent = await prisma.publicAssessmentAuditEvent.findFirst({
      where: {
        requestId: request.id,
        actorType: 'PROVIDER_WEBHOOK',
        detailsJson: {
          path: ['svixId'],
          equals: params.svixId,
        },
      },
    });
    if (existingEvent) {
      return { handled: true, duplicate: true };
    }

    // Monotonic/precedence state protection against out-of-order webhooks:
    // Terminal DELIVERED and BOUNCED states must never be overwritten by earlier/transient events.
    const isTerminal = request.emailStatus === 'DELIVERED' || request.emailStatus === 'BOUNCED';

    if (params.eventType === 'email.delivered') {
      if (request.emailStatus !== 'BOUNCED') {
        await prisma.publicAssessmentRequest.update({
          where: { id: request.id },
          data: {
            emailStatus: 'DELIVERED',
            emailDeliveredAt: new Date(),
            requestStatus: 'DELIVERED',
          },
        });
      }
      await this.appendAuditEvent(
        request.id,
        'EMAIL_DELIVERED',
        { actorType: 'PROVIDER_WEBHOOK', actorLabel: 'Resend Webhook' },
        { svixId: params.svixId, resendMessageId: params.emailId }
      );
      return { handled: true };
    }

    if (params.eventType === 'email.bounced' || params.eventType === 'email.complained') {
      const eventName = params.eventType === 'email.complained' ? 'EMAIL_COMPLAINED' : 'EMAIL_BOUNCED';
      await prisma.publicAssessmentRequest.update({
        where: { id: request.id },
        data: {
          emailStatus: 'BOUNCED',
          emailFailedAt: new Date(),
          emailError: params.reason || params.eventType,
        },
      });
      await this.appendAuditEvent(
        request.id,
        eventName,
        { actorType: 'PROVIDER_WEBHOOK', actorLabel: 'Resend Webhook' },
        { svixId: params.svixId, resendMessageId: params.emailId, reason: params.reason || params.eventType }
      );
      return { handled: true };
    }

    if (params.eventType === 'email.delivery_delayed' || params.eventType === 'email.failed') {
      if (!isTerminal) {
        await prisma.publicAssessmentRequest.update({
          where: { id: request.id },
          data: {
            emailStatus: params.eventType === 'email.failed' ? 'FAILED' : 'RETRY_REQUESTED',
            emailFailedAt: params.eventType === 'email.failed' ? new Date() : request.emailFailedAt,
            emailError: params.reason || params.eventType,
          },
        });
      }
      await this.appendAuditEvent(
        request.id,
        params.eventType === 'email.failed' ? 'EMAIL_FAILED' : 'EMAIL_DELAYED',
        { actorType: 'PROVIDER_WEBHOOK', actorLabel: 'Resend Webhook' },
        {
          svixId: params.svixId,
          resendMessageId: params.emailId,
          reason: params.reason || params.eventType,
          ignoredStateRegression: isTerminal,
        }
      );
      return { handled: true };
    }

    if (params.eventType === 'email.sent') {
      await this.appendAuditEvent(
        request.id,
        'EMAIL_PROVIDER_SENT',
        { actorType: 'PROVIDER_WEBHOOK', actorLabel: 'Resend Webhook' },
        { svixId: params.svixId, resendMessageId: params.emailId }
      );
      return { handled: true };
    }

    return { handled: false };
  }

  async getReportArtifactForDownload(
    requestId: string,
    format: ReportArtifactFormat,
    actor: AuditActor = { actorType: 'SYSTEM', actorLabel: 'On-Demand Recovery' }
  ): Promise<{ buffer: Buffer; fileName: string; contentType: string; sizeBytes: number }> {
    const prisma = await getPrismaClient();
    if (!prisma) throw new PublicAssessmentError(503, 'Database not available');

    const request = await prisma.publicAssessmentRequest.findUnique({
      where: { id: requestId },
      include: { scan: { select: { status: true } } },
    });
    if (!request) {
      throw new PublicAssessmentError(404, 'Public assessment request not found');
    }

    const expectedSize = format === 'excel' ? request.excelSizeBytes : request.pdfSizeBytes;
    try {
      const artifact = await publicReportStorage.retrieveVerifiedArtifact({
        requestId: request.id,
        scanId: request.scanId,
        format,
        expectedSizeBytes: expectedSize,
      });
      return {
        buffer: artifact.buffer,
        fileName: artifact.fileName,
        contentType: artifact.contentType,
        sizeBytes: artifact.sizeBytes,
      };
    } catch (err) {
      if (request.scanId && request.scan?.status === 'completed') {
        await this.generateReportsForRequest(request.id, actor);
        const recovered = await publicReportStorage.retrieveVerifiedArtifact({
          requestId: request.id,
          scanId: request.scanId,
          format,
        });
        return {
          buffer: recovered.buffer,
          fileName: recovered.fileName,
          contentType: recovered.contentType,
          sizeBytes: recovered.sizeBytes,
        };
      }
      throw new PublicAssessmentError(
        404,
        err instanceof Error ? err.message : `${format.toUpperCase()} report is not available`
      );
    }
  }
}

export const publicAssessmentService = new PublicAssessmentService();
