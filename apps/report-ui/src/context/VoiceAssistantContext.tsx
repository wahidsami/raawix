import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BrowserSpeechRecognitionProvider, type RecognitionStatus } from '../services/speech-recognition';
import { interpretVoiceCommand } from '../services/voice-command-interpreter';
import { interpretVoiceIntent } from '../services/voice-intent-client';
import { useOptionalOperationalEvents } from './OperationalEventContext';
import { useOptionalContentReading } from './ContentReadingContext';
import { DEFAULT_VOICE_ASSISTANT_PREFERENCES, type VoiceAssistantPreferences } from '../services/user-preferences';

type AssistantStatus = RecognitionStatus | 'disabled' | 'success' | 'clarification';

interface VoiceAssistantContextValue {
  preferences: VoiceAssistantPreferences;
  status: AssistantStatus;
  transcript: string;
  message: string;
  permission: PermissionState | 'unknown';
  available: boolean;
  updatePreferences: (next: VoiceAssistantPreferences) => Promise<void>;
  cancel: () => void;
}

const VoiceAssistantContext = createContext<VoiceAssistantContextValue | null>(null);

function editable(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('[contenteditable="true"]'))));
}

function dialogOpen(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

export function VoiceAssistantProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const op = useOptionalOperationalEvents();
  const reader = useOptionalContentReading();
  const [preferences, setPreferences] = useState(op?.voiceAssistant ?? DEFAULT_VOICE_ASSISTANT_PREFERENCES);
  const assistantEnabled = Boolean(op?.accessibilityModeEnabled);
  const [status, setStatus] = useState<AssistantStatus>(() => op?.voiceAssistant.enabled ? 'idle' : 'disabled');
  const [transcript, setTranscript] = useState('');
  const [message, setMessage] = useState('');
  const [permission, setPermission] = useState<PermissionState | 'unknown'>('unknown');
  const providerRef = useRef<BrowserSpeechRecognitionProvider | null>(null);
  const recordingRef = useRef(false);
  const requestRef = useRef(0);

  useEffect(() => {
    if (op?.voiceAssistant) setPreferences(op.voiceAssistant);
  }, [op?.voiceAssistant]);

  useEffect(() => {
    providerRef.current = new BrowserSpeechRecognitionProvider();
    const unsubscribe = providerRef.current.subscribe(setStatus);
    return () => {
      unsubscribe();
      providerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (assistantEnabled) {
      setStatus('idle');
    } else {
      requestRef.current += 1;
      recordingRef.current = false;
      providerRef.current?.abort();
      setStatus(assistantEnabled ? 'idle' : 'disabled');
    }
  }, [assistantEnabled]);

  useEffect(() => {
    if (!navigator.permissions?.query) return;
    void navigator.permissions.query({ name: 'microphone' as PermissionName }).then((result) => {
      setPermission(result.state);
      result.onchange = () => setPermission(result.state);
    }).catch(() => setPermission('unknown'));
  }, []);

  const executeTranscript = useCallback(async (text: string, detectedLocale: 'en' | 'ar') => {
    const command = interpretVoiceCommand(text);
    const requestId = requestRef.current;
    if (requestId !== requestRef.current) return;

    if (command.type === 'navigate') {
      navigate(command.route);
      setStatus('success');
      const response = t(`voiceAssistant.opening.${command.route}`);
      setMessage(response);
      await op?.speakReader(response, detectedLocale);
      return;
    }
    if (command.type === 'quick_nav') {
      window.dispatchEvent(new CustomEvent('raawix:voice-command', { detail: { type: 'quick_nav', target: command.target } }));
      setStatus('success');
      return;
    }
    if (command.type === 'read_page') {
      reader?.readPage();
      setStatus('success');
      return;
    }
    if (command.type === 'read_section') {
      reader?.readSection();
      setStatus('success');
      return;
    }
    if (command.type === 'pause_reading') {
      reader?.pause();
      setStatus('success');
      await op?.speakReader(t('voiceAssistant.readingPaused'), detectedLocale);
      return;
    }
    if (command.type === 'resume_reading') {
      reader?.resume();
      setStatus('success');
      return;
    }
    if (command.type === 'stop_reading') {
      reader?.stop();
      setStatus('success');
      await op?.speakReader(t('voiceAssistant.readingStopped'), detectedLocale);
      return;
    }
    if (command.type === 'confirm_scan_draft') {
      setStatus('clarification');
      await op?.speakReader(t('voiceAssistant.scanConfirmation', { url: command.url }), detectedLocale);
      navigate(`/scans/new?domain=${encodeURIComponent(command.url)}`);
      return;
    }

    const pageId = location.pathname === '/' ? 'overview' : location.pathname.split('/').filter(Boolean)[0] || 'overview';
    const aiIntent = await interpretVoiceIntent(text, detectedLocale, pageId);
    if (requestId !== requestRef.current) return;
    if (aiIntent?.type === 'action') {
      const action = aiIntent.action;
      setMessage(aiIntent.responseText);
      if (action.type === 'navigate') {
        const route = action.target === 'reports' ? '/reports'
          : action.target === 'findings' ? '/findings'
          : action.target === 'settings' ? '/settings'
          : '/';
        navigate(route);
        setStatus('success');
        await op?.speakReader(aiIntent.responseText, aiIntent.language);
        return;
      }
      if (action.type === 'quick_navigation') {
        const target = action.target === 'sidebar' ? 'sidebar'
          : action.target === 'content_reader' ? 'reader'
          : 'main';
        window.dispatchEvent(new CustomEvent('raawix:voice-command', { detail: { type: 'quick_nav', target } }));
        setStatus('success');
        return;
      }
      if (action.type === 'reader') {
        if (action.target === 'read_page') reader?.readPage();
        else if (action.target === 'read_section') reader?.readSection();
        else if (action.target === 'pause') reader?.pause();
        else if (action.target === 'resume') reader?.resume();
        else if (action.target === 'stop') reader?.stop();
        setStatus('success');
        return;
      }
    }
    if (aiIntent && (aiIntent.type === 'clarification' || aiIntent.type === 'unsupported')) {
      setStatus('clarification');
      setMessage(aiIntent.responseText);
      await op?.speakReader(aiIntent.responseText, aiIntent.language);
      return;
    }
    setStatus('clarification');
    const response = command.reason === 'ambiguous' || command.reason === 'confirmation_required'
      ? t('voiceAssistant.clarify')
      : t('voiceAssistant.notUnderstood');
    setMessage(response);
    await op?.speakReader(response, detectedLocale);
  }, [location.pathname, navigate, op, reader, t]);

  const finishRecording = useCallback(async () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setStatus('processing');
    const requestId = ++requestRef.current;
    const result = await providerRef.current?.stop();
    if (requestId !== requestRef.current || !result) {
      setStatus((current) => current === 'denied' ? 'denied' : 'failed');
      return;
    }
    setTranscript(result.transcript);
    await executeTranscript(result.transcript, result.locale);
  }, [executeTranscript]);

  const startRecording = useCallback(async () => {
    if (!assistantEnabled || recordingRef.current || !providerRef.current?.available || dialogOpen()) return;
    recordingRef.current = true;
    requestRef.current += 1;
    setTranscript('');
    setMessage(t('voiceAssistant.listening'));
    op?.stopSpeaking();
    try {
      await providerRef.current.start(preferences.language);
    } catch {
      recordingRef.current = false;
      setStatus('denied');
    }
  }, [assistantEnabled, op, preferences.language, providerRef, t]);

  const cancel = useCallback(() => {
    requestRef.current += 1;
    recordingRef.current = false;
    providerRef.current?.abort();
    setStatus(assistantEnabled ? 'idle' : 'disabled');
  }, [assistantEnabled]);

  const startRecordingRef = useRef(startRecording);
  const finishRecordingRef = useRef(finishRecording);
  startRecordingRef.current = startRecording;
  finishRecordingRef.current = finishRecording;

  useEffect(() => {
    if (!assistantEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== preferences.pushToTalkCode || event.repeat || editable(event.target) || dialogOpen()) return;
      event.preventDefault();
      void startRecordingRef.current();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== preferences.pushToTalkCode) return;
      event.preventDefault();
      void finishRecordingRef.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', cancel);
    const onVisibility = () => { if (document.visibilityState !== 'visible') cancel(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', onVisibility);
      cancel();
    };
  }, [assistantEnabled, cancel, preferences.pushToTalkCode]);

  const updatePreferences = useCallback(async (next: VoiceAssistantPreferences) => {
    if (!op) return;
    if (!next.enabled) cancel();
    const saved = await op.updateVoiceAssistant(next);
    setPreferences(saved);
  }, [cancel, op]);

  const value = useMemo(() => ({
    preferences,
    status,
    transcript,
    message,
    permission,
    available: providerRef.current?.available ?? false,
    updatePreferences,
    cancel,
  }), [cancel, message, permission, preferences, status, transcript, updatePreferences]);

  return <VoiceAssistantContext.Provider value={value}>{children}</VoiceAssistantContext.Provider>;
}

export function useOptionalVoiceAssistant(): VoiceAssistantContextValue | null {
  return useContext(VoiceAssistantContext);
}
