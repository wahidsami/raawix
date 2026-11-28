import { readFile } from 'node:fs/promises';
import OpenAI from 'openai';
import { config } from '../config.js';
import { StructuredLogger } from '../utils/logger.js';
import { openaiBudgetTracker } from './openai-budget.js';
import { createProviderDiagnostics, type ProviderName, type SanitizedProviderDiagnostics } from './provider-telemetry.js';
import type { IVisionProvider, TextExtractionResult, ElementDescriptionResult } from './vision-provider.interface.js';

export class OpenAIVisionProvider implements IVisionProvider {
  public readonly providerName: ProviderName = 'openai';
  private logger: StructuredLogger;
  private client: OpenAI;
  private model: string;
  private scanId?: string;

  constructor(arg1?: OpenAI | string, arg2?: string | OpenAI) {
    if (typeof arg1 === 'string') {
      this.scanId = arg1;
      this.client = (arg2 && typeof arg2 === 'object')
        ? (arg2 as OpenAI)
        : (config.openai.apiKey ? new OpenAI({ apiKey: config.openai.apiKey }) : ({} as any));
    } else {
      this.client = arg1 || (config.openai.apiKey ? new OpenAI({ apiKey: config.openai.apiKey }) : ({} as any));
      this.scanId = typeof arg2 === 'string' ? arg2 : undefined;
    }

    this.logger = new StructuredLogger(this.scanId);
    this.model = config.openai.visionModel;
  }

  static isEnabled(): boolean {
    return config.openai.enabled && !!config.openai.apiKey;
  }

  /**
   * Sanitizes any secret API keys or bearer tokens from error strings
   */
  public sanitizeError(error: unknown): string {
    if (!error) return 'Unknown error';
    let msg = error instanceof Error ? error.message : String(error);
    msg = msg.replace(/sk-[a-zA-Z0-9_-]{20,}/g, '[REDACTED_API_KEY]');
    msg = msg.replace(/Bearer\s+[a-zA-Z0-9_\-\.]+/gi, 'Bearer [REDACTED_TOKEN]');
    return msg;
  }

