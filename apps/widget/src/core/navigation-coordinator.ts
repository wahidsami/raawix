/**
 * Navigation Coordinator for Raawi X Widget (Mission 03)
 * 
 * Manages three distinct, decoupled cursors:
 * 1. Raawi Reading Cursor: tracks the segment currently being read aloud
 * 2. Raawi Navigation Cursor: tracks the semantic node selected through Raawi navigation
 * 3. Browser Keyboard Focus: tracks the actual DOM element receiving hardware focus (document.activeElement)
 * 
 * Never conflates the three cursors into one. Focus transitions are verified before reporting success.
 */

import type { SemanticNode, SemanticPageModel, SemanticReadingSegment } from './semantic-page-model';

export interface CursorState {
  readingSegment: SemanticReadingSegment | null;
  readingIndex: number;
  navigationNode: SemanticNode | null;
  navigationIndex: number;
  navigationCategory: 'all' | 'heading' | 'landmark' | 'link' | 'button' | 'form' | 'table' | 'card';
  browserFocusElement: HTMLElement | null;
}

export class NavigationCoordinator {
  private model: SemanticPageModel;
  private readingIndex: number = -1;
  private navigationIndex: number = -1;
  private navigationCategory: 'all' | 'heading' | 'landmark' | 'link' | 'button' | 'form' | 'table' | 'card' = 'all';

  constructor(model: SemanticPageModel) {
    this.model = model;
  }

  public updateModel(newModel: SemanticPageModel): void {
    // Attempt to preserve reading position by segment ID
    const currentReadingSeg = this.getReadingSegment();
    this.model = newModel;

    if (currentReadingSeg) {
      const newIdx = this.model.readingSegments.findIndex((s) => s.id === currentReadingSeg.id);
      this.readingIndex = newIdx >= 0 ? newIdx : Math.min(this.readingIndex, this.model.readingSegments.length - 1);
    } else {
      this.readingIndex = -1;
    }

    if (this.navigationIndex >= this.model.nodes.length) {
      this.navigationIndex = Math.max(-1, this.model.nodes.length - 1);
    }
  }

  public getModel(): SemanticPageModel {
    return this.model;
  }

  // =========================================================================
  // 1. Raawi Reading Cursor
  // =========================================================================

  public getReadingIndex(): number {
    return this.readingIndex;
  }

  public getReadingCursor(): number {
    return this.readingIndex;
  }

  public advanceReadingCursor(): SemanticReadingSegment | null {
    return this.nextReadingSegment();
  }

  public getReadingSegment(): SemanticReadingSegment | null {
    if (this.readingIndex >= 0 && this.readingIndex < this.model.readingSegments.length) {
      return this.model.readingSegments[this.readingIndex];
    }
    return null;
  }

  public setReadingIndex(index: number): SemanticReadingSegment | null {
    if (index >= 0 && index < this.model.readingSegments.length) {
      this.readingIndex = index;
      return this.model.readingSegments[index];
    }
    this.readingIndex = -1;
    return null;
  }

  public nextReadingSegment(): SemanticReadingSegment | null {
    if (this.model.readingSegments.length === 0) return null;
    if (this.readingIndex + 1 < this.model.readingSegments.length) {
      this.readingIndex++;
      return this.model.readingSegments[this.readingIndex];
    }
    return null;
  }

  public previousReadingSegment(): SemanticReadingSegment | null {
    if (this.model.readingSegments.length === 0) return null;
    if (this.readingIndex > 0) {
      this.readingIndex--;
      return this.model.readingSegments[this.readingIndex];
    }
    return null;
  }

  public resetReadingCursor(): void {
    this.readingIndex = -1;
  }

  // =========================================================================
  // 2. Raawi Navigation Cursor
  // =========================================================================

  public getNavigationNode(): SemanticNode | null {
    const list = this.getNodesForCategory(this.navigationCategory);
    if (this.navigationIndex >= 0 && this.navigationIndex < list.length) {
      return list[this.navigationIndex];
    }
    return null;
  }

