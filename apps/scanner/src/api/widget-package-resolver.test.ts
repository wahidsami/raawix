import { describe, it, expect, vi } from 'vitest';
import { AssistiveMapGenerator } from '../assistive/assistive-map-generator.js';
import {
  resolveLatestScanPageVersion,
  resolveProvenPageFingerprint,
} from './widget-package-resolver.js';

function createLoggerSpy() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
  };
}

describe('widget-package-resolver (BASIR-SCAN-CONTEXT-SEPARATION-01)', () => {
  const sampleFingerprint = {
    title: 'Bad DOM',
    firstHeading: 'Page B',
    mainTextHash: 'abc123',
  };
  const sampleHash = AssistiveMapGenerator.computeFingerprintHash(sampleFingerprint);

  it('1. resolves exact latestScanId match scoped strictly by propertyId', async () => {
    const logger = createLoggerSpy();
    const findFirst = vi.fn().mockResolvedValueOnce({
      id: 'pv-exact',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      scanId: 'scan-2',
      fingerprintHash: sampleHash,
      generatedAt: new Date('2026-12-04T12:00:00Z'),
      updatedAt: new Date('2026-12-04T12:00:00Z'),
      assistiveMap: { id: 'am-2' },
    });

    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-2',
          pages: [
            {
              url: 'https://bad-demo.unifinitylab.com/',
              canonicalUrl: 'https://bad-demo.unifinitylab.com/',
              finalUrl: 'https://bad-demo.unifinitylab.com/',
              pageFingerprintJson: sampleFingerprint,
            },
          ],
        }),
      },
      site: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'site-prop-1',
          propertyId: 'prop-1',
          domain: 'bad-demo.unifinitylab.com',
        }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-2',
      propertyId: 'prop-1',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result?.pageVersionId).toBe('pv-exact');
    expect(result?.provenanceOutcome).toBe('exact_scan_match');
    expect(prisma.site.findFirst).toHaveBeenCalledWith({
      where: { propertyId: 'prop-1' },
    });
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          siteId: 'site-prop-1',
          scanId: 'scan-2',
        }),
        orderBy: [{ updatedAt: 'desc' }, { generatedAt: 'desc' }],
      })
    );
  });

  it('2. accepts reused PageVersion with older generatedAt when scanId matches latestScanId', async () => {
    const logger = createLoggerSpy();
    const olderGeneratedAt = new Date('2026-11-28T11:16:18.592Z');
    const newerUpdatedAt = new Date('2026-12-04T09:00:00Z');
    const findFirst = vi.fn().mockResolvedValueOnce({
      id: 'pv-reused',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      scanId: 'scan-dec4',
      fingerprintHash: sampleHash,
      generatedAt: olderGeneratedAt,
      updatedAt: newerUpdatedAt,
      assistiveMap: { id: 'am-reused' },
    });

    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-dec4',
          pages: [
            {
              url: 'https://bad-demo.unifinitylab.com/',
              canonicalUrl: 'https://bad-demo.unifinitylab.com/',
              pageFingerprintJson: sampleFingerprint,
            },
          ],
        }),
      },
      site: {
        findFirst: vi.fn().mockResolvedValue({ id: 'site-prop-1', propertyId: 'prop-1' }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-dec4',
      propertyId: 'prop-1',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result?.pageVersionId).toBe('pv-reused');
    expect(logger.info).toHaveBeenCalledWith(
      'Widget PageVersion provenance resolved',
      expect.objectContaining({
        generatedAt: olderGeneratedAt,
        updatedAt: newerUpdatedAt,
        pageVersionScanId: 'scan-dec4',
      })
    );
  });

  it('3. fails closed when latestScanId has no PageVersion (refuses historical and legacy fallbacks)', async () => {
    const logger = createLoggerSpy();
    const findFirst = vi.fn().mockResolvedValueOnce(null);

    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-latest',
          pages: [
            {
              url: 'https://bad-demo.unifinitylab.com/',
              canonicalUrl: 'https://bad-demo.unifinitylab.com/',
              pageFingerprintJson: sampleFingerprint,
            },
          ],
        }),
      },
      site: {
        findFirst: vi.fn().mockResolvedValue({ id: 'site-prop-1', propertyId: 'prop-1' }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-latest',
      propertyId: 'prop-1',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result).toBeNull();
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('refusing historical or legacy fallback'),
      expect.objectContaining({ outcome: 'provenance_unverified' })
    );
  });

  it('4. fails closed when PageVersion fingerprintHash mismatches scan page fingerprint', async () => {
    const logger = createLoggerSpy();
    const findFirst = vi.fn().mockResolvedValueOnce({
      id: 'pv-mismatch',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      scanId: 'scan-2',
      fingerprintHash: 'different-hash',
      generatedAt: new Date('2026-12-04T12:00:00Z'),
      updatedAt: new Date('2026-12-04T12:00:00Z'),
    });

    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-2',
          pages: [
            {
              url: 'https://bad-demo.unifinitylab.com/',
              canonicalUrl: 'https://bad-demo.unifinitylab.com/',
              pageFingerprintJson: sampleFingerprint,
            },
          ],
        }),
      },
      site: {
        findFirst: vi.fn().mockResolvedValue({ id: 'site-prop-1', propertyId: 'prop-1' }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-2',
      propertyId: 'prop-1',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result).toBeNull();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('fingerprint mismatch'),
      expect.objectContaining({ fingerprintMatch: 'mismatch', outcome: 'provenance_unverified' })
    );
  });

  it('5. isolates shared hostnames by propertyId (never returns another entity site)', async () => {
    const logger = createLoggerSpy();
    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-ent-2',
          pages: [{ url: 'https://shared.example.com/', canonicalUrl: 'https://shared.example.com/' }],
        }),
      },
      site: {
        findFirst: vi.fn().mockResolvedValue(null), // property-2 has no Site yet, even if property-1 has one
      },
      pageVersion: { findFirst: vi.fn() },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-ent-2',
      propertyId: 'prop-2',
      requestDomain: 'shared.example.com',
      requestUrl: 'https://shared.example.com/',
      canonicalUrl: 'https://shared.example.com/',
      langAgnosticUrl: 'https://shared.example.com/',
      logger,
    });

    expect(result).toBeNull();
    expect(prisma.site.findFirst).toHaveBeenCalledWith({
      where: { propertyId: 'prop-2' },
    });
    expect(prisma.pageVersion.findFirst).not.toHaveBeenCalled();
  });

  it('6. resolveProvenPageFingerprint only returns fallback fingerprint when URLs match', () => {
    expect(
      resolveProvenPageFingerprint({
        guidanceFingerprint: null,
        matchedScanPage: {
          url: 'https://bad-demo.unifinitylab.com/',
          canonicalUrl: 'https://bad-demo.unifinitylab.com/',
          pageFingerprintJson: sampleFingerprint,
        },
        matchedPageVersionUrl: 'https://bad-demo.unifinitylab.com/',
      })
    ).toEqual(sampleFingerprint);

    expect(
      resolveProvenPageFingerprint({
        guidanceFingerprint: null,
        matchedScanPage: {
          url: 'https://bad-demo.unifinitylab.com/other',
          canonicalUrl: 'https://bad-demo.unifinitylab.com/other',
          pageFingerprintJson: sampleFingerprint,
        },
        matchedPageVersionUrl: 'https://bad-demo.unifinitylab.com/',
      })
    ).toBeNull();
  });
});
