import { apiClient } from '../lib/api';

type Action =
  | { type: 'navigate'; target: 'overview' | 'reports' | 'findings' | 'settings' }
  | { type: 'quick_navigation'; target: 'sidebar' | 'main_content' | 'content_reader' }
  | { type: 'reader'; target: 'read_page' | 'read_section' | 'pause' | 'resume' | 'stop' };

export type VoiceIntentResult =
  | { type: 'action'; action: Action; language: 'en' | 'ar'; responseText: string }
  | { type: 'clarification' | 'unsupported'; language: 'en' | 'ar'; responseText: string };

function decodeAction(value: unknown): Action | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const action = value as Record<string, unknown>;
  if (Object.keys(action).sort().join(',') !== 'target,type') return null;
  if (action.type === 'navigate' && ['overview', 'reports', 'findings', 'settings'].includes(String(action.target))) return action as Action;
  if (action.type === 'quick_navigation' && ['sidebar', 'main_content', 'content_reader'].includes(String(action.target))) return action as Action;
  if (action.type === 'reader' && ['read_page', 'read_section', 'pause', 'resume', 'stop'].includes(String(action.target))) return action as Action;
  return null;
}

function decodeResponse(value: unknown): VoiceIntentResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result = value as Record<string, unknown>;
  if ((result.language !== 'en' && result.language !== 'ar') || typeof result.responseText !== 'string' || !result.responseText.trim() || result.responseText.length > 280) return null;
  if (result.type === 'clarification' || result.type === 'unsupported') {
    return Object.keys(result).sort().join(',') === 'language,responseText,type' ? result as VoiceIntentResult : null;
  }
  const action = decodeAction(result.action);
  if (result.type !== 'action' || !action || Object.keys(result).sort().join(',') !== 'action,language,responseText,type') return null;
  return { type: 'action', action, language: result.language, responseText: result.responseText };
}

export async function interpretVoiceIntent(
  transcript: string,
  language: 'auto' | 'en' | 'ar',
  pageId: string,
): Promise<VoiceIntentResult | null> {
  try {
    const result = await apiClient.post<unknown>('/api/voice/interpret', { transcript, language, pageId });
    return decodeResponse(result);
  } catch {
    return null;
  }
}