  public getNavigationIndex(): number {
    return this.navigationIndex;
  }

  public getNavigationCursor(): number | null {
    return this.navigationIndex >= 0 ? this.navigationIndex : null;
  }

  private getNodesForCategory(category: 'all' | 'heading' | 'landmark' | 'link' | 'button' | 'form' | 'table' | 'card'): SemanticNode[] {
    switch (category) {
      case 'heading':
        return this.model.headings;
      case 'landmark':
        return this.model.landmarks;
      case 'link':
        return this.model.links;
      case 'button':
        return this.model.buttons;
      case 'form':
        return this.model.formControls;
      case 'table':
        return this.model.tables;
      case 'card':
        return this.model.cards || [];
      case 'all':
      default:
        return this.model.nodes;
    }
  }

  public nextIn(category: 'heading' | 'landmark' | 'link' | 'button' | 'form' | 'table' | 'card'): {
    node: SemanticNode | null;
    isLast: boolean;
    total: number;
    index: number;
  } {
    const list = this.getNodesForCategory(category);
    if (list.length === 0) {
      return { node: null, isLast: true, total: 0, index: -1 };
    }

    if (this.navigationCategory !== category) {
      this.navigationCategory = category;
      this.navigationIndex = 0;
      return { node: list[0], isLast: list.length === 1, total: list.length, index: 0 };
    }

    if (this.navigationIndex + 1 < list.length) {
      this.navigationIndex++;
      const node = list[this.navigationIndex];
      return {
        node,
        isLast: this.navigationIndex === list.length - 1,
        total: list.length,
        index: this.navigationIndex,
      };
    }

    // Already at last
    return {
      node: list[this.navigationIndex],
      isLast: true,
      total: list.length,
      index: this.navigationIndex,
    };
  }

  public prevIn(category: 'heading' | 'landmark' | 'link' | 'button' | 'form' | 'table' | 'card'): {
    node: SemanticNode | null;
    isFirst: boolean;
    total: number;
    index: number;
  } {
    const list = this.getNodesForCategory(category);
    if (list.length === 0) {
      return { node: null, isFirst: true, total: 0, index: -1 };
    }

    if (this.navigationCategory !== category) {
      this.navigationCategory = category;
      this.navigationIndex = list.length - 1;
      return { node: list[this.navigationIndex], isFirst: list.length === 1, total: list.length, index: this.navigationIndex };
    }

    if (this.navigationIndex > 0) {
      this.navigationIndex--;
      const node = list[this.navigationIndex];
      return {
        node,
        isFirst: this.navigationIndex === 0,
        total: list.length,
        index: this.navigationIndex,
      };
    }

    // Already at first
    return {
      node: list[0],
      isFirst: true,
      total: list.length,
      index: 0,
    };
  }

  // =========================================================================
  // Semantic Browse Segment Navigation (Mission 04.2-D)
  // =========================================================================

  public nextHeadingSegment(): SemanticReadingSegment | null {
    if (this.model.readingSegments.length === 0) return null;
    for (let i = this.readingIndex + 1; i < this.model.readingSegments.length; i++) {
      if (this.model.readingSegments[i].role === 'heading') {
        this.readingIndex = i;
        return this.model.readingSegments[i];
      }
    }
    return null;
  }

  public previousHeadingSegment(): SemanticReadingSegment | null {
    if (this.model.readingSegments.length === 0) return null;
    const start = this.readingIndex >= 0 ? this.readingIndex - 1 : this.model.readingSegments.length - 1;
    for (let i = start; i >= 0; i--) {
      if (this.model.readingSegments[i].role === 'heading') {
        this.readingIndex = i;
        return this.model.readingSegments[i];
      }
    }
    return null;
  }

