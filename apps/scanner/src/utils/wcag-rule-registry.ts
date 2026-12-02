/**
 * WCAG Rule Registry - Maps WCAG IDs to their metadata (level, title, etc.)
 * Delegates to @raawi-x/core wcag-metadata so all WCAG 2.1 & 2.2 criteria stay in sync.
 */

import { getWCAGRule } from '@raawi-x/core';

export interface WCAGRuleMeta {
  wcagId: string;
  level: 'A' | 'AA' | 'AAA';
  title: string;
}

/**
 * Get WCAG rule metadata by ID (supports all WCAG 2.1 & 2.2 criteria)
 */
export function getWCAGRuleMeta(wcagId: string | null | undefined): WCAGRuleMeta | null {
  if (!wcagId) return null;
  const rule = getWCAGRule(wcagId);
  if (!rule) return null;
  return {
    wcagId: rule.wcagId,
    level: rule.level,
    title: rule.title.en,
  };
}

/**
 * Get level for a finding from wcagId or ruleId
 * Returns: 'A' | 'AA' | 'AAA' | 'Heuristic' | 'Review' | null
 */
export function getFindingLevel(
  wcagId: string | null | undefined,
  ruleId?: string | null,
  dbLevel?: string | null
): 'A' | 'AA' | 'AAA' | 'Heuristic' | 'Review' | null {
  if (dbLevel && (dbLevel === 'A' || dbLevel === 'AA' || dbLevel === 'AAA')) {
    return dbLevel as 'A' | 'AA' | 'AAA';
  }

  const ruleMeta = getWCAGRuleMeta(wcagId);
  if (ruleMeta) {
    return ruleMeta.level;
  }

  if (ruleId) {
    const lowerRuleId = ruleId.toLowerCase();
    if (lowerRuleId.includes('heuristic')) {
      return 'Heuristic';
    }
    if (lowerRuleId.includes('review')) {
      return 'Review';
    }
  }

  return null;
}
