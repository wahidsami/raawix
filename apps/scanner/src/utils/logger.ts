import { auditLogger } from '../audit/logger.js';

const SENSITIVE_KEY_PATTERN = /(token|secret|password|apikey|api_key|authorization|credential)/i;

export function redactUrlQueryParams(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    let mutated = false;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        parsed.searchParams.set(key, '[REDACTED]');
        mutated = true;
      }
    }
    if (!mutated) return rawUrl;
    return rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return rawUrl.replace(/([?&](?:token|downloadToken|access_token|apiKey|password)=)[^&#\s]+/gi, '$1[REDACTED]');
  }
}

export function redactSensitiveMetadata(metadata?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!metadata) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      out[k] = v.includes('?') ? redactUrlQueryParams(v) : v;
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactSensitiveMetadata(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Structured logger with scanId correlation and automatic secret/token redaction
 */
export class StructuredLogger {
  private scanId?: string;

  constructor(scanId?: string) {
    this.scanId = scanId;
  }

  private log(level: 'info' | 'warn' | 'error', message: string, metadata?: Record<string, unknown>): void {
    const safeMetadata = redactSensitiveMetadata(metadata);
    const logEntry = {
      timestamp: new Date().toISOString(),
      level,
      scanId: this.scanId,
      message,
      ...safeMetadata,
    };

    // Use console for structured logging (can be replaced with proper logger)
    if (level === 'error') {
      console.error(JSON.stringify(logEntry));
    } else if (level === 'warn') {
      console.warn(JSON.stringify(logEntry));
    } else {
      console.log(JSON.stringify(logEntry));
    }
  }

  info(message: string, metadata?: Record<string, unknown>): void {
    this.log('info', message, metadata);
  }

  warn(message: string, metadata?: Record<string, unknown>): void {
    this.log('warn', message, metadata);
  }

  error(message: string, metadata?: Record<string, unknown>): void {
    this.log('error', message, metadata);
  }

  setScanId(scanId: string): void {
    this.scanId = scanId;
  }
}

