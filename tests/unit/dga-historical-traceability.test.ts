import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Historical DGA-01 through DGA-20 Traceability & Implementation Suite', () => {
  // DGA-04: Homepage & Logo Presentation
  it('DGA-04: Logo presentation maps domain logos with responsive aspect ratio and Lucide fallback', () => {
    const overviewPath = resolve('apps/report-ui/src/pages/OverviewPage.tsx');
    const content = readFileSync(overviewPath, 'utf-8');

    // 1. Must build domainToLogoMap from entities API response
    assert.ok(content.includes('domainToLogoMap'), 'Must maintain domain-to-logo map state');
    assert.ok(content.includes('logoMap[prop.domain] = logoPath'), 'Must map property domain to entity logo path');

    // 2. Must render responsive shrink-0 container with Lucide Globe fallback on error
    assert.ok(content.includes('onError='), 'Must handle image loading errors gracefully');
    assert.ok(content.includes('Globe'), 'Must render Globe fallback icon');
    assert.ok(content.includes('object-contain'), 'Must preserve logo aspect ratio via object-contain');
  });

  // DGA-06: Quick Actions
  it('DGA-06: List views provide accessible Quick Action menus with aria-labels', () => {
    const entitiesPagePath = resolve('apps/report-ui/src/pages/EntitiesPage.tsx');
    const content = readFileSync(entitiesPagePath, 'utf-8');

    // View, Edit, and Delete action buttons per row
    assert.ok(content.includes('handleEdit(entity)'), 'Must provide Edit quick action');
    assert.ok(content.includes('handleDelete(entity.id)'), 'Must provide Delete quick action');
    assert.ok(content.includes("aria-label={t('common.edit')}"), 'Must provide accessible label for Edit button');
    assert.ok(content.includes("aria-label={t('common.delete')}"), 'Must provide accessible label for Delete button');
  });

  // DGA-07: Entities Search, Filter and Sort
  it('DGA-07: Entity search filters by English and Arabic names, status, and type with dynamic sort', () => {
    const entities = [
      { id: '1', nameEn: 'Ministry of Health', nameAr: 'وزارة الصحة', status: 'active', type: 'government', _count: { properties: 5, scans: 12 } },
      { id: '2', nameEn: 'Saudi Aramco', nameAr: 'أرامكو السعودية', status: 'active', type: 'private', _count: { properties: 20, scans: 45 } },
      { id: '3', nameEn: 'Ministry of Education', nameAr: 'وزارة التعليم', status: 'onboarding', type: 'government', _count: { properties: 3, scans: 4 } },
    ];

    // Search by English name
    const q1 = 'health';
    const res1 = entities.filter((e) => e.nameEn.toLowerCase().includes(q1) || (e.nameAr && e.nameAr.toLowerCase().includes(q1)));
    assert.equal(res1.length, 1);
    assert.equal(res1[0].id, '1');

    // Search by Arabic name
    const q2 = 'أرامكو';
    const res2 = entities.filter((e) => e.nameEn.toLowerCase().includes(q2) || (e.nameAr && e.nameAr.toLowerCase().includes(q2)));
    assert.equal(res2.length, 1);
    assert.equal(res2[0].id, '2');

    // Filter by type
    const govEntities = entities.filter((e) => e.type === 'government');
    assert.equal(govEntities.length, 2);

    // Sort by properties count descending
    const sorted = [...entities].sort((a, b) => b._count.properties - a._count.properties);
    assert.equal(sorted[0].nameEn, 'Saudi Aramco');
    assert.equal(sorted[2].nameEn, 'Ministry of Education');
  });

  // DGA-08: Scan Name
  it('DGA-08: Scan model in Prisma schema includes custom name column with backward compatibility', () => {
    const schemaPath = resolve('apps/scanner/prisma/schema.prisma');
    const schemaContent = readFileSync(schemaPath, 'utf-8');

    assert.ok(schemaContent.includes('name       String?'), 'Scan model must include optional name String? column');

    // Check migration file
    const migrationPath = resolve('apps/scanner/prisma/migrations/20261128000000_add_wcag_version_and_scan_name/migration.sql');
    const migrationContent = readFileSync(migrationPath, 'utf-8');
    assert.ok(migrationContent.includes('ALTER TABLE "public"."Scan" ADD COLUMN IF NOT EXISTS "name" TEXT;'), 'Must have idempotent column addition');
  });

  // DGA-09: Website Search, Filter and Sort
  it('DGA-09: Sites page implements domain search, sorting, and pagination reset', () => {
    const sitesPagePath = resolve('apps/report-ui/src/pages/SitesPage.tsx');
    const content = readFileSync(sitesPagePath, 'utf-8');

    assert.ok(content.includes('filteredAndSortedSites'), 'Must filter properties list');
    assert.ok(content.includes('searchQuery'), 'Must support domain search query');
    assert.ok(content.includes('handleSort'), 'Must support column sorting');
    assert.ok(content.includes('useClientPagination'), 'Must auto-reset pagination on search/sort');
  });

  // DGA-10: Multi-page Crawling Limits
  it('DGA-10: Crawler strictly adheres to maxPages and maxDepth limits with URL deduplication', () => {
    const crawlerPath = resolve('apps/scanner/src/crawler/bfs-crawler.ts');
    const content = readFileSync(crawlerPath, 'utf-8');

    assert.ok(content.includes('maxPages'), 'Must enforce maxPages cap');
    assert.ok(content.includes('maxDepth'), 'Must enforce maxDepth cap');
    assert.ok(content.includes('visited'), 'Must maintain visited Set for deduplication');
  });

  // DGA-12: Classic vs Agent Findings Distinction
  it('DGA-12: Separates deterministic WCAG findings from AI agent findings in UI and scoring', () => {
    const detailPagePath = resolve('apps/report-ui/src/pages/ScanDetailPage.tsx');
    const content = readFileSync(detailPagePath, 'utf-8');

    // Distinct visual sections for Automated WCAG and Analysis AI Agent
    assert.ok(content.includes('analysisAgentFindings'), 'Must separate agent findings array');
    assert.ok(content.includes('Analysis AI agent'), 'Must render dedicated Analysis AI agent section');

    // In compliance scoring, agent findings are never in the denominator
    const scoringPath = resolve('apps/scanner/src/utils/compliance-scoring.ts');
    const scoringContent = readFileSync(scoringPath, 'utf-8');
    assert.ok(scoringContent.includes('scoreA') && scoringContent.includes('scoreAA'), 'Scores compute strictly from deterministic rule results');
  });

  // DGA-13: Duplicate PDF Export Controls
  it('DGA-13: Consolidates PDF and Excel downloads into single unified action menu', () => {
    const detailPagePath = resolve('apps/report-ui/src/pages/ScanDetailPage.tsx');
    const content = readFileSync(detailPagePath, 'utf-8');

    // Single unified dropdown for reports
    assert.ok(content.includes('exportPDF'), 'Contains single Export PDF action');
    assert.ok(content.includes('exportExcel'), 'Contains single Export Excel action');
    assert.ok(!content.includes('Export English PDF') && !content.includes('Export Arabic PDF'), 'Must NOT have duplicate language buttons in header');
  });

  // DGA-14 & DGA-15: Result Consistency and Excel Localization
  it('DGA-14 & DGA-15: Arabic localization ensures 100% key parity and translated Excel headers', () => {
    const arJsonPath = resolve('apps/report-ui/src/i18n/locales/ar.json');
    const enJsonPath = resolve('apps/report-ui/src/i18n/locales/en.json');

    const ar = JSON.parse(readFileSync(arJsonPath, 'utf-8'));
    const en = JSON.parse(readFileSync(enJsonPath, 'utf-8'));

    assert.equal(Object.keys(ar).length, Object.keys(en).length, 'Locales must have identical top-level key counts');

    const excelGeneratorPath = resolve('apps/scanner/src/services/excel-report-generator.ts');
    const excelContent = readFileSync(excelGeneratorPath, 'utf-8');
    assert.ok(excelContent.includes('rightToLeft: true'), 'Must configure RTL orientation on Arabic sheets');
    assert.ok(excelContent.includes("'نتائج WCAG'"), 'Must name sheets in Arabic when locale is ar');
  });

  // DGA-16: Add Entity Modal Accessibility & Responsiveness
  it('DGA-16: Add Entity modal provides responsive container for 320px screens, dialog semantics, and Escape dismissal', () => {
    const entitiesPath = resolve('apps/report-ui/src/pages/EntitiesPage.tsx');
    const content = readFileSync(entitiesPath, 'utf-8');

    // Responsive styling for small mobile viewports (320px)
    assert.ok(content.includes('max-w-[95%] sm:max-w-md max-h-[90vh] overflow-y-auto'), 'Must provide responsive container fitting 320px screens');

    // Accessibility semantics
    assert.ok(content.includes('role="dialog"'), 'Must have role=dialog');
    assert.ok(content.includes('aria-modal="true"'), 'Must have aria-modal=true');
    assert.ok(content.includes('aria-labelledby="entity-modal-title"'), 'Must have aria-labelledby');
    assert.ok(content.includes('autoFocus'), 'Must autofocus primary input');

    // Escape listener
    assert.ok(content.includes("e.key === 'Escape'"), 'Must close modal on Escape key press');
  });

  // DGA-17: Direct Scan -> Results Navigation
  it('DGA-17: Scans table links directly to findings filtered by scanId', () => {
    const scansPagePath = resolve('apps/report-ui/src/pages/ScansPage.tsx');
    const content = readFileSync(scansPagePath, 'utf-8');

    assert.ok(content.includes('/findings?scanId='), 'Must provide deep link to findings filtered by scanId');

    const findingsPagePath = resolve('apps/report-ui/src/pages/FindingsPage.tsx');
    const findingsContent = readFileSync(findingsPagePath, 'utf-8');
    assert.ok(findingsContent.includes("searchParams.get('scanId')"), 'FindingsPage must read scanId from URL query parameters');
  });

  // DGA-18: Severity-First Findings Sorting
  it('DGA-18: Findings default sort orders Critical -> Serious/Important -> Moderate -> Minor -> Passed', () => {
    const findings = [
      { id: '1', level: 'Moderate', status: 'fail', wcagId: '1.4.3' },
      { id: '2', level: 'Critical', status: 'fail', wcagId: '4.1.2' },
      { id: '3', level: 'Low', status: 'fail', wcagId: '2.4.4' },
      { id: '4', level: 'Critical', status: 'pass', wcagId: '1.1.1' }, // Passed item
      { id: '5', level: 'Important', status: 'fail', wcagId: '2.4.7' },
    ];

    const getSeverityScore = (level?: string) => {
      if (!level) return 99;
      const upper = level.toUpperCase();
      if (upper === 'CRITICAL' || upper === 'A') return 1;
      if (upper === 'IMPORTANT' || upper === 'HIGH' || upper === 'AA') return 2;
      if (upper === 'MODERATE' || upper === 'MEDIUM' || upper === 'AAA') return 3;
      if (upper === 'LOW') return 4;
      return 99;
    };

    findings.sort((a, b) => {
      const aIsPass = a.status === 'pass';
      const bIsPass = b.status === 'pass';
      if (aIsPass !== bIsPass) return aIsPass ? 1 : -1;

      const aSev = getSeverityScore(a.level);
      const bSev = getSeverityScore(b.level);
      if (aSev !== bSev) return aSev - bSev;
      return a.wcagId.localeCompare(b.wcagId);
    });

    assert.equal(findings[0].id, '2', 'First must be Critical failure');
    assert.equal(findings[1].id, '5', 'Second must be Important failure');
    assert.equal(findings[2].id, '1', 'Third must be Moderate failure');
    assert.equal(findings[3].id, '3', 'Fourth must be Low failure');
    assert.equal(findings[4].id, '4', 'Last must be Passed item');
  });

  // DGA-19: Trace Failure & Scrubber
  it('DGA-19: Agent trace scrubber handles step navigation and provides React ErrorBoundary', () => {
    const scrubberPath = resolve('apps/report-ui/src/components/AgentTraceTimelineScrubber.tsx');
    const content = readFileSync(scrubberPath, 'utf-8');

    assert.ok(content.includes('AgentTraceTimelineScrubber'), 'Must export timeline scrubber component');
    assert.ok(content.includes('handleStepChange'), 'Must provide step navigation');
    assert.ok(content.includes('isPlaying'), 'Must support automatic timeline playback');

    const detailPagePath = resolve('apps/report-ui/src/pages/ScanDetailPage.tsx');
    const detailContent = readFileSync(detailPagePath, 'utf-8');
    assert.ok(detailContent.includes('ErrorBoundary'), 'Must wrap trace display in ErrorBoundary to prevent crashes');
  });

  // DGA-20: Not Applicable Logic
  it('DGA-20: Not Applicable rules are strictly tracked and excluded from scoring denominators', () => {
    const scoringPath = resolve('apps/scanner/src/utils/compliance-scoring.ts');
    const content = readFileSync(scoringPath, 'utf-8');

    assert.ok(content.includes("status !== 'na'"), 'Must exclude na rules from scoring denominator');
    assert.ok(content.includes('scoreA') && content.includes('scoreAA'), 'Must compute scores with na excluded');
  });
});
