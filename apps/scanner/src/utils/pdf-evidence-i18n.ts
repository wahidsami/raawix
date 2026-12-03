import type { InteractionTraceStep, RemediationEvidence } from '@raawi-x/core';

export function truncateAtTokenBoundary(
  text: string | null | undefined,
  maxLen: number,
  locale: 'en' | 'ar'
): { text: string; truncated: boolean } {
  const raw = String(text ?? '').trim();
  if (!raw) return { text: '', truncated: false };
  if (raw.length <= maxLen) return { text: raw, truncated: false };

  const slice = raw.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const lastTagClose = slice.lastIndexOf('>');
  const cutAt = Math.max(lastSpace, lastTagClose);
  const cleanCut = cutAt > Math.floor(maxLen * 0.55) ? slice.slice(0, cutAt + (lastTagClose === cutAt ? 1 : 0)).trimEnd() : slice.trimEnd();
  const suffix = locale === 'ar' ? ' ... [مقتطع]' : ' ... [truncated]';
  return { text: `${cleanCut}${suffix}`, truncated: true };
}

export function localizePdfNamingMechanism(mech: string | undefined, locale: 'en' | 'ar'): string {
  if (!mech) return '—';
  if (locale !== 'ar') return mech;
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

export function localizePdfVerificationNote(
  note: string | undefined,
  computedBy: string | undefined,
  locale: 'en' | 'ar'
): string {
  if (locale !== 'ar') {
    return (
      note ||
      (computedBy === 'computed-dom'
        ? 'DOM-derived accessible-name computation — partial verification'
        : computedBy || 'Verified')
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
  return note || computedBy || 'تحقق جزئي';
}

export function localizePdfTraceStep(
  step: InteractionTraceStep,
  locale: 'en' | 'ar'
): { action: string; expected?: string; observed: string; resultLabel: string } {
  const resultLabel =
    locale === 'ar'
      ? step.result === 'fail'
        ? 'فشل'
        : step.result === 'pass'
          ? 'نجح'
          : step.result === 'needs_review'
            ? 'يحتاج مراجعة'
            : 'لم يُنفَّذ'
      : step.result;

  if (locale !== 'ar') {
    return {
      action: step.action,
      expected: step.expected,
      observed: step.observed || '',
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
    expected === 'Visible focus indicator (outline, box-shadow, border, background, or color change)'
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

  return { action, expected, observed, resultLabel };
}

export function localizePdfRemediation(
  remediation: RemediationEvidence | undefined,
  wcagId: string | null | undefined,
  locale: 'en' | 'ar'
): { explanation: string; recommendedApproach: string } {
  if (!remediation) return { explanation: '', recommendedApproach: '' };
  if (locale !== 'ar') {
    return {
      explanation: remediation.explanation,
      recommendedApproach: remediation.recommendedApproach,
    };
  }

  const crit = (wcagId || '').trim();
  const ratioMatch = remediation.explanation.match(/below\s+([\d.]+):1/i);
  const reqRatio = ratioMatch ? ratioMatch[1] : '4.5';

  let explanation = remediation.explanation;
  let recommendedApproach = remediation.recommendedApproach;

  if (crit === '4.1.2') {
    explanation =
      'تعتمد قارئات الشاشة والتقنيات المساعدة على اسم برمجي محدد للإعلان عن وظيفة عنصر التحكم للمستخدم.';
    recommendedApproach =
      'اربط عنصر <label for="..."> مرئياً بعنصر التحكم، أو ضع العنصر داخل <label>، أو استخدم aria-label / aria-labelledby.';
  } else if (crit === '1.1.1') {
    explanation = 'يجب أن توفر الصور الإخبارية نصاً بديلاً موجزاً لنقل نفس المعلومة.';
    recommendedApproach =
      'أضف سمة alt="..." تصف الغرض من الصورة أو محتواها، أو alt="" إذا كانت الصورة زخرفية بحتة.';
  } else if (crit === '1.4.3') {
    explanation = `انخفاض تباين النص عن ${reqRatio}:1 يقلل من قابلية القراءة لدى المستخدمين ذوي ضعف البصر.`;
    recommendedApproach = `عدّل لون النص أو لون الخلفية بحيث لا تقل نسبة التباين الفعلية عن ${reqRatio}:1.`;
  } else if (crit === '2.4.13') {
    explanation =
      'يتطلب معيار WCAG 2.4.13 (وإخفاق W3C F78) مؤشر تركيز مرئياً بسماكة >= 2px وتباين >= 3:1.';
    recommendedApproach =
      'أزل قواعد قمع التركيز مثل outline: none ووفّر مؤشر :focus-visible واضحاً بسماكة >= 2px وتباين >= 3:1.';
  } else if (crit === '2.4.7') {
    explanation =
      'يعتمد مستخدمو لوحة المفاتيح على مؤشر تركيز مرئي (WCAG 2.4.7) لمعرفة العنصر النشط حالياً.';
    recommendedApproach =
      'أزل قواعد outline: none / outline: 0 ووفّر مؤشر :focus-visible واضحاً.';
  } else if (crit === '2.4.4') {
    explanation =
      'نصوص الروابط العامة مثل "اضغط هنا" لا توضح الغرض من الرابط عند قراءتها خارج السياق.';
    recommendedApproach =
      'استبدل نص الرابط العام بصياغة وصفية واضحة، أو أضف سمة aria-label توضح وجهة الرابط.';
  }

  return { explanation, recommendedApproach };
}
