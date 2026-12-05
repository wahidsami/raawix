import { createHash } from 'node:crypto';
import { getPrismaClient } from '../db/client.js';

export type ReportArtifactFormat = 'pdf' | 'excel';

export type PublicAssessmentFailureCode =
  | 'REPORT_GENERATION_FAILED'
  | 'REPORT_STORAGE_FAILED'
  | 'REPORT_RETRIEVAL_FAILED'
  | 'EMAIL_DELIVERY_FAILED';

export class PublicReportStorageError extends Error {
  constructor(
    public readonly code: PublicAssessmentFailureCode,
    message: string
  ) {
    super(`[${code}] ${message}`);
    this.name = 'PublicReportStorageError';
  }
}

export interface StoredArtifactResult {
  objectKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

export interface RetrievedArtifact extends StoredArtifactResult {
  requestId: string;
  scanId: string;
  format: ReportArtifactFormat;
  buffer: Buffer;
}

export function formatFailureMessage(code: PublicAssessmentFailureCode, message: string): string {
  const prefix = `[${code}]`;
  return message.startsWith(prefix) ? message : `${prefix} ${message}`;
}

export function computeArtifactSha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function getArtifactDescriptor(
  requestCode: string,
  locale: 'en' | 'ar',
  format: ReportArtifactFormat
): { fileName: string; contentType: string; ext: 'pdf' | 'xlsx' } {
  if (format === 'excel') {
    return {
      fileName: `basir-assessment-${requestCode}-${locale}.xlsx`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ext: 'xlsx',
    };
  }
  return {
    fileName: `basir-assessment-${requestCode}-${locale}.pdf`,
    contentType: 'application/pdf',
    ext: 'pdf',
  };
}

export function buildReportObjectKey(params: {
  requestId: string;
  scanId: string;
  requestCode: string;
  locale: 'en' | 'ar';
  format: ReportArtifactFormat;
}): string {
  const { fileName } = getArtifactDescriptor(params.requestCode, params.locale, params.format);
  return `public-assessments/${params.requestId}/${params.scanId}/${fileName}`;
}

export function validateArtifactBuffer(
  buffer: Buffer,
  format: ReportArtifactFormat,
  expectedSizeBytes?: number | null
): { valid: boolean; reason?: string } {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, reason: `${format.toUpperCase()} artifact buffer is empty` };
  }
  if (expectedSizeBytes !== undefined && expectedSizeBytes !== null && buffer.length !== expectedSizeBytes) {
    return {
      valid: false,
      reason: `${format.toUpperCase()} artifact size mismatch (expected ${expectedSizeBytes} bytes, got ${buffer.length})`,
    };
  }
  if (format === 'pdf') {
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return { valid: false, reason: 'PDF artifact does not have a valid %PDF- header' };
    }
  } else {
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      return { valid: false, reason: 'Excel artifact does not have a valid PK/XLSX header' };
    }
  }
  return { valid: true };
}

export class PublicReportStorageService {
  async storeAndVerifyArtifact(params: {
    requestId: string;
    scanId: string;
    requestCode: string;
    locale: 'en' | 'ar';
    format: ReportArtifactFormat;
    buffer: Buffer;
  }): Promise<StoredArtifactResult> {
    const validation = validateArtifactBuffer(params.buffer, params.format);
    if (!validation.valid) {
      throw new PublicReportStorageError(
        'REPORT_GENERATION_FAILED',
        validation.reason || `Generated ${params.format} artifact is invalid`
      );
    }

    const prisma = await getPrismaClient();
    if (!prisma) {
      throw new PublicReportStorageError('REPORT_STORAGE_FAILED', 'Database storage is not available');
    }

    const { fileName, contentType } = getArtifactDescriptor(params.requestCode, params.locale, params.format);
    const objectKey = buildReportObjectKey(params);
    const sizeBytes = params.buffer.length;
    const sha256 = computeArtifactSha256(params.buffer);

    try {
      await prisma.publicAssessmentReportArtifact.upsert({
        where: {
          requestId_format: {
            requestId: params.requestId,
            format: params.format,
          },
        },
        create: {
          requestId: params.requestId,
          scanId: params.scanId,
          format: params.format,
          objectKey,
          contentType,
          fileName,
          sizeBytes,
          sha256,
          content: new Uint8Array(params.buffer),
        },
        update: {
          scanId: params.scanId,
          objectKey,
          contentType,
          fileName,
          sizeBytes,
          sha256,
          content: new Uint8Array(params.buffer),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown database storage error';
      throw new PublicReportStorageError(
        'REPORT_STORAGE_FAILED',
        `Failed to persist ${params.format.toUpperCase()} artifact (${objectKey}): ${msg}`
      );
    }

    // Mandatory post-upload retrieval verification before caller may mark READY
    const verified = await this.retrieveVerifiedArtifact({
      requestId: params.requestId,
      scanId: params.scanId,
      format: params.format,
      expectedSizeBytes: sizeBytes,
    });

    if (verified.sha256 !== sha256) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        `Post-upload checksum mismatch for ${params.format.toUpperCase()} artifact (${objectKey})`
      );
    }

    return {
      objectKey: verified.objectKey,
      fileName: verified.fileName,
      contentType: verified.contentType,
      sizeBytes: verified.sizeBytes,
      sha256: verified.sha256,
    };
  }

  async retrieveVerifiedArtifact(params: {
    requestId: string;
    scanId?: string | null;
    format: ReportArtifactFormat;
    expectedSizeBytes?: number | null;
  }): Promise<RetrievedArtifact> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      throw new PublicReportStorageError('REPORT_RETRIEVAL_FAILED', 'Database storage is not available');
    }

