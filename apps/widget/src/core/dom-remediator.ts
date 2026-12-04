/**
 * DomRemediator for Raawi X Widget (Phase 5.4)
 * 
 * Safely applies non-destructive, opt-in DOM accessibility enhancements
 * derived from scanner AssistiveMap data.
 * 
 * Principles:
 * 1. Opt-in only: Never mutates host DOM unless the user explicitly enables remediation.
 * 2. Non-destructive: Never overwrites existing meaningful alt text or accessible names.
 * 3. Preserves decorative semantics: Never overwrites intentional empty alt attributes (alt="").
 * 4. Unambiguous targeting: Rejects ambiguous (multiple matches) or invalid CSS selectors.
 * 5. Ownership-aware restoration: Tracks exact applied changes and restores original state
 *    on disable, reset, or teardown without overwriting host runtime modifications.
 */

import type { AssistiveMap, PagePackageResponse } from './types';
import type { StateManager } from './state';

export interface RemediationRecord {
  element: HTMLElement;
  attribute: 'alt' | 'aria-label';
  originalValue: string | null;
  appliedValue: string;
}

export type RemediationActionStatus = 'applied' | 'skipped' | 'reverted';
export type RemediationSkipReason =
  | 'already_labeled'
  | 'has_authored_alt'
  | 'decorative_image'
  | 'ambiguous_selector'
  | 'element_not_found'
  | 'low_confidence'
  | 'invalid_selector'
  | 'inside_widget';

export interface DetailedRemediationRecord {
  selector: string;
  attribute: 'alt' | 'aria-label';
  status: RemediationActionStatus;
  appliedValue?: string;
  skipReason?: RemediationSkipReason;
  confidence?: any;
}

function isSufficientConfidence(confidence: any): boolean {
  if (confidence === undefined || confidence === null) return true;
  if (typeof confidence === 'number') return confidence >= 0.65;
  if (typeof confidence === 'string') {
    const lower = confidence.toLowerCase();
    return lower === 'high' || lower === 'medium';
  }
  return true;
}

export class DomRemediator {
  private state: StateManager;
  private currentMap: AssistiveMap | null = null;
  private records: RemediationRecord[] = [];
  private detailedRecords: DetailedRemediationRecord[] = [];
  private isActive: boolean = false;

  constructor(state: StateManager) {
    this.state = state;
  }

  public setAssistiveMap(map: AssistiveMap | null): void {
    const wasActive = this.isActive;
    if (wasActive) {
      this.revert();
    }
    this.currentMap = map;
    if (wasActive && this.state.getSettings().remediationEnabled) {
      this.apply();
    }
  }

  public isRemediationActive(): boolean {
    return this.isActive;
  }

  public getAppliedRecords(): readonly RemediationRecord[] {
    return this.records;
  }

  public getDetailedRecords(): readonly DetailedRemediationRecord[] {
    return this.detailedRecords;
  }

  public getAppliedCount(): number {
    return this.records.length;
  }

  public getSkippedCount(): number {
    return this.detailedRecords.filter((r) => r.status === 'skipped').length;
  }

  public getRemediatedImagesCount(): number {
    return this.records.filter((r) => r.attribute === 'alt').length;
  }

  public getRemediatedControlsCount(): number {
    return this.records.filter((r) => r.attribute === 'aria-label').length;
  }

  public getTotalRemediationsCount(): number {
    return this.records.length;
  }

  public getActiveChangesCount(): number {
    return this.records.length;
  }

