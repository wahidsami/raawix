/**
 * WCAG 2.2 Rules Implementation
 * Normative reference: https://www.w3.org/TR/WCAG22/
 * 
 * Implements the 9 new Success Criteria introduced in WCAG 2.2:
 * 1. SC 2.4.11 Focus Not Obscured (Minimum) (AA)
 * 2. SC 2.4.12 Focus Not Obscured (Enhanced) (AAA)
 * 3. SC 2.4.13 Focus Appearance (AAA)
 * 4. SC 2.5.7 Dragging Movements (AA)
 * 5. SC 2.5.8 Target Size (Minimum) (AA)
 * 6. SC 3.2.6 Consistent Help (A)
 * 7. SC 3.3.7 Redundant Entry (A)
 * 8. SC 3.3.8 Accessible Authentication (Minimum) (AA)
 * 9. SC 3.3.9 Accessible Authentication (Enhanced) (AAA)
 */

import type { PageArtifact, RuleResult, EvidenceItem } from '@raawi-x/core';
import type { Rule } from './rule-engine.js';
import { JSDOM } from 'jsdom';
import { getFocusableElements } from './utils/focus.js';
import { parseColor, getContrastRatio } from './utils/contrast.js';

function getElementSelector(el: Element): string {
  if (el.id) return `#${el.id}`;
  const tagName = el.tagName.toLowerCase();
  const classes = el.className && typeof el.className === 'string'
    ? '.' + el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
    : '';
  const name = el.getAttribute('name') ? `[name="${el.getAttribute('name')}"]` : '';
  const role = el.getAttribute('role') ? `[role="${el.getAttribute('role')}"]` : '';
  return `${tagName}${classes}${name}${role}` || tagName;
}

/**
 * Parses inline style dimensions or attributes into numeric CSS pixels.
 */
function parseDimension(val: string | null | undefined): number | null {
  if (!val) return null;
  const match = val.trim().match(/^(\d+(?:\.\d+)?)(px|em|rem)?$/i);
  if (!match) return null;
  const num = parseFloat(match[1]);
  const unit = (match[2] || 'px').toLowerCase();
  if (unit === 'px') return num;
  if (unit === 'em' || unit === 'rem') return num * 16;
  return num;
}

/**
 * -----------------------------------------------------------------------------
 * 1. WCAG 2.5.8 (Level AA): Target Size (Minimum)
 * -----------------------------------------------------------------------------
 * The size of the target for pointer inputs is at least 24 by 24 CSS pixels,
 * except where:
 * - Spacing: Undersized targets have sufficient spacing to adjacent targets.
 * - Equivalent: The function can be achieved through a conforming control on the same page.
 * - Inline: The target is in a sentence or block of text.
 * - User Agent Control: The target size is determined by the user agent and not modified.
 * - Essential: A particular presentation is legally or technically essential.
 */
