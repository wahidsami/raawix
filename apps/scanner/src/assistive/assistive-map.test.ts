import { describe, it, expect, vi, beforeEach } from 'vitest';
import { JSDOM } from 'jsdom';
import { AssistiveMapGenerator } from './assistive-map-generator.js';
import { VisionAnalyzer } from '../vision/analyzer.js';
import { config } from '../config.js';
import { GeminiVisionProvider } from '../vision/gemini-provider.js';
import { OpenAIVisionProvider } from '../vision/openai-vision-provider.js';
import { imageCache } from './image-cache.js';
import type { PageArtifact, VisionFinding } from '@raawi-x/core';
import dashboardRouter from '../api/dashboard.js';
import * as dbClient from '../db/client.js';
import type { Request, Response } from 'express';

describe('Assistive Map Selector Generation', () => {
  const generator = new AssistiveMapGenerator();

  it('generates unique selector for elements with unique ID', () => {
    const dom = new JSDOM(`
      <html>
        <body>
          <button id="submit-btn">Submit</button>
        </body>
      </html>
    `);
    const btn = dom.window.document.getElementById('submit-btn')!;
    const sel = generator.generateSelector(btn, dom.window.document);
    expect(sel).toBe('#submit-btn');
    expect(dom.window.document.querySelectorAll(sel).length).toBe(1);
  });

  it('generates unique selector for elements with data-testid', () => {
    const dom = new JSDOM(`
      <html>
        <body>
          <button data-testid="checkout-button">Checkout</button>
        </body>
      </html>
    `);
    const btn = dom.window.document.querySelector('[data-testid="checkout-button"]')!;
    const sel = generator.generateSelector(btn, dom.window.document);
    expect(sel).toBe('[data-testid="checkout-button"]');
    expect(dom.window.document.querySelectorAll(sel).length).toBe(1);
  });

  it('generates unique selector using href for links with unique URLs', () => {
    const dom = new JSDOM(`
      <html>
        <body>
          <a href="/terms">Terms</a>
          <a href="/privacy">Privacy</a>
        </body>
      </html>
    `);
    const privacy = dom.window.document.querySelector('a[href="/privacy"]')!;
    const sel = generator.generateSelector(privacy, dom.window.document);
    expect(sel).toBe('a[href="/privacy"]');
    expect(dom.window.document.querySelectorAll(sel).length).toBe(1);
  });

  it('differentiates repeated identical links via hierarchical nth-of-type paths', () => {
    const dom = new JSDOM(`
      <html>
        <body>
          <div class="card">
            <a href="/learn-more">Learn more</a>
          </div>
          <div class="card">
            <a href="/learn-more">Learn more</a>
          </div>
        </body>
      </html>
    `);
    const links = dom.window.document.querySelectorAll('a');
    expect(links.length).toBe(2);

    const sel0 = generator.generateSelector(links[0], dom.window.document);
    const sel1 = generator.generateSelector(links[1], dom.window.document);

    expect(sel0).not.toBe(sel1);
    expect(dom.window.document.querySelectorAll(sel0).length).toBe(1);
    expect(dom.window.document.querySelectorAll(sel0)[0]).toBe(links[0]);
    expect(dom.window.document.querySelectorAll(sel1).length).toBe(1);
    expect(dom.window.document.querySelectorAll(sel1)[0]).toBe(links[1]);
  });

  it('provides safe fallback when unique selector cannot be formed without context', () => {
    const dom = new JSDOM(`
      <div>
        <span>First</span>
        <span>Second</span>
      </div>
    `);
    const spans = dom.window.document.querySelectorAll('span');
    const sel = generator.generateSelector(spans[1], dom.window.document);
    expect(sel).toBeTruthy();
    expect(dom.window.document.querySelectorAll(sel).length).toBe(1);
  });
});

