import test from 'node:test';
import assert from 'node:assert/strict';
import { AnnouncementCoordinator, type QueuedAnnouncement } from './announcement-coordinator.js';
import { buildPageEntryGuidance } from './page-guidance-registry.js';
import { DashboardSpeechService, waitForBrowserVoices } from './speech-service.js';
import { DEFAULT_SPOKEN_FEEDBACK_PREFERENCES, type SpokenFeedbackPreferences } from './user-preferences.js';

const FULL_GUIDANCE_PROFILE: SpokenFeedbackPreferences = {
  ...DEFAULT_SPOKEN_FEEDBACK_PREFERENCES,
  enabled: true,
  deliveryMode: 'full_guidance',
};

test('AnnouncementCoordinator priority 7 focus guidance replaces stale items and is preempted by operational events', async () => {
  const delivered: QueuedAnnouncement[] = [];
  let stopCount = 0;
  let releaseDeliver: (() => void) | null = null;

  const coordinator = new AnnouncementCoordinator(FULL_GUIDANCE_PROFILE, {
    deliver: async (a) => {
      delivered.push(a);
      if (a.priority === 7) {
        await new Promise<void>((resolve) => {
          releaseDeliver = resolve;
        });
      }
    },
    stop: () => {
      stopCount++;
      releaseDeliver?.();
      releaseDeliver = null;
    },
  });

  // Start focus guidance (priority 7)
  assert.equal(coordinator.enqueueFocusGuidance('f-1', 'Button one. Button.'), true);
  // Queue a second and third focus item rapidly -> only latest focus item stays queued
  assert.equal(coordinator.enqueueFocusGuidance('f-2', 'Button two. Button.'), true);
  assert.equal(coordinator.enqueueFocusGuidance('f-3', 'Button three. Button.'), true);
  assert.equal(coordinator.getQueueLength(), 1);

  // Now an operational error (priority 1) arrives -> interrupts active priority-7 speech & clears queued focus
  coordinator.ingestEvent({
    id: 'scan-1:scan.failed:1',
    type: 'scan.failed',
    operationId: 'scan-1',
    source: 'sse',
    timestamp: '2026-12-07T04:00:00.000Z',
    priority: 1,
    messageKey: 'op.scan.failed',
    params: { scanId: 'scan-1', scanLabel: 'example.com' },
    summarizable: false,
    requiresIntervention: false,
    terminalState: 'failed',
  });

  await new Promise((r) => setImmediate(r));
  assert.ok(stopCount >= 1);
  assert.ok(delivered.some((d) => d.priority === 1));
  assert.equal(delivered.some((d) => d.id === 'f-3'), false);

  coordinator.dispose();
});

test('AnnouncementCoordinator blocks priority 7 focus guidance in native and operational_only modes', () => {
  const delivered: QueuedAnnouncement[] = [];
  const nativeCoord = new AnnouncementCoordinator(
    { ...FULL_GUIDANCE_PROFILE, enabled: false, deliveryMode: 'native' },
    { deliver: (a) => { delivered.push(a); } }
  );
  assert.equal(nativeCoord.enqueueFocusGuidance('f-1', 'New Scan. Button.'), false);
  nativeCoord.dispose();

  const opOnlyCoord = new AnnouncementCoordinator(
    { ...FULL_GUIDANCE_PROFILE, enabled: true, deliveryMode: 'operational_only' },
    { deliver: (a) => { delivered.push(a); } }
  );
  assert.equal(opOnlyCoord.enqueueFocusGuidance('f-2', 'New Scan. Button.'), false);
  opOnlyCoord.dispose();
  assert.equal(delivered.length, 0);
});

test('buildPageEntryGuidance produces deterministic EN and AR route descriptions with live scan counts', () => {
  const scansEn = buildPageEntryGuidance('/scans', 'en', 'detailed', []);
  assert.match(scansEn, /On-the-fly Scans/i);
  assert.match(scansEn, /no currently running scans/i);

  const scansActiveAr = buildPageEntryGuidance('/scans', 'ar', 'detailed', [
    {
      scanId: 's1',
      label: 'example.sa',
      status: 'running',
      phase: 'scanning',
      sequence: 1,
      progressPercent: 50,
      completedPages: 1,
      totalPages: 2,
      discoveredPages: 2,
      requiresIntervention: false,
      hasError: false,
      updatedAt: '',
    },
  ]);
  assert.match(scansActiveAr, /الفحوصات الفورية/);
  assert.match(scansActiveAr, /1 فحوصات نشطة/);

  const evidenceEn = buildPageEntryGuidance('/evidence', 'en', 'detailed', []);
  assert.match(evidenceEn, /Evidence Viewer/i);
  assert.match(evidenceEn, /remediation/i);
});

