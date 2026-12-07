import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAccessibleName,
  isArabicText,
  normalizeArabicNumerals,
  normalizeMixedLanguageTokens,
  prepareArabicTextForSpeech,
  sanitizeTextForSpeech,
  chunkTextForSpeech,
  isSensitiveFormField,
} from './index.js';

test('arabic-text-normalizer normalizes Arabic text, numerals, mixed tokens, and chunks cleanly', () => {
  assert.equal(isArabicText('مرحبا بكم في راوي إكس'), true);
  assert.equal(isArabicText('Hello Raawi X'), false);

  assert.equal(normalizeArabicNumerals('١٢٣'), '123');
  assert.ok(normalizeMixedLanguageTokens('WCAG 1.1.1').length > 0);
  const sanitized = sanitizeTextForSpeech('Card 4111-2222-3333-4444 CVV: 123 ****');
  assert.ok(!sanitized.includes('4111'));
  assert.ok(!sanitized.includes('123'));
  assert.ok(!sanitized.includes('****'));

  const prepared = prepareArabicTextForSpeech('نسبة التوافق ٨٥% في ١٢ صفحة');
  assert.equal(typeof prepared, 'string');
  assert.ok(prepared.length > 0);

  const chunks = chunkTextForSpeech('First sentence. Second sentence. Third sentence.', 20);
  assert.ok(chunks.length >= 2);
});

test('isSensitiveFormField detects passwords, OTPs, PINs, IDs, cards, tokens, and Arabic sensitive labels', () => {
  assert.equal(isSensitiveFormField({ type: 'password' }), true);
  assert.equal(isSensitiveFormField({ type: 'text', name: 'otp_code' }), true);
  assert.equal(isSensitiveFormField({ type: 'text', id: 'user-pin' }), true);
  assert.equal(isSensitiveFormField({ type: 'text', label: 'Credit Card CVV' }), true);
  assert.equal(isSensitiveFormField({ type: 'text', name: 'api_token' }), true);
  assert.equal(isSensitiveFormField({ type: 'text', name: 'national_id' }), true);
  assert.equal(isSensitiveFormField({ type: 'text', label: 'كلمة المرور' }), true);
  assert.equal(isSensitiveFormField({ type: 'text', label: 'رقم الهوية الوطنية' }), true);

  assert.equal(isSensitiveFormField({ type: 'search', name: 'domain_search', label: 'Search scans' }), false);
  assert.equal(isSensitiveFormField({ type: 'text', name: 'entity_name', label: 'Entity Name' }), false);
});

test('computeAccessibleName excludes aria-hidden="true" descendants while preserving explicit aria-labelledby', () => {
  const makeNode = (
    nodeType: number,
    tagName: string,
    attrs: Record<string, string>,
    textContent: string | null,
    childNodes: any[]
  ) => ({
    nodeType,
    tagName,
    textContent,
    childNodes,
    getAttribute: (k: string) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k: string) => k in attrs,
    closest: () => null,
  });

  const srSpan = makeNode(1, 'SPAN', { class: 'sr-only' }, null, [makeNode(3, '', {}, ' (1)', [])]);
  const hiddenBadge = makeNode(1, 'SPAN', { 'aria-hidden': 'true' }, null, [makeNode(3, '', {}, '1', [])]);
  const labelSpan = makeNode(1, 'SPAN', {}, null, [makeNode(3, '', {}, 'On-the-fly Scans', [])]);
  const tabButton = makeNode(1, 'BUTTON', { role: 'tab' }, 'On-the-fly Scans (1)1', [
    labelSpan,
    srSpan,
    hiddenBadge,
  ]);

  const refTarget = makeNode(1, 'SPAN', { id: 'ref-id', 'aria-hidden': 'true' }, 'Referenced Title', []);
  const labelledBtn = makeNode(1, 'BUTTON', { 'aria-labelledby': 'ref-id' }, 'Ignored', []);

  const mockDoc = {
    getElementById: (id: string) => (id === 'ref-id' ? refTarget : null),
    querySelector: () => null,
  } as unknown as Document;

  const tabResult = computeAccessibleName(tabButton as unknown as HTMLElement, mockDoc);
  assert.equal(tabResult.name, 'On-the-fly Scans (1)');

  const labelledResult = computeAccessibleName(labelledBtn as unknown as HTMLElement, mockDoc);
  assert.equal(labelledResult.name, 'Referenced Title');
});