describe('Assistive Map API Endpoint (GET /api/assistive-maps/:id)', () => {
  // Find the route handlers from dashboard router stack
  const routeLayer: any = dashboardRouter.stack.find(
    (layer: any) => layer.route && layer.route.path === '/assistive-maps/:id'
  );

  const handlers = routeLayer?.route?.stack?.map((s: any) => s.handle) || [];
  const authMiddleware = handlers[0];
  const routeHandler = handlers[1];

  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockReq = {
      headers: {},
      params: {},
    };
    mockRes = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
  });

  it('verifies requireAuth is attached to the route', () => {
    const nextFn = vi.fn();
    mockReq.headers = {}; // No Authorization header
    authMiddleware(mockReq as Request, mockRes as Response, nextFn);

    expect(nextFn).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith({ error: 'No token provided' });
  });

  it('returns 503 when database client is unavailable', async () => {
    vi.spyOn(dbClient, 'getPrismaClient').mockResolvedValue(null as any);
    mockReq.params = { id: '11111111-1111-1111-1111-111111111111' };

    await routeHandler(mockReq as Request, mockRes as Response);

    expect(mockRes.status).toHaveBeenCalledWith(503);
    expect(mockRes.json).toHaveBeenCalledWith({ error: 'Database not available' });
  });

  it('returns 404 when ID is invalid format', async () => {
    const mockPrisma = {
      assistiveMap: { findFirst: vi.fn() },
    };
    vi.spyOn(dbClient, 'getPrismaClient').mockResolvedValue(mockPrisma as any);
    mockReq.params = { id: 'not-a-valid-uuid' };

    await routeHandler(mockReq as Request, mockRes as Response);

    expect(mockRes.status).toHaveBeenCalledWith(404);
    expect(mockRes.json).toHaveBeenCalledWith({ error: 'Assistive map not found' });
    expect(mockPrisma.assistiveMap.findFirst).not.toHaveBeenCalled();
  });

  it('returns 404 when map is not found in database', async () => {
    const mockPrisma = {
      assistiveMap: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    vi.spyOn(dbClient, 'getPrismaClient').mockResolvedValue(mockPrisma as any);
    mockReq.params = { id: '00000000-0000-0000-0000-000000000000' };

    await routeHandler(mockReq as Request, mockRes as Response);

    expect(mockRes.status).toHaveBeenCalledWith(404);
    expect(mockRes.json).toHaveBeenCalledWith({ error: 'Assistive map not found' });
  });

  it('returns 200 with formatted map when found by ID or pageVersionId', async () => {
    const mockMapRecord = {
      id: '22222222-2222-2222-2222-222222222222',
      pageVersionId: '33333333-3333-3333-3333-333333333333',
      json: {
        labelOverrides: {},
        imageDescriptions: {},
        actionIntents: {
          'a[href="/privacy"]': {
            selector: 'a[href="/privacy"]',
            intent: 'Open link',
            description: 'Open link: Privacy Policy',
            confidence: 'high',
            source: 'dom',
          },
        },
      },
      confidenceSummary: {
        labelOverrides: { high: 0, medium: 0, low: 0 },
        imageDescriptions: { high: 0, medium: 0, low: 0 },
        actionIntents: { high: 1, medium: 0, low: 0 },
      },
      createdAt: new Date('2026-10-20T10:00:00Z'),
      updatedAt: new Date('2026-10-20T10:05:00Z'),
      pageVersion: {
        siteId: '44444444-4444-4444-4444-444444444444',
        canonicalUrl: 'https://example.com/test',
        finalUrl: 'https://example.com/test',
        fingerprintHash: 'hash123',
        scanId: 'scan_123',
        generatedAt: new Date('2026-10-20T09:59:00Z'),
        site: {
          domain: 'example.com',
        },
      },
    };

    const mockPrisma = {
      assistiveMap: { findFirst: vi.fn().mockResolvedValue(mockMapRecord) },
    };
    vi.spyOn(dbClient, 'getPrismaClient').mockResolvedValue(mockPrisma as any);
    mockReq.params = { id: '22222222-2222-2222-2222-222222222222' };

    await routeHandler(mockReq as Request, mockRes as Response);

    expect(mockRes.json).toHaveBeenCalled();
    const responseData = (mockRes.json as any).mock.calls[0][0];
    expect(responseData.map).toBeDefined();
    expect(responseData.map.id).toBe('22222222-2222-2222-2222-222222222222');
    expect(responseData.map.pageVersionId).toBe('33333333-3333-3333-3333-333333333333');
    expect(responseData.map.domain).toBe('example.com');
    expect(responseData.map.data.actionIntents['a[href="/privacy"]']).toBeDefined();
    expect(responseData.map.confidenceSummary.totals.high).toBe(1);
  });
});

