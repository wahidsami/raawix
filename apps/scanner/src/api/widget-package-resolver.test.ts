import { describe, it, expect, vi } from 'vitest';
import {
  resolveLatestScanPageVersion,
  resolveProvenPageFingerprint,
} from './widget-package-resolver.js';

describe('widget-package-resolver', () => {
  it('prefers PageVersion bound to latestScanId with deterministic generatedAt desc ordering', async () => {
    const findFirst = vi.fn().mockResolvedValueOnce({
      id: 'pv-new',
      canonicalUrl: 'https://bad-demo.unifinitylab.com/',
      scanId: 'scan-2',
      generatedAt: new Date('2026-12-04T12:00:00Z'),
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
              pageFingerprintJson: { mainHeading: 'Bad DOM' },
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
    });

    expect(result).not.toBeNull();
    expect(result?.pageVersionId).toBe('pv-new');
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          siteId: 'site-1',
          scanId: 'scan-2',
        }),
        orderBy: { generatedAt: 'desc' },
      })
    );
  });

  it('falls back deterministically with generatedAt desc when legacy PageVersion lacks scanId', async () => {
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'pv-legacy-latest',
        canonicalUrl: 'https://bad-demo.unifinitylab.com/',
        scanId: null,
        generatedAt: new Date('2026-12-03T12:00:00Z'),
      });

    const prisma = {
      scan: {
        findUnique: vi.fn().mockResolvedValue({
          scanId: 'scan-2',
          pages: [
            {
              url: 'https://bad-demo.unifinitylab.com/',
              canonicalUrl: 'https://bad-demo.unifinitylab.com/',
              finalUrl: null,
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
    });

    expect(result?.pageVersionId).toBe('pv-legacy-latest');
    expect(findFirst).toHaveBeenCalledTimes(2);
    expect(findFirst.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({ siteId: 'site-1' }),
        orderBy: { generatedAt: 'desc' },
      })
    );
  });

  it('enforces domain/site isolation and returns null when site is missing', async () => {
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
    });

    expect(result).toBeNull();
    expect(prisma.pageVersion.findFirst).not.toHaveBeenCalled();
  });

  it('resolves provenance-verified pageFingerprint only when URLs match', () => {
    const fp = { mainHeading: 'Accessibility Portal', landmarkCount: 4 };

    expect(
      resolveProvenPageFingerprint({
        guidanceFingerprint: fp,
        matchedScanPage: null,
        matchedPageVersionUrl: null,
      })
    ).toEqual(fp);

    expect(
      resolveProvenPageFingerprint({
        guidanceFingerprint: null,
        matchedScanPage: {
          url: 'https://bad-demo.unifinitylab.com/',
          canonicalUrl: 'https://bad-demo.unifinitylab.com/',
          pageFingerprintJson: fp,
        },
        matchedPageVersionUrl: 'https://bad-demo.unifinitylab.com/',
      })
    ).toEqual(fp);

    expect(
      resolveProvenPageFingerprint({
        guidanceFingerprint: null,
        matchedScanPage: {
          url: 'https://bad-demo.unifinitylab.com/other',
          canonicalUrl: 'https://bad-demo.unifinitylab.com/other',
          pageFingerprintJson: fp,
        },
        matchedPageVersionUrl: 'https://bad-demo.unifinitylab.com/',
      })
    ).toBeNull();
  });
});
