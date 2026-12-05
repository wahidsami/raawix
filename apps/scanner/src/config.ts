export const config = {
  port: process.env.PORT ? parseInt(process.env.PORT, 10) : 3001,
  apiKey: process.env.API_KEY || '',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  reportUiOrigin: process.env.REPORT_UI_ORIGIN || 'http://localhost:5173',
  // Password reset (forgot/reset flow)
  passwordResetExpiryMs: parseInt(process.env.PASSWORD_RESET_EXPIRY_MS || '3600000', 10), // 1 hour
  // Resend (optional; if unset, welcome and reset emails are skipped)
  resendApiKey: process.env.RESEND_API_KEY || '',
  resendFromEmail: process.env.RESEND_FROM_EMAIL || 'noreply@example.com',
  publicAssessment: {
    maxPages: parseInt(process.env.PUBLIC_ASSESSMENT_MAX_PAGES || '5', 10),
    maxDepth: parseInt(process.env.PUBLIC_ASSESSMENT_MAX_DEPTH || '1', 10),
    pageTimeoutMs: parseInt(process.env.PUBLIC_ASSESSMENT_PAGE_TIMEOUT_MS || '25000', 10),
    totalTimeoutMs: parseInt(process.env.PUBLIC_ASSESSMENT_TOTAL_TIMEOUT_MS || '180000', 10),
    rateLimitMax: parseInt(process.env.PUBLIC_ASSESSMENT_RATE_LIMIT_MAX || '5', 10),
    maxActiveQueue: parseInt(process.env.PUBLIC_ASSESSMENT_MAX_ACTIVE_QUEUE || '20', 10),
    duplicateWindowMs: parseInt(process.env.PUBLIC_ASSESSMENT_DUPLICATE_WINDOW_MS || '1800000', 10),
    maxAttachmentBytes: parseInt(process.env.PUBLIC_ASSESSMENT_MAX_ATTACHMENT_BYTES || String(15 * 1024 * 1024), 10),
    downloadTokenTtlMs: parseInt(process.env.PUBLIC_ASSESSMENT_DOWNLOAD_TTL_MS || String(7 * 24 * 60 * 60 * 1000), 10),
    resendWebhookSecret: process.env.RESEND_WEBHOOK_SECRET || '',
    turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY || '',
    publicPortalUrl: process.env.PUBLIC_ASSESSMENT_PORTAL_URL || '',
  },
  maxConcurrentScans: parseInt(process.env.MAX_CONCURRENT_SCANS || '5', 10),
  outputDir: process.env.OUTPUT_DIR || './output',
  allowedPorts: process.env.ALLOWED_PORTS
    ? process.env.ALLOWED_PORTS.split(',').map((p) => parseInt(p.trim(), 10))
    : [80, 443], // Default to web-safe ports only
  allowLocalhost: process.env.ALLOW_LOCALHOST === 'true', // Default false (must be explicitly enabled)
  rateLimit: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: parseInt(process.env.RATE_LIMIT_MAX || '200', 10), // limit each IP to 200 requests per windowMs (increased for development)
  },
  quotas: {
    maxPagesHardLimit: parseInt(process.env.MAX_PAGES_HARD_LIMIT || '500', 10), // Updated for large government sites
    maxDepthHardLimit: parseInt(process.env.MAX_DEPTH_HARD_LIMIT || '20', 10), // Max depth cap (increased for complex sites)
    maxRuntimeMs: parseInt(process.env.MAX_RUNTIME_MS || '10800000', 10), // 180 minutes (3 HOURS - plenty of time for large government sites!)
    sequentialPageTimeoutMs: parseInt(process.env.SEQUENTIAL_PAGE_TIMEOUT_MS || '120000', 10),
    sequentialScanMinRuntimeMs: parseInt(process.env.SEQUENTIAL_SCAN_MIN_RUNTIME_MS || '600000', 10),
  },
  // Dynamic settings (can be overridden via API/Settings page)
  getDynamicQuotas: async () => {
    try {
      const { getScannerSettings } = await import('./config/scanner-settings.js');
      const settings = await getScannerSettings();
      return {
        maxPages: settings.maxPages,
        maxDepth: settings.maxDepth,
        maxRuntimeMs: (settings as any).maxRuntimeMinutes ? (settings as any).maxRuntimeMinutes * 60 * 1000 : settings.maxRuntimeMs, // Convert minutes to ms
      };
    } catch {
      // Fallback to static values if settings module not available
      return {
        maxPages: config.quotas.maxPagesHardLimit,
        maxDepth: config.quotas.maxDepthHardLimit,
        maxRuntimeMs: config.quotas.maxRuntimeMs,
      };
    }
  },
  urlPolicy: {
    sameOriginOnly: process.env.SAME_ORIGIN_ONLY === 'true',
    allowedOrigins: process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim())
      : [],
  },
  audit: {
    enabled: process.env.AUDIT_LOGGING !== 'false',
    logDir: process.env.AUDIT_LOG_DIR || './logs',
  },
  artifacts: {
    // Keep a11y snapshot generation enabled by default for backward compatibility.
    // Can be disabled to reduce output size once semantic coverage is sufficient.
    writeA11ySnapshot: process.env.WRITE_A11Y_SNAPSHOT !== 'false',
  },
  feedback: {
    enabled: process.env.WIDGET_FEEDBACK_ENABLED !== 'false',
    dir: process.env.WIDGET_FEEDBACK_DIR || '_feedback',
  },
  raawi: {
    enabled: process.env.RAAWI_AGENT_ENABLED !== 'false', // Default enabled to preserve current deployments unless explicitly disabled
    execution: {
      enabled: process.env.RAAWI_EXECUTION_AGENT_ENABLED === 'true', // Default off for safe rollout
      enableNonLoginGoals: process.env.RAAWI_EXECUTION_NON_LOGIN_ENABLED === 'true', // Default off for safe rollout
      loginUsername: process.env.RAAWI_AGENT_LOGIN_USERNAME || '',
      loginPassword: process.env.RAAWI_AGENT_LOGIN_PASSWORD || '',
      searchQuery: process.env.RAAWI_AGENT_SEARCH_QUERY || 'accessibility',
      navigateTarget:
        process.env.RAAWI_AGENT_NAVIGATE_TARGET ||
        '/contact',
      formDefaults: {
        name: process.env.RAAWI_AGENT_FORM_NAME || 'Raawi QA',
        email: process.env.RAAWI_AGENT_FORM_EMAIL || 'qa@raawi.local',
        message:
          process.env.RAAWI_AGENT_FORM_MESSAGE ||
          'Automated semantic agent test message.',
      },
    },
  },
  auth: {
    credentialEncryptionKey: process.env.AUTH_CREDENTIAL_ENCRYPTION_KEY || '',
  },
  retention: {
    enabled: process.env.SCAN_RETENTION_ENABLED !== 'false',
    days: parseInt(process.env.SCAN_RETENTION_DAYS || '7', 10), // Default 7 days
  },
  reportEvidence: {
    retentionDays: Math.max(1, parseInt(process.env.REPORT_EVIDENCE_RETENTION_DAYS || '180', 10)),
  },
  vision: {
    enabled: process.env.VISION_ENABLED !== 'false', // Default enabled
    ocrEnabled: process.env.VISION_OCR_ENABLED === 'true', // Default disabled
    maxCandidatesPerPage: parseInt(process.env.VISION_MAX_CANDIDATES_PER_PAGE || '80', 10),
  },
  aiProvider: (process.env.AI_PROVIDER || '').trim().toLowerCase() as 'openai' | 'gemini' | '',
  gemini: {
    enabled: process.env.GEMINI_ENABLED === 'true', // Default disabled
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    maxChars: parseInt(process.env.GEMINI_MAX_CHARS || '4000', 10),
    maxImageBytes: parseInt(process.env.GEMINI_MAX_IMAGE_BYTES || '10485760', 10), // 10MB default
    maxImagesPerScan: parseInt(process.env.GEMINI_MAX_IMAGES_PER_SCAN || '50', 10), // Rate limit per scan
    maxRequestsPerScan: parseInt(process.env.GEMINI_MAX_REQUESTS_PER_SCAN || '15', 10), // Hard ceiling on total Gemini calls per scan
    maxRequestsPerMinute: parseInt(process.env.GEMINI_MAX_REQUESTS_PER_MINUTE || '15', 10), // Process-wide rolling 60s request limit
    requestTimeoutMs: parseInt(process.env.GEMINI_REQUEST_TIMEOUT_MS || '15000', 10), // Bounded request timeout in ms (default 15s)
    maxRetries: parseInt(process.env.GEMINI_MAX_RETRIES || '2', 10), // Max retry attempts for retryable errors
    baseDelayMs: parseInt(process.env.GEMINI_BASE_DELAY_MS || '1000', 10), // Base backoff in ms
    maxDelayMs: parseInt(process.env.GEMINI_MAX_DELAY_MS || '5000', 10), // Max single backoff delay
    maxRetryBudgetMs: parseInt(process.env.GEMINI_MAX_RETRY_BUDGET_MS || '10000', 10), // Max total backoff time per scan
  },
  tts: {
    geminiApiKey: (process.env.GEMINI_TTS_API_KEY || process.env.GEMINI_API_KEY || '').trim(),
    geminiModel: (process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts').trim(),
    geminiVoice: (process.env.GEMINI_TTS_VOICE || 'Kore').trim(),
    timeoutMs: parseInt(process.env.GEMINI_TTS_TIMEOUT_MS || '12000', 10),
    maxChars: parseInt(process.env.GEMINI_TTS_MAX_CHARS || '2000', 10),
  },
  agent: {
    enabled: process.env.AGENT_ENABLED !== 'false', // Default enabled
    maxSteps: parseInt(process.env.AGENT_MAX_STEPS || '50', 10),
    maxMs: parseInt(process.env.AGENT_MAX_MS || '10000', 10),
    probesEnabled: process.env.AGENT_PROBES_ENABLED !== 'false', // Default enabled
  },
  openai: {
    enabled: process.env.OPENAI_ENABLED !== 'false', // Default enabled
    apiKey: process.env.OPENAI_API_KEY || '',
    // Default text model for translation/report text.
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    // Default multimodal model for OCR/image descriptions.
    visionModel: process.env.OPENAI_VISION_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini',
    maxChars: parseInt(process.env.OPENAI_MAX_CHARS || '4000', 10),
    maxImageBytes: parseInt(process.env.OPENAI_MAX_IMAGE_BYTES || '10485760', 10),
    maxImagesPerScan: parseInt(process.env.OPENAI_MAX_IMAGES_PER_SCAN || '50', 10),
    maxRequestsPerScan: parseInt(process.env.OPENAI_MAX_REQUESTS_PER_SCAN || '15', 10), // Ceiling on total OpenAI calls per scan
    maxRequestsPerMinute: parseInt(process.env.OPENAI_MAX_REQUESTS_PER_MINUTE || '60', 10), // Rolling 60s request limit
    requestTimeoutMs: parseInt(process.env.OPENAI_REQUEST_TIMEOUT_MS || '15000', 10),
    maxRetries: parseInt(process.env.OPENAI_MAX_RETRIES || '2', 10),
    baseDelayMs: parseInt(process.env.OPENAI_BASE_DELAY_MS || '1000', 10),
    maxDelayMs: parseInt(process.env.OPENAI_MAX_DELAY_MS || '5000', 10),
    maxRetryBudgetMs: parseInt(process.env.OPENAI_MAX_RETRY_BUDGET_MS || '10000', 10),
    // Removed hidden gate: active by default when OpenAI is enabled or selected, unless explicitly set to 'false'
    visionElementEnrichment: process.env.OPENAI_VISION_ELEMENT_ENRICHMENT !== 'false',
  },
  agentAnalyst: {
    enabled: process.env.AGENT_ANALYST_ENABLED !== 'false', // Default enabled
    maxPagesPerScan: parseInt(process.env.AGENT_ANALYST_MAX_PAGES || '10', 10),
    maxIssuesPerPage: parseInt(process.env.AGENT_ANALYST_MAX_ISSUES || '20', 10),
    cacheTtlMs: parseInt(process.env.AGENT_ANALYST_CACHE_TTL_MS || '604800000', 10), // 7d
  },
  database: {
    url: process.env.DATABASE_URL || '',
    enabled: !!process.env.DATABASE_URL, // Only enabled if DATABASE_URL is set
  },
};

