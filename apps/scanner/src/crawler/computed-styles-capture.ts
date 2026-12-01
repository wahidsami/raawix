import type { Page } from 'playwright';
import type { ComputedStyleData, ComputedContrastEvidence } from '@raawi-x/core';
import { parseColor, getContrastRatio } from '@raawi-x/rules';

export async function captureComputedStyles(page: Page): Promise<ComputedStyleData> {
  const result: ComputedStyleData = {
    focus: { sampledElements: [] },
    contrast: { sampledElements: [] },
    targetSizes: { sampledElements: [] },
    focusObscuration: { sampledElements: [], hasStickyOrFixedOverlays: false },
  };

  try {
    const rawData = await page.evaluate(() => {
      function getSelector(el: Element): string {
        if (el.id) return `#${el.id}`;
        let path = el.tagName.toLowerCase();
        if (el.className && typeof el.className === 'string') {
          const classes = el.className.trim().split(/\s+/).filter(Boolean);
          if (classes.length > 0) {
            path += `.${classes.slice(0, 2).join('.')}`;
          }
        }
        return path;
      }

      // 1. Focus evaluation: sample focusable elements (excluding hidden inputs)
      const focusCandidates = Array.from(
        document.querySelectorAll(
          'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      )
        .filter((el) => {
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden';
        })
        .slice(0, 30);

      const focusResults = focusCandidates.map((el) => {
        const initialStyle = window.getComputedStyle(el);
        const initialOutline = initialStyle.outlineStyle;
        const initialOutlineWidth = initialStyle.outlineWidth;
        const initialOutlineColor = initialStyle.outlineColor;
        const initialBoxShadow = initialStyle.boxShadow;
        const initialBorderColor = initialStyle.borderColor;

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
            focusedStyle.borderColor !== initialBorderColor;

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

          const item = {
            selector: getSelector(el),
            tagName: el.tagName.toLowerCase(),
            htmlSnippet: el.outerHTML.slice(0, 300),
            hasVisibleIndicator,
            methods,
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
      const textCandidates = Array.from(
        document.querySelectorAll(
          'p, span, h1, h2, h3, h4, h5, h6, a, button, label, li, td, th'
        )
      )
        .filter((el) => {
          const text = (el.textContent || '').trim();
          if (!text) return false;
          if (
            el.children.length > 0 &&
            Array.from(el.children).some((c) => /^(p|h[1-6]|div|ul|ol|table)$/i.test(c.tagName))
          ) {
            return false;
          }
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0;
        })
        .slice(0, 50);

      const contrastResults = textCandidates.map((el) => {
        const style = window.getComputedStyle(el);
        const textColor = style.color;
        const fontSize = style.fontSize;
        const fontWeight = style.fontWeight;

        let current: Element | null = el;
        let resolvedBg = '';
        let isUndetermined = false;

        while (current && current !== document.documentElement) {
          const cStyle = window.getComputedStyle(current);
          const bg = cStyle.backgroundColor;
          if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
            resolvedBg = bg;
            break;
          }
          if (cStyle.backgroundImage && cStyle.backgroundImage !== 'none') {
            isUndetermined = true;
            break;
          }
          current = current.parentElement;
        }

        if (!resolvedBg && !isUndetermined) {
          resolvedBg = 'rgb(255, 255, 255)';
        }

        const pxMatch = fontSize.match(/^([\d.]+)px$/);
        const px = pxMatch ? parseFloat(pxMatch[1]) : 16;
        const isBold = fontWeight === 'bold' || parseInt(fontWeight, 10) >= 700;
        const isLargeText = px >= 24 || (px >= 18.66 && isBold);

        return {
          selector: getSelector(el),
          tagName: el.tagName.toLowerCase(),
          htmlSnippet: el.outerHTML.slice(0, 300),
          text: (el.textContent || '').trim().slice(0, 100),
          textColor,
          backgroundColor: resolvedBg || 'transparent',
          isUndetermined,
          fontSize,
          fontWeight,
          isLargeText,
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

      return {
        focus: focusResults,
        contrast: contrastResults,
        targetSizes: targetSizeResults,
        focusObscuration: {
          sampledElements: focusObscurationResults,
          hasStickyOrFixedOverlays: allOverlays.length > 0,
        },
      };
    });

    result.focus = {
      sampledElements: rawData.focus,
    };

    result.targetSizes = {
      sampledElements: rawData.targetSizes,
    };

    result.focusObscuration = rawData.focusObscuration;

    result.contrast = {
      sampledElements: rawData.contrast.map((c: any) => {
        let contrastRatio: number | null = null;
        if (!c.isUndetermined && c.textColor && c.backgroundColor) {
          const textRgb = parseColor(c.textColor);
          const bgRgb = parseColor(c.backgroundColor);
          if (textRgb && bgRgb) {
            contrastRatio = getContrastRatio(textRgb, bgRgb);
          }
        }

        const item: ComputedContrastEvidence = {
          selector: c.selector,
          tagName: c.tagName,
          htmlSnippet: c.htmlSnippet,
          text: c.text,
          textColor: c.textColor,
          backgroundColor: c.backgroundColor,
          contrastRatio,
          fontSize: c.fontSize,
          fontWeight: c.fontWeight,
          isLargeText: c.isLargeText,
        };
        return item;
      }),
    };
  } catch (error) {
    console.warn('[Capture] Failed to evaluate computed styles in browser:', error);
  }

  return result;
}
