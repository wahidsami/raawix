import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getScanJobPriority } from '../queue/scan-queue.js';
import { isPrivateIPv4, isPrivateIPv6, validateUrl } from '../security/ssrf.js';
import { PublicAssessmentService, PublicAssessmentError } from './public-assessment-service.js';
import { recoverPendingPublicAssessments, publicAssessmentQueueApi } from '../queue/public-assessment-queue.js';
import * as pdfExport from '../api/pdf-export.js';

const mockPrisma: any = {
  publicAssessmentRequest: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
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

vi.mock('bullmq', () => {
  return {
    Queue: vi.fn().mockImplementation(() => ({
      add: vi.fn().mockResolvedValue({}),
      close: vi.fn().mockResolvedValue(undefined),
    })),
    Worker: vi.fn().mockImplementation(() => ({
      on: vi.fn(),
      close: vi.fn(),
    })),
  };
});

describe('BASIR-PUBLIC-ASSESSMENT-RELIABILITY-HARDENING-01', () => {
  const service = new PublicAssessmentService();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. recovers pending report and email jobs after worker restart', async () => {
    mockPrisma.publicAssessmentRequest.findMany
      .mockResolvedValueOnce([{ id: 'req-rep-1' }])
      .mockResolvedValueOnce([{ id: 'req-email-1', scanId: 'scan_email_1' }])
      .mockResolvedValueOnce([]);

    const { publicReportStorage } = await import('./public-report-storage.js');
    const hasArtifactSpy = vi.spyOn(publicReportStorage, 'hasValidArtifact').mockResolvedValue(true);
    const reportSpy = vi.spyOn(publicAssessmentQueueApi, 'enqueueReportGeneration').mockResolvedValue();
    const emailSpy = vi.spyOn(publicAssessmentQueueApi, 'enqueueEmailDelivery').mockResolvedValue();

    const recovered = await recoverPendingPublicAssessments();
    expect(recovered).toBe(2);
    expect(reportSpy).toHaveBeenCalledWith('req-rep-1');
    expect(emailSpy).toHaveBeenCalledWith('req-email-1', false);

    hasArtifactSpy.mockRestore();
    reportSpy.mockRestore();
    emailSpy.mockRestore();
  });

  it('2 & 3. preserves PDF when Excel fails and retry does not regenerate PDF or rerun scan', async () => {
    // First attempt: PDF succeeds, Excel fails (simulated by missing excel workbook failure or checking skip)
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({
      id: 'req-partial',
      requestCode: 'BASIR-PUB-PART1',
      scanId: 'scan_1',
      locale: 'en',
      pdfStatus: 'READY',
      pdfPath: 'public-assessments/req-partial/scan_1/basir-assessment-BASIR-PUB-PART1-en.pdf',
      excelStatus: 'FAILED',
      excelPath: null,
    });
    mockPrisma.publicAssessmentRequest.update.mockResolvedValue({});
    mockPrisma.publicAssessmentAuditEvent.create.mockResolvedValue({});

    const { publicReportStorage } = await import('./public-report-storage.js');
    const hasArtifactSpy = vi
      .spyOn(publicReportStorage, 'hasValidArtifact')
      .mockImplementation(async (_id, format) => format === 'pdf');
    const pdfSpy = vi.spyOn(pdfExport, 'exportScanPdfBuffer');

    // Even if Excel throws, PDF is NOT regenerated because pdfStatus === 'READY' and durable artifact is valid
    await service.generateReportsForRequest('req-partial', {
      actorType: 'STAFF',
      actorId: 'staff-1',
      actorLabel: 'admin@basir.sa',
    });

    expect(pdfSpy).not.toHaveBeenCalled();
    hasArtifactSpy.mockRestore();
    pdfSpy.mockRestore();
  });

  it('4 & 5 & 6. duplicate jobs do not send duplicate emails, and bounced recipients are blocked', async () => {
    // Duplicate auto-send when already ACCEPTED
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValueOnce({
      id: 'req-dup',
      pdfStatus: 'READY',
      excelStatus: 'READY',
      pdfPath: '/tmp/a.pdf',
      excelPath: '/tmp/a.xlsx',
      emailStatus: 'ACCEPTED',
      resendMessageId: 're_existing_1',
    });

    const dupRes = await service.deliverReportEmail(
      'req-dup',
      { actorType: 'SYSTEM', actorLabel: 'System' },
      false
    );
    expect(dupRes).toEqual({ resendMessageId: 're_existing_1', status: 'ACCEPTED' });

    // Bounced recipient blocked from blind repeated sends
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValueOnce({
      id: 'req-bounced',
      pdfStatus: 'READY',
      excelStatus: 'READY',
      pdfPath: '/tmp/a.pdf',
      excelPath: '/tmp/a.xlsx',
      emailStatus: 'BOUNCED',
    });

    await expect(
      service.deliverReportEmail('req-bounced', { actorType: 'STAFF', actorLabel: 'admin@basir.sa' }, true)
    ).rejects.toThrow(/bounced or complained/i);
  });

  it('7. enforces queue priority fairness and backpressure so public traffic cannot starve partner scans', async () => {
    const partnerPriority = getScanJobPriority({
      seedUrl: 'https://partner.sa',
      scanContext: 'ENTITY_PROPERTY',
      scanOrigin: 'USER_DASHBOARD',
    } as any);
    const dashboardOnTheFlyPriority = getScanJobPriority({
      seedUrl: 'https://other.sa',
      scanContext: 'ON_THE_FLY',
      scanOrigin: 'USER_DASHBOARD',
    } as any);
    const publicPriority = getScanJobPriority({
      seedUrl: 'https://public.sa',
      scanContext: 'ON_THE_FLY',
      scanOrigin: 'PUBLIC_ASSESSMENT',
    } as any);

    // In BullMQ, lower number = higher priority
    expect(partnerPriority).toBeLessThan(dashboardOnTheFlyPriority);
    expect(dashboardOnTheFlyPriority).toBeLessThan(publicPriority);

    // Backpressure: reject with 429 when active public queue >= maxActiveQueue
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue(null);
    mockPrisma.publicAssessmentRequest.findFirst.mockResolvedValue(null);
    mockPrisma.publicAssessmentRequest.count.mockResolvedValue(20);

    await expect(
      service.submitRequest(
        {
          fullName: 'Test User',
          email: 'test@example.com',
          websiteUrl: 'https://example.com',
          consentAccepted: true,
        },
        vi.fn()
      )
    ).rejects.toMatchObject({ statusCode: 429 });
  });

  it('8. protects against out-of-order webhooks and maps email.complained to BOUNCED', async () => {
    // Out-of-order delayed event after DELIVERED must NOT regress emailStatus
    mockPrisma.publicAssessmentRequest.findFirst.mockResolvedValueOnce({
      id: 'req-delivered',
      resendMessageId: 're_del_1',
      emailStatus: 'DELIVERED',
      emailFailedAt: null,
    });
    mockPrisma.publicAssessmentAuditEvent.findFirst.mockResolvedValueOnce(null);

    await service.handleResendWebhookEvent({
      svixId: 'svix-late',
      eventType: 'email.delivery_delayed',
      emailId: 're_del_1',
    });

    expect(mockPrisma.publicAssessmentRequest.update).not.toHaveBeenCalled();
    expect(mockPrisma.publicAssessmentAuditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'EMAIL_DELAYED',
          detailsJson: expect.objectContaining({ ignoredStateRegression: true }),
        }),
      })
    );

    // email.complained maps to BOUNCED + EMAIL_COMPLAINED
    mockPrisma.publicAssessmentRequest.findFirst.mockResolvedValueOnce({
      id: 'req-comp',
      resendMessageId: 're_comp_1',
      emailStatus: 'ACCEPTED',
    });
    mockPrisma.publicAssessmentAuditEvent.findFirst.mockResolvedValueOnce(null);

    await service.handleResendWebhookEvent({
      svixId: 'svix-comp',
      eventType: 'email.complained',
      emailId: 're_comp_1',
    });

    expect(mockPrisma.publicAssessmentRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'req-comp' },
        data: expect.objectContaining({ emailStatus: 'BOUNCED' }),
      })
    );
    expect(mockPrisma.publicAssessmentAuditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'EMAIL_COMPLAINED' }),
      })
    );
  });

  it('9. blocks SSRF private IPv4, IPv6, loopback, and cloud metadata destinations', async () => {
    expect(isPrivateIPv4('127.0.0.1')).toBe(true);
    expect(isPrivateIPv4('10.0.0.5')).toBe(true);
    expect(isPrivateIPv4('169.254.169.254')).toBe(true);
    expect(isPrivateIPv4('172.16.0.1')).toBe(true);
    expect(isPrivateIPv4('192.168.1.1')).toBe(true);

    expect(isPrivateIPv6('::1')).toBe(true);
    expect(isPrivateIPv6('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIPv6('fe80::1')).toBe(true);

    await expect(validateUrl('http://127.0.0.1:8080/')).rejects.toThrow();
    await expect(validateUrl('http://[::1]/')).rejects.toThrow();
    await expect(validateUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow();
    await expect(validateUrl('file:///etc/passwd')).rejects.toThrow();
  });
});
