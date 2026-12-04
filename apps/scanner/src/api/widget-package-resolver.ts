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
}

/**
 * Resolves the PageVersion belonging to the latest completed scan first,
 * with deterministic descending `generatedAt` ordering so historical
 * PageVersions never shadow newer scans.
 */
export async function resolveLatestScanPageVersion(params: {
  prisma: any;
  latestScanId: string;
  requestDomain: string;
  requestUrl: string;
  canonicalUrl: string;
  langAgnosticUrl: string;
}): Promise<PageVersionMatchResult | null> {
  const { prisma, latestScanId, requestDomain, requestUrl, canonicalUrl, langAgnosticUrl } = params;
  if (!prisma || !latestScanId) return null;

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
    return null;
  }

  const matchedScanPage: ScanPageCandidate = scan.pages[0];
  const site = await prisma.site.findFirst({
    where: { domain: requestDomain },
  });

  if (!site) {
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

  // 1. Prefer PageVersion explicitly created by latestScanId
  let pageVersion = await prisma.pageVersion.findFirst({
    where: {
      siteId: site.id,
      scanId: latestScanId,
      OR: candidateUrls.flatMap((u) => [{ canonicalUrl: u }, { finalUrl: u }]),
    },
    orderBy: { generatedAt: 'desc' },
    include: { assistiveMap: true },
  });

  // 2. Deterministic fallback (latest generatedAt) if legacy PageVersion lacked scanId
  if (!pageVersion) {
    pageVersion = await prisma.pageVersion.findFirst({
      where: {
        siteId: site.id,
        OR: candidateUrls.flatMap((u) => [{ canonicalUrl: u }, { finalUrl: u }]),
      },
      orderBy: { generatedAt: 'desc' },
      include: { assistiveMap: true },
    });
  }

  if (!pageVersion) {
    return null;
  }

  return {
    pageVersionId: pageVersion.id,
    matchedUrl: pageVersion.canonicalUrl,
    matchConfidence: 'high',
    matchedScanPage,
  };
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
