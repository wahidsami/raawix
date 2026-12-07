import { getRouteTitle } from '../utils/route-titles';
import type { MonitoredOperationState } from './operational-events';

interface RouteGuidanceEntry {
  purposeEn: string;
  purposeAr: string;
  actionsEn: string;
  actionsAr: string;
}

const ROUTE_GUIDANCE_MAP: Record<string, RouteGuidanceEntry> = {
  '/': {
    purposeEn: 'Enterprise accessibility compliance overview, metrics, and trends.',
    purposeAr: 'نظرة عامة على الامتثال لإمكانية الوصول والمؤشرات والاتجاهات.',
    actionsEn: 'Use the overview tabs, filters, or sidebar to explore entities, scans, and findings.',
    actionsAr: 'استخدم تبويبات النظرة العامة أو الفلاتر أو القائمة الجانبية لاستكشاف الجهات والفحوصات والنتائج.',
  },
  '/scans': {
    purposeEn: 'Independent website accessibility assessments.',
    purposeAr: 'تقييمات إمكانية الوصول المستقلة للمواقع الإلكترونية.',
    actionsEn: 'Use the tabs to view running, completed, and failed scans, or activate New Scan.',
    actionsAr: 'استخدم التبويبات لعرض الفحوصات الجارية والمكتملة والفاشلة، أو ابدأ فحصاً جديداً.',
  },
  '/scans/new': {
    purposeEn: 'Start a new on-the-fly website accessibility scan.',
    purposeAr: 'بدء فحص فوري جديد لإمكانية الوصول لموقع إلكتروني.',
    actionsEn: 'Enter the target URL, configure scan depth if needed, and submit.',
    actionsAr: 'أدخل رابط الموقع المستهدف واضبط خيارات الفحص عند الحاجة ثم أرسل النموذج.',
  },
  '/scans/:id': {
    purposeEn: 'Detailed scan status, page findings, and downloadable reports.',
    purposeAr: 'تفاصيل الفحص ونتائج الصفحات والتقارير القابلة للتنزيل.',
    actionsEn: 'Review scan results, inspect evidence, or export PDF and Excel reports.',
    actionsAr: 'راجع نتائج الفحص وافحص الأدلة أو صدّر تقارير PDF وExcel.',
  },
  '/sites': {
    purposeEn: 'Registered websites and their latest compliance scores.',
    purposeAr: 'المواقع الإلكترونية المسجلة وأحدث درجات امتثالها.',
    actionsEn: 'Search websites or open details, scan comparisons, and assessments for any site.',
    actionsAr: 'ابحث في المواقع أو افتح التفاصيل ومقارنات الفحوصات والتقييمات لأي موقع.',
  },
  '/sites/:siteId': {
    purposeEn: 'Website accessibility profile, scan history, and findings.',
    purposeAr: 'ملف إمكانية الوصول للموقع وسجل الفحوصات والنتائج.',
    actionsEn: 'Switch between overview, scans, findings, reports, and assistive maps tabs.',
    actionsAr: 'تنقل بين تبويبات النظرة العامة والفحوصات والنتائج والتقارير وخرائط المساعدة.',
  },
  '/sites/:siteId/compare': {
    purposeEn: 'Compare accessibility scores and findings across two scans.',
    purposeAr: 'مقارنة درجات إمكانية الوصول والنتائج بين فحصين.',
    actionsEn: 'Select baseline and target scans to review fixed and new issues.',
    actionsAr: 'اختر الفحص الأساسي والمستهدف لمراجعة المشكلات التي تم إصلاحها أو الجديدة.',
  },
  '/findings': {
    purposeEn: 'Explore accessibility findings, severity levels, and remediation guidance.',
    purposeAr: 'استكشاف نتائج إمكانية الوصول ومستويات الشدة وإرشادات المعالجة.',
    actionsEn: 'Filter by status, severity, or WCAG criterion and open any finding for evidence.',
    actionsAr: 'صفِّ النتائج حسب الحالة أو الشدة أو معيار WCAG وافتح أي نتيجة لعرض الأدلة.',
  },
  '/reports': {
    purposeEn: 'Generate and download Executive PDF, Technical PDF, and Excel reports.',
    purposeAr: 'إنشاء وتنزيل تقارير PDF التنفيذية والتقنية وملفات Excel.',
    actionsEn: 'Choose report language and activate an export button for any completed scan.',
    actionsAr: 'اختر لغة التقرير وفعّل زر التصدير لأي فحص مكتمل.',
  },
  '/entities': {
    purposeEn: 'Manage registered government and enterprise entities.',
    purposeAr: 'إدارة الجهات والمؤسسات المسجلة.',
    actionsEn: 'Search entities or open an entity workspace.',
    actionsAr: 'ابحث في الجهات أو افتح مساحة عمل أي جهة.',
  },
  '/entities/:id': {
    purposeEn: 'Entity workspace with properties, contacts, and compliance reports.',
    purposeAr: 'مساحة عمل الجهة متضمنة المواقع وجهات الاتصال وتقارير الامتثال.',
    actionsEn: 'Manage properties or launch and export scans.',
    actionsAr: 'أدر المواقع أو ابدأ الفحوصات وصدّر التقارير.',
  },
  '/evidence': {
    purposeEn: 'Explore affected elements, accessibility findings, and remediation recommendations.',
    purposeAr: 'استكشاف العناصر المتأثرة ونتائج إمكانية الوصول وتوصيات المعالجة.',
    actionsEn: 'Navigate between occurrences and inspect DOM and screenshot evidence.',
    actionsAr: 'تنقل بين التكرارات وافحص أدلة DOM ولقطات الشاشة.',
  },
  '/assistive-maps': {
    purposeEn: 'Inspect generated assistive maps for scanned websites.',
    purposeAr: 'فحص خرائط المساعدة المولدة للمواقع المفحوصة.',
    actionsEn: 'Review site maps and coverage.',
    actionsAr: 'راجع خرائط المواقع ونطاق التغطية.',
  },
  '/widget-analytics': {
    purposeEn: 'Usage analytics for the Raawi X accessibility widget.',
    purposeAr: 'تحليلات استخدام ويدجت راوي إكس لإمكانية الوصول.',
    actionsEn: 'Review session counts, voice usage, and top pages.',
    actionsAr: 'راجع الجلسات واستخدام الصوت وأهم الصفحات.',
  },
  '/public-assessments': {
    purposeEn: 'Review public accessibility assessment requests and report deliveries.',
    purposeAr: 'مراجعة طلبات التقييم العام وحالة تسليم التقارير.',
    actionsEn: 'Inspect requests, download reports, or retry delivery.',
    actionsAr: 'افحص الطلبات أو نزّل التقارير أو أعد محاولة الإرسال.',
  },
  '/users': {
    purposeEn: 'Manage dashboard user accounts and permissions.',
    purposeAr: 'إدارة حسابات مستخدمي لوحة التحكم والصلاحيات.',
    actionsEn: 'Create, edit, or review user roles.',
    actionsAr: 'أنشئ حسابات أو عدّل الأدوار والصلاحيات.',
  },
  '/settings': {
    purposeEn: 'Configure scanner limits, voice guidance preferences, and language.',
    purposeAr: 'ضبط إعدادات الماسح وتفضيلات التوجيه الصوتي واللغة.',
    actionsEn: 'Toggle voice guidance, choose a delivery mode, preview speech, and save.',
    actionsAr: 'فعّل التوجيه الصوتي واختر وضع التقديم وعاين النطق ثم احفظ التفضيلات.',
  },
};

