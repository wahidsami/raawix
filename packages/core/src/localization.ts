/**
 * Shared Localization module for Raawi X (@raawi-x/core)
 * Provides bilingual (en/ar) translation for rule finding messages,
 * recommendations, agent finding types, and interaction trace summaries.
 */

export type SupportedLocale = 'en' | 'ar';

/**
 * Helper to format Arabic counting phrases naturally without clumsy parenthetical plurals.
 * Accepts either a forms object or positional arguments.
 */
export function formatArabicCount(
  count: number | string,
  formsOrOne:
    | {
        one: string;
        two: string;
        few: string;
        many: string;
        zero?: string;
      }
    | string,
  twoArg?: string,
  fewArg?: string,
  manyArg?: string,
  zeroArg?: string
): string {
  const forms =
    typeof formsOrOne === 'object'
      ? formsOrOne
      : {
          one: formsOrOne,
          two: twoArg ?? formsOrOne,
          few: fewArg ?? formsOrOne,
          many: manyArg ?? formsOrOne,
          zero: zeroArg,
        };

  const n = typeof count === 'string' ? parseInt(count, 10) : count;
  if (isNaN(n)) return `${count} ${forms.many}`;
  if (n === 0) return forms.zero ?? `0 ${forms.few}`;
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n >= 3 && n <= 10) return `${n} ${forms.few}`;
  return `${n} ${forms.many}`;
}

/**
 * Localize dynamic WCAG and agent finding messages.
 * Preserves numbers, colors, ratios, and unknown free-form messages.
 */
