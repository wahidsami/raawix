import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { submitSchema } from '../api/public-assessment.js';
import { PublicAssessmentService } from './public-assessment-service.js';
import { buildUnifiedPdfTemplateData } from './unified-pdf-builder.js';
import type { UnifiedScanReport } from './unified-report-model.js';

const { sendMock, mockPrisma, mockStorage } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  mockPrisma: {
    publicAssessmentRequest: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    publicAssessmentAuditEvent: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
  } as any,
  mockStorage: {
    retrieveVerifiedArtifact: vi.fn(),
  },
}));

vi.mock('../db/client.js', () => ({
  getPrismaClient: vi.fn(async () => mockPrisma),
}));

vi.mock('./public-report-storage.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./public-report-storage.js')>();
  return {
    ...actual,
    publicReportStorage: mockStorage,
  };
});

vi.mock('resend', () => ({
  Resend: vi.fn().mockImplementation(() => ({
    emails: { send: sendMock },
  })),
}));

vi.mock('../security/ssrf.js', () => ({
  validateUrl: vi.fn(async () => ({ hostname: 'example.com' })),
}));

vi.mock('../security/url-policy.js', () => ({
  checkUrlPolicy: vi.fn(async () => ({ allowed: true })),
}));

vi.mock('../config.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config.js')>();
  return {
    ...actual,
    config: {
      ...actual.config,
      resendApiKey: 'test-resend-key',
      resendFromEmail: 'reports@raawix.example',
      publicAssessment: {
        ...actual.config.publicAssessment,
        maxAttachmentBytes: 15 * 1024 * 1024,
      },
    },
  };
});

