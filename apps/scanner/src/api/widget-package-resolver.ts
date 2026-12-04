import { AssistiveMapGenerator } from '../assistive/assistive-map-generator.js';
import { StructuredLogger } from '../utils/logger.js';

export interface ScanPageCandidate {
  url: string;
  canonicalUrl?: string | null;
  finalUrl?: string | null;
  pageFingerprintJson?: unknown;
}

export interface PageVersionMatchResult {
  pageVersionId: string;
  matchedUrl: string;
  matchConfidence: 'high' | 'medium' | 'low';
  matchedScanPage: ScanPageCandidate | null;
  provenanceOutcome: 'exact_scan_match' | 'legacy_unbound_fingerprint_match';
}

export interface ProvenanceLogger {
  info: (message: string, metadata?: Record<string, unknown>) => void;
  warn: (message: string, metadata?: Record<string, unknown>) => void;
}

function computeExpectedFingerprintHash(pageFingerprintJson: unknown): string | null {
  if (!pageFingerprintJson || typeof pageFingerprintJson !== 'object') {
    return null;
  }
  const fp = pageFingerprintJson as { title?: string; firstHeading?: string; mainTextHash?: string };
  if (!fp.title && !fp.firstHeading && !fp.mainTextHash) {
    return null;
  }
  return AssistiveMapGenerator.computeFingerprintHash({
    title: fp.title,
    firstHeading: fp.firstHeading,
    mainTextHash: fp.mainTextHash,
  });
}

/**
 * Resolves the PageVersion belonging to the latest completed scan with strict
 * provenance enforcement:
 * 1. Prefer an exact `scanId === latestScanId` match (ordered by `updatedAt: desc`).
 * 2. Never fall back to a PageVersion explicitly bound to a different `scanId`.
 * 3. Only allow a legacy unbound PageVersion (`scanId === null`) when its site,
 *    canonical/final URL, and `fingerprintHash` exactly match the latest scan's page.
 * 4. Return `null` when provenance cannot be established.
 */
