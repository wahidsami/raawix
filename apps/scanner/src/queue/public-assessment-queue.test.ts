import { describe, it, expect, vi, beforeEach } from 'vitest';
import { publicAssessmentQueue, publicAssessmentQueueApi } from './public-assessment-queue.js';
import { publicAssessmentService } from '../services/public-assessment-service.js';

const mockPrisma: any = {
  publicAssessmentRequest: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  publicAssessmentAuditEvent: {
    create: vi.fn(),
  },
};

vi.mock('../db/client.js', () => ({
  getPrismaClient: vi.fn(async () => mockPrisma),
}));

describe('BASIR-PUBLIC-ASSESSMENT-FIRST-LIVE-REQUEST-DIAGNOSIS-01: BullMQ jobId & Lifecycle Transition', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('enqueueReportGeneration and enqueueEmailDelivery never use ":" in BullMQ jobId', async () => {
    const addSpy = vi.spyOn(publicAssessmentQueue, 'add').mockResolvedValue({} as any);

    await publicAssessmentQueueApi.enqueueReportGeneration('req-uuid-123');
    await publicAssessmentQueueApi.enqueueReportGeneration('req-uuid-123', undefined, '999');
    await publicAssessmentQueueApi.enqueueEmailDelivery('req-uuid-123', false);
    await publicAssessmentQueueApi.enqueueEmailDelivery('req-uuid-123', true, undefined, '888');

    expect(addSpy).toHaveBeenCalledTimes(4);
    for (const call of addSpy.mock.calls) {
      const jobId = (call[2] as any)?.jobId as string;
      expect(jobId).toBeTruthy();
      expect(jobId.includes(':')).toBe(false);
    }
    expect((addSpy.mock.calls[0][2] as any).jobId).toBe('reports_req-uuid-123');
    expect((addSpy.mock.calls[2][2] as any).jobId).toBe('email_req-uuid-123');

    addSpy.mockRestore();
  });

  it('handleScanLifecycleTransition("completed") transitions request and enqueues valid BullMQ report job', async () => {
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue({
      id: 'req-ed45',
      requestCode: 'BASIR-PUB-ED45C346',
      scanId: 'scan_1796436156299_5w7cmtr',
    });
    mockPrisma.publicAssessmentRequest.update.mockResolvedValue({});
    mockPrisma.publicAssessmentAuditEvent.create.mockResolvedValue({});

    const addSpy = vi.spyOn(publicAssessmentQueue, 'add').mockResolvedValue({} as any);

    await publicAssessmentService.handleScanLifecycleTransition('scan_1796436156299_5w7cmtr', 'completed');

    expect(mockPrisma.publicAssessmentRequest.update).toHaveBeenCalledWith({
      where: { id: 'req-ed45' },
      data: { requestStatus: 'GENERATING_REPORTS' },
    });
    expect(mockPrisma.publicAssessmentAuditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          requestId: 'req-ed45',
          eventType: 'SCAN_COMPLETED',
        }),
      })
    );
    expect(addSpy).toHaveBeenCalledWith(
      'generate-reports',
      expect.objectContaining({ stage: 'generate-reports', requestId: 'req-ed45' }),
      expect.objectContaining({ jobId: 'reports_req-ed45' })
    );

    addSpy.mockRestore();
  });
});
