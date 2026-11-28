import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OpenAIVisionProvider } from './openai-vision-provider.js';
import { openaiBudgetTracker } from './openai-budget.js';
import { config, validateAiProviderConfig } from '../config.js';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

describe('Mission 02 — OpenAI Vision Provider & AI Provider Harmonization', () => {
  const origOpenai = { ...config.openai };
  const origGemini = { ...config.gemini };
  const origAiProvider = config.aiProvider;
  const testDir = join(process.cwd(), 'scratch', 'test-openai-vision');
  const dummyImagePath = join(testDir, 'sample-element.png');

  beforeEach(async () => {
    vi.clearAllMocks();
    openaiBudgetTracker.reset();
    await mkdir(testDir, { recursive: true });
    // Write a dummy 100-byte file
    await writeFile(dummyImagePath, Buffer.alloc(100, 0x42));
  });

  afterEach(async () => {
    config.openai = { ...origOpenai };
    config.gemini = { ...origGemini };
    config.aiProvider = origAiProvider;
    openaiBudgetTracker.reset();
    try {
      await rm(testDir, { recursive: true, force: true });
    } catch {}
  });

  describe('Configuration & Startup Validation (validateAiProviderConfig)', () => {
    it('passes when AI_PROVIDER is empty string (legacy fallback)', () => {
      config.aiProvider = '';
      expect(() => validateAiProviderConfig()).not.toThrow();
    });

    it('passes when AI_PROVIDER is "openai" and OPENAI_API_KEY is configured', () => {
      config.aiProvider = 'openai';
      config.openai.apiKey = 'sk-mock-valid-openai-key-12345';
      config.openai.enabled = true;
      expect(() => validateAiProviderConfig()).not.toThrow();
    });

    it('throws descriptive error when AI_PROVIDER is "openai" but OPENAI_API_KEY is missing', () => {
      config.aiProvider = 'openai';
      config.openai.apiKey = '';
      config.openai.enabled = true;
      expect(() => validateAiProviderConfig()).toThrowError(
        /AI_PROVIDER is set to "openai", but OPENAI_API_KEY is not configured/
      );
    });

    it('passes when AI_PROVIDER is "gemini" and GEMINI_API_KEY is configured', () => {
      config.aiProvider = 'gemini';
      config.gemini.apiKey = 'AIzaSy-mock-gemini-key';
      config.gemini.enabled = true;
      expect(() => validateAiProviderConfig()).not.toThrow();
    });

    it('throws descriptive error when AI_PROVIDER is "gemini" but GEMINI_API_KEY is missing', () => {
      config.aiProvider = 'gemini';
      config.gemini.apiKey = '';
      config.gemini.enabled = true;
      expect(() => validateAiProviderConfig()).toThrowError(
        /AI_PROVIDER is set to "gemini", but GEMINI_API_KEY is not configured/
      );
    });

    it('throws descriptive error when AI_PROVIDER is an unsupported provider', () => {
      config.aiProvider = 'anthropic' as any;
      expect(() => validateAiProviderConfig()).toThrowError(
        /Unsupported AI_PROVIDER: "anthropic"\. Supported providers are "openai" and "gemini"\./
      );
    });
  });

  describe('Responses API Execution & Payload Contract', () => {
    it('executes extractText using responses.create format and extracts text', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;

      const mockResponsesCreate = vi.fn().mockResolvedValue({
        id: 'resp_123',
        output_text: 'Sign In With Google',
        usage: {
          prompt_tokens: 45,
          completion_tokens: 8,
          total_tokens: 53,
        },
      });

      const mockClient: any = {
        responses: {
          create: mockResponsesCreate,
        },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-1');
      const result = await provider.extractText(dummyImagePath);

      expect(mockResponsesCreate).toHaveBeenCalledTimes(1);
      const callArgs = mockResponsesCreate.mock.calls[0][0];
      expect(callArgs.model).toBe(config.openai.model);
      expect(callArgs.input).toHaveLength(1);
      expect(callArgs.input[0].role).toBe('user');
      expect(callArgs.input[0].content).toHaveLength(2);
      expect(callArgs.input[0].content[0].type).toBe('input_text');
      expect(callArgs.input[0].content[1].type).toBe('input_image');
      expect(callArgs.input[0].content[1].image_url).toMatch(/^data:image\/png;base64,/);

      expect(result.text).toBe('Sign In With Google');
      expect(result.confidence).toBe('medium');
      expect(result.rawResponse.usageMetadata).toEqual({
        promptTokens: 45,
        candidatesTokens: 8,
        totalTokens: 53,
      });
    });

    it('executes describeElement using responses.create and constrains description to 1 sentence', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;

      const mockResponsesCreate = vi.fn().mockResolvedValue({
        id: 'resp_456',
        output_text: 'Shopping cart with 3 items badge. It has a blue border and is clickable.',
        usage: {
          prompt_tokens: 60,
          completion_tokens: 15,
          total_tokens: 75,
        },
      });

      const mockClient: any = {
        responses: {
          create: mockResponsesCreate,
        },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-1');
      const result = await provider.describeElement(dummyImagePath, 'button', 'Header navigation');

      expect(result.description).toBe('Shopping cart with 3 items badge.');
      expect(result.confidence).toBe('medium');
      expect(result.isUncertain).toBe(false);
    });

    it('detects uncertainty prefix ("Appears to show") and tags confidence as low', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;

      const mockResponsesCreate = vi.fn().mockResolvedValue({
        id: 'resp_789',
        output_text: 'Appears to show a user avatar thumbnail.',
      });

      const mockClient: any = {
        responses: {
          create: mockResponsesCreate,
        },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-1');
      const result = await provider.describeElement(dummyImagePath, 'image');

      expect(result.description).toBe('Appears to show a user avatar thumbnail.');
      expect(result.confidence).toBe('low');
      expect(result.isUncertain).toBe(true);
    });

    it('describeImage delegates directly to describeElement', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;

      const mockResponsesCreate = vi.fn().mockResolvedValue({
        id: 'resp_img',
        output_text: 'Company logo featuring a blue stylized bird.',
      });

      const mockClient: any = {
        responses: {
          create: mockResponsesCreate,
        },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-1');
      const result = await provider.describeImage(dummyImagePath, 'Hero section');

      expect(result.description).toBe('Company logo featuring a blue stylized bird.');
      const callArgs = mockResponsesCreate.mock.calls[0][0];
      expect(callArgs.input[0].content[0].text).toContain('Describe this image in exactly one sentence');
    });
  });

  describe('Chat Completions API Fallback Contract', () => {
    it('seamlessly falls back to chat.completions.create when responses.create is unavailable', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;

      const mockChatCreate = vi.fn().mockResolvedValue({
        id: 'chatcmpl_123',
        choices: [
          {
            message: {
              content: 'Submit Application Button',
            },
          },
        ],
        usage: {
          prompt_tokens: 50,
          completion_tokens: 4,
          total_tokens: 54,
        },
      });

      // Client without responses property
      const mockClient: any = {
        chat: {
          completions: {
            create: mockChatCreate,
          },
        },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-fallback');
      const result = await provider.extractText(dummyImagePath);

      expect(mockChatCreate).toHaveBeenCalledTimes(1);
      const callArgs = mockChatCreate.mock.calls[0][0];
      expect(callArgs.model).toBe(config.openai.model);
      expect(callArgs.messages).toHaveLength(1);
      expect(callArgs.messages[0].role).toBe('user');
      expect(callArgs.messages[0].content).toHaveLength(2);
      expect(callArgs.messages[0].content[0].type).toBe('text');
      expect(callArgs.messages[0].content[1].type).toBe('image_url');
      expect(callArgs.messages[0].content[1].image_url.url).toMatch(/^data:image\/png;base64,/);

      expect(result.text).toBe('Submit Application Button');
      expect(result.rawResponse.usageMetadata).toEqual({
        promptTokens: 50,
        candidatesTokens: 4,
        totalTokens: 54,
      });
    });

    it('falls back to chat.completions.create when responses.create throws API error', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;

      const mockResponsesCreate = vi.fn().mockRejectedValue(new Error('Responses endpoint not found (404)'));
      const mockChatCreate = vi.fn().mockResolvedValue({
        id: 'chatcmpl_456',
        choices: [
          {
            message: {
              content: 'Close modal dialog',
            },
          },
        ],
      });

      const mockClient: any = {
        responses: {
          create: mockResponsesCreate,
        },
        chat: {
          completions: {
            create: mockChatCreate,
          },
        },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-fallback-err');
      const result = await provider.describeElement(dummyImagePath, 'button');

      expect(mockResponsesCreate).toHaveBeenCalledTimes(1);
      expect(mockChatCreate).toHaveBeenCalledTimes(1);
      expect(result.description).toBe('Close modal dialog.');
    });
  });

  describe('Safety, Rate Limiting & Circuit Breaking', () => {
    it('rejects image exceeding maxImageBytes without calling API', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;
      config.openai.maxImageBytes = 50; // set small limit

      const mockChatCreate = vi.fn();
      const mockClient: any = {
        chat: { completions: { create: mockChatCreate } },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-size-test');
      const result = await provider.extractText(dummyImagePath);

      expect(mockChatCreate).not.toHaveBeenCalled();
      expect(result.text).toBeNull();
      expect(result.rawResponse.category).toBe('size_limit_exceeded');
    });

    it('enforces maxRequestsPerScan budget ceiling', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;
      config.openai.maxRequestsPerScan = 2;

      const mockChatCreate = vi.fn().mockResolvedValue({
        choices: [{ message: { content: 'OK' } }],
      });
      const mockClient: any = {
        chat: { completions: { create: mockChatCreate } },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-budget-test');

      const res1 = await provider.extractText(dummyImagePath);
      const res2 = await provider.extractText(dummyImagePath);
      const res3 = await provider.extractText(dummyImagePath);

      expect(mockChatCreate).toHaveBeenCalledTimes(2);
      expect(res1.text).toBe('OK');
      expect(res2.text).toBe('OK');
      expect(res3.text).toBeNull();
      expect(res3.rawResponse.category).toBe('request_budget_exhausted');
    });

    it('trips circuit breaker and halts further requests upon quota exhaustion (429 insufficient_quota)', async () => {
      config.openai.apiKey = 'sk-test-mock-key';
      config.openai.enabled = true;

      const quotaError = new Error('You exceeded your current quota, please check your plan and billing details.');
      (quotaError as any).status = 429;
      (quotaError as any).code = 'insufficient_quota';

      const mockChatCreate = vi.fn().mockRejectedValue(quotaError);
      const mockClient: any = {
        chat: { completions: { create: mockChatCreate } },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-quota-test');

      const res1 = await provider.describeElement(dummyImagePath, 'button');
      expect(mockChatCreate).toHaveBeenCalledTimes(1);
      expect(res1.description).toBeNull();
      expect(res1.rawResponse.category).toBe('quota_exhausted');

      // Subsequent attempt within scan should immediately be halted by circuit breaker without calling API
      const res2 = await provider.describeElement(dummyImagePath, 'button');
      expect(mockChatCreate).toHaveBeenCalledTimes(1); // not called again
      expect(res2.description).toBeNull();
      expect(res2.rawResponse.category).toBe('quota_exhausted');
    });

    it('sanitizes API keys and bearer tokens from error messages and raw response', async () => {
      config.openai.apiKey = 'sk-super-secret-production-key-999';
      config.openai.enabled = true;

      const leakedKeyError = new Error(
        'Request failed with key sk-super-secret-production-key-999 and Bearer sess_1234567890abcdef'
      );
      (leakedKeyError as any).status = 401;

      const mockChatCreate = vi.fn().mockRejectedValue(leakedKeyError);
      const mockClient: any = {
        chat: { completions: { create: mockChatCreate } },
      };

      const provider = new OpenAIVisionProvider(mockClient, 'scan-sanitize-test');
      const result = await provider.describeElement(dummyImagePath, 'image');

      expect(result.description).toBeNull();
      expect(result.rawResponse.error).not.toContain('sk-super-secret-production-key-999');
      expect(result.rawResponse.error).not.toContain('sess_1234567890abcdef');
      expect(result.rawResponse.error).toContain('[REDACTED_API_KEY]');
      expect(result.rawResponse.error).toContain('Bearer [REDACTED_TOKEN]');
    });
  });
});