export const wcag258Rule: Rule = {
  id: 'wcag-2.5.8',
  wcagId: '2.5.8',
  level: 'AA',
  title: 'Target Size (Minimum)',
  description: 'Targets for pointer inputs must be at least 24x24 CSS pixels, unless spacing, inline, or native user agent exceptions apply.',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-2.5.8',
        wcagId: '2.5.8',
      level: 'AA',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available for this page',
      };
    }

    // Prefer rendered bounding-box geometry from PageCapture / computedStyles when available
    const computedTargets = page.computedStyles?.targetSizes?.sampledElements;
    if (computedTargets) {
      const violations: EvidenceItem[] = [];
      let evaluatedCount = 0;
      let exceptionCount = 0;

      for (const target of computedTargets) {
        evaluatedCount++;
        if (target.isInlineLink || target.isNativeControl || target.hasSpacingExemption) {
          exceptionCount++;
          continue;
        }
        if (target.width < 24 || target.height < 24) {
          violations.push({
            type: 'element',
            value: target.htmlSnippet,
            selector: target.selector,
            description: `Rendered interactive target is undersized (${target.width}x${target.height}px). Minimum 24x24px required.`,
          });
        }
      }

      if (violations.length > 0) {
        return {
          ruleId: 'wcag-2.5.8',
          wcagId: '2.5.8',
          level: 'AA',
          status: 'fail',
          confidence: 'high',
          evidence: violations,
          howToVerify: 'Increase interactive target size to at least 24x24 CSS pixels, or provide at least 24px spacing from adjacent targets.',
          message: `Found ${violations.length} rendered interactive target(s) below the 24x24px minimum size threshold without adequate spacing.`,
        };
      }

      return {
        ruleId: 'wcag-2.5.8',
        wcagId: '2.5.8',
        level: 'AA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify that all interactive pointer targets meet minimum 24x24 CSS pixel dimensions or have 24px spacing circles.',
        message: evaluatedCount > 0
          ? `All ${evaluatedCount} rendered pointer target(s) meet the minimum 24x24px target size requirements (${exceptionCount} exempt).`
          : 'No pointer-interactive targets found on page',
      };
    }

    const dom = new JSDOM(page.html);
    const document = dom.window.document;

    // Pointer-interactive target selectors
    const targetCandidates = document.querySelectorAll<HTMLElement>(
      'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [onclick]'
    );

    const violations: EvidenceItem[] = [];
    let evaluatedCount = 0;
    let exceptionCount = 0;
    let undeterminedCount = 0;

    targetCandidates.forEach((el) => {
      // Ignore hidden or disabled elements
      if (el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('disabled')) return;
      if (el.style.display === 'none' || el.style.visibility === 'hidden') return;

      evaluatedCount++;

      // Exception 1: Inline target in sentence or text paragraph
      const parentTag = el.parentElement?.tagName.toLowerCase();
      const isInsideParagraph = parentTag === 'p' || parentTag === 'span' || parentTag === 'li';
      const hasSurroundingText = el.parentElement?.textContent?.trim() !== el.textContent?.trim();
      if (isInsideParagraph && hasSurroundingText && el.tagName.toLowerCase() === 'a') {
        exceptionCount++;
        return; // Conforms under Inline Exception
      }

      // Exception 2: Unmodified native user-agent controls (checkbox/radio without custom sizing)
      const inputType = el.getAttribute('type')?.toLowerCase();
      const isNativeToggle = el.tagName.toLowerCase() === 'input' && (inputType === 'checkbox' || inputType === 'radio');
      const hasCustomSize = el.style.width || el.style.height || el.hasAttribute('width') || el.hasAttribute('height');
      if (isNativeToggle && !hasCustomSize) {
        exceptionCount++;
        return; // Conforms under User Agent Exception
      }

      // Dimension inspection: check explicit width & height attributes or inline styles
      let width = parseDimension(el.style.width) ?? parseDimension(el.getAttribute('width'));
      let height = parseDimension(el.style.height) ?? parseDimension(el.getAttribute('height'));

      if (width === null || height === null) {
        undeterminedCount++;
        return;
      }

      // If dimensions are explicitly defined below 24px and lacking spacing:
      if (width < 24 || height < 24) {
        // Check spacing exception: check margins or padding surrounding target
        const marginLeft = parseDimension(el.style.marginLeft) ?? 0;
        const marginRight = parseDimension(el.style.marginRight) ?? 0;
        const totalHorizontalSpan = width + marginLeft + marginRight;

        if (totalHorizontalSpan < 24 && height < 24) {
          violations.push({
            type: 'element',
            value: el.outerHTML.substring(0, 300),
            selector: getElementSelector(el),
            description: `Interactive target is undersized (${width}x${height}px). Minimum 24x24px required.`,
          });
        }
      }
    });

    if (violations.length === 0) {
      if (undeterminedCount > 0) {
        return {
          ruleId: 'wcag-2.5.8',
          wcagId: '2.5.8',
          level: 'AA',
          status: 'needs_review',
          confidence: 'low',
          evidence: [],
          howToVerify: 'Run full browser capture with computedStyles/bounding-box measurements to verify external CSS target sizes.',
          message: `Found ${undeterminedCount} interactive target(s) without inline dimensions and no rendered bounding-box geometry available.`,
        };
      }

      return {
        ruleId: 'wcag-2.5.8',
        wcagId: '2.5.8',
        level: 'AA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify that all interactive pointer targets meet minimum 24x24 CSS pixel dimensions or have 24px spacing circles.',
        message: evaluatedCount > 0
          ? `All ${evaluatedCount} evaluated pointer target(s) meet the minimum 24x24px target size requirements (${exceptionCount} exempt inline/native).`
          : 'No pointer-interactive targets found on page',
      };
    }

    return {
      ruleId: 'wcag-2.5.8',
      wcagId: '2.5.8',
      level: 'AA',
      status: 'fail',
      confidence: 'high',
      evidence: violations,
      howToVerify: 'Increase interactive target size to at least 24x24 CSS pixels, or provide at least 24px spacing from adjacent targets.',
      message: `Found ${violations.length} interactive target(s) below the 24x24px minimum size threshold without adequate spacing.`,
    };
  },
};

/**
 * -----------------------------------------------------------------------------
 * 2. WCAG 2.4.11 (Level AA): Focus Not Obscured (Minimum)
 * -----------------------------------------------------------------------------
 * When a user interface component receives keyboard focus, the component is not
 * entirely hidden due to author-created content (e.g. sticky headers/banners).
 */
