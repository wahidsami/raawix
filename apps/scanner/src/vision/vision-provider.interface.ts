import type { ProviderName, SanitizedProviderDiagnostics } from './provider-telemetry.js';

export interface TextExtractionResult {
  text: string | null;
  confidence?: 'low' | 'medium' | 'high';
  rawResponse: any;
  diagnostics?: SanitizedProviderDiagnostics;
}

export interface ElementDescriptionResult {
  description: string | null;
  confidence?: 'low' | 'medium' | 'high';
  isUncertain?: boolean;
  rawResponse: any;
  diagnostics?: SanitizedProviderDiagnostics;
}

/**
 * Unified Vision Provider Interface (Mission 02)
 * Normalized contract implemented by both GeminiVisionProvider and OpenAIVisionProvider.
 */
export interface IVisionProvider {
  /**
   * Authoritative provider provenance identifier ('gemini' | 'openai')
   */
  readonly providerName: ProviderName;

  /**
   * Extracts visible text from screenshot crops via OCR
   */
  extractText(imagePath: string): Promise<TextExtractionResult>;

  /**
   * Generates a concise, factual, 1-sentence semantic description of an interactive UI element
   */
  describeElement(
    imagePath: string,
    elementKind: string,
    context?: string
  ): Promise<ElementDescriptionResult>;

  /**
   * Generates an accessible alt-text description for an image
   */
  describeImage?(
    imagePath: string,
    context?: string
  ): Promise<ElementDescriptionResult>;
}
