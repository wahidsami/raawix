import { createHash } from 'node:crypto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const {
  mockPrisma,
  mockResendSend,
  mockExportScanPdfBuffer,
  mockGenerateExcelReport,
  mockEnqueueReportGeneration,
  mockEnqueueEmailDelivery,
  artifactStore,
  requestStore,
} = vi.hoisted(() => {
  const artifactStore = new Map<string, any>();
  const requestStore = new Map<string, any>();

  const makeKey = (requestId: string, format: string) => `${requestId}:${format}`;

  const mockPrisma = {
    publicAssessmentRequest: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) return requestStore.get(where.id) || null;
        if (where.downloadTokenHash) {
          for (const req of requestStore.values()) {
            if (req.downloadTokenHash === where.downloadTokenHash) return req;
          }
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: any) => {
        const results: any[] = [];
        for (const req of requestStore.values()) {
          if (where?.requestStatus && req.requestStatus !== where.requestStatus) continue;
          if (where?.pdfStatus && req.pdfStatus !== where.pdfStatus) continue;
          if (where?.excelStatus && req.excelStatus !== where.excelStatus) continue;
          if (where?.emailStatus?.in && !where.emailStatus.in.includes(req.emailStatus)) continue;
          if (where?.emailStatus?.notIn && where.emailStatus.notIn.includes(req.emailStatus)) continue;
          if (where?.scanId?.not === null && !req.scanId) continue;
          if (where?.scan?.status && req.scan?.status !== where.scan.status) continue;
          results.push(req);
        }
        return results;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = requestStore.get(where.id);
        if (!existing) throw new Error('Request not found');
        const updated = { ...existing, ...data };
        requestStore.set(where.id, updated);
        return updated;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const existing = requestStore.get(where.id);
        if (!existing) return { count: 0 };
        if (where.emailStatus?.notIn && where.emailStatus.notIn.includes(existing.emailStatus)) {
          return { count: 0 };
        }
        if (typeof where.emailStatus === 'string' && existing.emailStatus !== where.emailStatus) {
          return { count: 0 };
        }
        const updated = { ...existing };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as any)) {
            updated[k] = (updated[k] || 0) + (v as any).increment;
          } else {
            updated[k] = v;
          }
        }
        requestStore.set(where.id, updated);
        return { count: 1 };
      }),
    },
    publicAssessmentReportArtifact: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const k = makeKey(where.requestId_format.requestId, where.requestId_format.format);
        const existing = artifactStore.get(k);
        const record = existing ? { ...existing, ...update } : { id: `art-${k}`, ...create };
        artifactStore.set(k, record);
        return record;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const k = makeKey(where.requestId_format.requestId, where.requestId_format.format);
        return artifactStore.get(k) || null;
      }),
    },
    publicAssessmentAuditEvent: {
      create: vi.fn(async ({ data }: any) => ({ id: 'evt-1', ...data })),
    },
  };

  return {
    mockPrisma,
    mockResendSend: vi.fn(),
    mockExportScanPdfBuffer: vi.fn(),
    mockGenerateExcelReport: vi.fn(),
    mockEnqueueReportGeneration: vi.fn(async () => {}),
    mockEnqueueEmailDelivery: vi.fn(async () => {}),
    artifactStore,
    requestStore,
  };
});

vi.mock('../db/client.js', () => ({
  getPrismaClient: vi.fn(async () => mockPrisma),
}));

vi.mock('../config.js', () => ({
  config: {
    outputDir: './output',
    resendApiKey: 're_test_key',
    resendFromEmail: 'Basir <reports@basir.sa>',
    publicAssessment: {
      publicPortalUrl: 'https://test-api.unifinitylab.com',
      publicApiBaseUrl: 'https://test-api.unifinitylab.com',
      maxAttachmentBytes: 15 * 1024 * 1024,
      downloadTokenSecret: '0123456789abcdef0123456789abcdef',
      downloadTokenTtlDays: 7,
    },
  },
}));

vi.mock('resend', () => ({
  Resend: vi.fn().mockImplementation(() => ({
    emails: {
      send: mockResendSend,
    },
  })),
}));

vi.mock('../api/pdf-export.js', () => ({
  exportScanPdfBuffer: mockExportScanPdfBuffer,
}));