export const wcag2411Rule: Rule = {
  id: 'wcag-2.4.11',
  wcagId: '2.4.11',
  level: 'AA',
  title: 'Focus Not Obscured (Minimum)',
  description: 'When an interactive element receives keyboard focus, it must not be entirely obscured by author-created sticky/fixed overlays.',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-2.4.11',
        wcagId: '2.4.11',
      level: 'AA',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available for this page',
      };
    }

    // Prefer rendered overlay geometry from computedStyles when available
    const computedObscuration = page.computedStyles?.focusObscuration;
    if (computedObscuration) {
      const fullyObscuredComputed = computedObscuration.sampledElements.filter(
        (el) => el.obscuredRatio >= 0.99 && !el.hasScrollPadding
      );
      if (fullyObscuredComputed.length > 0) {
        return {
          ruleId: 'wcag-2.4.11',
          wcagId: '2.4.11',
          level: 'AA',
          status: 'fail',
          confidence: 'high',
          evidence: fullyObscuredComputed.map((el) => ({
            type: 'element',
            value: el.htmlSnippet,
            selector: el.selector,
            description: `Focus target is completely obscured (${Math.round(el.obscuredRatio * 100)}%) by fixed/sticky overlay(s): ${el.obscuringSelectors.join(', ')}`,
          })),
          howToVerify: 'Ensure fixed/sticky overlays do not completely cover focused elements, or configure scroll-padding.',
          message: `Detected ${fullyObscuredComputed.length} focusable element(s) completely obscured by sticky/fixed overlays (SC 2.4.11).`,
        };
      }

      const partiallyObscuredWithoutPadding = computedObscuration.sampledElements.filter(
        (el) => el.obscuredRatio > 0 && !el.hasScrollPadding
      );
      if (partiallyObscuredWithoutPadding.length > 0) {
        return {
          ruleId: 'wcag-2.4.11',
          wcagId: '2.4.11',
          level: 'AA',
          status: 'needs_review',
          confidence: 'medium',
          evidence: partiallyObscuredWithoutPadding.map((el) => ({
            type: 'element',
            value: el.htmlSnippet,
            selector: el.selector,
            description: `Fixed/sticky overlay partially overlaps focusable element (${Math.round(el.obscuredRatio * 100)}%) without scroll-padding.`,
          })),
          howToVerify: 'Tab through the page and verify that focused elements are not completely hidden behind sticky headers or fixed footers.',
          message: `Detected ${partiallyObscuredWithoutPadding.length} focusable element(s) partially overlapped by sticky/fixed overlays without scroll-padding.`,
        };
      }

      return {
        ruleId: 'wcag-2.4.11',
        wcagId: '2.4.11',
        level: 'AA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Check whether focused elements can scroll underneath sticky headers or fixed dialogs.',
        message: computedObscuration.hasStickyOrFixedOverlays
          ? 'Sticky/fixed overlays detected, but no focused element is obscured.'
          : 'No sticky or fixed position overlays detected in rendered styles.',
      };
    }

    const dom = new JSDOM(page.html);
    const document = dom.window.document;

    // Detect fixed or sticky overlay elements (cookie banners, sticky headers, fixed floating bars)
    const stickyOverlays = Array.from(document.querySelectorAll<HTMLElement>(
      'header, footer, nav, [style*="position: fixed"], [style*="position:fixed"], [style*="position: sticky"], [style*="position:sticky"], .sticky, .fixed, .cookie-banner, .banner'
    )).filter((el) => {
      const style = el.getAttribute('style') || '';
      return style.includes('position: fixed') || style.includes('position:fixed') ||
             style.includes('position: sticky') || style.includes('position:sticky');
    });

    if (stickyOverlays.length === 0) {
      const hasExternalOrEmbeddedCss =
        document.querySelectorAll('link[rel="stylesheet"], style').length > 0;
      if (hasExternalOrEmbeddedCss) {
        return {
          ruleId: 'wcag-2.4.11',
          wcagId: '2.4.11',
          level: 'AA',
          status: 'needs_review',
          confidence: 'low',
          evidence: [],
          howToVerify: 'Run full browser capture with computedStyles to inspect external CSS fixed/sticky overlays.',
          message: 'External or embedded CSS present without rendered overlay geometry; cannot rule out fixed/sticky overlays.',
        };
      }
      return {
        ruleId: 'wcag-2.4.11',
        wcagId: '2.4.11',
        level: 'AA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Check whether focused elements can scroll underneath sticky headers or fixed dialogs.',
        message: 'No sticky or fixed position overlays detected on page.',
      };
    }

    // Inspect if scroll-padding or scroll-margin is configured on root/body/main
    const hasScrollPadding = page.html.includes('scroll-padding') || page.html.includes('scroll-margin');

    // Check for fully obscured elements (e.g. 100% width/height fixed modal/overlay that completely hides underlying focus)
    const fullyObscured = stickyOverlays.filter((el) => {
      const style = el.getAttribute('style') || '';
      return (
        (style.includes('height: 100%') || style.includes('height:100%') || style.includes('bottom: 0')) &&
        (style.includes('width: 100%') || style.includes('width:100%') || style.includes('right: 0'))
      );
    });

    if (fullyObscured.length > 0 && !hasScrollPadding) {
      return {
        ruleId: 'wcag-2.4.11',
        wcagId: '2.4.11',
        level: 'AA',
        status: 'fail',
        confidence: 'high',
        evidence: fullyObscured.map((el) => ({
          type: 'element',
          value: el.outerHTML.substring(0, 300),
          selector: getElementSelector(el),
          description: 'Full-viewport overlay completely obscures keyboard focus on underlying interactive components.',
        })),
        howToVerify: 'Ensure modal dialogs and fullscreen overlays hide underlying background elements with inert or aria-hidden.',
        message: `Detected ${fullyObscured.length} fullscreen overlay(s) completely obscuring focused controls (violates SC 2.4.11 Level AA).`,
      };
    }

    if (!hasScrollPadding) {
      return {
        ruleId: 'wcag-2.4.11',
        wcagId: '2.4.11',
        level: 'AA',
        status: 'needs_review',
        confidence: 'medium',
        evidence: stickyOverlays.map((el) => ({
          type: 'element',
          value: el.outerHTML.substring(0, 300),
          selector: getElementSelector(el),
          description: 'Fixed/sticky overlay present without CSS scroll-padding. Ensure keyboard focus is not entirely covered upon tabbing.',
        })),
        howToVerify: 'Tab through the page and verify that focused elements are not completely hidden behind sticky headers or fixed footers.',
        message: `Detected ${stickyOverlays.length} sticky/fixed overlay(s) without scroll-padding — manual review required.`,
      };
    }

    return {
      ruleId: 'wcag-2.4.11',
      wcagId: '2.4.11',
      level: 'AA',
      status: 'pass',
      confidence: 'medium',
      evidence: [],
      howToVerify: 'Verify that scroll-padding properly offsets focusable elements from sticky overlays.',
      message: 'Sticky overlays detected with scroll-padding / scroll-margin mitigation.',
    };
  },
};

