import type { Page } from 'playwright';
import { redactSensitiveHtmlSnippet, type ComputedStyleData, type ComputedContrastEvidence } from '@raawi-x/core';
import { parseColor, compositeOver, getContrastRatio } from '@raawi-x/rules';

export async function captureComputedStyles(page: Page): Promise<ComputedStyleData> {
  const result: ComputedStyleData = {
    focus: { sampledElements: [] },
    contrast: { sampledElements: [] },
    targetSizes: { sampledElements: [] },
    focusObscuration: { sampledElements: [], hasStickyOrFixedOverlays: false },
  };

  try {
    const rawData = await page.evaluate(() => {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const dpr = window.devicePixelRatio || 1;
      const docW = Math.max(document.documentElement.scrollWidth || vw, vw);
      const docH = Math.max(document.documentElement.scrollHeight || vh, vh);

      function getSelectorSegment(el: Element): string {
        if (el.id) return `#${CSS.escape ? CSS.escape(el.id) : el.id}`;
        let base = el.tagName.toLowerCase();
        if (el.className && typeof el.className === 'string') {
          const classes = el.className.trim().split(/\s+/).filter(Boolean);
          if (classes.length > 0) {
            base += `.${classes.slice(0, 2).join('.')}`;
          }
        }
        const parent = el.parentElement;
        if (parent) {
          const sameTag = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
          if (sameTag.length > 1) {
            const idx = sameTag.indexOf(el) + 1;
            base += `:nth-of-type(${idx})`;
          }
        }
        return base;
      }

      function getSelector(el: Element): string {
        if (el.id) return `#${CSS.escape ? CSS.escape(el.id) : el.id}`;
        const parts: string[] = [];
        let cur: Element | null = el;
        while (cur && cur.nodeType === 1 && cur.tagName.toLowerCase() !== 'html') {
          const seg = getSelectorSegment(cur);
          parts.unshift(seg);
          if (cur.id || parts.length >= 4 || cur.tagName.toLowerCase() === 'body') break;
          cur = cur.parentElement;
        }
        return parts.join(' > ') || el.tagName.toLowerCase();
      }

      function getDomPath(el: Element): string {
        const parts: string[] = [];
        let cur: Element | null = el;
        while (cur && cur.nodeType === 1 && parts.length < 8) {
          parts.unshift(getSelectorSegment(cur));
          if (cur.id) break;
          cur = cur.parentElement;
        }
        return parts.join(' > ');
      }

      function toDocumentBbox(el: Element) {
        const rect = el.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return undefined;
        return {
          x: Math.round((rect.left + window.scrollX) * 100) / 100,
          y: Math.round((rect.top + window.scrollY) * 100) / 100,
          width: Math.round(rect.width * 100) / 100,
          height: Math.round(rect.height * 100) / 100,
          coordinateSpace: 'document-css-pixels' as const,
          viewportWidth: vw,
          viewportHeight: vh,
          deviceScaleFactor: dpr,
        };
      }

      // 1. Focus evaluation: sample focusable elements (excluding hidden inputs)
      const allFocusCandidates = Array.from(
        document.querySelectorAll(
          'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      });
      const focusTotalEligible = allFocusCandidates.length;
      const focusCandidates = allFocusCandidates.slice(0, 200);

      const focusResults = focusCandidates.map((el) => {
        const initialStyle = window.getComputedStyle(el);
        const initialBoxShadow = initialStyle.boxShadow;
        const initialBorderColor = initialStyle.borderColor;
        const initialBorderWidth = initialStyle.borderWidth;
        const initialBorderStyle = initialStyle.borderStyle;
        const initialBg = initialStyle.backgroundColor;
        const initialColor = initialStyle.color;
        const initialTextDec = initialStyle.textDecorationLine;

        let hasVisibleIndicator = false;
        const methods: string[] = [];

        try {
          (el as HTMLElement).focus({ preventScroll: true });
          const focusedStyle = window.getComputedStyle(el);

          const hasOutline =
            focusedStyle.outlineStyle !== 'none' &&
            parseFloat(focusedStyle.outlineWidth || '0') > 0 &&
            focusedStyle.outlineColor !== 'transparent' &&
            focusedStyle.outlineColor !== 'rgba(0, 0, 0, 0)';

          const hasBoxShadow =
            focusedStyle.boxShadow !== 'none' &&
            focusedStyle.boxShadow !== initialBoxShadow;

          const hasBorderChange =
            focusedStyle.borderColor !== initialBorderColor ||
            focusedStyle.borderWidth !== initialBorderWidth ||
            focusedStyle.borderStyle !== initialBorderStyle;

          const hasBackgroundChange = focusedStyle.backgroundColor !== initialBg;
          const hasColorChange = focusedStyle.color !== initialColor;
          const hasTextDecorationChange = focusedStyle.textDecorationLine !== initialTextDec;

          if (hasOutline) {
            hasVisibleIndicator = true;
            methods.push('outline');
          }
          if (hasBoxShadow) {
            hasVisibleIndicator = true;
            methods.push('box-shadow');
          }
          if (hasBorderChange) {
            hasVisibleIndicator = true;
            methods.push('border');
          }
          if (hasBackgroundChange) {
            hasVisibleIndicator = true;
            methods.push('background');
          }
          if (hasColorChange) {
            hasVisibleIndicator = true;
            methods.push('color');
          }
          if (hasTextDecorationChange) {
            hasVisibleIndicator = true;
            methods.push('text-decoration');
          }

          const item = {
            selector: getSelector(el),
            domPath: getDomPath(el),
            tagName: el.tagName.toLowerCase(),
            htmlSnippet: el.outerHTML.slice(0, 300),
            hasVisibleIndicator,
            methods,
            bbox: toDocumentBbox(el),
            styles: {
              outlineWidth: focusedStyle.outlineWidth,
              outlineStyle: focusedStyle.outlineStyle,
              outlineColor: focusedStyle.outlineColor,
              boxShadow: focusedStyle.boxShadow,
              borderColor: focusedStyle.borderColor,
            },
          };
          (el as HTMLElement).blur();
          return item;
        } catch {
          return {
            selector: getSelector(el),
            tagName: el.tagName.toLowerCase(),
            htmlSnippet: el.outerHTML.slice(0, 300),
            hasVisibleIndicator: false,
            methods: [],
          };
        }
      });

      // 2. Contrast evaluation
      const allTextCandidates = Array.from(
        document.querySelectorAll(
          'p, span, h1, h2, h3, h4, h5, h6, a, button, label, li, td, th, [role="button"], [role="link"], div'
        )
      ).filter((el) => {
        const text = (el.textContent || '').trim();
        if (!text) return false;
        if (el.tagName.toLowerCase() === 'div') {
          const hasDirectText = Array.from(el.childNodes).some(
            (n) => n.nodeType === 3 && (n.textContent || '').trim().length > 0
          );
          if (!hasDirectText) return false;
        }
        if (
          el.children.length > 0 &&
          Array.from(el.children).some((c) => /^(p|h[1-6]|div|ul|ol|table)$/i.test(c.tagName))
        ) {
          return false;
        }
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0;
      });
      const contrastTotalEligible = allTextCandidates.length;
      const textCandidates = allTextCandidates.slice(0, 250);

      const contrastResults = textCandidates.map((el) => {
        const style = window.getComputedStyle(el);
        const textColor = style.color;
        const fontSize = style.fontSize;
        const fontWeight = style.fontWeight;

        let current: Element | null = el;
        const bgStack: string[] = [];
        let isUndetermined = false;

        while (current) {
          const cStyle = window.getComputedStyle(current);
          if (cStyle.backgroundImage && cStyle.backgroundImage !== 'none') {
            isUndetermined = true;
            break;
          }
          const bg = cStyle.backgroundColor;
          if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
            bgStack.push(bg);
            const alphaMatch = bg.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)/i);
            const alpha = alphaMatch ? parseFloat(alphaMatch[1]) : 1;
            if (alpha >= 0.999) {
              break;
            }
          }
          if (current === document.documentElement) break;
          current = current.parentElement;
        }

        const resolvedBg = bgStack[0] || 'rgb(255, 255, 255)';

        const pxMatch = fontSize.match(/^([\d.]+)px$/);
        const px = pxMatch ? parseFloat(pxMatch[1]) : 16;
        const isBold = fontWeight === 'bold' || parseInt(fontWeight, 10) >= 700;
        const isLargeText = px >= 24 || (px >= 18.66 && isBold);

        return {
          selector: getSelector(el),
          domPath: getDomPath(el),
          tagName: el.tagName.toLowerCase(),
          htmlSnippet: el.outerHTML.slice(0, 300),
          text: (el.textContent || '').trim().slice(0, 100),
          textColor,
          backgroundColor: resolvedBg,
          bgStack,
          isUndetermined,
          fontSize,
          fontWeight,
          isLargeText,
          bbox: toDocumentBbox(el),
        };
      });

      // 3. Target Size (WCAG 2.5.8) bounding-box measurements
      const targetCandidates = Array.from(
        document.querySelectorAll(
          'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="button"], [role="link"]'
        )
      )
        .filter((el) => {
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden';
        })
        .slice(0, 60);

      const targetRects = targetCandidates.map((el) => ({
        el,
        rect: el.getBoundingClientRect(),
        style: window.getComputedStyle(el),
      }));

      const targetSizeResults = targetRects
        .filter(({ rect }) => rect.width > 0 || rect.height > 0)
        .map(({ el, rect, style }, idx) => {
          const tagName = el.tagName.toLowerCase();
          const isInlineLink =
            tagName === 'a' &&
            style.display === 'inline' &&
            !!el.closest('p, li, dd, dt, blockquote, figcaption, span, td');
          const inputType = (el.getAttribute('type') || '').toLowerCase();
          const isNativeControl =
            tagName === 'input' &&
            (inputType === 'checkbox' || inputType === 'radio') &&
            !el.getAttribute('style')?.includes('width') &&
            !el.getAttribute('style')?.includes('height');

          // 24px spacing circle exemption: distance between centers >= 24px or no overlap of 24px circles
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          let hasSpacingExemption = rect.width < 24 || rect.height < 24;
          if (hasSpacingExemption) {
            for (let j = 0; j < targetRects.length; j++) {
              if (j === idx) continue;
              const other = targetRects[j].rect;
              if (other.width <= 0 && other.height <= 0) continue;
              const ox = other.left + other.width / 2;
              const oy = other.top + other.height / 2;
              const dist = Math.hypot(cx - ox, cy - oy);
              if (dist < 24) {
                hasSpacingExemption = false;
                break;
              }
            }
          } else {
            hasSpacingExemption = false;
          }

          return {
            selector: getSelector(el),
            tagName,
            htmlSnippet: el.outerHTML.slice(0, 300),
            width: Math.round(rect.width * 100) / 100,
            height: Math.round(rect.height * 100) / 100,
            isInlineLink,
            isNativeControl,
            hasSpacingExemption,
          };
        });

      // 4. Focus Not Obscured (WCAG 2.4.11 / 2.4.12) fixed/sticky overlay checks
      const allOverlays = Array.from(document.querySelectorAll('*'))
        .filter((el) => {
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') === 0) {
            return false;
          }
          if (st.position !== 'fixed' && st.position !== 'sticky') return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })
        .slice(0, 20);

      const docStyle = window.getComputedStyle(document.documentElement);
      const bodyStyle = window.getComputedStyle(document.body);
      const hasDocScrollPadding =
        parseFloat(docStyle.scrollPaddingTop || '0') > 0 ||
        parseFloat(docStyle.scrollPaddingBottom || '0') > 0 ||
        parseFloat(bodyStyle.scrollPaddingTop || '0') > 0 ||
        parseFloat(bodyStyle.scrollPaddingBottom || '0') > 0;

      const focusObscurationResults = focusCandidates.slice(0, 25).map((el) => {
        const elRect = el.getBoundingClientRect();
        const elArea = Math.max(1, elRect.width * elRect.height);
        const elStyle = window.getComputedStyle(el);
        const hasElScrollMargin =
          parseFloat(elStyle.scrollMarginTop || '0') > 0 ||
          parseFloat(elStyle.scrollMarginBottom || '0') > 0;

        let maxObscuredArea = 0;
        const obscuringSelectors: string[] = [];

        for (const overlay of allOverlays) {
          if (overlay === el || overlay.contains(el) || el.contains(overlay)) continue;
          const oRect = overlay.getBoundingClientRect();
          const ix = Math.max(0, Math.min(elRect.right, oRect.right) - Math.max(elRect.left, oRect.left));
          const iy = Math.max(0, Math.min(elRect.bottom, oRect.bottom) - Math.max(elRect.top, oRect.top));
          const overlapArea = ix * iy;
          if (overlapArea > 0) {
            obscuringSelectors.push(getSelector(overlay));
            maxObscuredArea = Math.min(elArea, maxObscuredArea + overlapArea);
          }
        }

        const obscuredRatio = Math.round((maxObscuredArea / elArea) * 1000) / 1000;
        return {
          selector: getSelector(el),
          tagName: el.tagName.toLowerCase(),
          htmlSnippet: el.outerHTML.slice(0, 300),
          obscuredRatio,
          obscuringSelectors,
          hasScrollPadding: hasDocScrollPadding || hasElScrollMargin,
        };
      });

      // 5. General element geometry for form controls, images, and links (WCAG 4.1.2, 1.1.1, 2.4.4)
      const geometryEls = Array.from(
        document.querySelectorAll(
          'input:not([type="hidden"]), select, textarea, img, a[href], button, [role="button"], [role="link"]'
        )
      ).slice(0, 300);
      const elementGeometry = geometryEls
        .map((el) => {
          const bbox = toDocumentBbox(el);
          if (!bbox) return null;
          return {
            selector: getSelector(el),
            domPath: getDomPath(el),
            tagName: el.tagName.toLowerCase(),
            bbox,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      return {
        screenshotMetadata: {
          viewportWidth: vw,
          viewportHeight: vh,
          documentWidth: docW,
          documentHeight: docH,
          deviceScaleFactor: dpr,
        },
        elementGeometry,
        focus: focusResults,
        focusTotalEligible,
        contrast: contrastResults,
        contrastTotalEligible,
        targetSizes: targetSizeResults,
        focusObscuration: {
          sampledElements: focusObscurationResults,
          hasStickyOrFixedOverlays: allOverlays.length > 0,
        },
      };
    });

    result.screenshotMetadata = rawData.screenshotMetadata;
    result.elementGeometry = rawData.elementGeometry;

    result.focus = {
      sampledElements: rawData.focus.map((f: any) => ({
        ...f,
        htmlSnippet: redactSensitiveHtmlSnippet(f.htmlSnippet) || f.htmlSnippet,
      })),
      totalEligible: rawData.focusTotalEligible,
      evaluatedCount: rawData.focus.length,
    };

    result.targetSizes = {
      sampledElements: rawData.targetSizes,
    };

    result.focusObscuration = rawData.focusObscuration;

    result.contrast = {
      totalEligible: rawData.contrastTotalEligible,
      evaluatedCount: rawData.contrast.length,
      sampledElements: rawData.contrast.map((c: any) => {
        let contrastRatio: number | null = null;
        let effectiveBgStr = c.backgroundColor;
        let effectiveTextStr = c.textColor;

        if (!c.isUndetermined && c.textColor) {
          // Composite background stack bottom-up starting from opaque white base
          let compositedBg: { r: number; g: number; b: number; a?: number } = { r: 255, g: 255, b: 255, a: 1 };
          const stack: string[] = Array.isArray(c.bgStack) && c.bgStack.length > 0
            ? c.bgStack
            : c.backgroundColor
              ? [c.backgroundColor]
              : [];
          for (let i = stack.length - 1; i >= 0; i--) {
            const parsedLayer = parseColor(stack[i]);
            if (parsedLayer) {
              compositedBg = compositeOver(parsedLayer, compositedBg);
            }
          }
          effectiveBgStr = `rgb(${compositedBg.r}, ${compositedBg.g}, ${compositedBg.b})`;

          const rawTextRgb = parseColor(c.textColor);
          if (rawTextRgb) {
            const compositedText = compositeOver(rawTextRgb, compositedBg);
            effectiveTextStr = `rgb(${compositedText.r}, ${compositedText.g}, ${compositedText.b})`;
            contrastRatio = getContrastRatio(compositedText, compositedBg);
          }
        }

        const item: ComputedContrastEvidence = {
          selector: c.selector,
          domPath: c.domPath,
          tagName: c.tagName,
          htmlSnippet: redactSensitiveHtmlSnippet(c.htmlSnippet) || c.htmlSnippet,
          text: c.text,
          textColor: effectiveTextStr,
          backgroundColor: effectiveBgStr,
          contrastRatio,
          fontSize: c.fontSize,
          fontWeight: c.fontWeight,
          isLargeText: c.isLargeText,
          bbox: c.bbox,
        };
        return item;
      }),
    };
  } catch (error) {
    console.warn('[Capture] Failed to evaluate computed styles in browser:', error);
  }

  return result;
}
