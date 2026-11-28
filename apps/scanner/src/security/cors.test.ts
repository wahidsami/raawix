import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import cors from 'cors';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { getExactAllowedOrigins, validateOrigin, createCorsOptions } from './cors-config.js';

describe('Mission 04.1 — CORS Security & Exact-Match Allowlist', () => {
  describe('Origin Validation Logic (validateOrigin)', () => {
    const allowed = new Set(['https://staging-report.raawi.ia', 'https://staging.raawi.ia']);

    it('permits explicitly allowed origins with exact matching', () => {
      expect(validateOrigin('https://staging-report.raawi.ia', allowed).allowed).toBe(true);
      expect(validateOrigin('https://staging.raawi.ia', allowed).allowed).toBe(true);
    });

    it('rejects unauthorized origins', () => {
      const res1 = validateOrigin('https://attacker.example.com', allowed);
      expect(res1.allowed).toBe(false);
      expect(res1.reason).toContain('not in trusted allowlist');

      const res2 = validateOrigin('https://staging-report.raawi.ia.evil.com', allowed);
      expect(res2.allowed).toBe(false);

      const res3 = validateOrigin('http://staging-report.raawi.ia', allowed); // HTTP vs HTTPS
      expect(res3.allowed).toBe(false);
    });

    it('strictly rejects literal "null" and "NULL" origins (anti-reflection / sandboxed iframe attack)', () => {
      const resNull = validateOrigin('null', allowed);
      expect(resNull.allowed).toBe(false);
      expect(resNull.reason).toContain('"null" origin is strictly prohibited');

      const resUpperNull = validateOrigin('NULL', allowed);
      expect(resUpperNull.allowed).toBe(false);
      expect(resUpperNull.reason).toContain('"null" origin is strictly prohibited');
    });

    it('allows requests with missing Origin header (server-to-server, curl, non-browser clients)', () => {
      expect(validateOrigin(undefined, allowed).allowed).toBe(true);
      expect(validateOrigin('', allowed).allowed).toBe(true);
    });

    it('strips trailing slashes correctly during matching', () => {
      expect(validateOrigin('https://staging-report.raawi.ia/', allowed).allowed).toBe(true);
    });
  });

  describe('Express Middleware Integration & HTTP Preflight', () => {
    let server: http.Server;
    let baseUrl: string;

    const trustedOrigins = new Set(['https://staging-report.raawi.ia', 'https://demo.raawi.ia']);

    beforeAll(async () => {
      const app = express();
      app.use((_req, res, next) => {
        res.header('Vary', 'Origin');
        next();
      });
      app.use(cors(createCorsOptions(trustedOrigins)));

      app.get('/test', (_req, res) => {
        res.json({ ok: true });
      });

      app.post('/api/scan', (_req, res) => {
        res.json({ scanId: '123' });
      });

      // CORS error handler
      app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        if (err && err.message && (err.message.includes('CORS') || err.message.includes('Not allowed by CORS'))) {
          res.status(403).json({ error: 'Forbidden by CORS policy', message: err.message });
          return;
        }
        res.status(500).json({ error: 'Internal server error' });
      });

      await new Promise<void>((resolve) => {
        server = http.createServer(app).listen(0, '127.0.0.1', () => {
          const addr = server.address() as AddressInfo;
          baseUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    });

    it('returns Access-Control-Allow-Origin matching exact trusted origin and sets Vary: Origin', async () => {
      const res = await fetch(`${baseUrl}/test`, {
        headers: { Origin: 'https://staging-report.raawi.ia' },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('access-control-allow-origin')).toBe('https://staging-report.raawi.ia');
      expect(res.headers.get('access-control-allow-credentials')).toBe('true');
      expect(res.headers.get('vary')).toContain('Origin');
      const body = await res.json();
      expect(body).toEqual({ ok: true });
    });

    it('returns 403 Forbidden for untrusted origin and does NOT reflect origin in CORS headers', async () => {
      const res = await fetch(`${baseUrl}/test`, {
        headers: { Origin: 'https://attacker-domain.org' },
      });

      expect(res.status).toBe(403);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      const body = (await res.json()) as any;
      expect(body.error).toBe('Forbidden by CORS policy');
    });

    it('returns 403 Forbidden when Origin is literal "null"', async () => {
      const res = await fetch(`${baseUrl}/test`, {
        headers: { Origin: 'null' },
      });

      expect(res.status).toBe(403);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      const body = (await res.json()) as any;
      expect(body.message).toContain('"null" origin is strictly prohibited');
    });

    it('permits requests without Origin header and omits Access-Control-Allow-Origin', async () => {
      const res = await fetch(`${baseUrl}/test`);

      expect(res.status).toBe(200);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      const body = await res.json();
      expect(body).toEqual({ ok: true });
    });

    it('handles OPTIONS preflight request correctly for approved origin with X-Entity-Code header', async () => {
      const res = await fetch(`${baseUrl}/api/scan`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://demo.raawi.ia',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type, X-Entity-Code',
        },
      });

      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe('https://demo.raawi.ia');
      expect(res.headers.get('access-control-allow-methods')).toContain('POST');
      const allowHeaders = res.headers.get('access-control-allow-headers') || '';
      expect(allowHeaders.toLowerCase()).toContain('x-entity-code');
      expect(res.headers.get('access-control-max-age')).toBe('86400');
    });

    it('handles OPTIONS preflight request correctly for approved origin', async () => {
      const res = await fetch(`${baseUrl}/api/scan`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://demo.raawi.ia',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type, X-API-Key',
        },
      });

      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe('https://demo.raawi.ia');
      expect(res.headers.get('access-control-allow-methods')).toContain('POST');
      expect(res.headers.get('access-control-allow-headers')).toContain('Content-Type');
      expect(res.headers.get('access-control-max-age')).toBe('86400');
    });

    it('rejects OPTIONS preflight request for unapproved origin', async () => {
      const res = await fetch(`${baseUrl}/api/scan`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://unauthorized-site.com',
          'Access-Control-Request-Method': 'POST',
        },
      });

      expect(res.status).toBe(403);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    });
  });
});