export function getLocalizedFindingMessage(
  message: string | undefined | null,
  locale: SupportedLocale = 'en'
): string {
  if (!message) return '';
  if (locale === 'en') return message;

  // 1. Agent form field heuristic
  let match = message.match(/^(\d+) form field\(s\) appear to lack an accessible name during the form task\.$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'يبدو أن حقل نموذج واحداً يفتقر إلى اسم يمكن الوصول إليه أثناء مهمة النموذج.';
    if (n === 2) return 'يبدو أن حقلي نموذج يفتقران إلى اسم يمكن الوصول إليه أثناء مهمة النموذج.';
    if (n >= 3 && n <= 10) return `يبدو أن ${n} حقول نموذج تفتقر إلى أسماء يمكن الوصول إليها أثناء مهمة النموذج.`;
    return `يبدو أن ${n} حقل نموذج يفتقر إلى اسم يمكن الوصول إليه أثناء مهمة النموذج.`;
  }

  // 2. Focusable elements count
  match = message.match(/^Only (\d+) focusable element\(s\) found - may need review$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عنصر واحد فقط قابل للتركيز - قد يحتاج إلى مراجعة';
    if (n === 2) return 'تم العثور على عنصرين فقط قابلين للتركيز - قد يحتاجان إلى مراجعة';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عناصر قابلة للتركيز فقط - قد تحتاج إلى مراجعة`;
    return `تم العثور على ${n} عنصراً قابلاً للتركيز فقط - قد تحتاج إلى مراجعة`;
  }
  if (message === 'No focusable elements found') {
    return 'لم يتم العثور على عناصر قابلة للتركيز';
  }

  // 3. Focus indicator
  match = message.match(/^No visible focus indicator detected\. Checked for: outline, border, box-shadow \(repeated (\d+)x\)$/);
  if (match) {
    return `لم يتم اكتشاف مؤشر تركيز مرئي. تم فحص: outline و border و box-shadow (تكرر ${match[1]} مرة)`;
  }
  if (message === 'No visible focus indicator detected. Checked for: outline, border, box-shadow') {
    return 'لم يتم اكتشاف مؤشر تركيز مرئي. تم فحص: outline و border و box-shadow';
  }
  match = message.match(/^(\d+)\/(\d+) sampled elements have focus indicators$/);
  if (match) {
    return `${match[1]}/${match[2]} من العناصر التي تم فحصها تحتوي على مؤشرات تركيز`;
  }
  match = message.match(/^None of (\d+) sampled elements have visible focus indicators$/);
  if (match) {
    return `لا يوجد أي عنصر من ${match[1]} عنصر تم فحصه يحتوي على مؤشر تركيز مرئي`;
  }
  match = message.match(/^Only (\d+)\/(\d+) sampled elements have focus indicators$/);
  if (match) {
    return `فقط ${match[1]}/${match[2]} من العناصر التي تم فحصها تحتوي على مؤشرات تركيز`;
  }
  match = message.match(/^(\d+) sampled element\(s\) require computed focus indicator review in browser$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'يتطلب عنصر واحد تم فحصه مراجعة مؤشر التركيز في المتصفح';
    if (n === 2) return 'يتطلب عنصران تم فحصهما مراجعة مؤشر التركيز في المتصفح';
    if (n >= 3 && n <= 10) return `يتطلب ${n} عناصر تم فحصها مراجعة مؤشر التركيز في المتصفح`;
    return `يتطلب ${n} عنصراً تم فحصها مراجعة مؤشر التركيز في المتصفح`;
  }

  // 4. Undetermined colors from inline styles
  match = message.match(/^Cannot determine text\/background colors from inline styles - check computed styles \(repeated (\d+)x\)$/);
  if (match) {
    return `لا يمكن تحديد ألوان النص/الخلفية من الأنماط المضمنة - تحقق من الأنماط المحسوبة (تكرر ${match[1]} مرة)`;
  }
  if (message === 'Cannot determine text/background colors from inline styles - check computed styles') {
    return 'لا يمكن تحديد ألوان النص/الخلفية من الأنماط المضمنة - تحقق من الأنماط المحسوبة';
  }

  // 5. Contrast violations count
  match = message.match(/^Found (\d+) text element\(s\) with insufficient contrast$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عنصر نصي واحد ذي تباين غير كافٍ';
    if (n === 2) return 'تم العثور على عنصري نص ذوي تباين غير كافٍ';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عناصر نصية ذات تباين غير كافٍ`;
    return `تم العثور على ${n} عنصراً نصياً ذا تباين غير كافٍ`;
  }

  // 6. Contrast manual review count
  match = message.match(/^(\d+) element\(s\) need manual contrast review$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'عنصر واحد بحاجة إلى مراجعة تباين يدوية';
    if (n === 2) return 'عنصران بحاجة إلى مراجعة تباين يدوية';
    if (n >= 3 && n <= 10) return `${n} عناصر بحاجة إلى مراجعة تباين يدوية`;
    return `${n} عنصراً بحاجة إلى مراجعة تباين يدوية`;
  }

  // 7. Checked all pass contrast
  match = message.match(/^Checked (\d+) text element\(s\) - all meet contrast requirements$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم فحص عنصر نصي واحد - يفي بمتطلبات التباين';
    if (n === 2) return 'تم فحص عنصري نص - يفيان بمتطلبات التباين';
    if (n >= 3 && n <= 10) return `تم فحص ${n} عناصر نصية - جميعها تفي بمتطلبات التباين`;
    return `تم فحص ${n} عنصراً نصياً - جميعها تفي بمتطلبات التباين`;
  }

  // 8. Detailed contrast ratio diagnostic with large text
  match = message.match(/^Contrast ratio ([\d.]+):1 \(below ([\d.]+):1\)\. Font size suggests large text - needs review\. Text: (.+?), BG: (.+)$/);
  if (match) {
    return `نسبة التباين ${match[1]}:1 (أقل من ${match[2]}:1). حجم الخط يشير إلى نص كبير - يتطلب مراجعة. النص: ${match[3].trim()}، الخلفية: ${match[4].trim()}`;
  }

  // 9. Detailed contrast ratio diagnostic normal text
  match = message.match(/^Contrast ratio ([\d.]+):1 \(below ([\d.]+):1\)\. Text: (.+?), BG: (.+)$/);
  if (match) {
    return `نسبة التباين ${match[1]}:1 (أقل من ${match[2]}:1). النص: ${match[3].trim()}، الخلفية: ${match[4].trim()}`;
  }

  // 10. Axe-core color contrast diagnostic template
  match = message.match(/^Element has insufficient color contrast of ([\d.]+):1 \(foreground color: ([^,]+), background color: ([^,]+), font size: ([^,]+), font weight: ([^)]+)\)\. Expected contrast ratio of ([\d.]+):1$/);
  if (match) {
    return `العنصر لديه تباين لوني غير كافٍ بنسبة ${match[1]}:1 (لون المقدمة: ${match[2].trim()}، لون الخلفية: ${match[3].trim()}، حجم الخط: ${match[4].trim()}، وزن الخط: ${match[5].trim()}). نسبة التباين المتوقعة هي ${match[6]}:1`;
  }

  // 11. Image missing alt / issues
  match = message.match(/^Found (\d+) image(?:\(s\)|s)? with alt text issues$/i) ||
          message.match(/^Found (\d+) image(?:\(s\)|s)? without alt(?: attribute)?$/i);
  if (match) {
    const n = parseInt(match[1], 10);
    if (/without alt/i.test(message)) {
      if (n === 1) return 'تم العثور على صورة واحدة بدون سمة نص بديل (alt)';
      if (n === 2) return 'تم العثور على صورتين بدون سمة نص بديل (alt)';
      if (n >= 3 && n <= 10) return `تم العثور على ${n} صور بدون سمة نص بديل (alt)`;
      return `تم العثور على ${n} صورة بدون سمة نص بديل (alt)`;
    }
    if (n === 1) return 'تم العثور على صورة واحدة بها مشكلات في النص البديل';
    if (n === 2) return 'تم العثور على صورتين بهما مشكلات في النص البديل';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} صور بها مشكلات في النص البديل`;
    return `تم العثور على ${n} صورة بها مشكلات في النص البديل`;
  }

  // 12. Form control without accessible name
  match = message.match(/^Found (\d+) form control(?:\(s\)|s)? without accessible names?$/i);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عنصر تحكم نموذج واحد بدون اسم يمكن الوصول إليه';
    if (n === 2) return 'تم العثور على عنصري تحكم نموذج بدون أسماء يمكن الوصول إليها';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عناصر تحكم نموذج بدون أسماء يمكن الوصول إليها`;
    return `تم العثور على ${n} عنصر تحكم نموذج بدون أسماء يمكن الوصول إليها`;
  }

  // 13. Generic link text
  match = message.match(/^Found (\d+) link\(s\) with potentially generic text that may need review$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على رابط واحد بنص عام قد يحتاج إلى مراجعة';
    if (n === 2) return 'تم العثور على رابطين بنص عام قد يحتاجان إلى مراجعة';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} روابط بنص عام قد تحتاج إلى مراجعة`;
    return `تم العثور على ${n} رابط بنص عام قد يحتاج إلى مراجعة`;
  }

  // 14. Potential keyboard traps
  match = message.match(/^Found (\d+) potential keyboard trap\(s\) that need review$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على فخ لوحة مفاتيح محتمل واحد يحتاج إلى مراجعة';
    if (n === 2) return 'تم العثور على فخي لوحة مفاتيح محتملين يحتاجان إلى مراجعة';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} فخاخ لوحة مفاتيح محتملة تحتاج إلى مراجعة`;
    return `تم العثور على ${n} فخ لوحة مفاتيح محتمل يحتاج إلى مراجعة`;
  }

  // 15. Reflow issues
  match = message.match(/^Found (\d+) potential reflow issue\(s\) - manual testing required$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على مشكلة إعادة تدفق محتملة واحدة - يلزم إجراء اختبار يدوي';
    if (n === 2) return 'تم العثور على مشكلتي إعادة تدفق محتملتين - يلزم إجراء اختبار يدوي';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} مشكلات إعادة تدفق محتملة - يلزم إجراء اختبار يدوي`;
    return `تم العثور على ${n} مشكلة إعادة تدفق محتملة - يلزم إجراء اختبار يدوي`;
  }

  // 16. Dynamic keyboard interaction messages
  match = message.match(/^Keyboard focus appears trapped: same focus target repeated (\d+) times within (\d+) steps\.$/);
  if (match) {
    const tTimes = parseInt(match[1], 10);
    const sSteps = parseInt(match[2], 10);
    const timesStr = formatArabicCount(tTimes, { one: 'مرة واحدة', two: 'مرتين', few: 'مرات', many: 'مرة' });
    const stepsStr = formatArabicCount(sSteps, { one: 'خطوة واحدة', two: 'خطوتين', few: 'خطوات', many: 'خطوة' });
    return `يبدو أن تركيز لوحة المفاتيح محاصر: تكرر نفس هدف التركيز ${timesStr} خلال ${stepsStr}.`;
  }

  match = message.match(/^Found (\d+) interactive control\(s\) without an accessible name\.$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عنصر تحكم تفاعلي واحد بدون اسم يمكن الوصول إليه.';
    if (n === 2) return 'تم العثور على عنصري تحكم تفاعليين بدون اسم يمكن الوصول إليه.';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عناصر تحكم تفاعلية بدون اسم يمكن الوصول إليه.`;
    return `تم العثور على ${n} عنصر تحكم تفاعلي بدون اسم يمكن الوصول إليه.`;
  }

  if (/^Target size below 24x24px\.?$/i.test(message)) {
    return 'حجم الهدف التفاعلي أقل من الحد الأدنى 24×24 بكسل.';
  }

  match = message.match(/^(?:Rendered )?[Ii]nteractive target is undersized \(([^)]+)\)\./);
  if (match) {
    return `حجم الهدف التفاعلي (${match[1]}) أقل من الحد الأدنى المطلوب 24×24 بكسل.`;
  }

  if (/^Form control missing accessible name\.?$/i.test(message)) {
    return 'عنصر تحكم النموذج يفتقر إلى اسم برمجي يمكن الوصول إليه.';
  }

  if (/^Image missing alt attribute\.?$/i.test(message)) {
    return 'الصورة تفتقر إلى سمة النص البديل (alt).';
  }

  if (/^No visible focus indicator detected during Tab navigation\.?$/i.test(message)) {
    return 'لم يتم اكتشاف مؤشر تركيز مرئي أثناء التنقل عبر لوحة المفاتيح (Tab).';
  }

  if (/^Unlabeled menu icon button\.?$/i.test(message)) {
    return 'زر أيقونة قائمة بدون تسمية برمجية.';
  }

  if (/^Screenshot capture was disabled for this scan\.?$/i.test(message)) {
    return 'تم تعطيل التقاط لقطات الشاشة لهذا الفحص.';
  }

  if (/^Screenshot capture was disabled or unavailable for this page\.?$/i.test(message)) {
    return 'تم تعطيل التقاط لقطات الشاشة أو أن اللقطة غير متوفرة لهذه الصفحة.';
  }

  if (/^Inspect (?:input )?accessible name in DevTools\.?$/i.test(message)) {
    return 'افحص الاسم البرمجي القابل للوصول للعنصر في أدوات المطورين.';
  }

  if (/^Measure pointer target bounding box\.?$/i.test(message)) {
    return 'قس أبعاد مربع الإحاطة لهدف المؤشر.';
  }

  if (/^Verify whether image is decorative or informative\.?$/i.test(message)) {
    return 'تحقق مما إذا كانت الصورة زخرفية أم معلوماتية.';
  }

  if (/^Tab through all interactive controls\.?$/i.test(message)) {
    return 'تنقل عبر Tab بين جميع العناصر التفاعلية.';
  }

  if (/^Check for drag-and-drop widgets\.?$/i.test(message)) {
    return 'تحقق من وجود عناصر السحب والإفلات.';
  }

  if (/^Unauthenticated public crawl\.?$/i.test(message)) {
    return 'زحف عام غير مصادق عليه.';
  }

  match = message.match(/^(\d+) control name\(s\) repeated ≥(\d+) times; may confuse users\.$/);
  if (match) {
    const n1 = parseInt(match[1], 10);
    const n2 = match[2];
    if (n1 === 1) return `تكرر اسم عنصر تحكم واحد ≥${n2} مرات؛ قد يربك المستخدمين.`;
    if (n1 === 2) return `تكرر اسما عنصري تحكم ≥${n2} مرات؛ قد يربكان المستخدمين.`;
    if (n1 >= 3 && n1 <= 10) return `تكررت ${n1} أسماء عناصر تحكم ≥${n2} مرات؛ قد تربك المستخدمين.`;
    return `تكرر ${n1} اسم عنصر تحكم ≥${n2} مرات؛ قد يربك المستخدمين.`;
  }

  match = message.match(/^Focus indicator not visible for (\d+) of (\d+) focus steps\.$/);
  if (match) {
    const s1 = parseInt(match[1], 10);
    const s2 = parseInt(match[2], 10);
    const steps1 = formatArabicCount(s1, { one: 'خطوة تركيز واحدة', two: 'خطوتي تركيز', few: 'خطوات تركيز', many: 'خطوة تركيز' });
    const steps2 = formatArabicCount(s2, { one: 'خطوة تركيز واحدة', two: 'خطوتي تركيز', few: 'خطوات تركيز', many: 'خطوة تركيز' });
    return `مؤشر التركيز غير مرئي لـ ${steps1} من أصل ${steps2}.`;
  }

  match = message.match(/^Focus indicator not visible on (\d+) interactive element\(s\)\.$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'مؤشر التركيز غير مرئي على عنصر تفاعلي واحد.';
    if (n === 2) return 'مؤشر التركيز غير مرئي على عنصرين تفاعليين.';
    if (n >= 3 && n <= 10) return `مؤشر التركيز غير مرئي على ${n} عناصر تفاعلية.`;
    return `مؤشر التركيز غير مرئي على ${n} عنصراً تفاعلياً.`;
  }

  // 17. WCAG 2.2 rule messages
  match = message.match(/^Found (\d+) interactive target\(s\) below the 24x24px minimum size threshold without adequate spacing\.$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على هدف تفاعلي واحد أقل من الحد الأدنى للحجم 24x24 بكسل بدون مسافة كافية.';
    if (n === 2) return 'تم العثور على هدفين تفاعليين أقل من الحد الأدنى للحجم 24x24 بكسل بدون مسافة كافية.';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} أهداف تفاعلية أقل من الحد الأدنى للحجم 24x24 بكسل بدون مسافة كافية.`;
    return `تم العثور على ${n} هدفاً تفاعلياً أقل من الحد الأدنى للحجم 24x24 بكسل بدون مسافة كافية.`;
  }

  if (message === 'Found outline suppression without alternative focus indicator (violates 2.4.13).') {
    return 'تم العثور على إخفاء لإطار التركيز بدون مؤشر تركيز بديل (يخالف 2.4.13).';
  }

  // WCAG 2.4.13 / W3C F78 focus appearance rule-group and occurrence diagnostics
  match = message.match(
    /^Found (\d+) focusable target\(s\) failing WCAG 2\.4\.13 under W3C F78 \(author-suppressed outline with 0px indicator\)\.$/
  );
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) {
      return 'تم رصد عنصر واحد قابل للتركيز لا يستوفي المعيار WCAG 2.4.13 وفقًا لتقنية الإخفاق F78 الصادرة عن W3C، بسبب تعطيل مؤشر التركيز بواسطة CSS وعدم ظهور مؤشر بديل (بسمك 0 بكسل).';
    }
    if (n === 2) {
      return 'تم رصد عنصرين قابلين للتركيز لا يستوفيان المعيار WCAG 2.4.13 وفقًا لتقنية الإخفاق F78 الصادرة عن W3C، بسبب تعطيل مؤشر التركيز بواسطة CSS وعدم ظهور مؤشر بديل (بسمك 0 بكسل).';
    }
    if (n >= 3 && n <= 10) {
      return `تم رصد ${n} عناصر قابلة للتركيز لا تستوفي المعيار WCAG 2.4.13 وفقًا لتقنية الإخفاق F78 الصادرة عن W3C، بسبب تعطيل مؤشر التركيز بواسطة CSS وعدم ظهور مؤشر بديل (بسمك 0 بكسل).`;
    }
    return `تم رصد ${n} عنصرًا قابلاً للتركيز لا يستوفي المعيار WCAG 2.4.13 وفقًا لتقنية الإخفاق F78 الصادرة عن W3C، بسبب تعطيل مؤشر التركيز بواسطة CSS وعدم ظهور مؤشر بديل (بسمك 0 بكسل).`;
  }

  match = message.match(
    /^Found (\d+) target\(s\) failing WCAG 2\.4\.13 \(F78\) and (\d+) needing appearance review\.$/
  );
  if (match) {
    return `تم رصد ${match[1]} عنصرًا لا يستوفي المعيار WCAG 2.4.13 (وفق تقنية F78) و${match[2]} عنصرًا يحتاج إلى مراجعة مظهر التركيز.`;
  }

  if (
    message ===
    'W3C F78: Author CSS suppresses focus outline (outline: none/0) with no visible alternative indicator; 0px focus indicator fails 2px perimeter and 3:1 contrast requirements.'
  ) {
    return 'تقنية الإخفاق W3C F78: يعطّل CSS الخاص بالصفحة إطار التركيز (outline: none/0) دون توفير مؤشر بديل مرئي؛ مؤشر التركيز بسمك 0 بكسل يخالف متطلبات السماكة (2px) والتباين (3:1).';
  }

  match = message.match(
    /^Focus indicator observed \((.+?)\); manual review required to verify 3:1 contrast and >=2px perimeter area\.$/
  );
  if (match) {
    return `تم رصد مؤشر تركيز (${match[1]})؛ يلزم التحقق اليدوي من استيفاء نسبة التباين 3:1 وسماكة المحيط >= 2px.`;
  }

  if (
    message ===
    'No computed focus indicator change detected; verify manually whether user-agent or pseudo-element focus appearance meets 2.4.13.'
  ) {
    return 'لم يُرصد أي تغيير في أنماط مؤشر التركيز المحسوبة؛ يُرجى التحقق يدوياً من استيفاء مظهر التركيز لمتطلبات WCAG 2.4.13.';
  }

  // WCAG 4.1.2, 1.1.1, 2.4.7, 2.4.4 per-occurrence diagnostics
  match = message.match(/^No accessible name found \((.+)\)$/);
  if (match) {
    return `لم يتم العثور على اسم برمجي متاح (${match[1]})`;
  }
  if (message === 'No accessible name found') {
    return 'لم يتم العثور على اسم برمجي متاح';
  }
  if (message === 'Non-decorative image missing alt text') {
    return 'صورة غير زخرفية تفتقد إلى النص البديل (alt)';
  }
  match = message.match(/^No visible focus indicator detected in browser\. Checked for: (.+)$/);
  if (match) {
    return `لم يتم رصد مؤشر تركيز مرئي في المتصفح. تم الفحص عبر: ${match[1]}`;
  }
  match = message.match(/^Generic link text "([^"]+)" may lack context\. Nearby text: "([^"]*)"$/);
  if (match) {
    return `قد لا يوضح نص الرابط العام «${match[1]}» وجهة الرابط بمفرده. النصوص المجاورة: «${match[2]}».`;
  }
  match = message.match(/^Generic link text "([^"]+)" may lack context\.?$/);
  if (match) {
    return `قد لا يوضح نص الرابط العام «${match[1]}» وجهة الرابط بمفرده.`;
  }
  match = message.match(/^Link text "([^"]+)" (?:is generic|may be too generic)/i);
  if (match) {
    return `نص الرابط "${match[1]}" عام وقد لا يوضح وجهة الرابط بمفرده`;
  }

  if (message === 'Interactive target is smaller than the minimum 24x24 CSS pixels without sufficient spacing') {
    return 'عنصر واجهة المستخدم أصغر من الحجم الأدنى المطلوب 24×24 بكسل دون وجود مسافة كافية حوله';
  }
  if (
    message === 'Focused component is entirely obscured by other page content' ||
    message === 'Keyboard focus indicator is entirely obscured by other page content'
  ) {
    return 'العنصر الذي يتلقى تركيز لوحة المفاتيح محجوب بالكامل بواسطة محتوى آخر في الصفحة';
  }
  if (
    message === 'Focused component is partially obscured by other page content' ||
    message === 'Keyboard focus indicator is partially obscured by other page content'
  ) {
    return 'العنصر الذي يتلقى تركيز لوحة المفاتيح محجوب جزئياً بواسطة محتوى آخر في الصفحة';
  }
  if (
    message === 'Functionality relies on dragging movement without providing a single-pointer alternative' ||
    message === 'Functionality relies on dragging movement without providing a single-pointer alternative without dragging'
  ) {
    return 'الوظيفة تعتمد على حركة السحب دون توفير بديل بمؤشر فردي دون سحب';
  }
  if (
    message === 'User is required to re-enter information previously entered in the same process' ||
    message === 'User is required to re-enter information previously entered in the same session'
  ) {
    return 'تمت مطالبة المستخدم بإعادة إدخال معلومات سبق إدخالها في نفس العملية';
  }
  if (
    message === 'Authentication process relies on a cognitive function test without an accessible alternative or password manager support' ||
    message === 'Authentication process relies on a cognitive test without an accessible alternative or password manager support' ||
    message === 'Authentication process relies on a cognitive function test without an alternative method, assistance mechanism, object recognition, or personal content recognition'
  ) {
    return 'عملية المصادقة تعتمد على اختبار وظيفة إدراكية دون توفير طريقة بديلة، أو آلية مساعدة (مثل مديري كلمات المرور)، أو التعرف على الأشياء، أو التعرف على محتوى شخصي (المصادقة سهلة الوصول - الحد الأدنى)';
  }
  if (
    message === 'Authentication process relies on a cognitive function test without an accessible alternative (enhanced standard strictly prohibits cognitive tests even with object recognition)' ||
    message === 'Authentication process relies on a cognitive test without an accessible alternative (enhanced standard strictly prohibits cognitive tests even with object recognition)' ||
    message === 'Authentication process relies on a cognitive function test without an alternative method or assistance mechanism (enhanced standard strictly prohibits object recognition and personal content exceptions)'
  ) {
    return 'عملية المصادقة تتطلب اختبار وظيفة إدراكية دون بديل أو آلية مساعدة (المعيار المعزز يحظر تماماً الاختبارات الإدراكية دون أي استثناء للتعرف على الأشياء أو المحتوى الشخصي)';
  }
  if (message === 'Focus indicator does not meet minimum contrast or area requirements') {
    return 'مؤشر التركيز لا يستوفي متطلبات التباين أو المساحة المرئية الكافية';
  }

  match = message.match(/^Found (\d+) draggable element\(s\) with accessible single-pointer alternatives\.$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عنصر قابل للسحب واحد يوفر بدائل المؤشر الفردي التي يمكن الوصول إليها.';
    if (n === 2) return 'تم العثور على عنصرين قابلين للسحب يوفران بدائل المؤشر الفردي التي يمكن الوصول إليها.';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عناصر قابلة للسحب توفر بدائل المؤشر الفردي التي يمكن الوصول إليها.`;
    return `تم العثور على ${n} عنصراً قابلاً للسحب يوفر بدائل المؤشر الفردي التي يمكن الوصول إليها.`;
  }

  match = message.match(/^Found (\d+) draggable element\(s\) that may lack single-pointer alternatives\.$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عنصر قابل للسحب واحد قد يفتقر إلى بدائل المؤشر الفردي.';
    if (n === 2) return 'تم العثور على عنصرين قابلين للسحب قد يفتقران إلى بدائل المؤشر الفردي.';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عناصر قابلة للسحب قد تفتقر إلى بدائل المؤشر الفردي.`;
    return `تم العثور على ${n} عنصراً قابلاً للسحب قد يفتقر إلى بدائل المؤشر الفردي.`;
  }

  match = message.match(/^Found (\d+) multi-step form process\(es\) with potential redundant entry requirements\.$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عملية نموذج متعددة الخطوات واحدة ذات متطلبات إدخال مكررة محتملة.';
    if (n === 2) return 'تم العثور على عمليتي نموذج متعددتي الخطوات ذات متطلبات إدخال مكررة محتملة.';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عمليات نماذج متعددة الخطوات ذات متطلبات إدخال مكررة محتملة.`;
    return `تم العثور على ${n} عملية نموذج متعددة الخطوات ذات متطلبات إدخال مكررة محتملة.`;
  }

  match = message.match(/^Found (\d+) accessible authentication issue\(s\) \(paste blocked or cognitive challenge present\)\.$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على مشكلة مصادقة سهلة الوصول واحدة (تم حظر اللصق أو وجود اختبار إدراكي).';
    if (n === 2) return 'تم العثور على مشكلتي مصادقة سهلة الوصول (تم حظر اللصق أو وجود اختبار إدراكي).';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} مشكلات مصادقة سهلة الوصول (تم حظر اللصق أو وجود اختبار إدراكي).`;
    return `تم العثور على ${n} مشكلة مصادقة سهلة الوصول (تم حظر اللصق أو وجود اختبار إدراكي).`;
  }

  match = message.match(/^Found (\d+) element\(s\) with tabindex="-1"$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عنصر واحد يحتوي على tabindex="-1"';
    if (n === 2) return 'تم العثور على عنصرين يحتويان على tabindex="-1"';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عناصر تحتوي على tabindex="-1"`;
    return `تم العثور على ${n} عنصراً يحتوي على tabindex="-1"`;
  }

  match = message.match(/^Found (\d+) focusable element\(s\)$/);
  if (match) {
    const n = parseInt(match[1], 10);
    if (n === 1) return 'تم العثور على عنصر واحد قابل للتركيز';
    if (n === 2) return 'تم العثور على عنصرين قابلين للتركيز';
    if (n >= 3 && n <= 10) return `تم العثور على ${n} عناصر قابلة للتركيز`;
    return `تم العثور على ${n} عنصراً قابلاً للتركيز`;
  }

  // Common negative/empty findings
  if (message === 'No images found on page') return 'لم يتم العثور على صور في الصفحة';
  if (message === 'No form controls found on page') return 'لم يتم العثور على عناصر تحكم بالنماذج في الصفحة';
  if (message === 'No links found on page') return 'لم يتم العثور على روابط في الصفحة';
  if (message === 'No focusable elements found on page') return 'لم يتم العثور على عناصر قابلة للتركيز في الصفحة';
  if (message === 'No pointer-interactive targets found on page') return 'لم يتم العثور على أهداف تفاعلية للمؤشر في الصفحة';
  if (message === 'Rule evaluation failed - manual review required') return 'فشل تقييم القاعدة - يلزم إجراء مراجعة يدوية';
  if (message === 'HTML content not available for this page' || message === 'HTML content not available') {
    return 'محتوى HTML غير متاح لهذه الصفحة';
  }

  if (message === 'Modal opened but focus did not move inside the dialog.') {
    return 'تم فتح النافذة المنبثقة ولكن لم ينتقل التركيز إلى داخل مربع الحوار.';
  }
  if (message === 'Focus was not restored to the modal trigger after closing.') {
    return 'لم تتم استعادة التركيز إلى زر فتح النافذة بعد إغلاقها.';
  }
  if (message === 'Validation errors appeared but focus did not move to the first invalid field or error summary.') {
    return 'ظهرت أخطاء التحقق ولكن لم ينتقل التركيز إلى الحقل غير الصالح الأول أو ملخص الخطأ.';
  }
  if (message === 'Submitting an incomplete form did not surface clear validation feedback.') {
    return 'إرسال نموذج غير مكتمل لم يظهر ملاحظات تحقق واضحة.';
  }
  if (message === 'Invalid fields were detected, but no clear inline or alert-based error explanation was captured.') {
    return 'تم اكتشاف حقول غير صالحة، ولكن لم يتم التقاط توضيح خطأ واضح في السطر أو عبر تنبيه.';
  }
  if (message === 'Authenticated navigation reached a destination, but the resulting page did not expose clear account context or structure.') {
    return 'وصل التنقل المصادق عليه إلى وجهة، ولكن الصفحة الناتجة لم تكشف عن سياق حساب أو بنية واضحة.';
  }
  if (message === 'Media was detected without exposed native controls, so pause/play access may be unavailable to keyboard and assistive-tech users.') {
    return 'تم اكتشاف وسائط بدون عناصر تحكم أصلية معروضة، لذا قد يتعذر وصول مستخدمي لوحة المفاتيح والتقنيات المساعدة إلى الإيقاف المؤقت/التشغيل.';
  }
  if (message === 'Media appears to autoplay or already play on load, which needs a clear pause or stop mechanism.') {
    return 'يبدو أن الوسائط تعمل تلقائيًا أو قيد التشغيل بالفعل عند التحميل، مما يتطلب آلية إيقاف مؤقت أو إيقاف واضحة.';
  }

  // Fallback: Return original unknown message untouched
  return message;
}

