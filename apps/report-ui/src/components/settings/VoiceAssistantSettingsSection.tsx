import { useEffect, useState } from 'react';
import { Mic, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOptionalVoiceAssistant } from '../../context/VoiceAssistantContext';
import type { VoiceAssistantPreferences } from '../../services/user-preferences';

const SHORTCUTS = ['F8', 'F6', 'F7', 'F9', 'F10', 'F11', 'F12', 'KeyV', 'KeyN', 'KeyR', 'KeyM'];

export default function VoiceAssistantSettingsSection() {
  const { t } = useTranslation();
  const assistant = useOptionalVoiceAssistant();
  const [draft, setDraft] = useState<VoiceAssistantPreferences | null>(assistant?.preferences ?? null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (assistant?.preferences) setDraft(assistant.preferences);
  }, [assistant?.preferences]);

  if (!assistant || !draft) return null;

  const save = async () => {
    setSaving(true);
    setFeedback('');
    try {
      await assistant.updatePreferences(draft);
      setFeedback(t('voiceAssistant.saved'));
    } catch {
      setFeedback(t('voiceAssistant.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="voice-assistant-heading" className="bg-card border border-border rounded-lg p-6 space-y-5">
      <div className="flex items-start gap-3">
        <Mic className="w-5 h-5 mt-0.5 text-primary" aria-hidden />
        <div>
          <h2 id="voice-assistant-heading" className="text-lg font-semibold">{t('voiceAssistant.title')}</h2>
          <p className="text-sm text-muted-foreground mt-1">{t('voiceAssistant.description')}</p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-md border border-border p-4">
        <div>
          <label htmlFor="voice-assistant-enabled" className="font-medium text-sm">{t('voiceAssistant.enable')}</label>
          <p className="text-xs text-muted-foreground mt-1">{t('voiceAssistant.enableDescription')}</p>
        </div>
        <button
          id="voice-assistant-enabled"
          type="button"
          role="switch"
          aria-checked={draft.enabled}
          onClick={() => setDraft((prev) => prev && ({ ...prev, enabled: !prev.enabled }))}
          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent ${draft.enabled ? 'bg-primary' : 'bg-muted'}`}
        >
          <span className={`h-5 w-5 rounded-full bg-background transition-transform ${draft.enabled ? 'ltr:translate-x-5 rtl:-translate-x-5' : ''}`} aria-hidden />
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="voice-assistant-language" className="block text-sm font-medium mb-2">{t('voiceAssistant.recognitionLanguage')}</label>
          <select id="voice-assistant-language" value={draft.language} onChange={(e) => setDraft((prev) => prev && ({ ...prev, language: e.target.value as VoiceAssistantPreferences['language'] }))} className="w-full rounded-md border border-input bg-background px-3 py-2">
            <option value="auto">{t('voiceAssistant.auto')}</option>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </div>
        <div>
          <label htmlFor="voice-assistant-shortcut" className="block text-sm font-medium mb-2">{t('voiceAssistant.pushToTalk')}</label>
          <select id="voice-assistant-shortcut" value={draft.pushToTalkCode} onChange={(e) => setDraft((prev) => prev && ({ ...prev, pushToTalkCode: e.target.value }))} className="w-full rounded-md border border-input bg-background px-3 py-2">
            {SHORTCUTS.map((code) => <option key={code} value={code}>{code.startsWith('Key') ? code.slice(3) : code}</option>)}
          </select>
        </div>
      </div>

      <div className="rounded-md border border-border bg-muted/30 p-4 space-y-2 text-sm">
        <div className="flex items-center gap-2 font-medium"><ShieldCheck className="w-4 h-4" aria-hidden />{t('voiceAssistant.privacyTitle')}</div>
        <p className="text-muted-foreground">{t('voiceAssistant.privacyDescription')}</p>
        <p className="text-xs text-muted-foreground">{t('voiceAssistant.availability')}: {assistant.available ? t('voiceAssistant.available') : t('voiceAssistant.unavailable')}</p>
        <p className="text-xs text-muted-foreground">{t('voiceAssistant.microphonePermission')}: {assistant.permission}</p>
        <p role="status" className="text-xs text-muted-foreground">{assistant.message}</p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <span role="status" className="text-sm text-muted-foreground">{feedback}</span>
        <button type="button" onClick={save} disabled={saving} className="px-4 py-2 rounded-md bg-primary text-primary-foreground disabled:opacity-50">
          {saving ? t('settings.saving') : t('voiceAssistant.save')}
        </button>
      </div>
    </section>
  );
}
