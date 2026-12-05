import { createHmac } from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  PublicAssessmentService,
  PublicAssessmentError,
  verifyResendWebhookSignature,
} from './public-assessment-service.js';

const mockPrisma: any = {
  publicAssessmentRequest: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn(),
    update: vi.fn(),
  },
  publicAssessmentAuditEvent: {
    create: vi.fn(),
    findFirst: vi.fn(),
  },
};

vi.mock('../db/client.js', () => ({
  getPrismaClient: vi.fn(async () => mockPrisma),
}));

describe('BASIR-PUBLIC-ASSESSMENT-PORTAL-01: PublicAssessmentService & Webhook Security', () => {
  const service = new PublicAssessmentService();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects invalid email, missing consent, and SSRF localhost/private URLs', async () => {
    const queueScan = vi.fn();

    await expect(
      service.submitRequest(
        {
          fullName: 'Alice',
          email: 'not-an-email',
          websiteUrl: 'https://example.com',
          consentAccepted: true,
        },
        queueScan
      )
    ).rejects.toThrow(PublicAssessmentError);

    await expect(
      service.submitRequest(
        {
          fullName: 'Alice',
          email: 'alice@example.com',
          websiteUrl: 'https://example.com',
          consentAccepted: false,
        },
        queueScan
      )
    ).rejects.toThrow(/consent/i);

    await expect(
      service.submitRequest(
        {
          fullName: 'Alice',
          email: 'alice@example.com',
          websiteUrl: 'http://127.0.0.1:3001/admin',
          consentAccepted: true,
        },
        queueScan
      )
    ).rejects.toThrow(/not eligible/i);

    await expect(
      service.submitRequest(
        {
          fullName: 'Alice',
          email: 'alice@example.com',
          websiteUrl: 'http://169.254.169.254/latest/meta-data',
          consentAccepted: true,
        },
        queueScan
      )
    ).rejects.toThrow(/not eligible/i);

    expect(queueScan).not.toHaveBeenCalled();
  });

  it('creates persistent request and queues ON_THE_FLY / PUBLIC_ASSESSMENT scan with screenshots & no AI Vision', async () => {
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue(null);
    mockPrisma.publicAssessmentRequest.findFirst.mockResolvedValue(null);
    mockPrisma.publicAssessmentRequest.create.mockImplementation(async ({ data }: any) => ({
      id: 'req-uuid-1',
      ...data,
    }));
    mockPrisma.publicAssessmentRequest.update.mockResolvedValue({});
    mockPrisma.publicAssessmentAuditEvent.create.mockResolvedValue({});

    const queueScan = vi.fn().mockResolvedValue('scan_pub_123');

    const res = await service.submitRequest(
      {
        fullName: 'Noura Al-Mansour',
        email: 'noura@example.org',
        organization: 'Example Org',
        websiteUrl: 'https://example.org',
        consentAccepted: true,
        locale: 'ar',
        idempotencyKey: 'idem-1',
        clientIp: '203.0.113.10',
      },
      queueScan
    );

    expect(res.requestCode).toMatch(/^BASIR-PUB-/);
    expect(res.status).toBe('QUEUED');
    expect(queueScan).toHaveBeenCalledWith(
      expect.objectContaining({
        seedUrl: 'https://example.org',
        maxPages: 5,
        maxDepth: 1,
        scanPipeline: expect.objectContaining({
          layer1: true,
          layer2: true,
          layer3: false,
          analysisAgent: false,
          screenshotMode: 'full',
          disableAiVision: true,
        }),
      })
    );
    expect(mockPrisma.publicAssessmentAuditEvent.create).toHaveBeenCalledTimes(2);
  });

  it('handles duplicate idempotencyKey without queueing duplicate scan', async () => {
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({
      id: 'req-existing',
      requestCode: 'BASIR-PUB-EXIST1',
      requestStatus: 'QUEUED',
    });

    const queueScan = vi.fn();
    const res = await service.submitRequest(
      {
        fullName: 'Noura',
        email: 'noura@example.org',
        websiteUrl: 'https://example.org',
        consentAccepted: true,
        idempotencyKey: 'idem-dup',
      },
      queueScan
    );

    expect(res.duplicate).toBe(true);
    expect(res.requestCode).toBe('BASIR-PUB-EXIST1');
    expect(queueScan).not.toHaveBeenCalled();
  });

  it('verifies Resend Svix webhook HMAC-SHA256 signatures and rejects invalid/stale ones', () => {
    const secretRaw = Buffer.from('test-webhook-secret-key-123456').toString('base64');
    const secret = `whsec_${secretRaw}`;
    const rawBody = JSON.stringify({ type: 'email.delivered', data: { email_id: 're_123' } });
    const svixId = 'msg_abc123';
    const nowSec = Math.floor(Date.now() / 1000);
    const svixTimestamp = String(nowSec);
    const sig = createHmac('sha256', Buffer.from(secretRaw, 'base64'))
      .update(`${svixId}.${svixTimestamp}.${rawBody}`)
      .digest('base64');

    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        secret,
        nowMs: nowSec * 1000,
      })
    ).toBe(true);

    // Tampered body
    expect(
      verifyResendWebhookSignature({
        rawBody: rawBody + ' ',
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        secret,
        nowMs: nowSec * 1000,
      })
    ).toBe(false);

    // Stale timestamp (> 5 min)
    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        secret,
        nowMs: (nowSec + 600) * 1000,
      })
    ).toBe(false);
  });

  it('deduplicates Resend webhook events and updates delivery/bounce status', async () => {
    mockPrisma.publicAssessmentRequest.findFirst.mockResolvedValue({
      id: 'req-1',
      resendMessageId: 're_123',
      emailFailedAt: null,
    });
    mockPrisma.publicAssessmentAuditEvent.findFirst.mockResolvedValueOnce({ id: 'ev-dup' });

    const dupRes = await service.handleResendWebhookEvent({
      svixId: 'svix-1',
      eventType: 'email.delivered',
      emailId: 're_123',
    });
    expect(dupRes).toEqual({ handled: true, duplicate: true });
    expect(mockPrisma.publicAssessmentRequest.update).not.toHaveBeenCalled();

    mockPrisma.publicAssessmentAuditEvent.findFirst.mockResolvedValueOnce(null);
    const deliveredRes = await service.handleResendWebhookEvent({
      svixId: 'svix-2',
      eventType: 'email.delivered',
      emailId: 're_123',
    });
    expect(deliveredRes).toEqual({ handled: true });
    expect(mockPrisma.publicAssessmentRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'req-1' },
        data: expect.objectContaining({
          emailStatus: 'DELIVERED',
          requestStatus: 'DELIVERED',
        }),
      })
    );
  });

  it('blocks manual resend if PDF or Excel report is not READY', async () => {
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      pdfStatus: 'READY',
      excelStatus: 'FAILED',
      pdfPath: '/tmp/a.pdf',
      excelPath: null,
    });

    await expect(
      service.deliverReportEmail(
        'req-1',
        { actorType: 'STAFF', actorId: 'user-1', actorLabel: 'admin@basir.sa' },
        true
      )
    ).rejects.toThrow(/PDF and Excel/i);
  });
});