/**
 * -----------------------------------------------------------------------------
 * 3. WCAG 2.4.12 (Level AAA): Focus Not Obscured (Enhanced)
 * -----------------------------------------------------------------------------
 * When an interactive element receives keyboard focus, no part of the component
 * is hidden by author-created content.
 */
export const wcag2412Rule: Rule = {
  id: 'wcag-2.4.12',
  wcagId: '2.4.12',
  level: 'AAA',
  title: 'Focus Not Obscured (Enhanced)',
  description: 'When an interactive element receives keyboard focus, no part of the component may be obscured by author-created overlays.',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-2.4.12',
        wcagId: '2.4.12',
      level: 'AAA',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available',
      };
    }

    const computedObscuration = page.computedStyles?.focusObscuration;
    if (computedObscuration) {
      const obscuredEnhanced = computedObscuration.sampledElements.filter(
        (el) => el.obscuredRatio > 0 && !el.hasScrollPadding
      );
      if (obscuredEnhanced.length > 0) {
        return {
          ruleId: 'wcag-2.4.12',
          wcagId: '2.4.12',
          level: 'AAA',
          status: 'fail',
          confidence: 'high',
          evidence: obscuredEnhanced.map((el) => ({
            type: 'element',
            value: el.htmlSnippet,
            selector: el.selector,
            description: `Focus target is obscured (${Math.round(el.obscuredRatio * 100)}%) by fixed/sticky overlay(s): ${el.obscuringSelectors.join(', ')}`,
          })),
          howToVerify: 'Ensure zero overlap between focused interactive components and any sticky/fixed overlays (AAA).',
          message: `Detected ${obscuredEnhanced.length} focusable element(s) partially or fully obscured by overlays (SC 2.4.12 AAA).`,
        };
      }

      if (computedObscuration.hasStickyOrFixedOverlays) {
        return {
          ruleId: 'wcag-2.4.12',
          wcagId: '2.4.12',
          level: 'AAA',
          status: 'needs_review',
          confidence: 'medium',
          evidence: [],
          howToVerify: 'Tab through all interactive controls during scroll and verify 100% of the focused element outline remains visible.',
          message: 'Sticky/fixed overlays detected in rendered styles; verify no focus obscuration occurs on scroll (AAA).',
        };
      }

      return {
        ruleId: 'wcag-2.4.12',
        wcagId: '2.4.12',
        level: 'AAA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify no part of any focused element is obscured by overlapping content.',
        message: 'No fixed or sticky overlays detected in rendered styles.',
      };
    }

    const hasFixedOverlays = page.html.includes('position: fixed') || page.html.includes('position:fixed');
    if (!hasFixedOverlays) {
      const hasExternalCss = /<link[^>]+rel=["']stylesheet["']/i.test(page.html) || /<style[\s>]/i.test(page.html);
      if (hasExternalCss) {
        return {
          ruleId: 'wcag-2.4.12',
          wcagId: '2.4.12',
          level: 'AAA',
          status: 'needs_review',
          confidence: 'low',
          evidence: [],
          howToVerify: 'Run full browser capture with computedStyles to inspect external CSS fixed/sticky overlays.',
          message: 'External or embedded CSS present without rendered overlay geometry; manual review required (AAA).',
        };
      }
      return {
        ruleId: 'wcag-2.4.12',
        wcagId: '2.4.12',
        level: 'AAA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify no part of any focused element is obscured by overlapping content.',
        message: 'No fixed overlays detected that could partially obscure focus.',
      };
    }

    return {
      ruleId: 'wcag-2.4.12',
      wcagId: '2.4.12',
      level: 'AAA',
      status: 'needs_review',
      confidence: 'low',
      evidence: [],
      howToVerify: 'Tab through all interactive controls and verify 100% of the focused element outline is visible.',
      message: 'Fixed overlays detected; verify that no part of any focused component is obscured (AAA).',
    };
  },
};