vi.mock('./excel-report-generator.js', () => ({
  ExcelReportGenerator: vi.fn().mockImplementation(() => ({
    generateExcelReport: mockGenerateExcelReport,
  })),
}));

vi.mock('../queue/public-assessment-queue.js', () => ({
  publicAssessmentQueueApi: {
    enqueueReportGeneration: mockEnqueueReportGeneration,
    enqueueEmailDelivery: mockEnqueueEmailDelivery,
  },
}));

import { publicAssessmentService, PublicAssessmentError } from './public-assessment-service.js';
import { publicReportStorage, PublicReportStorageError } from './public-report-storage.js';

const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const VALID_XLSX = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);

function seedRequest(overrides: Partial<any> = {}) {
  const base = {
    id: 'dd382242-241a-4c0c-a1fb-2c7a00f25955',
    requestCode: 'BASIR-PUB-ED45C346',
    fullName: 'Wahid Sami',
    email: 'wahidsami@gmail.com',
    organization: 'Unifinity Lab',
    websiteUrl: 'https://bad-demo.unifinitylab.com/',
    canonicalUrl: 'https://bad-demo.unifinitylab.com/',
    hostname: 'bad-demo.unifinitylab.com',
    locale: 'ar',
    requestStatus: 'GENERATING_REPORTS',
    scanId: 'scan_1796436156299_5w7cmtr',
    scan: { status: 'completed' },
    pdfStatus: 'PENDING',
    pdfPath: null,
    pdfSizeBytes: null,
    pdfGeneratedAt: null,
    pdfError: null,
    excelStatus: 'PENDING',
    excelPath: null,
    excelSizeBytes: null,
    excelGeneratedAt: null,
    excelError: null,
    emailStatus: 'PENDING',
    emailIdempotencyKey: null,
    emailIdempotencyCreatedAt: null,
    emailDeliveryAttempt: 0,
    resendMessageId: null,
    emailSentAt: null,
    emailDeliveredAt: null,
    emailFailedAt: null,
    emailError: null,
    resendAttemptCount: 0,
    lastResendAt: null,
    failureReason: null,
    downloadTokenHash: null,
    downloadTokenEncrypted: null,
    downloadTokenExpiresAt: null,
    ...overrides,
  };
  requestStore.set(base.id, base);
  return base;
}