/**
 * Localize recommendations and how-to-verify instructions.
 */
export function getLocalizedRecommendation(
  rec: string | undefined | null,
  locale: SupportedLocale = 'en'
): string {
  if (!rec) return '';
  if (locale === 'en') return rec;

  const recommendationsMap: Record<string, string> = {
    'Add accessible names to all form controls using label, aria-label, or aria-labelledby':
      'أضف أسماء يمكن الوصول إليها لجميع عناصر التحكم في النماذج باستخدام label أو aria-label أو aria-labelledby',
    'Add alt text to images using alt attribute or aria-label':
      'أضف نصاً بديلاً للصور باستخدام السمة alt أو aria-label',
    'Increase contrast by adjusting text or background colors to meet 4.5:1 ratio':
      'قم بزيادة التباين عن طريق ضبط ألوان النص أو الخلفية لتلبية نسبة 4.5:1',
    'Increase contrast by adjusting text or background colors to meet 4.5:1 ratio (3:1 for large text)':
      'قم بزيادة التباين عن طريق ضبط ألوان النص أو الخلفية لتلبية نسبة 4.5:1 (3:1 للنص الكبير)',
    'Verify text contrast using browser DevTools or contrast checker tools':
      'تحقق من تباين النص باستخدام أدوات المطورين في المتصفح أو أدوات فحص التباين',
    'Review text contrast using computed styles. Some elements may need manual verification.':
      'راجع تباين النص باستخدام الأنماط المحسوبة. قد تحتاج بعض العناصر إلى تحقق يدوي.',
    'Review focusable elements in browser with stylesheets loaded. Static parser cannot verify external CSS focus styles.':
      'راجع العناصر القابلة للتركيز في المتصفح مع تحميل أوراق الأنماط. لا يمكن للمحلل الثابت التحقق من أنماط تركيز CSS الخارجية.',
    'Add CSS :focus or :focus-visible styles with outline, border, or box-shadow to all focusable elements':
      'أضف أنماط CSS :focus أو :focus-visible باستخدام outline أو border أو box-shadow لجميع العناصر القابلة للتركيز',
    'Verify all focusable elements have visible focus indicators (outline, border, or box-shadow)':
      'تحقق من أن جميع العناصر القابلة للتركيز لها مؤشرات تركيز مرئية (outline أو border أو box-shadow)',
    'Test Tab navigation manually to verify all interactive elements are reachable':
      'اختبر التنقل بمفتاح Tab يدويًا للتحقق من إمكانية الوصول إلى جميع العناصر التفاعلية',
    'Test keyboard navigation manually to verify users can escape regions':
      'اختبر التنقل بلوحة المفاتيح يدويًا للتحقق من إمكانية خروج المستخدمين من المناطق',
    'Verify that content reflows without requiring two-dimensional scrolling at 400% zoom':
      'تحقق من إعادة تدفق المحتوى دون الحاجة إلى التمرير ثنائي الأبعاد عند تكبير 400%',
    'Navigate the form with a screen reader and confirm every field announces a clear label and instruction.':
      'تنقل في النموذج باستخدام قارئ الشاشة وتأكد من أن كل حقل يعلن عن تسمية وتعليمات واضحة.',
    'Tab through the page; if focus cycles without reaching new content, a focus trap is likely.':
      'تنقل بمفتاح Tab عبر الصفحة؛ إذا دار التركيز في حلقة دون الوصول إلى محتوى جديد، فمن المحتمل وجود فخ تركيز.',
    'Use Tab to focus each control; screen readers should announce a name (e.g. aria-label or visible text).':
      'استخدم Tab للتركيز على كل عنصر تحكم؛ يجب أن تعلن قارئات الشاشة عن اسم (مثل aria-label أو نص مرئي).',
    'Tab through and note repeated labels; ensure context (e.g. "Add to cart – Product A") differentiates them.':
      'تنقل بمفتاح Tab ولاحظ التسميات المكررة؛ تأكد من أن السياق يميز بينها.',
    'Tab through the page and confirm a visible focus ring or highlight on each focused element.':
      'تنقل عبر الصفحة بمفتاح Tab وتأكد من وجود حلقة تركيز مرئية أو تمييز على كل عنصر يتم التركيز عليه.',
    'Open the modal with keyboard; focus should move to the dialog.':
      'افتح النافذة المنبثقة بلوحة المفاتيح؛ يجب أن ينتقل التركيز إلى مربع الحوار.',
    'Close the modal with Escape; focus should return to the trigger.':
      'أغلق النافذة المنبثقة بمفتاح Escape؛ يجب أن يعود التركيز إلى عنصر التشغيل.',
    'Submit invalid form; focus should move to first error or role="alert" summary.':
      'أرسل نموذجًا غير صالح؛ يجب أن ينتقل التركيز إلى الخطأ الأول أو ملخص role="alert".',
    'Submit the form with empty required fields and confirm the error is announced and explained.':
      'أرسل النموذج بحقول مطلوبة فارغة وتأكد من الإعلان عن الخطأ وشرحه.',
    'Open a profile or settings destination from the signed-in area and confirm the destination announces a clear heading, landmarks, and account context.':
      'افتح وجهة ملف شخصي أو إعدادات من منطقة تسجيل الدخول وتأكد من أن الوجهة تعلن عن عنوان ومعالم وسياق حساب واضح.',
    'Navigate to the media with keyboard only and confirm that play, pause, and other essential controls are reachable and announced.':
      'انتقل إلى الوسائط باستخدام لوحة المفاتيح فقط وتأكد من إمكانية الوصول إلى عناصر التحكم الأساسية في التشغيل والإيقاف المؤقت والإعلان عنها.',
    'Load the page and confirm whether media starts automatically; if it does, verify that a keyboard-accessible pause or stop control is available immediately.':
      'قم بتحميل الصفحة وتأكد مما إذا كانت الوسائط تبدأ تلقائيًا؛ إذا كان الأمر كذلك، فتحقق من توفر عنصر تحكم في الإيقاف المؤقت أو الإيقاف يمكن الوصول إليه عبر لوحة المفاتيح على الفور.',
    'Add a <title> element in the <head> with descriptive text':
      'أضف عنصر <title> في <head> بنص وصفي',
    'Verify the title element contains meaningful, descriptive text':
      'تحقق من أن عنصر العنوان يحتوي على نص ذي معنى ووصفي',
    'Add lang attribute to <html> element (e.g., <html lang="en">)':
      'أضف السمة lang إلى عنصر <html> (مثال: <html lang="ar">)',
    'Verify the lang attribute value matches the primary language of the page content':
      'تحقق من أن قيمة السمة lang تطابق اللغة الأساسية لمحتوى الصفحة',
    'Verify all form controls have associated labels or aria-labels':
      'تأكد من أن جميع عناصر التحكم في النماذج تحتوي على تسميات مقترنة أو سمات aria-label',
    'Add <label> elements, aria-label attributes, or aria-labelledby attributes to all form controls':
      'أضف عناصر <label> أو سمات aria-label أو aria-labelledby لجميع عناصر التحكم في النماذج',
    'Verify all links have descriptive text that indicates their purpose':
      'تحقق من أن جميع الروابط تحتوي على نص وصفي يوضح الغرض منها',
    'Review links with generic text. Ensure they have sufficient context or use more descriptive link text.':
      'راجع الروابط ذات النص العام. تأكد من أن لديها سياقاً كافياً أو استخدم نص رابط أكثر وصفاً.',
    'Review focusable elements and ensure they have visible focus indicators':
      'راجع العناصر القابلة للتركيز وتأكد من أن لها مؤشرات تركيز مرئية',
    'Verify all interactive elements are keyboard accessible. Test Tab navigation manually.':
      'تحقق من إمكانية الوصول إلى جميع العناصر التفاعلية عبر لوحة المفاتيح. اختبر التنقل بمفتاح Tab يدويًا.',
    'Review elements with tabindex="-1" and ensure they are not required for keyboard navigation':
      'راجع العناصر التي تحتوي على tabindex="-1" وتأكد من أنها غير مطلوبة للتنقل عبر لوحة المفاتيح',
    'Test keyboard navigation manually, especially in modals and complex regions':
      'اختبر التنقل عبر لوحة المفاتيح يدويًا، خاصة في النوافذ المنبثقة والمناطق المعقدة',
    'Manually test keyboard navigation in modals and regions. Ensure Escape key or close button works.':
      'اختبر يدويًا التنقل عبر لوحة المفاتيح في النوافذ المنبثقة والمناطق. تأكد من عمل مفتاح Escape أو زر الإغلاق.',
    'Test page at 320px viewport width manually or use browser DevTools':
      'اختبر الصفحة بعرض إطار عرض 320 بكسل يدويًا أو استخدم أدوات مطوري المتصفح',
    'Test page at 320px viewport width. Check for horizontal scrolling. Use responsive design mode in browser.':
      'اختبر الصفحة بعرض إطار عرض 320 بكسل. تحقق من وجود تمرير أفقي. استخدم وضع التصميم المتجاوب في المتصفح.',
    'Verify that all interactive pointer targets meet minimum 24x24 CSS pixel dimensions or have 24px spacing circles.':
      'تحقق من أن جميع أهداف المؤشر التفاعلية تستوفي الحد الأدنى لأبعاد بكسل CSS البالغة 24x24 أو تحتوي على دوائر تباعد 24 بكسل.',
    'Increase interactive target size to at least 24x24 CSS pixels, or provide at least 24px spacing from adjacent targets.':
      'قم بزيادة حجم الهدف التفاعلي إلى 24x24 بكسل CSS على الأقل، أو وفر تباعداً لا يقل عن 24 بكسل عن الأهداف المجاورة.',
    'Check whether focused elements can scroll underneath sticky headers or fixed dialogs.':
      'تحقق مما إذا كانت العناصر التي تم التركيز عليها يمكن أن تتمرر أسفل الترويسات الثابتة أو مربعات الحوار الثابتة.',
    'Ensure modal dialogs and fullscreen overlays hide underlying background elements with inert or aria-hidden.':
      'تأكد من أن مربعات الحوار المنبثقة والتراكبات بملء الشاشة تخفي عناصر الخلفية الأساسية باستخدام inert أو aria-hidden.',
    'Tab through the page and verify that focused elements are not completely hidden behind sticky headers or fixed footers.':
      'تنقل عبر الصفحة بمفتاح Tab وتحقق من أن العناصر المركزة ليست مخفية تمامًا خلف الترويسات الثابتة أو التذييلات الثابتة.',
    'Verify that scroll-padding properly offsets focusable elements from sticky overlays.':
      'تحقق من أن scroll-padding يزيح العناصر القابلة للتركيز بشكل صحيح عن التراكبات الثابتة.',
    'Verify no part of any focused element is obscured by overlapping content.':
      'تحقق من عدم حجب أي جزء من أي عنصر تم التركيز عليه بواسطة محتوى متداخل.',
    'Tab through all interactive controls and verify 100% of the focused element outline is visible.':
      'تنقل عبر جميع عناصر التحكم التفاعلية وتحقق من أن 100% من إطار العنصر المركز مرئي.',
    'Restore visible focus outline with at least 2px thickness and 3:1 contrast ratio.':
      'استعد إطار التركيز المرئي بسمك 2 بكسل على الأقل ونسبة تباين 3:1.',
    'Measure the contrast and area of focus indicators across all states using browser DevTools.':
      'قم بقياس تباين ومساحة مؤشرات التركيز عبر جميع الحالات باستخدام أدوات مطوري المتصفح.',
    'Verify that draggable sliders, reorder lists, and canvas tools provide clickable button alternatives.':
      'تحقق من أن أشرطة التمرير القابلة للسحب وقوائم إعادة الترتيب وأدوات لوحة الرسم توفر بدائل أزرار قابلة للنقر.',
    'Verify that clickable alternatives achieve the same outcome as dragging.':
      'تحقق من أن البدائل القابلة للنقر تحقق نفس نتيجة السحب.',
    'Verify that single-pointer alternatives without dragging achieve the same outcome as dragging.':
      'تحقق من أن بدائل المؤشر الفردي تحقق نفس نتيجة السحب دون اشتراط حركة سحب.',
    'Provide single-pointer click alternatives (e.g. move up/down buttons) for all dragging interactions.':
      'وفر بدائل نقر بمؤشر فردي (مثل أزرار التحريك لأعلى/لأسفل) لجميع تفاعلات السحب.',
    'Provide single-pointer alternatives without dragging (e.g. move up/down buttons) for all dragging interactions.':
      'وفر بدائل بمؤشر فردي دون سحب (مثل أزرار التحريك لأعلى/لأسفل) لجميع تفاعلات السحب.',
    'Criterion is satisfied if no help mechanisms exist or if help mechanisms appear consistently across pages.':
      'يتحقق المعيار في حالة عدم وجود آليات مساعدة أو إذا ظهرت آليات المساعدة باتساق عبر الصفحات.',
    'Ensure help links remain in the same relative order (e.g. Header nav vs Footer) across all crawled pages.':
      'تأكد من بقاء روابط المساعدة بنفس الترتيب النسبي (مثل شريط تنقل الترويسة مقابل التذييل) عبر جميع الصفحات التي تم فحصها.',
    'Verify multi-step checkout/registration forms auto-populate previously entered data.':
      'تحقق من أن نماذج الدفع/التسجيل متعددة الخطوات تملأ البيانات المدخلة مسبقًا تلقائيًا.',
    'Verify forms auto-populate or provide selectable choices for previously provided user data.':
      'تحقق من أن النماذج تملأ تلقائيًا أو توفر خيارات قابلة للتحديد لبيانات المستخدم المقدمة مسبقًا.',
    'Provide an option to reuse previously entered information (e.g. checkbox for "same as shipping address").':
      'وفر خيارًا لإعادة استخدام المعلومات المدخلة مسبقًا (مثل خانة اختيار "نفس عنوان الشحن").',
    'Criterion applies to authentication flows with password or cognitive challenges.':
      'ينطبق المعيار على مسارات المصادقة التي تتضمن كلمات مرور أو تحديات إدراكية.',
    'Verify users can paste passwords from password managers and that no cognitive tests block login.':
      'تحقق من إمكانية قيام المستخدمين بلصق كلمات المرور من مديري كلمات المرور وعدم وجود اختبارات إدراكية تمنع تسجيل الدخول.',
    'Remove paste restrictions from password fields and provide non-cognitive authentication alternatives.':
      'قم بإزالة قيود اللصق من حقول كلمات المرور وتوفير بدائل مصادقة غير إدراكية.',
    'Verify authentication process provides an alternative or password manager support without cognitive tests.':
      'تحقق من أن عملية المصادقة توفر طريقة بديلة أو آلية مساعدة أو تدعم مديري كلمات المرور دون إلزام باختبارات إدراكية (الحد الأدنى - AA).',
    'Verify authentication process provides an alternative method, assistance mechanism, object recognition, or personal content recognition without cognitive tests.':
      'تحقق من أن عملية المصادقة توفر طريقة بديلة، أو آلية مساعدة (مثل دعم مديري كلمات المرور واللصق)، أو تعتمد على التعرف على الأشياء أو المحتوى الشخصي (المصادقة سهلة الوصول - الحد الأدنى).',
    'Verify authentication process does not rely on cognitive tests.':
      'تحقق من أن عملية المصادقة لا تعتمد على اختبارات إدراكية.',
    'Verify authentication process has zero cognitive function tests in any step without exception.':
      'تحقق من أن عملية المصادقة خالية تماماً من أي اختبارات لوظائف إدراكية في أي خطوة دون استثناء (المصادقة سهلة الوصول - المعززة).',
    'Verify authentication process provides an alternative method or assistance mechanism without object-recognition or personal-content exceptions.':
      'تحقق من أن عملية المصادقة توفر طريقة بديلة أو آلية مساعدة، دون الاعتماد على استثناءات التعرف على الأشياء أو المحتوى الشخصي (المصادقة سهلة الوصول - المعززة).',
    'Provide passwordless passkey, email magic link, or biometric authentication with zero cognitive challenge.':
      'وفر مفتاح مرور بدون كلمة مرور، أو رابط بريد إلكتروني سحري، أو مصادقة بيومترية بدون أي تحدٍ إدراكي.',
    'Rule evaluation failed - manual review required':
      'فشل تقييم القاعدة - يلزم إجراء مراجعة يدوية',
    'HTML content not available for this page':
      'محتوى HTML غير متاح لهذه الصفحة',
    'HTML content not available':
      'محتوى HTML غير متاح لهذه الصفحة',
  };

  return recommendationsMap[rec] || rec;
}

