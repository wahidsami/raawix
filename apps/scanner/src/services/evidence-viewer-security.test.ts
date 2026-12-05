import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import {
  EvidenceViewerError,
  getDefaultEvidenceRetentionDays,
  getEvidenceScreenshotBuffer,
  hashEvidenceToken,
  issueReportEvidenceToken,
  resolveEvidenceAuthorization,
  revokeScanEvidenceAccess,
} from './evidence-viewer-service.js';
import { redactSensitiveMetadata, redactUrlQueryParams, StructuredLogger } from '../utils/logger.js';
import evidenceViewerRouter from '../api/evidence-viewer.js';

function makeMockPrisma(state: {
  tokens: Array<any>;
  scans: Record<string, any>;
  publicRequests: Record<string, any>;
}) {
  return {
    reportEvidenceAccess: {
      create: async ({ data }: any) => {
        const row = { id: `tok_${state.tokens.length + 1}`, revokedAt: null, ...data };
        state.tokens.push(row);
        return row;
      },
      findUnique: async ({ where }: any) => {
        const found = state.tokens.find((t) => t.tokenHash === where.tokenHash) || null;
        if (!found) return null;
        return {
          ...found,
          scan: state.scans[found.scanId] || null,
        };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const t of state.tokens) {
          if (t.scanId === where.scanId && t.revokedAt === null) {
            t.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
    },
    publicAssessmentRequest: {
      findUnique: async ({ where }: any) => {
        return Object.values(state.publicRequests).find((r: any) => r.downloadTokenHash === where.downloadTokenHash) || null;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of Object.values(state.publicRequests) as any[]) {
          if (r.scanId === where.scanId) {
            Object.assign(r, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    scan: {
      findUnique: async ({ where }: any) => state.scans[where.scanId] || null,
    },
  } as any;
}

describe('BASIR-EVIDENCE-VIEWER-SECURITY-01', () => {
  it('stores only hashed token, authorizes matching ENTITY_PROPERTY scan, and rejects cross-tenant/scan mismatch', async () => {
    const state = {
      tokens: [] as any[],
      scans: {
        scan_ent_1: {
          scanId: 'scan_ent_1',
          scanContext: 'ENTITY_PROPERTY',
          entityId: 'ent-A',
          propertyId: 'prop-A1',
          publicAssessmentRequest: null,
        },
      },
      publicRequests: {},
    };
    const prisma = makeMockPrisma(state);

    const issued = await issueReportEvidenceToken(prisma, {
      scanId: 'scan_ent_1',
      scanContext: 'ENTITY_PROPERTY',
      entityId: 'ent-A',
      propertyId: 'prop-A1',
      reportProfile: 'executive',
    });

    expect(issued.token).toHaveLength(64);
    expect(state.tokens[0].tokenHash).toBe(hashEvidenceToken(issued.token));
    expect(state.tokens[0].tokenHash).not.toBe(issued.token);

    // Valid token + matching scanId succeeds
    const auth = await resolveEvidenceAuthorization(prisma, {
      token: issued.token,
      scanId: 'scan_ent_1',
    });
    expect(auth.scanId).toBe('scan_ent_1');
    expect(auth.accessMode).toBe('token');

    // Mismatched scanId is forbidden
    await expect(
      resolveEvidenceAuthorization(prisma, {
        token: issued.token,
        scanId: 'scan_other_999',
      })
    ).rejects.toThrow(/does not match requested scan/i);

    // Cross-tenant ownership mutation on scan blocks token
    state.scans.scan_ent_1.entityId = 'ent-B';
    await expect(
      resolveEvidenceAuthorization(prisma, { token: issued.token })
    ).rejects.toThrow(/ownership mismatch/i);
  });

  it('revokes report evidence tokens and public assessment tokens immediately', async () => {
    const pubToken = 'b'.repeat(64);
    const state = {
      tokens: [] as any[],
      scans: {
        scan_pub_1: {
          scanId: 'scan_pub_1',
          scanContext: 'ON_THE_FLY',
          entityId: null,
          propertyId: null,
          publicAssessmentRequest: {
            id: 'req-1',
            downloadTokenHash: hashEvidenceToken(pubToken),
            downloadTokenExpiresAt: new Date(Date.now() + 60_000),
          },
        },
      },
      publicRequests: {
        'req-1': {
          id: 'req-1',
          scanId: 'scan_pub_1',
          downloadTokenHash: hashEvidenceToken(pubToken),
          downloadTokenExpiresAt: new Date(Date.now() + 60_000),
        },
      },
    };
    const prisma = makeMockPrisma(state);

    const issued = await issueReportEvidenceToken(prisma, {
      scanId: 'scan_pub_1',
      scanContext: 'ON_THE_FLY',
      publicRequestId: 'req-1',
      reportProfile: 'executive',
    });

    // Both report token and public assessment token work before revocation
    expect((await resolveEvidenceAuthorization(prisma, { token: issued.token })).scanId).toBe('scan_pub_1');
    expect((await resolveEvidenceAuthorization(prisma, { token: pubToken })).scanId).toBe('scan_pub_1');

    // Revoke all evidence access for scan_pub_1
    const revoked = await revokeScanEvidenceAccess(prisma, 'scan_pub_1');
    expect(revoked.revokedTokens).toBe(1);

    await expect(resolveEvidenceAuthorization(prisma, { token: issued.token })).rejects.toThrow(/revoked/i);
    await expect(resolveEvidenceAuthorization(prisma, { token: pubToken })).rejects.toThrow(/revoked|expired/i);
  });

  it('rejects malformed tokens, unauthenticated requests, and invalid screenshot page numbers', async () => {
    const prisma = makeMockPrisma({ tokens: [], scans: {}, publicRequests: {} });

    await expect(resolveEvidenceAuthorization(prisma, { token: 'short' })).rejects.toThrow(EvidenceViewerError);
    await expect(resolveEvidenceAuthorization(prisma, { scanId: 'scan_1' })).rejects.toThrow(/Authentication/i);

    await expect(
      getEvidenceScreenshotBuffer({
        auth: {
          scanId: 'scan_missing_999',
          reportProfile: 'technical',
          accessMode: 'dashboard_jwt',
          publicRequestId: null,
        },
        pageNumber: 0,
      })
    ).rejects.toThrow(/Invalid page number/i);

    await expect(
      getEvidenceScreenshotBuffer({
        auth: {
          scanId: 'scan_missing_999',
          reportProfile: 'technical',
          accessMode: 'dashboard_jwt',
          publicRequestId: null,
        },
        pageNumber: 13,
      })
    ).rejects.toThrow(/unavailable/i);
  });

  it('enforces configurable evidence retention (180d default) and rejects expired tokens', async () => {
    const prevEnv = process.env.REPORT_EVIDENCE_RETENTION_DAYS;
    delete process.env.REPORT_EVIDENCE_RETENTION_DAYS;
    expect(getDefaultEvidenceRetentionDays()).toBe(180);

    process.env.REPORT_EVIDENCE_RETENTION_DAYS = '365';
    expect(getDefaultEvidenceRetentionDays()).toBe(365);

    const state = {
      tokens: [] as any[],
      scans: {
        scan_ret_1: {
          scanId: 'scan_ret_1',
          scanContext: 'ON_THE_FLY',
          entityId: null,
          propertyId: null,
          publicAssessmentRequest: null,
        },
      },
      publicRequests: {},
    };
    const prisma = makeMockPrisma(state);

    const issued = await issueReportEvidenceToken(prisma, {
      scanId: 'scan_ret_1',
      scanContext: 'ON_THE_FLY',
      reportProfile: 'technical',
    });

    const daysDiff = Math.round((issued.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
    expect(daysDiff).toBeGreaterThanOrEqual(364);
    expect(daysDiff).toBeLessThanOrEqual(366);

    // Expire token and verify distinct expiration rejection
    state.tokens[0].expiresAt = new Date(Date.now() - 1000);
    await expect(resolveEvidenceAuthorization(prisma, { token: issued.token })).rejects.toThrow(/expired/i);

    if (prevEnv === undefined) delete process.env.REPORT_EVIDENCE_RETENTION_DAYS;
    else process.env.REPORT_EVIDENCE_RETENTION_DAYS = prevEnv;
  });

  it('redacts sensitive tokens in URLs, metadata, and StructuredLogger output and sets security headers on /api/evidence', async () => {
    const rawSecret = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6';
    expect(redactUrlQueryParams(`/evidence?token=${rawSecret}&occ=OCC-1`)).toBe(
      '/evidence?token=%5BREDACTED%5D&occ=OCC-1'
    );
    expect(
      redactSensitiveMetadata({
        token: rawSecret,
        url: `https://basir.local/evidence?token=${rawSecret}&occ=OCC-2`,
        nested: { authorization: `Bearer ${rawSecret}` },
      })
    ).toEqual({
      token: '[REDACTED]',
      url: 'https://basir.local/evidence?token=%5BREDACTED%5D&occ=OCC-2',
      nested: { authorization: '[REDACTED]' },
    });

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const logger = new StructuredLogger('scan_sec_1');
    logger.info('Evidence request', { token: rawSecret, path: `/evidence?token=${rawSecret}` });
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy.mock.calls[0][0]).not.toContain(rawSecret);
    logSpy.mockRestore();

    // Spin up ephemeral Express server with evidenceViewerRouter to verify Referrer-Policy, Cache-Control, CSP
    const app = express();
    app.use('/api/evidence', evidenceViewerRouter);
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/evidence/view?token=short`);
      expect([400, 503]).toContain(res.status);
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(res.headers.get('cache-control')).toContain('no-store');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