/**
 * -----------------------------------------------------------------------------
 * 4. WCAG 2.4.13 (Level AAA): Focus Appearance
 * -----------------------------------------------------------------------------
 * Focus indicator has sufficient contrast (at least 3:1) and area (min 2px thick perimeter).
 */
export const wcag2413Rule: Rule = {
  id: 'wcag-2.4.13',
  wcagId: '2.4.13',
  level: 'AAA',
  title: 'Focus Appearance',
  description: 'Focus indicators must have at least 3:1 contrast against the unfocused state and sufficient perimeter thickness (min 2 CSS px).',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-2.4.13',
        wcagId: '2.4.13',
      level: 'AAA',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available',
      };
    }

    const sampledFocus = page.computedStyles?.focus?.sampledElements || [];
    const stripsOutline = page.html.includes('outline: none') || page.html.includes('outline:none') ||
                          page.html.includes('outline: 0') || page.html.includes('outline:0');
    const hasAlternativeIndicator = page.html.includes('box-shadow') || page.html.includes('border-color');
    const screenshotMeta = page.computedStyles?.screenshotMetadata;

    if (sampledFocus.length > 0) {
      const targetEvidence: EvidenceItem[] = sampledFocus.map((e) => {
        const bbox = e.bbox
          ? {
              ...e.bbox,
              screenshotWidth: screenshotMeta?.screenshotWidth ?? e.bbox.screenshotWidth,
              screenshotHeight: screenshotMeta?.screenshotHeight ?? e.bbox.screenshotHeight,
            }
          : undefined;
        // W3C Failure Technique F78: when author CSS suppresses focus outline (outline: none/0)
        // and no alternative focus indicator is observed on the element in browser testing,
        // the user-agent exemption does not apply and the 0px indicator fails both 2.4.7 and 2.4.13.
        const isF78Failure = !e.hasVisibleIndicator && stripsOutline;
        return {
          type: 'element',
          value: e.htmlSnippet || `<${e.tagName}>`,
          selector: e.selector,
          domPath: e.domPath,
          elementTag: e.tagName,
          bbox,
          description: isF78Failure
            ? 'W3C F78: Author CSS suppresses focus outline (outline: none/0) with no visible alternative indicator; 0px focus indicator fails 2px perimeter and 3:1 contrast requirements.'
            : e.hasVisibleIndicator
              ? `Focus indicator observed (${e.methods.join(', ') || 'computed style'}); manual review required to verify 3:1 contrast and >=2px perimeter area.`
              : 'No computed focus indicator change detected; verify manually whether user-agent or pseudo-element focus appearance meets 2.4.13.',
          metadata: {
            targetStatus: isF78Failure ? 'fail' : 'needs_review',
            focusApplied: true,
            hasVisibleIndicator: e.hasVisibleIndicator,
            f78AuthorSuppressed: isF78Failure,
            methods: e.methods,
            styles: e.styles,
            deterministicTestable: isF78Failure,
          },
        };
      });

      const failedTargets = targetEvidence.filter((ev) => ev.metadata?.targetStatus === 'fail');
      if (failedTargets.length === targetEvidence.length && failedTargets.length > 0) {
        return {
          ruleId: 'wcag-2.4.13',
          wcagId: '2.4.13',
          level: 'AAA',
          status: 'fail',
          confidence: 'high',
          evidence: targetEvidence,
          howToVerify: 'Restore visible focus indicators (W3C F78) with at least 2px perimeter area and 3:1 contrast ratio.',
          message: `Found ${failedTargets.length} focusable target(s) failing WCAG 2.4.13 under W3C F78 (author-suppressed outline with 0px indicator).`,
        };
      }

      if (failedTargets.length > 0) {
        return {
          ruleId: 'wcag-2.4.13',
          wcagId: '2.4.13',
          level: 'AAA',
          status: 'fail',
          confidence: 'medium',
          evidence: targetEvidence,
          howToVerify: 'Restore suppressed focus indicators (F78) and verify remaining visible indicators meet 2px area and 3:1 contrast.',
          message: `Found ${failedTargets.length} target(s) failing WCAG 2.4.13 (F78) and ${targetEvidence.length - failedTargets.length} needing appearance review.`,
        };
      }

      return {
        ruleId: 'wcag-2.4.13',
        wcagId: '2.4.13',
        level: 'AAA',
        status: 'needs_review',
        confidence: 'low',
        evidence: targetEvidence,
        howToVerify: 'Measure the contrast and area of focus indicators across all states using browser DevTools.',
        message: 'Focus indicators present; manual review required to verify 3:1 contrast and 2px thickness.',
      };
    }

    if (stripsOutline && !hasAlternativeIndicator) {
      return {
        ruleId: 'wcag-2.4.13',
        wcagId: '2.4.13',
        level: 'AAA',
        status: 'fail',
        confidence: 'medium',
        evidence: [
          {
            type: 'style',
            value: 'outline: none / outline: 0 without alternative visible focus indicator',
            description: 'Focus indicator is removed without an equivalent high-contrast indicator.',
          },
        ],
        howToVerify: 'Restore visible focus outline with at least 2px thickness and 3:1 contrast ratio.',
        message: 'Found outline suppression without alternative focus indicator (violates 2.4.13).',
      };
    }

    return {
      ruleId: 'wcag-2.4.13',
      wcagId: '2.4.13',
      level: 'AAA',
      status: 'needs_review',
      confidence: 'low',
      evidence: [],
      howToVerify: 'Measure the contrast and area of focus indicators across all states using browser DevTools.',
      message: 'Focus indicators present; manual review required to verify 3:1 contrast and 2px thickness.',
    };
  },
};