/**
 * Localize agent finding kinds/types.
 */
export function getLocalizedAgentKind(
  kind: string | undefined | null,
  locale: SupportedLocale = 'en'
): string {
  if (!kind) return '';
  if (locale === 'en') return kind;

  const agentKindsMap: Record<string, string> = {
    unnamed_task_control: 'عنصر تحكم للمهمة بدون اسم',
    unnamed_control: 'عنصر تحكم بدون اسم',
    focus_trap: 'فخ تركيز لوحة المفاتيح',
    focus_not_visible: 'مؤشر التركيز غير مرئي',
    duplicate_control_name: 'اسم عنصر تحكم مكرر',
    modal_focus_not_moved: 'لم ينتقل التركيز إلى النافذة المنبثقة',
    focus_not_restored: 'لم تتم استعادة التركيز بعد الإغلاق',
    validation_error_not_focused: 'لم يتم التركيز على خطأ التحقق',
    unclear_error_recovery: 'استعادة غير واضحة من الخطأ',
    missing_form_instructions: 'تعليمات النموذج مفقودة',
    missing_page_structure: 'بنية الصفحة مفقودة',
    missing_skip_link: 'رابط التخطي مفقود',
    authenticated_workspace_navigation_unclear: 'تنقل غير واضح في مساحة العمل المصادق عليها',
    dynamic_updates_not_announced: 'تحديثات ديناميكية غير معلن عنها',
    silent_update: 'تحديث صامت للمحتوى',
    image_alt_task_issue: 'مشكلة في النص البديل للصورة',
    verification_checkpoint_requires_manual_input: 'نقطة تحقق تتطلب إدخالاً يدوياً',
    media_controls_not_exposed: 'عناصر التحكم في الوسائط غير معروضة',
    media_autoplay_without_control: 'تشغيل تلقائي للوسائط بدون تحكم',
    ambiguous_control: 'عنصر تحكم غامض',
    poor_label_quality: 'جودة تسمية ضعيفة',
    clickable_unlabeled: 'عنصر قابل للنقر بدون تسمية',
  };

  return agentKindsMap[kind] || kind;
}

