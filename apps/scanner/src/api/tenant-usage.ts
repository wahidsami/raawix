/**
 * Tenant-Level AI Usage Accounting & Pricing Engine (Mission 05.1)
 * 
 * Provides rigorous, non-leaking usage attribution for every AI conversational request:
 * - Attribution by tenant identifier (entityCode)
 * - Exact token accounting (inputTokens, outputTokens, totalTokens)
 * - Cost estimation based on versioned, configurable provider pricing schedules
 * - Strict privacy: zero storage of user-entered inputs, passwords, or full conversation logs
 */

export interface ModelPricing {
  inputPer1kUsd: number;
  outputPer1kUsd: number;
}

/**
 * Versioned standard model pricing definitions.
 * Clearly demarcated as estimated costs for governance and budgeting;
 * actual costs may vary based on provider volume discounts and invoice reconciliation.
 */
export const MODEL_PRICING_REGISTRY: Record<string, ModelPricing> = {
  // OpenAI Models (Official standard pricing)
  'gpt-4o-mini': {
    inputPer1kUsd: 0.00015, // $0.15 / 1M tokens
    outputPer1kUsd: 0.00060, // $0.60 / 1M tokens
  },
  'gpt-4o': {
    inputPer1kUsd: 0.0025, // $2.50 / 1M tokens
    outputPer1kUsd: 0.0100, // $10.00 / 1M tokens
  },

  // Google Gemini Models (Official standard pricing)
  'gemini-2.5-flash': {
    inputPer1kUsd: 0.000075, // $0.075 / 1M tokens
    outputPer1kUsd: 0.000300, // $0.30 / 1M tokens
  },
  'gemini-3.8-flash': {
    inputPer1kUsd: 0.000075,
    outputPer1kUsd: 0.000300,
  },
  'gemini-1.5-flash': {
    inputPer1kUsd: 0.000075,
    outputPer1kUsd: 0.000300,
  },
  'gemini-1.5-pro': {
    inputPer1kUsd: 0.00125,
    outputPer1kUsd: 0.00500,
  },
};

export const DEFAULT_FALLBACK_PRICING: ModelPricing = {
  inputPer1kUsd: 0.00015,
  outputPer1kUsd: 0.00060,
};

/**
 * Computes estimated cost in USD based on model registry.
 */
export function calculateEstimatedCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const normModel = (model || '').toLowerCase().trim();
  const pricing = MODEL_PRICING_REGISTRY[normModel] || DEFAULT_FALLBACK_PRICING;

  const inputCost = (Math.max(0, inputTokens) / 1000) * pricing.inputPer1kUsd;
  const outputCost = (Math.max(0, outputTokens) / 1000) * pricing.outputPer1kUsd;

  return Number((inputCost + outputCost).toFixed(8));
}

export type RequestOutcome =
  | 'success'
  | 'cached'
  | 'error'
  | 'budget_exhausted'
  | 'rate_limited'
  | 'unsupported';

export interface TenantUsageRecord {
  id: string;
  tenantId: string; // Authoritative entityCode or 'unassigned'
  provider: 'openai' | 'gemini' | 'local';
  model: string;
  timestamp: string; // ISO 8601
  timestampMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  outcome: RequestOutcome;
  estimatedCostUsd: number;
  durationMs: number;
  queryHash?: string;
}

export interface TenantUsageSummary {
  tenantId: string;
  period: 'day' | 'month' | 'all';
  requestCount: number;
  successfulRequests: number;
  cachedRequests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export class TenantUsageTracker {
  private records: TenantUsageRecord[] = [];
  private nowFn: () => number = () => Date.now();

  constructor() {}

  /**
   * Injectable clock for deterministic test execution.
   */
  public setCustomClock(nowFn?: () => number): void {
    this.nowFn = nowFn || (() => Date.now());
  }

  private now(): number {
    return this.nowFn();
  }

  /**
   * Records a completed conversational request.
   * Enforces strict data sanitization: no page content, user input, or form values are retained.
   */
  public recordUsage(params: {
    tenantId?: string;
    provider: 'openai' | 'gemini' | 'local';
    model: string;
    inputTokens: number;
    outputTokens: number;
    outcome: RequestOutcome;
    durationMs: number;
    queryHash?: string;
  }): TenantUsageRecord {
    const rawTenant = (params.tenantId || '').trim();
    const tenantId = rawTenant.length > 0 ? rawTenant : 'unassigned';
    const inputTokens = Math.max(0, params.inputTokens || 0);
    const outputTokens = Math.max(0, params.outputTokens || 0);
    const totalTokens = inputTokens + outputTokens;
    const nowMs = this.now();

    const estimatedCostUsd = calculateEstimatedCostUsd(params.model, inputTokens, outputTokens);

    const record: TenantUsageRecord = {
      id: `usage_${nowMs}_${Math.random().toString(36).substring(2, 9)}`,
      tenantId,
      provider: params.provider,
      model: params.model,
      timestamp: new Date(nowMs).toISOString(),
      timestampMs: nowMs,
      inputTokens,
      outputTokens,
      totalTokens,
      outcome: params.outcome,
      estimatedCostUsd,
      durationMs: Math.max(0, params.durationMs || 0),
      queryHash: params.queryHash,
    };

    this.records.push(record);
    return record;
  }

  /**
   * Returns aggregated usage for a specific tenant in a rolling time window.
   */
  public getTenantSummary(tenantId: string, period: 'day' | 'month' | 'all' = 'day'): TenantUsageSummary {
    const targetTenant = (tenantId || '').trim();
    const nowMs = this.now();

    let windowStart = 0;
    if (period === 'day') {
      windowStart = nowMs - 24 * 60 * 60 * 1000;
    } else if (period === 'month') {
      windowStart = nowMs - 30 * 24 * 60 * 60 * 1000;
    }

    const filtered = this.records.filter((r) => {
      if (r.tenantId !== targetTenant) return false;
      if (r.timestampMs < windowStart) return false;
      return true;
    });

    let requestCount = filtered.length;
    let successfulRequests = 0;
    let cachedRequests = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let estimatedCostUsd = 0;

    for (const r of filtered) {
      if (r.outcome === 'success') successfulRequests++;
      if (r.outcome === 'cached') cachedRequests++;
      inputTokens += r.inputTokens;
      outputTokens += r.outputTokens;
      estimatedCostUsd += r.estimatedCostUsd;
    }

    return {
      tenantId: targetTenant,
      period,
      requestCount,
      successfulRequests,
      cachedRequests,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(8)),
    };
  }

  /**
   * Returns raw records for testing and auditing.
   */
  public getRecords(tenantId?: string): TenantUsageRecord[] {
    if (!tenantId) return [...this.records];
    return this.records.filter((r) => r.tenantId === tenantId.trim());
  }

  /**
   * Resets all usage state (useful between tests).
   */
  public reset(): void {
    this.records = [];
  }
}

export const tenantUsageTracker = new TenantUsageTracker();