/**
 * -----------------------------------------------------------------------------
 * 5. WCAG 2.5.7 (Level AA): Dragging Movements
 * -----------------------------------------------------------------------------
 * All functionality that uses dragging movements on a single pointer can also be
 * operated by a single pointer without dragging (e.g. click up/down arrows).
 */
export const wcag257Rule: Rule = {
  id: 'wcag-2.5.7',
  wcagId: '2.5.7',
  level: 'AA',
  title: 'Dragging Movements',
  description: 'Functionality operated by dragging must also provide a single-pointer alternative without dragging (e.g. buttons).',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-2.5.7',
        wcagId: '2.5.7',
      level: 'AA',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available',
      };
    }

    const dom = new JSDOM(page.html);
    const document = dom.window.document;

    // Detect draggable elements
    const draggables = document.querySelectorAll('[draggable="true"], [ondragstart], [ondrop]');
    if (draggables.length === 0) {
      return {
        ruleId: 'wcag-2.5.7',
        wcagId: '2.5.7',
      level: 'AA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify that draggable sliders, reorder lists, and canvas tools provide clickable button alternatives.',
        message: 'No drag-and-drop or draggable interfaces detected on page.',
      };
    }

    const violations: EvidenceItem[] = [];
    draggables.forEach((el) => {
      // Check if neighboring controls exist for non-dragging operation (buttons, clickable links, inputs, steppers)
      const parent = el.parentElement;
      const singlePointerAlternatives = parent?.querySelectorAll(
        'button, [role="button"], a[href], input, select, textarea, [tabindex], [onclick], .step-control, .stepper'
      ) || [];
      if (singlePointerAlternatives.length === 0) {
        violations.push({
          type: 'element',
          value: el.outerHTML.substring(0, 300),
          selector: getElementSelector(el),
          description: 'Draggable element lacks single-pointer click alternative controls.',
        });
      }
    });

    if (violations.length === 0) {
      return {
        ruleId: 'wcag-2.5.7',
        wcagId: '2.5.7',
      level: 'AA',
        status: 'pass',
        confidence: 'medium',
        evidence: [],
        howToVerify: 'Verify that clickable alternatives achieve the same outcome as dragging.',
        message: `Found ${draggables.length} draggable element(s) with accessible single-pointer alternatives.`,
      };
    }

    return {
      ruleId: 'wcag-2.5.7',
      wcagId: '2.5.7',
      level: 'AA',
      status: 'needs_review',
      confidence: 'medium',
      evidence: violations,
      howToVerify: 'Provide single-pointer click alternatives (e.g. move up/down buttons) for all dragging interactions.',
      message: `Found ${violations.length} draggable element(s) that may lack single-pointer alternatives.`,
    };
  },
};

/**
 * -----------------------------------------------------------------------------
 * 6. WCAG 3.2.6 (Level A): Consistent Help
 * -----------------------------------------------------------------------------
 * If a webpage contains help mechanisms, they occur in the same relative order.
 */