  /**
   * Counts how many items in the current AssistiveMap can actually be safely
   * remediated on the live DOM (without mutating the DOM).
   */
  public getEligibleCount(): number {
    if (typeof document === 'undefined' || !this.currentMap) {
      return 0;
    }

    const eligibleImages = new Set<Element>();
    const eligibleControls = new Set<Element>();

    if (this.currentMap.imageDescriptions) {
      const items = Array.isArray(this.currentMap.imageDescriptions)
        ? this.currentMap.imageDescriptions
        : Object.values(this.currentMap.imageDescriptions);
      for (const desc of items) {
        const res = this.resolveImageTarget(desc, true);
        if (res.status === 'eligible') {
          eligibleImages.add(res.element);
        }
      }
    }

    if (this.currentMap.labelOverrides) {
      const items = Array.isArray(this.currentMap.labelOverrides)
        ? this.currentMap.labelOverrides
        : Object.values(this.currentMap.labelOverrides);
      for (const override of items) {
        const res = this.resolveControlTarget(override, true);
        if (res.status === 'eligible') {
          eligibleControls.add(res.element);
        }
      }
    }

    if (this.currentMap.forms && Array.isArray(this.currentMap.forms)) {
      for (const formPlan of this.currentMap.forms) {
        if (formPlan.fields && Array.isArray(formPlan.fields)) {
          for (const field of formPlan.fields) {
            const selector = field.selector;
            if (!selector) continue;
            try {
              if (Array.from(eligibleControls).some((el) => el.matches && el.matches(selector))) {
                continue;
              }
            } catch {
              continue;
            }
            const candidate = field.candidateLabel || field.label?.en;
            if (candidate && (field.remediationEligible ?? true)) {
              const res = this.resolveControlTarget(
                {
                  selector,
                  ariaLabel: candidate,
                  confidence: 'high',
                },
                true
              );
              if (res.status === 'eligible') {
                eligibleControls.add(res.element);
              }
            }
          }
        }
      }
    }

    return eligibleImages.size + eligibleControls.size;
  }

  /**
   * Applies validated, safe remediations from the current AssistiveMap
   */
  public apply(): void {
    if (typeof document === 'undefined') return;
    if (this.isActive) {
      this.revert(); // Prevent duplicate applications
    }

    this.isActive = true;
    this.detailedRecords = [];

    if (!this.currentMap) {
      return;
    }

    // 1. Remediate missing image descriptions
    if (this.currentMap.imageDescriptions) {
      const items = Array.isArray(this.currentMap.imageDescriptions)
        ? this.currentMap.imageDescriptions
        : Object.values(this.currentMap.imageDescriptions);
      for (const desc of items) {
        this.remediateImage(desc);
      }
    }

    // 2. Remediate missing control labels
    if (this.currentMap.labelOverrides) {
      const items = Array.isArray(this.currentMap.labelOverrides)
        ? this.currentMap.labelOverrides
        : Object.values(this.currentMap.labelOverrides);
      for (const override of items) {
        this.remediateControlLabel(override);
      }
    }

    // 3. Fallback: Remediate missing form field labels from forms (if not already remediated)
    if (this.currentMap.forms && Array.isArray(this.currentMap.forms)) {
      for (const formPlan of this.currentMap.forms) {
        if (formPlan.fields && Array.isArray(formPlan.fields)) {
          for (const field of formPlan.fields) {
            const selector = field.selector;
            if (!selector) continue;
            // Skip if already remediated in this run
            if (this.records.some((r) => r.element && r.element.matches && r.element.matches(selector))) {
              continue;
            }
            const candidate = field.candidateLabel || field.label?.en;
            if (candidate && (field.remediationEligible ?? true)) {
              this.remediateControlLabel({
                selector,
                ariaLabel: candidate,
                confidence: 'high',
              });
            }
          }
        }
      }
    }
  }

  private resolveImageTarget(
    desc: any,
    includeCurrentlyRemediated = false
  ):
    | { status: 'eligible'; element: Element; value: string }
    | { status: 'skipped'; skipReason: DetailedRemediationRecord['skipReason']; confidence?: string | number }
    | { status: 'ignore' } {
    if (!desc || !desc.selector) {
      return { status: 'ignore' };
    }

    const altText = desc.alt || desc.description;
    if (!altText || typeof altText !== 'string') {
      return { status: 'ignore' };
    }

    // Require high or medium confidence; reject low confidence (< 0.65)
    if (!isSufficientConfidence(desc.confidence)) {
      return {
        status: 'skipped',
        skipReason: 'low_confidence',
        confidence: desc.confidence,
      };
    }

    const cleanAlt = altText.trim();
    if (!cleanAlt) {
      return { status: 'ignore' };
    }

    let elements: NodeListOf<Element>;
    try {
      elements = document.querySelectorAll(desc.selector);
    } catch {
      return { status: 'skipped', skipReason: 'invalid_selector' };
    }

    // SAFETY RULE: Require unambiguous single target.
    if (elements.length === 0) {
      return { status: 'skipped', skipReason: 'element_not_found' };
    }

    if (elements.length > 1) {
      return { status: 'skipped', skipReason: 'ambiguous_selector' };
    }

    const img = elements[0];
    if (!(img instanceof HTMLImageElement || img.tagName.toLowerCase() === 'img')) {
      return { status: 'ignore' };
    }

    // Do NOT remediate elements inside the widget itself
    if (img.closest('raawi-accessibility-widget')) {
      return { status: 'skipped', skipReason: 'inside_widget' };
    }

    // SEMANTIC PRESERVATION:
    // 1. If alt attribute is present and empty (alt=""), it is intentionally decorative. PRESERVE IT!
    // 2. If alt attribute is present and non-empty, the author provided text. PRESERVE IT!
    if (img.hasAttribute('alt')) {
      const remediatedByUs =
        includeCurrentlyRemediated &&
        this.records.some((r) => r.element === img && r.attribute === 'alt');
      if (!remediatedByUs) {
        const currentAlt = img.getAttribute('alt');
        return {
          status: 'skipped',
          skipReason: currentAlt === '' ? 'decorative_image' : 'has_authored_alt',
        };
      }
    }

    return { status: 'eligible', element: img, value: cleanAlt };
  }

