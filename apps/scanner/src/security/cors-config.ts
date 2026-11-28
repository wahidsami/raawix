import type { CorsOptions } from 'cors';
import { config } from '../config.js';

/**
 * Builds an exact-match trusted-origin allowlist.
 * Combines REPORT_UI_ORIGIN, CORS_ORIGIN, and WIDGET_ORIGINS.
 * Never reflects arbitrary origins and strictly excludes 'null' or '*'.
 */
export function getExactAllowedOrigins(): Set<string> {
  const origins = new Set<string>();

  if (config.reportUiOrigin && config.reportUiOrigin.trim()) {
    origins.add(config.reportUiOrigin.trim().replace(/\/+$/, ''));
  }

  const rawOrigins = process.env.CORS_ORIGIN || process.env.WIDGET_ORIGINS || '';
  if (rawOrigins.trim()) {
    rawOrigins.split(',').forEach((o) => {
      const clean = o.trim().replace(/\/+$/, '');
      if (clean && clean !== 'null' && clean !== '*') {
        origins.add(clean);
      }
    });
  }

  // Trusted demo lab origins
  origins.add('https://bad-demo.unifinitylab.com');
  origins.add('https://good-demo.unifinitylab.com');

  // In development and test environments only, allow dedicated local demo ports
  if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
    origins.add('http://localhost:4173');
    origins.add('http://localhost:4175');
    origins.add('http://localhost:3000');
    origins.add('http://localhost:3001');
  }

  return origins;
}

/**
 * Validates an incoming origin header against the strict allowlist.
 */
export function validateOrigin(
  origin: string | undefined,
  allowedOrigins: Set<string> = getExactAllowedOrigins()
): { allowed: boolean; reason?: string } {
  // 1. Strictly forbid literal 'null' string (e.g. sandboxed iframes, file://, data: URLs)
  if (origin === 'null' || origin === 'NULL') {
    return { allowed: false, reason: 'CORS policy: "null" origin is strictly prohibited' };
  }

  // 2. Non-browser / server-to-server requests without Origin header
  if (!origin) {
    return { allowed: true };
  }

  const cleanOrigin = origin.trim().replace(/\/+$/, '');

  // 3. Localhost origins allowed only in development/test
  if (
    (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') &&
    cleanOrigin.startsWith('http://localhost:')
  ) {
    return { allowed: true };
  }

  // 4. Exact-match verification against allowlist
  if (allowedOrigins.has(cleanOrigin)) {
    return { allowed: true };
  }

  return { allowed: false, reason: `CORS policy: origin "${origin}" is not in trusted allowlist` };
}

/**
 * Creates Express CORS middleware options enforcing exact matching and security standards.
 */
export function createCorsOptions(allowedOrigins: Set<string> = getExactAllowedOrigins()): CorsOptions {
  return {
    origin: (origin, callback) => {
      const check = validateOrigin(origin, allowedOrigins);
      if (check.allowed) {
        // If request had no Origin header, callback with false so Access-Control headers are omitted
        callback(null, origin ? true : false);
      } else {
        callback(new Error(check.reason || 'Not allowed by CORS'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'X-API-Key',
      'Authorization',
      'DNT',
      'User-Agent',
      'X-Requested-With',
      'If-Modified-Since',
      'Cache-Control',
      'Range',
      'X-Entity-Code',
      'x-entity-code',
    ],
    exposedHeaders: ['Content-Type', 'Content-Range'],
    maxAge: 86400, // 24 hours preflight cache
  };
}
