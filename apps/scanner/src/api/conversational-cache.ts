/**
 * Conversational Response Cache & In-Flight Coalescing Engine (Mission 05.1)
 * 
 * Provides commercial cost optimization:
 * - Content-fingerprinted, tenant-isolated response caching
 * - In-flight deduplication (coalesces simultaneous identical requests to a single provider call)
 * - Safe TTL and memory eviction
 * - Strict tenant isolation (keys are partitioned by tenantId; zero cross-tenant leakage)
 */

import crypto from 'node:crypto';
import type { ConversationalResponse } from './conversational-service.js';

export interface CacheEntry {
  response: ConversationalResponse;
  inputTokens: number;
  outputTokens: number;
  cachedAtMs: number;
  ttlMs: number;
}

export interface CacheKeyParams {
  tenantId: string;
  pageUrl?: string;
  contentFingerprint?: string;
  locale: 'ar' | 'en';
  model: string;
  query: string;
  activeTarget?: string;
  targetRole?: string;
  targetName?: string;
  recentIntent?: string;
}

export class ConversationalCache {
  private cache: Map<string, CacheEntry> = new Map();
  private inFlightPromises: Map<string, Promise<ConversationalResponse>> = new Map();
  private nowFn: () => number = () => Date.now();
  private maxEntries: number = 1000;
  private defaultTtlMs: number = 3600 * 1000; // 1 hour default TTL

  constructor(options?: { maxEntries?: number; defaultTtlMs?: number }) {
    if (options?.maxEntries) this.maxEntries = options.maxEntries;
    if (options?.defaultTtlMs) this.defaultTtlMs = options.defaultTtlMs;
  }

  public setCustomClock(nowFn?: () => number): void {
    this.nowFn = nowFn || (() => Date.now());
  }

  private now(): number {
    return this.nowFn();
  }

  /**
   * Computes a deterministic, collision-resistant cache key strictly partitioned by tenantId.
   */
  public computeKey(params: CacheKeyParams): string {
    const tenant = (params.tenantId || 'unassigned').trim();
    const url = (params.pageUrl || '').trim().toLowerCase();
    const fp = (params.contentFingerprint || 'default_v1').trim();
    const locale = params.locale === 'ar' ? 'ar' : 'en';
    const model = (params.model || 'default').trim().toLowerCase();
    
    // Hash the normalized query text
    const normQuery = params.query.trim().toLowerCase();
    const queryHash = crypto.createHash('sha256').update(normQuery).digest('hex').substring(0, 16);

    // Contextual target fingerprint (sanitized and hashed to avoid sensitive data in keys)
    const contextParts: string[] = [];
    if (params.activeTarget) contextParts.push(`t:${params.activeTarget.trim().toLowerCase()}`);
    if (params.targetRole) contextParts.push(`r:${params.targetRole.trim().toLowerCase()}`);
    if (params.targetName) contextParts.push(`n:${params.targetName.trim().toLowerCase()}`);
    if (params.recentIntent) contextParts.push(`i:${params.recentIntent.trim().toLowerCase()}`);

    const contextStr = contextParts.join('|');
    const contextHash = contextStr.length > 0
      ? crypto.createHash('sha256').update(contextStr).digest('hex').substring(0, 12)
      : 'none';

    return `ccache:${tenant}:${locale}:${model}:${encodeURIComponent(url)}:${fp}:${contextHash}:${queryHash}`;
  }

  /**
   * Retrieves a cached response if valid and not expired.
   */
  public get(key: string): CacheEntry | null {
    const entry = this.cache.get(key);
    if (!entry) return null;

    if (this.now() - entry.cachedAtMs > entry.ttlMs) {
      this.cache.delete(key);
      return null;
    }

    return entry;
  }

  /**
   * Stores a response in cache with TTL.
   */
  public set(
    key: string,
    response: ConversationalResponse,
    tokens: { inputTokens: number; outputTokens: number },
    customTtlMs?: number
  ): void {
    // Evict oldest entry if at capacity
    if (this.cache.size >= this.maxEntries) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }

    this.cache.set(key, {
      response,
      inputTokens: tokens.inputTokens,
      outputTokens: tokens.outputTokens,
      cachedAtMs: this.now(),
      ttlMs: customTtlMs || this.defaultTtlMs,
    });
  }

  /**
   * In-Flight Deduplication:
   * If an identical request is currently in-flight, returns the existing Promise.
   * Otherwise, executes factory, registers Promise, and cleans up when settled.
   */
  public async coalesce(
    key: string,
    factory: () => Promise<ConversationalResponse>
  ): Promise<{ response: ConversationalResponse; wasInFlight: boolean }> {
    const existing = this.inFlightPromises.get(key);
    if (existing) {
      const result = await existing;
      return { response: result, wasInFlight: true };
    }

    const promise = factory();
    this.inFlightPromises.set(key, promise);

    try {
      const response = await promise;
      return { response, wasInFlight: false };
    } finally {
      this.inFlightPromises.delete(key);
    }
  }

  /**
   * Clears cache entries matching a tenant or completely.
   */
  public clear(tenantId?: string): void {
    if (!tenantId) {
      this.cache.clear();
      this.inFlightPromises.clear();
      return;
    }

    const prefix = `ccache:${tenantId.trim()}:`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  public size(): number {
    return this.cache.size;
  }
}

export const conversationalCache = new ConversationalCache();