  public nextLinkSegment(): SemanticReadingSegment | null {
    if (this.model.readingSegments.length === 0) return null;
    for (let i = this.readingIndex + 1; i < this.model.readingSegments.length; i++) {
      if (this.model.readingSegments[i].role === 'link') {
        this.readingIndex = i;
        return this.model.readingSegments[i];
      }
    }
    return null;
  }

  public previousLinkSegment(): SemanticReadingSegment | null {
    if (this.model.readingSegments.length === 0) return null;
    const start = this.readingIndex >= 0 ? this.readingIndex - 1 : this.model.readingSegments.length - 1;
    for (let i = start; i >= 0; i--) {
      if (this.model.readingSegments[i].role === 'link') {
        this.readingIndex = i;
        return this.model.readingSegments[i];
      }
    }
    return null;
  }

  public nextLandmarkSegment(): SemanticReadingSegment | null {
    if (this.model.readingSegments.length === 0) return null;
    for (let i = this.readingIndex + 1; i < this.model.readingSegments.length; i++) {
      if (this.model.readingSegments[i].role === 'landmark') {
        this.readingIndex = i;
        return this.model.readingSegments[i];
      }
    }
    return null;
  }

  public getCurrentCard(): SemanticReadingSegment | null {
    if (this.readingIndex >= 0 && this.readingIndex < this.model.readingSegments.length) {
      const seg = this.model.readingSegments[this.readingIndex];
      if (seg.role === 'card') return seg;
    }
    // Also check if current segment's node has card role
    const navNode = this.getNavigationNode();
    if (navNode && navNode.role === 'card') {
      const seg = this.model.readingSegments.find((s) => s.nodeId === navNode.id);
      if (seg) return seg;
    }
    return null;
  }

  public getAllSegments(): SemanticReadingSegment[] {
    return this.model.readingSegments;
  }

  public navigateToSegment(index: number): SemanticReadingSegment | null {
    return this.setReadingIndex(index);
  }

  // =========================================================================
  // 3. Browser Keyboard Focus Management
  // =========================================================================

  public getBrowserFocus(): HTMLElement | null {
    if (typeof document !== 'undefined' && document.activeElement) {
      return document.activeElement as HTMLElement;
    }
    return null;
  }

  /**
   * Safely transfers keyboard focus to a target element and verifies that focus succeeded.
   */
  public transferFocus(element: HTMLElement | null): { success: boolean; element: HTMLElement | null } {
    if (!element || typeof document === 'undefined') {
      return { success: false, element: null };
    }

    if (!element.isConnected) {
      return { success: false, element: null };
    }

    const naturallyFocusable =
      element.hasAttribute('tabindex') ||
      ['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(element.tagName.toUpperCase());

    if (!naturallyFocusable && !element.hasAttribute('data-raawi-temp-focus')) {
      element.setAttribute('tabindex', '-1');
      element.setAttribute('data-raawi-temp-focus', 'true');

      const onBlur = () => {
        if (element.getAttribute('data-raawi-temp-focus') === 'true') {
          element.removeAttribute('data-raawi-temp-focus');
          element.removeAttribute('tabindex');
        }
        element.removeEventListener('blur', onBlur);
      };
      element.addEventListener('blur', onBlur, { once: true });
    }

    try {
      element.focus({ preventScroll: true });
    } catch {
      element.focus();
    }

    // Scroll into center smoothly
    if (typeof element.scrollIntoView === 'function') {
      try {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {
        element.scrollIntoView();
      }
    }

    // Verify whether document.activeElement truly became target
    const verified = document.activeElement === element;

    return { success: verified, element: verified ? element : null };
  }

  public getFullState(): CursorState {
    return {
      readingSegment: this.getReadingSegment(),
      readingIndex: this.readingIndex,
      navigationNode: this.getNavigationNode(),
      navigationIndex: this.navigationIndex,
      navigationCategory: this.navigationCategory,
      browserFocusElement: this.getBrowserFocus(),
    };
  }
}
