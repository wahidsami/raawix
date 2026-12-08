import { beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../config.js';

const findMany = vi.fn();
const updateMany = vi.fn();

vi.mock('../db/client.js', () => ({
  getPrismaClient: vi.fn(async () => ({ scan: { findMany, updateMany } })),
}));

import {
  completeDiscovery,
  discoveryExpirationMs,
  failDiscovery,
  reconcileStaleDiscoveries,
  touchDiscovery,
} from './discovery-lifecycle.js';

beforeEach(() => {
  findMany.mockReset();
  updateMany.mockReset();
});

describe('discovery lifecycle', () => {
  it('uses the configured scanner runtime bound for discovery expiration', () => {
    expect(discoveryExpirationMs()).toBe(config.quotas.maxRuntimeMs);
  });

  it('expires only stale discovering records and preserves historical rows', async () => {
    const now = new Date('2026-12-08T00:00:00Z');
    findMany.mockResolvedValue([
      { scanId: 'stale-discovery', updatedAt: new Date('2026-12-01T00:00:00Z') },
    ]);
    updateMany.mockResolvedValue({ count: 1 });

    const result = await reconcileStaleDiscoveries(now);
    expect(result).toMatchObject({ considered: 1, expired: 1 });
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ scanId: 'stale-discovery', status: 'discovering' }),
      data: expect.objectContaining({ status: 'expired' }),
    }));
  });

  it('moves successful discovery to awaiting_selection without completing a scan', async () => {
    updateMany.mockResolvedValue({ count: 1 });
    await expect(completeDiscovery('scan-1')).resolves.toBe(true);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { scanId: 'scan-1', status: 'discovering' },
      data: expect.objectContaining({ status: 'awaiting_selection' }),
    }));
  });

  it('persists discovery failure and recent progress updates', async () => {
    updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 });
    await expect(touchDiscovery('scan-1')).resolves.toBe(true);
    await expect(failDiscovery('scan-1')).resolves.toBe(true);
    expect(updateMany.mock.calls[1][0].data).toEqual(expect.objectContaining({ status: 'failed' }));
  });

  it('is idempotent when another transition already completed the record', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    await expect(completeDiscovery('already-transitioned')).resolves.toBe(false);
    await expect(failDiscovery('already-transitioned')).resolves.toBe(false);
  });
});
