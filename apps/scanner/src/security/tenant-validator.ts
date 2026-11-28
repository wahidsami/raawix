import { getPrismaClient } from '../db/client.js';
import { getHostname } from '../crawler/url-utils.js';
import { config } from '../config.js';
import type { Site, Property } from '@prisma/client';

export interface TenantValidationOptions {
  entityCode?: string;
  origin?: string;
  referer?: string;
  pageUrl?: string;
  allowLocalhost?: boolean;
}

export interface TenantValidationResult {
  valid: boolean;
  entityCode: string;
  entityId?: string;
  siteId?: string;
  propertyId?: string;
  matchedDomain?: string;
  error?: string;
  statusCode?: number;
}

export type TenantValidationOverride = (options: TenantValidationOptions) => Promise<TenantValidationResult | null> | TenantValidationResult | null;

let customValidationOverride: TenantValidationOverride | null = null;

export function setTenantValidationOverride(override: TenantValidationOverride | null): void {
  customValidationOverride = override;
}

/**
 * Safely extracts clean hostname without protocol or path.
 * Returns null if string is missing or invalid.
 */
export function extractCleanHostname(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    // If lacks protocol, add dummy protocol for standard URL parsing
    const urlToParse = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(urlToParse);
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Checks whether an incoming hostname matches a registered target domain
 * (supports exact match and registered domain suffix match e.g. sub.portal.gov.sa matches portal.gov.sa).
 */
export function isDomainAuthorized(incomingHost: string, registeredDomain: string): boolean {
  const normIncoming = incomingHost.toLowerCase().trim();
  const normRegistered = registeredDomain.toLowerCase().trim();

  // Strip ports if present
  const cleanIncoming = normIncoming.split(':')[0];
  const cleanRegistered = normRegistered.split(':')[0];

  if (cleanIncoming === cleanRegistered) return true;
  if (cleanIncoming.endsWith(`.${cleanRegistered}`)) return true;

  return false;
}

/**
 * Evaluates whether a hostname represents a local loopback or local network address.
 */
export function isLocalAddress(hostname: string): boolean {
  const clean = hostname.split(':')[0].toLowerCase();
  return (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean === '::1' ||
    clean === '[::1]' ||
    clean.endsWith('.local')
  );
}

/**
 * Authoritative Tenant & Domain Resolver
 * 
 * Verifies that the requested entity exists and that the requesting origin or pageUrl
 * corresponds to a registered domain authorized for that entity.
 */
export async function resolveAndValidateTenant(options: TenantValidationOptions): Promise<TenantValidationResult> {
  if (customValidationOverride) {
    const overridden = await customValidationOverride(options);
    if (overridden) return overridden;
  }

  const rawEntityCode = (options.entityCode || '').trim();
  const allowLocal = options.allowLocalhost ?? (config.allowLocalhost || process.env.NODE_ENV !== 'production');

  // 1. Extract hostname from Origin, Referer, or PageUrl in priority order
  const incomingHost =
    extractCleanHostname(options.origin) ||
    extractCleanHostname(options.referer) ||
    extractCleanHostname(options.pageUrl);

  const prisma = await getPrismaClient();

  // 2. Fallback when database is unavailable (e.g. offline unit test harnesses)
  if (!prisma) {
    if (rawEntityCode) {
      return {
        valid: true,
        entityCode: rawEntityCode,
        siteId: '00000000-0000-0000-0000-000000000001',
        matchedDomain: incomingHost || 'localhost',
      };
    }
    return {
      valid: false,
      entityCode: 'unassigned',
      error: 'Tenant resolution requires an authoritative entityCode',
      statusCode: 400,
    };
  }

  // 3. Reject missing entityCode if domain cannot be resolved
  if (!rawEntityCode) {
    if (incomingHost) {
      // Attempt domain reverse-lookup
      const matchedSite = await prisma.site.findFirst({
        where: {
          OR: [
            { domain: incomingHost },
            { domain: { contains: incomingHost, mode: 'insensitive' } },
          ],
        },
        include: {
          property: {
            include: {
              entity: true,
            },
          },
        },
      });

      let matchedEntity = matchedSite?.property?.entity || null;
      if (matchedSite && !matchedEntity && matchedSite.entityId) {
        matchedEntity = await prisma.entity.findUnique({
          where: { id: matchedSite.entityId },
        });
      }

      if (matchedSite && matchedEntity) {
        return {
          valid: true,
          entityCode: matchedEntity.code,
          entityId: matchedEntity.id,
          siteId: matchedSite.id,
          propertyId: matchedSite.propertyId || undefined,
          matchedDomain: matchedSite.domain,
        };
      }
    }

    return {
      valid: false,
      entityCode: 'unassigned',
      error: 'Missing entityCode and unable to resolve registered tenant from domain',
      statusCode: 400,
    };
  }

  // 4. Resolve entity from database
  const entity = await prisma.entity.findFirst({
    where: {
      code: {
        equals: rawEntityCode,
        mode: 'insensitive',
      },
    },
    include: {
      properties: {
        include: {
          sites: true,
        },
      },
    },
  });

  if (!entity) {
    return {
      valid: false,
      entityCode: rawEntityCode,
      error: `Entity not found for code: ${rawEntityCode}`,
      statusCode: 404,
    };
  }

  // Check entity status if applicable
  if ((entity as any).status === 'inactive' || (entity as any).status === 'suspended') {
    return {
      valid: false,
      entityCode: rawEntityCode,
      entityId: entity.id,
      error: `Entity account is inactive: ${rawEntityCode}`,
      statusCode: 403,
    };
  }

  const allSites: Site[] = (entity.properties || []).flatMap((p: any) => p.sites || []);
  const primaryProperty = entity.properties?.[0];
  const primarySite = primaryProperty?.sites?.[0];

  // 5. If no incoming host could be extracted
  if (!incomingHost) {
    // If local dev is allowed and request has no origin/referer, permit with entity's primary site
    if (allowLocal) {
      return {
        valid: true,
        entityCode: entity.code,
        entityId: entity.id,
        siteId: primarySite?.id || primaryProperty?.id || '00000000-0000-0000-0000-000000000001',
        matchedDomain: primarySite?.domain || primaryProperty?.domain || 'localhost',
      };
    }

    return {
      valid: false,
      entityCode: entity.code,
      entityId: entity.id,
      error: 'Missing request origin or page URL for domain validation',
      statusCode: 400,
    };
  }

  // 6. Handle Localhost / Local Address in development/staging
  if (isLocalAddress(incomingHost) && allowLocal) {
    return {
      valid: true,
      entityCode: entity.code,
      entityId: entity.id,
      siteId: primarySite?.id || primaryProperty?.id || '00000000-0000-0000-0000-000000000001',
      matchedDomain: incomingHost,
    };
  }

  // 7. Verify incomingHost against registered Sites and Properties for this entity
  let matchedSite = allSites.find((s: Site) => isDomainAuthorized(incomingHost, s.domain));
  let matchedProperty = (entity.properties || []).find((p: Property) => isDomainAuthorized(incomingHost, p.domain));

  if (!matchedSite && !matchedProperty) {
    return {
      valid: false,
      entityCode: entity.code,
      entityId: entity.id,
      error: `Domain '${incomingHost}' is not authorized for entity '${entity.code}'`,
      statusCode: 403,
    };
  }

  return {
    valid: true,
    entityCode: entity.code,
    entityId: entity.id,
    siteId: matchedSite?.id || matchedProperty?.id,
    propertyId: matchedProperty?.id,
    matchedDomain: matchedSite?.domain || matchedProperty?.domain || incomingHost,
  };
}
