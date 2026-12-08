import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SPOKEN_FEEDBACK_PREFERENCES,
  DEFAULT_VOICE_ASSISTANT_PREFERENCES,
  normalizeUserPreferences,
  userPreferencesUpdateSchema,
} from './user-preferences.js';

test('normalizeUserPreferences defaults spoken feedback to disabled for null and legacy records', () => {
  assert.deepEqual(normalizeUserPreferences(null).spokenFeedback, DEFAULT_SPOKEN_FEEDBACK_PREFERENCES);
  assert.deepEqual(normalizeUserPreferences(undefined).spokenFeedback, DEFAULT_SPOKEN_FEEDBACK_PREFERENCES);
  assert.deepEqual(normalizeUserPreferences({}).spokenFeedback, DEFAULT_SPOKEN_FEEDBACK_PREFERENCES);
  assert.deepEqual(normalizeUserPreferences(null).voiceAssistant, DEFAULT_VOICE_ASSISTANT_PREFERENCES);

  const partial = normalizeUserPreferences({
    spokenFeedback: { enabled: true, progressIntervalMinutes: 10 },
  });
  assert.equal(partial.spokenFeedback.enabled, true);
  assert.equal(partial.spokenFeedback.deliveryMode, 'full_guidance');
  assert.equal(partial.spokenFeedback.guidance.pageEntry, true);
  assert.equal(partial.spokenFeedback.guidance.focusedControls, true);
  assert.equal(partial.spokenFeedback.progressIntervalMinutes, 10);
  assert.equal(partial.spokenFeedback.detail, 'detailed');
  assert.equal(partial.spokenFeedback.language, 'auto');
  assert.equal(partial.spokenFeedback.rate, 1.0);
  assert.equal(partial.spokenFeedback.events.export, true);

  const opOnly = normalizeUserPreferences({
    spokenFeedback: { enabled: true, deliveryMode: 'operational_only', guidance: { focusedControls: false } },
  });
  assert.equal(opOnly.spokenFeedback.deliveryMode, 'operational_only');
  assert.equal(opOnly.spokenFeedback.guidance.focusedControls, false);
});

test('userPreferencesUpdateSchema accepts agreed product-owner testing profile', () => {
  const agreed = {
    spokenFeedback: {
      enabled: true,
      events: {
        start: true,
        progress: true,
        complete: true,
        errors: true,
        export: true,
      },
      progressIntervalMinutes: 5,
      detail: 'detailed',
      language: 'auto',
      rate: 1.0,
    },
  };
  const parsed = userPreferencesUpdateSchema.parse(agreed);
  assert.deepEqual(parsed, agreed);
});

test('userPreferencesUpdateSchema rejects unsupported intervals, rates, languages, and extra keys', () => {
  const invalidInterval = userPreferencesUpdateSchema.safeParse({
    spokenFeedback: { ...DEFAULT_SPOKEN_FEEDBACK_PREFERENCES, progressIntervalMinutes: 3 },
  });
  assert.equal(invalidInterval.success, false);

  const invalidRate = userPreferencesUpdateSchema.safeParse({
    spokenFeedback: { ...DEFAULT_SPOKEN_FEEDBACK_PREFERENCES, rate: 2.5 },
  });
  assert.equal(invalidRate.success, false);

  const invalidLanguage = userPreferencesUpdateSchema.safeParse({
    spokenFeedback: { ...DEFAULT_SPOKEN_FEEDBACK_PREFERENCES, language: 'fr' },
  });
  assert.equal(invalidLanguage.success, false);

  const extraField = userPreferencesUpdateSchema.safeParse({
    spokenFeedback: DEFAULT_SPOKEN_FEEDBACK_PREFERENCES,
    apiKey: 'secret',
  });
  assert.equal(extraField.success, false);
});

test('voice assistant preferences are independent and validate allowed push-to-talk codes', () => {
  const parsed = userPreferencesUpdateSchema.parse({
    spokenFeedback: DEFAULT_SPOKEN_FEEDBACK_PREFERENCES,
    voiceAssistant: { enabled: true, language: 'ar', pushToTalkCode: 'F8' },
  });
  assert.equal(parsed.voiceAssistant?.enabled, true);
  assert.equal(normalizeUserPreferences(parsed).voiceAssistant.language, 'ar');
  assert.equal(userPreferencesUpdateSchema.safeParse({
    spokenFeedback: DEFAULT_SPOKEN_FEEDBACK_PREFERENCES,
    voiceAssistant: { enabled: true, language: 'auto', pushToTalkCode: 'ControlLeft' },
  }).success, false);
});

test('accessibility mode defaults off and persists independently', () => {
  assert.equal(normalizeUserPreferences(null).accessibilityModeEnabled, false);
  assert.equal(normalizeUserPreferences({}).accessibilityModeEnabled, false);
  const normalized = normalizeUserPreferences({
    accessibilityModeEnabled: true,
    voiceAssistant: { enabled: true, language: 'ar', pushToTalkCode: 'KeyV' },
  });
  assert.equal(normalized.accessibilityModeEnabled, true);
  assert.deepEqual(normalized.voiceAssistant, { enabled: true, language: 'ar', pushToTalkCode: 'KeyV' });
  const parsed = userPreferencesUpdateSchema.parse({
    accessibilityModeEnabled: true,
    spokenFeedback: DEFAULT_SPOKEN_FEEDBACK_PREFERENCES,
    voiceAssistant: normalized.voiceAssistant,
  });
  assert.equal(parsed.accessibilityModeEnabled, true);
});