  /**
   * Sleeps for bounded exponential backoff
   */
  protected async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Dispatches multimodal call to OpenAI using Responses API or Chat Completions fallback
   */
  protected async doCall(prompt: string, imageBase64: string): Promise<any> {
    const timeout = Math.max(1, config.openai.requestTimeoutMs || 15000);
    const dataUrl = `data:image/png;base64,${imageBase64}`;

    // 1. Prefer Responses API if supported by client instance
    if (this.client?.responses && typeof this.client.responses.create === 'function') {
      try {
        return await this.client.responses.create(
          {
            model: this.model,
            input: [
              {
                role: 'user',
                content: [
                  { type: 'input_text', text: prompt },
                  { type: 'input_image', image_url: dataUrl, detail: 'low' },
                ],
              },
            ],
          },
          { timeout }
        );
      } catch (responsesErr: any) {
        // Fall back to chat completions if responses endpoint is unsupported or 404
        const errStr = responsesErr instanceof Error ? responsesErr.message : String(responsesErr);
        const isEndpointMissing =
          /not found|404|unsupported|not implemented|unknown endpoint/i.test(errStr) ||
          responsesErr?.status === 404;

        if (
          isEndpointMissing &&
          this.client?.chat?.completions &&
          typeof this.client.chat.completions.create === 'function'
        ) {
          this.logger.info('OpenAI Responses API endpoint unavailable; falling back to Chat Completions API');
          // Fall through to chat completions below
        } else {
          throw responsesErr;
        }
      }
    }

    // 2. Seamless Chat Completions fallback for proxies, mocks, or environments without /v1/responses
    if (this.client?.chat?.completions && typeof this.client.chat.completions.create === 'function') {
      return await this.client.chat.completions.create(
        {
          model: this.model,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: dataUrl, detail: 'low' } },
              ],
            },
          ],
        },
        { timeout }
      );
    }

    throw new Error('No supported OpenAI API endpoint found (responses or chat.completions)');
  }

  /**
   * Extracts text output from either Responses API or Chat Completions API response
   */
  private extractTextFromResponse(response: any): string | null {
    if (!response || typeof response !== 'object') return null;

    // Responses API
    if (typeof response.output_text === 'string' && response.output_text.trim().length > 0) {
      return response.output_text.trim();
    }

    // Chat Completions API
    if (Array.isArray(response.choices) && response.choices.length > 0) {
      const msgContent = response.choices[0]?.message?.content;
      if (typeof msgContent === 'string' && msgContent.trim().length > 0) {
        return msgContent.trim();
      }
    }

    // Output items array in Responses API
    if (Array.isArray(response.output)) {
      for (const item of response.output) {
        if (item?.type === 'message' && Array.isArray(item.content)) {
          for (const c of item.content) {
            if (c?.type === 'output_text' && typeof c.text === 'string' && c.text.trim()) {
              return c.text.trim();
            }
          }
        }
      }
    }

    return null;
  }

  /**
   * Sanitizes response data and captures latency and token usage metrics
   */
  private sanitizeRawResponse(response: any, latencyMs: number): any {
    if (!response || typeof response !== 'object') return { latencyMs };

    const clean: any = {
      id: response.id || undefined,
      model: response.model || this.model,
      latencyMs,
    };

    if (response.usage && typeof response.usage === 'object') {
      const promptTokens = response.usage.input_tokens ?? response.usage.prompt_tokens ?? 0;
      const candidatesTokens = response.usage.output_tokens ?? response.usage.completion_tokens ?? 0;
      const totalTokens = response.usage.total_tokens ?? (promptTokens + candidatesTokens);

      clean.usage = {
        input_tokens: promptTokens,
        output_tokens: candidatesTokens,
        total_tokens: totalTokens,
      };

      clean.usageMetadata = {
        promptTokens,
        candidatesTokens,
        totalTokens,
      };
    }

    return clean;
  }

  /**
   * Executes an OpenAI Vision request with bounded retries, backoff, and budget scheduling
   */
  private async executeWithRetry(
    prompt: string,
    imageBase64: string,
    operation: 'extract_text' | 'describe_element'
  ): Promise<{ data: any | null; rawResponse: any }> {
    const maxRetries = config.openai.maxRetries;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const slot = await openaiBudgetTracker.acquireDispatchSlot(this.scanId);
      if (!slot.allowed) {
        this.logger.warn('OpenAI dispatch halted by scheduler or circuit breaker', {
          scanId: this.scanId,
          reason: slot.reason,
          attempt,
          operation,
        });
        return {
          data: null,
          rawResponse: {
            status: slot.reason === 'service_unavailable' ? 503 : 429,
            error: slot.reason === 'request_budget_exhausted'
              ? 'Request budget exhausted'
              : (slot.reason === 'quota_exhausted'
                  ? 'OpenAI quota exhausted'
                  : 'Rate limit exceeded'),
            category: slot.reason,
            latencyMs: 0,
          },
        };
      }

      const attemptStartedAt = Date.now();
      try {
        const response = await this.doCall(prompt, imageBase64);
        const attemptLatencyMs = Math.max(0, Date.now() - attemptStartedAt);

        if (response && !response.error) {
          const rawResponse = this.sanitizeRawResponse(response, attemptLatencyMs);
          return { data: response, rawResponse };
        }

        const errObj = response?.error;
        const errMsg = this.sanitizeError(errObj?.message || 'OpenAI error response');
        const isQuota = /quota|insufficient_quota|billing/i.test(errMsg);

        if (isQuota) {
          openaiBudgetTracker.tripCircuit(this.scanId, 'quota_exhausted');
          return {
            data: null,
            rawResponse: {
              status: 429,
              error: 'OpenAI quota exhausted',
              category: 'quota_exhausted',
              latencyMs: attemptLatencyMs,
            },
          };
        }

        return {
          data: null,
          rawResponse: {
            status: 400,
            error: errMsg,
            category: 'http_error',
            latencyMs: attemptLatencyMs,
          },
        };
      } catch (error: any) {
        const attemptLatencyMs = Math.max(0, Date.now() - attemptStartedAt);
        const errStatus = error?.status || error?.statusCode || 0;
        const errMsg = this.sanitizeError(error);
        const isQuota = errStatus === 429 && /quota|insufficient_quota|billing/i.test(errMsg);
        const isRateLimit = errStatus === 429 && !isQuota;
        const isServiceUnavailable = errStatus === 503 || errStatus === 502 || errStatus === 500;
        const isTimeout =
          error?.name === 'TimeoutError' ||
          error?.name === 'AbortError' ||
          /timeout|timed out|abort/i.test(errMsg);

        if (isQuota) {
          openaiBudgetTracker.tripCircuit(this.scanId, 'quota_exhausted');
          return {
            data: null,
            rawResponse: {
              status: 429,
              error: 'OpenAI quota exhausted',
              category: 'quota_exhausted',
              latencyMs: attemptLatencyMs,
            },
          };
        }

        if (attempt < maxRetries && (isRateLimit || isServiceUnavailable || isTimeout)) {
          const delay = Math.min(
            config.openai.maxDelayMs,
            config.openai.baseDelayMs * Math.pow(2, attempt)
          );
          const canRetry = openaiBudgetTracker.recordRetryDelay(this.scanId, delay);
          if (canRetry) {
            this.logger.warn('OpenAI request retryable error; backing off', {
              scanId: this.scanId,
              attempt: attempt + 1,
              delay,
              error: errMsg,
              latencyMs: attemptLatencyMs,
            });
            await this.sleep(delay);
            continue;
          }
        }

        if (isTimeout) {
          return {
            data: null,
            rawResponse: {
              status: 408,
              error: 'Request timeout',
              category: 'request_timeout',
              latencyMs: attemptLatencyMs,
            },
          };
        }

        if (isRateLimit) {
          return {
            data: null,
            rawResponse: {
              status: 429,
              error: 'Rate limit exceeded',
              category: 'rate_limit_exceeded',
              latencyMs: attemptLatencyMs,
            },
          };
        }

        return {
          data: null,
          rawResponse: {
            status: errStatus || 0,
            error: errMsg.substring(0, 200),
            category: errStatus >= 400 ? 'http_error' : 'network_error',
            latencyMs: attemptLatencyMs,
          },
        };
      } finally {
        slot.release?.();
      }
    }

    return {
      data: null,
      rawResponse: {
        status: 429,
        error: 'Retry budget exhausted',
        category: 'rate_limit_exceeded',
        latencyMs: 0,
      },
    };
  }

  /**
   * Extract visible text from image crop (OCR)
   */
  async extractText(imagePath: string): Promise<TextExtractionResult> {
    if (!OpenAIVisionProvider.isEnabled() && !this.client?.responses && !this.client?.chat) {
      return { text: null, rawResponse: null };
    }

    try {
      const imageBuffer = await readFile(imagePath);
      if (imageBuffer.length > config.openai.maxImageBytes) {
        return {
          text: null,
          rawResponse: { error: 'Image exceeds maximum size limit', category: 'size_limit_exceeded' },
        };
      }

      const imageBase64 = imageBuffer.toString('base64');
      const prompt = 'Extract all visible text from this image. Return only the text content.';

      const { data, rawResponse } = await this.executeWithRetry(prompt, imageBase64, 'extract_text');
      if (!data) {
        return { text: null, rawResponse };
      }

      const extracted = this.extractTextFromResponse(data);
      const text = extracted && extracted.length > 0 ? extracted : null;

      return {
        text,
        confidence: text ? 'medium' : undefined,
        rawResponse,
        diagnostics: createProviderDiagnostics(this.providerName, 'extract_text', text, rawResponse, !!text),
      };
    } catch (error) {
      const sanitized = this.sanitizeError(error);
      this.logger.warn('OpenAI text extraction failed', {
        imagePath,
        error: sanitized,
      });
      return {
        text: null,
        rawResponse: { error: sanitized, category: 'unknown_error' },
      };
    }
  }

  /**
   * Generates a concise, factual semantic description of an interactive element
   */
  async describeElement(
    imagePath: string,
    elementKind: string,
    context?: string
  ): Promise<ElementDescriptionResult> {
    if (!OpenAIVisionProvider.isEnabled() && !this.client?.responses && !this.client?.chat) {
      return { description: null, rawResponse: null };
    }

    try {
      const imageBuffer = await readFile(imagePath);
      if (imageBuffer.length > config.openai.maxImageBytes) {
        return {
          description: null,
          rawResponse: { error: 'Image exceeds maximum size limit', category: 'size_limit_exceeded' },
        };
      }

      const imageBase64 = imageBuffer.toString('base64');
      let prompt = `Describe this ${elementKind} in exactly one sentence. Be factual and specific. `;
      prompt += `Do not guess identities or emotions. If uncertain, prefix with "Appears to show". `;
      if (context) prompt += `Context: ${context.substring(0, 100)}. `;
      prompt += 'Return only the description.';

      const { data, rawResponse } = await this.executeWithRetry(prompt, imageBase64, 'describe_element');
      if (!data) {
        return { description: null, rawResponse };
      }

      let description = this.extractTextFromResponse(data);
      let isUncertain = false;

      if (description) {
        const firstSentence = description.split(/[.!?]/)[0].trim();
        if (firstSentence.length > 0) {
          description = firstSentence;
          if (!description.endsWith('.') && !description.endsWith('!') && !description.endsWith('?')) {
            description += '.';
          }
        }
        if (/appears to show|uncertain|unclear/i.test(description)) {
          isUncertain = true;
        }
      }

      return {
        description,
        confidence: description ? (isUncertain ? 'low' : 'medium') : undefined,
        isUncertain,
        rawResponse,
        diagnostics: createProviderDiagnostics(this.providerName, 'describe_element', description, rawResponse, !!description),
      };
    } catch (error) {
      const sanitized = this.sanitizeError(error);
      this.logger.warn('OpenAI element description failed', {
        imagePath,
        error: sanitized,
      });
      return {
        description: null,
        rawResponse: { error: sanitized, category: 'unknown_error' },
      };
    }
  }

  /**
   * Generates an accessible alt-text description for an image
   */
  async describeImage(
    imagePath: string,
    context?: string
  ): Promise<ElementDescriptionResult> {
    return this.describeElement(imagePath, 'image', context);
  }
}
