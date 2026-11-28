/**
 * Tenant Budget Manager & Concurrency Reservation Engine (Mission 05.1)
 * 
 * Provides commercial multi-tenant cost controls:
 * - Configurable limits per tenant (token limits, request ceilings, dollar spend ceilings)
 * - Safe concurrency reservation: prevents concurrent requests from bypassing budgets
 * - Reconciles reserved estimates with actual provider-reported token usage
 * - Graceful budget exhaustion response preserving local deterministic reading
 */

import { TenantUsageTracker, calculateEstimatedCostUsd } from './tenant-usage.js';

export interface TenantBudgetLimits {
  maxInputTokensPerRequest: number;
  maxOutputTokensPerRequest: number;
  dailyRequestLimit: number;
  monthlyRequestLimit: number;
  dailySpendingLimitUsd: number;
  monthlySpendingLimitUsd: number;
}

/**
 * Recommended default budget limits for commercial deployment.
 * Subject to Product Owner authorization and tier packaging.
 */
export const DEFAULT_TENANT_BUDGET_LIMITS: TenantBudgetLimits = {
  maxInputTokensPerRequest: 4000,
  maxOutputTokensPerRequest: 1000,
  dailyRequestLimit: 500,
  monthlyRequestLimit: 10000,
  dailySpendingLimitUsd: 1.00, // $1.00/day per tenant
  monthlySpendingLimitUsd: 25.00, // $25.00/month per tenant
};

export type BudgetRejectionReason =
  | 'input_token_limit_exceeded'
  | 'daily_request_limit_exceeded'
  | 'monthly_request_limit_exceeded'
  | 'daily_spending_limit_exceeded'
  | 'monthly_spending_limit_exceeded'
  | 'unassigned_tenant_blocked';

export interface BudgetCheckResult {
  allowed: boolean;
  reason?: BudgetRejectionReason;
  reservationId?: string;
  accessibleMessageAr?: string;
  accessibleMessageEn?: string;
}

interface InFlightReservation {
  id: string;
  tenantId: string;
  model: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
  timestampMs: number;
}

export class TenantBudgetManager {
  private tenantLimits: Map<string, Partial<TenantBudgetLimits>> = new Map();
  private inFlight: Map<string, InFlightReservation> = new Map();
  private reservationCounter = 0;
  private nowFn: () => number = () => Date.now();

  constructor(private usageTracker: TenantUsageTracker) {}

  public setCustomClock(nowFn?: () => number): void {
    this.nowFn = nowFn || (() => Date.now());
  }

  private now(): number {
    return this.nowFn();
  }

  /**
   * Sets custom limits for a specific tenant (e.g. enterprise or custom contract).
   */
  public setTenantLimits(tenantId: string, limits: Partial<TenantBudgetLimits>): void {
    this.tenantLimits.set(tenantId.trim(), limits);
  }

  public getTenantLimits(tenantId: string): TenantBudgetLimits {
    const custom = this.tenantLimits.get(tenantId.trim()) || {};
    return {
      ...DEFAULT_TENANT_BUDGET_LIMITS,
      ...custom,
    };
  }

