import { readFile } from 'node:fs/promises';
import OpenAI from 'openai';
import { config } from '../config.js';
import { StructuredLogger } from '../utils/logger.js';

export class OpenAIVisionProvider {
  private logger: StructuredLogger;
  private client: OpenAI;
  private model: string;

  constructor(client?: OpenAI) {
    this.logger = new StructuredLogger();
    this.client = client || (config.openai.apiKey ? new OpenAI({ apiKey: config.openai.apiKey }) : ({} as any));
    this.model = config.openai.visionModel;
  }

  static isEnabled(): boolean {
    return config.openai.enabled && !!config.openai.apiKey;
  }

  private sanitizeError(error: unknown): string {
    if (!error) return 'Unknown error';
    let msg = error instanceof Error ? error.message : String(error);
    msg = msg.replace(/sk-[a-zA-Z0-9_-]{20,}/g, '[REDACTED_API_KEY]');
    msg = msg.replace(/Bearer\s+[a-zA-Z0-9_\-\.]+/gi, 'Bearer [REDACTED_TOKEN]');
    return msg;
  }

  async extractText(imagePath: string): Promise<{ text: string | null; rawResponse: any }> {
    if (!OpenAIVisionProvider.isEnabled() && !this.client?.responses) return { text: null, rawResponse: null };
    try {
      const imageBuffer = await readFile(imagePath);
      if (imageBuffer.length > config.openai.maxImageBytes) {
        return { text: null, rawResponse: { error: 'Image exceeds maximum size limit' } };
      }
      const imageBase64 = imageBuffer.toString('base64');
      const response = await this.client.responses.create(
        {
          model: this.model,
          input: [
            {
              role: 'user',
              content: [
                { type: 'input_text', text: 'Extract all visible text from this image. Return only the text content.' },
                { type: 'input_image', image_url: `data:image/png;base64,${imageBase64}`, detail: 'low' },
              ],
            },
          ],
        },
        { timeout: config.openai.requestTimeoutMs }
      );
      if ((response as any)?.error) {
        return { text: null, rawResponse: response };
      }
      const text = response.output_text?.trim() || null;
      return { text, rawResponse: response };
    } catch (error) {
      const sanitized = this.sanitizeError(error);
      this.logger.warn('OpenAI text extraction failed', {
        imagePath,
        error: sanitized,
      });
      return { text: null, rawResponse: { error: sanitized } };
    }
  }

  async describeElement(
    imagePath: string,
    elementKind: string,
    context?: string
  ): Promise<{ description: string | null; rawResponse: any }> {
    if (!OpenAIVisionProvider.isEnabled() && !this.client?.responses) return { description: null, rawResponse: null };
    try {
      const imageBuffer = await readFile(imagePath);
      if (imageBuffer.length > config.openai.maxImageBytes) {
        return { description: null, rawResponse: { error: 'Image exceeds maximum size limit' } };
      }
      const imageBase64 = imageBuffer.toString('base64');
      let prompt = `Describe this ${elementKind} in exactly one sentence. Be factual and specific. `;
      prompt += `Do not guess identities or emotions. If uncertain, prefix with "Appears to show". `;
      if (context) prompt += `Context: ${context.substring(0, 100)}. `;
      prompt += 'Return only the description.';

      const response = await this.client.responses.create(
        {
          model: this.model,
          input: [
            {
              role: 'user',
              content: [
                { type: 'input_text', text: prompt },
                { type: 'input_image', image_url: `data:image/png;base64,${imageBase64}`, detail: 'low' },
              ],
            },
          ],
        },
        { timeout: config.openai.requestTimeoutMs }
      );

      if ((response as any)?.error) {
        return { description: null, rawResponse: response };
      }
      let description = response.output_text?.trim() || null;
      if (description) {
        const firstSentence = description.split(/[.!?]/)[0].trim();
        description = firstSentence ? `${firstSentence}.` : null;
      }
      return { description, rawResponse: response };
    } catch (error) {
      const sanitized = this.sanitizeError(error);
      this.logger.warn('OpenAI element description failed', {
        imagePath,
        error: sanitized,
      });
      return { description: null, rawResponse: { error: sanitized } };
    }
  }
}
