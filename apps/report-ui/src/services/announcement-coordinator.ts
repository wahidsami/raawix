import type {
  MonitoredOperationState,
  NormalizedOperationalEvent,
  OperationalPriority,
} from './operational-events';
import type { SpokenFeedbackPreferences } from './user-preferences';

export type AnnouncementPriority = OperationalPriority | 7;

export interface QueuedAnnouncement {
  id: string;
  operationId: string;
  priority: AnnouncementPriority;
  text: string;
  locale: 'en' | 'ar';
  createdAt: number;
  kind: 'event' | 'progress_summary' | 'focus_guidance';
}

export interface AnnouncementDeliveryTarget {
  deliver(announcement: QueuedAnnouncement): Promise<void> | void;
  stop?(): void;
}

export interface TimerApi {
  setInterval: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearInterval: (id: ReturnType<typeof setInterval>) => void;
}

const MAX_QUEUE_SIZE = 12;
const MAX_SEEN_KEYS = 500;
const DEFAULT_DELIVERY_TIMEOUT_MS = 15_000;

function phaseLabel(phase: string | undefined, locale: 'en' | 'ar'): string {
  const p = (phase || 'running').toLowerCase();
  const map: Record<string, { en: string; ar: string }> = {
    queued: { en: 'queued', ar: 'في قائمة الانتظار' },
    discovering: { en: 'discovery', ar: 'الاستكشاف' },
    scanning: { en: 'analysis', ar: 'التحليل' },
    running: { en: 'analysis', ar: 'التحليل' },
    evaluating: { en: 'evaluation', ar: 'التقييم' },
    finalizing: { en: 'finalizing', ar: 'الإنهاء' },
    paused: { en: 'paused for intervention', ar: 'متوقف بانتظار التدخل' },
    completed: { en: 'completed', ar: 'مكتمل' },
    failed: { en: 'failed', ar: 'فشل' },
    canceled: { en: 'canceled', ar: 'ملغى' },
  };
  return (map[p] || map.running)[locale];
}

function fileTypeLabel(fileType: string | undefined, locale: 'en' | 'ar'): string {
  switch (fileType) {
    case 'executive_pdf':
      return locale === 'ar' ? 'تقرير PDF التنفيذي' : 'executive PDF report';
    case 'technical_pdf':
      return locale === 'ar' ? 'تقرير PDF التقني' : 'technical PDF report';
    case 'excel':
      return locale === 'ar' ? 'ملف Excel' : 'Excel workbook';
    case 'csv':
      return locale === 'ar' ? 'ملف CSV' : 'CSV export';
    default:
      return locale === 'ar' ? 'التقرير' : 'report';
  }
}

