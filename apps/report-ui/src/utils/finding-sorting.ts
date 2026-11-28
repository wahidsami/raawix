/**
 * DGA-18: Severity-First Finding Sorting
 *
 * Requirements:
 * 1. Critical findings precede High/Serious findings.
 * 2. High/Serious findings precede Moderate findings.
 * 3. Moderate findings precede Low/Minor findings.
 * 4. Passed findings are positioned last according to product convention.
 * 5. Severity and WCAG conformance level (A, AA, AAA) are separate concepts.
 *    Changing a finding's WCAG level does NOT alter its severity priority.
 */

export type FindingSeverity =
  | 'critical'
  | 'serious'
  | 'high'
  | 'important'
  | 'moderate'
  | 'medium'
  | 'low'
  | 'minor'
  | 'info';

const SEVERITY_ORDER: Record<string, number> = {
  critical: 1,
  serious: 2,
  high: 2,
  important: 2,
  moderate: 3,
  medium: 3,
  low: 4,
  minor: 4,
  info: 5,
};

export function getSeverityRank(severity?: string | null): number {
  if (!severity) return 99;
  const s = severity.toLowerCase().trim();
  return SEVERITY_ORDER[s] ?? 99;
}

export interface SortableFinding {
  status?: string | null;
  severity?: string | null;
  level?: string | null; // Note: may contain legacy severity keyword, but NEVER treats A, AA, AAA as severity
  wcagId?: string | null;
  ruleId?: string | null;
}

export function extractSeverity(finding: SortableFinding): string | undefined {
  if (finding.severity && typeof finding.severity === 'string') {
    return finding.severity;
  }
  // If finding.level is a known severity keyword (e.g. "Critical", "Moderate"), treat it as severity
  if (finding.level && typeof finding.level === 'string') {
    const l = finding.level.toLowerCase().trim();
    if (l in SEVERITY_ORDER) {
      return l;
    }
  }
  return undefined;
}

export function compareFindingsSeverity(a: SortableFinding, b: SortableFinding): number {
  // 1. Sort Passed/Working/Non-violation items last
  const aIsPass = a.status === 'pass' || a.status === 'working';
  const bIsPass = b.status === 'pass' || b.status === 'working';
  if (aIsPass !== bIsPass) return aIsPass ? 1 : -1;

  // 2. Sort by severity strictly (Critical -> High/Serious -> Moderate/Medium -> Low/Minor)
  const aSev = getSeverityRank(extractSeverity(a));
  const bSev = getSeverityRank(extractSeverity(b));
  if (aSev !== bSev) return aSev - bSev;

  // 3. Secondary deterministic sort by wcagId or ruleId
  const aWcag = a.wcagId || a.ruleId || '';
  const bWcag = b.wcagId || b.ruleId || '';
  return aWcag.localeCompare(bWcag);
}
