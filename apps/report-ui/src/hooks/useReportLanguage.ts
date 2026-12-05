import { useState } from 'react';

export type ReportLanguage = 'en' | 'ar';

/**
 * Resolves the effective report language:
 * 1. Explicit selection always takes precedence.
 * 2. Otherwise defaults to the current dashboard interface language.
 */
export function resolveReportLanguage(
  explicitLanguage?: string | null,
  dashboardLanguage?: string | null
): ReportLanguage {
  if (explicitLanguage === 'en' || explicitLanguage === 'ar') {
    return explicitLanguage;
  }
  return dashboardLanguage === 'ar' ? 'ar' : 'en';
}

/**
 * Manages an export-level report language preference.
 * Tracks dashboard language until the user explicitly picks 'en' or 'ar'.
 */
export function useReportLanguage(dashboardLanguage: string) {
  const [explicitLanguage, setExplicitLanguage] = useState<ReportLanguage | null>(null);
  const reportLanguage = resolveReportLanguage(explicitLanguage, dashboardLanguage);

  return {
    reportLanguage,
    explicitLanguage,
    setReportLanguage: (lang: ReportLanguage) => setExplicitLanguage(lang),
    resetReportLanguage: () => setExplicitLanguage(null),
  };
}
