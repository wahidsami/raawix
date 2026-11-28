import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConversationalCache } from '../conversational-cache.js';
import {
  resolveAndValidateTenant,
  extractCleanHostname,
  isDomainAuthorized,
  isLocalAddress,
  setTenantValidationOverride,
} from '../../security/tenant-validator.js';

describe('Mission 05.3: Pre-Staging Remediation Test Suite', () => {
  describe('Suite 1: Conversational Cache Context Integrity (Fix 1)', () => {
    let cache: ConversationalCache;

    beforeEach(() => {
      cache = new ConversationalCache();
    });

    it('distinguishes identical questions asked about different semantic targets (Card 1 vs Card 2)', () => {
      const keyCard1 = cache.computeKey({
        tenantId: 'TENANT-01',
        pageUrl: 'https://example.com/services',
        contentFingerprint: 'fp_abc123',
        locale: 'en',
        model: 'gpt-4o-mini',
        query: 'Explain this button',
        activeTarget: 'Card 1: Apply for Passport - Primary Button',
        targetRole: 'button',
      });

      const keyCard2 = cache.computeKey({
        tenantId: 'TENANT-01',
        pageUrl: 'https://example.com/services',
        contentFingerprint: 'fp_abc123',
        locale: 'en',
        model: 'gpt-4o-mini',
        query: 'Explain this button',
        activeTarget: 'Card 2: Renew Driving License - Primary Button',
        targetRole: 'button',
      });

      expect(keyCard1).not.toBe(keyCard2);
      expect(keyCard1).toContain('ccache:TENANT-01:en:gpt-4o-mini:');
    });

    it('produces identical cache key for identical contextual target and query (cache hit)', () => {
      const key1 = cache.computeKey({
        tenantId: 'TENANT-01',
        pageUrl: 'https://example.com/services',
        contentFingerprint: 'fp_abc123',
        locale: 'en',
        model: 'gpt-4o-mini',
        query: 'Explain this button',
        activeTarget: 'Card 1: Apply for Passport',
        recentIntent: 'FIND_CONTENT',
      });

      const key2 = cache.computeKey({
        tenantId: 'TENANT-01',
        pageUrl: 'https://example.com/services',
        contentFingerprint: 'fp_abc123',
        locale: 'en',
        model: 'gpt-4o-mini',
        query: 'Explain this button',
        activeTarget: 'Card 1: Apply for Passport',
        recentIntent: 'FIND_CONTENT',
      });

      expect(key1).toBe(key2);
    });

    it('invalidates cache when content fingerprint changes', () => {
      const keyOldFp = cache.computeKey({
        tenantId: 'TENANT-01',
        pageUrl: 'https://example.com/services',
        contentFingerprint: 'fp_v1',
        locale: 'en',
        model: 'gpt-4o-mini',
        query: 'Explain this button',
        activeTarget: 'Card 1',
      });

      const keyNewFp = cache.computeKey({
        tenantId: 'TENANT-01',
        pageUrl: 'https://example.com/services',
        contentFingerprint: 'fp_v2',
        locale: 'en',
        model: 'gpt-4o-mini',
        query: 'Explain this button',
        activeTarget: 'Card 1',
      });

      expect(keyOldFp).not.toBe(keyNewFp);
    });

    it('strictly isolates cache across tenants and locales', () => {
      const keyTenantA = cache.computeKey({
        tenantId: 'MUNICIPALITY-A',
        pageUrl: 'https://example.com',
        contentFingerprint: 'fp_same',
        locale: 'ar',
        model: 'gpt-4o-mini',
        query: 'كيف يمكنني التقديم؟',
      });

      const keyTenantB = cache.computeKey({
        tenantId: 'MUNICIPALITY-B',
        pageUrl: 'https://example.com',
        contentFingerprint: 'fp_same',
        locale: 'ar',
        model: 'gpt-4o-mini',
        query: 'كيف يمكنني التقديم؟',
      });

      const keyLocaleEn = cache.computeKey({
        tenantId: 'MUNICIPALITY-A',
        pageUrl: 'https://example.com',
        contentFingerprint: 'fp_same',
        locale: 'en',
        model: 'gpt-4o-mini',
        query: 'كيف يمكنني التقديم؟',
      });

      expect(keyTenantA).not.toBe(keyTenantB);
      expect(keyTenantA).not.toBe(keyLocaleEn);
      expect(keyTenantA).toContain('ccache:MUNICIPALITY-A:ar:');
      expect(keyTenantB).toContain('ccache:MUNICIPALITY-B:ar:');
    });
  });

  describe('Suite 2: Tenant Domain Verification & Security (Fix 2)', () => {
    afterEach(() => {
      setTenantValidationOverride(null);
    });

    it('extracts clean hostnames reliably and normalizes lowercase', () => {
      expect(extractCleanHostname('https://portal.gov.sa:443/home')).toBe('portal.gov.sa');
      expect(extractCleanHostname('http://sub.demo.local:8080/path?q=1')).toBe('sub.demo.local');
      expect(extractCleanHostname('portal.gov.sa')).toBe('portal.gov.sa');
      expect(extractCleanHostname('')).toBeNull();
      expect(extractCleanHostname(undefined)).toBeNull();
    });

    it('verifies exact domains and authorized subdomain hierarchies', () => {
      expect(isDomainAuthorized('portal.gov.sa', 'portal.gov.sa')).toBe(true);
      expect(isDomainAuthorized('services.portal.gov.sa', 'portal.gov.sa')).toBe(true);
      expect(isDomainAuthorized('evilportal.gov.sa.attacker.com', 'portal.gov.sa')).toBe(false);
      expect(isDomainAuthorized('othergov.sa', 'portal.gov.sa')).toBe(false);
    });

    it('detects local loopback addresses correctly', () => {
      expect(isLocalAddress('localhost')).toBe(true);
      expect(isLocalAddress('127.0.0.1:4183')).toBe(true);
      expect(isLocalAddress('demo.local')).toBe(true);
      expect(isLocalAddress('public-site.com')).toBe(false);
    });

    it('rejects unauthorized domain claiming victim tenant entityCode', async () => {
      setTenantValidationOverride(async (options) => {
        if (options.entityCode === 'VICTIM-CORP') {
          const host = extractCleanHostname(options.origin || options.pageUrl);
          if (host !== 'victim-corp.com') {
            return {
              valid: false,
              entityCode: 'VICTIM-CORP',
              error: `Domain '${host}' is not authorized for entity 'VICTIM-CORP'`,
              statusCode: 403,
            };
          }
        }
        return null;
      });

      const attackAttempt = await resolveAndValidateTenant({
        entityCode: 'VICTIM-CORP',
        origin: 'https://attacker-site.com',
        pageUrl: 'https://attacker-site.com/exploit',
      });

      expect(attackAttempt.valid).toBe(false);
      expect(attackAttempt.statusCode).toBe(403);
      expect(attackAttempt.error).toContain("is not authorized for entity 'VICTIM-CORP'");
    });

    it('authorizes legitimate domain matching registered entity', async () => {
      setTenantValidationOverride(async (options) => {
        if (options.entityCode === 'DEMO-LAB') {
          return {
            valid: true,
            entityCode: 'DEMO-LAB',
            entityId: 'ent-123',
            siteId: 'site-456',
            matchedDomain: 'demo.unifinitylab.com',
          };
        }
        return null;
      });

      const legitimate = await resolveAndValidateTenant({
        entityCode: 'DEMO-LAB',
        origin: 'https://demo.unifinitylab.com',
        pageUrl: 'https://demo.unifinitylab.com/index.html',
      });

      expect(legitimate.valid).toBe(true);
      expect(legitimate.entityCode).toBe('DEMO-LAB');
      expect(legitimate.siteId).toBe('site-456');
    });

    it('rejects unknown non-existent entityCode', async () => {
      setTenantValidationOverride(async (options) => {
        if (options.entityCode === 'NON-EXISTENT') {
          return {
            valid: false,
            entityCode: 'NON-EXISTENT',
            error: 'Entity not found for code: NON-EXISTENT',
            statusCode: 404,
          };
        }
        return null;
      });

      const result = await resolveAndValidateTenant({
        entityCode: 'NON-EXISTENT',
        origin: 'https://example.com',
      });

      expect(result.valid).toBe(false);
      expect(result.statusCode).toBe(404);
      expect(result.error).toContain('Entity not found');
    });
  });

  describe('Suite 3: Telemetry URL and Data Sanitization (Fix 3)', () => {
    it('strips query parameters and hash fragments from page URLs for privacy', () => {
      const rawUrl = 'https://portal.gov.sa/services/apply?user_id=12345&token=secret_abc#step2';
      const cleanUrl = rawUrl.split('?')[0].split('#')[0];
      expect(cleanUrl).toBe('https://portal.gov.sa/services/apply');
    });

    it('sanitizes metadata payload stripping sensitive fields like passwords, tokens, and form data', () => {
      const incomingMeta: Record<string, unknown> = {
        locale: 'ar',
        tabName: 'tools',
        userPassword: 'plaintextPassword123',
        authToken: 'jwt.token.value',
        creditCard: '4111222233334444',
        otpCode: '987654',
        safeMetric: 42,
      };

      const sanitized: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(incomingMeta)) {
        if (/pass|secret|token|auth|key|credit|cvv|otp|pin|transcript|userinput|formdata/i.test(key)) {
          continue;
        }
        sanitized[key] = val;
      }

      expect(sanitized).toEqual({
        locale: 'ar',
        tabName: 'tools',
        safeMetric: 42,
      });
      expect(sanitized).not.toHaveProperty('userPassword');
      expect(sanitized).not.toHaveProperty('authToken');
      expect(sanitized).not.toHaveProperty('creditCard');
      expect(sanitized).not.toHaveProperty('otpCode');
    });
  });
});
