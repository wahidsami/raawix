/**
 * Canonical Reference Validation & Safe Action Dispatcher
 * Mission 05: Conversational Website Intelligence & Semantic Navigation
 *
 * Enforces strict preflight validation on live DOM elements and an allowlisted
 * action execution boundary. Strictly forbids form submissions, checkout clicks,
 * or arbitrary JavaScript execution.
 */

import type { SemanticNode, SemanticPageModel } from './semantic-page-model';
import type { NavigationCoordinator } from './navigation-coordinator';
import type { SpeechReader } from './speech-reader';
import type { ReaderModeManager } from './reader-mode';

export type SafeActionType =
  | 'NAVIGATE_TARGET'
  | 'SCROLL_TARGET'
  | 'MOVE_CURSOR'
  | 'FOCUS_TARGET'
  | 'READ_TARGET'
  | 'EXPLAIN'
  | 'SUMMARIZE'
  | 'REPEAT'
  | 'NONE';

export interface ActionPreflightResult {
  valid: boolean;
  reason?: string;
  element?: HTMLElement;
}

export interface SafeActionResult {
  success: boolean;
  action: SafeActionType;
  message: string;
  targetTitle?: string;
}

/**
 * Validates whether a target element is canonical, attached, and safe to interact with.
 */
export function validateCanonicalTarget(
  target: HTMLElement | null | undefined,
  documentRef: Document = document
): ActionPreflightResult {
  if (!target) {
    return { valid: false, reason: 'Target element is null or undefined' };
  }

  // 1. Target must belong to the active document and be connected to the DOM
  if (!documentRef.contains(target) || target.isConnected === false) {
    return { valid: false, reason: 'Target element is detached or belongs to an obsolete document' };
  }

  // 2. Target must not be inside hidden/ignored containers (scripts, styles, template)
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'script' || tagName === 'style' || tagName === 'noscript' || tagName === 'template') {
    return { valid: false, reason: `Target tag <${tagName}> is not a navigable content element` };
  }

  // 3. Check computed style visibility
  if (typeof window !== 'undefined' && window.getComputedStyle) {
    try {
      const style = window.getComputedStyle(target);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return { valid: false, reason: 'Target element is visually hidden (display:none or visibility:hidden)' };
      }
    } catch {
      // Continue if computed style is not mockable
    }
  }

  return { valid: true, element: target };
}

export class SafeActionDispatcher {
  private coordinator?: NavigationCoordinator;
  private speechReader?: SpeechReader;
  private readerModeManager?: ReaderModeManager;

  constructor(options?: {
    coordinator?: NavigationCoordinator;
    speechReader?: SpeechReader;
    readerModeManager?: ReaderModeManager;
  }) {
    this.coordinator = options?.coordinator;
    this.speechReader = options?.speechReader;
    this.readerModeManager = options?.readerModeManager;
  }

  public setDependencies(deps: {
    coordinator?: NavigationCoordinator;
    speechReader?: SpeechReader;
    readerModeManager?: ReaderModeManager;
  }): void {
    if (deps.coordinator) this.coordinator = deps.coordinator;
    if (deps.speechReader) this.speechReader = deps.speechReader;
    if (deps.readerModeManager) this.readerModeManager = deps.readerModeManager;
  }