  /**
   * Preflight budget check and concurrency reservation.
   * Checks both historical usage and active in-flight reservations.
   */
  public checkAndReserve(params: {
    tenantId?: string;
    estimatedInputTokens: number;
    estimatedOutputTokens?: number;
    model: string;
    allowUnassigned?: boolean;
  }): BudgetCheckResult {
    const rawTenant = (params.tenantId || '').trim();
    if (!rawTenant) {
      if (!params.allowUnassigned) {
        return {
          allowed: false,
          reason: 'unassigned_tenant_blocked',
          accessibleMessageAr: 'لا يمكن تقديم استفسار الذكاء الاصطناعي دون تحديد رمز الكيان الخاص بالموقع.',
          accessibleMessageEn: 'AI conversational request cannot proceed without an authoritative entity code.',
        };
      }
    }

    const tenantId = rawTenant || 'unassigned';
    const limits = this.getTenantLimits(tenantId);
    const estInput = Math.max(0, params.estimatedInputTokens);
    const estOutput = Math.max(0, params.estimatedOutputTokens || limits.maxOutputTokensPerRequest);
    const estCost = calculateEstimatedCostUsd(params.model, estInput, estOutput);

    // 1. Single-request input token cap
    if (estInput > limits.maxInputTokensPerRequest) {
      return {
        allowed: false,
        reason: 'input_token_limit_exceeded',
        accessibleMessageAr: 'محتوى الاستفسار وسياق الصفحة يتجاوز الحد الأقصى المسموح به للمدخلات.',
        accessibleMessageEn: 'The query and page context exceeds the allowable single-request input token limit.',
      };
    }

    // 2. Aggregate historical usage
    const dailySummary = this.usageTracker.getTenantSummary(tenantId, 'day');
    const monthlySummary = this.usageTracker.getTenantSummary(tenantId, 'month');

    // 3. Aggregate active in-flight reservations for this tenant
    let inFlightCount = 0;
    let inFlightCostUsd = 0;
    const nowMs = this.now();
    const staleThresholdMs = 60 * 1000; // 60s timeout for abandoned reservations

    for (const [resId, res] of this.inFlight.entries()) {
      if (nowMs - res.timestampMs > staleThresholdMs) {
        // Evict stale reservation
        this.inFlight.delete(resId);
        continue;
      }
      if (res.tenantId === tenantId) {
        inFlightCount++;
        inFlightCostUsd += res.estimatedCostUsd;
      }
    }

    // 4. Daily request ceiling check
    if (dailySummary.requestCount + inFlightCount + 1 > limits.dailyRequestLimit) {
      return {
        allowed: false,
        reason: 'daily_request_limit_exceeded',
        accessibleMessageAr: 'تم بلوغ الحد اليومي للاستفسارات الذكية لهذا الموقع. يظل التصفح الدلالي المحلي متاحاً بالكامل.',
        accessibleMessageEn: 'Daily AI conversational query limit reached for this site. Local deterministic navigation remains fully active.',
      };
    }

    // 5. Monthly request ceiling check
    if (monthlySummary.requestCount + inFlightCount + 1 > limits.monthlyRequestLimit) {
      return {
        allowed: false,
        reason: 'monthly_request_limit_exceeded',
        accessibleMessageAr: 'تم بلوغ الحد الشهري للاستفسارات الذكية لهذا الموقع. يظل التصفح الدلالي المحلي متاحاً بالكامل.',
        accessibleMessageEn: 'Monthly AI conversational query limit reached for this site. Local deterministic navigation remains fully active.',
      };
    }

    // 6. Daily dollar spending limit check
    if (dailySummary.estimatedCostUsd + inFlightCostUsd + estCost > limits.dailySpendingLimitUsd) {
      return {
        allowed: false,
        reason: 'daily_spending_limit_exceeded',
        accessibleMessageAr: 'تم بلوغ ميزانية الذكاء الاصطناعي اليومية لهذا الموقع. يظل التصفح الدلالي المحلي متاحاً بالكامل.',
        accessibleMessageEn: 'Daily AI query budget reached for this site. Local deterministic navigation remains fully active.',
      };
    }

    // 7. Monthly dollar spending limit check
    if (monthlySummary.estimatedCostUsd + inFlightCostUsd + estCost > limits.monthlySpendingLimitUsd) {
      return {
        allowed: false,
        reason: 'monthly_spending_limit_exceeded',
        accessibleMessageAr: 'تم بلوغ ميزانية الذكاء الاصطناعي الشهرية لهذا الموقع. يظل التصفح الدلالي المحلي متاحاً بالكامل.',
        accessibleMessageEn: 'Monthly AI query budget reached for this site. Local deterministic navigation remains fully active.',
      };
    }

    // 8. Grant reservation
    this.reservationCounter++;
    const reservationId = `res_${tenantId}_${this.reservationCounter}_${nowMs}`;
    this.inFlight.set(reservationId, {
      id: reservationId,
      tenantId,
      model: params.model,
      estimatedInputTokens: estInput,
      estimatedOutputTokens: estOutput,
      estimatedCostUsd: estCost,
      timestampMs: nowMs,
    });

    return {
      allowed: true,
      reservationId,
    };
  }

  /**
   * Reconciles a completed request with actual provider token usage.
   * Releases in-flight reservation and records authoritative usage.
   */
  public reconcile(params: {
    reservationId?: string;
    actualInputTokens: number;
    actualOutputTokens: number;
    provider: 'openai' | 'gemini' | 'local';
    outcome: 'success' | 'cached' | 'error' | 'budget_exhausted' | 'rate_limited' | 'unsupported';
    durationMs: number;
    queryHash?: string;
  }): void {
    if (!params.reservationId) return;

    const reservation = this.inFlight.get(params.reservationId);
    this.inFlight.delete(params.reservationId);

    if (reservation) {
      this.usageTracker.recordUsage({
        tenantId: reservation.tenantId,
        provider: params.provider,
        model: reservation.model,
        inputTokens: params.actualInputTokens,
        outputTokens: params.actualOutputTokens,
        outcome: params.outcome,
        durationMs: params.durationMs,
        queryHash: params.queryHash,
      });
    }
  }

  /**
   * Releases reservation if request aborted or rejected before provider dispatch.
   */
  public releaseReservation(reservationId?: string): void {
    if (reservationId) {
      this.inFlight.delete(reservationId);
    }
  }

  /**
   * Resets active reservations (useful between tests).
   */
  public reset(): void {
    this.inFlight.clear();
    this.tenantLimits.clear();
  }
}