export async function resolveLatestScanPageVersion(params: {
  prisma: any;
  latestScanId: string;
  requestDomain: string;
  requestUrl: string;
  canonicalUrl: string;
  langAgnosticUrl: string;
  logger?: ProvenanceLogger;
}): Promise<PageVersionMatchResult | null> {
  const { prisma, latestScanId, requestDomain, requestUrl, canonicalUrl, langAgnosticUrl } = params;
  const logger: ProvenanceLogger = params.logger ?? new StructuredLogger(latestScanId);

  if (!prisma || !latestScanId) {
    return null;
  }

  const scan = await prisma.scan.findUnique({
    where: { scanId: latestScanId },
    include: {
      pages: {
        where: {
          OR: [
            { url: canonicalUrl },
            { canonicalUrl },
            { finalUrl: requestUrl },
            { url: langAgnosticUrl },
            { canonicalUrl: langAgnosticUrl },
            { finalUrl: langAgnosticUrl },
          ],
        },
        orderBy: { pageNumber: 'asc' },
        take: 1,
      },
    },
  });

  if (!scan || !scan.pages || scan.pages.length === 0) {
    logger.warn('Widget PageVersion provenance: scan or matching page not found', {
      latestScanId,
      pageVersionId: null,
      pageVersionScanId: null,
      generatedAt: null,
      updatedAt: null,
      fingerprintMatch: 'not_applicable',
      outcome: 'scan_not_found_or_page_missing',
    });
    return null;
  }

  const matchedScanPage: ScanPageCandidate = scan.pages[0];
  const site = await prisma.site.findFirst({
    where: { domain: requestDomain },
  });

  if (!site) {
    logger.warn('Widget PageVersion provenance: site not found for domain', {
      latestScanId,
      pageVersionId: null,
      pageVersionScanId: null,
      generatedAt: null,
      updatedAt: null,
      fingerprintMatch: 'not_applicable',
      outcome: 'site_not_found',
    });
    return null;
  }

  const targetCanonical = matchedScanPage.canonicalUrl || canonicalUrl;
  const candidateUrls = Array.from(
    new Set(
      [
        targetCanonical,
        canonicalUrl,
        matchedScanPage.finalUrl,
        langAgnosticUrl,
      ].filter((v): v is string => typeof v === 'string' && v.length > 0)
    )
  );

  const expectedFingerprintHash = computeExpectedFingerprintHash(matchedScanPage.pageFingerprintJson);

  // 1. Prefer PageVersion explicitly bound to latestScanId (ordered by updatedAt desc, not generatedAt)
  const exactMatch = await prisma.pageVersion.findFirst({
    where: {
      siteId: site.id,
      scanId: latestScanId,
      OR: candidateUrls.flatMap((u) => [{ canonicalUrl: u }, { finalUrl: u }]),
    },
    orderBy: [{ updatedAt: 'desc' }, { generatedAt: 'desc' }],
    include: { assistiveMap: true },
  });

  if (exactMatch) {
    const fpMatchStatus =
      expectedFingerprintHash && exactMatch.fingerprintHash
        ? exactMatch.fingerprintHash === expectedFingerprintHash
          ? 'exact'
          : 'mismatch'
        : 'not_applicable';

    logger.info('Widget PageVersion provenance resolved', {
      latestScanId,
      pageVersionId: exactMatch.id,
      pageVersionScanId: exactMatch.scanId ?? null,
      generatedAt: exactMatch.generatedAt ?? null,
      updatedAt: exactMatch.updatedAt ?? null,
      fingerprintMatch: fpMatchStatus,
      outcome: 'exact_scan_match',
    });

    return {
      pageVersionId: exactMatch.id,
      matchedUrl: exactMatch.canonicalUrl,
      matchConfidence: 'high',
      matchedScanPage,
      provenanceOutcome: 'exact_scan_match',
    };
  }

  // 2. Safe legacy fallback: ONLY unbound rows (scanId === null) with exact fingerprintHash match
  if (expectedFingerprintHash) {
    const legacyMatch = await prisma.pageVersion.findFirst({
      where: {
        siteId: site.id,
        scanId: null,
        fingerprintHash: expectedFingerprintHash,
        OR: candidateUrls.flatMap((u) => [{ canonicalUrl: u }, { finalUrl: u }]),
      },
      orderBy: [{ updatedAt: 'desc' }, { generatedAt: 'desc' }],
      include: { assistiveMap: true },
    });

    if (legacyMatch) {
      logger.info('Widget PageVersion provenance resolved via legacy unbound fingerprint match', {
        latestScanId,
        pageVersionId: legacyMatch.id,
        pageVersionScanId: null,
        generatedAt: legacyMatch.generatedAt ?? null,
        updatedAt: legacyMatch.updatedAt ?? null,
        fingerprintMatch: 'legacy_exact',
        outcome: 'legacy_unbound_fingerprint_match',
      });

      return {
        pageVersionId: legacyMatch.id,
        matchedUrl: legacyMatch.canonicalUrl,
        matchConfidence: 'high',
        matchedScanPage,
        provenanceOutcome: 'legacy_unbound_fingerprint_match',
      };
    }
  }

  logger.warn('Widget PageVersion provenance could not be established; refusing historical fallback', {
    latestScanId,
    pageVersionId: null,
    pageVersionScanId: null,
    generatedAt: null,
    updatedAt: null,
    fingerprintMatch: expectedFingerprintHash ? 'mismatch_or_absent' : 'missing_scan_fingerprint',
    outcome: 'provenance_unverified',
  });

  return null;
}

/**
 * Safely resolves the page fingerprint only when provenance is proven
 * to belong to the same canonical URL and scan version.
 */
export function resolveProvenPageFingerprint(params: {
  guidanceFingerprint?: unknown;
  matchedScanPage?: ScanPageCandidate | null;
  matchedPageVersionUrl?: string | null;
}): unknown {
  if (params.guidanceFingerprint) {
    return params.guidanceFingerprint;
  }
  const page = params.matchedScanPage;
  if (!page?.pageFingerprintJson || !params.matchedPageVersionUrl) {
    return null;
  }
  const pageUrls = [page.canonicalUrl, page.url, page.finalUrl].filter(Boolean);
  if (pageUrls.includes(params.matchedPageVersionUrl)) {
    return page.pageFingerprintJson;
  }
  return null;
}
