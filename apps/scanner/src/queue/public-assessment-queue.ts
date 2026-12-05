import { Queue, Worker, Job } from 'bullmq';
import { redisConnection, createRedisConnection } from './redis-connection.js';
import { StructuredLogger } from '../utils/logger.js';
import { getPrismaClient } from '../db/client.js';

export const PUBLIC_ASSESSMENT_QUEUE_NAME = 'basir-public-assessment-queue';

export type PublicAssessmentJobData =
  | {
      stage: 'generate-reports';
      requestId: string;
      actorType?: 'SYSTEM' | 'STAFF';
      actorId?: string | null;
      actorLabel?: string;
    }
  | {
      stage: 'send-email';
      requestId: string;
      isManualResend: boolean;
      actorType?: 'SYSTEM' | 'STAFF';
      actorId?: string | null;
      actorLabel?: string;
    };

export const publicAssessmentQueue = new Queue<PublicAssessmentJobData>(
  PUBLIC_ASSESSMENT_QUEUE_NAME,
  { connection: redisConnection }
);

const logger = new StructuredLogger('public-assessment-queue');

export const publicAssessmentQueueApi = {
  enqueueReportGeneration: async (
    requestId: string,
    actor: { actorType: 'SYSTEM' | 'STAFF'; actorId?: string | null; actorLabel: string } = {
      actorType: 'SYSTEM',
      actorLabel: 'System',
    },
    forceNonce?: string
  ): Promise<void> => {
    const jobId = forceNonce ? `reports:${requestId}:${forceNonce}` : `reports:${requestId}`;
    await publicAssessmentQueue.add(
      'generate-reports',
      {
        stage: 'generate-reports',
        requestId,
        actorType: actor.actorType,
        actorId: actor.actorId ?? null,
        actorLabel: actor.actorLabel,
      },
      {
        jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: false,
      }
    );
  },

  enqueueEmailDelivery: async (
    requestId: string,
    isManualResend = false,
    actor: { actorType: 'SYSTEM' | 'STAFF'; actorId?: string | null; actorLabel: string } = {
      actorType: 'SYSTEM',
      actorLabel: 'System',
    },
    forceNonce?: string
  ): Promise<void> => {
    const jobId =
      isManualResend || forceNonce
        ? `email:${requestId}:manual:${forceNonce || Date.now()}`
        : `email:${requestId}`;
    await publicAssessmentQueue.add(
      'send-email',
      {
        stage: 'send-email',
        requestId,
        isManualResend,
        actorType: actor.actorType,
        actorId: actor.actorId ?? null,
        actorLabel: actor.actorLabel,
      },
      {
        jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 10000 },
        removeOnComplete: true,
        removeOnFail: false,
      }
    );
  },

  shutdown: async (): Promise<void> => {
    await publicAssessmentQueue.close();
  },
};

/**
 * Recovers any PublicAssessmentRequest left mid-flight across API/worker restarts.
 */
export async function recoverPendingPublicAssessments(): Promise<number> {
  const prisma = await getPrismaClient();
  if (!prisma) return 0;

  let recovered = 0;

  const pendingReports = await prisma.publicAssessmentRequest.findMany({
    where: {
      requestStatus: 'GENERATING_REPORTS',
      scanId: { not: null },
    },
    select: { id: true },
  });

  for (const req of pendingReports) {
    await publicAssessmentQueueApi.enqueueReportGeneration(req.id).catch(() => {});
    recovered++;
  }

  const pendingEmails = await prisma.publicAssessmentRequest.findMany({
    where: {
      requestStatus: 'READY_TO_SEND',
      pdfStatus: 'READY',
      excelStatus: 'READY',
      emailStatus: { in: ['PENDING', 'SENDING', 'RETRY_REQUESTED'] },
    },
    select: { id: true },
  });

  for (const req of pendingEmails) {
    await publicAssessmentQueueApi.enqueueEmailDelivery(req.id, false).catch(() => {});
    recovered++;
  }

  if (recovered > 0) {
    logger.info('Recovered pending public assessment jobs after restart', { recovered });
  }
  return recovered;
}

export function createPublicAssessmentWorker(): Worker<PublicAssessmentJobData> {
  const connection = createRedisConnection();

  const worker = new Worker<PublicAssessmentJobData>(
    PUBLIC_ASSESSMENT_QUEUE_NAME,
    async (job: Job<PublicAssessmentJobData>) => {
      const { publicAssessmentService } = await import('../services/public-assessment-service.js');
      const data = job.data;
      const actor = {
        actorType: data.actorType || ('SYSTEM' as const),
        actorId: data.actorId ?? null,
        actorLabel: data.actorLabel || 'System',
      };

      if (data.stage === 'generate-reports') {
        const { pdfReady, excelReady } = await publicAssessmentService.generateReportsForRequest(
          data.requestId,
          actor
        );
        if (!pdfReady || !excelReady) {
          throw new Error(`Report generation incomplete (pdfReady=${pdfReady}, excelReady=${excelReady})`);
        }
        await publicAssessmentQueueApi.enqueueEmailDelivery(data.requestId, false, actor);
        return;
      }

      if (data.stage === 'send-email') {
        await publicAssessmentService.deliverReportEmail(
          data.requestId,
          actor,
          Boolean(data.isManualResend)
        );
      }
    },
    {
      connection,
      concurrency: 2,
    }
  );

  worker.on('failed', (job, err) => {
    logger.error('Public assessment post-process job failed', {
      jobId: job?.id,
      stage: job?.data?.stage,
      requestId: job?.data?.requestId,
      error: err.message,
    });
  });

  // Trigger startup recovery sweep asynchronously
  recoverPendingPublicAssessments().catch((err) => {
    logger.warn('Startup recovery sweep failed', {
      error: err instanceof Error ? err.message : 'Unknown',
    });
  });

  return worker;
}