export function formatOperationalEventMessage(
  event: NormalizedOperationalEvent,
  locale: 'en' | 'ar',
  detail: 'concise' | 'detailed'
): string {
  const label = String(event.params.scanLabel || event.operationId || '');
  const phase = phaseLabel(event.params.phase ? String(event.params.phase) : undefined, locale);
  const fileType = fileTypeLabel(event.params.fileType ? String(event.params.fileType) : undefined, locale);

  switch (event.type) {
    case 'scan.started':
      return locale === 'ar'
        ? detail === 'detailed'
          ? `بدأ الفحص للموقع ${label}. المرحلة الحالية: ${phase}.`
          : `بدأ الفحص للموقع ${label}.`
        : detail === 'detailed'
          ? `Scan started for ${label}. Current phase: ${phase}.`
          : `Scan started for ${label}.`;

    case 'scan.phase_changed':
      return locale === 'ar'
        ? detail === 'detailed'
          ? `انتقل الفحص ${label} إلى مرحلة ${phase}.`
          : `الفحص ${label}: مرحلة ${phase}.`
        : detail === 'detailed'
          ? `Scan ${label} moved to the ${phase} phase.`
          : `Scan ${label}: ${phase} phase.`;

    case 'scan.completed':
      return locale === 'ar'
        ? detail === 'detailed'
          ? `اكتمل الفحص للموقع ${label} بنجاح. التقرير جاهز للمراجعة.`
          : `اكتمل الفحص للموقع ${label}.`
        : detail === 'detailed'
          ? `Scan completed for ${label}. The report is ready to review.`
          : `Scan completed for ${label}.`;

    case 'scan.failed':
      return locale === 'ar'
        ? `فشل الفحص للموقع ${label}. يرجى مراجعة التفاصيل.`
        : `Scan failed for ${label}. Please review the details.`;

    case 'scan.canceled':
      return locale === 'ar' ? `تم إلغاء الفحص للموقع ${label}.` : `Scan canceled for ${label}.`;

    case 'scan.checkpoint':
      return locale === 'ar'
        ? `الفحص ${label} متوقف وبانتظار تدخل المستخدم أو رمز التحقق للمتابعة.`
        : `Scan ${label} is paused and waiting for user intervention or verification to continue.`;

    case 'export.started':
      return locale === 'ar'
        ? `بدأ إنشاء ${fileType}${label ? ` للفحص ${label}` : ''}.`
        : `Your ${fileType}${label ? ` for scan ${label}` : ''} has started generating.`;

    case 'export.completed':
      return locale === 'ar'
        ? `${fileType}${label ? ` للفحص ${label}` : ''} جاهز وتم تنزيله.`
        : `Your ${fileType}${label ? ` for scan ${label}` : ''} is ready.`;

    case 'export.failed':
      return locale === 'ar'
        ? `فشل إنشاء ${fileType}${label ? ` للفحص ${label}` : ''}.`
        : `Failed to generate your ${fileType}${label ? ` for scan ${label}` : ''}.`;

    case 'auth.expired':
      return locale === 'ar'
        ? 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجدداً.'
        : 'Your session has expired. Please sign in again.';

    case 'permission.denied':
      return locale === 'ar'
        ? 'ليس لديك الصلاحية لتنفيذ هذا الإجراء.'
        : 'Permission denied for this operation.';

    case 'validation.failed':
      return locale === 'ar'
        ? 'تعذر التحقق من المدخلات المطلوبة. يرجى مراجعة البيانات.'
        : 'Validation failed for the requested operation.';

    case 'system.warning':
    default:
      return locale === 'ar'
        ? `تنبيه في الفحص ${label}: ${String(event.params.message || 'حدث خطأ غير متوقع')}`
        : `Issue reported for ${label}: ${String(event.params.message || 'An unexpected error occurred.')}`;
  }
}

export class AnnouncementCoordinator {
  private preferences: SpokenFeedbackPreferences;
  private dashboardLocale: 'en' | 'ar' = 'en';
  private deliveryTarget: AnnouncementDeliveryTarget;
  private timers: TimerApi;
  private queue: QueuedAnnouncement[] = [];
  private seenKeys = new Set<string>();
  private seenOrder: string[] = [];
  private lastPhaseByOperation = new Map<string, string>();
  private terminalOperations = new Set<string>();
  private activeOperations = new Map<string, MonitoredOperationState>();
  private lastSummarySequenceByOperation = new Map<string, number>();
  private progressTimerId: ReturnType<typeof setInterval> | null = null;
  private activeIntervalMinutes: number | null = null;
  private delivering = false;
  private activeAnnouncementPriority: AnnouncementPriority | null = null;
  private deliveryEpoch = 0;
  private deliveryTimeoutMs: number;
  private paused = false;
  private disposed = false;

  constructor(
    initialPreferences: SpokenFeedbackPreferences,
    deliveryTarget: AnnouncementDeliveryTarget,
    timers: TimerApi = {
      setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
      clearInterval: (id) => globalThis.clearInterval(id),
    },
    deliveryTimeoutMs = DEFAULT_DELIVERY_TIMEOUT_MS
  ) {
    this.preferences = initialPreferences;
    this.deliveryTarget = deliveryTarget;
    this.timers = timers;
    this.deliveryTimeoutMs = deliveryTimeoutMs;
  }

  resolveLocale(): 'en' | 'ar' {
    if (this.preferences.language === 'en' || this.preferences.language === 'ar') {
      return this.preferences.language;
    }
    return this.dashboardLocale;
  }

  setDashboardLocale(locale: 'en' | 'ar'): void {
    this.dashboardLocale = locale;
  }

