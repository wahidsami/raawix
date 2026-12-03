import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  wcag111Rule,
  wcag143Rule,
  wcag244Rule,
  wcag247Rule,
  wcag412Rule,
  wcag2413Rule,
  compositeOver,
  getContrastRatio,
  parseColor,
} from '@raawi-x/rules';
import { getFindingLevel } from '../../utils/wcag-rule-registry.js';
import { buildUnifiedScanReport } from '../unified-report-builder.js';

describe('Mission 12.4.2 — Bad DOM Accuracy & Visual Annotation Regression Suite', () => {
  it('1. Four unlabeled controls produce 4 distinct 4.1.2 occurrences', () => {
    const html = `<!DOCTYPE html><html lang="en"><body><form>
      <input id="bad-name-input" type="text" placeholder="Name" />
      <input id="bad-email-input" type="email" placeholder="Email" />
      <select id="bad-program-select"><option>Opt</option></select>
      <input id="bad-consent" type="checkbox" />
    </form></body></html>`;
    const res = wcag412Rule.evaluate({ pageNumber: 1, url: 'https://example.com', html }) as any;
    expect(res.status).toBe('fail');
    expect(res.evidence).toHaveLength(4);
    expect(new Set(res.evidence.map((e: any) => e.selector)).size).toBe(4);
  });

  it('2. Informative image missing alt fails 1.1.1 while decorative alt="" passes', () => {
    const htmlBad = `<!DOCTYPE html><html><body><img id="fix-hero-img" src="/hero.png" width="720" height="400" /></body></html>`;
    const resBad = wcag111Rule.evaluate({ pageNumber: 1, url: 'https://example.com', html: htmlBad }) as any;
    expect(resBad.status).toBe('fail');
    expect(resBad.evidence).toHaveLength(1);
    expect(resBad.evidence[0].selector).toBe('#fix-hero-img');

    const htmlDeco = `<!DOCTYPE html><html><body><img id="deco" src="/spacer.png" alt="" role="presentation" /></body></html>`;
    const resDeco = wcag111Rule.evaluate({ pageNumber: 1, url: 'https://example.com', html: htmlDeco }) as any;
    expect(resDeco.status).toBe('pass');
  });

  it('3. Translucent white background rgba(255,255,255,0.08) over dark #0f172a composites accurately (not 1.00:1)', () => {
    const darkParent = parseColor('rgb(15, 23, 42)')!;
    const translucentBtn = parseColor('rgba(255, 255, 255, 0.08)')!;
    const composited = compositeOver(translucentBtn, darkParent);
    expect(composited.r).toBe(34);
    expect(composited.g).toBe(42);
    expect(composited.b).toBe(59);
    const ratio = getContrastRatio({ r: 255, g: 255, b: 255 }, composited);
    expect(ratio).toBeGreaterThan(14.0);
  });

  it('4. Normal (4.5:1) and large text (3.0:1) contrast thresholds are enforced', () => {
    const res = wcag143Rule.evaluate({
      pageNumber: 1,
      url: 'https://example.com',
      html: '<html><body><p class="n">Normal</p><h2 class="l">Large</h2></body></html>',
      computedStyles: {
        focus: { sampledElements: [] },
        targetSizes: { sampledElements: [] },
        focusObscuration: { sampledElements: [], hasStickyOrFixedOverlays: false },
        contrast: {
          sampledElements: [
            {
              selector: 'p.n',
              tagName: 'p',
              htmlSnippet: '<p class="n">Normal</p>',
              text: 'Normal',
              textColor: 'rgb(118, 118, 118)',
              backgroundColor: 'rgb(255, 255, 255)',
              contrastRatio: 3.8,
              fontSize: '16px',
              fontWeight: '400',
              isLargeText: false,
            },
            {
              selector: 'h2.l',
              tagName: 'h2',
              htmlSnippet: '<h2 class="l">Large</h2>',
              text: 'Large',
              textColor: 'rgb(118, 118, 118)',
              backgroundColor: 'rgb(255, 255, 255)',
              contrastRatio: 3.8,
              fontSize: '24px',
              fontWeight: '700',
              isLargeText: true,
            },
          ],
        },
      },
    }) as any;
    expect(res.status).toBe('fail');
    expect(res.evidence).toHaveLength(1);
    expect(res.evidence[0].selector).toBe('p.n');
  });

  it('5. Multiple elements with the same CSS class receive unique ancestor-qualified selectors', () => {
    const html = `<!DOCTYPE html><html><body>
      <div class="hero-actions"><a href="#a" class="btn">Click here</a></div>
      <div class="service-card"><a href="#b" class="btn">Click here</a></div>
    </body></html>`;
    const res = wcag244Rule.evaluate({ pageNumber: 1, url: 'https://example.com', html }) as any;
    expect(res.evidence).toHaveLength(2);
    expect(new Set(res.evidence.map((e: any) => e.selector)).size).toBe(2);
  });

  it('6 & 7. WCAG 2.4.7 is Level AA (including registry override) and 2.4.13 avoids duplicate reviews when no indicator exists', async () => {
    expect(wcag247Rule.level).toBe('AA');
    expect(getFindingLevel('2.4.7', 'wcag-2.4.7', 'A')).toBe('AA');

    const pageNoFocus = {
      pageNumber: 1,
      url: 'https://example.com',
      html: '<html><head><style>button:focus{outline:none !important;}</style></head><body><button>A</button><button>B</button></body></html>',
      computedStyles: {
        contrast: { sampledElements: [] },
        targetSizes: { sampledElements: [] },
        focusObscuration: { sampledElements: [], hasStickyOrFixedOverlays: false },
        focus: {
          sampledElements: [
            { selector: 'button:nth-of-type(1)', tagName: 'button', htmlSnippet: '<button>A</button>', hasVisibleIndicator: false, methods: [] },
            { selector: 'button:nth-of-type(2)', tagName: 'button', htmlSnippet: '<button>B</button>', hasVisibleIndicator: false, methods: [] },
          ],
        },
      },
    };
    const r247 = await wcag247Rule.evaluate(pageNoFocus as any);
    expect(r247.status).toBe('fail');
    expect(r247.evidence).toHaveLength(2);

    const r2413NoInd = wcag2413Rule.evaluate(pageNoFocus as any) as any;
    expect(r2413NoInd.status).toBe('fail');
    expect(r2413NoInd.evidence).toHaveLength(2);
    expect(r2413NoInd.evidence[0].metadata.f78AuthorSuppressed).toBe(true);

    const pageWithFocus = {
      ...pageNoFocus,
      computedStyles: {
        ...pageNoFocus.computedStyles,
        focus: {
          sampledElements: [
            { selector: 'button:nth-of-type(1)', tagName: 'button', htmlSnippet: '<button>A</button>', hasVisibleIndicator: true, methods: ['background'] },
          ],
        },
      },
    };
    const r2413WithInd = wcag2413Rule.evaluate(pageWithFocus as any) as any;
    expect(r2413WithInd.status).toBe('needs_review');
    expect(r2413WithInd.evidence).toHaveLength(1);
  });

  it('8 & 9. Generic link with aria-label passes while ambiguous generic links stay needs_review', () => {
    const html = `<!DOCTYPE html><html><body>
      <a href="/housing" aria-label="Read more about Housing Subsidy Grant">Read more</a>
      <a href="/other">Click here</a>
    </body></html>`;
    const res = wcag244Rule.evaluate({ pageNumber: 1, url: 'https://example.com', html }) as any;
    expect(res.status).toBe('needs_review');
    expect(res.evidence).toHaveLength(1);
    expect(res.evidence[0].accessibleName).toBe('Click here');
  });

  it('10–12. ScanDetailPage & FindingsPage annotations use whitespace-nowrap, w-max, and boundary-aware placement', () => {
    const scanDetailSrc = readFileSync(
      resolve(__dirname, '../../../../report-ui/src/pages/ScanDetailPage.tsx'),
      'utf-8'
    );
    const findingsSrc = readFileSync(
      resolve(__dirname, '../../../../report-ui/src/pages/FindingsPage.tsx'),
      'utf-8'
    );
    expect(scanDetailSrc).toContain('whitespace-nowrap w-max');
    expect(scanDetailSrc).toContain("selectedHighlightBox.y >= 4 ? 'bottom-full mb-1.5' : 'top-full mt-1.5'");
    expect(scanDetailSrc).toContain("selectedHighlightBox.x > 75 ? 'right-0' : 'left-0'");
    expect(findingsSrc).toContain('whitespace-nowrap w-max');
    expect(findingsSrc).toContain("topPct >= 4 ? 'bottom-full mb-1.5' : 'top-full mt-1.5'");

    const report = buildUnifiedScanReport({
      scanId: 'scan_level_check',
      seedUrl: 'https://example.com',
      status: 'completed',
      pages: [{
        pageNumber: 1,
        url: 'https://example.com',
        findings: [{
          id: 'f-247',
          ruleId: 'wcag-2.4.7',
          wcagId: '2.4.7',
          level: 'A', // stale historical DB level
          status: 'fail',
          confidence: 'high',
          evidenceJson: [{ type: 'element', selector: 'button:nth-of-type(1)' }],
        }],
      }],
    });
    expect(report.findings[0].level).toBe('AA');
    expect(report.occurrences![0].level).toBe('AA');
  });
});
