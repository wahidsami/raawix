export type ApprovedVoiceCommand =
  | { type: 'navigate'; route: '/reports' | '/findings' | '/settings' | '/' }
  | { type: 'quick_nav'; target: 'sidebar' | 'main' | 'reader' }
  | { type: 'read_page' }
  | { type: 'read_section' }
  | { type: 'pause_reading' }
  | { type: 'resume_reading' }
  | { type: 'stop_reading' }
  | { type: 'clarify'; reason: 'ambiguous' | 'unknown' | 'confirmation_required'; prompt: string }
  | { type: 'confirm_scan_draft'; url: string };

function normalize(value: string): string {
  return value.toLocaleLowerCase().normalize('NFKC').replace(/[؟?.,!،؛:]/g, ' ').replace(/\s+/g, ' ').trim();
}

function includesAny(text: string, terms: string[]): boolean {
  return terms.some((term) => text.includes(term));
}

export function interpretVoiceCommand(transcript: string): ApprovedVoiceCommand {
  const text = normalize(transcript);
  if (!text) return { type: 'clarify', reason: 'unknown', prompt: '' };

  if (includesAny(text, ['reports', 'previous reports', 'assessments', 'التقارير', 'التقييمات السابقة'])) {
    return { type: 'navigate', route: '/reports' };
  }
  if (includesAny(text, ['findings', 'issues', 'النتائج', 'المشكلات'])) return { type: 'navigate', route: '/findings' };
  if (includesAny(text, ['settings', 'preferences', 'الإعدادات', 'التفضيلات'])) return { type: 'navigate', route: '/settings' };
  if (includesAny(text, ['overview', 'dashboard home', 'الصفحة الرئيسية', 'نظرة عامة'])) return { type: 'navigate', route: '/' };

  if (includesAny(text, ['sidebar', 'navigation menu', 'الشريط الجانبي', 'قائمة التنقل'])) return { type: 'quick_nav', target: 'sidebar' };
  if (includesAny(text, ['main content', 'page heading', 'المحتوى الرئيسي', 'عنوان الصفحة'])) return { type: 'quick_nav', target: 'main' };
  if (includesAny(text, ['reader controls', 'content reader', 'قارئ المحتوى', 'أدوات القراءة'])) return { type: 'quick_nav', target: 'reader' };

  if (includesAny(text, ['read page', 'read this page', 'اقرأ الصفحة', 'اقرا الصفحة'])) return { type: 'read_page' };
  if (includesAny(text, ['read section', 'current section', 'اقرأ القسم', 'القسم الحالي'])) return { type: 'read_section' };
  if (includesAny(text, ['pause reading', 'pause', 'أوقف القراءة مؤقتا', 'إيقاف القراءة مؤقتاً'])) return { type: 'pause_reading' };
  if (includesAny(text, ['resume reading', 'continue reading', 'استأنف القراءة', 'تابع القراءة'])) return { type: 'resume_reading' };
  if (includesAny(text, ['stop reading', 'stop reader', 'أوقف القراءة', 'ايقاف القراءة'])) return { type: 'stop_reading' };

  if (includesAny(text, ['start a scan', 'scan website', 'create scan', 'ابدأ فحص', 'افحص موقع'])) {
    const url = transcript.match(/https?:\/\/[^\s]+|(?:[a-z0-9-]+\.)+[a-z]{2,}/i)?.[0] || '';
    if (url) return { type: 'confirm_scan_draft', url };
    return { type: 'clarify', reason: 'confirmation_required', prompt: '' };
  }

  if (includesAny(text, ['open', 'show', 'go to', 'افتح', 'اذهب إلى'])) {
    return { type: 'clarify', reason: 'ambiguous', prompt: '' };
  }
  return { type: 'clarify', reason: 'unknown', prompt: '' };
}
