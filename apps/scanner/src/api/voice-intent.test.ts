import { describe, expect, it, vi } from 'vitest';
import { DashboardVoiceIntentService, voiceIntentRequestSchema } from './voice-intent.js';

const input = { transcript: 'take me to my previous assessments', language: 'en' as const, pageId: 'overview' };

describe('DashboardVoiceIntentService', () => {
  it('accepts bounded strict request bodies', () => {
    expect(voiceIntentRequestSchema.safeParse(input).success).toBe(true);
    expect(voiceIntentRequestSchema.safeParse({ ...input, transcript: 'x'.repeat(501) }).success).toBe(false);
    expect(voiceIntentRequestSchema.safeParse({ ...input, route: '/settings' }).success).toBe(false);
  });

  it('accepts only approved navigation actions', async () => {
    const service = new DashboardVoiceIntentService(vi.fn().mockResolvedValue(JSON.stringify({
      type: 'action', action: { type: 'navigate', target: 'reports' }, language: 'en', responseText: 'Opening reports.',
    })));
    expect(await service.interpret(input, 'user:1')).toMatchObject({
      type: 'action', action: { type: 'navigate', target: 'reports' },
    });
  });

  it.each([
    JSON.stringify({ type: 'action', action: { type: 'navigate', target: '/admin' }, language: 'en', responseText: 'No.' }),
    JSON.stringify({ type: 'action', action: { type: 'reader', target: 'delete_everything' }, language: 'en', responseText: 'No.' }),
    '{broken json',
    JSON.stringify({ type: 'unsupported', language: 'en', responseText: 'No.', javascript: 'alert(1)' }),
  ])('rejects invalid provider output safely', async (raw) => {
    const service = new DashboardVoiceIntentService(vi.fn().mockResolvedValue(raw));
    const result = await service.interpret(input, 'user:1');
    expect(result.type).toBe('unsupported');
  });

  it('falls back safely on provider failure', async () => {
    const service = new DashboardVoiceIntentService(vi.fn().mockRejectedValue(new Error('timeout')));
    expect(await service.interpret(input, 'user:1')).toMatchObject({ type: 'unsupported', language: 'en' });
  });

  it('passes Arabic natural language with authenticated tenant identity', async () => {
    const provider = vi.fn().mockResolvedValue(JSON.stringify({
      type: 'action', action: { type: 'reader', target: 'read_page' }, language: 'ar', responseText: 'سأقرأ الصفحة.',
    }));
    const service = new DashboardVoiceIntentService(provider);
    await service.interpret({ transcript: 'اريد سماع محتوى هذه الشاشة', language: 'ar', pageId: 'overview' }, 'user:42');
    expect(provider).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('محتوى'), 'user:42');
  });
});
