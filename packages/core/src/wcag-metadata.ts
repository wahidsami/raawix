/**
 * WCAG Rules mapping - maps WCAG IDs to their titles and descriptions
 */
export interface WCAGRule {
  wcagId: string;
  title: { en: string; ar: string };
  description: { en: string; ar: string };
  level: 'A' | 'AA' | 'AAA';
}

export const wcagRulesMap: Record<string, WCAGRule> = {
  '1.1.1': {
    wcagId: '1.1.1',
    title: { en: 'Non-text Content - Alt Text', ar: 'المحتوى غير النصي - نص بديل' },
    description: { en: 'All images must have alt text. Decorative images are exempt.', ar: 'يجب أن تحتوي جميع الصور على نص بديل. الصور الزخرفية معفاة.' },
    level: 'A',
  },
  '2.4.2': {
    wcagId: '2.4.2',
    title: { en: 'Page Titled', ar: 'عنوان الصفحة' },
    description: { en: 'HTML document must have a title element with non-empty text', ar: 'يجب أن يحتوي مستند HTML على عنصر title بنص غير فارغ' },
    level: 'A',
  },
  '3.1.1': {
    wcagId: '3.1.1',
    title: { en: 'Language of Page', ar: 'لغة الصفحة' },
    description: { en: 'HTML document must have a lang attribute on the html element', ar: 'يجب أن يحتوي مستند HTML على سمة lang في عنصر html' },
    level: 'A',
  },
  '4.1.2': {
    wcagId: '4.1.2',
    title: { en: 'Name, Role, Value - Accessible Name for Form Controls', ar: 'الاسم، الدور، القيمة - اسم قابل للوصول لعناصر التحكم في النماذج' },
    description: { en: 'All form controls must have accessible names via label, aria-label, or aria-labelledby', ar: 'يجب أن تحتوي جميع عناصر التحكم في النماذج على أسماء قابلة للوصول عبر label أو aria-label أو aria-labelledby' },
    level: 'A',
  },
  '2.4.4': {
    wcagId: '2.4.4',
    title: { en: 'Link Purpose (Basic)', ar: 'الغرض من الرابط (أساسي)' },
    description: { en: 'Links must have discernible purpose. Generic text like "click here" may need review.', ar: 'يجب أن يكون للروابط غرض واضح. النصوص العامة مثل "انقر هنا" قد تحتاج مراجعة.' },
    level: 'A',
  },
  '2.4.7': {
    wcagId: '2.4.7',
    title: { en: 'Focus Visible', ar: 'التركيز مرئي' },
    description: { en: 'All focusable elements must have visible focus indicators', ar: 'يجب أن تحتوي جميع العناصر القابلة للتركيز على مؤشرات تركيز مرئية' },
    level: 'AA',
  },
  '2.1.1': {
    wcagId: '2.1.1',
    title: { en: 'Keyboard Reachable (Heuristic)', ar: 'يمكن الوصول إليه بواسطة لوحة المفاتيح (استدلالي)' },
    description: { en: 'All interactive elements should be keyboard accessible via Tab navigation', ar: 'يجب أن تكون جميع العناصر التفاعلية قابلة للوصول بواسطة لوحة المفاتيح عبر التنقل بـ Tab' },
    level: 'A',
  },
  '2.1.2': {
    wcagId: '2.1.2',
    title: { en: 'No Keyboard Trap', ar: 'لا يوجد فخ للوحة المفاتيح' },
    description: { en: 'Focus should not get trapped in a region without escape route', ar: 'يجب ألا يعلق التركيز في منطقة دون طريق للهروب' },
    level: 'A',
  },
  '1.4.3': {
    wcagId: '1.4.3',
    title: { en: 'Contrast Minimum', ar: 'التباين الأدنى' },
    description: { en: 'Text must have contrast ratio of at least 4.5:1 for normal text', ar: 'يجب أن يكون للنسخ نسبة تباين لا تقل عن 4.5:1 للنص العادي' },
    level: 'AA',
  },
  '1.4.10': {
    wcagId: '1.4.10',
    title: { en: 'Reflow', ar: 'إعادة التدفق' },
    description: { en: 'Content should reflow without horizontal scrolling at 320px viewport width', ar: 'يجب أن يعيد المحتوى التدفق دون التمرير الأفقي بعرض نافذة عرض 320 بكسل' },
    level: 'AA',
  },
  '2.4.11': {
    wcagId: '2.4.11',
    title: { en: 'Focus Not Obscured (Minimum)', ar: 'عدم حجب التركيز (الحد الأدنى)' },
    description: { en: 'When an interactive component receives keyboard focus, it is not entirely hidden due to author-created content.', ar: 'عندما يتلقى أحد عناصر واجهة المستخدم تركيز لوحة المفاتيح، يجب ألا يكون العنصر محجوباً بالكامل بسبب محتوى الصفحة.' },
    level: 'AA',
  },
  '2.4.12': {
    wcagId: '2.4.12',
    title: { en: 'Focus Not Obscured (Enhanced)', ar: 'عدم حجب التركيز (المعزز)' },
    description: { en: 'When an interactive component receives keyboard focus, no part of the component is hidden by author-created content.', ar: 'عندما يتلقى أحد عناصر واجهة المستخدم تركيز لوحة المفاتيح، يجب ألا يكون أي جزء من العنصر محجوباً بمحتوى أنشأه المؤلف.' },
    level: 'AAA',
  },
  '2.4.13': {
    wcagId: '2.4.13',
    title: { en: 'Focus Appearance', ar: 'مظهر التركيز' },
    description: { en: 'Focus indicator has at least 3:1 contrast and sufficient area (min 2px thick perimeter).', ar: 'يجب أن يتمتع مؤشر التركيز بتباين لا يقل عن 3:1 ومساحة كافية (سمك محيط لا يقل عن 2 بكسل).' },
    level: 'AAA',
  },
  '2.5.7': {
    wcagId: '2.5.7',
    title: { en: 'Dragging Movements', ar: 'حركات السحب' },
    description: { en: 'All functionality that uses dragging movements on a single pointer can also be operated by a single pointer without dragging.', ar: 'يجب أن تتوفر طريقة بديلة تعمل بمؤشر فردي دون سحب لأي وظيفة تعتمد على حركات السحب.' },
    level: 'AA',
  },
  '2.5.8': {
    wcagId: '2.5.8',
    title: { en: 'Target Size (Minimum)', ar: 'الحجم الأدنى للهدف' },
    description: { en: 'The size of the target for pointer inputs is at least 24 by 24 CSS pixels, unless spacing, inline, or user agent exceptions apply.', ar: 'يجب ألا يقل حجم أهداف الإدخال بالمؤشر عن 24×24 بكسل CSS، ما لم تنطبق استثناءات التباعد أو الأهداف المضمنة.' },
    level: 'AA',
  },
  '3.2.6': {
    wcagId: '3.2.6',
    title: { en: 'Consistent Help', ar: 'المساعدة المتسقة' },
    description: { en: 'Help mechanisms (contact details, chat, FAQs) occur in the same relative order across pages.', ar: 'يجب أن تظهر آليات المساعدة والدعم (معلومات الاتصال، الدردشة، الأسئلة الشائعة) بنفس الترتيب النسبي عبر الصفحات.' },
    level: 'A',
  },
  '3.3.7': {
    wcagId: '3.3.7',
    title: { en: 'Redundant Entry', ar: 'تكرار الإدخال غير الضروري' },
    description: { en: 'Information previously entered by or provided to the user in the same process is auto-populated or selectable.', ar: 'المعلومات التي تم إدخالها مسبقاً في نفس العملية يجب أن يتم تعبئتها تلقائياً أو إتاحة اختيارها بدلاً من إعادة كتابتها.' },
    level: 'A',
  },
  '3.3.8': {
    wcagId: '3.3.8',
    title: { en: 'Accessible Authentication (Minimum)', ar: 'المصادقة سهلة الوصول (الحد الأدنى)' },
    description: {
      en: 'A cognitive function test is not required for authentication unless an alternative method, an assistance mechanism (e.g. password manager/copy-paste), object recognition, or personal content recognition is provided.',
      ar: 'يجب ألا تتطلب أي خطوة في المصادقة اختبار وظيفة إدراكية ما لم تتوفر طريقة بديلة، أو آلية مساعدة (مثل دعم مديري كلمات المرور والنسخ واللصق)، أو التعرف على الأشياء، أو التعرف على محتوى شخصي قدمه المستخدم.',
    },
    level: 'AA',
  },
  '3.3.9': {
    wcagId: '3.3.9',
    title: { en: 'Accessible Authentication (Enhanced)', ar: 'المصادقة سهلة الوصول (المعززة)' },
    description: {
      en: 'A cognitive function test is not required for authentication unless an alternative method or an assistance mechanism is provided, without exceptions for object recognition or personal content.',
      ar: 'يجب ألا تتطلب أي خطوة في المصادقة اختبار وظيفة إدراكية ما لم تتوفر طريقة بديلة أو آلية مساعدة، دون أي استثناء للتعرف على الأشياء أو المحتوى الشخصي.',
    },
    level: 'AAA',
  },
};

