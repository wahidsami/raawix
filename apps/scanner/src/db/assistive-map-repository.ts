import { getPrismaClient } from './client.js';
import { StructuredLogger } from '../utils/logger.js';
import { getHostname, stripLanguageParams } from '../crawler/url-utils.js';
import type { AssistiveMap, ConfidenceSummary } from '../assistive/assistive-map-generator.js';

/**
 * Repository for assistive map persistence
 */
export class AssistiveMapRepository {
  private logger: StructuredLogger;

  constructor() {
    this.logger = new StructuredLogger();
  }

  /**
   * Get or create an isolated Site owned by a specific registered Property
   */
  async getOrCreateSiteForProperty(
    domain: string,
    propertyId: string,
    entityId: string
  ): Promise<string | null> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return null;
    }

    try {
      const site = await prisma.site.upsert({
        where: { propertyId },
        create: {
          domain,
          propertyId,
          entityId,
        },
        update: {
          domain,
          entityId,
          updatedAt: new Date(),
        },
      });

      return site.id;
    } catch (error) {
      this.logger.error('Failed to get or create property-owned site', {
        domain,
        propertyId,
        entityId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return null;
    }
  }

  /**
   * Get or create site by domain (legacy unbound fallback)
   */
  async getOrCreateSite(domain: string): Promise<string | null> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return null;
    }

    try {
      const existing = await prisma.site.findFirst({
        where: { domain, propertyId: null },
      });

      if (existing) {
        const updated = await prisma.site.update({
          where: { id: existing.id },
          data: { updatedAt: new Date() },
        });
        return updated.id;
      }

      const created = await prisma.site.create({
        data: { domain },
      });

      return created.id;
    } catch (error) {
      this.logger.error('Failed to get or create site', {
        domain,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return null;
    }
  }

  /**
   * Get or create page version
   */
  async getOrCreatePageVersion(
    siteId: string,
    canonicalUrl: string,
    finalUrl: string | undefined,
    fingerprintHash: string,
    scanId: string | undefined
  ): Promise<string | null> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return null;
    }

    try {
      const pageVersion = await prisma.pageVersion.upsert({
        where: {
          siteId_canonicalUrl_fingerprintHash: {
            siteId,
            canonicalUrl,
            fingerprintHash,
          },
        },
        create: {
          siteId,
          canonicalUrl,
          finalUrl: finalUrl || null,
          fingerprintHash,
          scanId: scanId || null,
        },
        update: {
          finalUrl: finalUrl || null,
          scanId: scanId || null,
          updatedAt: new Date(),
        },
      });

      return pageVersion.id;
    } catch (error) {
      this.logger.error('Failed to get or create page version', {
        siteId,
        canonicalUrl,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return null;
    }
  }

  /**
   * Upsert assistive map
   */
  async upsertAssistiveMap(
    pageVersionId: string,
    map: AssistiveMap,
    confidenceSummary: ConfidenceSummary
  ): Promise<boolean> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return false;
    }

    try {
      await prisma.assistiveMap.upsert({
        where: { pageVersionId },
        create: {
          pageVersionId,
          json: map as any,
          confidenceSummary: confidenceSummary as any,
        },
        update: {
          json: map as any,
          confidenceSummary: confidenceSummary as any,
          updatedAt: new Date(),
        },
      });

      return true;
    } catch (error) {
      this.logger.error('Failed to upsert assistive map', {
        pageVersionId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return false;
    }
  }

  /**
   * Get assistive map for page version
   */
  async getAssistiveMap(pageVersionId: string): Promise<{ map: AssistiveMap; confidenceSummary: ConfidenceSummary } | null> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return null;
    }

    try {
      const assistiveMap = await prisma.assistiveMap.findUnique({
        where: { pageVersionId },
      });

      if (!assistiveMap) {
        return null;
      }

      return {
        map: assistiveMap.json as AssistiveMap,
        confidenceSummary: assistiveMap.confidenceSummary as ConfidenceSummary,
      };
    } catch (error) {
      this.logger.error('Failed to get assistive map', {
        pageVersionId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return null;
    }
  }

  /**
   * Find page version by URL (with matching strategies)
   */
  async findPageVersionByUrl(
    domain: string,
    requestUrl: string,
    canonicalUrl: string,
    propertyId?: string | null
  ): Promise<{ pageVersionId: string; matchedUrl: string; matchConfidence: 'high' | 'medium' | 'low' } | null> {
    const prisma = await getPrismaClient();
    if (!prisma) {
      return null;
    }

    try {
      // Get site (strictly property-scoped when propertyId is known)
      const site = propertyId
        ? await prisma.site.findUnique({ where: { propertyId } })
        : await prisma.site.findFirst({
            where: { domain },
            orderBy: { updatedAt: 'desc' },
          });

      if (!site) {
        return null;
      }

      // Strategy 1: Exact canonical URL match
      let pageVersion = await prisma.pageVersion.findFirst({
        where: {
          siteId: site.id,
          canonicalUrl,
        },
        orderBy: {
          generatedAt: 'desc',
        },
      });

      if (pageVersion) {
        return {
          pageVersionId: pageVersion.id,
          matchedUrl: pageVersion.canonicalUrl,
          matchConfidence: 'high',
        };
      }

      // Strategy 2: Final URL match
      pageVersion = await prisma.pageVersion.findFirst({
        where: {
          siteId: site.id,
          finalUrl: requestUrl,
        },
        orderBy: {
          generatedAt: 'desc',
        },
      });

      if (pageVersion) {
        return {
          pageVersionId: pageVersion.id,
          matchedUrl: pageVersion.finalUrl || pageVersion.canonicalUrl,
          matchConfidence: 'high',
        };
      }

      // Strategy 2b: Language-agnostic canonical match (exact page identity under language toggle)
      const langAgnosticUrl = stripLanguageParams(canonicalUrl);
      if (langAgnosticUrl !== canonicalUrl) {
        pageVersion = await prisma.pageVersion.findFirst({
          where: {
            siteId: site.id,
            OR: [
              { canonicalUrl: langAgnosticUrl },
              { finalUrl: langAgnosticUrl },
            ],
          },
          orderBy: {
            generatedAt: 'desc',
          },
        });

        if (pageVersion) {
          return {
            pageVersionId: pageVersion.id,
            matchedUrl: pageVersion.canonicalUrl,
            matchConfidence: 'high',
          };
        }
      }

      // Strategy 3: Queryless match
      const requestUrlObj = new URL(requestUrl);
      requestUrlObj.search = '';
      const querylessUrl = requestUrlObj.toString();

      pageVersion = await prisma.pageVersion.findFirst({
        where: {
          siteId: site.id,
          OR: [
            { canonicalUrl: { startsWith: querylessUrl.split('?')[0] } },
            { finalUrl: { startsWith: querylessUrl.split('?')[0] } },
          ],
        },
        orderBy: {
          generatedAt: 'desc',
        },
      });

      if (pageVersion) {
        return {
          pageVersionId: pageVersion.id,
          matchedUrl: pageVersion.canonicalUrl,
          matchConfidence: 'medium',
        };
      }

      return null;
    } catch (error) {
      this.logger.error('Failed to find page version by URL', {
        domain,
        requestUrl,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return null;
    }
  }
}

export const assistiveMapRepository = new AssistiveMapRepository();