function findRouteGuidanceEntry(pathname: string): RouteGuidanceEntry | null {
  if (ROUTE_GUIDANCE_MAP[pathname]) return ROUTE_GUIDANCE_MAP[pathname];
  for (const [pattern, entry] of Object.entries(ROUTE_GUIDANCE_MAP)) {
    if (pattern.includes(':')) {
      const regex = new RegExp('^' + pattern.replace(/:[^/]+/g, '[^/]+') + '$');
      if (regex.test(pathname)) return entry;
    }
  }
  return null;
}

export function buildPageEntryGuidance(
  pathname: string,
  locale: 'en' | 'ar',
  detail: 'concise' | 'detailed',
  activeOperations: MonitoredOperationState[] = []
): string {
  const title = getRouteTitle(pathname, locale);
  const entry = findRouteGuidanceEntry(pathname);

  if (detail === 'concise') {
    if (activeOperations.length > 0 && (pathname === '/' || pathname === '/scans')) {
      return locale === 'ar'
        ? `${title}. يوجد ${activeOperations.length} فحوصات نشطة حالياً.`
        : `${title}. ${activeOperations.length} active scan${activeOperations.length === 1 ? '' : 's'} running.`;
    }
    return `${title}.`;
  }

  const parts: string[] = [title];
  if (entry) {
    parts.push(locale === 'ar' ? entry.purposeAr : entry.purposeEn);
    parts.push(locale === 'ar' ? entry.actionsAr : entry.actionsEn);
  }

  if (activeOperations.length > 0 && (pathname === '/' || pathname === '/scans')) {
    parts.push(
      locale === 'ar'
        ? `يوجد حالياً ${activeOperations.length} فحوصات نشطة قيد التشغيل.`
        : `There ${activeOperations.length === 1 ? 'is' : 'are'} currently ${activeOperations.length} active scan${activeOperations.length === 1 ? '' : 's'}.`
    );
  } else if (pathname === '/scans') {
    parts.push(
      locale === 'ar' ? 'لا توجد فحوصات جارية حالياً.' : 'There are no currently running scans.'
    );
  }

  return parts.join(' ');
}
