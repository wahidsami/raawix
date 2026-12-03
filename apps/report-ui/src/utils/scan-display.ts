import { formatDateTime, type SupportedLocale } from './date-format.ts';

export interface ScanIdentityInput {
  scanId?: string | null;
  name?: string | null;
  hostname?: string | null;
  seedUrl?: string | null;
  startedAt?: string | Date | null;
  createdAt?: string | Date | null;
  property?: {
    domain?: string | null;
    displayNameEn?: string | null;
    displayNameAr?: string | null;
  } | null;
}

function extractDomainFromUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    return parsed.hostname;
  } catch {
    return '';
  }
}

export function getScanWebsiteLabel(scan: ScanIdentityInput, locale: SupportedLocale): string {
  const propName =
    locale === 'ar'
      ? scan.property?.displayNameAr?.trim() || scan.property?.displayNameEn?.trim()
      : scan.property?.displayNameEn?.trim() || scan.property?.displayNameAr?.trim();

  if (propName) return propName;
  if (scan.property?.domain?.trim()) return scan.property.domain.trim();
  if (scan.hostname?.trim()) return scan.hostname.trim();
  return extractDomainFromUrl(scan.seedUrl);
}

/**
 * Returns a human-friendly display name for a scan:
 * 1. Custom persisted `scan.name` if present and non-empty.
 * 2. Derived `<website name or domain> — <localized scan date and time>`.
 * 3. `<website name or domain>` if timestamp is missing or invalid.
 * Never returns "Untitled Scan" when a domain or website identity exists.
 */
export function getScanDisplayName(
  scan: ScanIdentityInput,
  locale: SupportedLocale,
  fallbackLabel?: string
): string {
  const customName = scan.name?.trim();
  if (customName) {
    return customName;
  }

  const websiteLabel = getScanWebsiteLabel(scan, locale);
  const formattedDate = formatDateTime(scan.startedAt ?? scan.createdAt, locale, '');

  if (websiteLabel && formattedDate) {
    return `${websiteLabel} — ${formattedDate}`;
  }
  if (websiteLabel) {
    return websiteLabel;
  }
  if (formattedDate) {
    return formattedDate;
  }
  return scan.scanId?.trim() || fallbackLabel || (locale === 'ar' ? 'مسح' : 'Scan');
}
