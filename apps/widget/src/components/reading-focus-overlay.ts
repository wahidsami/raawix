/**
 * Reading Focus Visual Indicator & Overlay Component for Raawi X Widget (Mission 05.7)
 * 
 * Provides an isolated, non-destructive visual highlight overlay inside Shadow DOM:
 * - Shows visitors exactly which semantic element Raawi is currently reading or navigating
 * - Zero layout shifts: never modifies host website DOM dimensions, flow, or inline styles
 * - Zero accessibility tree pollution: marked aria-hidden="true" with pointer-events: none
 * - Intelligent position tracking: synchronizes with window scroll, container scroll, and resize
 * - Automatic gentle scrolling: scrolls active segment smoothly into viewport center when needed
 * - High-contrast mode: dual-contrast black/white border visible against any light or dark background
 * - Reduced motion support: disables animations and uses instant scroll when prefers-reduced-motion is active
 */

import type { StateManager } from '../core/state';
import type { WidgetSettings } from '../core/types';

export class ReadingFocusOverlay {
  private state: StateManager;
  private shadow: ShadowRoot;

  private overlayElement: HTMLElement | null = null;
  private focusBoxElement: HTMLElement | null = null;
  private badgeElement: HTMLElement | null = null;

  private activeTarget: HTMLElement | null = null;
  private isDestroyed: boolean = false;
  private rafId: number | null = null;
  private resizeObserver: any = null;
  private unsubscribeState: (() => void) | null = null;

  private boundOnScrollOrResize: () => void;

  constructor(state: StateManager, shadow: ShadowRoot) {
    this.state = state;
    this.shadow = shadow;

    this.boundOnScrollOrResize = this.handleScrollOrResize.bind(this);

    this.mount();
    this.attachListeners();

    this.unsubscribeState = this.state.subscribe(() => {
      this.syncSettings(this.state.getSettings());
    });
  }

  /**
   * Mounts the overlay container and focus box inside the widget Shadow Root.
   */
  private mount(): void {
    if (this.overlayElement) return;

    this.overlayElement = document.createElement('div');
    this.overlayElement.className = 'raawi-reading-focus-overlay';
    this.overlayElement.id = 'raawi-reading-focus-overlay';
    this.overlayElement.setAttribute('aria-hidden', 'true');

    this.focusBoxElement = document.createElement('div');
    this.focusBoxElement.className = 'raawi-reading-focus-box';
    this.focusBoxElement.id = 'raawi-reading-focus-box';
    this.focusBoxElement.setAttribute('aria-hidden', 'true');

    this.badgeElement = document.createElement('span');
    this.badgeElement.className = 'raawi-reading-focus-badge';
    this.badgeElement.setAttribute('aria-hidden', 'true');
    this.badgeElement.innerHTML = `
      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/>
      </svg>
      <span>Raawi</span>
    `;

    this.focusBoxElement.appendChild(this.badgeElement);
    this.overlayElement.appendChild(this.focusBoxElement);
    this.shadow.appendChild(this.overlayElement);

    this.syncSettings(this.state.getSettings());
  }

  /**
   * Attaches window and container scroll/resize listeners for position synchronization.
   */
  private attachListeners(): void {
    if (typeof window === 'undefined') return;

    window.addEventListener('scroll', this.boundOnScrollOrResize, { passive: true, capture: true });
    window.addEventListener('resize', this.boundOnScrollOrResize, { passive: true });

    if (typeof (window as any).ResizeObserver !== 'undefined') {
      try {
        this.resizeObserver = new (window as any).ResizeObserver(() => {
          this.updatePosition();
        });
      } catch {
        this.resizeObserver = null;
      }
    }
  }

  /**
   * Synchronizes overlay presentation with current widget settings.
   */
  public syncSettings(settings: WidgetSettings): void {
    if (this.isDestroyed || !this.focusBoxElement) return;

    if (settings.readingFocusHighContrast) {
      this.focusBoxElement.classList.add('high-contrast');
    } else {
      this.focusBoxElement.classList.remove('high-contrast');
    }

    if (!settings.readingFocusEnabled) {
      this.hide();
    } else if (this.activeTarget) {
      this.updatePosition();
    }
  }

