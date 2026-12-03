import type { SupportedLocale } from './date-format.ts';
import type { RawScanEventInput } from './scan-tree.ts';

export interface SimpleActivityPresentation {
  label: string;
  targetDisplay: string | null;
}

const EVENT_LABELS: Record<string, { en: string; ar: string }> = {
  crawl_discovered: {
    en: 'Page discovered',
    ar: 'تم اكتشاف صفحة',
  },
  page_started: {
    en: 'Scanning page',
    ar: 'جارٍ فحص الصفحة',
  },
  screenshot_ready: {
    en: 'Screenshot captured',
    ar: 'تم التقاط لقطة الشاشة',
  },
  page_done: {
    en: 'Page scanning completed',
    ar: 'اكتمل فحص الصفحة',
  },
  layer_status: {
    en: 'Accessibility analysis updated',
    ar: 'تم تحديث تحليل إمكانية الوصول',
  },
  agent_started: {
    en: 'AI analysis started',
    ar: 'بدأ تحليل الذكاء الاصطناعي',
  },
  agent_progress: {
    en: 'AI analysis in progress',
    ar: 'تحليل الذكاء الاصطناعي قيد التنفيذ',
  },
  agent_done: {
    en: 'AI analysis completed',
    ar: 'اكتمل تحليل الذكاء الاصطناعي',
  },
  analyst_started: {
    en: 'Deep accessibility evaluation started',
    ar: 'بدأ التقييم المتعمق لإمكانية الوصول',
  },
  analyst_done: {
    en: 'Deep accessibility evaluation completed',
    ar: 'اكتمل التقييم المتعمق لإمكانية الوصول',
  },
  manual_checkpoint: {
    en: 'Manual verification required',
    ar: 'مطلوب تحقق يدوي',
  },
  scan_done: {
    en: 'Scan completed',
    ar: 'اكتمل الفحص',
  },
  scan_canceled: {
    en: 'Scan canceled',
    ar: 'تم إلغاء الفحص',
  },
  error: {
    en: 'Scan encountered an error',
    ar: 'حدث خطأ أثناء الفحص',
  },
};

const UNKNOWN_EVENT_LABEL = {
  en: 'Scanner activity updated',
  ar: 'تم تحديث نشاط الفحص',
};

export function shortenUrlForDisplay(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const path = u.pathname === '/' ? '' : u.pathname;
    const combined = `${u.hostname}${path}`;
    return combined.length > 52 ? `${combined.slice(0, 49)}...` : combined;
  } catch {
    return trimmed.length > 52 ? `${trimmed.slice(0, 49)}...` : trimmed;
  }
}

export function formatSimpleActivityEvent(
  event: RawScanEventInput,
  locale: SupportedLocale,
  pageTitleByUrl?: Record<string, string | undefined>
): SimpleActivityPresentation {
  const mapped = EVENT_LABELS[event.type] || UNKNOWN_EVENT_LABEL;
  const label = mapped[locale];

  const title =
    event.meta?.title?.trim() ||
    (event.url && pageTitleByUrl?.[event.url]?.trim()) ||
    null;

  const targetDisplay = title || shortenUrlForDisplay(event.url) || null;

  return {
    label,
    targetDisplay,
  };
}
