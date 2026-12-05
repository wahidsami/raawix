/**
 * Route to title mapping for header display
 */
export const routeTitles: Record<string, { en: string; ar: string }> = {
  '/': { en: 'Overview', ar: 'نظرة عامة' },
  '/entities': { en: 'Entities', ar: 'الكيانات' },
  '/entities/:id': { en: 'Entity Details', ar: 'تفاصيل الكيان' },
  '/scans': { en: 'On-the-fly Scans', ar: 'الفحوصات الفورية' },
  '/scans/new': { en: 'New On-the-fly Scan', ar: 'فحص فوري جديد' },
  '/public-assessments': { en: 'Public Assessment Requests', ar: 'طلبات الفحص العام' },
  '/assess': { en: 'Free Accessibility Assessment', ar: 'تقييم مجاني لإمكانية الوصول' },
  '/scans/:id': { en: 'Scan Details', ar: 'تفاصيل المسح' },
  '/sites': { en: 'Websites', ar: 'المواقع الإلكترونية' },
  '/sites/:siteId': { en: 'Website Details', ar: 'تفاصيل الموقع' },
  '/sites/:siteId/compare': { en: 'Scan Comparison', ar: 'مقارنة المسوحات' },
  '/findings': { en: 'Findings Workspace', ar: 'مساحة عمل النتائج' },
  '/reports': { en: 'Reports Center', ar: 'مركز التقارير' },
  '/assistive-maps': { en: 'Assistive Maps', ar: 'خرائط المساعدة' },
  '/widget-analytics': { en: 'Widget Analytics', ar: 'تحليلات الويدجت' },
  '/users': { en: 'Team & Permissions', ar: 'الفريق والصلاحيات' },
  '/settings': { en: 'Organization Settings', ar: 'إعدادات المؤسسة' },
};

/**
 * Get title for current route
 */
export function getRouteTitle(pathname: string, locale: 'en' | 'ar' = 'en'): string {
  // Try exact match first
  if (routeTitles[pathname]) {
    return routeTitles[pathname][locale];
  }

  // Try pattern matching for dynamic routes
  for (const [pattern, titles] of Object.entries(routeTitles)) {
    if (pattern.includes(':')) {
      const patternRegex = new RegExp('^' + pattern.replace(/:[^/]+/g, '[^/]+') + '$');
      if (patternRegex.test(pathname)) {
        return titles[locale];
      }
    }
  }

  // Fallback
  return locale === 'ar' ? 'لوحة التحكم' : 'Dashboard';
}

