import type { EvidenceProvenanceCategory } from '@raawi-x/core';

export function localizeProvenanceBadge(cat: EvidenceProvenanceCategory, isRTL: boolean): string {
  if (!isRTL) {
    switch (cat) {
      case 'observed':
        return 'Observed';
      case 'computed':
        return 'Computed';
      case 'measured':
        return 'Measured';
      case 'interaction-tested':
        return 'Interaction-tested';
      case 'inferred':
        return 'Inferred';
      case 'recommended':
        return 'Recommended';
      case 'source-mapped':
        return 'Source-mapped';
    }
  }
  switch (cat) {
    case 'observed':
      return 'تم رصده';
    case 'computed':
      return 'تم احتسابه';
    case 'measured':
      return 'تم قياسه';
    case 'interaction-tested':
      return 'تم اختباره تفاعلياً';
    case 'inferred':
      return 'مستنتج';
    case 'recommended':
      return 'توصية مقترحة';
    case 'source-mapped':
      return 'مربوط بالمصدر';
  }
}

export function localizeSeverityLabel(severity: string | undefined, isRTL: boolean): string {
  if (!severity) return '';
  if (!isRTL) return severity.toUpperCase();
  switch (severity.toLowerCase()) {
    case 'critical':
      return 'حرج';
    case 'high':
      return 'مرتفع';
    case 'medium':
    case 'moderate':
      return 'متوسط';
    case 'low':
      return 'منخفض';
    case 'info':
      return 'معلومة';
    default:
      return severity;
  }
}

export function localizeStatusLabel(status: string | undefined, isRTL: boolean): string {
  if (!status) return '';
  const norm = status.toLowerCase();
  if (!isRTL) {
    switch (norm) {
      case 'needs_review':
        return 'Needs Review';
      case 'na':
        return 'N/A';
      case 'not_executed':
        return 'Not Executed';
      case 'undetermined':
        return 'Undetermined';
      default:
        return status.replace(/_/g, ' ');
    }
  }
  switch (norm) {
    case 'fail':
      return 'فشل';
    case 'pass':
      return 'نجح';
    case 'needs_review':
      return 'يحتاج إلى مراجعة';
    case 'na':
      return 'غير منطبق';
    case 'not_executed':
      return 'لم يُنفَّذ';
    case 'undetermined':
      return 'غير محدد';
    case 'working':
      return 'يعمل';
    case 'not_working':
      return 'لا يعمل';
    case 'unclear':
      return 'غير واضح';
    default:
      return status;
  }
}

export function localizeSectionDescription(
  tab: 'overview' | 'dom' | 'styles' | 'trace' | 'remediation',
  isRTL: boolean,
  isComputedDom = true
): string {
  if (!isRTL) {
    switch (tab) {
      case 'overview':
        return isComputedDom
          ? 'Summarizes the technical diagnosis and accessibility properties derived from the rendered DOM (partial verification).'
          : 'Summarizes the technical diagnosis and inspected browser accessibility properties.';
      case 'dom':
        return 'Shows the element as rendered in the browser runtime DOM with relevant diagnostic attributes. This is not necessarily original developer source code.';
      case 'styles':
        return 'Displays computed CSS properties and objective measurements (such as foreground/background colors and contrast ratios).';
      case 'trace':
        return 'Lists the exact inspection or interaction steps executed by the scanner and the observed outcome.';
      case 'remediation':
        return 'Provides an illustrative fix example for this WCAG criterion. This example is not original application source code.';
    }
  }
  switch (tab) {
    case 'overview':
      return isComputedDom
        ? 'يلخص هذا القسم التشخيص التقني وخصائص إمكانية الوصول المستخرجة أو المحتسبة من DOM (تحقق جزئي).'
        : 'يلخص هذا القسم التشخيص التقني وخصائص شجرة إمكانية الوصول التي تم فحصها في المتصفح.';
    case 'dom':
      return 'يعرض هذا القسم العنصر كما ظهر في DOM الخاص بالمتصفح، مع أهم الخصائص المرتبطة بالمشكلة. هذا ليس بالضرورة الكود الأصلي الذي كتبه المطور.';
    case 'styles':
      return 'يعرض هذا القسم خصائص CSS والقياسات الفعلية المرتبطة بالمشكلة، مثل ألوان النص والخلفية ونسبة التباين.';
    case 'trace':
      return 'يوضح الخطوات التي نفذها الماسح فعلياً، والنتيجة التي لاحظها أثناء اختبار العنصر.';
    case 'remediation':
      return 'يعرض مثالاً توضيحياً لكيفية معالجة المشكلة. المثال ليس بالضرورة الكود الأصلي للموقع.';
  }
}

export function localizeSourceMappingReason(reason: string | undefined, isRTL: boolean): string {
  if (!isRTL) return reason || 'Original application source mapping unavailable';
  if (!reason || reason === 'Original application source mapping unavailable') {
    return 'ربط الكود المصدري الأصلي للتطبيق غير متاح';
  }
  return reason;
}

