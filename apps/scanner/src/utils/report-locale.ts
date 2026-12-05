export type SupportedReportLocale = 'en' | 'ar';

export function normalizeReportLocale(value?: string | null): SupportedReportLocale | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'ar' || trimmed.startsWith('ar-')) return 'ar';
  if (trimmed === 'en' || trimmed.startsWith('en-')) return 'en';
  return null;
}

/**
 * Resolves the effective report language for a single export request:
 * 1. Explicit request locale ('en' | 'ar') always takes precedence.
 * 2. Otherwise falls back to caller/dashboard/request default locale.
 * 3. Defaults to 'en' when neither is provided.
 */
export function resolveReportLocale(
  explicitLocale?: string | null,
  defaultLocale?: string | null
): SupportedReportLocale {
  return normalizeReportLocale(explicitLocale) ?? normalizeReportLocale(defaultLocale) ?? 'en';
}