test('waitForBrowserVoices handles asynchronous voiceschanged population', async () => {
  let voices: SpeechSynthesisVoice[] = [];
  let listener: (() => void) | null = null;
  const mockSynth = {
    getVoices: () => voices,
    addEventListener: (_event: string, cb: () => void) => {
      listener = cb;
    },
    removeEventListener: () => {},
  } as unknown as SpeechSynthesis;

  const promise = waitForBrowserVoices(mockSynth, 200);
  setTimeout(() => {
    voices = [{ lang: 'en-US', name: 'Mock EN' } as SpeechSynthesisVoice];
    listener?.();
  }, 15);

  const resolved = await promise;
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].lang, 'en-US');
});

test('DashboardSpeechService returns cancelled on interrupted/canceled without invoking Gemini fallback or corrupting newer state', async () => {
  for (const errCode of ['interrupted', 'canceled'] as const) {
    let geminiCalls = 0;
    const service = new DashboardSpeechService({
      getToken: () => 'jwt-token',
      getSpeechSynthesis: () =>
        ({
          getVoices: () => [{ lang: 'en-US', name: 'Mock EN' } as SpeechSynthesisVoice],
          speak: (u: any) => {
            setTimeout(() => u.onerror?.({ error: errCode }), 5);
          },
          cancel: () => {},
        }) as unknown as SpeechSynthesis,
      createUtterance: (text) => ({ text, lang: '', voice: null, rate: 1, onend: null, onerror: null }) as unknown as SpeechSynthesisUtterance,
      fetchFn: async () => {
        geminiCalls++;
        return new Response(null, { status: 503 });
      },
    });

    const outcome = await service.speak('New Scan. Button.', { locale: 'en', rate: 1.0 });
    assert.equal(outcome, 'cancelled');
    assert.equal(geminiCalls, 0);
    assert.equal(service.getState(), 'idle');
  }

  // Genuine browser error ('synthesis-failed') DOES fall back to Gemini TTS
  let fallbackCalls = 0;
  const fallbackService = new DashboardSpeechService({
    getToken: () => 'jwt-token',
    getSpeechSynthesis: () =>
      ({
        getVoices: () => [{ lang: 'en-US', name: 'Mock EN' } as SpeechSynthesisVoice],
        speak: (u: any) => {
          setTimeout(() => u.onerror?.({ error: 'synthesis-failed' }), 5);
        },
        cancel: () => {},
      }) as unknown as SpeechSynthesis,
    createUtterance: (text) => ({ text, lang: '', voice: null, rate: 1, onend: null, onerror: null }) as unknown as SpeechSynthesisUtterance,
    fetchFn: async () => {
      fallbackCalls++;
      return new Response(new Blob(['RIFF'], { type: 'audio/wav' }), { status: 200 });
    },
    createObjectUrl: () => 'blob:mock',
    revokeObjectUrl: () => {},
    createAudio: () =>
      ({
        playbackRate: 1,
        onended: null,
        onerror: null,
        pause: () => {},
        currentTime: 0,
        play: async function (this: { onended?: () => void }) {
          this.onended?.();
        },
      }) as unknown as HTMLAudioElement,
  });
  const fallbackOutcome = await fallbackService.speak('New Scan. Button.', { locale: 'en', rate: 1.0 });
  assert.equal(fallbackCalls, 1);
  assert.equal(fallbackOutcome, 'delivered');

  // Stale utterance callback from an older request cannot overwrite newer 'speaking' state
  const utterances: any[] = [];
  const raceService = new DashboardSpeechService({
    getToken: () => 'jwt-token',
    getSpeechSynthesis: () =>
      ({
        getVoices: () => [{ lang: 'en-US', name: 'Mock EN' } as SpeechSynthesisVoice],
        speak: (u: any) => {
          utterances.push(u);
        },
        cancel: () => {},
      }) as unknown as SpeechSynthesis,
    createUtterance: (text) => ({ text, lang: '', voice: null, rate: 1, onend: null, onerror: null }) as unknown as SpeechSynthesisUtterance,
  });

  const p1 = raceService.speak('First', { locale: 'en' });
  const p2 = raceService.speak('Second', { locale: 'en' });
  // Trigger stale error on first utterance while second is speaking
  utterances[0].onerror?.({ error: 'synthesis-failed' });
  assert.equal(await p1, 'cancelled');
  assert.equal(raceService.getState(), 'speaking');
  utterances[1].onend?.();
  assert.equal(await p2, 'delivered');
  assert.equal(raceService.getState(), 'idle');
});