describe('RAAWI X Public Assessment Branding & Report Language Selection', () => {
  const service = new PublicAssessmentService();

  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.publicAssessmentRequest.count.mockResolvedValue(0);
    mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValue(null);
    mockPrisma.publicAssessmentRequest.findFirst.mockResolvedValue(null);
    mockPrisma.publicAssessmentRequest.updateMany.mockResolvedValue({ count: 1 });
    mockStorage.retrieveVerifiedArtifact.mockImplementation(async (_id: string, format: string) => ({
      buffer: Buffer.from(`fake-${format}-content`),
      sha256: 'abc123',
      sizeBytes: 20,
      contentType: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      objectKey: `public-assessments/req/scan/file.${format === 'pdf' ? 'pdf' : 'xlsx'}`,
      artifactId: `art-${format}`,
    }));
    sendMock.mockResolvedValue({ data: { id: 'email_123' }, error: null });
  });

  it('Scenario A/B/C/D: validates ar, en, backward-compatible default en, and rejects invalid locales', () => {
    const base = {
      fullName: 'Sara Al-Qahtani',
      email: 'sara@example.org',
      websiteUrl: 'https://example.org',
      consentAccepted: true as const,
    };

    const arParsed = submitSchema.parse({ ...base, locale: 'ar' });
    expect(arParsed.locale).toBe('ar');

    const enParsed = submitSchema.parse({ ...base, locale: 'en' });
    expect(enParsed.locale).toBe('en');

    const omittedParsed = submitSchema.parse(base);
    expect(omittedParsed.locale).toBe('en');

    const invalidParsed = submitSchema.safeParse({ ...base, locale: 'fr' });
    expect(invalidParsed.success).toBe(false);
  });

  it('Scenario A & B: persists selected locale and sends localized Raawi X email + attachments', async () => {
    for (const locale of ['ar', 'en'] as const) {
      mockPrisma.publicAssessmentRequest.create.mockResolvedValueOnce({
        id: `req_${locale}`,
        requestCode: `BASIR-PUB-${locale.toUpperCase()}`,
        fullName: 'Visitor User',
        email: 'visitor@example.org',
        websiteUrl: 'https://example.org',
        hostname: 'example.org',
        locale,
        requestStatus: 'PENDING',
      });
      mockPrisma.publicAssessmentRequest.update.mockResolvedValueOnce({});

      const queueScan = vi.fn(async () => `scan_${locale}`);
      const res = await service.submitRequest(
        {
          fullName: 'Visitor User',
          email: 'visitor@example.org',
          websiteUrl: 'https://example.org',
          consentAccepted: true,
          locale,
        },
        queueScan
      );

      expect(res.requestCode).toMatch(/^BASIR-PUB-/);
      expect(mockPrisma.publicAssessmentRequest.create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ locale }),
        })
      );

      // Deliver email for this persisted record
      mockPrisma.publicAssessmentRequest.findUnique.mockResolvedValueOnce({
        id: `req_${locale}`,
        requestCode: `BASIR-PUB-${locale.toUpperCase()}`,
        scanId: `scan_${locale}`,
        fullName: 'Visitor User',
        email: 'visitor@example.org',
        websiteUrl: 'https://example.org',
        hostname: 'example.org',
        locale,
        requestStatus: 'READY_TO_SEND',
        pdfStatus: 'READY',
        excelStatus: 'READY',
        pdfPath: `public-assessments/req_${locale}/scan_${locale}/report.pdf`,
        excelPath: `public-assessments/req_${locale}/scan_${locale}/report.xlsx`,
        emailStatus: 'PENDING',
        emailAttempts: 0,
        emailIdempotencyKey: null,
        downloadTokenEncrypted: null,
      });

      await service.deliverReportEmail(
        `req_${locale}`,
        { actorType: 'SYSTEM', actorLabel: 'Test Runner' },
        false
      );

      const emailPayload = sendMock.mock.calls[sendMock.mock.calls.length - 1][0];
      if (locale === 'ar') {
        expect(emailPayload.subject).toContain('راوي إكس');
        expect(emailPayload.html).toContain('dir="rtl"');
        expect(emailPayload.html).toContain('فريق راوي إكس');
      } else {
        expect(emailPayload.subject).toContain('Raawi X');
        expect(emailPayload.html).toContain('Raawi X Accessibility Team');
      }
      const subjectWithoutCode = emailPayload.subject.replace(/BASIR-PUB-[A-Z0-9]+/g, '');
      const htmlWithoutCode = emailPayload.html.replace(/BASIR-PUB-[A-Z0-9]+/g, '');
      expect(subjectWithoutCode).not.toMatch(/Basir|بصير|Topsir/i);
      expect(htmlWithoutCode).not.toMatch(/Basir|بصير|Topsir/i);
      expect(emailPayload.attachments.map((a: any) => a.filename)).toEqual([
        `raawi-x-assessment-BASIR-PUB-${locale.toUpperCase()}.pdf`,
        `raawi-x-assessment-BASIR-PUB-${locale.toUpperCase()}.xlsx`,
      ]);
    }
  });

  it('Scenario E: unified PDF template data uses Raawi X branding and preserves RTL/LTR per locale', () => {
    const report: UnifiedScanReport = {
      scanId: 'scan_brand_01',
      targetUrl: 'https://example.org',
      hostname: 'example.org',
      status: 'completed',
      auditMode: 'classic',
      auditModeLabelEn: 'Classic',
      auditModeLabelAr: 'تقليدي',
      wcagVersion: '2.1',
      wcagLevel: 'AA',
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      durationMs: 1200,
      entityName: null,
      entityNameAr: null,
      propertyName: null,
      propertyNameAr: null,
      scores: {
        scoreA: 90,
        scoreAA: 85,
        scoreAAA: 80,
        needsReviewRate: 5,
        totalRulesEvaluated: 10,
        aCounts: { passed: 6, failed: 1, needsReview: 0, total: 7 },
        aaCounts: { passed: 8, failed: 1, needsReview: 0, total: 9 },
        aaaCounts: { passed: 4, failed: 0, needsReview: 0, total: 4 },
      },
      counts: {
        pagesScanned: 2,
        totalFindings: 1,
        failedFindings: 1,
        needsReviewFindings: 0,
        needsReviewResults: 0,
        passedFindings: 10,
        naFindings: 0,
        aiAgentObservations: 0,
        failedRules: 1,
        passedRules: 10,
        naRules: 0,
        needsReviewRules: 0,
        totalOccurrences: 1,
        failedOccurrences: 1,
        actionableFindings: 1,
        failedRuleInstances: 1,
        ruleEvaluationRecords: 10,
        severityBreakdown: {
          critical: 1,
          high: 0,
          moderate: 0,
          low: 0,
        },
        definitions: [],
      },
      severityCounts: {
        critical: 1,
        high: 0,
        medium: 0,
        low: 0,
      },
      coverage: {
        pagesEvaluated: 2,
        pagesRequested: 5,
        crawlDepth: 1,
        authentication: {
          status: 'not_configured',
          method: null,
          message: '',
        },
        layers: {
          layer1: true,
          layer2: true,
          layer3: false,
          analysisAgent: false,
        },
      },
      conformanceLevel: 'AA',
      pages: [],
      findings: [],
      occurrences: [],
      visionFindings: [],
      agentAnalysis: {
        enabled: false,
        observationCount: 0,
        pagesEvaluatedWithAgent: 0,
        findings: [],
        pageSummaries: [],
      },
      visualEvidence: [],
      agentFindings: [],
      recommendations: [],
      executiveSummary: {
        en: 'English executive summary.',
        ar: 'ملخص تنفيذي بالعربية.',
      },
      methodology: {
        standard: 'WCAG 2.1',
        limitationsEn: [],
        limitationsAr: [],
        disclaimerEn: 'English disclaimer.',
        disclaimerAr: 'إخلاء مسؤولية بالعربية.',
      },
      aiAgentTrace: [],
      visionSummary: null,
    } as any;

    const reportContent = {
      overview: 'Overview',
      keyFindings: 'Key findings summary',
      priorityFocus: 'Priority focus',
      recommendationIntro: 'Recommendations',
    } as any;

    const arData = buildUnifiedPdfTemplateData(report, {
      locale: 'ar',
      profile: 'executive',
      reportContent,
    });
    expect(arData.direction).toBe('rtl');
    expect(arData.footerText).toContain('راوي إكس');
    expect(arData.reportGeneratedBy).toContain('راوي إكس');
    expect(arData.footerText).not.toMatch(/Basir|بصير|Topsir/i);

    const enData = buildUnifiedPdfTemplateData(report, {
      locale: 'en',
      profile: 'executive',
      reportContent,
    });
    expect(enData.direction).toBe('ltr');
    expect(enData.footerText).toContain('Raawi X');
    expect(enData.reportGeneratedBy).toContain('Raawi X');
    expect(enData.footerText).not.toMatch(/Basir|بصير|Topsir/i);
  });

  it('Scenario F: frontend public assessment pages & locales contain no legacy Basir/Topsir branding and default reportLocale to ar', () => {
    const uiRoot = resolve(process.cwd(), '../report-ui');
    const indexHtml = readFileSync(resolve(uiRoot, 'index.html'), 'utf-8');
    const publicPage = readFileSync(resolve(uiRoot, 'src/pages/PublicAssessmentPage.tsx'), 'utf-8');
    const evidencePage = readFileSync(resolve(uiRoot, 'src/pages/EvidenceViewerPage.tsx'), 'utf-8');
    const enJson = JSON.parse(readFileSync(resolve(uiRoot, 'src/i18n/locales/en.json'), 'utf-8'));
    const arJson = JSON.parse(readFileSync(resolve(uiRoot, 'src/i18n/locales/ar.json'), 'utf-8'));

    expect(indexHtml).toContain('/dashboardlogo.svg');
    expect(indexHtml).not.toContain('/vite.svg');

    expect(publicPage).toContain("useState<'ar' | 'en'>('ar')");
    expect(publicPage).toContain('locale: reportLocale');
    expect(publicPage).not.toContain('locale: language');

    expect(evidencePage).toContain('Raawi X Evidence Viewer');
    expect(evidencePage).toContain('عارض الأدلة الموحد — راوي إكس');
    expect(evidencePage).not.toContain('Basir Evidence Viewer');

    expect(Object.keys(enJson.publicPortal).sort()).toEqual(Object.keys(arJson.publicPortal).sort());
    expect(JSON.stringify(enJson.publicPortal)).not.toMatch(/Basir|Topsir/i);
    expect(JSON.stringify(arJson.publicPortal)).not.toMatch(/بصير|Basir|Topsir/i);
  });
});
