import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDomainAuthorized, extractCleanHostname } from '../../security/tenant-validator.js';
import { validateOrigin, getExactAllowedOrigins, createCorsOptions } from '../../security/cors-config.js';
import { computeCanonicalUrl, stripLanguageParams } from '../../crawler/url-utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../../..');

describe('Mission 05.10-C1.5: Canonical Demo Tenant Alignment (RAAWI-4KCPUS)', () => {
  describe('Workstream 1: Retirement of DEMO-LAB Provisioning Hook', () => {
    it('ensures Dockerfile CMD does not invoke staging-demo-lab-runner.mjs', () => {
      const dockerfilePath = path.join(REPO_ROOT, 'apps/scanner/Dockerfile');
      const dockerfile = fs.readFileSync(dockerfilePath, 'utf8');
      expect(dockerfile).not.toContain('node scripts/staging-demo-lab-runner.mjs');
      expect(dockerfile).toContain('pnpm db:migrate:deploy && node dist/index.js');
    });
  });

  describe('Workstream 2: Bad DOM Entity Code Alignment', () => {
    it('configures RAAWI-4KCPUS in bad-dom/index.html without any DEMO-LAB remnants', () => {
      const badDomPath = path.join(REPO_ROOT, 'demo-sites/bad-dom/index.html');
      const badDomHtml = fs.readFileSync(badDomPath, 'utf8');

      expect(badDomHtml).toContain('data-raawi-entity-code="RAAWI-4KCPUS"');
      expect(badDomHtml).toContain('window.RAAWI_ENTITY_CODE = "RAAWI-4KCPUS";');
      expect(badDomHtml).not.toContain('DEMO-LAB');
    });
  });

  describe('Workstream 3: Good DOM Accessible Baseline Preservation', () => {
    it('preserves authored accessible forms and media without modification', () => {
      const goodDomPath = path.join(REPO_ROOT, 'demo-sites/good-dom/index.html');
      const goodDomHtml = fs.readFileSync(goodDomPath, 'utf8');

      expect(goodDomHtml).toContain('id="applicant-name"');
      expect(goodDomHtml).toContain('for="applicant-name"');
      expect(goodDomHtml).toContain('id="applicant-email"');
      expect(goodDomHtml).toContain('for="applicant-email"');
      expect(goodDomHtml).toContain('id="fix-hero-img"');
      expect(goodDomHtml).toContain('alt="Modern civic building with accessible entrance representing national digital citizen services"');
    });
  });

  describe('Workstream 4: Scanner API Resolution & Multi-Tenant Authorization', () => {
    it('authorizes bad-demo.unifinitylab.com under strict domain matching', () => {
      expect(isDomainAuthorized('bad-demo.unifinitylab.com', 'bad-demo.unifinitylab.com')).toBe(true);
      expect(isDomainAuthorized('sub.bad-demo.unifinitylab.com', 'bad-demo.unifinitylab.com')).toBe(true);
      expect(isDomainAuthorized('evil-bad-demo.unifinitylab.com', 'bad-demo.unifinitylab.com')).toBe(false);
    });

    it('validates CORS origins and header allowlist for Bad DOM', () => {
      const origins = getExactAllowedOrigins();
      expect(origins.has('https://bad-demo.unifinitylab.com')).toBe(true);

      const check = validateOrigin('https://bad-demo.unifinitylab.com');
      expect(check.allowed).toBe(true);

      const corsOpts = createCorsOptions();
      const headers = corsOpts.allowedHeaders as string[];
      expect(headers).toContain('x-entity-code');
      expect(headers).toContain('X-Entity-Code');
    });

    it('normalizes Arabic language queries while preserving base canonical URL', () => {
      const urlWithArabic = 'https://bad-demo.unifinitylab.com/?lang=ar';
      expect(stripLanguageParams(urlWithArabic)).toBe('https://bad-demo.unifinitylab.com/');
      expect(extractCleanHostname(urlWithArabic)).toBe('bad-demo.unifinitylab.com');
    });
  });
});