describe('Vision AI Provider Selection & Provenance in AssistiveMapGenerator', () => {
  it('instantiates GeminiVisionProvider when GEMINI_ENABLED=true and GEMINI_API_KEY is configured', () => {
    const origGemini = { ...config.gemini };
    const origOpenai = { ...config.openai };

    try {
      config.gemini.enabled = true;
      config.gemini.apiKey = 'ai-test-key-mock';
      config.openai.enabled = false;
      config.openai.apiKey = '';

      const generator = new AssistiveMapGenerator('test-scan-gemini');
      const provider = (generator as any).geminiProvider;

      expect(provider).toBeInstanceOf(GeminiVisionProvider);
    } finally {
      config.gemini.enabled = origGemini.enabled;
      config.gemini.apiKey = origGemini.apiKey;
      config.openai.enabled = origOpenai.enabled;
      config.openai.apiKey = origOpenai.apiKey;
    }
  });

  it('falls back to OpenAIVisionProvider when Gemini is disabled but OpenAI is enabled', () => {
    const origGemini = { ...config.gemini };
    const origOpenai = { ...config.openai };

    try {
      config.gemini.enabled = false;
      config.gemini.apiKey = '';
      config.openai.enabled = true;
      config.openai.apiKey = 'sk-mock-key';

      const generator = new AssistiveMapGenerator('test-scan-openai');
      const provider = (generator as any).geminiProvider;

      expect(provider).toBeInstanceOf(OpenAIVisionProvider);
    } finally {
      config.gemini.enabled = origGemini.enabled;
      config.gemini.apiKey = origGemini.apiKey;
      config.openai.enabled = origOpenai.enabled;
      config.openai.apiKey = origOpenai.apiKey;
    }
  });

  it('leaves provider undefined when neither provider is configured', () => {
    const origGemini = { ...config.gemini };
    const origOpenai = { ...config.openai };

    try {
      config.gemini.enabled = false;
      config.gemini.apiKey = '';
      config.openai.enabled = false;
      config.openai.apiKey = '';

      const generator = new AssistiveMapGenerator('test-scan-none');
      const provider = (generator as any).geminiProvider;

      expect(provider).toBeUndefined();
    } finally {
      config.gemini.enabled = origGemini.enabled;
      config.gemini.apiKey = origGemini.apiKey;
      config.openai.enabled = origOpenai.enabled;
      config.openai.apiKey = origOpenai.apiKey;
    }
  });

  it('explicit AI_PROVIDER=openai selects OpenAIVisionProvider and ignores Gemini even if configured', () => {
    const origProvider = config.aiProvider;
    const origGemini = { ...config.gemini };
    const origOpenai = { ...config.openai };

    try {
      config.aiProvider = 'openai';
      config.openai.enabled = true;
      config.openai.apiKey = 'sk-mock-valid-openai-key';
      config.gemini.enabled = true;
      config.gemini.apiKey = 'mock-valid-gemini-key';

      const generator = new AssistiveMapGenerator('test-scan-openai-explicit');
      const provider = (generator as any).geminiProvider;

      expect(provider).toBeInstanceOf(OpenAIVisionProvider);
      expect(provider).not.toBeInstanceOf(GeminiVisionProvider);
      expect((generator as any).getEffectiveProviderName()).toBe('openai');
    } finally {
      config.aiProvider = origProvider;
      config.gemini.enabled = origGemini.enabled;
      config.gemini.apiKey = origGemini.apiKey;
      config.openai.enabled = origOpenai.enabled;
      config.openai.apiKey = origOpenai.apiKey;
    }
  });

  it('explicit AI_PROVIDER=gemini selects GeminiVisionProvider and ignores OpenAI even if configured', () => {
    const origProvider = config.aiProvider;
    const origGemini = { ...config.gemini };
    const origOpenai = { ...config.openai };

    try {
      config.aiProvider = 'gemini';
      config.openai.enabled = true;
      config.openai.apiKey = 'sk-mock-valid-openai-key';
      config.gemini.enabled = true;
      config.gemini.apiKey = 'mock-valid-gemini-key';

      const generator = new AssistiveMapGenerator('test-scan-gemini-explicit');
      const provider = (generator as any).geminiProvider;

      expect(provider).toBeInstanceOf(GeminiVisionProvider);
      expect(provider).not.toBeInstanceOf(OpenAIVisionProvider);
      expect((generator as any).getEffectiveProviderName()).toBe('gemini');
    } finally {
      config.aiProvider = origProvider;
      config.gemini.enabled = origGemini.enabled;
      config.gemini.apiKey = origGemini.apiKey;
      config.openai.enabled = origOpenai.enabled;
      config.openai.apiKey = origOpenai.apiKey;
    }
  });

  it('explicit AI_PROVIDER=openai throws clear actionable error when OpenAI credentials are missing', () => {
    const origProvider = config.aiProvider;
    const origOpenai = { ...config.openai };

    try {
      config.aiProvider = 'openai';
      config.openai.apiKey = '';

      expect(() => new AssistiveMapGenerator('test-scan-missing-openai')).toThrow(
        'AI_PROVIDER is set to "openai", but OPENAI_API_KEY is not configured'
      );
    } finally {
      config.aiProvider = origProvider;
      config.openai.apiKey = origOpenai.apiKey;
    }
  });

  it('explicit AI_PROVIDER=gemini throws clear actionable error when Gemini credentials are missing', () => {
    const origProvider = config.aiProvider;
    const origGemini = { ...config.gemini };

    try {
      config.aiProvider = 'gemini';
      config.gemini.apiKey = '';

      expect(() => new AssistiveMapGenerator('test-scan-missing-gemini')).toThrow(
        'AI_PROVIDER is set to "gemini", but GEMINI_API_KEY is not configured'
      );
    } finally {
      config.aiProvider = origProvider;
      config.gemini.apiKey = origGemini.apiKey;
    }
  });

  it('unsupported AI_PROVIDER throws clear actionable error', () => {
    const origProvider = config.aiProvider;

    try {
      (config as any).aiProvider = 'unsupported-provider';

      expect(() => new AssistiveMapGenerator('test-scan-invalid-prov')).toThrow(
        'Unsupported AI_PROVIDER: "unsupported-provider". Supported providers are "openai" and "gemini".'
      );
    } finally {
      config.aiProvider = origProvider;
    }
  });

  it('VisionAnalyzer respects explicit AI_PROVIDER=openai and AI_PROVIDER=gemini', () => {
    const origProvider = config.aiProvider;
    const origGemini = { ...config.gemini };
    const origOpenai = { ...config.openai };

    try {
      // 1. OpenAI explicit
      config.aiProvider = 'openai';
      config.openai.enabled = true;
      config.openai.apiKey = 'sk-mock-key';
      imageCache.clear();
      config.openai.visionElementEnrichment = true;
      config.gemini.enabled = true;
      config.gemini.apiKey = 'mock-key';

      const analyzerOpenAI = new VisionAnalyzer('test-scan-analyzer-openai');
      expect((analyzerOpenAI as any).providerName).toBe('openai');
      expect((analyzerOpenAI as any).geminiProvider).toBeInstanceOf(OpenAIVisionProvider);

      // 2. Gemini explicit
      config.aiProvider = 'gemini';
      const analyzerGemini = new VisionAnalyzer('test-scan-analyzer-gemini');
      expect((analyzerGemini as any).providerName).toBe('gemini');
      expect((analyzerGemini as any).geminiProvider).toBeInstanceOf(GeminiVisionProvider);

      // 3. OpenAI missing key
      config.aiProvider = 'openai';
      config.openai.apiKey = '';
      expect(() => new VisionAnalyzer('test-scan-err')).toThrow(
        'AI_PROVIDER is set to "openai", but OPENAI_API_KEY is not configured'
      );
    } finally {
      config.aiProvider = origProvider;
      config.gemini.enabled = origGemini.enabled;
      config.gemini.apiKey = origGemini.apiKey;
      config.openai.enabled = origOpenai.enabled;
      config.openai.apiKey = origOpenai.apiKey;
      config.openai.visionElementEnrichment = origOpenai.visionElementEnrichment;
    }
  });

  it('preserves OpenAI provenance in generated AssistiveMap imageDescriptions and telemetry', async () => {
    const mockOpenaiProvider = {
      describeElement: vi.fn().mockResolvedValue({
        description: 'A blue submit button with an arrow icon.',
        rawResponse: { id: 'resp-123' },
      }),
    };

    // Inject mock OpenAI provider via constructor
    const generator = new AssistiveMapGenerator('test-scan-prov-openai', mockOpenaiProvider as any);
    (generator as any).providerName = 'openai';

    const mockArtifact: PageArtifact = {
      pageNumber: 1,
      url: 'https://example.com/demo',
      htmlPath: '/dummy/demo.html',
      html: `
        <html>
          <body>
            <img src="https://example.com/logo.png" alt="" width="150" height="150" id="brand-logo">
          </body>
        </html>
      `,
      screenshotPath: '/dummy/screenshot.png',
    };

    const { map } = await generator.generateAssistiveMap(mockArtifact, []);

    const imageEntry = map.imageDescriptions['#brand-logo'];
    expect(imageEntry).toBeDefined();
    expect(imageEntry.alt).toBe('A blue submit button with an arrow icon.');
    expect(imageEntry.source).toBe('openai');
    expect(imageEntry.confidence).toBe('medium');
    expect(map.providerTelemetry?.provider).toBe('openai');
    expect(map.providerTelemetry?.imageDescriptionsAttempted).toBe(1);
    expect(map.providerTelemetry?.imageDescriptionsSucceeded).toBe(1);
  });

  it('preserves OpenAI provenance in labelOverrides when Layer 2 evidence is from OpenAI', async () => {
    const generator = new AssistiveMapGenerator('test-scan-prov-l2');

    const mockArtifact: PageArtifact = {
      pageNumber: 1,
      url: 'https://example.com/demo',
      htmlPath: '/dummy/demo.html',
      html: `
        <html>
          <body>
            <button id="icon-search-btn"></button>
          </body>
        </html>
      `,
      screenshotPath: '/dummy/screenshot.png',
    };

    const visionFindings: VisionFinding[] = [
      {
        id: 'finding-1',
        pageNumber: 1,
        url: 'https://example.com/demo',
        kind: 'icon_button_unlabeled',
        confidence: 'medium',
        bbox: { x: 10, y: 10, width: 30, height: 30 },
        correlatedSelector: '#icon-search-btn',
        detectedText: '',
        evidence: [],
        suggestedWcagIds: ['4.1.2'],
        evidenceJson: {
          geminiDescription: {
            candidates: [
              {
                content: {
                  parts: [{ text: 'Search catalog' }],
                },
              },
            ],
          },
          descriptionDiagnostics: {
            provider: 'openai',
            operation: 'describe_element',
            status: 'ok',
            incorporated: true,
          },
        },
      },
    ];

    const { map } = await generator.generateAssistiveMap(mockArtifact, visionFindings);

    const labelEntry = map.labelOverrides['#icon-search-btn'];
    expect(labelEntry).toBeDefined();
    expect(labelEntry.label).toBe('Search catalog');
    expect(labelEntry.source).toBe('openai');
    expect(labelEntry.confidence).toBe('medium');
  });

  it('OpenAIVisionProvider error sanitization redacts secret tokens and API keys', () => {
    const provider = new OpenAIVisionProvider();
    const sensitiveError = new Error('HTTP 401 Unauthorized for sk-abcdef1234567890abcdef12345 with Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.xyz');
    const sanitized = (provider as any).sanitizeError(sensitiveError);

    expect(sanitized).not.toContain('sk-abcdef1234567890abcdef12345');
    expect(sanitized).toContain('[REDACTED_API_KEY]');
    expect(sanitized).not.toContain('Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.xyz');
    expect(sanitized).toContain('Bearer [REDACTED_TOKEN]');
  });

  it('AssistiveMapGenerator enforces explicit AI_PROVIDER=openai and validates missing keys', async () => {
    const origConfig = { ...config.openai };
    const origAiProvider = config.aiProvider;
    try {
      config.aiProvider = 'openai';
      config.openai.apiKey = '';
      expect(() => new AssistiveMapGenerator()).toThrowError(/AI_PROVIDER is set to "openai", but OPENAI_API_KEY is not configured/);
      expect(() => new VisionAnalyzer()).toThrowError(/AI_PROVIDER is set to "openai", but OPENAI_API_KEY is not configured/);
    } finally {
      config.openai = { ...origConfig };
      config.aiProvider = origAiProvider;
    }
  });

  it('AssistiveMapGenerator enforces explicit AI_PROVIDER=gemini and validates missing keys', async () => {
    const origConfig = { ...config.gemini };
    const origAiProvider = config.aiProvider;
    try {
      config.aiProvider = 'gemini';
      config.gemini.apiKey = '';
      expect(() => new AssistiveMapGenerator()).toThrowError(/AI_PROVIDER is set to "gemini", but GEMINI_API_KEY is not configured/);
      expect(() => new VisionAnalyzer()).toThrowError(/AI_PROVIDER is set to "gemini", but GEMINI_API_KEY is not configured/);
    } finally {
      config.gemini = { ...origConfig };
      config.aiProvider = origAiProvider;
    }
  });

  it('generates image alt text with OpenAI when AI_PROVIDER=openai', async () => {
    const origOpenai = { ...config.openai };
    const origAiProvider = config.aiProvider;
    try {
      config.aiProvider = 'openai';
      config.openai.enabled = true;
      config.openai.apiKey = 'sk-mock-key';
      imageCache.clear();

      const mockProvider: any = {
        providerName: 'openai',
        describeElement: vi.fn().mockResolvedValue({
          description: 'A blue delivery truck illustration.',
          confidence: 'medium',
          rawResponse: { status: 200 },
        }),
      };

      const generator = new AssistiveMapGenerator('scan-openai-map', mockProvider);

      const mockArtifact: PageArtifact = {
        pageNumber: 1,
        url: 'https://example.com/shop',
        htmlPath: '/dummy/shop.html',
        html: `
          <html>
            <body>
              <img id="delivery-icon" src="/icons/delivery.png">
            </body>
          </html>
        `,
        screenshotPath: '/dummy/screenshot.png',
      };

      const { map } = await generator.generateAssistiveMap(mockArtifact, []);

      expect(map.providerTelemetry?.provider).toBe('openai');
      expect(map.imageDescriptions['#delivery-icon']).toBeDefined();
      expect(map.imageDescriptions['#delivery-icon'].alt).toBe('A blue delivery truck illustration.');
      expect(map.imageDescriptions['#delivery-icon'].source).toBe('openai');
      expect(map.providerTelemetry?.imageDescriptionsSucceeded).toBe(1);
    } finally {
      config.openai = { ...origOpenai };
      config.aiProvider = origAiProvider;
    }
  });
});

