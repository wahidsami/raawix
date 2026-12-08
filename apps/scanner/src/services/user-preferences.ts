import { z } from 'zod';

export const ALLOWED_PROGRESS_INTERVALS = [2, 5, 10, 15] as const;
export type ProgressIntervalMinutes = (typeof ALLOWED_PROGRESS_INTERVALS)[number];
export type AnnouncementDetail = 'concise' | 'detailed';
export type SpokenFeedbackLanguage = 'auto' | 'en' | 'ar';
export type VoiceDeliveryMode = 'native' | 'full_guidance' | 'operational_only';

export interface SpokenFeedbackEventsPreferences {
  start: boolean;
  progress: boolean;
  complete: boolean;
  errors: boolean;
  export: boolean;
}

export interface VoiceGuidanceOptionsPreferences {
  pageEntry: boolean;
  focusedControls: boolean;
  controlState: boolean;
  formErrors: boolean;
  actionOutcomes: boolean;
  tableContext: boolean;
}

export interface SpokenFeedbackPreferences {
  enabled: boolean;
  deliveryMode: VoiceDeliveryMode;
  events: SpokenFeedbackEventsPreferences;
  guidance: VoiceGuidanceOptionsPreferences;
  progressIntervalMinutes: ProgressIntervalMinutes;
  detail: AnnouncementDetail;
  language: SpokenFeedbackLanguage;
  rate: number;
}

export interface VoiceAssistantPreferences {
  enabled: boolean;
  language: SpokenFeedbackLanguage;
  pushToTalkCode: string;
}

export interface UserPreferences {
  accessibilityModeEnabled: boolean;
  spokenFeedback: SpokenFeedbackPreferences;
  voiceAssistant: VoiceAssistantPreferences;
}

export const DEFAULT_VOICE_GUIDANCE_OPTIONS: VoiceGuidanceOptionsPreferences = {
  pageEntry: true,
  focusedControls: true,
  controlState: true,
  formErrors: true,
  actionOutcomes: true,
  tableContext: true,
};

export const DEFAULT_SPOKEN_FEEDBACK_PREFERENCES: SpokenFeedbackPreferences = {
  enabled: false,
  deliveryMode: 'native',
  events: {
    start: true,
    progress: true,
    complete: true,
    errors: true,
    export: true,
  },
  guidance: { ...DEFAULT_VOICE_GUIDANCE_OPTIONS },
  progressIntervalMinutes: 5,
  detail: 'detailed',
  language: 'auto',
  rate: 1.0,
};

export const DEFAULT_VOICE_ASSISTANT_PREFERENCES: VoiceAssistantPreferences = {
  enabled: false,
  language: 'auto',
  pushToTalkCode: 'F8',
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

export const voiceGuidanceOptionsSchema = z
  .object({
    pageEntry: z.boolean(),
    focusedControls: z.boolean(),
    controlState: z.boolean(),
    formErrors: z.boolean(),
    actionOutcomes: z.boolean(),
    tableContext: z.boolean(),
  })
  .strict();

export const spokenFeedbackPreferencesSchema = z
  .object({
    enabled: z.boolean(),
    deliveryMode: z.enum(['native', 'full_guidance', 'operational_only']).optional(),
    events: spokenFeedbackEventsSchema,
    guidance: voiceGuidanceOptionsSchema.optional(),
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
    accessibilityModeEnabled: z.boolean().optional(),
    spokenFeedback: spokenFeedbackPreferencesSchema,
    voiceAssistant: z
      .object({
        enabled: z.boolean(),
        language: z.enum(['auto', 'en', 'ar']),
        pushToTalkCode: z.string().regex(/^(F[6-9]|F1[0-2]|Key[VNRM])$/),
      })
      .strict()
      .optional(),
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
  const guidanceRaw =
    sfRaw.guidance && typeof sfRaw.guidance === 'object' && !Array.isArray(sfRaw.guidance)
      ? (sfRaw.guidance as Record<string, unknown>)
      : {};
  const vaRaw =
    root.voiceAssistant && typeof root.voiceAssistant === 'object' && !Array.isArray(root.voiceAssistant)
      ? (root.voiceAssistant as Record<string, unknown>)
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

  const enabled = typeof sfRaw.enabled === 'boolean' ? sfRaw.enabled : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.enabled;
  const guidance: VoiceGuidanceOptionsPreferences = {
    pageEntry:
      typeof guidanceRaw.pageEntry === 'boolean' ? guidanceRaw.pageEntry : DEFAULT_VOICE_GUIDANCE_OPTIONS.pageEntry,
    focusedControls:
      typeof guidanceRaw.focusedControls === 'boolean'
        ? guidanceRaw.focusedControls
        : DEFAULT_VOICE_GUIDANCE_OPTIONS.focusedControls,
    controlState:
      typeof guidanceRaw.controlState === 'boolean'
        ? guidanceRaw.controlState
        : DEFAULT_VOICE_GUIDANCE_OPTIONS.controlState,
    formErrors:
      typeof guidanceRaw.formErrors === 'boolean'
        ? guidanceRaw.formErrors
        : DEFAULT_VOICE_GUIDANCE_OPTIONS.formErrors,
    actionOutcomes:
      typeof guidanceRaw.actionOutcomes === 'boolean'
        ? guidanceRaw.actionOutcomes
        : DEFAULT_VOICE_GUIDANCE_OPTIONS.actionOutcomes,
    tableContext:
      typeof guidanceRaw.tableContext === 'boolean'
        ? guidanceRaw.tableContext
        : DEFAULT_VOICE_GUIDANCE_OPTIONS.tableContext,
  };

  let deliveryMode: VoiceDeliveryMode;
  if (
    sfRaw.deliveryMode === 'native' ||
    sfRaw.deliveryMode === 'full_guidance' ||
    sfRaw.deliveryMode === 'operational_only'
  ) {
    deliveryMode = sfRaw.deliveryMode;
  } else {
    deliveryMode = !enabled ? 'native' : guidance.focusedControls ? 'full_guidance' : 'operational_only';
  }

  return {
    accessibilityModeEnabled: root.accessibilityModeEnabled === true,
    voiceAssistant: {
      enabled: typeof vaRaw.enabled === 'boolean' ? vaRaw.enabled : DEFAULT_VOICE_ASSISTANT_PREFERENCES.enabled,
      language:
        vaRaw.language === 'auto' || vaRaw.language === 'en' || vaRaw.language === 'ar'
          ? vaRaw.language
          : DEFAULT_VOICE_ASSISTANT_PREFERENCES.language,
      pushToTalkCode:
        typeof vaRaw.pushToTalkCode === 'string' && /^(F[6-9]|F1[0-2]|Key[VNRM])$/.test(vaRaw.pushToTalkCode)
          ? vaRaw.pushToTalkCode
          : DEFAULT_VOICE_ASSISTANT_PREFERENCES.pushToTalkCode,
    },
    spokenFeedback: {
      enabled,
      deliveryMode,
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
      guidance,
      progressIntervalMinutes: interval,
      detail,
      language,
      rate,
    },
  };
}
