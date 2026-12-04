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

describe('widget-package-resolver (BASIR-WIDGET-PROVENANCE-HARDENING-01)', () => {
  const sampleFingerprint = {
    title: 'Bad DOM',
    firstHeading: 'Page B',
    mainTextHash: 'abc123',
  };
  const sampleHash = AssistiveMapGenerator.computeFingerprintHash(sampleFingerprint);

  it('1. resolves exact latestScanId match and emits structured provenance log', async () => {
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
        findFirst: vi.fn().mockResolvedValue({ id: 'site-1', domain: 'bad-demo.unifinitylab.com' }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-2',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result?.pageVersionId).toBe('pv-exact');
    expect(result?.provenanceOutcome).toBe('exact_scan_match');
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          siteId: 'site-1',
          scanId: 'scan-2',
        }),
        orderBy: [{ updatedAt: 'desc' }, { generatedAt: 'desc' }],
      })
    );
    expect(logger.info).toHaveBeenCalledWith(
      'Widget PageVersion provenance resolved',
      expect.objectContaining({
        latestScanId: 'scan-2',
        pageVersionId: 'pv-exact',
        pageVersionScanId: 'scan-2',
        fingerprintMatch: 'exact',
        outcome: 'exact_scan_match',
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
        findFirst: vi.fn().mockResolvedValue({ id: 'site-1', domain: 'bad-demo.unifinitylab.com' }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-dec4',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result?.pageVersionId).toBe('pv-reused');
    expect(result?.provenanceOutcome).toBe('exact_scan_match');
    expect(logger.info).toHaveBeenCalledWith(
      'Widget PageVersion provenance resolved',
      expect.objectContaining({
        generatedAt: olderGeneratedAt,
        updatedAt: newerUpdatedAt,
        pageVersionScanId: 'scan-dec4',
      })
    );
  });

  it('3. never falls back to a historical PageVersion bound to another scanId', async () => {
    const logger = createLoggerSpy();
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(null) // no match for scan-latest
      .mockResolvedValueOnce(null); // no legacy scanId: null + exact fingerprint match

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
        findFirst: vi.fn().mockResolvedValue({ id: 'site-1', domain: 'bad-demo.unifinitylab.com' }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-latest',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result).toBeNull();
    // Second query MUST strictly require scanId: null and exact fingerprintHash
    expect(findFirst).toHaveBeenCalledTimes(2);
    expect(findFirst.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          siteId: 'site-1',
          scanId: null,
          fingerprintHash: sampleHash,
        }),
      })
    );
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('refusing historical fallback'),
      expect.objectContaining({ outcome: 'provenance_unverified' })
    );
  });

  it('4. allows legacy unbound PageVersion (scanId === null) only with exact fingerprintHash match', async () => {
    const logger = createLoggerSpy();
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'pv-legacy-unbound',
        canonicalUrl: 'https://bad-demo.unifinitylab.com/',
        scanId: null,
        fingerprintHash: sampleHash,
        generatedAt: new Date('2026-11-28T11:16:18.592Z'),
        updatedAt: new Date('2026-11-28T11:16:18.592Z'),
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
        findFirst: vi.fn().mockResolvedValue({ id: 'site-1', domain: 'bad-demo.unifinitylab.com' }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-2',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result?.pageVersionId).toBe('pv-legacy-unbound');
    expect(result?.provenanceOutcome).toBe('legacy_unbound_fingerprint_match');
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining('legacy unbound fingerprint match'),
      expect.objectContaining({
        fingerprintMatch: 'legacy_exact',
        outcome: 'legacy_unbound_fingerprint_match',
      })
    );
  });

  it('5. rejects legacy unbound PageVersion when scan page lacks fingerprint or fingerprint mismatches', async () => {
    const logger = createLoggerSpy();
    const findFirst = vi.fn().mockResolvedValueOnce(null);

    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-2',
          pages: [
            {
              url: 'https://bad-demo.unifinitylab.com/',
              canonicalUrl: 'https://bad-demo.unifinitylab.com/',
              pageFingerprintJson: null, // missing fingerprint on scan page
            },
          ],
        }),
      },
      site: {
        findFirst: vi.fn().mockResolvedValue({ id: 'site-1', domain: 'bad-demo.unifinitylab.com' }),
      },
      pageVersion: { findFirst },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-2',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result).toBeNull();
    // Must not even query legacy fallback when expectedFingerprintHash is unavailable
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('refusing historical fallback'),
      expect.objectContaining({
        fingerprintMatch: 'missing_scan_fingerprint',
        outcome: 'provenance_unverified',
      })
    );
  });

  it('6. returns null when latest scan has no matching persisted page', async () => {
    const logger = createLoggerSpy();
    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-2',
          pages: [],
        }),
      },
      site: { findFirst: vi.fn() },
      pageVersion: { findFirst: vi.fn() },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-2',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(result).toBeNull();
    expect(prisma.pageVersion.findFirst).not.toHaveBeenCalled();
  });

  it('7. orders duplicate canonical URLs by updatedAt desc rather than generatedAt alone', async () => {
    const logger = createLoggerSpy();
    const findFirst = vi.fn().mockResolvedValueOnce({
      id: 'pv-dup-newest-update',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      scanId: 'scan-2',
      generatedAt: new Date('2026-11-28T11:16:18.592Z'),
      updatedAt: new Date('2026-12-04T15:00:00Z'),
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
        findFirst: vi.fn().mockResolvedValue({ id: 'site-1', domain: 'bad-demo.unifinitylab.com' }),
      },
      pageVersion: { findFirst },
    };

    await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-2',
      requestDomain: 'bad-demo.unifinitylab.com',
      requestUrl: 'https://bad-demo.unifinitylab.com/',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://bad-demo.unifinitylab.com/',
      logger,
    });

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ updatedAt: 'desc' }, { generatedAt: 'desc' }],
      })
    );
  });

  it('8. enforces cross-site and cross-domain isolation', async () => {
    const logger = createLoggerSpy();
    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-good',
          pages: [{ url: 'https://good-demo.unifinitylab.com/', canonicalUrl: 'https://good-demo.unifinitylab.com/' }],
        }),
      },
      site: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      pageVersion: { findFirst: vi.fn() },
    };

    const result = await resolveLatestScanPageVersion({
      prisma,
      latestScanId: 'scan-good',
      requestDomain: 'good-demo.unifinitylab.com',
      requestUrl: 'https://good-demo.unifinitylab.com/',
      canonicalUrl: 'https://good-demo.unifinitylab.com/',
      langAgnosticUrl: 'https://good-demo.unifinitylab.com/',
      logger,
    });

    expect(result).toBeNull();
    expect(prisma.site.findFirst).toHaveBeenCalledWith({
      where: { domain: 'good-demo.unifinitylab.com' },
    });
    expect(prisma.pageVersion.findFirst).not.toHaveBeenCalled();
  });

  it('9. resolveProvenPageFingerprint only returns fallback fingerprint when URLs match', () => {
    expect(
      resolveProvenPageFingerprint({
        guidanceFingerprint: sampleFingerprint,
        matchedScanPage: null,
        matchedPageVersionUrl: null,
      })
    ).toEqual(sampleFingerprint);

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
