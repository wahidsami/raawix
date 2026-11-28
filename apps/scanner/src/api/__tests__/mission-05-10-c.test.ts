import { describe, it, expect } from 'vitest';
import { extractCleanHostname, isDomainAuthorized, isLocalAddress } from '../../security/tenant-validator.js';
import { validateOrigin, getExactAllowedOrigins, createCorsOptions } from '../../security/cors-config.js';
import { computeCanonicalUrl, stripLanguageParams } from '../../crawler/url-utils.js';

describe('Mission 05.10-C: Entity Resolution, Page-Package Retrieval & Telemetry CORS', () => {
  describe('Workstream D: Telemetry CORS Policy & Header Allowlist', () => {
    it('allows X-Entity-Code and x-entity-code in allowedHeaders', () => {
      const options = createCorsOptions();
      const headers = options.allowedHeaders as string[];
      expect(headers).toBeDefined();
      expect(headers).toContain('X-Entity-Code');
      expect(headers).toContain('x-entity-code');
    });

    it('trusts registered demo origins explicitly in exact allowed origins', () => {
      const origins = getExactAllowedOrigins();
      expect(origins.has('https://bad-demo.unifinitylab.com')).toBe(true);
      expect(origins.has('https://good-demo.unifinitylab.com')).toBe(true);
    });

    it('validates approved Bad DOM origin while strictly rejecting unapproved origins', () => {
      const goodRes = validateOrigin('https://bad-demo.unifinitylab.com');
      expect(goodRes.allowed).toBe(true);

      const attackerRes = validateOrigin('https://attacker-domain.evil.com');
      expect(attackerRes.allowed).toBe(false);
      expect(attackerRes.reason).toContain('not in trusted allowlist');

      const nullRes = validateOrigin('null');
      expect(nullRes.allowed).toBe(false);
      expect(nullRes.reason).toContain('"null" origin is strictly prohibited');
    });
  });

  describe('Workstream A & B: Tenant & Domain Resolution Validation', () => {
    it('cleanly extracts hostname from various URL structures', () => {
      expect(extractCleanHostname('https://bad-demo.unifinitylab.com/index.html?lang=ar')).toBe('bad-demo.unifinitylab.com');
      expect(extractCleanHostname('http://good-demo.unifinitylab.com:4173/')).toBe('good-demo.unifinitylab.com');
      expect(extractCleanHostname('bad-demo.unifinitylab.com')).toBe('bad-demo.unifinitylab.com');
      expect(extractCleanHostname('')).toBeNull();
      expect(extractCleanHostname(undefined)).toBeNull();
    });

    it('authorizes exact domain matches and authorized subdomain suffixes', () => {
      expect(isDomainAuthorized('bad-demo.unifinitylab.com', 'bad-demo.unifinitylab.com')).toBe(true);
      expect(isDomainAuthorized('sub.bad-demo.unifinitylab.com', 'bad-demo.unifinitylab.com')).toBe(true);
      expect(isDomainAuthorized('attacker-bad-demo.unifinitylab.com', 'bad-demo.unifinitylab.com')).toBe(false);
      expect(isDomainAuthorized('bad-demo.unifinitylab.com.attacker.com', 'bad-demo.unifinitylab.com')).toBe(false);
    });

    it('accurately detects local addresses without false positives', () => {
      expect(isLocalAddress('localhost')).toBe(true);
      expect(isLocalAddress('localhost:3000')).toBe(true);
      expect(isLocalAddress('127.0.0.1')).toBe(true);
      expect(isLocalAddress('127.0.0.1:4173')).toBe(true);
      expect(isLocalAddress('bad-demo.unifinitylab.com')).toBe(false);
    });
  });

  describe('Workstream C: URL Canonicalization & Language Switch Normalization', () => {
    it('preserves base page identity across language toggle query parameters', () => {
      const arUrl = 'https://bad-demo.unifinitylab.com/?lang=ar';
      const enUrl = 'https://bad-demo.unifinitylab.com/?lang=en';
      const rootUrl = 'https://bad-demo.unifinitylab.com/';

      expect(stripLanguageParams(arUrl)).toBe(rootUrl);
      expect(stripLanguageParams(enUrl)).toBe(rootUrl);
      expect(stripLanguageParams(rootUrl)).toBe(rootUrl);
    });

    it('does not strip non-language routing or resource parameters', () => {
      const searchUrl = 'https://portal.gov.sa/services?q=passport&category=civil';
      expect(stripLanguageParams(searchUrl)).toBe(searchUrl);

      const mixedUrl = 'https://portal.gov.sa/services?q=passport&lang=ar';
      expect(stripLanguageParams(mixedUrl)).toBe('https://portal.gov.sa/services?q=passport');
    });

    it('canonicalizes URLs consistently for hash and hostname casing', () => {
      const canonical = computeCanonicalUrl('HTTPS://Bad-Demo.UnifinityLab.Com:443/page/#section-2');
      expect(canonical).toContain('bad-demo.unifinitylab.com');
      expect(canonical).not.toContain('#section-2');
    });
  });
});
