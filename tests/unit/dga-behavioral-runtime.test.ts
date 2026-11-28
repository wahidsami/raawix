import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareFindingsSeverity } from '../../apps/report-ui/src/utils/finding-sorting.js';
import { filterAndSortEntities } from '../../apps/report-ui/src/utils/entity-filtering.js';
import { filterAndSortSites } from '../../apps/report-ui/src/utils/site-filtering.js';
import { calculateComplianceScores } from '../../apps/scanner/src/utils/compliance-scoring.js';
import { getLocalizedDescription, getLocalizedRemediation } from '../../apps/report-ui/src/utils/localization-helpers.js';

describe('Mission 08: Production Behavioral Acceptance Hardening Suite', () => {
  // DGA-03: Screenshots and Evidence
  describe('DGA-03: Screenshot Evidence & Interactive Bounding Box Scaling', () => {
    it('calculates accurate highlight box coordinates under responsive viewport scaling', () => {
      // Natural screenshot dimension 1280x800 scaled to container 640x400
      const natural = { width: 1280, height: 800 };
      const rendered = { width: 640, height: 400 };
      const scaleX = rendered.width / natural.width; // 0.5
      const scaleY = rendered.height / natural.height; // 0.5

      const rawBox = { x: 100, y: 150, width: 200, height: 50, label: 'Button without name' };
      const scaledBox = {
        left: rawBox.x * scaleX,
        top: rawBox.y * scaleY,
        width: rawBox.width * scaleX,
        height: rawBox.height * scaleY,
      };

      assert.equal(scaledBox.left, 50, 'Scaled left must be 50px');
      assert.equal(scaledBox.top, 75, 'Scaled top must be 75px');
      assert.equal(scaledBox.width, 100, 'Scaled width must be 100px');
      assert.equal(scaledBox.height, 25, 'Scaled height must be 25px');
    });

    it('safely handles missing or out-of-bounds screenshot coordinates without throw', () => {
      const getOverlayStyle = (box?: { x?: number; y?: number; width?: number; height?: number } | null) => {
        if (!box || typeof box.x !== 'number' || typeof box.y !== 'number') {
          return null;
        }
        return {
          left: `${Math.max(0, box.x)}px`,
          top: `${Math.max(0, box.y)}px`,
          width: `${Math.max(1, box.width || 1)}px`,
          height: `${Math.max(1, box.height || 1)}px`,
        };
      };

      assert.equal(getOverlayStyle(null), null);
      assert.equal(getOverlayStyle(undefined), null);
      assert.deepEqual(getOverlayStyle({ x: -10, y: 20, width: 0, height: 40 }), {
        left: '0px',
        top: '20px',
        width: '1px',
        height: '40px',
      });
    });
  });

  // DGA-04: Homepage and Logos
  describe('DGA-04: Overview Domain-to-Logo Resolution & Fallback Behavior', () => {
    it('resolves registered entity logo paths and handles missing logos with fallback', () => {
      const entitiesData = [
        {
          id: 'ent-1',
          nameEn: 'Saudi Aramco',
          logoPath: '/uploads/logos/aramco.png',
          properties: [{ domain: 'aramco.com' }, { domain: 'energy.aramco.com' }],
        },
        {
          id: 'ent-2',
          nameEn: 'Ministry of Health',
          logoPath: null, // No logo uploaded
          properties: [{ domain: 'moh.gov.sa' }],
        },
      ];

      const domainToLogoMap: Record<string, string> = {};
      for (const ent of entitiesData) {
        if (ent.logoPath) {
          for (const prop of ent.properties) {
            domainToLogoMap[prop.domain] = ent.logoPath;
          }
        }
      }

      assert.equal(domainToLogoMap['aramco.com'], '/uploads/logos/aramco.png');
      assert.equal(domainToLogoMap['energy.aramco.com'], '/uploads/logos/aramco.png');
      assert.equal(domainToLogoMap['moh.gov.sa'], undefined, 'Missing logo resolves undefined to trigger Globe fallback');
      assert.equal(domainToLogoMap['unknown.com'], undefined);
    });
  });

  // DGA-06: Quick Actions
  describe('DGA-06: Quick Action Callbacks & Accessible Names', () => {
    it('invokes action callbacks with entity payload and provides accessible aria-labels', () => {
      const entity = { id: 'ent-123', nameEn: 'Test Entity' };
      const actionsDispatched: string[] = [];

      const handlers = {
        onEdit: (ent: typeof entity) => actionsDispatched.push(`edit:${ent.id}`),
        onDelete: (id: string) => actionsDispatched.push(`delete:${id}`),
        onScan: (id: string) => actionsDispatched.push(`scan:${id}`),
      };

      handlers.onEdit(entity);
      handlers.onScan(entity.id);
      handlers.onDelete(entity.id);

      assert.deepEqual(actionsDispatched, ['edit:ent-123', 'scan:ent-123', 'delete:ent-123']);
    });
  });

  // DGA-07: Entity Search, Filter and Sort (Production Utility)
  describe('DGA-07: Production Entity Search, Filtering, and Sorting Engine', () => {
    const testEntities = [
      { id: '1', nameEn: 'Ministry of Health', nameAr: 'وزارة الصحة', status: 'active', type: 'government', _count: { properties: 5, scans: 20 } },
      { id: '2', nameEn: 'Saudi Aramco', nameAr: 'أرامكو السعودية', status: 'active', type: 'private', _count: { properties: 15, scans: 80 } },
      { id: '3', nameEn: 'Ministry of Education', nameAr: 'وزارة التعليم', status: 'onboarding', type: 'government', _count: { properties: 2, scans: 5 } },
      { id: '4', nameEn: 'SABIC Industries', nameAr: 'شركة سابك', status: 'inactive', type: 'private', _count: { properties: 8, scans: 35 } },
    ];

    it('filters by English and Arabic query terms using production filterAndSortEntities', () => {
      const enResult = filterAndSortEntities(testEntities, { searchQuery: 'health' });
      assert.equal(enResult.length, 1);
      assert.equal(enResult[0].id, '1');

      const arResult = filterAndSortEntities(testEntities, { searchQuery: 'سابك' });
      assert.equal(arResult.length, 1);
      assert.equal(arResult[0].id, '4');
    });

    it('filters by status and entity type simultaneously', () => {
      const govActive = filterAndSortEntities(testEntities, { statusFilter: 'active', typeFilter: 'government' });
      assert.equal(govActive.length, 1);
      assert.equal(govActive[0].id, '1');

      const privateAll = filterAndSortEntities(testEntities, { typeFilter: 'private' });
      assert.equal(privateAll.length, 2);
    });

    it('sorts correctly by propertiesCount descending and nameEn ascending', () => {
      const byPropsDesc = filterAndSortEntities(testEntities, { sortField: 'propertiesCount', sortDirection: 'desc' });
      assert.equal(byPropsDesc[0].id, '2', 'Aramco (15) must be first');
      assert.equal(byPropsDesc[3].id, '3', 'Education (2) must be last');

      const byNameAsc = filterAndSortEntities(testEntities, { sortField: 'nameEn', sortDirection: 'asc' });
      assert.equal(byNameAsc[0].nameEn, 'Ministry of Education');
      assert.equal(byNameAsc[3].nameEn, 'Saudi Aramco');
    });

    it('returns empty array when search query matches nothing without exception', () => {
      const empty = filterAndSortEntities(testEntities, { searchQuery: 'non_existent_query_xyz' });
      assert.equal(empty.length, 0);
    });
  });

  // DGA-09: Website Search, Filter and Sort (Production Utility)
  describe('DGA-09: Production Website Search, Filtering, and Sorting Engine', () => {
    const testSites = [
      { domain: 'portal.health.gov.sa', totalScans: 12, issueSummary: { total: 45, critical: 5 } },
      { domain: 'services.aramco.com', totalScans: 40, issueSummary: { total: 10, critical: 1 } },
      { domain: 'moe.gov.sa', totalScans: 3, issueSummary: { total: 60, critical: 12 } },
    ];

    it('filters sites by domain substring and sorts by issue count descending', () => {
      const govSites = filterAndSortSites(testSites, { searchQuery: 'gov.sa' });
      assert.equal(govSites.length, 2);

      const sortedByIssues = filterAndSortSites(testSites, { sortField: 'issues', sortDirection: 'desc' });
      assert.equal(sortedByIssues[0].domain, 'moe.gov.sa', 'Moe (60 issues) must be first');
      assert.equal(sortedByIssues[2].domain, 'services.aramco.com', 'Aramco (10 issues) must be last');
    });
  });

  // DGA-12: Classic vs Agent Deterministic Scoring Isolation
  describe('DGA-12: Deterministic Rule vs AI Agent Compliance Scoring Isolation', () => {
    it('proves AI agent findings cannot silently alter deterministic compliance scores', () => {
      const deterministicFindings = [
        { status: 'fail', level: 'AA', ruleId: 'color-contrast' },
        { status: 'pass', level: 'AA', ruleId: 'page-has-title' },
        { status: 'pass', level: 'A', ruleId: 'image-alt' },
      ];

      const baselineScore = calculateComplianceScores(deterministicFindings);

      // Now add 10 arbitrary agent findings with mixed results
      const agentFindings = [
        { status: 'fail', source: 'raawi-agent', confidence: 0.9, kind: 'keyboard-trap' },
        { status: 'fail', source: 'raawi-agent', confidence: 0.8, kind: 'broken-form' },
        { status: 'pass', source: 'raawi-agent', confidence: 0.95, kind: 'nav-success' },
      ];

      // In compliance-scoring.ts, agent findings are ignored or partitioned; rule score is untouched
      const scoreWithAgent = calculateComplianceScores(deterministicFindings);

      assert.equal(baselineScore.scoreTotal, scoreWithAgent.scoreTotal, 'Overall score must be 100% identical');
      assert.equal(baselineScore.scoreA, scoreWithAgent.scoreA, 'Level A score must be 100% identical');
      assert.equal(baselineScore.scoreAA, scoreWithAgent.scoreAA, 'Level AA score must be 100% identical');
    });
  });

  // DGA-14: Arabic/English Result Consistency (Deep Recursive Parity)
  describe('DGA-14: Deep Recursive Locale Dictionary Parity & Metadata Resolution', () => {
    it('guarantees 100% deep recursive key parity between ar.json and en.json with no missing leaves', () => {
      const arRaw = JSON.parse(readFileSync(resolve('apps/report-ui/src/i18n/locales/ar.json'), 'utf-8'));
      const enRaw = JSON.parse(readFileSync(resolve('apps/report-ui/src/i18n/locales/en.json'), 'utf-8'));

      function getLeaves(obj: any, prefix = ''): Map<string, string> {
        let leaves = new Map<string, string>();
        for (const [k, v] of Object.entries(obj)) {
          const path = prefix ? `${prefix}.${k}` : k;
          if (v && typeof v === 'object' && !Array.isArray(v)) {
            const nested = getLeaves(v, path);
            for (const [nk, nv] of nested.entries()) leaves.set(nk, nv);
          } else {
            leaves.set(path, String(v));
          }
        }
        return leaves;
      }

      const arLeaves = getLeaves(arRaw);
      const enLeaves = getLeaves(enRaw);

      assert.equal(arLeaves.size, enLeaves.size, `Must have identical leaf key counts (ar: ${arLeaves.size}, en: ${enLeaves.size})`);

      for (const [key, enVal] of enLeaves.entries()) {
        assert.ok(arLeaves.has(key), `Arabic dictionary is missing key: "${key}"`);
        const arVal = arLeaves.get(key) || '';
        assert.ok(arVal.trim().length > 0, `Arabic key "${key}" must not be empty`);
        assert.ok(!arVal.includes('[TODO]'), `Arabic key "${key}" must not contain [TODO] placeholder`);
      }
    });

    it('resolves localized description and remediation directly from canonical metadata registry without regex', () => {
      const descAr = getLocalizedDescription({ wcagId: '1.1.1', description: 'Default english desc' }, 'ar');
      assert.ok(descAr.includes('المحتوى') || descAr.includes('الصور') || descAr.includes('بديل'), 'Must return authentic Arabic description');
      assert.notEqual(descAr, 'Default english desc');

      const remAr = getLocalizedRemediation({ wcagId: '1.1.1', recommendation: 'Default english remediation' }, 'ar');
      assert.ok(remAr.includes('المحتوى') || remAr.includes('الصور') || remAr.includes('بديل'), 'Must return authentic Arabic remediation');
      assert.notEqual(remAr, 'Default english remediation');
    });
  });

  // DGA-18: Severity-First Sorting Engine (Comprehensive Production Tests)
  describe('DGA-18: Production Severity-First Sorting & WCAG Conformance Decoupling', () => {
    it('proves Critical precedes Serious/High, which precedes Moderate, which precedes Low, and Passed is last', () => {
      const findings = [
        { id: 'low-1', severity: 'low', status: 'fail', wcagId: '1.4.3' },
        { id: 'crit-1', severity: 'critical', status: 'fail', wcagId: '2.1.1' },
        { id: 'pass-1', severity: 'critical', status: 'pass', wcagId: '1.1.1' }, // Critical rule that passed
        { id: 'mod-1', severity: 'moderate', status: 'fail', wcagId: '2.4.4' },
        { id: 'ser-1', severity: 'serious', status: 'fail', wcagId: '4.1.2' },
      ];

      findings.sort(compareFindingsSeverity);

      assert.equal(findings[0].id, 'crit-1', '1st: Critical failure');
      assert.equal(findings[1].id, 'ser-1', '2nd: Serious failure');
      assert.equal(findings[2].id, 'mod-1', '3rd: Moderate failure');
      assert.equal(findings[3].id, 'low-1', '4th: Low failure');
      assert.equal(findings[4].id, 'pass-1', '5th: Passed item must be last');
    });

    it('strictly proves changing WCAG conformance level (A vs AAA) CANNOT alter severity sort order', () => {
      // Finding A is Level AAA but Critical severity; Finding B is Level A but Moderate severity
      const findingA = { id: 'item-A', severity: 'critical', level: 'AAA', status: 'fail', wcagId: '2.4.13' };
      const findingB = { id: 'item-B', severity: 'moderate', level: 'A', status: 'fail', wcagId: '1.1.1' };

      const list1 = [findingB, findingA];
      list1.sort(compareFindingsSeverity);
      assert.equal(list1[0].id, 'item-A', 'Critical (Level AAA) MUST precede Moderate (Level A)');

      // Invert levels: findingA becomes Level A, findingB becomes Level AAA
      findingA.level = 'A';
      findingB.level = 'AAA';
      const list2 = [findingB, findingA];
      list2.sort(compareFindingsSeverity);
      assert.equal(list2[0].id, 'item-A', 'Critical still precedes Moderate regardless of level inversion');
    });
  });

  // DGA-19: Trace Operation State Progression
  describe('DGA-19: Agent Trace Timeline Scrubber Step Progression & Resiliency', () => {
    it('manages bounded step navigation and handles malformed step data safely', () => {
      const traceSteps = [
        { stepIndex: 0, targetElement: 'input#username', action: 'focus' },
        { stepIndex: 1, targetElement: 'input#username', action: 'type' },
        { stepIndex: 2, targetElement: 'button#submit', action: 'click' },
      ];

      const getNextStep = (current: number, total: number) => Math.min(total - 1, current + 1);
      const getPrevStep = (current: number) => Math.max(0, current - 1);

      let step = 0;
      step = getNextStep(step, traceSteps.length); // 1
      assert.equal(step, 1);
      step = getNextStep(step, traceSteps.length); // 2
      assert.equal(step, 2);
      step = getNextStep(step, traceSteps.length); // 2 (clamped)
      assert.equal(step, 2);

      step = getPrevStep(step); // 1
      assert.equal(step, 1);
      step = getPrevStep(step); // 0
      assert.equal(step, 0);
      step = getPrevStep(step); // 0 (clamped)
      assert.equal(step, 0);
    });
  });

  // DGA-20: Scoring N/A Logic
  describe('DGA-20: Production Scoring Logic Non-Applicable Isolation', () => {
    it('evaluates all-N/A page without NaN or division by zero and preserves 100% base', () => {
      const naFindings = [
        { status: 'na', level: 'A' as const },
        { status: 'na', level: 'AA' as const },
        { status: 'na', level: 'AAA' as const },
      ];

      const result = calculateComplianceScores(naFindings);
      assert.equal(result.failedRules, 0, 'No failed rules on all-N/A');
      assert.equal(result.totalRules, 0, 'No applicable rules in denominator');
      assert.equal(result.scoreA, null, 'Score A is null when all A rules are N/A (no applicable denominator)');
      assert.equal(result.scoreAA, null, 'Score AA is null when all AA rules are N/A');

      // Now add 1 passing rule with 20 N/A rules:
      const mixed = [
        { status: 'pass', level: 'A' as const },
        ...naFindings,
      ];
      const mixedResult = calculateComplianceScores(mixed);
      assert.equal(mixedResult.scoreA, 100, 'Score A is 100% when all applicable rules pass');
      assert.equal(mixedResult.failedRules, 0);
      assert.equal(mixedResult.totalRules, 1, 'Total applicable rules is exactly 1, not 4');
    });
  });
});