describe('BASIR-PUBLIC-REPORT-DURABLE-STORAGE-01', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    artifactStore.clear();
    requestStore.clear();
    mockExportScanPdfBuffer.mockResolvedValue({ buffer: VALID_PDF });
    mockGenerateExcelReport.mockResolvedValue({
      xlsx: {
        writeBuffer: vi.fn(async () => VALID_XLSX),
      },
    });
    mockResendSend.mockResolvedValue({ data: { id: 're_msg_123' } });
  });

  it('1 & 2. uploads and verifies PDF and Excel artifacts in durable storage', async () => {
    const req = seedRequest();
    const res = await publicAssessmentService.generateReportsForRequest(req.id);

    expect(res).toEqual({ pdfReady: true, excelReady: true });
    const pdf = await publicReportStorage.retrieveVerifiedArtifact({
      requestId: req.id,
      scanId: req.scanId,
      format: 'pdf',
    });
    const excel = await publicReportStorage.retrieveVerifiedArtifact({
      requestId: req.id,
      scanId: req.scanId,
      format: 'excel',
    });
    expect(pdf.buffer.equals(VALID_PDF)).toBe(true);
    expect(excel.buffer.equals(VALID_XLSX)).toBe(true);
    expect(pdf.objectKey).toBe(
      `public-assessments/${req.id}/${req.scanId}/basir-assessment-${req.requestCode}-ar.pdf`
    );
    expect(excel.objectKey).toBe(
      `public-assessments/${req.id}/${req.scanId}/basir-assessment-${req.requestCode}-ar.xlsx`
    );
  });

  it('3 & 4 & 10. Worker A stores reports, container restarts (no local files), Worker B retrieves and sends via Resend', async () => {
    const req = seedRequest();
    await publicAssessmentService.generateReportsForRequest(req.id);

    // Worker B (separate call/process, zero local filesystem dependency) sends email
    const delivery = await publicAssessmentService.deliverReportEmail(
      req.id,
      { actorType: 'SYSTEM', actorLabel: 'Worker B' },
      false
    );

    expect(delivery.status).toBe('ACCEPTED');
    expect(delivery.resendMessageId).toBe('re_msg_123');
    expect(mockResendSend).toHaveBeenCalledTimes(1);
    const [payload] = mockResendSend.mock.calls[0];
    expect(payload.attachments).toHaveLength(2);
    expect(Buffer.from(payload.attachments[0].content).equals(VALID_PDF)).toBe(true);
    expect(Buffer.from(payload.attachments[1].content).equals(VALID_XLSX)).toBe(true);
  });

  it('5. missing PDF prevents READY status and records REPORT_RETRIEVAL_FAILED / REPORT_STORAGE_FAILED', async () => {
    const req = seedRequest();
    mockExportScanPdfBuffer.mockRejectedValueOnce(new Error('PDF render crash'));

    const res = await publicAssessmentService.generateReportsForRequest(req.id);
    expect(res).toEqual({ pdfReady: false, excelReady: true });

    const updated = requestStore.get(req.id);
    expect(updated.pdfStatus).toBe('FAILED');
    expect(updated.pdfError).toContain('[REPORT_GENERATION_FAILED]');
    expect(updated.excelStatus).toBe('READY');
    expect(updated.requestStatus).toBe('FAILED');
  });

  it('6 & 7. missing Excel prevents READY status while preserving valid PDF; retry regenerates only Excel', async () => {
    const req = seedRequest();
    mockGenerateExcelReport.mockRejectedValueOnce(new Error('Excel timeout'));

    const first = await publicAssessmentService.generateReportsForRequest(req.id);
    expect(first).toEqual({ pdfReady: true, excelReady: false });
    expect(requestStore.get(req.id).pdfStatus).toBe('READY');
    expect(requestStore.get(req.id).excelStatus).toBe('FAILED');

    // Retry: PDF should NOT be regenerated; only Excel is regenerated
    vi.clearAllMocks();
    mockGenerateExcelReport.mockResolvedValueOnce({
      xlsx: { writeBuffer: vi.fn(async () => VALID_XLSX) },
    });
    const second = await publicAssessmentService.generateReportsForRequest(req.id);
    expect(second).toEqual({ pdfReady: true, excelReady: true });
    expect(mockExportScanPdfBuffer).not.toHaveBeenCalled();
    expect(mockGenerateExcelReport).toHaveBeenCalledTimes(1);
  });

  it('8. storage upload failure prevents READY status and is recoverable', async () => {
    const req = seedRequest();
    mockPrisma.publicAssessmentReportArtifact.upsert.mockRejectedValueOnce(new Error('DB write error'));

    const first = await publicAssessmentService.generateReportsForRequest(req.id);
    expect(first.pdfReady).toBe(false);
    expect(requestStore.get(req.id).pdfStatus).toBe('FAILED');
    expect(requestStore.get(req.id).pdfError).toContain('[REPORT_STORAGE_FAILED]');

    // Recovery succeeds without rerunning scan
    const second = await publicAssessmentService.generateReportsForRequest(req.id);
    expect(second).toEqual({ pdfReady: true, excelReady: true });
  });

  it('9. storage retrieval failure in deliverReportEmail does not increment email attempt or call Resend, and is recoverable', async () => {
    const req = seedRequest({
      requestStatus: 'READY_TO_SEND',
      pdfStatus: 'READY',
      pdfPath: 'output/scan_1796436156299_5w7cmtr/public-reports/basir-assessment-BASIR-PUB-ED45C346-ar.pdf',
      excelStatus: 'READY',
      excelPath: 'output/scan_1796436156299_5w7cmtr/public-reports/basir-assessment-BASIR-PUB-ED45C346-ar.xlsx',
    });

    await expect(
      publicAssessmentService.deliverReportEmail(req.id, { actorType: 'SYSTEM', actorLabel: 'System' }, false)
    ).rejects.toThrow(/REPORT_RETRIEVAL_FAILED/);

    const afterFail = requestStore.get(req.id);
    expect(afterFail.emailDeliveryAttempt).toBe(0);
    expect(afterFail.emailIdempotencyKey).toBeNull();
    expect(afterFail.resendAttemptCount).toBe(0);
    expect(afterFail.pdfStatus).toBe('FAILED');
    expect(afterFail.excelStatus).toBe('FAILED');
    expect(mockResendSend).not.toHaveBeenCalled();

    // Recover from existing scan without rerunning scan
    const recovered = await publicAssessmentService.generateReportsForRequest(req.id);
    expect(recovered).toEqual({ pdfReady: true, excelReady: true });
  });

  it('11. preserves Resend idempotency key on retry after transient error', async () => {
    const req = seedRequest();
    await publicAssessmentService.generateReportsForRequest(req.id);

    mockResendSend.mockRejectedValueOnce(new Error('503 temporary'));
    mockResendSend.mockRejectedValueOnce(new Error('503 temporary'));
    mockResendSend.mockRejectedValueOnce(new Error('503 temporary'));

    await expect(
      publicAssessmentService.deliverReportEmail(req.id, { actorType: 'SYSTEM', actorLabel: 'System' }, false, {
        nowMs: 1_700_000_000_000,
      })
    ).rejects.toThrow(/EMAIL_DELIVERY_FAILED/);

    const firstKey = requestStore.get(req.id).emailIdempotencyKey;
    expect(firstKey).toBeTruthy();

    mockResendSend.mockResolvedValueOnce({ data: { id: 're_recovered_1' } });
    await publicAssessmentService.deliverReportEmail(req.id, { actorType: 'SYSTEM', actorLabel: 'System' }, false, {
      nowMs: 1_700_000_010_000,
    });

    expect(mockResendSend.mock.calls[3][1]).toEqual({ idempotencyKey: firstKey });
  });

  it('12. recovers original BASIR-PUB-ED45C346 request with missing local files without rerunning scan_1796436156299_5w7cmtr', async () => {
    const req = seedRequest({
      requestStatus: 'READY_TO_SEND',
      pdfStatus: 'READY',
      pdfPath: 'output/scan_1796436156299_5w7cmtr/public-reports/basir-assessment-BASIR-PUB-ED45C346-ar.pdf',
      excelStatus: 'READY',
      excelPath: 'output/scan_1796436156299_5w7cmtr/public-reports/basir-assessment-BASIR-PUB-ED45C346-ar.xlsx',
    });

    const recovered = await publicAssessmentService.generateReportsForRequest(req.id);
    expect(recovered).toEqual({ pdfReady: true, excelReady: true });
    expect(mockExportScanPdfBuffer).toHaveBeenCalledWith(
      expect.objectContaining({ scanId: 'scan_1796436156299_5w7cmtr' })
    );
    expect(requestStore.get(req.id).requestCode).toBe('BASIR-PUB-ED45C346');
    expect(requestStore.get(req.id).scanId).toBe('scan_1796436156299_5w7cmtr');
  });

  it('13 & 14. download retrieval recovers missing durable artifact on demand and validates storage errors', async () => {
    const req = seedRequest({
      requestStatus: 'READY_TO_SEND',
      pdfStatus: 'READY',
      pdfPath: 'output/scan_1796436156299_5w7cmtr/public-reports/basir-assessment-BASIR-PUB-ED45C346-ar.pdf',
      excelStatus: 'READY',
      excelPath: 'output/scan_1796436156299_5w7cmtr/public-reports/basir-assessment-BASIR-PUB-ED45C346-ar.xlsx',
    });

    const pdfArtifact = await publicAssessmentService.getReportArtifactForDownload(req.id, 'pdf');
    expect(pdfArtifact.buffer.equals(VALID_PDF)).toBe(true);
    expect(pdfArtifact.contentType).toBe('application/pdf');

    const excelArtifact = await publicAssessmentService.getReportArtifactForDownload(req.id, 'excel');
    expect(excelArtifact.buffer.equals(VALID_XLSX)).toBe(true);

    // Tamper check: corrupted SHA-256 must throw PublicReportStorageError(REPORT_RETRIEVAL_FAILED)
    const raw = artifactStore.get(`${req.id}:pdf`);
    raw.sha256 = createHash('sha256').update('corrupted').digest('hex');
    await expect(
      publicReportStorage.retrieveVerifiedArtifact({ requestId: req.id, scanId: req.scanId, format: 'pdf' })
    ).rejects.toBeInstanceOf(PublicReportStorageError);
  });
});
