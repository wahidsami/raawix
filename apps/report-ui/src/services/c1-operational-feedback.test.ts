import test from 'node:test';
import assert from 'node:assert/strict';
import { AnnouncementCoordinator, type QueuedAnnouncement } from './announcement-coordinator.js';
import { normalizeSseScanEvent, type MonitoredOperationState } from './operational-events.js';
import { DashboardSpeechService, hasVerifiedBrowserVoice } from './speech-service.js';
import {
  clearUserPreferencesCache,
  DEFAULT_VOICE_GUIDANCE_OPTIONS,
  getCachedUserPreferences,
  setCachedUserPreferences,
  type SpokenFeedbackPreferences,
} from './user-preferences.js';

const AGREED_PROFILE: SpokenFeedbackPreferences = {
  enabled: true,
  deliveryMode: 'full_guidance',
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

function createFakeTimers() {
  let nextId = 1;
  const tasks = new Map<number, { fn: () => void; ms: number }>();
  return {
    timers: {
      setInterval: (fn: () => void, ms: number) => {
        const id = nextId++;
        tasks.set(id, { fn, ms });
        return id as unknown as ReturnType<typeof setInterval>;
      },
      clearInterval: (id: ReturnType<typeof setInterval>) => {
        tasks.delete(id as unknown as number);
      },
    },
    getTaskCount: () => tasks.size,
    getIntervals: () => Array.from(tasks.values()).map((t) => t.ms),
    tickAll: () => {
      for (const task of tasks.values()) {
        task.fn();
      }
    },
  };
}

test('AnnouncementCoordinator schedules 5-minute progress summaries and stops when no active scans remain', async () => {
  const delivered: QueuedAnnouncement[] = [];
  const fake = createFakeTimers();
  const coordinator = new AnnouncementCoordinator(
    AGREED_PROFILE,
    { deliver: (a) => { delivered.push(a); } },
    fake.timers
  );

  // No active operations -> scheduler does not start
  assert.equal(fake.getTaskCount(), 0);

  const activeOp: MonitoredOperationState = {
    scanId: 'scan-1',
    label: 'example.com',
    status: 'running',
    phase: 'scanning',
    sequence: 4,
    progressPercent: 45,
    completedPages: 2,
    totalPages: 5,
    discoveredPages: 5,
    requiresIntervention: false,
    hasError: false,
    updatedAt: '2026-12-07T03:00:00.000Z',
  };

  coordinator.syncActiveOperations([activeOp]);
  assert.equal(fake.getTaskCount(), 1);
  assert.deepEqual(fake.getIntervals(), [5 * 60_000]);

  // First 5-min tick reports real progress
  fake.tickAll();
  await new Promise((r) => setImmediate(r));
  assert.equal(delivered.length, 1);
  assert.match(delivered[0].text, /example\.com/);
  assert.match(delivered[0].text, /45%/);

  // Second 5-min tick with unchanged sequence reports honest no-progress
  fake.tickAll();
  await new Promise((r) => setImmediate(r));
  assert.equal(delivered.length, 2);
  assert.match(delivered[1].text, /no new progress has been reported/i);

  // Completion immediately delivers completion & stops scheduler
  coordinator.ingestEvent({
    id: 'scan-1:scan.completed:5',
    type: 'scan.completed',
    operationId: 'scan-1',
    source: 'sse',
    sequence: 5,
    timestamp: '2026-12-07T03:06:00.000Z',
    priority: 2,
    messageKey: 'op.scan.completed',
    params: { scanId: 'scan-1', scanLabel: 'example.com' },
    summarizable: false,
    requiresIntervention: false,
    terminalState: 'completed',
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(fake.getTaskCount(), 0);
  assert.equal(delivered.length, 3);
  assert.match(delivered[2].text, /Scan completed for example\.com/i);

  coordinator.dispose();
});

test('AnnouncementCoordinator aggregates multiple active scans and supports Arabic', () => {
  const delivered: QueuedAnnouncement[] = [];
  const fake = createFakeTimers();
  const coordinator = new AnnouncementCoordinator(
    { ...AGREED_PROFILE, progressIntervalMinutes: 2 },
    { deliver: (a) => { delivered.push(a); } },
    fake.timers
  );
  coordinator.setDashboardLocale('ar');

  const ops: MonitoredOperationState[] = [
    { scanId: 's1', label: 'a.sa', status: 'running', phase: 'scanning', sequence: 1, progressPercent: 20, completedPages: 1, totalPages: 5, discoveredPages: 5, requiresIntervention: false, hasError: false, updatedAt: '' },
    { scanId: 's2', label: 'b.sa', status: 'running', phase: 'discovering', sequence: 1, progressPercent: 10, completedPages: 0, totalPages: null, discoveredPages: 2, requiresIntervention: false, hasError: false, updatedAt: '' },
    { scanId: 's3', label: 'c.sa', status: 'paused', phase: 'paused', sequence: 2, progressPercent: 30, completedPages: 1, totalPages: 3, discoveredPages: 3, requiresIntervention: true, hasError: false, updatedAt: '' },
    { scanId: 's4', label: 'd.sa', status: 'running', phase: 'scanning', sequence: 3, progressPercent: 50, completedPages: 2, totalPages: 4, discoveredPages: 4, requiresIntervention: false, hasError: true, updatedAt: '' },
  ];

  coordinator.syncActiveOperations(ops);
  assert.deepEqual(fake.getIntervals(), [2 * 60_000]);

  fake.tickAll();
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].locale, 'ar');
  assert.match(delivered[0].text, /4 فحوصات نشطة/);
  assert.match(delivered[0].text, /2 قيد التقدم/);
  assert.match(delivered[0].text, /1 بانتظار التحقق/);
  assert.match(delivered[0].text, /1 لديها تنبيهات/);

  coordinator.dispose();
});

test('AnnouncementCoordinator deduplicates, prioritizes errors, and suppresses stale post-completion starts', async () => {
  const delivered: QueuedAnnouncement[] = [];
  let stopCalls = 0;
  const coordinator = new AnnouncementCoordinator(AGREED_PROFILE, {
    deliver: async (a) => {
      delivered.push(a);
    },
    stop: () => {
      stopCalls++;
    },
  });

  const startEv = {
    id: 's1:scan.started:1',
    type: 'scan.started' as const,
    operationId: 's1',
    source: 'sse' as const,
    timestamp: '2026-12-07T03:00:00.000Z',
    priority: 4 as const,
    messageKey: 'op.scan.started',
    params: { scanId: 's1', scanLabel: 'example.com', phase: 'queued' },
    summarizable: false,
    requiresIntervention: false,
  };

  assert.equal(coordinator.ingestEvent(startEv), true);
  // Duplicate event ID suppressed
  assert.equal(coordinator.ingestEvent(startEv), false);

  // Critical error triggers stop() to preempt lower-priority playback
  coordinator.ingestEvent({
    id: 's1:scan.failed:2',
    type: 'scan.failed',
    operationId: 's1',
    source: 'sse',
    timestamp: '2026-12-07T03:01:00.000Z',
    priority: 1,
    messageKey: 'op.scan.failed',
    params: { scanId: 's1', scanLabel: 'example.com' },
    summarizable: false,
    requiresIntervention: false,
    terminalState: 'failed',
  });
  assert.ok(stopCalls >= 1);

  // Stale start after terminal failure is suppressed
  assert.equal(
    coordinator.ingestEvent({ ...startEv, id: 's1:scan.started:replay' }),
    false
  );
  await new Promise((r) => setImmediate(r));
  assert.equal(delivered.length, 2);

  coordinator.dispose();
});

test('normalizeSseScanEvent maps backend scan_progress and manual_checkpoint payloads accurately', () => {
  const checkpoint = normalizeSseScanEvent(
    { type: 'manual_checkpoint', scanId: 'scan-9', timestamp: '2026-12-07T03:00:00.000Z', message: 'OTP required' },
    'portal.gov.sa'
  );
  assert.equal(checkpoint?.type, 'scan.checkpoint');
  assert.equal(checkpoint?.requiresIntervention, true);
  assert.equal(checkpoint?.priority, 3);

  const phase = normalizeSseScanEvent(
    {
      type: 'scan_progress',
      scanId: 'scan-9',
      progress: {
        scanId: 'scan-9',
        phase: 'evaluating',
        sequence: 7,
        discoveredPages: 3,
        totalPages: 3,
        completedPages: 3,
        failedPages: 0,
        skippedPages: 0,
        activePages: 0,
        queuedPages: 0,
        progressPercent: 92,
        startedAt: '2026-12-07T03:00:00.000Z',
        updatedAt: '2026-12-07T03:01:00.000Z',
        estimatedRemainingSeconds: 10,
        estimateConfidence: 'high',
        etaMessageKey: 'less_than_15s',
        etaRangeSeconds: null,
        activeUrls: [],
        attempt: 1,
        storeHealthy: true,
      },
    },
    'portal.gov.sa',
    'scanning'
  );
  assert.equal(phase?.type, 'scan.phase_changed');
  assert.equal(phase?.sequence, 7);
});

test('DashboardSpeechService never uses English voice for Arabic and falls back to /api/auth/tts cleanly', async () => {
  const englishOnlySynth = {
    getVoices: () => [{ lang: 'en-US', name: 'English' } as SpeechSynthesisVoice],
    speak: () => {
      throw new Error('Should never invoke English voice for Arabic');
    },
    cancel: () => {},
  } as unknown as SpeechSynthesis;

  assert.equal(hasVerifiedBrowserVoice('ar', englishOnlySynth), null);
  assert.ok(hasVerifiedBrowserVoice('en', englishOnlySynth));

  let ttsEndpointCalled = false;
  const service = new DashboardSpeechService({
    getToken: () => 'jwt-token',
    getSpeechSynthesis: () => englishOnlySynth,
    fetchFn: async (input) => {
      ttsEndpointCalled = String(input).includes('/api/auth/tts');
      return new Response(new Blob(['RIFF'], { type: 'audio/wav' }), { status: 200 });
    },
    createObjectUrl: () => 'blob:mock-audio',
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

  const res = await service.speak('مرحبا', { locale: 'ar', rate: 1.0 });
  assert.equal(ttsEndpointCalled, true);
  assert.equal(res, 'delivered');

  // Gemini TTS failure returns 'failed' without throwing
  const failingService = new DashboardSpeechService({
    getToken: () => 'jwt-token',
    getSpeechSynthesis: () => null,
    fetchFn: async () => new Response(JSON.stringify({ error: 'down' }), { status: 502 }),
  });
  const failRes = await failingService.speak('مرحبا', { locale: 'ar', rate: 1.0 });
  assert.equal(failRes, 'failed');

  // Mute prevents playback
  failingService.setMuted(true);
  assert.equal(await failingService.speak('Hello', { locale: 'en' }), 'muted');
});

test('Client user preference cache clears cleanly on sign-out', () => {
  setCachedUserPreferences({ accessibilityModeEnabled: false, spokenFeedback: AGREED_PROFILE });
  assert.equal(getCachedUserPreferences()?.spokenFeedback.enabled, true);
  clearUserPreferencesCache();
  assert.equal(getCachedUserPreferences(), null);
});

test('Coordinator removes queued progress summaries when authoritative active operations become empty', async () => {
  const delivered: QueuedAnnouncement[] = [];
  const coordinator = new AnnouncementCoordinator(AGREED_PROFILE, { deliver: (a) => { delivered.push(a); } });
  coordinator.syncActiveOperations([{ scanId: 'stale', label: 'old.example', status: 'discovering', phase: 'discovering', sequence: 0, progressPercent: null, completedPages: 0, totalPages: null, discoveredPages: 0, requiresIntervention: false, hasError: false, updatedAt: '2026-12-01T00:00:00Z' }]);
  coordinator.emitScheduledProgressSummary();
  coordinator.syncActiveOperations([]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(coordinator.getQueueLength(), 0);
  coordinator.dispose();
});

test('Operational summaries use neutral wording and never imply user ownership', async () => {
  const delivered: QueuedAnnouncement[] = [];
  const coordinator = new AnnouncementCoordinator(AGREED_PROFILE, { deliver: (a) => { delivered.push(a); } });
  coordinator.syncActiveOperations([{ scanId: 'entity-scan', label: 'entity.example', status: 'running', phase: 'scanning', sequence: 1, progressPercent: 25, completedPages: 1, totalPages: 4, discoveredPages: 4, requiresIntervention: false, hasError: false, updatedAt: new Date().toISOString() }]);
  coordinator.emitScheduledProgressSummary();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(delivered[0].text, /The scan for entity\.example is running/);
  assert.doesNotMatch(delivered[0].text, /Your scan/);
  coordinator.dispose();
});

test('Discovery lifecycle SSE events never normalize to completed accessibility scans', () => {
  assert.equal(normalizeSseScanEvent({ type: 'discovery_done', scanId: 'discovery-1', totals: { pages: 3 }, timestamp: '2026-12-08T00:00:00Z' }, 'example.com'), null);
  assert.equal(normalizeSseScanEvent({ type: 'discovery_completed_state', scanId: 'discovery-1', timestamp: '2026-12-08T00:00:00Z' }, 'example.com'), null);
  assert.equal(normalizeSseScanEvent({ type: 'scan_done', scanId: 'discovery-1', totals: { pages: 3 }, discoveredUrls: ['https://example.com'] as never, timestamp: '2026-12-08T00:00:00Z' } as any, 'example.com'), null);
});