    let record: {
      requestId: string;
      scanId: string;
      format: string;
      objectKey: string;
      contentType: string;
      fileName: string;
      sizeBytes: number;
      sha256: string;
      content: Uint8Array | Buffer;
    } | null = null;

    try {
      record = await prisma.publicAssessmentReportArtifact.findUnique({
        where: {
          requestId_format: {
            requestId: params.requestId,
            format: params.format,
          },
        },
        select: {
          requestId: true,
          scanId: true,
          format: true,
          objectKey: true,
          contentType: true,
          fileName: true,
          sizeBytes: true,
          sha256: true,
          content: true,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown retrieval error';
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        `Failed to query ${params.format.toUpperCase()} artifact from durable storage: ${msg}`
      );
    }

    if (!record) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        `${params.format.toUpperCase()} artifact not found in durable storage for request ${params.requestId}`
      );
    }

    if (record.requestId !== params.requestId) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        `${params.format.toUpperCase()} artifact requestId mismatch`
      );
    }

    if (params.scanId && record.scanId !== params.scanId) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        `${params.format.toUpperCase()} artifact scanId mismatch (expected ${params.scanId}, got ${record.scanId})`
      );
    }

    const buffer = Buffer.isBuffer(record.content) ? record.content : Buffer.from(record.content);
    const validation = validateArtifactBuffer(
      buffer,
      params.format,
      params.expectedSizeBytes ?? record.sizeBytes
    );
    if (!validation.valid) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        validation.reason || `${params.format.toUpperCase()} artifact failed validation`
      );
    }

    const actualSha256 = computeArtifactSha256(buffer);
    if (actualSha256 !== record.sha256) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        `${params.format.toUpperCase()} artifact SHA-256 integrity check failed`
      );
    }

    return {
      requestId: record.requestId,
      scanId: record.scanId,
      format: params.format,
      objectKey: record.objectKey,
      fileName: record.fileName,
      contentType: record.contentType,
      sizeBytes: buffer.length,
      sha256: actualSha256,
      buffer,
    };
  }

  async hasValidArtifact(
    requestId: string,
    format: ReportArtifactFormat,
    scanId?: string | null,
    expectedSizeBytes?: number | null
  ): Promise<boolean> {
    try {
      await this.retrieveVerifiedArtifact({
        requestId,
        scanId,
        format,
        expectedSizeBytes,
      });
      return true;
    } catch {
      return false;
    }
  }

  async storePageEvidenceScreenshot(params: {
    requestId?: string | null;
    scanId: string;
    pageNumber: number;
    buffer: Buffer;
  }): Promise<{ objectKey: string; sizeBytes: number; sha256: string }> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      throw new PublicReportStorageError('REPORT_STORAGE_FAILED', 'Database storage is not available');
    }
    if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
      throw new PublicReportStorageError('REPORT_STORAGE_FAILED', 'Evidence screenshot buffer is empty');
    }

    const objectKey = `public-evidence/${params.scanId}/page-${params.pageNumber}.png`;
    const sha256 = computeArtifactSha256(params.buffer);
    const sizeBytes = params.buffer.length;

    await prisma.publicAssessmentEvidenceArtifact.upsert({
      where: {
        scanId_pageNumber: {
          scanId: params.scanId,
          pageNumber: params.pageNumber,
        },
      },
      create: {
        requestId: params.requestId ?? null,
        scanId: params.scanId,
        pageNumber: params.pageNumber,
        objectKey,
        contentType: 'image/png',
        sizeBytes,
        sha256,
        content: new Uint8Array(params.buffer),
      },
      update: {
        ...(params.requestId ? { requestId: params.requestId } : {}),
        objectKey,
        contentType: 'image/png',
        sizeBytes,
        sha256,
        content: new Uint8Array(params.buffer),
      },
    });

    return { objectKey, sizeBytes, sha256 };
  }

  async retrievePageEvidenceScreenshot(params: {
    scanId: string;
    pageNumber: number;
    requestId?: string | null;
  }): Promise<{ buffer: Buffer; contentType: string; sizeBytes: number; objectKey: string }> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      throw new PublicReportStorageError('REPORT_RETRIEVAL_FAILED', 'Database storage is not available');
    }

    const record = await prisma.publicAssessmentEvidenceArtifact.findUnique({
      where: {
        scanId_pageNumber: {
          scanId: params.scanId,
          pageNumber: params.pageNumber,
        },
      },
      select: {
        requestId: true,
        scanId: true,
        pageNumber: true,
        objectKey: true,
        contentType: true,
        sizeBytes: true,
        sha256: true,
        content: true,
      },
    });

    if (!record) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        `Evidence screenshot not found for scan ${params.scanId} page ${params.pageNumber}`
      );
    }

    if (params.requestId && record.requestId && record.requestId !== params.requestId) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        'Evidence screenshot does not belong to this assessment request'
      );
    }

    const buffer = Buffer.isBuffer(record.content) ? record.content : Buffer.from(record.content);
    if (buffer.length !== record.sizeBytes || computeArtifactSha256(buffer) !== record.sha256) {
      throw new PublicReportStorageError(
        'REPORT_RETRIEVAL_FAILED',
        `Evidence screenshot integrity check failed for scan ${params.scanId} page ${params.pageNumber}`
      );
    }

    return {
      buffer,
      contentType: record.contentType || 'image/png',
      sizeBytes: buffer.length,
      objectKey: record.objectKey,
    };
  }
}

export const publicReportStorage = new PublicReportStorageService();
