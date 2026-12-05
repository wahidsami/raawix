import { getHostname } from '../crawler/url-utils.js';

export type ScanContextType = 'ON_THE_FLY' | 'ENTITY_PROPERTY' | 'LEGACY_UNCLASSIFIED';
export type ScanOriginType = 'USER_DASHBOARD' | 'API_LEGACY' | 'PUBLIC_ASSESSMENT';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ScanContextValidationError extends Error {
  public readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'ScanContextValidationError';
    this.statusCode = statusCode;
  }
}

export function normalizeDomainHost(domainOrUrl: string): string {
  const trimmed = domainOrUrl.trim().toLowerCase();
  let host = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    host = getHostname(trimmed).toLowerCase();
  } else {
    host = trimmed.split('/')[0];
  }
  return host.replace(/^www\./, '');
}

export function doesSeedUrlMatchPropertyDomain(seedUrl: string, propertyDomain: string): boolean {
  if (!seedUrl || !propertyDomain) return false;
  try {
    const seedHost = getHostname(seedUrl).toLowerCase();
    const propHost = propertyDomain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
    if (seedHost === propHost) return true;
    const normSeed = seedHost.replace(/:\d+$/, '').replace(/^www\./, '');
    const normProp = propHost.replace(/:\d+$/, '').replace(/^www\./, '');
    return normSeed === normProp;
  } catch {
    return false;
  }
}

/**
 * Enforces that global / On-the-fly scan creation never carries Entity or Property associations.
 */
export function validateOnTheFlyScanInput(body: Record<string, unknown>): {
  scanContext: 'ON_THE_FLY';
  entityId: undefined;
  propertyId: undefined;
} {
  if (body.entityId !== undefined && body.entityId !== null && body.entityId !== '') {
    throw new ScanContextValidationError(
      400,
      'Global on-the-fly scans cannot specify entityId. Use the entity property scan workflow.'
    );
  }
  if (body.propertyId !== undefined && body.propertyId !== null && body.propertyId !== '') {
    throw new ScanContextValidationError(
      400,
      'Global on-the-fly scans cannot specify propertyId. Use the entity property scan workflow.'
    );
  }
  return {
    scanContext: 'ON_THE_FLY',
    entityId: undefined,
    propertyId: undefined,
  };
}

/**
 * Validates and authorizes an Entity + Property registered scan request.
 */
export async function validateEntityPropertyScanInput(params: {
  prisma: any;
  entityId?: string;
  propertyId?: string;
  seedUrl?: string;
}): Promise<{
  scanContext: 'ENTITY_PROPERTY';
  entityId: string;
  propertyId: string;
  propertyDomain: string;
}> {
  const { prisma, entityId, propertyId, seedUrl } = params;

  if (!entityId || !UUID_REGEX.test(entityId)) {
    throw new ScanContextValidationError(400, 'Valid entityId UUID is required for entity property scans');
  }
  if (!propertyId || !UUID_REGEX.test(propertyId)) {
    throw new ScanContextValidationError(400, 'Valid propertyId UUID is required for entity property scans');
  }
  if (!seedUrl || typeof seedUrl !== 'string') {
    throw new ScanContextValidationError(400, 'seedUrl is required');
  }
  if (!prisma) {
    throw new ScanContextValidationError(503, 'Database unavailable to verify entity property ownership');
  }

  const entity = await prisma.entity.findUnique({
    where: { id: entityId },
    select: { id: true, code: true },
  });
  if (!entity) {
    throw new ScanContextValidationError(404, `Entity not found: ${entityId}`);
  }

  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { id: true, entityId: true, domain: true },
  });
  if (!property) {
    throw new ScanContextValidationError(404, `Property not found: ${propertyId}`);
  }

  if (property.entityId !== entity.id) {
    throw new ScanContextValidationError(
      403,
      `Property ${propertyId} does not belong to entity ${entityId}`
    );
  }

  if (!doesSeedUrlMatchPropertyDomain(seedUrl, property.domain)) {
    throw new ScanContextValidationError(
      400,
      `Submitted URL does not match registered property domain (${property.domain})`
    );
  }

  return {
    scanContext: 'ENTITY_PROPERTY',
    entityId: entity.id,
    propertyId: property.id,
    propertyDomain: property.domain,
  };
}

/**
 * Reads the authoritative scanContext, entityId, and propertyId from the persisted Scan row.
 */
export async function resolveAuthoritativeScanContext(
  prisma: any,
  scanId: string
): Promise<{
  scanContext: ScanContextType;
  scanOrigin: ScanOriginType;
  entityId: string | null;
  propertyId: string | null;
}> {
  if (!prisma || !scanId) {
    return { scanContext: 'ON_THE_FLY', scanOrigin: 'USER_DASHBOARD', entityId: null, propertyId: null };
  }
  const scan = await prisma.scan.findUnique({
    where: { scanId },
    select: { scanContext: true, scanOrigin: true, entityId: true, propertyId: true },
  });
  if (!scan) {
    return { scanContext: 'ON_THE_FLY', scanOrigin: 'USER_DASHBOARD', entityId: null, propertyId: null };
  }
  return {
    scanContext: (scan.scanContext as ScanContextType) || 'LEGACY_UNCLASSIFIED',
    scanOrigin: (scan.scanOrigin as ScanOriginType) || 'USER_DASHBOARD',
    entityId: scan.entityId ?? null,
    propertyId: scan.propertyId ?? null,
  };
}