/**
 * Validates the configured AI provider at startup.
 * Throws or returns an error if an invalid or unconfigured provider is selected.
 */
export function validateAiProviderConfig(throwOnError = true): { valid: boolean; error?: string } {
  const provider = config.aiProvider;
  if (!provider) {
    return { valid: true };
  }

  if (provider === 'gemini') {
    if (!config.gemini.apiKey) {
      const error = 'AI_PROVIDER is set to "gemini", but GEMINI_API_KEY is not configured';
      if (throwOnError) throw new Error(error);
      return { valid: false, error };
    }
    if (!config.gemini.enabled) {
      const error = 'AI_PROVIDER is set to "gemini", but Gemini is disabled in configuration';
      if (throwOnError) throw new Error(error);
      return { valid: false, error };
    }
    return { valid: true };
  }

  if (provider === 'openai') {
    if (!config.openai.apiKey) {
      const error = 'AI_PROVIDER is set to "openai", but OPENAI_API_KEY is not configured';
      if (throwOnError) throw new Error(error);
      return { valid: false, error };
    }
    if (!config.openai.enabled) {
      const error = 'AI_PROVIDER is set to "openai", but OpenAI is disabled in configuration';
      if (throwOnError) throw new Error(error);
      return { valid: false, error };
    }
    return { valid: true };
  }

  const error = `Unsupported AI_PROVIDER: "${provider}". Supported providers are "openai" and "gemini".`;
  if (throwOnError) throw new Error(error);
  return { valid: false, error };
}
