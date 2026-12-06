import { describe, it, expect } from 'vitest';
import {
  computeEnterpriseAnalyticsFromData,
  type RawAnalyticsDataset,
} from './enterprise-analytics-service.js';

function makeDeterministicDataset(): RawAnalyticsDataset {
  const now = Date.now();
  const daysAgo = (d: number) => new Date(now - d * 24 * 60 * 60 * 1000);

  return {
    entities: [
      {
        id: 'ent-gov-1',
        code: 'MIN-HEALTH',
        nameEn: 'Ministry of Health',
        nameAr: 'وزارة الصحة',
        type: 'government',
        logoPath: null,
        createdAt: daysAgo(120),
        properties: [
          {
            id: 'prop-1',
            entityId: 'ent-gov-1',
            domain: 'moh.gov.sa',
            displayNameEn: 'Main Portal',
            displayNameAr: 'البوابة الرئيسية',
            isPrimary: true,
            createdAt: daysAgo(120),
          },
          {
            id: 'prop-2',
            entityId: 'ent-gov-1',
            domain: 'appointments.moh.gov.sa',
            displayNameEn: 'Appointments',
            displayNameAr: 'المواعيد',
            isPrimary: false,
            createdAt: daysAgo(90),
          },
        ],
      },
      {
        id: 'ent-priv-1',
        code: 'FIN-CORP',
        nameEn: 'FinCorp Bank',
        nameAr: 'بنك فينكورب',
        type: 'private',
        logoPath: null,
        createdAt: daysAgo(60),
        properties: [
          {
            id: 'prop-3',
            entityId: 'ent-priv-1',
            domain: 'fincorp.com',
            displayNameEn: 'FinCorp Web',
            displayNameAr: 'موقع فينكورب',
            isPrimary: true,
            createdAt: daysAgo(60),
          },
          {
            id: 'prop-4',
            entityId: 'ent-priv-1',
            domain: 'portal.fincorp.com',
            displayNameEn: 'Unassessed Portal',
            displayNameAr: 'بوابة غير مفحوصة',
            isPrimary: false,
            createdAt: daysAgo(10),
          },
        ],
      },
    ],
    scans: [
      // prop-1: historical scan (60% -> 78% = +18 pp)
      {
        scanId: 'scan_p1_old',
        seedUrl: 'https://moh.gov.sa',
        hostname: 'moh.gov.sa',
        status: 'completed',
        startedAt: daysAgo(20),
        completedAt: daysAgo(20),
        entityId: 'ent-gov-1',
        propertyId: 'prop-1',
        scanContext: 'ENTITY_PROPERTY',
        scanOrigin: 'USER_DASHBOARD',
        scoreA: 65,
        scoreAA: 60,
        scoreAAA: null,
        pagesCount: 10,
        agentFindingsCount: 2,
      },
      {
        scanId: 'scan_p1_latest',
        seedUrl: 'https://moh.gov.sa',
        hostname: 'moh.gov.sa',
        status: 'completed',
        startedAt: daysAgo(5),
        completedAt: daysAgo(5),
        entityId: 'ent-gov-1',
        propertyId: 'prop-1',
        scanContext: 'ENTITY_PROPERTY',
        scanOrigin: 'USER_DASHBOARD',
        scoreA: 82,
        scoreAA: 78,
        scoreAAA: null,
        pagesCount: 12,
        agentFindingsCount: 1,
      },
      // failed scan on prop-1 should NOT replace latest completed scan
      {
        scanId: 'scan_p1_failed',
        seedUrl: 'https://moh.gov.sa',
        hostname: 'moh.gov.sa',
        status: 'failed',
        startedAt: daysAgo(2),
        completedAt: null,
        entityId: 'ent-gov-1',
        propertyId: 'prop-1',
        scanContext: 'ENTITY_PROPERTY',
        scanOrigin: 'USER_DASHBOARD',
        scoreA: null,
        scoreAA: null,
        scoreAAA: null,
        pagesCount: 0,
        agentFindingsCount: 0,
      },
      // prop-2: overdue (>30d) completed scan
      {
        scanId: 'scan_p2_old',
        seedUrl: 'https://appointments.moh.gov.sa',
        hostname: 'appointments.moh.gov.sa',
        status: 'completed',
        startedAt: daysAgo(45),
        completedAt: daysAgo(45),
        entityId: 'ent-gov-1',
        propertyId: 'prop-2',
        scanContext: 'ENTITY_PROPERTY',
        scanOrigin: 'USER_DASHBOARD',
        scoreA: 90,
        scoreAA: 88,
        scoreAAA: null,
        pagesCount: 8,
        agentFindingsCount: 0,
      },
      // prop-3: low score (42%)
      {
        scanId: 'scan_p3_latest',
        seedUrl: 'https://fincorp.com',
        hostname: 'fincorp.com',
        status: 'completed',
        startedAt: daysAgo(3),
        completedAt: daysAgo(3),
        entityId: 'ent-priv-1',
        propertyId: 'prop-3',
        scanContext: 'ENTITY_PROPERTY',
        scanOrigin: 'USER_DASHBOARD',
        scoreA: 45,
        scoreAA: 42,
        scoreAAA: null,
        pagesCount: 15,
        agentFindingsCount: 5,
      },
      // ON_THE_FLY Quick Scan (must NOT count as Entity/Property score)
      {
        scanId: 'scan_quick_1',
        seedUrl: 'https://external-blog.org',
        hostname: 'external-blog.org',
        status: 'completed',
        startedAt: daysAgo(1),
        completedAt: daysAgo(1),
        entityId: null,
        propertyId: null,
        scanContext: 'ON_THE_FLY',
        scanOrigin: 'USER_DASHBOARD',
        scoreA: 100,
        scoreAA: 100,
        scoreAAA: null,
        pagesCount: 5,
        agentFindingsCount: 0,
      },
      // PUBLIC_ASSESSMENT scan
      {
        scanId: 'scan_pub_1',
        seedUrl: 'https://prospect-co.com',
        hostname: 'prospect-co.com',
        status: 'completed',
        startedAt: daysAgo(2),
        completedAt: daysAgo(2),
        entityId: null,
        propertyId: null,
        scanContext: 'ON_THE_FLY',
        scanOrigin: 'PUBLIC_ASSESSMENT',
        scoreA: 55,
        scoreAA: 50,
        scoreAAA: null,
        pagesCount: 5,
        agentFindingsCount: 0,
      },
    ],
    findings: [
      // Historical scan finding (MUST NOT be summed into current snapshot!)
      {
        id: 'f-old',
        scanId: 'scan_p1_old',
        wcagId: '1.1.1',
        ruleId: 'img-alt',
        level: 'A',
        status: 'fail',
        evidenceJson: [{}, {}, {}, {}, {}],
      },
      // Latest prop-1 scan: 2 occurrences of img-alt
      {
        id: 'f-p1-1',
        scanId: 'scan_p1_latest',
        wcagId: '1.1.1',
        ruleId: 'img-alt',
        level: 'A',
        status: 'fail',
        evidenceJson: [{}, {}],
      },
      // Latest prop-3 scan: 1 critical button-name + 1 needs_review
      {
        id: 'f-p3-1',
        scanId: 'scan_p3_latest',
        wcagId: '4.1.2',
        ruleId: 'button-name',
        level: 'A',
        status: 'fail',
        evidenceJson: [{}],
      },
      {
        id: 'f-p3-2',
        scanId: 'scan_p3_latest',
        wcagId: '1.4.3',
        ruleId: 'color-contrast',
        level: 'AA',
        status: 'needs_review',
        evidenceJson: [{}],
      },
    ],
    publicAssessments: [
      {
        id: 'pa-1',
        requestCode: 'BASIR-PUB-001',
        fullName: 'Sara Ali',
        email: 'sara@prospect-co.com',
        organization: 'Prospect Co',
        websiteUrl: 'https://prospect-co.com',
        hostname: 'prospect-co.com',
        locale: 'ar',
        requestStatus: 'COMPLETED',
        pdfStatus: 'READY',
        excelStatus: 'READY',
        emailStatus: 'DELIVERED',
        resendAttemptCount: 0,
        scanId: 'scan_pub_1',
        createdAt: daysAgo(2),
      },
    ],
    widgetAggregates: [
      {
        siteId: 'site-1',
        domain: 'moh.gov.sa',
        date: daysAgo(2),
        pageViews: 500,
        widgetOpens: 45,
        voiceEnabled: 12,
        commandsUsed: 30,
      },
    ],
    sites: [
      {
        id: 'site-1',
        domain: 'moh.gov.sa',
        pageVersionsCount: 12,
        assistiveMapsCount: 12,
        latestMapAt: daysAgo(5),
      },
    ],
    users: [
      { id: 'u-1', email: 'admin@raawix.local', role: 'admin', createdAt: daysAgo(100) },
      { id: 'u-2', email: 'viewer@raawix.local', role: 'viewer', createdAt: daysAgo(50) },
    ],
  };
}