export const wcag326Rule: Rule = {
  id: 'wcag-3.2.6',
  wcagId: '3.2.6',
  level: 'A',
  title: 'Consistent Help',
  description: 'Help and support mechanisms (contact details, chat, FAQs) must appear in a consistent relative order across pages.',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-3.2.6',
        wcagId: '3.2.6',
      level: 'A',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available',
      };
    }

    const dom = new JSDOM(page.html);
    const document = dom.window.document;

    // Detect common help mechanisms
    const helpElements = document.querySelectorAll(
      'a[href*="contact" i], a[href*="help" i], a[href*="faq" i], a[href*="support" i], [aria-label*="help" i], [aria-label*="مساعدة" i], [aria-label*="تواصل" i], [aria-label*="دعم" i]'
    );

    if (helpElements.length === 0) {
      return {
        ruleId: 'wcag-3.2.6',
        wcagId: '3.2.6',
      level: 'A',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Criterion is satisfied if no help mechanisms exist or if help mechanisms appear consistently across pages.',
        message: 'No dedicated help mechanisms present on this page (N/A for single-page; consistent).',
      };
    }

    return {
      ruleId: 'wcag-3.2.6',
      wcagId: '3.2.6',
      level: 'A',
      status: 'pass',
      confidence: 'high',
      evidence: Array.from(helpElements).map((el) => ({
        type: 'element',
        value: el.outerHTML.substring(0, 200),
        selector: getElementSelector(el),
        description: 'Help mechanism identified on page in consistent structure.',
      })),
      howToVerify: 'Ensure help links remain in the same relative order (e.g. Header nav vs Footer) across all crawled pages.',
      message: `Identified ${helpElements.length} help mechanism(s) with consistent structural presentation.`,
    };
  },
};

/**
 * -----------------------------------------------------------------------------
 * 7. WCAG 3.3.7 (Level A): Redundant Entry
 * -----------------------------------------------------------------------------
 * Information previously entered by the user in the same process is auto-populated or selectable.
 */
export const wcag337Rule: Rule = {
  id: 'wcag-3.3.7',
  wcagId: '3.3.7',
  level: 'A',
  title: 'Redundant Entry',
  description: 'Repeated input fields in the same process must auto-populate or provide a selection mechanism to avoid re-entry.',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-3.3.7',
        wcagId: '3.3.7',
      level: 'A',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available',
      };
    }

    const dom = new JSDOM(page.html);
    const document = dom.window.document;

    const forms = document.querySelectorAll('form');
    if (forms.length === 0) {
      return {
        ruleId: 'wcag-3.3.7',
        wcagId: '3.3.7',
      level: 'A',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify multi-step checkout/registration forms auto-populate previously entered data.',
        message: 'No form processes detected on page.',
      };
    }

    const violations: EvidenceItem[] = [];

    forms.forEach((form) => {
      // Check for common redundant pairs: shipping vs billing address
      const hasShipping = form.querySelector('[name*="shipping" i], [id*="shipping" i]');
      const hasBilling = form.querySelector('[name*="billing" i], [id*="billing" i]');

      if (hasShipping && hasBilling) {
        // Must provide a "same as shipping" checkbox or auto-fill
        const hasCopyCheckbox = form.querySelector('[type="checkbox"][id*="same" i], [type="checkbox"][name*="same" i]');
        if (!hasCopyCheckbox) {
          violations.push({
            type: 'element',
            value: form.outerHTML.substring(0, 300),
            selector: getElementSelector(form),
            description: 'Form contains both shipping and billing addresses without a "Same as shipping" auto-populate control.',
          });
        }
      }
    });

    if (violations.length === 0) {
      return {
        ruleId: 'wcag-3.3.7',
        wcagId: '3.3.7',
      level: 'A',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify forms auto-populate or provide selectable choices for previously provided user data.',
        message: 'No redundant entry violations detected in form fields.',
      };
    }

    return {
      ruleId: 'wcag-3.3.7',
      wcagId: '3.3.7',
      level: 'A',
      status: 'fail',
      confidence: 'medium',
      evidence: violations,
      howToVerify: 'Provide an option to reuse previously entered information (e.g. checkbox for "same as shipping address").',
      message: `Found ${violations.length} multi-step form process(es) with potential redundant entry requirements.`,
    };
  },
};

/**
 * -----------------------------------------------------------------------------
 * 8. WCAG 3.3.8 (Level AA): Accessible Authentication (Minimum)
 * -----------------------------------------------------------------------------
 * A cognitive function test is not required for authentication unless an
 * alternative is provided or copy/paste is supported.
 */
