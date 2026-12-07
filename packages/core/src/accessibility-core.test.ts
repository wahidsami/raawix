import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