  /**
   * Safely adds alt text to an image that genuinely lacks authored alt text
   */
  private remediateImage(desc: any): void {
    const res = this.resolveImageTarget(desc, false);
    if (res.status === 'ignore') {
      return;
    }

    if (res.status === 'skipped') {
      this.detailedRecords.push({
        selector: desc.selector,
        attribute: 'alt',
        status: 'skipped',
        skipReason: res.skipReason,
        ...(res.confidence !== undefined ? { confidence: res.confidence } : {}),
      });
      return;
    }

    const { element: img, value: cleanAlt } = res;

    // Image genuinely has no alt attribute: safe to remediate
    const originalValue = null;
    img.setAttribute('alt', cleanAlt);
    img.setAttribute('data-raawi-remediated-alt', 'true');

    this.records.push({
      element: img as HTMLElement,
      attribute: 'alt',
      originalValue,
      appliedValue: cleanAlt,
    });

    this.detailedRecords.push({
      selector: desc.selector,
      attribute: 'alt',
      status: 'applied',
      appliedValue: cleanAlt,
      confidence: desc.confidence,
    });
  }

  private resolveControlTarget(
    override: any,
    includeCurrentlyRemediated = false
  ):
    | { status: 'eligible'; element: HTMLElement; value: string }
    | { status: 'skipped'; skipReason: DetailedRemediationRecord['skipReason']; confidence?: string | number }
    | { status: 'ignore' } {
    if (!override || !override.selector) {
      return { status: 'ignore' };
    }

    const labelText = override.ariaLabel || override.label || override.newLabel;
    if (!labelText || typeof labelText !== 'string') {
      return { status: 'ignore' };
    }

    // Require high or medium confidence; reject low confidence (< 0.65)
    if (!isSufficientConfidence(override.confidence)) {
      return {
        status: 'skipped',
        skipReason: 'low_confidence',
        confidence: override.confidence,
      };
    }

    const cleanLabel = labelText.trim();
    if (!cleanLabel) {
      return { status: 'ignore' };
    }

    let elements: NodeListOf<Element>;
    try {
      elements = document.querySelectorAll(override.selector);
    } catch {
      return { status: 'skipped', skipReason: 'invalid_selector' };
    }

    // SAFETY RULE: Require unambiguous single target
    if (elements.length === 0) {
      return { status: 'skipped', skipReason: 'element_not_found' };
    }

    if (elements.length > 1) {
      return { status: 'skipped', skipReason: 'ambiguous_selector' };
    }

    const el = elements[0];
    if (!(el instanceof HTMLElement)) {
      return { status: 'ignore' };
    }

    // Do NOT remediate elements inside the widget
    if (el.closest('raawi-accessibility-widget')) {
      return { status: 'skipped', skipReason: 'inside_widget' };
    }

    // ACCESSIBLE NAME VERIFICATION:
    // Only apply if the control genuinely lacks an accessible name
    if (this.hasAuthoredAccessibleName(el)) {
      const remediatedByUs =
        includeCurrentlyRemediated &&
        this.records.some((r) => r.element === el && r.attribute === 'aria-label');
      if (!remediatedByUs) {
        return { status: 'skipped', skipReason: 'already_labeled' };
      }
    }

    return { status: 'eligible', element: el, value: cleanLabel };
  }