describe('BASIR-ENTERPRISE-ANALYTICS-AND-CUSTOMER-INTELLIGENCE-01', () => {
  it('computes snapshots using latest completed ENTITY_PROPERTY scan per property and excludes historical/quick/public scans', () => {
    const dataset = makeDeterministicDataset();
    const res = computeEnterpriseAnalyticsFromData(dataset, { datePreset: '30d', userRole: 'admin' });

    expect(res.overview.kpis.totalOrganizations).toBe(2);
    expect(res.overview.kpis.totalProperties).toBe(4);
    expect(res.overview.kpis.websitesAssessed).toBe(3);
    expect(res.overview.kpis.websitesNotAssessed).toBe(1);

    // Snapshot occurrences: 2 (f-p1-1) + 1 (f-p3-1) + 1 (f-p3-2) = 4 (f-old's 5 occurrences MUST be excluded!)
    expect(res.findings.totalOccurrences).toBe(4);
    expect(res.findings.uniquePatternsCount).toBe(3);
    expect(res.findings.needsReviewCount).toBe(1);

    // Quick scans & Public assessments tracked separately
    expect(res.overview.kpis.quickScansInPeriod).toBe(1);
    expect(res.overview.kpis.publicRequestsInPeriod).toBe(1);
    expect(res.externalAssessments.quickScans.uniqueDomains).toBe(1);

    // Widget & AssistiveMap totals
    expect(res.widgetExperience.kpis.widgetOpens).toBe(45);
    expect(res.widgetExperience.kpis.totalAssistiveMaps).toBe(12);

    // Ministry of Health: prop-1 (78%) + prop-2 (88%, overdue >30d) -> avg 83%, delta +18 pp vs previous
    const moh = res.organizations.rows.find((o) => o.code === 'MIN-HEALTH')!;
    expect(moh.compositeScore).toBe(83);
    expect(moh.assessedProperties).toBe(2);
    expect(moh.overdueProperties).toBe(1);
    expect(moh.scoreDeltaPoints).toBe(18);
  });

  it('masks prospect emails and hides recentAccounts for viewer role while exposing them to admin', () => {
    const dataset = makeDeterministicDataset();
    const viewerRes = computeEnterpriseAnalyticsFromData(dataset, { datePreset: '30d', userRole: 'viewer' });
    const adminRes = computeEnterpriseAnalyticsFromData(dataset, { datePreset: '30d', userRole: 'admin' });

    expect(viewerRes.externalAssessments.prospects[0].email).toBe('sa***@prospect-co.com');
    expect(viewerRes.operations.users.recentAccounts).toHaveLength(0);

    expect(adminRes.externalAssessments.prospects[0].email).toBe('sara@prospect-co.com');
    expect(adminRes.operations.users.recentAccounts).toHaveLength(2);
  });

  it('returns null scores (not 0%) and empty rankings when dataset has no completed scans', () => {
    const emptyDataset: RawAnalyticsDataset = {
      entities: [],
      scans: [],
      findings: [],
      publicAssessments: [],
      widgetAggregates: [],
      sites: [],
      users: [],
    };
    const res = computeEnterpriseAnalyticsFromData(emptyDataset, { datePreset: '30d' });
    expect(res.overview.kpis.avgScoreA).toBeNull();
    expect(res.overview.kpis.avgScoreAA).toBeNull();
    expect(res.organizations.rows).toHaveLength(0);
    expect(res.operations.scanOps.successRatePct).toBeNull();
  });
});