  /**
   * Executes a strictly allowlisted safe navigation action.
   */
  public executeSafeAction(
    action: SafeActionType,
    targetNode?: SemanticNode | null,
    options?: {
      spokenAnnouncement?: string;
      locale?: 'ar' | 'en';
      documentRef?: Document;
    }
  ): SafeActionResult {
    const isAr = options?.locale === 'ar';

    // Disallow unsupported / high-risk operations
    if (action === 'NONE') {
      return { success: true, action: 'NONE', message: 'No action required' };
    }

    if (action === 'REPEAT') {
      if (this.speechReader) {
        this.speechReader.repeatCurrent();
        return { success: true, action: 'REPEAT', message: isAr ? 'تمت إعادة القراءة.' : 'Announcement repeated.' };
      }
      return { success: false, action: 'REPEAT', message: 'Speech reader not available' };
    }

    if (!targetNode || !targetNode.element) {
      return {
        success: false,
        action,
        message: isAr ? 'العنصر المستهدف غير موجود أو غير صالح.' : 'Target element is missing or invalid.',
      };
    }

    const preflight = validateCanonicalTarget(targetNode.element, options?.documentRef || document);
    if (!preflight.valid || !preflight.element) {
      return {
        success: false,
        action,
        message: isAr
          ? `تعذر الانتقال: ${preflight.reason || 'العنصر غير متاح'}`
          : `Navigation blocked: ${preflight.reason || 'Element is not available'}`,
      };
    }

    const element = preflight.element;

    // Safety barrier: Never click form submit or external checkout buttons
    const isSubmitOrCheckout =
      (element as any).type === 'submit' ||
      element.getAttribute('type') === 'submit' ||
      element.tagName.toLowerCase() === 'form';

    if (isSubmitOrCheckout && (action === 'NAVIGATE_TARGET' || action === 'FOCUS_TARGET')) {
      // Safely scroll to the form/button, but NEVER submit or click
      this.safelyScrollIntoView(element);
      this.safelySetFocus(element);

      if (options?.spokenAnnouncement && this.speechReader) {
        this.speechReader.speak(options.spokenAnnouncement);
      }

      return {
        success: true,
        action,
        targetTitle: targetNode.name || targetNode.title,
        message: isAr ? 'تم التمرير إلى النموذج دون إرساله.' : 'Navigated to form without submitting.',
      };
    }

    // Execute safe operations
    switch (action) {
      case 'NAVIGATE_TARGET':
      case 'MOVE_CURSOR':
      case 'SCROLL_TARGET': {
        this.safelyScrollIntoView(element);
        this.safelySetFocus(element);

        // Sync NavigationCoordinator if segment exists
        if (this.coordinator && targetNode.id) {
          const segments = this.coordinator.getAllSegments();
          const targetIndex = segments.findIndex(
            (seg) => seg.id === targetNode.id || (seg.node && seg.node.id === targetNode.id)
          );
          if (targetIndex >= 0) {
            this.coordinator.navigateToSegment(targetIndex);
          }
        }

        if (options?.spokenAnnouncement && this.speechReader) {
          this.speechReader.speak(options.spokenAnnouncement);
        }

        return {
          success: true,
          action,
          targetTitle: targetNode.name || targetNode.title,
          message: isAr ? `تم الانتقال إلى: ${targetNode.name || 'العنصر'}` : `Navigated to: ${targetNode.name || 'Element'}`,
        };
      }

      case 'FOCUS_TARGET': {
        this.safelySetFocus(element);
        return {
          success: true,
          action: 'FOCUS_TARGET',
          targetTitle: targetNode.name || targetNode.title,
          message: isAr ? 'تم نقل التركيز.' : 'Focus set.',
        };
      }

      case 'READ_TARGET':
      case 'EXPLAIN':
      case 'SUMMARIZE': {
        this.safelyScrollIntoView(element);
        if (options?.spokenAnnouncement && this.speechReader) {
          this.speechReader.speak(options.spokenAnnouncement);
        }
        return {
          success: true,
          action,
          targetTitle: targetNode.name || targetNode.title,
          message: options?.spokenAnnouncement || (isAr ? 'تمت القراءة.' : 'Read out.'),
        };
      }

      default:
        return {
          success: false,
          action,
          message: `Operation '${action}' is not allowlisted for safe execution`,
        };
    }
  }

  private safelyScrollIntoView(element: HTMLElement): void {
    try {
      if (typeof element.scrollIntoView === 'function') {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch {
      // Ignored in headless test environments
    }
  }

  private safelySetFocus(element: HTMLElement): void {
    try {
      const isNaturallyFocusable =
        ['a', 'button', 'input', 'select', 'textarea'].includes(element.tagName.toLowerCase()) ||
        element.hasAttribute('tabindex');

      if (!isNaturallyFocusable) {
        element.setAttribute('tabindex', '-1');
      }
      element.focus({ preventScroll: true });
    } catch {
      // Ignored in environments where focus is not available
    }
  }
}
