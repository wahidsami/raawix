import { describe, it, expect } from 'vitest';
import {
  buildTechnicalEvidenceBundle,
  redactSensitiveHtmlSnippet,
  type TechnicalEvidenceBundle,
} from '@raawi-x/core';
import { wcag412Rule } from '@raawi-x/rules';
import { buildUnifiedScanReport, type UnifiedReportSourceScan } from '../unified-report-builder.js';
import { buildUnifiedPdfTemplateData } from '../unified-pdf-builder.js';
import { ExcelReportGenerator } from '../excel-report-generator.js';
import { expandFindingToWorkspaceOccurrences } from '../../api/dashboard.js';

function makeTechnicalScan(): UnifiedReportSourceScan {
  return {
    scanId: 'scan_m125_tech_evidence',
    name: 'Mission 12.5 Technical Evidence Fixture',
    seedUrl: 'https://bad-demo.unifinitylab.com/',
    hostname: 'bad-demo.unifinitylab.com',
    status: 'completed',
    auditMode: 'classic',
    wcagVersion: '2.2',
    conformanceLevel: 'AA',
    startedAt: '2026-12-03T02:50:00.000Z',
    completedAt: '2026-12-03T02:51:00.000Z',
    pages: [
      {
        id: 'p1',
        pageNumber: 1,
        url: 'https://bad-demo.unifinitylab.com/',
        screenshotPath: 'pages/1/screenshot.png',
        findings: [
          // Fixture A: 4.1.2 missing accessible name
          {
            id: 'f-412',
            ruleId: 'wcag-4.1.2',
            wcagId: '4.1.2',
            level: 'A',
            status: 'fail',
            confidence: 'high',
            message: 'Form control missing accessible name',
            howToVerify: 'Inspect accessible name in DevTools',
            evidenceJson: [
              {
                type: 'element',
                selector: '#bad-email-input',
                domPath: 'html > body > form > input#bad-email-input',
                elementTag: 'input',
                value: '<input id="bad-email-input" type="email" name="email">',
                description: 'No accessible name found (no label[for="bad-email-input"], no aria-label, no aria-labelledby)',
                metadata: {
                  controlType: 'email',
                  computedRole: 'textbox',
                  namingMechanism: 'none',
                  evaluatedMechanisms: ['label[for]', 'wrapping <label>', 'aria-label', 'aria-labelledby'],
                  computedBy: 'computed-dom',
                },
              },
            ],
          },
          // Fixture B: 1.1.1 missing image alt
          {
            id: 'f-111',
            ruleId: 'wcag-1.1.1',
            wcagId: '1.1.1',
            level: 'A',
            status: 'fail',
            confidence: 'high',
            message: 'Image missing alt attribute',
            evidenceJson: [
              {
                type: 'element',
                selector: '#fix-hero-img',
                elementTag: 'img',
                value: '<img id="fix-hero-img" src="/hero-service.png" width="720">',
                description: 'Non-decorative image missing alt text',
                metadata: { src: '/hero-service.png', altState: 'missing', decorative: false },
              },
            ],
          },
          // Fixture C: 1.4.3 insufficient contrast
          {
            id: 'f-143',
            ruleId: 'wcag-1.4.3',
            wcagId: '1.4.3',
            level: 'AA',
            status: 'fail',
            confidence: 'high',
            message: 'Insufficient text contrast',
            evidenceJson: [
              {
                type: 'computed',
                selector: 'p.hero-lead',
                elementTag: 'p',
                value: '<p class="hero-lead">Welcome to the public accessibility portal.</p>',
                description: 'Contrast ratio 2.56:1 (below 4.5:1)',
                metadata: {
                  textColor: 'rgb(148, 163, 184)',
                  backgroundColor: 'rgb(255, 255, 255)',
                  contrastRatio: 2.56,
                  requiredRatio: 4.5,
                  fontSize: '17.6px',
                  fontWeight: '400',
                  isLargeText: false,
                },
              },
            ],
          },
          // Fixture D: 2.4.7 missing focus indicator
          {
            id: 'f-247',
            ruleId: 'wcag-2.4.7',
            wcagId: '2.4.7',
            level: 'AA',
            status: 'fail',
            confidence: 'high',
            message: 'Focus indicator suppressed',
            evidenceJson: [
              {
                type: 'element',
                selector: '#lang-toggle-btn',
                elementTag: 'button',
                value: '<button id="lang-toggle-btn" type="button">العربية</button>',
                description: 'No visible focus indicator detected in browser',
                metadata: {
                  hasVisibleIndicator: false,
                  methods: [],
                  styles: { outlineStyle: 'none', outlineWidth: '0px', boxShadow: 'none' },
                },
              },
            ],
          },
          // Fixture E: 2.4.13 focus appearance (F78)
          {
            id: 'f-2413',
            ruleId: 'wcag-2.4.13',
            wcagId: '2.4.13',
            level: 'AAA',
            status: 'fail',
            confidence: 'high',
            message: 'W3C F78 focus appearance failure',
            evidenceJson: [
              {
                type: 'element',
                selector: '#lang-toggle-btn',
                elementTag: 'button',
                value: '<button id="lang-toggle-btn" type="button">العربية</button>',
                description: 'W3C F78: Author CSS suppresses focus outline with 0px indicator',
                metadata: {
                  hasVisibleIndicator: false,
                  f78AuthorSuppressed: true,
                  methods: [],
                  styles: { outlineStyle: 'none', outlineWidth: '0px' },
                },
              },
            ],
          },
          // Fixture F: 2.4.4 generic link
          {
            id: 'f-244',
            ruleId: 'wcag-2.4.4',
            wcagId: '2.4.4',
            level: 'A',
            status: 'needs_review',
            confidence: 'medium',
            message: 'Generic link text needs review',
            evidenceJson: [
              {
                type: 'element',
                selector: 'a.btn:nth-of-type(1)',
                elementTag: 'a',
                accessibleName: 'Click here',
                value: '<a href="#assistance-block" class="btn">Click here</a>',
                description: 'Generic link text "Click here" may lack context',
                metadata: { linkText: 'Click here', href: '#assistance-block', nearbyText: 'Click here Read more' },
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('Mission 12.5 — Technical Evidence & Developer Diagnostics Layer (Fixtures A–L)', () => {
  it('Fixtures A–F & L: populates criterion-specific TechnicalEvidenceBundle with provenance and remediation separation', () => {
    const report = buildUnifiedScanReport(makeTechnicalScan());
    const occs = report.occurrences || [];
    expect(occs).toHaveLength(6);

    // Fixture A (4.1.2)
    const occ412 = occs.find((o) => o.wcagId === '4.1.2')!;
    const te412 = occ412.technicalEvidence!;
    expect(te412).toBeDefined();
    expect(te412.domEvidence?.sourceType).toBe('runtime-dom');
    expect(te412.domEvidence?.renderedHtmlSnippet).toContain('id="bad-email-input"');
    expect(te412.accessibilityEvidence?.role).toBe('textbox');
    expect(te412.accessibilityEvidence?.accessibleName).toBe('');
    expect(te412.accessibilityEvidence?.evaluatedMechanisms).toContain('label[for]');
    expect(te412.remediation?.exampleCode?.exampleType).toBe('illustrative-fix');
    expect(te412.remediation?.exampleCode?.disclaimer).toContain('not original website source code');
    expect(te412.sourceMapping.available).toBe(false);
    expect(te412.sourceMapping.reason).toBe('Original application source mapping unavailable');

    // Fixture B (1.1.1)
    const occ111 = occs.find((o) => o.wcagId === '1.1.1')!;
    expect(occ111.technicalEvidence?.accessibilityEvidence?.properties?.altState).toBe('missing');

    // Fixture C (1.4.3)
    const occ143 = occs.find((o) => o.wcagId === '1.4.3')!;
    expect(occ143.technicalEvidence?.computedStyleEvidence?.foregroundColor).toBe('rgb(148, 163, 184)');
    expect(occ143.technicalEvidence?.computedStyleEvidence?.effectiveBackgroundColor).toBe('rgb(255, 255, 255)');
    expect(occ143.technicalEvidence?.measurementEvidence?.actualValue).toBe(2.56);
    expect(occ143.technicalEvidence?.measurementEvidence?.requiredValue).toBe(4.5);
    expect(occ143.technicalEvidence?.provenance.some((p) => p.category === 'measured')).toBe(true);

    // Fixture D & E (2.4.7 & 2.4.13)
    const occ247 = occs.find((o) => o.wcagId === '2.4.7')!;
    expect(occ247.technicalEvidence?.interactionTrace?.steps[0].action).toContain('Focus');
    expect(occ247.technicalEvidence?.provenance.some((p) => p.category === 'interaction-tested')).toBe(true);

    const occ2413 = occs.find((o) => o.wcagId === '2.4.13')!;
    expect(occ2413.technicalEvidence?.interactionTrace?.steps[0].observed).toContain('F78');

    // Fixture F (2.4.4)
    const occ244 = occs.find((o) => o.wcagId === '2.4.4')!;
    expect(occ244.technicalEvidence?.accessibilityEvidence?.accessibleName).toBe('Click here');
    expect(occ244.technicalEvidence?.accessibilityEvidence?.properties?.href).toBe('#assistance-block');
  });

  it('Fixture G: sensitive form values, passwords, OTPs, and Bearer tokens are redacted', () => {
    const pw = redactSensitiveHtmlSnippet('<input id="pw" type="password" value="SuperSecret123!">');
    expect(pw).toContain('value="[REDACTED]"');
    expect(pw).not.toContain('SuperSecret123!');

    const otp = redactSensitiveHtmlSnippet('<input name="otp_code" type="text" value="948201" data-token="tok_live_abc">');
    expect(otp).not.toContain('948201');
    expect(otp).not.toContain('tok_live_abc');
    expect(otp).toContain('value="[REDACTED]"');
    expect(otp).toContain('data-token="[REDACTED]"');

    const res = wcag412Rule.evaluate({
      pageNumber: 1,
      url: 'https://example.com',
      html: '<html><body><input id="pw" type="password" value="MyPassword99"></body></html>',
    }) as any;
    expect(res.evidence[0].value).not.toContain('MyPassword99');
    expect(res.evidence[0].value).toContain('value="[REDACTED]"');
  });

  it('Fixture H: historical scan with empty evidenceJson marks TechnicalEvidenceBundle partial/unavailable without fabricating data', () => {
    const report = buildUnifiedScanReport({
      scanId: 'scan_legacy_m125',
      seedUrl: 'https://legacy.example.com/',
      status: 'completed',
      pages: [
        {
          pageNumber: 1,
          url: 'https://legacy.example.com/',
          findings: [
            {
              id: 'hist-1',
              ruleId: 'wcag-4.1.2',
              wcagId: '4.1.2',
              level: 'A',
              status: 'fail',
              confidence: 'high',
              message: 'Form control missing accessible name',
              evidenceJson: [],
            },
          ],
        },
      ],
    });

    const te = report.occurrences![0].technicalEvidence!;
    expect(te.completeness.status).toBe('unavailable');
    expect(te.completeness.unavailableReasons.length).toBeGreaterThan(0);
    expect(te.accessibilityEvidence).toBeUndefined();
    expect(te.sourceMapping.available).toBe(false);
  });

  it('Fixture I & J: PDF (EN/AR), Excel Technical Evidence worksheet (EN/AR), and Findings Workspace API expose bundles', async () => {
    const report = buildUnifiedScanReport(makeTechnicalScan());

    // Findings Workspace API
    const ws = expandFindingToWorkspaceOccurrences({
      id: 'f-412',
      ruleId: 'wcag-4.1.2',
      wcagId: '4.1.2',
      level: 'A',
      status: 'fail',
      confidence: 'high',
      message: 'Form control missing accessible name',
      scan: { scanId: 'scan_m125', hostname: 'bad-demo.unifinitylab.com' },
      page: { url: 'https://bad-demo.unifinitylab.com/', pageNumber: 1 },
      evidenceJson: [
        {
          type: 'element',
          selector: '#bad-email-input',
          elementTag: 'input',
          value: '<input id="bad-email-input" type="email">',
          metadata: { controlType: 'email', computedRole: 'textbox' },
        },
      ],
    });
    expect((ws[0].technicalEvidence as TechnicalEvidenceBundle).accessibilityEvidence?.role).toBe('textbox');

    // PDF EN & AR
    for (const locale of ['en', 'ar'] as const) {
      const pdf = buildUnifiedPdfTemplateData(report, {
        locale,
        reportContent: { introduction: 'Intro', keyFindings: 'Findings', recommendations: 'Recs', methodology: 'Meth' } as any,
        logoDataUrl: '',
        poweredByLogoDataUrl: '',
        includeScreenshots: false,
      });
      expect(pdf.findingsBodyHtml).toContain('#bad-email-input');
      expect(pdf.findingsBodyHtml).toContain('2.56:1');
    }

    // Excel EN & AR Technical Evidence worksheet
    const gen = new ExcelReportGenerator();
    const wbEn = await gen.generateExcelReportFromUnified(report, 'en');
    const techEn = wbEn.getWorksheet('Technical Evidence');
    expect(techEn).toBeDefined();
    expect(techEn!.rowCount).toBe(7); // 6 actionable + 1 header
    expect(techEn!.views?.[0]?.rightToLeft).toBeFalsy();

    const wbAr = await gen.generateExcelReportFromUnified(report, 'ar');
    const techAr = wbAr.getWorksheet('الأدلة التقنية');
    expect(techAr).toBeDefined();
    expect(techAr!.rowCount).toBe(7);
    expect(techAr!.views?.[0]?.rightToLeft).toBe(true);
  });

  it('Fixture K: builds 250 TechnicalEvidenceBundles within performance budget (<500ms)', () => {
    const start = Date.now();
    for (let i = 0; i < 250; i++) {
      buildTechnicalEvidenceBundle({
        occurrenceId: `WC-001-001-OCC-${i}`,
        findingId: 'f-bulk',
        scanId: 'scan_bulk',
        pageNumber: 1,
        pageUrl: 'https://example.com',
        wcagId: '1.4.3',
        ruleId: 'wcag-1.4.3',
        status: 'fail',
        selector: `p:nth-of-type(${i + 1})`,
        domPath: `html > body > p:nth-of-type(${i + 1})`,
        elementTag: 'p',
        accessibleName: null,
        domSnippet: `<p>Text ${i}</p>`,
        diagnostic: 'Low contrast',
        howToVerify: 'Check contrast',
        recommendedAction: 'Increase contrast',
        boundingBox: { x: 10, y: i * 20, width: 100, height: 18 },
        evidenceIds: [`EV-${i}`],
        metadata: { textColor: 'rgb(150,150,150)', backgroundColor: 'rgb(255,255,255)', contrastRatio: 2.3, requiredRatio: 4.5 },
      });
    }
    expect(Date.now() - start).toBeLessThan(500);
  });
});