  updatePreferences(next: SpokenFeedbackPreferences): void {
    const prevEnabled = this.preferences.enabled;
    const prevProgress = this.preferences.events.progress;
    const prevInterval = this.preferences.progressIntervalMinutes;
    this.preferences = next;

    if (!next.enabled) {
      this.clearQueue();
      this.stopProgressScheduler();
      this.deliveryTarget.stop?.();
      return;
    }

    if (
      prevEnabled !== next.enabled ||
      prevProgress !== next.events.progress ||
      prevInterval !== next.progressIntervalMinutes
    ) {
      this.syncProgressScheduler();
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.deliveryTarget.stop?.();
    } else {
      void this.flushNext();
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  getQueueLength(): number {
    return this.queue.length;
  }

  clearQueue(): void {
    this.queue = [];
  }

  dispose(): void {
    this.disposed = true;
    this.clearQueue();
    this.stopProgressScheduler();
    this.deliveryTarget.stop?.();
  }

  resume(): void {
    // React Strict Mode intentionally runs effect setup -> cleanup -> setup in the same mount.
    // React effects may therefore dispose and immediately reuse this coordinator instance.
    this.disposed = false;
  }

  syncActiveOperations(operations: MonitoredOperationState[]): void {
    const nextMap = new Map<string, MonitoredOperationState>();
    for (const op of operations) {
      nextMap.set(op.scanId, op);
      if (op.phase) {
        this.lastPhaseByOperation.set(op.scanId, op.phase);
      }
    }
    this.activeOperations = nextMap;
    this.queue = this.queue.filter((item) => item.kind !== 'progress_summary');
    if (this.delivering && this.activeAnnouncementPriority === 6) {
      this.deliveryTarget.stop?.();
    }
    this.syncProgressScheduler();
  }

  markOperationKnownState(operationId: string, phase?: string, terminal?: boolean): void {
    if (phase) this.lastPhaseByOperation.set(operationId, phase);
    if (terminal) this.terminalOperations.add(operationId);
  }

  ingestEvent(event: NormalizedOperationalEvent): boolean {
    if (this.disposed) return false;

    // Suppress duplicate events
    if (this.seenKeys.has(event.id)) {
      return false;
    }
    this.recordSeenKey(event.id);

    // Suppress stale events for already terminal operations
    if (
      this.terminalOperations.has(event.operationId) &&
      (event.type === 'scan.started' ||
        event.type === 'scan.phase_changed' ||
        event.type === 'scan.progress' ||
        event.type === 'scan.checkpoint')
    ) {
      return false;
    }

    // Track phase transitions & terminal state
    if (event.type === 'scan.phase_changed') {
      const nextPhase = String(event.params.phase || '');
      const prevPhase = this.lastPhaseByOperation.get(event.operationId);
      if (nextPhase && nextPhase === prevPhase) {
        return false;
      }
      if (nextPhase) {
        this.lastPhaseByOperation.set(event.operationId, nextPhase);
      }
    }

    if (event.terminalState) {
      this.terminalOperations.add(event.operationId);
      this.activeOperations.delete(event.operationId);
      // Cancel obsolete queued progress/phase announcements for this completed/failed operation
      this.queue = this.queue.filter(
        (item) => !(item.operationId === event.operationId && item.priority > event.priority)
      );
      this.syncProgressScheduler();
    }

    // Never enqueue raw per-page scan.progress ticks — progress is delivered via scheduled summaries
    if (event.type === 'scan.progress') {
      return false;
    }

    if (!this.isEventEnabledByPreferences(event)) {
      return false;
    }

    const locale = this.resolveLocale();
    const text = formatOperationalEventMessage(event, locale, this.preferences.detail);

    this.enqueue({
      id: event.id,
      operationId: event.operationId,
      priority: event.priority,
      text,
      locale,
      createdAt: Date.now(),
      kind: 'event',
    });

    return true;
  }

  /**
   * Enqueue low-priority (7) focus/page guidance. Replaceable slot: cancels any queued or active
   * priority-7 speech so rapid Tab movement never accumulates stale announcements, while never
   * interrupting higher-priority operational events (1-6).
   */
  enqueueFocusGuidance(id: string, text: string, localeOverride?: 'en' | 'ar'): boolean {
    if (
      this.disposed ||
      this.paused ||
      !this.preferences.enabled ||
      this.preferences.deliveryMode !== 'full_guidance'
    ) {
      return false;
    }
    const trimmed = text.trim();
    if (!trimmed) return false;

    // Replace any queued focus_guidance item (do not accumulate stale Tab presses)
    this.queue = this.queue.filter((item) => item.kind !== 'focus_guidance');

    // If focus guidance is currently speaking, stop it so the new focus target speaks immediately;
    // if an operational event (priority 1-6) is speaking, let it finish first.
    if (this.delivering && this.activeAnnouncementPriority === 7) {
      this.deliveryTarget.stop?.();
    }

    this.enqueue({
      id,
      operationId: '__focus__',
      priority: 7,
      text: trimmed,
      locale: localeOverride ?? this.resolveLocale(),
      createdAt: Date.now(),
      kind: 'focus_guidance',
    });
    return true;
  }

  /**
   * Deterministic entry point for triggering one scheduled progress summary cycle (also called by interval timer).
   */
  emitScheduledProgressSummary(): boolean {
    if (this.disposed || !this.preferences.enabled || !this.preferences.events.progress) {
      return false;
    }

    const active = Array.from(this.activeOperations.values());
    if (active.length === 0) {
      this.stopProgressScheduler();
      return false;
    }

    const locale = this.resolveLocale();
    let text = '';

    if (active.length === 1) {
      const op = active[0];
      const prevSeq = this.lastSummarySequenceByOperation.get(op.scanId);
      const madeProgress = prevSeq === undefined || op.sequence > prevSeq;
      this.lastSummarySequenceByOperation.set(op.scanId, op.sequence);

      if (!madeProgress) {
        text =
          locale === 'ar'
            ? `الفحص للموقع ${op.label} ما زال قيد التشغيل، ولم يتم تسجيل تقدم جديد بعد. لم يكتمل الفحص حتى الآن.`
            : `The scan for ${op.label} is still running, but no new progress has been reported. No completion has been detected.`;
      } else {
        const phase = phaseLabel(op.phase || op.status, locale);
        const pctPart =
          typeof op.progressPercent === 'number'
            ? locale === 'ar'
              ? ` (${Math.round(op.progressPercent)}٪)`
              : ` (${Math.round(op.progressPercent)}%)`
            : '';
        text =
          locale === 'ar'
            ? op.requiresIntervention
              ? `الفحص للموقع ${op.label} متوقف في مرحلة ${phase} وبانتظار تدخل المستخدم.`
              : `فحص الموقع ${op.label} قيد التشغيل في مرحلة ${phase}${pctPart}. لا يلزم أي إجراء.`
            : op.requiresIntervention
              ? `The scan for ${op.label} is paused in the ${phase} phase and requires intervention.`
              : `The scan for ${op.label} is running. Current phase: ${phase}${pctPart}. No action is required.`;
      }
    } else {
      let progressingCount = 0;
      let waitingCount = 0;
      let issueCount = 0;
      for (const op of active) {
        this.lastSummarySequenceByOperation.set(op.scanId, op.sequence);
        if (op.hasError) {
          issueCount++;
        } else if (op.requiresIntervention || op.status === 'paused' || op.phase === 'paused') {
          waitingCount++;
        } else {
          progressingCount++;
        }
      }

      text =
        locale === 'ar'
          ? `تعمل في راوي إكس حالياً ${active.length} فحوصات نشطة: ${progressingCount} قيد التقدم، ${waitingCount} بانتظار التحقق، و${issueCount} لديها تنبيهات.`
          : `Raawi X currently has ${active.length} active scans: ${progressingCount} progressing normally, ${waitingCount} waiting for intervention, and ${issueCount} with reported issues.`;
    }

    // Discard any stale queued progress summary before adding the latest
    this.queue = this.queue.filter((item) => item.kind !== 'progress_summary');

    this.enqueue({
      id: `progress-summary:${Date.now()}`,
      operationId: active.length === 1 ? active[0].scanId : '__multi__',
      priority: 6,
      text,
      locale,
      createdAt: Date.now(),
      kind: 'progress_summary',
    });

    return true;
  }

  private isEventEnabledByPreferences(event: NormalizedOperationalEvent): boolean {
    if (!this.preferences.enabled) return false;
    switch (event.type) {
      case 'scan.started':
        return this.preferences.events.start;
      case 'scan.phase_changed':
        return this.preferences.events.progress;
      case 'scan.completed':
      case 'scan.canceled':
        return this.preferences.events.complete;
      case 'scan.failed':
      case 'scan.checkpoint':
      case 'auth.expired':
      case 'permission.denied':
      case 'validation.failed':
      case 'system.warning':
        return this.preferences.events.errors;
      case 'export.started':
      case 'export.completed':
      case 'export.failed':
        return this.preferences.events.export;
      default:
        return false;
    }
  }

  private enqueue(item: QueuedAnnouncement): void {
    // Priority insertion (lower priority number first, FIFO within same priority)
    let insertIdx = this.queue.length;
    for (let i = 0; i < this.queue.length; i++) {
      if (item.priority < this.queue[i].priority) {
        insertIdx = i;
        break;
      }
    }
    this.queue.splice(insertIdx, 0, item);

    // Bounded queue: drop lowest-priority (highest priority number) items from tail
    while (this.queue.length > MAX_QUEUE_SIZE) {
      this.queue.pop();
    }

    // Operational events (1-6) interrupt active priority-7 focus guidance;
    // critical priority-1 errors interrupt any lower-priority playback.
    if (
      this.delivering &&
      !this.paused &&
      ((item.priority <= 6 && this.activeAnnouncementPriority === 7) || item.priority === 1)
    ) {
      this.deliveryTarget.stop?.();
    }

    if (item.priority <= 3) {
      this.queue = this.queue.filter((q) => q.kind !== 'focus_guidance');
    }

    void this.flushNext();
  }

  private async flushNext(): Promise<void> {
    if (this.disposed || this.paused || this.delivering || this.queue.length === 0) {
      return;
    }
    const next = this.queue.shift();
    if (!next) return;

    this.delivering = true;
    this.activeAnnouncementPriority = next.priority;
    const epoch = ++this.deliveryEpoch;
    let watchdogTimer: ReturnType<typeof setTimeout> | null = null;

    try {
      await Promise.race([
        Promise.resolve(this.deliveryTarget.deliver(next)),
        new Promise<void>((resolve) => {
          watchdogTimer = globalThis.setTimeout(() => {
            if (this.deliveryEpoch === epoch) {
              try {
                this.deliveryTarget.stop?.();
              } catch {
                // Ignore stop errors in watchdog
              }
            }
            resolve();
          }, this.deliveryTimeoutMs);
        }),
      ]);
    } finally {
      if (watchdogTimer !== null) {
        globalThis.clearTimeout(watchdogTimer);
      }
      if (this.deliveryEpoch === epoch) {
        this.delivering = false;
        this.activeAnnouncementPriority = null;
      }
      if (!this.disposed && !this.paused && this.queue.length > 0) {
        void this.flushNext();
      }
    }
  }

  private syncProgressScheduler(): void {
    const shouldRun =
      !this.disposed &&
      this.preferences.enabled &&
      this.preferences.events.progress &&
      this.activeOperations.size > 0;

    if (!shouldRun) {
      this.stopProgressScheduler();
      return;
    }

    if (this.progressTimerId !== null && this.activeIntervalMinutes === this.preferences.progressIntervalMinutes) {
      return;
    }

    this.stopProgressScheduler();
    const intervalMs = this.preferences.progressIntervalMinutes * 60_000;
    this.activeIntervalMinutes = this.preferences.progressIntervalMinutes;
    this.progressTimerId = this.timers.setInterval(() => {
      this.emitScheduledProgressSummary();
    }, intervalMs);
  }

  private stopProgressScheduler(): void {
    if (this.progressTimerId !== null) {
      this.timers.clearInterval(this.progressTimerId);
      this.progressTimerId = null;
      this.activeIntervalMinutes = null;
    }
  }

  private recordSeenKey(key: string): void {
    this.seenKeys.add(key);
    this.seenOrder.push(key);
    while (this.seenOrder.length > MAX_SEEN_KEYS) {
      const oldest = this.seenOrder.shift();
      if (oldest) this.seenKeys.delete(oldest);
    }
  }
}