export function localizeUnavailableReason(reason: string, isRTL: boolean): string {
  if (!isRTL) return reason;
  if (reason.includes('Rendered DOM snippet unavailable')) {
    return 'مقتطف DOM المعروض غير متاح لهذه النتيجة من فحص سابق';
  }
  if (reason.includes('Historical scan record')) {
    return 'سجل فحص سابق — قياسات الأنماط وشجرة إمكانية الوصول غير متاحة';
  }
  if (reason.includes('DOM-derived accessible-name computation')) {
    return 'حساب الاسم المتاح مشتق من DOM — تحقق جزئي (لم تُفحص شجرة المتصفح مباشرة)';
  }
  return reason;
}

export function localizeComputedBy(computedBy: string | undefined, isRTL: boolean): string {
  if (!computedBy) return isRTL ? 'غير محدد' : 'Unknown';
  if (!isRTL) return computedBy;
  switch (computedBy) {
    case 'computed-dom':
      return 'حساب مشتق من DOM (computed-dom)';
    case 'browser-accessibility-tree':
      return 'شجرة إمكانية الوصول في المتصفح';
    case 'rule-engine':
      return 'محرك القواعد';
    default:
      return computedBy;
  }
}

export function localizeVerificationNote(
  note: string | undefined,
  status: string | undefined,
  computedBy: string | undefined,
  isRTL: boolean
): string {
  if (!isRTL) {
    return (
      note ||
      (computedBy === 'computed-dom'
        ? 'DOM-derived accessible-name computation — partial verification'
        : status || 'Verified')
    );
  }
  if (note === 'Browser accessibility tree inspection') {
    return 'فحص شجرة إمكانية الوصول في المتصفح';
  }
  if (
    note === 'DOM-derived accessible-name computation — partial verification' ||
    computedBy === 'computed-dom'
  ) {
    return 'حساب الاسم المتاح مشتق من DOM — تحقق جزئي';
  }
  if (status === 'verified') return 'تم التحقق';
  if (status === 'partial') return 'تحقق جزئي';
  if (status === 'unavailable') return 'غير متاح';
  return note || status || '—';
}

export function localizeNamingMechanism(mech: string | undefined, isRTL: boolean): string {
  if (!mech) return '—';
  if (!isRTL) return mech;
  switch (mech) {
    case 'none':
      return 'لا يوجد (none)';
    case 'label[for]':
      return 'عنصر label[for] مرتبط';
    case 'wrapping <label>':
      return 'عنصر <label> حاضن';
    case 'aria-label':
      return 'سمة aria-label';
    case 'aria-labelledby':
      return 'سمة aria-labelledby';
    case 'title':
      return 'سمة title';
    default:
      return mech;
  }
}

export function localizeMeasurementMetric(metric: string | undefined, isRTL: boolean): string {
  if (!metric) return isRTL ? 'القياس' : 'Metric';
  if (!isRTL) return metric;
  if (metric === 'WCAG 2.x Contrast Ratio') return 'نسبة التباين وفق WCAG 2.x';
  return metric;
}

export function localizeTraceStep(
  step: { action: string; expected?: string; observed?: string; result: string },
  isRTL: boolean
): { action: string; expected?: string; observed?: string; resultLabel: string } {
  const resultLabel = localizeStatusLabel(step.result, isRTL);
  if (!isRTL) {
    return {
      action: step.action,
      expected: step.expected,
      observed: step.observed,
      resultLabel,
    };
  }

  let action = step.action;
  if (action === 'Inspect accessible name & label associations') {
    action = 'فحص الاسم المتاح وروابط التسميات البرمجية';
  } else if (action === 'Focus target control in Playwright Chromium') {
    action = 'تركيز عنصر التحكم المستهدف داخل متصفح Playwright Chromium';
  }

  let expected = step.expected;
  if (expected === 'Non-empty accessible name via label, aria-label, or aria-labelledby') {
    expected = 'وجود اسم متاح غير فارغ عبر label أو aria-label أو aria-labelledby';
  } else if (
    expected ===
    'Visible focus indicator (outline, box-shadow, border, background, or color change)'
  ) {
    expected = 'وجود مؤشر تركيز مرئي (outline أو box-shadow أو border أو تغير اللون/الخلفية)';
  }

  let observed = step.observed || '';
  if (observed === '(empty) — no label or ARIA name found') {
    observed = '(فارغ) — لم يتم العثور على label أو اسم ARIA';
  } else if (
    observed === 'outline: none/0 author suppression; 0px visible focus indicator (W3C F78)'
  ) {
    observed = 'تم تعطيل الإطار عبر outline: none/0؛ مؤشر التركيز المرئي 0px (إخفاق W3C F78)';
  } else if (observed === 'No computed focus indicator change observed') {
    observed = 'لم يُرصد أي تغيير مرئي في الأنماط المحسوبة عند التركيز';
  } else if (observed.startsWith('Indicator observed via:')) {
    observed = observed.replace('Indicator observed via:', 'تم رصد مؤشر التركيز عبر:');
  }

  return { action, expected, observed: observed || undefined, resultLabel };
}

