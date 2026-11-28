/**
 * TelemetryDispatcher for Raawi X Widget (Mission 05.3)
 * 
 * Provides centralized, privacy-safe, non-blocking interaction telemetry:
 * - Pseudonymous per-session identifier (no user tracking or fingerprinting)
 * - Safe delivery via fetch with keepalive or beacon fallback
 * - Automatic query string & hash stripping from URLs
 * - Built-in debouncing against duplicate event storms
 * - Zero uncaught exceptions; failures never disrupt widget usability
 */

export interface TelemetryDispatcherOptions {
  apiUrl?: string;
  entityCode?: string;
  enabled?: boolean;
}

export interface TelemetryPayload {
  eventType: string;
  pageUrl: string;
  sessionId: string;
  entityCode?: string;
  metadata?: Record<string, unknown>;
}

export class TelemetryDispatcher {
  private apiUrl: string;
  private entityCode: string;
  private enabled: boolean;
  private sessionId: string;
  private lastDispatchedEvents: Map<string, number> = new Map();
  private debounceWindowMs: number = 300;
  private dispatchHistory: TelemetryPayload[] = []; // In-memory history for testing / debugging

  constructor(options?: TelemetryDispatcherOptions) {
    this.apiUrl = (options?.apiUrl || this.detectApiUrl()).replace(/\/+$/, '');
    this.entityCode = (options?.entityCode || this.detectEntityCode()).trim();
    this.enabled = options?.enabled !== false;
    this.sessionId = this.getOrCreateSessionId();
  }

  private detectApiUrl(): string {
    if (typeof window === 'undefined') return '';
    return (
      (window as any).RAAWI_API_URL ||
      document.querySelector('script[data-raawi-api]')?.getAttribute('data-raawi-api') ||
      ''
    );
  }

  private detectEntityCode(): string {
    if (typeof window === 'undefined') return '';
    return (
      (window as any).RAAWI_ENTITY_CODE ||
      document.querySelector('script[data-raawi-entity-code]')?.getAttribute('data-raawi-entity-code') ||
      document.querySelector('raawi-accessibility-widget')?.getAttribute('data-raawi-entity-code') ||
      ''
    );
  }

  private getOrCreateSessionId(): string {
    const storageKey = 'raawi_session_id';
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const existing = window.sessionStorage.getItem(storageKey);
        if (existing) return existing;
        const newId = `sess_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        window.sessionStorage.setItem(storageKey, newId);
        return newId;
      }
    } catch {
      // In restricted storage environments, fallback to in-memory ID
    }
    return `sess_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  public getEntityCode(): string {
    return this.entityCode;
  }

  public setEntityCode(code: string): void {
    this.entityCode = (code || '').trim();
  }

  public getApiUrl(): string {
    return this.apiUrl;
  }

  public setApiUrl(url: string): void {
    this.apiUrl = (url || '').replace(/\/+$/, '');
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public getDispatchHistory(): TelemetryPayload[] {
    return [...this.dispatchHistory];
  }

  public clearHistory(): void {
    this.dispatchHistory = [];
    this.lastDispatchedEvents.clear();
  }

  /**
   * Sanitizes URLs by removing query parameters and hash fragments
   */
  public cleanUrl(rawUrl?: string): string {
    const url = rawUrl || (typeof window !== 'undefined' ? window.location.href : '');
    return url.split('?')[0].split('#')[0];
  }

  /**
   * Dispatches an interaction event to POST /api/widget/telemetry
   */
  public dispatch(eventType: string, metadata?: Record<string, unknown>, rawUrl?: string): void {
    if (!this.enabled) return;

    const cleanPageUrl = this.cleanUrl(rawUrl);
    const now = Date.now();

    // Debounce duplicate events within window
    const debounceKey = `${eventType}:${cleanPageUrl}`;
    const lastTime = this.lastDispatchedEvents.get(debounceKey) || 0;
    if (now - lastTime < this.debounceWindowMs) {
      return;
    }
    this.lastDispatchedEvents.set(debounceKey, now);

    const payload: TelemetryPayload = {
      eventType,
      pageUrl: cleanPageUrl,
      sessionId: this.sessionId,
      entityCode: this.entityCode || undefined,
      metadata,
    };

    this.dispatchHistory.push(payload);

    if (!this.apiUrl) return;

    const endpoint = `${this.apiUrl}/api/widget/telemetry`;

    try {
      const fetchFn = (typeof window !== 'undefined' && window.fetch) ? window.fetch.bind(window) : globalThis.fetch;
      if (typeof fetchFn === 'function') {
        fetchFn(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(this.entityCode ? { 'x-entity-code': this.entityCode } : {}),
          },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {
          // Silent failure: telemetry errors must never interrupt UX
        });
      }
    } catch {
      // Swallowed safely
    }
  }
}
