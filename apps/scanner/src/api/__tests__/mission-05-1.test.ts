import { describe, it, expect, beforeEach } from 'vitest';
import { TenantUsageTracker, calculateEstimatedCostUsd, MODEL_PRICING_REGISTRY } from '../tenant-usage.js';
import { TenantBudgetManager, DEFAULT_TENANT_BUDGET_LIMITS } from '../tenant-budget.js';
import { ConversationalCache } from '../conversational-cache.js';
import { ConversationalService, type ConversationalRequest } from '../conversational-service.js';

describe('Mission 05.1: AI Cost Governance & Live Provider Acceptance', () => {
  let usageTracker: TenantUsageTracker;
  let budgetManager: TenantBudgetManager;
  let cache: ConversationalCache;
  let service: ConversationalService;
  let currentTimeMs: number;

  beforeEach(() => {
    currentTimeMs = 1700000000000;
    const nowFn = () => currentTimeMs;

    usageTracker = new TenantUsageTracker();
    usageTracker.setCustomClock(nowFn);

    budgetManager = new TenantBudgetManager(usageTracker);
    budgetManager.setCustomClock(nowFn);

    cache = new ConversationalCache({ defaultTtlMs: 3600 * 1000 });
    cache.setCustomClock(nowFn);

    service = new ConversationalService({
      usageTracker,
      budgetManager,
      cache,
    });
  });

  // =========================================================================
  // Suite 1: Tenant Usage Accounting & Attribution
  // =========================================================================
  describe('Suite 1: Tenant Usage Accounting & Cost Attribution', () => {
    it('accurately computes estimated cost using versioned pricing tables', () => {
      // gpt-4o-mini: $0.15/1M input ($0.00015/1k), $0.60/1M output ($0.00060/1k)
      // 1000 input tokens = $0.00015
      // 500 output tokens = $0.00030
      // Total = $0.00045
      const costGptMini = calculateEstimatedCostUsd('gpt-4o-mini', 1000, 500);
      expect(costGptMini).toBe(0.00045);

      // gemini-2.0-flash / gemini-2.5-flash: $0.075/1M input ($0.000075/1k), $0.30/1M output ($0.0003/1k)
      // 2000 input tokens = $0.000150
      // 1000 output tokens = $0.000300
      // Total = $0.000450
      const costGemini = calculateEstimatedCostUsd('gemini-2.5-flash', 2000, 1000);
      expect(costGemini).toBe(0.00045);
    });

    it('records usage with strict tenant attribution and privacy preservation', () => {
      const record = usageTracker.recordUsage({
        tenantId: 'TENANT-ALPHA',
        provider: 'openai',
        model: 'gpt-4o-mini',
        inputTokens: 1200,
        outputTokens: 350,
        outcome: 'success',
        durationMs: 420,
      });

      expect(record.tenantId).toBe('TENANT-ALPHA');
      expect(record.totalTokens).toBe(1550);
      expect(record.estimatedCostUsd).toBeGreaterThan(0);
      expect(record.timestamp).toBeDefined();

      const summary = usageTracker.getTenantSummary('TENANT-ALPHA', 'day');
      expect(summary.requestCount).toBe(1);
      expect(summary.totalTokens).toBe(1550);
      expect(summary.successfulRequests).toBe(1);
    });

    it('never charges unassigned requests to an arbitrary tenant', () => {
      usageTracker.recordUsage({
        tenantId: '', // Omitted tenant
        provider: 'openai',
        model: 'gpt-4o-mini',
        inputTokens: 500,
        outputTokens: 100,
        outcome: 'success',
        durationMs: 200,
      });

      const alphaSummary = usageTracker.getTenantSummary('TENANT-ALPHA', 'day');
      expect(alphaSummary.requestCount).toBe(0);

      const unassignedSummary = usageTracker.getTenantSummary('unassigned', 'day');
      expect(unassignedSummary.requestCount).toBe(1);
      expect(unassignedSummary.inputTokens).toBe(500);
    });
  });

  // =========================================================================
  // Suite 2: Usage Limits & Budget Enforcement
  // =========================================================================
  describe('Suite 2: Usage Limits & Budget Enforcement', () => {
    it('enforces single-request input token limits', () => {
      budgetManager.setTenantLimits('TENANT-BETA', {
        maxInputTokensPerRequest: 1000,
      });

      const check = budgetManager.checkAndReserve({
        tenantId: 'TENANT-BETA',
        estimatedInputTokens: 1500, // Exceeds 1000
        model: 'gpt-4o-mini',
      });

      expect(check.allowed).toBe(false);
      expect(check.reason).toBe('input_token_limit_exceeded');
      expect(check.accessibleMessageAr).toContain('يتجاوز الحد الأقصى');
      expect(check.accessibleMessageEn).toContain('exceeds the allowable');
    });

    it('enforces daily request count limit and preserves deterministic fallback message', () => {
      budgetManager.setTenantLimits('TENANT-BETA', {
        dailyRequestLimit: 2,
      });

      // Request 1
      const res1 = budgetManager.checkAndReserve({ tenantId: 'TENANT-BETA', estimatedInputTokens: 200, model: 'gpt-4o-mini' });
      expect(res1.allowed).toBe(true);
      budgetManager.reconcile({ reservationId: res1.reservationId, actualInputTokens: 200, actualOutputTokens: 50, provider: 'openai', outcome: 'success', durationMs: 100 });

      // Request 2
      const res2 = budgetManager.checkAndReserve({ tenantId: 'TENANT-BETA', estimatedInputTokens: 200, model: 'gpt-4o-mini' });
      expect(res2.allowed).toBe(true);
      budgetManager.reconcile({ reservationId: res2.reservationId, actualInputTokens: 200, actualOutputTokens: 50, provider: 'openai', outcome: 'success', durationMs: 100 });

      // Request 3 (Exceeds daily ceiling of 2)
      const res3 = budgetManager.checkAndReserve({ tenantId: 'TENANT-BETA', estimatedInputTokens: 200, model: 'gpt-4o-mini' });
      expect(res3.allowed).toBe(false);
      expect(res3.reason).toBe('daily_request_limit_exceeded');
      expect(res3.accessibleMessageAr).toContain('تم بلوغ الحد اليومي');
      expect(res3.accessibleMessageEn).toContain('Local deterministic navigation remains fully active');
    });

    it('enforces daily dollar spending limit', () => {
      budgetManager.setTenantLimits('TENANT-GAMMA', {
        dailySpendingLimitUsd: 0.001, // Very low $0.001 cap
        maxOutputTokensPerRequest: 1000,
      });

      // Request with high tokens pushing cost above $0.001
      // gpt-4o: $0.0025 / 1k input -> 1000 tokens = $0.0025 > $0.001
      const res = budgetManager.checkAndReserve({
        tenantId: 'TENANT-GAMMA',
        estimatedInputTokens: 1000,
        estimatedOutputTokens: 500,
        model: 'gpt-4o',
      });

      expect(res.allowed).toBe(false);
      expect(res.reason).toBe('daily_spending_limit_exceeded');
    });

    it('enforces concurrent reservations so multiple in-flight requests cannot bypass budget', () => {
      budgetManager.setTenantLimits('TENANT-CONCURRENT', {
        dailyRequestLimit: 2,
      });

      // Two in-flight requests without yet reconciling
      const r1 = budgetManager.checkAndReserve({ tenantId: 'TENANT-CONCURRENT', estimatedInputTokens: 100, model: 'gpt-4o-mini' });
      const r2 = budgetManager.checkAndReserve({ tenantId: 'TENANT-CONCURRENT', estimatedInputTokens: 100, model: 'gpt-4o-mini' });
      expect(r1.allowed).toBe(true);
      expect(r2.allowed).toBe(true);

      // Third concurrent request must be rejected because 2 are in-flight
      const r3 = budgetManager.checkAndReserve({ tenantId: 'TENANT-CONCURRENT', estimatedInputTokens: 100, model: 'gpt-4o-mini' });
      expect(r3.allowed).toBe(false);
      expect(r3.reason).toBe('daily_request_limit_exceeded');

      // Releasing r1 frees up budget
      budgetManager.releaseReservation(r1.reservationId);
      const r4 = budgetManager.checkAndReserve({ tenantId: 'TENANT-CONCURRENT', estimatedInputTokens: 100, model: 'gpt-4o-mini' });
      expect(r4.allowed).toBe(true);
    });
  });

  // =========================================================================
  // Suite 3: Tenant-Isolated Caching & In-Flight Deduplication
  // =========================================================================
  describe('Suite 3: Cost Optimization: Caching & In-Flight Deduplication', () => {
    it('isolates cache keys strictly by tenant and content fingerprint', () => {
      const keyTenantA = cache.computeKey({
        tenantId: 'TENANT-A',
        pageUrl: 'https://example.com/about',
        contentFingerprint: 'hash-v1',
        locale: 'ar',
        model: 'gpt-4o-mini',
        query: 'ما هي مواعيد العمل؟',
      });

      const keyTenantB = cache.computeKey({
        tenantId: 'TENANT-B',
        pageUrl: 'https://example.com/about',
        contentFingerprint: 'hash-v1',
        locale: 'ar',
        model: 'gpt-4o-mini',
        query: 'ما هي مواعيد العمل؟',
      });

      expect(keyTenantA).not.toBe(keyTenantB);
      expect(keyTenantA.startsWith('ccache:TENANT-A:')).toBe(true);
      expect(keyTenantB.startsWith('ccache:TENANT-B:')).toBe(true);
    });

    it('invalidates cache when page content fingerprint changes', () => {
      const keyV1 = cache.computeKey({
        tenantId: 'TENANT-A',
        pageUrl: 'https://example.com/about',
        contentFingerprint: 'hash-v1',
        locale: 'ar',
        model: 'gpt-4o-mini',
        query: 'ما هي مواعيد العمل؟',
      });

      const keyV2 = cache.computeKey({
        tenantId: 'TENANT-A',
        pageUrl: 'https://example.com/about',
        contentFingerprint: 'hash-v2-updated-dom',
        locale: 'ar',
        model: 'gpt-4o-mini',
        query: 'ما هي مواعيد العمل؟',
      });

      expect(keyV1).not.toBe(keyV2);
    });

    it('coalesces concurrent identical in-flight requests into a single provider call', async () => {
      let providerCalls = 0;

      const mockProvider = async () => {
        providerCalls++;
        await new Promise((r) => setTimeout(r, 25));
        return {
          intent: 'ANSWER_QUESTION' as const,
          answer: 'مواعيد العمل من 8 صباحاً حتى 4 مساءً.',
          confidence: 0.95,
          groundingSources: ['أوقات العمل'],
          requiresClarification: false,
          suggestedAction: 'NONE' as const,
        };
      };

      const key = cache.computeKey({
        tenantId: 'TENANT-A',
        pageUrl: 'https://example.com/about',
        contentFingerprint: 'hash-v1',
        locale: 'ar',
        model: 'gpt-4o-mini',
        query: 'ما هي مواعيد العمل؟',
      });

      // Launch 3 simultaneous requests for the exact same query and tenant
      const [p1, p2, p3] = await Promise.all([
        cache.coalesce(key, mockProvider),
        cache.coalesce(key, mockProvider),
        cache.coalesce(key, mockProvider),
      ]);

      expect(providerCalls).toBe(1); // Provider called exactly once!
      expect(p1.response.answer).toBe('مواعيد العمل من 8 صباحاً حتى 4 مساءً.');
      expect(p2.response.answer).toBe('مواعيد العمل من 8 صباحاً حتى 4 مساءً.');
      expect(p3.response.answer).toBe('مواعيد العمل من 8 صباحاً حتى 4 مساءً.');
      expect(p2.wasInFlight).toBe(true);
      expect(p3.wasInFlight).toBe(true);
    });

    it('expires cached entries after TTL', () => {
      const key = 'test-ttl-key';
      cache.set(
        key,
        {
          intent: 'ANSWER_QUESTION',
          answer: 'Cached answer',
          confidence: 0.9,
          groundingSources: [],
          requiresClarification: false,
          suggestedAction: 'NONE',
        },
        { inputTokens: 100, outputTokens: 50 },
        1000 // 1000ms TTL
      );

      expect(cache.get(key)).not.toBeNull();

      // Fast forward time by 1500ms
      currentTimeMs += 1500;

      expect(cache.get(key)).toBeNull(); // Expired!
    });
  });

  // =========================================================================
  // Suite 4: End-to-End Conversational Service Integration with Simulated Provider
  // =========================================================================
  describe('Suite 4: ConversationalService Multi-Tenant Cost Governance', () => {
    it('executes successful request, attributes usage, records cost, and populates cache', async () => {
      let callCount = 0;
      service.setCustomProviderCall(async (provider, sys, user) => {
        callCount++;
        return {
          rawText: JSON.stringify({
            intent: 'ANSWER_QUESTION',
            answer: 'سياسة الاسترجاع متاحة خلال 14 يوماً من الشراء.',
            targetTitle: 'سياسة الاسترجاع',
            confidence: 0.95,
            groundingSources: ['سياسة الاسترجاع'],
            suggestedAction: 'NAVIGATE_TARGET',
          }),
          inputTokens: 350,
          outputTokens: 75,
        };
      });

      const request: ConversationalRequest = {
        entityCode: 'GOV-PORTAL-01',
        query: 'ما هي شروط الاسترجاع؟',
        locale: 'ar',
        context: {
          pageUrl: 'https://portal.gov.sa/refunds',
          contentFingerprint: 'v1_fingerprint',
          pageTitle: 'بوابة الخدمات',
        },
      };

      // Call 1: Uncached call to provider
      const response1 = await service.converse(request);
      expect(callCount).toBe(1);
      expect(response1.intent).toBe('ANSWER_QUESTION');
      expect(response1.answer).toContain('14 يوماً');
      expect(response1.usage).toBeDefined();
      expect(response1.usage?.tenantId).toBe('GOV-PORTAL-01');
      expect(response1.usage?.inputTokens).toBe(350);
      expect(response1.usage?.outputTokens).toBe(75);
      expect(response1.usage?.cached).toBe(false);
      expect(response1.usage?.estimatedCostUsd).toBeGreaterThan(0);

      // Verify tracker recorded this usage
      const summary1 = usageTracker.getTenantSummary('GOV-PORTAL-01', 'day');
      expect(summary1.requestCount).toBe(1);
      expect(summary1.totalTokens).toBe(425);

      // Call 2: Exact same request should hit cache with $0 additional cost and 0 provider calls
      const response2 = await service.converse(request);
      expect(callCount).toBe(1); // No additional provider call!
      expect(response2.usage?.cached).toBe(true);
      expect(response2.usage?.estimatedCostUsd).toBe(0);
      expect(response2.answer).toContain('14 يوماً');
    });

    it('returns accessible exhaustion notice and blocks paid calls when tenant daily limit is reached', async () => {
      budgetManager.setTenantLimits('TENANT-LIMITED', {
        dailyRequestLimit: 1,
      });

      service.setCustomProviderCall(async () => {
        return {
          rawText: JSON.stringify({
            intent: 'ANSWER_QUESTION',
            answer: 'إجابة تجريبية',
            confidence: 0.9,
            groundingSources: [],
            suggestedAction: 'NONE',
          }),
          inputTokens: 100,
          outputTokens: 20,
        };
      });

      const req: ConversationalRequest = {
        entityCode: 'TENANT-LIMITED',
        query: 'السؤال الأول',
        locale: 'ar',
        context: { pageUrl: 'https://example.com/p1' },
      };

      // Request 1: Succeeds
      const res1 = await service.converse(req);
      expect(res1.intent).toBe('ANSWER_QUESTION');

      // Request 2: Budget exhausted
      const res2 = await service.converse({
        ...req,
        query: 'السؤال الثاني المختلف لتفادي الكاش',
      });

      expect(res2.intent).toBe('UNSUPPORTED');
      expect(res2.answer).toContain('تم بلوغ الحد اليومي للاستفسارات الذكية');
      expect(res2.usage?.totalTokens).toBe(0);
      expect(res2.usage?.estimatedCostUsd).toBe(0);

      // Verify tracker registered budget_exhausted outcome
      const records = usageTracker.getRecords('TENANT-LIMITED');
      expect(records.length).toBe(2);
      expect(records[1].outcome).toBe('budget_exhausted');
    });

    it('handles provider timeout and failure gracefully without throwing unhandled exceptions', async () => {
      service.setCustomProviderCall(async () => {
        throw new Error('Connection reset by peer (ETIMEDOUT)');
      });

      const res = await service.converse({
        entityCode: 'TENANT-FAIL',
        query: 'سؤال مع عطل مزود',
        locale: 'ar',
        context: {},
      });

      expect(res.intent).toBe('ANSWER_QUESTION');
      expect(res.answer).toContain('تعذر الوصول إلى مزود الذكاء الاصطناعي');
      expect(res.suggestedAction).toBe('NONE');

      const records = usageTracker.getRecords('TENANT-FAIL');
      expect(records.length).toBe(1);
      expect(records[0].outcome).toBe('error');
    });
  });
});
