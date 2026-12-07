import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Volume2, VolumeX, Play, Square } from 'lucide-react';
import { useOptionalOperationalEvents } from '../../context/OperationalEventContext';
import {
  ALLOWED_PROGRESS_INTERVALS,
  DEFAULT_SPOKEN_FEEDBACK_PREFERENCES,
  type SpokenFeedbackPreferences,
  type VoiceDeliveryMode,
} from '../../services/user-preferences';

export default function SpokenFeedbackSettingsSection() {
  const { t } = useTranslation();
  const op = useOptionalOperationalEvents();

  const [draft, setDraft] = useState<SpokenFeedbackPreferences>(
    op?.preferences ?? DEFAULT_SPOKEN_FEEDBACK_PREFERENCES
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);

  useEffect(() => {
    if (op?.preferences) {
      setDraft(op.preferences);
    }
  }, [op?.preferences]);

  if (!op) return null;

  const hasUnsavedChanges = JSON.stringify(draft) !== JSON.stringify(op.preferences);

  const handleToggleMaster = () => {
    setDraft((prev) => {
      const nextEnabled = !prev.enabled;
      return {
        ...prev,
        enabled: nextEnabled,
        deliveryMode: nextEnabled
          ? prev.deliveryMode === 'native'
            ? 'full_guidance'
            : prev.deliveryMode
          : 'native',
      };
    });
  };

  const handleDeliveryModeChange = (mode: VoiceDeliveryMode) => {
    setDraft((prev) => ({
      ...prev,
      deliveryMode: mode,
      enabled: mode !== 'native',
      guidance: {
        ...prev.guidance,
        focusedControls: mode === 'operational_only' ? false : prev.guidance.focusedControls || mode === 'full_guidance',
      },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await op.updatePreferences(draft);
      setDraft(saved);
      setFeedback({ type: 'success', text: t('settings.spokenSaved') });
    } catch {
      setFeedback({ type: 'error', text: t('settings.spokenSaveError') });
    } finally {
      setSaving(false);
    }
  };

  const handlePreview = async () => {
    setPreviewNotice(null);
    const result = await op.previewSpeech(undefined, {
      language: draft.language,
      rate: draft.rate,
    });
    if (result === 'unavailable' || result === 'failed') {
      setPreviewNotice(t('settings.spokenUnavailable'));
    }
  };

  return (
    <section
      aria-labelledby="spoken-feedback-heading"
      className="bg-card border border-border rounded-lg p-6 space-y-5"
    >
      <div className="flex items-start gap-3">
        <Volume2 className="w-5 h-5 mt-0.5 text-primary shrink-0" aria-hidden="true" />
        <div>
          <h2 id="spoken-feedback-heading" className="text-lg font-semibold">
            {t('settings.spokenTitle')}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">{t('settings.spokenDesc')}</p>
        </div>
      </div>

      {/* Master Switch: Enable Voice Guidance */}
      <div className="flex items-center justify-between gap-4 p-4 rounded-md border border-border bg-background/50">
        <div>
          <label htmlFor="spoken-feedback-enabled" className="text-sm font-medium block cursor-pointer">
            {t('settings.spokenEnableLabel')}
          </label>
          <p className="text-xs text-muted-foreground mt-0.5">{t('settings.spokenEnableDesc')}</p>
        </div>
        <button
          id="spoken-feedback-enabled"
          type="button"
          role="switch"
          aria-checked={draft.enabled}
          onClick={handleToggleMaster}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            draft.enabled ? 'bg-primary' : 'bg-muted'
          }`}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-background shadow transition-transform ${
              draft.enabled ? 'ltr:translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Voice Delivery Mode */}
      <fieldset className="space-y-2.5 border border-border rounded-md p-4">
        <legend className="text-sm font-medium px-1">{t('settings.spokenDeliveryLegend')}</legend>
        <div className="space-y-2">
          {(
            [
              ['native', 'settings.spokenDeliveryNative'],
              ['full_guidance', 'settings.spokenDeliveryFull'],
              ['operational_only', 'settings.spokenDeliveryOperational'],
            ] as const
          ).map(([mode, labelKey]) => (
            <label key={mode} className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="radio"
                name="spoken-delivery-mode"
                value={mode}
                checked={draft.deliveryMode === mode}
                onChange={() => handleDeliveryModeChange(mode)}
                className="h-4 w-4 text-primary focus:ring-ring"
              />
              <span>{t(labelKey)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Voice Guidance Options */}
      <fieldset className="space-y-2.5 border border-border rounded-md p-4">
        <legend className="text-sm font-medium px-1">{t('settings.spokenGuidanceLegend')}</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              ['pageEntry', 'settings.spokenGuidancePageEntry'],
              ['focusedControls', 'settings.spokenGuidanceFocused'],
              ['controlState', 'settings.spokenGuidanceState'],
              ['formErrors', 'settings.spokenGuidanceForms'],
              ['actionOutcomes', 'settings.spokenGuidanceOutcomes'],
              ['tableContext', 'settings.spokenGuidanceTables'],
            ] as const
          ).map(([key, labelKey]) => (
            <label key={key} className="inline-flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={draft.guidance[key]}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    guidance: { ...prev.guidance, [key]: e.target.checked },
                  }))
                }
                className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
              />
              <span>{t(labelKey)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Operational Event Toggles */}
      <fieldset className="space-y-2.5 border border-border rounded-md p-4">
        <legend className="text-sm font-medium px-1">{t('settings.spokenEventsLegend')}</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              ['start', 'settings.spokenEventStart'],
              ['progress', 'settings.spokenEventProgress'],
              ['complete', 'settings.spokenEventComplete'],
              ['errors', 'settings.spokenEventErrors'],
              ['export', 'settings.spokenEventExport'],
            ] as const
          ).map(([key, labelKey]) => (
            <label key={key} className="inline-flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={draft.events[key]}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    events: { ...prev.events, [key]: e.target.checked },
                  }))
                }
                className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
              />
              <span>{t(labelKey)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Progress Interval */}
      <fieldset className="space-y-2 border border-border rounded-md p-4">
        <legend className="text-sm font-medium px-1">{t('settings.spokenIntervalLegend')}</legend>
        <div className="flex flex-wrap gap-3">
          {ALLOWED_PROGRESS_INTERVALS.map((minutes) => (
            <label key={minutes} className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="radio"
                name="spoken-progress-interval"
                value={minutes}
                checked={draft.progressIntervalMinutes === minutes}
                onChange={() => setDraft((prev) => ({ ...prev, progressIntervalMinutes: minutes }))}
                className="h-4 w-4 text-primary focus:ring-ring"
              />
              <span>{t('settings.spokenMinutesOption', { count: minutes })}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Detail Level */}
        <fieldset className="space-y-2 border border-border rounded-md p-4">
          <legend className="text-sm font-medium px-1">{t('settings.spokenDetailLegend')}</legend>
          <div className="flex flex-wrap gap-4">
            {(
              [
                ['concise', 'settings.spokenDetailConcise'],
                ['detailed', 'settings.spokenDetailDetailed'],
              ] as const
            ).map(([val, labelKey]) => (
              <label key={val} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="spoken-detail"
                  value={val}
                  checked={draft.detail === val}
                  onChange={() => setDraft((prev) => ({ ...prev, detail: val }))}
                  className="h-4 w-4 text-primary focus:ring-ring"
                />
                <span>{t(labelKey)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Speech Language */}
        <fieldset className="space-y-2 border border-border rounded-md p-4">
          <legend className="text-sm font-medium px-1">{t('settings.spokenLanguageLegend')}</legend>
          <div className="flex flex-wrap gap-4">
            {(
              [
                ['auto', 'settings.spokenLangAuto'],
                ['en', 'settings.spokenLangEn'],
                ['ar', 'settings.spokenLangAr'],
              ] as const
            ).map(([val, labelKey]) => (
              <label key={val} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="spoken-language"
                  value={val}
                  checked={draft.language === val}
                  onChange={() => setDraft((prev) => ({ ...prev, language: val }))}
                  className="h-4 w-4 text-primary focus:ring-ring"
                />
                <span>{t(labelKey)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {/* Speech Rate & Preview / Stop / Mute */}
      <div className="space-y-3 border border-border rounded-md p-4">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="spoken-speech-rate" className="text-sm font-medium">
            {t('settings.spokenRateLabel')}
          </label>
          <span className="text-xs font-mono text-muted-foreground" dir="ltr">
            {draft.rate.toFixed(2)}x
          </span>
        </div>
        <input
          id="spoken-speech-rate"
          type="range"
          min={0.75}
          max={1.5}
          step={0.25}
          value={draft.rate}
          onChange={(e) => setDraft((prev) => ({ ...prev, rate: parseFloat(e.target.value) }))}
          className="w-full accent-primary"
        />

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handlePreview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-background hover:bg-muted text-sm font-medium"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('settings.spokenPreviewBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => op.stopSpeaking()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-background hover:bg-muted text-sm font-medium"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('settings.spokenStopBtn')}</span>
          </button>

          <button
            type="button"
            aria-pressed={op.muted}
            onClick={() => op.toggleMute()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-background hover:bg-muted text-sm font-medium"
          >
            {op.muted ? (
              <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{op.muted ? t('settings.spokenUnmuteBtn') : t('settings.spokenMuteBtn')}</span>
          </button>
        </div>

        {previewNotice && (
          <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
            {previewNotice}
          </p>
        )}
      </div>

      {/* Save Spoken Feedback Preferences */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
        <div role="status" aria-live="polite" className="text-sm space-y-1">
          {feedback && (
            <span
              className={
                feedback.type === 'success'
                  ? 'text-status-success-fg font-medium block'
                  : 'text-status-danger-fg font-medium block'
              }
            >
              {feedback.text}
            </span>
          )}
          {hasUnsavedChanges && (
            <span className="text-xs font-medium text-amber-600 dark:text-amber-400 block">
              {t('settings.spokenUnsavedChanges')}
            </span>
          )}
          <span className="text-xs text-muted-foreground block">
            {t('settings.spokenSaveScopeNote')}
          </span>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || op.preferencesLoading}
          className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 text-sm font-medium shrink-0"
        >
          {saving ? t('settings.saving') : t('settings.spokenSaveBtn')}
        </button>
      </div>
    </section>
  );
}
