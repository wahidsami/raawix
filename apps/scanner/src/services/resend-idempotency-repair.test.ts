import { createHash } from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { config } from '../config.js';
import {
  PublicAssessmentService,
  RESEND_IDEMPOTENCY_WINDOW_MS,
  encryptDownloadToken,
  decryptDownloadToken,
} from './public-assessment-service.js';

import { publicReportStorage } from './public-report-storage.js';

const sendMock = vi.fn();

vi.mock('resend', () => ({
  Resend: vi.fn().mockImplementation(() => ({
    emails: {
      send: sendMock,
    },
  })),
}));

const mockPrisma: any = {
  publicAssessmentRequest: {
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  publicAssessmentAuditEvent: {
    create: vi.fn(),
  },
};

vi.mock('../db/client.js', () => ({
  getPrismaClient: vi.fn(async () => mockPrisma),
}));

describe('BASIR-RESEND-IDEMPOTENCY-REPAIR-01', () => {
  const service = new PublicAssessmentService();
  const baseRequest = {
    id: 'req-idemp-1',
    requestCode: 'BASIR-PUB-IDEMP1',
    fullName: 'Sara',
    email: 'sara@example.com',
    websiteUrl: 'https://example.com',
    hostname: 'example.com',
    locale: 'en',
    pdfStatus: 'READY',
    excelStatus: 'READY',
    pdfPath: '/tmp/report.pdf',
    excelPath: '/tmp/report.xlsx',
    emailStatus: 'PENDING',
    emailIdempotencyKey: null,
    emailIdempotencyCreatedAt: null,
    emailDeliveryAttempt: 0,
    resendMessageId: null,
    downloadTokenHash: null,
    downloadTokenEncrypted: null,
    downloadTokenExpiresAt: null,
    lastResendAt: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (config as any).resendApiKey = 're_test_key';
    (config as any).resendFromEmail = 'reports@basir.unifinitylab.com';
    mockPrisma.publicAssessmentRequest.update.mockResolvedValue({});
    mockPrisma.publicAssessmentRequest.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.publicAssessmentAuditEvent.create.mockResolvedValue({});
    vi.spyOn(publicReportStorage, 'retrieveVerifiedArtifact').mockImplementation(async ({ requestId, scanId, format }) => {
      const req = mockPrisma.publicAssessmentRequest.findUnique.mock.results.at(-1)?.value;
      const resolved = req ? await req : null;
      const isOversized = String(resolved?.pdfPath || '').includes('oversized');
      const buf = isOversized
        ? Buffer.alloc(10 * 1024 * 1024, 1)
        : format === 'pdf'
          ? Buffer.from('%PDF-1.4\nsmall')
          : Buffer.from([0x50, 0x4b, 0x03, 0x04]);
      return {
        requestId,
        scanId: scanId || 'scan_1',
        format,
        objectKey: `public-assessments/${requestId}/scan_1/report.${format === 'excel' ? 'xlsx' : 'pdf'}`,
        fileName: `report.${format === 'excel' ? 'xlsx' : 'pdf'}`,
        contentType: format === 'excel' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf',
        sizeBytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
        buffer: buf,
      };
    });
  });

  it('1 & 2. persists idempotencyKey BEFORE calling Resend and passes native { idempotencyKey } option', async () => {
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({ ...baseRequest });
    sendMock.mockResolvedValue({ data: { id: 're_msg_1' } });

    const res = await service.deliverReportEmail(
      baseRequest.id,
      { actorType: 'SYSTEM', actorLabel: 'System' },
      false
    );

    expect(res).toEqual({ resendMessageId: 're_msg_1', status: 'ACCEPTED' });
    // First updateMany claims SENDING + emailIdempotencyKey BEFORE sendMock
    expect(mockPrisma.publicAssessmentRequest.updateMany).toHaveBeenCalledTimes(2);
    const claimCall = mockPrisma.publicAssessmentRequest.updateMany.mock.calls[0][0];
    const persistedKey = claimCall.data.emailIdempotencyKey;
    expect(persistedKey).toMatch(/^basir-pub-req-idemp-1-att-1-/);
    expect(claimCall.data.emailStatus).toBe('SENDING');

    // Resend called with native second arg { idempotencyKey }
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0][1]).toEqual({ idempotencyKey: persistedKey });
  });

  it('3 & 4. crash recovery from SENDING (or retry from FAILED) within 24h reuses exact same idempotencyKey', async () => {
    const nowMs = Date.now();
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({
      ...baseRequest,
      emailStatus: 'SENDING',
      emailIdempotencyKey: 'basir-pub-req-idemp-1-att-1-deadbeef',
      emailIdempotencyCreatedAt: new Date(nowMs - 60_000),
      emailDeliveryAttempt: 1,
    });
    sendMock.mockResolvedValue({ data: { id: 're_msg_recovered' } });

    const res = await service.deliverReportEmail(
      baseRequest.id,
      { actorType: 'SYSTEM', actorLabel: 'System' },
      false,
      { nowMs }
    );

    expect(res).toEqual({ resendMessageId: 're_msg_recovered', status: 'ACCEPTED' });
    expect(sendMock.mock.calls[0][1]).toEqual({
      idempotencyKey: 'basir-pub-req-idemp-1-att-1-deadbeef',
    });
  });

  it('5, 6 & 14. oversized-report download token is persisted, encrypted, reused across retries, and matches SHA-256 hash', async () => {
    const nowMs = Date.now();
    // Initial oversized send
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValueOnce({
      ...baseRequest,
      pdfPath: '/tmp/oversized.pdf',
      excelPath: '/tmp/oversized.xlsx',
    });
    sendMock.mockResolvedValue({ data: { id: 're_oversized_1' } });

    await service.deliverReportEmail(
      baseRequest.id,
      { actorType: 'SYSTEM', actorLabel: 'System' },
      false,
      { nowMs }
    );

    const claimData = mockPrisma.publicAssessmentRequest.updateMany.mock.calls[0][0].data;
    expect(claimData.downloadTokenHash).toBeTruthy();
    expect(claimData.downloadTokenEncrypted).toBeTruthy();
    const decrypted = decryptDownloadToken(claimData.downloadTokenEncrypted);
    expect(decrypted).toBeTruthy();
    expect(createHash('sha256').update(decrypted!).digest('hex')).toBe(claimData.downloadTokenHash);
    const firstHtml = sendMock.mock.calls[0][0].html;
    expect(firstHtml).toContain(decrypted!);

    // Retry with same encrypted token -> exact same HTML link & token
    sendMock.mockClear();
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValueOnce({
      ...baseRequest,
      pdfPath: '/tmp/oversized.pdf',
      excelPath: '/tmp/oversized.xlsx',
      emailStatus: 'FAILED',
      emailIdempotencyKey: claimData.emailIdempotencyKey,
      emailIdempotencyCreatedAt: claimData.emailIdempotencyCreatedAt,
      emailDeliveryAttempt: 1,
      downloadTokenHash: claimData.downloadTokenHash,
      downloadTokenEncrypted: claimData.downloadTokenEncrypted,
      downloadTokenExpiresAt: claimData.downloadTokenExpiresAt,
    });

    await service.deliverReportEmail(
      baseRequest.id,
      { actorType: 'SYSTEM', actorLabel: 'System' },
      false,
      { nowMs: nowMs + 10_000 }
    );

    expect(sendMock.mock.calls[0][0].html).toBe(firstHtml);
    expect(sendMock.mock.calls[0][1]).toEqual({ idempotencyKey: claimData.emailIdempotencyKey });
  });

  it('8 & 9. manual resend generates a NEW idempotencyKey and records staff actor identity', async () => {
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({
      ...baseRequest,
      emailStatus: 'ACCEPTED',
      emailIdempotencyKey: 'basir-pub-req-idemp-1-att-1-oldkey',
      emailIdempotencyCreatedAt: new Date(),
      emailDeliveryAttempt: 1,
    });
    sendMock.mockResolvedValue({ data: { id: 're_msg_manual_2' } });

    await service.deliverReportEmail(
      baseRequest.id,
      { actorType: 'STAFF', actorId: 'staff-42', actorLabel: 'staff@basir.sa' },
      true
    );

    const newKey = sendMock.mock.calls[0][1].idempotencyKey;
    expect(newKey).not.toBe('basir-pub-req-idemp-1-att-1-oldkey');
    expect(newKey).toMatch(/^basir-pub-req-idemp-1-att-2-/);
    expect(mockPrisma.publicAssessmentAuditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'MANUAL_RESEND_REQUESTED',
          actorType: 'STAFF',
          actorId: 'staff-42',
          actorLabel: 'staff@basir.sa',
        }),
      })
    );
  });

  it('10. expired >24h idempotency window transitions SENDING to RECONCILIATION_REQUIRED without sending', async () => {
    const nowMs = Date.now();
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({
      ...baseRequest,
      emailStatus: 'SENDING',
      emailIdempotencyKey: 'basir-pub-req-idemp-1-att-1-expired',
      emailIdempotencyCreatedAt: new Date(nowMs - RESEND_IDEMPOTENCY_WINDOW_MS - 60_000),
      emailDeliveryAttempt: 1,
    });

    const res = await service.deliverReportEmail(
      baseRequest.id,
      { actorType: 'SYSTEM', actorLabel: 'System' },
      false,
      { nowMs }
    );

    expect(res.status).toBe('RECONCILIATION_REQUIRED');
    expect(sendMock).not.toHaveBeenCalled();
    expect(mockPrisma.publicAssessmentRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: baseRequest.id, emailStatus: 'SENDING' },
        data: expect.objectContaining({ emailStatus: 'RECONCILIATION_REQUIRED' }),
      })
    );
    expect(mockPrisma.publicAssessmentAuditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'EMAIL_RECONCILIATION_REQUIRED' }),
      })
    );
  });

  it('11. concurrent worker claim failure (count === 0) throws 409 and prevents duplicate send', async () => {
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({ ...baseRequest });
    mockPrisma.publicAssessmentRequest.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      service.deliverReportEmail(baseRequest.id, { actorType: 'SYSTEM', actorLabel: 'System' }, false)
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(sendMock).not.toHaveBeenCalled();
  });

  it('12 & failed API. failed Resend API updates FAILED preserving key and never overwrites DELIVERED/BOUNCED', async () => {
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({ ...baseRequest });
    sendMock.mockResolvedValue({ error: { message: 'Resend temporary 500' } });

    await expect(
      service.deliverReportEmail(baseRequest.id, { actorType: 'SYSTEM', actorLabel: 'System' }, false)
    ).rejects.toMatchObject({ statusCode: 502 });

    const failUpdate = mockPrisma.publicAssessmentRequest.updateMany.mock.calls[1][0];
    expect(failUpdate.where).toEqual({
      id: baseRequest.id,
      emailStatus: { notIn: ['DELIVERED', 'BOUNCED'] },
    });
    expect(failUpdate.data.emailStatus).toBe('FAILED');
  });

  it('encryptDownloadToken / decryptDownloadToken rejects tampered ciphertext', () => {
    const enc = encryptDownloadToken('secret-token-123');
    expect(decryptDownloadToken(enc)).toBe('secret-token-123');
    expect(decryptDownloadToken(enc + 'ff')).toBeNull();
  });
});