/**
 * Localize trace summary strings.
 */
export function getLocalizedTraceSummary(
  summary: string | undefined | null,
  locale: SupportedLocale = 'en'
): string {
  if (!summary) return '';
  if (locale === 'en') return summary;

  if (summary === 'No keyboard trace recorded') {
    return 'لم يتم تسجيل أي تتبّع للوحة المفاتيح';
  }
  if (summary === '0 steps, 0 probes attempted (incomplete)') {
    return '0 خطوات، 0 اختبارات مجراة (غير مكتمل)';
  }

  let match = summary.match(/^0 steps, 0 probes attempted \(static assessment: (\d+) issues?(?:\(s\))?\)$/);
  if (match) {
    const issuesStr = formatArabicCount(match[1], { one: 'مشكلة واحدة', two: 'مشكلتان', few: 'مشكلات', many: 'مشكلة', zero: '0 مشكلات' });
    return `0 خطوات، 0 اختبارات مجراة (تقييم ثابت: ${issuesStr})`;
  }

  match = summary.match(/^(\d+) step\(s\), (\d+) probe\(s\) attempted, (\d+) issue\(s\)$/i) ||
          summary.match(/^(\d+) steps?, (\d+) probes? attempted, (\d+) issues?$/i);
  if (match) {
    const stepsStr = formatArabicCount(match[1], { one: 'خطوة واحدة', two: 'خطوتان', few: 'خطوات', many: 'خطوة', zero: '0 خطوات' });
    const probesStr = formatArabicCount(match[2], { one: 'اختبار مجرى واحد', two: 'اختباران مجريان', few: 'اختبارات مجراة', many: 'اختبار مجرى', zero: '0 اختبارات مجراة' });
    const issuesStr = formatArabicCount(match[3], { one: 'مشكلة واحدة', two: 'مشكلتان', few: 'مشكلات', many: 'مشكلة', zero: '0 مشكلات' });
    return `${stepsStr}، ${probesStr}، ${issuesStr}`;
  }

  return summary;
}

