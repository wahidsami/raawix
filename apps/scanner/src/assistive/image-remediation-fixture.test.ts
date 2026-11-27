import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { ImageCandidateSelector } from './image-candidate-selector.js';
import { AssistiveMapGenerator } from './assistive-map-generator.js';
import type { PageArtifact } from '@raawi-x/core';

describe('Mission 04: Image Alternative Text Remediation Fixture', () => {
  const repoRoot = resolve(__dirname, '../../../../');
  const goodHtml = readFileSync(resolve(repoRoot, 'demo-sites/good-dom/index.html'), 'utf8');
  const badHtml = readFileSync(resolve(repoRoot, 'demo-sites/bad-dom/index.html'), 'utf8');

  it('1. Verifies Good DOM image has meaningful authored alt text and is rejected as candidate', () => {
    const goodDom = new JSDOM(goodHtml);
    const goodDoc = goodDom.window.document;
    const heroImg = goodDoc.querySelector('#fix-hero-img');

    expect(heroImg).not.toBeNull();
    expect(heroImg?.hasAttribute('alt')).toBe(true);
    expect(heroImg?.getAttribute('alt')).toBe(
      'Modern civic building with accessible entrance representing national digital citizen services'
    );

    const candidateCheck = ImageCandidateSelector.isCandidate(heroImg!);
    expect(candidateCheck.isCandidate).toBe(false);
    expect(candidateCheck.reason).toBe('Has meaningful alt text');
  });

  it('2. Verifies Bad DOM image genuinely lacks alt attribute and is selected as candidate (D-09)', () => {
    const badDom = new JSDOM(badHtml);
    const badDoc = badDom.window.document;
    const heroImg = badDoc.querySelector('#fix-hero-img');

    expect(heroImg).not.toBeNull();
    // DEFECT D-09: Attribute must be completely absent (not even alt="")
    expect(heroImg?.hasAttribute('alt')).toBe(false);
    expect(heroImg?.getAttribute('alt')).toBeNull();

    const candidateCheck = ImageCandidateSelector.isCandidate(heroImg!);
    expect(candidateCheck.isCandidate).toBe(true);
  });

  it('3. Generates AssistiveMap entry for #fix-hero-img with OpenAI provenance from mocked Vision provider', async () => {
    const mockOpenaiProvider = {
      describeElement: vi.fn().mockResolvedValue({
        description: 'Modern civic building with glass entrance and accessible walkway.',
        rawResponse: { id: 'chatcmpl-mock-hero' },
      }),
    };

    const generator = new AssistiveMapGenerator('test-scan-mission04', mockOpenaiProvider as any);
    (generator as any).providerName = 'openai';

    const badArtifact: PageArtifact = {
      pageNumber: 1,
      url: 'https://bad-demo.unifinitylab.com/',
      htmlPath: '/dummy/bad-dom.html',
      html: badHtml,
      screenshotPath: '/dummy/screenshot.png',
    };

    const { map } = await generator.generateAssistiveMap(badArtifact, []);

    // Verify #fix-hero-img is in imageDescriptions
    const heroEntry = map.imageDescriptions['#fix-hero-img'];
    expect(heroEntry).toBeDefined();
    expect(heroEntry.selector).toBe('#fix-hero-img');
    expect(heroEntry.alt).toBe('Modern civic building with glass entrance and accessible walkway.');
    expect(heroEntry.source).toBe('openai');
    expect(heroEntry.confidence).toBe('medium');

    // Verify provider telemetry records OpenAI
    expect(map.providerTelemetry?.provider).toBe('openai');
    expect(map.providerTelemetry?.imageDescriptionsAttempted).toBe(1);
    expect(map.providerTelemetry?.imageDescriptionsSucceeded).toBe(1);
  });

  it('4. Does NOT generate AssistiveMap image description for Good DOM authored alt image', async () => {
    const mockOpenaiProvider = {
      describeElement: vi.fn(),
    };

    const generator = new AssistiveMapGenerator('test-scan-mission04-good', mockOpenaiProvider as any);
    (generator as any).providerName = 'openai';

    const goodArtifact: PageArtifact = {
      pageNumber: 1,
      url: 'https://good-demo.unifinitylab.com/',
      htmlPath: '/dummy/good-dom.html',
      html: goodHtml,
      screenshotPath: '/dummy/screenshot.png',
    };

    const { map } = await generator.generateAssistiveMap(goodArtifact, []);

    // Good DOM #fix-hero-img has meaningful alt, so provider must never be called for it
    expect(map.imageDescriptions['#fix-hero-img']).toBeUndefined();
    expect(mockOpenaiProvider.describeElement).not.toHaveBeenCalled();
  });
});