  /**
   * Safely adds aria-label to an interactive control that lacks an accessible name
   */
  private remediateControlLabel(override: any): void {
    const res = this.resolveControlTarget(override, false);
    if (res.status === 'ignore') {
      return;
    }

    if (res.status === 'skipped') {
      this.detailedRecords.push({
        selector: override.selector,
        attribute: 'aria-label',
        status: 'skipped',
        skipReason: res.skipReason,
        ...(res.confidence !== undefined ? { confidence: res.confidence } : {}),
      });
      return;
    }

    const { element: el, value: cleanLabel } = res;

    const originalValue = el.hasAttribute('aria-label') ? el.getAttribute('aria-label') : null;
    el.setAttribute('aria-label', cleanLabel);
    el.setAttribute('data-raawi-remediated-label', 'true');

    this.records.push({
      element: el,
      attribute: 'aria-label',
      originalValue,
      appliedValue: cleanLabel,
    });

    this.detailedRecords.push({
      selector: override.selector,
      attribute: 'aria-label',
      status: 'applied',
      appliedValue: cleanLabel,
      confidence: override.confidence,
    });
  }

  /**
   * Checks whether an interactive element already has a meaningful authored accessible name
   */
  public hasAuthoredAccessibleName(el: HTMLElement): boolean {
    // 1. aria-label present and non-empty
    if (el.hasAttribute('aria-label') && el.getAttribute('aria-label')?.trim()) {
      return true;
    }

    // 2. aria-labelledby referencing existing element(s) with text
    if (el.hasAttribute('aria-labelledby')) {
      const ids = el.getAttribute('aria-labelledby')!.split(/\s+/);
      const hasReferencedText = ids.some((id) => {
        const refEl = document.getElementById(id);
        return refEl && refEl.textContent && refEl.textContent.trim().length > 0;
      });
      if (hasReferencedText) return true;
    }

    // 3. Native title attribute present and non-empty
    if (el.hasAttribute('title') && el.getAttribute('title')?.trim()) {
      return true;
    }

    // 4. Buttons and links with visible text content
    const tag = el.tagName.toLowerCase();
    if (tag === 'button' || tag === 'a' || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'link') {
      if (el.textContent && el.textContent.trim().length > 0) {
        return true;
      }
    }

    // 5. Form inputs with associated <label>
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      // Check explicit label[for="id"]
      if (el.id) {
        const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/"/g, '\\"');
        const label = document.querySelector(`label[for="${escapedId}"]`);
        if (label && label.textContent && label.textContent.trim().length > 0) {
          return true;
        }
      }
      // Check enclosing <label>
      const parentLabel = el.closest('label');
      if (parentLabel && parentLabel.textContent && parentLabel.textContent.trim().length > 0) {
        return true;
      }
      // Check placeholder
      if (el.hasAttribute('placeholder') && el.getAttribute('placeholder')?.trim()) {
        return true;
      }
    }

    return false;
  }

  /**
   * Reverts all applied remediations using the ownership-aware restoration policy
   */
  public revert(): void {
    if (this.records.length === 0) {
      this.isActive = false;
      return;
    }

    for (const record of this.records) {
      const { element, attribute, originalValue, appliedValue } = record;

      // Check if element is still connected in DOM
      if (element && element.isConnected) {
        const currentVal = element.getAttribute(attribute);

        // OWNERSHIP CHECK: Only restore if current value matches what we applied
        if (currentVal === appliedValue) {
          if (originalValue !== null) {
            element.setAttribute(attribute, originalValue);
          } else {
            element.removeAttribute(attribute);
          }
        }
        // Always clean up our tracking flags
        element.removeAttribute('data-raawi-remediated-alt');
        element.removeAttribute('data-raawi-remediated-label');
      }
    }

    for (const rec of this.detailedRecords) {
      if (rec.status === 'applied') {
        rec.status = 'reverted';
      }
    }

    this.records = [];
    this.isActive = false;
  }

  /**
   * Alias for revert()
   */
  public revertAll(): void {
    this.revert();
  }

  /**
   * Full teardown on widget destruction or reset
   */
  public destroy(): void {
    this.revert();
    this.currentMap = null;
  }
}
