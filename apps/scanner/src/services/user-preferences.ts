import { z } from 'zod';

export const ALLOWED_PROGRESS_INTERVALS = [2, 5, 10, 15] as const;
export type ProgressIntervalMinutes = (typeof ALLOWED_PROGRESS_INTERVALS)[number];
export type AnnouncementDetail = 'concise' | 'detailed';
export type SpokenFeedbackLanguage = 'auto' | 'en' | 'ar';

export interface SpokenFeedbackEventsPreferences {
  start: boolean;
  progress: boolean;
  complete: boolean;
  errors: boolean;
  export: boolean;
}

export interface SpokenFeedbackPreferences {
  enabled: boolean;
  events: SpokenFeedbackEventsPreferences;
  progressIntervalMinutes: ProgressIntervalMinutes;
  detail: AnnouncementDetail;
  language: SpokenFeedbackLanguage;
  rate: number;
}

export interface UserPreferences {
  spokenFeedback: SpokenFeedbackPreferences;
}

export const DEFAULT_SPOKEN_FEEDBACK_PREFERENCES: SpokenFeedbackPreferences = {
  enabled: false,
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
};

export const spokenFeedbackEventsSchema = z
  .object({
    start: z.boolean(),
    progress: z.boolean(),
    complete: z.boolean(),
    errors: z.boolean(),
    export: z.boolean(),
  })
  .strict();

export const spokenFeedbackPreferencesSchema = z
  .object({
    enabled: z.boolean(),
    events: spokenFeedbackEventsSchema,
    progressIntervalMinutes: z
      .number()
      .int()
      .refine((v): v is ProgressIntervalMinutes => (ALLOWED_PROGRESS_INTERVALS as readonly number[]).includes(v), {
        message: 'progressIntervalMinutes must be 2, 5, 10, or 15',
      }),
    detail: z.enum(['concise', 'detailed']),
    language: z.enum(['auto', 'en', 'ar']),
    rate: z.number().min(0.75).max(1.5),
  })
  .strict();

export const userPreferencesUpdateSchema = z
  .object({
    spokenFeedback: spokenFeedbackPreferencesSchema,
  })
  .strict();

/**
 * Safely merge stored JSON preferences (including null or legacy partial records) with defaults.
 */
export function normalizeUserPreferences(raw: unknown): UserPreferences {
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const sfRaw =
    root.spokenFeedback && typeof root.spokenFeedback === 'object' && !Array.isArray(root.spokenFeedback)
      ? (root.spokenFeedback as Record<string, unknown>)
      : {};
  const eventsRaw =
    sfRaw.events && typeof sfRaw.events === 'object' && !Array.isArray(sfRaw.events)
      ? (sfRaw.events as Record<string, unknown>)
      : {};

  const interval =
    typeof sfRaw.progressIntervalMinutes === 'number' &&
    (ALLOWED_PROGRESS_INTERVALS as readonly number[]).includes(sfRaw.progressIntervalMinutes)
      ? (sfRaw.progressIntervalMinutes as ProgressIntervalMinutes)
      : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.progressIntervalMinutes;

  const detail: AnnouncementDetail =
    sfRaw.detail === 'concise' || sfRaw.detail === 'detailed'
      ? sfRaw.detail
      : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.detail;

  const language: SpokenFeedbackLanguage =
    sfRaw.language === 'auto' || sfRaw.language === 'en' || sfRaw.language === 'ar'
      ? sfRaw.language
      : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.language;

  const rate =
    typeof sfRaw.rate === 'number' && Number.isFinite(sfRaw.rate) && sfRaw.rate >= 0.75 && sfRaw.rate <= 1.5
      ? Math.round(sfRaw.rate * 100) / 100
      : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.rate;

  return {
    spokenFeedback: {
      enabled: typeof sfRaw.enabled === 'boolean' ? sfRaw.enabled : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.enabled,
      events: {
        start: typeof eventsRaw.start === 'boolean' ? eventsRaw.start : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.start,
        progress:
          typeof eventsRaw.progress === 'boolean'
            ? eventsRaw.progress
            : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.progress,
        complete:
          typeof eventsRaw.complete === 'boolean'
            ? eventsRaw.complete
            : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.complete,
        errors:
          typeof eventsRaw.errors === 'boolean' ? eventsRaw.errors : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.errors,
        export:
          typeof eventsRaw.export === 'boolean' ? eventsRaw.export : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.export,
      },
      progressIntervalMinutes: interval,
      detail,
      language,
      rate,
    },
  };
}