/**
 * Localize status string.
 */
export function getLocalizedStatus(
  status: string | undefined | null,
  locale: SupportedLocale = 'en'
): string {
  if (!status) return '';
  if (locale === 'en') return status;

  const statusMap: Record<string, string> = {
    pass: 'نجح',
    fail: 'لم ينجح',
    incomplete: 'غير مكتمل',
    inconclusive: 'غير حاسم',
    not_run: 'لم يعمل',
    needs_review: 'يحتاج مراجعة',
    na: 'غير منطبق',
  };

  return statusMap[status] || status;
}

/**
 * Localize severity string.
 */
export function getLocalizedSeverity(
  severity: string | undefined | null,
  locale: SupportedLocale = 'en'
): string {
  if (!severity) return '';
  if (locale === 'en') return severity;

  const severityMap: Record<string, string> = {
    critical: 'حرج',
    important: 'مهم',
    moderate: 'متوسط',
    minor: 'طفيف',
    info: 'معلومات',
  };

  return severityMap[severity] || severity;
}

/**
 * Localize authentication coverage status, method, and message.
 */
export function getLocalizedAuthCoverage(
  status: string,
  method: string,
  message: string,
  locale: SupportedLocale = 'en'
): { statusLabel: string; methodLabel: string; messageLabel: string } {
  if (locale === 'en') {
    return { statusLabel: status, methodLabel: method, messageLabel: message };
  }
  const statusMap: Record<string, string> = {
    authenticated: 'مصادق عليه',
    unauthenticated: 'غير مصادق عليه',
    configured_but_failed: 'تم التكوين ولكن فشلت المصادقة',
    profile_inactive: 'ملف المصادقة غير نشط',
    unsupported_profile: 'ملف مصادقة غير مدعوم',
  };
  const methodMap: Record<string, string> = {
    none: 'بدون مصادقة',
    cookie: 'ملفات الارتباط (Cookie)',
    scripted_login: 'تسجيل دخول مبرمج',
  };
  return {
    statusLabel: statusMap[status] || status,
    methodLabel: methodMap[method] || method,
    messageLabel: getLocalizedFindingMessage(message, 'ar'),
  };
}