/**
 * Get WCAG rule information by ID
 */
export function getWCAGRule(wcagId: string | null | undefined): WCAGRule | null {
  if (!wcagId) return null;
  return wcagRulesMap[wcagId] || null;
}

/**
 * Get WCAG rule title in specified language
 */
export function getWCAGRuleTitle(wcagId: string | null | undefined, language: 'en' | 'ar' = 'en'): string | null {
  const rule = getWCAGRule(wcagId);
  return rule ? rule.title[language] : null;
}

/**
 * Get WCAG rule description in specified language
 */
export function getWCAGRuleDescription(wcagId: string | null | undefined, language: 'en' | 'ar' = 'en'): string | null {
  const rule = getWCAGRule(wcagId);
  return rule ? rule.description[language] : null;
}

/**
 * Format WCAG ID with rule name
 */
export function formatWCAGId(wcagId: string | null | undefined, ruleId?: string, language: 'en' | 'ar' = 'en'): string {
  if (!wcagId && !ruleId) return 'Unknown';
  
  const rule = wcagId ? getWCAGRule(wcagId) : null;
  if (rule) {
    return `${wcagId} - ${rule.title[language]}`;
  }
  
  return wcagId || ruleId || 'Unknown';
}

/**
 * Get rule metadata (title, level, category) for a WCAG ID or rule ID
 * Returns metadata in both languages for i18n support
 */
export function getRuleMeta(wcagId: string | null | undefined, ruleId?: string): {
  titleEn: string;
  titleAr: string;
  level: string;
  category: string;
} {
  const rule = wcagId ? getWCAGRule(wcagId) : null;
  
  if (rule) {
    return {
      titleEn: rule.title.en,
      titleAr: rule.title.ar,
      level: rule.level,
      category: 'WCAG',
    };
  }
  
  // Fallback for heuristic/review rules or unknown rules
  const fallbackTitle = ruleId || wcagId || 'Unknown Rule';
  const isHeuristic = ruleId?.includes('heuristic') || ruleId?.includes('Heuristic');
  const isReview = ruleId?.includes('review') || ruleId?.includes('Review');
  
  return {
    titleEn: fallbackTitle,
    titleAr: fallbackTitle,
    level: isHeuristic ? 'Heuristic' : isReview ? 'Review' : '-',
    category: isHeuristic || isReview ? 'Heuristic' : 'Unknown',
  };
}