export function localizeRemediationText(
  remediation: {
    explanation: string;
    recommendedApproach: string;
    verificationSteps?: string[];
  },
  wcagId: string | null | undefined,
  isRTL: boolean
): { explanation: string; recommendedApproach: string; verificationSteps: string[] } {
  if (!isRTL) {
    return {
      explanation: remediation.explanation,
      recommendedApproach: remediation.recommendedApproach,
      verificationSteps: remediation.verificationSteps || [],
    };
  }

  const crit = (wcagId || '').trim();
  const ratioMatch = remediation.explanation.match(/below\s+([\d.]+):1/i);
  const reqRatio = ratioMatch ? ratioMatch[1] : '4.5';

  let explanation = remediation.explanation;
  if (crit === '4.1.2') {
    explanation =
      'تعتمد قارئات الشاشة والتقنيات المساعدة على اسم برمجي محدد للإعلان عن وظيفة عنصر التحكم للمستخدم.';
  } else if (crit === '1.1.1') {
    explanation =
      'يجب أن توفر الصور الإخبارية نصاً بديلاً موجزاً حتى يحصل المستخدمون غير المبصرين على نفس المعلومة.';
  } else if (crit === '1.4.3') {
    explanation = `انخفاض تباين النص عن ${reqRatio}:1 يقلل من قابلية القراءة لدى المستخدمين ذوي ضعف البصر أو عمى الألوان.`;
  } else if (crit === '2.4.13') {
    explanation =
      'يتطلب معيار WCAG 2.4.13 (وإخفاق W3C F78 عند قمع الإطار عبر CSS) مؤشر تركيز مرئياً بسماكة لا تقل عن 2px وتباين لا يقل عن 3:1.';
  } else if (crit === '2.4.7') {
    explanation =
      'يعتمد مستخدمو لوحة المفاتيح على مؤشر تركيز مرئي (WCAG 2.4.7) لمعرفة العنصر التفاعلي النشط حالياً.';
  } else if (crit === '2.4.4') {
    explanation =
      'نصوص الروابط العامة مثل "اضغط هنا" أو "اقرأ المزيد" لا توضح الغرض من الرابط عند قراءتها خارج السياق عبر قارئ الشاشة.';
  }

  let recommendedApproach = remediation.recommendedApproach;
  if (crit === '4.1.2') {
    recommendedApproach =
      'اربط عنصر <label for="..."> مرئياً بعنصر التحكم، أو ضع العنصر داخل <label>، أو استخدم aria-label / aria-labelledby عند تعذر وجود تسمية مرئية.';
  } else if (crit === '1.1.1') {
    recommendedApproach =
      'أضف سمة alt="..." تصف الغرض من الصورة أو محتواها، أو استخدم alt="" إذا كانت الصورة زخرفية بحتة.';
  } else if (crit === '1.4.3') {
    recommendedApproach = `عدّل لون النص أو لون الخلفية بحيث لا تقل نسبة التباين الفعلية عن ${reqRatio}:1 (4.5:1 للنص العادي و3.0:1 للنص الكبير).`;
  } else if (crit === '2.4.7' || crit === '2.4.13') {
    recommendedApproach =
      'أزل قواعد قمع التركيز مثل outline: none / outline: 0 ووفّر مؤشر :focus-visible واضحاً بسماكة >= 2px وتباين >= 3:1.';
  } else if (crit === '2.4.4') {
    recommendedApproach =
      'استبدل نص الرابط العام بصياغة وصفية واضحة، أو أضف aria-label أو نصاً مخفياً بصرياً يوضح وجهة الرابط.';
  }

  const verificationSteps = (remediation.verificationSteps || []).map((step) => {
    if (step.includes('Chrome DevTools → Accessibility pane')) {
      return 'افحص العنصر في أدوات المطور Chrome DevTools ضمن لوحة Accessibility.';
    }
    if (step.includes('Computed Properties → Name')) {
      return 'تأكد من أن الخاصية المحسوبة Name غير فارغة وتطابق التسمية المرئية.';
    }
    if (step.includes('explicit alt attribute')) {
      return 'تحقق من وجود سمة alt صريحة لعنصر <img> تتناسب مع دوره في السياق.';
    }
    if (step.includes('CSS Overview / Color Picker')) {
      return 'تحقق من ألوان النص والخلفية المركبة باستخدام Color Picker أو CSS Overview في أدوات المطور.';
    }
    if (step.includes('using the Tab key')) {
      return 'انتقل إلى العنصر باستخدام مفتاح Tab وتأكد من بقاء مؤشر التركيز مرئياً بوضوح.';
    }
    if (step.includes('uniquely identifies its destination')) {
      return 'تأكد من أن الاسم المتاح للرابط يحدد وجهته أو إجراءه بشكل واضح وفريد.';
    }
    return step;
  });

  return { explanation, recommendedApproach, verificationSteps };
}