  /**
   * Sets the active semantic reading target and shows the highlight.
   */
  public highlight(el: HTMLElement | null): void {
    if (this.isDestroyed) return;

    const settings = this.state.getSettings();
    if (!settings.readingFocusEnabled) {
      this.activeTarget = null;
      this.hide();
      return;
    }

    if (!el || !el.isConnected) {
      this.clear();
      return;
    }

    // Disconnect previous observer
    if (this.resizeObserver && this.activeTarget) {
      try {
        this.resizeObserver.unobserve(this.activeTarget);
      } catch {}
    }

    this.activeTarget = el;

    // Observe new target for dynamic resizes
    if (this.resizeObserver && this.activeTarget) {
      try {
        this.resizeObserver.observe(this.activeTarget);
      } catch {}
    }

    // Scroll into view if automatic scrolling is enabled
    if (settings.readingAutoScrollEnabled !== false) {
      this.scrollTargetIntoView(el);
    }

    // Position overlay box
    this.updatePosition();
  }

  /**
   * Clears and hides the active highlight without destroying the component.
   */
  public clear(): void {
    if (this.resizeObserver && this.activeTarget) {
      try {
        this.resizeObserver.unobserve(this.activeTarget);
      } catch {}
    }
    this.activeTarget = null;
    this.hide();
  }

  /**
   * Shows the overlay container.
   */
  private show(): void {
    if (this.overlayElement) {
      this.overlayElement.classList.add('active');
    }
  }

  /**
   * Hides the overlay container.
   */
  private hide(): void {
    if (this.overlayElement) {
      this.overlayElement.classList.remove('active');
    }
  }

  /**
   * Computes and applies exact viewport coordinates to the focus box.
   */
  public updatePosition(): void {
    if (this.isDestroyed || !this.activeTarget || !this.focusBoxElement) return;

    const el = this.activeTarget;
    if (!el.isConnected) {
      this.hide();
      return;
    }

    // Check if element is hidden from display
    const style = typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(el)
      : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) {
      this.hide();
      return;
    }

    const rect = el.getBoundingClientRect();
    const padding = 4;
    const top = rect.top - padding;
    const left = rect.left - padding;
    const width = Math.max(10, rect.width + padding * 2);
    const height = Math.max(10, rect.height + padding * 2);

    this.focusBoxElement.style.top = `${Math.round(top)}px`;
    this.focusBoxElement.style.left = `${Math.round(left)}px`;
    this.focusBoxElement.style.width = `${Math.round(width)}px`;
    this.focusBoxElement.style.height = `${Math.round(height)}px`;

    this.show();
  }

  /**
   * Gently scrolls target into view if outside comfortable viewing range.
   */
  public scrollTargetIntoView(el: HTMLElement): void {
    if (!el || typeof el.getBoundingClientRect !== 'function') return;

    try {
      const rect = el.getBoundingClientRect();
      const vh =
        typeof window !== 'undefined'
          ? window.innerHeight || document.documentElement.clientHeight || 800
          : 800;
      const margin = 80;

      // If already comfortably visible, avoid unnecessary scrolling
      if (rect.top >= margin && rect.bottom <= vh - margin) {
        return;
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const behavior = prefersReducedMotion ? 'auto' : 'smooth';

      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior, block: 'center', inline: 'nearest' });
      }
    } catch {
      try {
        el.scrollIntoView();
      } catch {
        // Safe ignore
      }
    }
  }

  /**
   * Handles throttled scroll and resize events via requestAnimationFrame.
   */
  private handleScrollOrResize(): void {
    if (!this.activeTarget || this.isDestroyed) return;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
    }

    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.updatePosition();
    });
  }

  public getActiveTarget(): HTMLElement | null {
    return this.activeTarget;
  }

  public isVisible(): boolean {
    return Boolean(this.overlayElement && this.overlayElement.classList.contains('active'));
  }

  /**
   * Completely tears down listeners, observers, and DOM elements.
   */
  public destroy(): void {
    this.isDestroyed = true;

    if (this.unsubscribeState) {
      this.unsubscribeState();
      this.unsubscribeState = null;
    }

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.resizeObserver) {
      try {
        this.resizeObserver.disconnect();
      } catch {}
      this.resizeObserver = null;
    }

    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', this.boundOnScrollOrResize, { capture: true });
      window.removeEventListener('resize', this.boundOnScrollOrResize);
    }

    if (this.overlayElement && this.overlayElement.parentNode) {
      this.overlayElement.parentNode.removeChild(this.overlayElement);
    }

    this.activeTarget = null;
    this.overlayElement = null;
    this.focusBoxElement = null;
    this.badgeElement = null;
  }
}
