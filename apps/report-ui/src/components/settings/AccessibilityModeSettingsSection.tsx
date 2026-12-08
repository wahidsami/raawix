import { Accessibility, CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOptionalOperationalEvents } from '../../context/OperationalEventContext';
import { useState } from 'react';

export default function AccessibilityModeSettingsSection() {
  const { t } = useTranslation();
  const op = useOptionalOperationalEvents();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  if (!op) return null;

  const toggle = async () => {
    setSaving(true);
    setFeedback('');
    try {
      const enabled = await op.updateAccessibilityMode(!op.accessibilityModeEnabled);
      setFeedback(enabled ? t('settings.accessibilityModeEnabled') : t('settings.accessibilityModeDisabled'));
    } catch {
      setFeedback(t('settings.accessibilityModeSaveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="accessibility-mode-heading" className="bg-card border border-border rounded-lg p-6 space-y-4">
      <div className="flex items-start gap-3">
        <Accessibility className="w-5 h-5 mt-0.5 text-primary" aria-hidden="true" />
        <div>
          <h2 id="accessibility-mode-heading" className="text-lg font-semibold">{t('settings.accessibilityModeTitle')}</h2>
          <p className="text-sm text-muted-foreground mt-1">{t('settings.accessibilityModeDescription')}</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-4 rounded-md border border-border p-4">
        <div>
          <label htmlFor="accessibility-mode-enabled" className="font-medium text-sm">
            {t('settings.accessibilityModeTitle')}: {op.accessibilityModeEnabled ? t('settings.accessibilityModeOn') : t('settings.accessibilityModeOff')}
          </label>
          <p className="text-xs text-muted-foreground mt-1">
            {op.accessibilityModeEnabled ? t('settings.accessibilityModeActive') : t('settings.accessibilityModeInactive')}
          </p>
        </div>
        <button
          id="accessibility-mode-enabled"
          type="button"
          role="switch"
          aria-checked={op.accessibilityModeEnabled}
          disabled={saving}
          onClick={toggle}
          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent ${op.accessibilityModeEnabled ? 'bg-primary' : 'bg-muted'}`}
        >
          <span className={`h-5 w-5 rounded-full bg-background transition-transform ${op.accessibilityModeEnabled ? 'ltr:translate-x-5 rtl:-translate-x-5' : ''}`} aria-hidden="true" />
        </button>
      </div>
      {feedback && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{feedback}</p>}
    </section>
  );
}
