import { getPrismaClient } from '../db/client.js';
import { config } from '../config.js';
import { StructuredLogger } from '../utils/logger.js';

export const DISCOVERY_ACTIVE_STATUS = 'discovering' as const;
export const DISCOVERY_WAITING_STATUS = 'awaiting_selection' as const;
export const DISCOVERY_EXPIRED_STATUS = 'expired' as const;

const RECONCILE_INTERVAL_MS = 5 * 60_000;
const logger = new StructuredLogger('discovery-lifecycle');
let reconciliationTimer: ReturnType<typeof setInterval> | null = null;

export function discoveryExpirationMs(): number {
  return config.quotas.maxRuntimeMs;
}

export interface StaleDiscoveryReconciliation {
  considered: number;
  expired: number;
  cutoff: string;
}

export async function reconcileStaleDiscoveries(now = new Date()): Promise<StaleDiscoveryReconciliation> {
  const prisma = await getPrismaClient();
  if (!prisma) {
    return { considered: 0, expired: 0, cutoff: now.toISOString() };
  }

  const cutoff = new Date(now.getTime() - discoveryExpirationMs());
  const stale = await prisma.scan.findMany({
    where: {
      status: DISCOVERY_ACTIVE_STATUS,
      updatedAt: { lt: cutoff },
    },
    select: { scanId: true, updatedAt: true },
  });

  let expired = 0;
  for (const scan of stale) {
    const result = await prisma.scan.updateMany({
      where: {
        scanId: scan.scanId,
        status: DISCOVERY_ACTIVE_STATUS,
        updatedAt: { lt: cutoff },
      },
      data: {
        status: DISCOVERY_EXPIRED_STATUS,
        updatedAt: now,
      },
    });
    if (result.count > 0) {
      expired += result.count;
      logger.warn('Expired abandoned discovery scan', {
        scanId: scan.scanId,
        lastUpdate: scan.updatedAt.toISOString(),
        cutoff: cutoff.toISOString(),
      });
    }
  }

  return { considered: stale.length, expired, cutoff: cutoff.toISOString() };
}

export async function touchDiscovery(scanId: string): Promise<boolean> {
  const prisma = await getPrismaClient();
  if (!prisma) return false;
  const result = await prisma.scan.updateMany({
    where: { scanId, status: DISCOVERY_ACTIVE_STATUS },
    data: { updatedAt: new Date() },
  });
  return result.count > 0;
}

export async function completeDiscovery(scanId: string): Promise<boolean> {
  const prisma = await getPrismaClient();
  if (!prisma) return false;
  const result = await prisma.scan.updateMany({
    where: { scanId, status: DISCOVERY_ACTIVE_STATUS },
    data: { status: DISCOVERY_WAITING_STATUS, updatedAt: new Date() },
  });
  return result.count > 0;
}

export async function failDiscovery(scanId: string): Promise<boolean> {
  const prisma = await getPrismaClient();
  if (!prisma) return false;
  const result = await prisma.scan.updateMany({
    where: { scanId, status: DISCOVERY_ACTIVE_STATUS },
    data: { status: 'failed', completedAt: new Date(), updatedAt: new Date() },
  });
  return result.count > 0;
}

export function startDiscoveryReconciliation(): void {
  if (reconciliationTimer) return;
  void reconcileStaleDiscoveries().catch((error) => {
    logger.warn('Initial discovery reconciliation failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  });
  reconciliationTimer = setInterval(() => {
    void reconcileStaleDiscoveries().catch((error) => {
      logger.warn('Periodic discovery reconciliation failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    });
  }, RECONCILE_INTERVAL_MS);
  reconciliationTimer.unref?.();
}

export function stopDiscoveryReconciliation(): void {
  if (!reconciliationTimer) return;
  clearInterval(reconciliationTimer);
  reconciliationTimer = null;
}
