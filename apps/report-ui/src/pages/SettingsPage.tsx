import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../hooks/useLanguage';
import { useAuth } from '../hooks/useAuth';
import { Globe, ScanSearch, AlertCircle, Volume2, ShieldAlert, Play } from 'lucide-react';
import { apiClient } from '../lib/api';
import SpokenFeedbackSettingsSection from '../components/settings/SpokenFeedbackSettingsSection';
import VoiceAssistantSettingsSection from '../components/settings/VoiceAssistantSettingsSection';
import AccessibilityModeSettingsSection from '../components/settings/AccessibilityModeSettingsSection';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/+$/, '');

type TtsProvider = 'CURRENT' | 'GEMINI';
type GeminiStatus = 'available' | 'configured' | 'not_configured' | 'connection_error';

interface TtsStatusPayload {
  activeProvider: TtsProvider;
  geminiConfigured: boolean;
  status: GeminiStatus;
  model: string;
  voice: string;
  lastError: string | null;
}

export default function SettingsPage() {
  const { t } = useTranslation();
  const { language, changeLanguage } = useLanguage();
  const { user: currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'admin';
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [settings, setSettings] = useState({
    language: language,
    // Scanner configuration
    maxPages: 200,
    maxDepth: 10,
    maxRuntimeMinutes: 10,
    ttsProvider: 'CURRENT' as TtsProvider,
  });
  const [ttsStatus, setTtsStatus] = useState<TtsStatusPayload>({
    activeProvider: 'CURRENT',
    geminiConfigured: false,
    status: 'not_configured',
    model: 'gemini-3.8-flash-lite-tts',
    voice: 'Kore',
    lastError: null,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);
  const [testingLocale, setTestingLocale] = useState<'en' | 'ar' | null>(null);
  const [testFeedback, setTestFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Load current settings
  useEffect(() => {
    loadSettings();
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const loadSettings = async () => {
    try {
      const data = await apiClient.get<any>('/api/settings');
      setSettings({
        language: language,
        maxPages: data.maxPages ?? 200,
        maxDepth: data.maxDepth ?? 10,
        maxRuntimeMinutes: Math.round((data.maxRuntimeMs ?? 600000) / 60000), // Convert ms to minutes
        ttsProvider: data.ttsProvider === 'GEMINI' ? 'GEMINI' : 'CURRENT',
      });
      if (data.ttsStatus) {
        setTtsStatus(data.ttsStatus);
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMessage(null);
    try {
      const payload: Record<string, unknown> = {
        maxPages: settings.maxPages,
        maxDepth: settings.maxDepth,
        maxRuntimeMs: settings.maxRuntimeMinutes * 60000, // Convert minutes to ms
      };
      if (isAdmin) {
        payload.ttsProvider = settings.ttsProvider;
      }
      const updated = await apiClient.put<any>('/api/settings', payload);
      if (updated?.ttsStatus) {
        setTtsStatus(updated.ttsStatus);
      }
      if (settings.language !== language) {
        changeLanguage(settings.language as 'en' | 'ar');
      }

      setSaveMessage({ type: 'success', text: t('settings.saveSuccess') || 'Settings saved successfully!' });
      setTimeout(() => setSaveMessage(null), 3000);
    } catch (error) {
      console.error('Failed to save settings:', error);
      setSaveMessage({
        type: 'error',
        text: error instanceof Error ? error.message : (t('settings.saveError') || 'Failed to save settings. Please try again.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestVoice = async (sampleLocale: 'en' | 'ar') => {
    if (!isAdmin) return;
    setTestingLocale(sampleLocale);
    setTestFeedback(null);

    try {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }

      const token = localStorage.getItem('raawix_token');
      const res = await fetch(`${API_URL}/api/settings/tts-test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          provider: settings.ttsProvider,
          locale: sampleLocale,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (!('speechSynthesis' in window)) {
          throw new Error('Browser SpeechSynthesis is not supported in this browser.');
        }
        await new Promise<void>((resolve, reject) => {
          const utterance = new SpeechSynthesisUtterance(data.sampleText);
          utterance.lang = sampleLocale === 'ar' ? 'ar-SA' : 'en-US';
          utterance.onend = () => resolve();
          utterance.onerror = () => reject(new Error('Browser speech playback failed.'));
          window.speechSynthesis.speak(utterance);
        });
      } else {
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        const audio = new Audio(objectUrl);
        audioRef.current = audio;
        await new Promise<void>((resolve, reject) => {
          audio.onended = () => {
            URL.revokeObjectURL(objectUrl);
            resolve();
          };
          audio.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Failed to decode or play Gemini audio response.'));
          };
          audio.play().catch((err) => {
            URL.revokeObjectURL(objectUrl);
            reject(err);
          });
        });
      }

      setTestFeedback({ type: 'success', text: t('settings.voiceTestSuccess') });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setTestFeedback({ type: 'error', text: `${t('settings.voiceTestError')} ${msg}` });
    } finally {
      setTestingLocale(null);
    }
  };

  const getGeminiStatusLabel = (status: GeminiStatus) => {
    switch (status) {
      case 'available':
        return t('settings.voiceStatusAvailable');
      case 'configured':
        return t('settings.voiceStatusConfigured');
      case 'connection_error':
        return t('settings.voiceStatusConnectionError');
      case 'not_configured':
      default:
        return t('settings.voiceStatusNotConfigured');
    }
  };

  const getGeminiStatusClass = (status: GeminiStatus) => {
    switch (status) {
      case 'available':
      case 'configured':
        return 'bg-status-success-bg text-status-success-fg border-status-success-border';
      case 'connection_error':
        return 'bg-status-danger-bg text-status-danger-fg border-status-danger-border';
      case 'not_configured':
      default:
        return 'bg-muted text-muted-foreground border-border';
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-muted-foreground">{t('common.loading')}</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{t('nav.settings')}</h1>
        <p className="text-muted-foreground mt-1">
          {t('settings.subtitle') || 'Configure scanner limits and language'}
        </p>
      </div>

      <div className="space-y-6">
        {/* Scanner Configuration */}
        <div className="bg-card border border-border rounded-lg p-6">
          <div className="flex items-center gap-3 mb-4">
            <ScanSearch className="w-5 h-5 text-sky-400" />
            <h2 className="text-lg font-semibold">{t('settings.scannerConfig') || 'Scanner Configuration'}</h2>
          </div>
          <div className="space-y-4">
            <div className="bg-sky-500/10 border border-sky-500/25 rounded-md p-3 flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-sky-400 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-foreground">
                <p className="font-medium">{t('settings.scannerConfigNote') || 'These limits apply to all new scans'}</p>
                <p className="mt-1 text-muted-foreground">
                  {t('settings.scannerConfigWarning') || 'Changes take effect immediately for new scans. Running scans are not affected.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Max Pages */}
              <div>
                <label htmlFor="settings-max-pages" className="block text-sm font-medium mb-2">
                  {t('settings.maxPages') || 'Max Pages per Scan'}
                </label>
                <input
                  id="settings-max-pages"
                  type="number"
                  min="1"
                  max="500"
                  value={settings.maxPages}
                  onChange={(e) => setSettings({ ...settings, maxPages: parseInt(e.target.value) || 1 })}
                  className="w-full px-3 py-2 border border-input rounded-md bg-background"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  {t('settings.maxPagesDesc') || 'Maximum pages to scan per website (1-500)'}
                </p>
              </div>

              {/* Max Depth */}
              <div>
                <label htmlFor="settings-max-depth" className="block text-sm font-medium mb-2">
                  {t('settings.maxDepth') || 'Max Crawl Depth'}
                </label>
                <input
                  id="settings-max-depth"
                  type="number"
                  min="1"
                  max="20"
                  value={settings.maxDepth}
                  onChange={(e) => setSettings({ ...settings, maxDepth: parseInt(e.target.value) || 1 })}
                  className="w-full px-3 py-2 border border-input rounded-md bg-background"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  {t('settings.maxDepthDesc') || 'How deep to crawl from seed URL (1-20)'}
                </p>
              </div>

              {/* Max Runtime */}
              <div>
                <label htmlFor="settings-max-runtime" className="block text-sm font-medium mb-2">
                  {t('settings.maxRuntime') || 'Max Runtime (minutes)'}
                </label>
                <input
                  id="settings-max-runtime"
                  type="number"
                  min="1"
                  max="180"
                  value={settings.maxRuntimeMinutes}
                  onChange={(e) => setSettings({ ...settings, maxRuntimeMinutes: parseInt(e.target.value) || 1 })}
                  className="w-full px-3 py-2 border border-input rounded-md bg-background"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  {t('settings.maxRuntimeDesc') || 'Maximum scan duration (1-180 minutes)'}
                </p>
              </div>
            </div>

            {/* Recommendations */}
            <div className="bg-muted/50 border border-border rounded-md p-3">
              <p className="text-sm font-medium text-foreground mb-2">
                {t('settings.recommendations') || '💡 Recommendations:'}
              </p>
              <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                <li>{t('settings.rec1') || 'Small sites (< 20 pages): 50 pages, 5 depth, 10 min'}</li>
                <li>{t('settings.rec2') || 'Medium sites (20-100 pages): 100 pages, 7 depth, 20 min'}</li>
                <li>{t('settings.rec3') || 'Large sites (> 100 pages): 200+ pages, 10 depth, 30+ min'}</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Voice & Speech Settings */}
        <div className="bg-card border border-border rounded-lg p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
            <div className="flex items-center gap-3">
              <Volume2 className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-semibold">{t('settings.voiceSectionTitle')}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-full border border-border bg-muted/60 font-medium">
                {t('settings.voiceActiveProvider')}:{' '}
                <strong>
                  {ttsStatus.activeProvider === 'GEMINI'
                    ? t('settings.voiceGeminiTitle')
                    : t('settings.voiceCurrentTitle')}
                </strong>
              </span>
              <span className={`px-2.5 py-1 rounded-full border font-medium ${getGeminiStatusClass(ttsStatus.status)}`}>
                {t('settings.voiceProviderStatus')}: {getGeminiStatusLabel(ttsStatus.status)}
              </span>
            </div>
          </div>
          <p className="text-sm text-muted-foreground mb-4">{t('settings.voiceSectionDesc')}</p>

          {!isAdmin && (
            <div className="mb-4 p-3 rounded-md border border-border bg-muted/50 text-xs text-muted-foreground">
              {t('settings.voiceAdminOnlyNotice')}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <label
              className={`flex items-start gap-3 p-4 rounded-lg border cursor-pointer transition-colors ${
                settings.ttsProvider === 'CURRENT'
                  ? 'border-primary bg-primary/5'
                  : 'border-border hover:bg-muted/30'
              } ${!isAdmin ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <input
                type="radio"
                name="ttsProvider"
                value="CURRENT"
                checked={settings.ttsProvider === 'CURRENT'}
                disabled={!isAdmin}
                onChange={() => setSettings({ ...settings, ttsProvider: 'CURRENT' })}
                className="mt-1"
              />
              <div>
                <div className="font-medium text-sm">{t('settings.voiceCurrentTitle')}</div>
                <div className="text-xs text-muted-foreground mt-1">{t('settings.voiceCurrentDesc')}</div>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-4 rounded-lg border cursor-pointer transition-colors ${
                settings.ttsProvider === 'GEMINI'
                  ? 'border-primary bg-primary/5'
                  : 'border-border hover:bg-muted/30'
              } ${!isAdmin ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <input
                type="radio"
                name="ttsProvider"
                value="GEMINI"
                checked={settings.ttsProvider === 'GEMINI'}
                disabled={!isAdmin}
                onChange={() => setSettings({ ...settings, ttsProvider: 'GEMINI' })}
                className="mt-1"
              />
              <div>
                <div className="font-medium text-sm">{t('settings.voiceGeminiTitle')}</div>
                <div className="text-xs text-muted-foreground mt-1">{t('settings.voiceGeminiDesc')}</div>
                {ttsStatus.lastError && (
                  <div className="text-xs text-destructive mt-1">{ttsStatus.lastError}</div>
                )}
              </div>
            </label>
          </div>

          {settings.ttsProvider === 'GEMINI' && (
            <div className="mb-4 p-3 rounded-md border border-amber-500/30 bg-amber-500/10 flex items-start gap-2 text-xs">
              <ShieldAlert className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
              <span>{t('settings.voiceGeminiPrivacyWarning')}</span>
            </div>
          )}

          <div className="border-t border-border pt-4">
            <div className="text-xs font-medium text-muted-foreground mb-2">{t('settings.voiceTestTitle')}</div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!isAdmin || testingLocale !== null}
                onClick={() => handleTestVoice('en')}
                className="px-3 py-1.5 rounded-md border border-border hover:bg-muted text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{testingLocale === 'en' ? t('settings.voiceTesting') : t('settings.voiceTestEn')}</span>
              </button>
              <button
                type="button"
                disabled={!isAdmin || testingLocale !== null}
                onClick={() => handleTestVoice('ar')}
                className="px-3 py-1.5 rounded-md border border-border hover:bg-muted text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{testingLocale === 'ar' ? t('settings.voiceTesting') : t('settings.voiceTestAr')}</span>
              </button>
              {testFeedback && (
                <span
                  className={`text-xs ${
                    testFeedback.type === 'success' ? 'text-status-success-fg' : 'text-status-danger-fg'
                  }`}
                >
                  {testFeedback.text}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Accessibility Mode & Spoken Feedback (Per-User Preferences) */}
        <AccessibilityModeSettingsSection />

        <SpokenFeedbackSettingsSection />

        <VoiceAssistantSettingsSection />

        {/* Language Settings */}
        <div className="bg-card border border-border rounded-lg p-6">
          <div className="flex items-center gap-3 mb-4">
            <Globe className="w-5 h-5" />
            <h2 className="text-lg font-semibold">{t('settings.language')}</h2>
          </div>
          <div className="space-y-4">
            <div>
              <label htmlFor="settings-language" className="block text-sm font-medium mb-2">{t('settings.languageDefault')}</label>
              <select
                id="settings-language"
                value={settings.language}
                onChange={(e) => {
                  const newLang = e.target.value as 'en' | 'ar';
                  setSettings({ ...settings, language: newLang });
                }}
                className="w-full px-3 py-2 border border-input rounded-md bg-background"
              >
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </select>
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div className="flex items-center justify-between">
          {saveMessage && (
            <div className={`px-4 py-2 rounded-md border ${saveMessage.type === 'success'
                ? 'bg-status-success-bg text-status-success-fg border-status-success-border'
                : 'bg-status-danger-bg text-status-danger-fg border-status-danger-border'
              }`}>
              {saveMessage.text}
            </div>
          )}
          <div className="ml-auto flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-6 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? (t('settings.saving') || 'Saving...') : (t('settings.saveScannerBtn') || 'Save Scanner Settings')}
            </button>
            <p className="text-xs text-muted-foreground">
              {t('settings.saveScannerScopeNote') || 'Saves scanner limits, central voice provider, and dashboard language.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