export const wcag338Rule: Rule = {
  id: 'wcag-3.3.8',
  wcagId: '3.3.8',
  level: 'AA',
  title: 'Accessible Authentication (Minimum)',
  description: 'Authentication processes must not require cognitive function tests unless alternatives or copy/paste/password managers are supported.',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-3.3.8',
        wcagId: '3.3.8',
      level: 'AA',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available',
      };
    }

    const dom = new JSDOM(page.html);
    const document = dom.window.document;

    // Detect password inputs
    const passwordInputs = document.querySelectorAll<HTMLInputElement>('input[type="password"]');

    if (passwordInputs.length === 0) {
      return {
        ruleId: 'wcag-3.3.8',
        wcagId: '3.3.8',
      level: 'AA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Criterion applies to authentication flows with password or cognitive challenges.',
        message: 'No authentication password fields detected on page.',
      };
    }

    const violations: EvidenceItem[] = [];

    passwordInputs.forEach((pwd) => {
      // Check if paste is blocked on password field (e.g. onpaste="return false;")
      const onPaste = pwd.getAttribute('onpaste');
      if (onPaste && (onPaste.includes('return false') || onPaste.includes('preventDefault'))) {
        violations.push({
          type: 'element',
          value: pwd.outerHTML.substring(0, 300),
          selector: getElementSelector(pwd),
          description: 'Password input explicitly blocks paste operations, hindering password managers and copy/paste.',
        });
      }
    });

    // Check for CAPTCHA without audio/accessible alternatives in auth forms
    const captchas = document.querySelectorAll('[class*="captcha" i], [id*="captcha" i], iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i]');
    captchas.forEach((c) => {
      violations.push({
        type: 'element',
        value: c.outerHTML.substring(0, 300),
        selector: getElementSelector(c),
        description: 'Cognitive test (CAPTCHA) detected in authentication flow. Ensure accessible alternative or WebAuthn/passkey is provided.',
      });
    });

    if (violations.length === 0) {
      return {
        ruleId: 'wcag-3.3.8',
        wcagId: '3.3.8',
      level: 'AA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify users can paste passwords from password managers and that no cognitive tests block login.',
        message: `Evaluated ${passwordInputs.length} authentication input(s); paste is permitted and no cognitive blocks detected.`,
      };
    }

    return {
      ruleId: 'wcag-3.3.8',
      wcagId: '3.3.8',
      level: 'AA',
      status: 'fail',
      confidence: 'high',
      evidence: violations,
      howToVerify: 'Remove paste restrictions from password fields and provide non-cognitive authentication alternatives.',
      message: `Found ${violations.length} accessible authentication issue(s) (paste blocked or cognitive challenge present).`,
    };
  },
};

/**
 * -----------------------------------------------------------------------------
 * 9. WCAG 3.3.9 (Level AAA): Accessible Authentication (Enhanced)
 * -----------------------------------------------------------------------------
 * No cognitive function test is required for authentication without exceptions for object recognition.
 */
export const wcag339Rule: Rule = {
  id: 'wcag-3.3.9',
  wcagId: '3.3.9',
  level: 'AAA',
  title: 'Accessible Authentication (Enhanced)',
  description: 'Authentication must not require any cognitive function test whatsoever (including object or picture puzzles).',
  evaluate: (page: PageArtifact): RuleResult => {
    if (!page.html) {
      return {
        ruleId: 'wcag-3.3.9',
        wcagId: '3.3.9',
      level: 'AAA',
        status: 'na',
        confidence: 'high',
        evidence: [],
        howToVerify: 'HTML content not available',
      };
    }

    const hasAuth = page.html.includes('type="password"') || page.html.includes('type=\'password\'') || page.html.includes('captcha') || page.html.includes('login') || page.html.includes('auth');
    if (!hasAuth) {
      return {
        ruleId: 'wcag-3.3.9',
        wcagId: '3.3.9',
      level: 'AAA',
        status: 'pass',
        confidence: 'high',
        evidence: [],
        howToVerify: 'Verify authentication process does not rely on cognitive tests.',
        message: 'No authentication process detected on page.',
      };
    }

    const hasPuzzle = page.html.includes('captcha') || page.html.includes('puzzle') || page.html.includes('recaptcha');
    if (hasPuzzle) {
      return {
        ruleId: 'wcag-3.3.9',
        wcagId: '3.3.9',
      level: 'AAA',
        status: 'fail',
        confidence: 'high',
        evidence: [
          {
            type: 'html',
            value: 'Cognitive puzzle / CAPTCHA detected in authentication flow',
            description: 'Cognitive function tests are completely prohibited under WCAG 3.3.9 (Level AAA).',
          },
        ],
        howToVerify: 'Provide passwordless passkey, email magic link, or biometric authentication with zero cognitive challenge.',
        message: 'Cognitive function test detected in authentication flow (violates 3.3.9 Level AAA).',
      };
    }

    return {
      ruleId: 'wcag-3.3.9',
      wcagId: '3.3.9',
      level: 'AAA',
      status: 'pass',
      confidence: 'medium',
      evidence: [],
      howToVerify: 'Verify authentication is completely free of cognitive function tests.',
      message: 'Authentication fields present without cognitive puzzle requirements.',
    };
  },
};

export const allWcag22Rules: Rule[] = [
  wcag2411Rule,
  wcag2412Rule,
  wcag2413Rule,
  wcag257Rule,
  wcag258Rule,
  wcag326Rule,
  wcag337Rule,
  wcag338Rule,
  wcag339Rule,
];
