export type Locale = 'en' | 'ar';
export const tr = (l: Locale, en: string, ar: string) => l === 'ar' ? ar : en;
export const name = (l: Locale) => tr(l,'National Citizen Services Portal','بوابة الخدمات الوطنية للمواطنين');
export const routes = [
  ['', 'Home', 'الرئيسية', 'Find public services, national programs and practical support in one place.', 'تعرّف على الخدمات العامة والبرامج الوطنية وسبل الحصول على الدعم في مكان واحد.'],
  ['about','About the Portal','عن البوابة','Learn how we make public services simpler and more accessible.','تعرّف على جهودنا لتبسيط الخدمات العامة وتيسير الوصول إليها.'],
  ['services/accessible-support','Accessible Support','الدعم الميسّر','Request assistance to access public services in a way that works for you.','اطلب المساعدة للوصول إلى الخدمات العامة بالطريقة المناسبة لك.'],
  ['help','Help & Support','المساعدة والدعم','Find answers to common questions and get help with government services.','اعثر على إجابات للأسئلة الشائعة واحصل على المساعدة في استخدام الخدمات الحكومية.'],
  ['contact','Contact Us','اتصل بنا','Get in touch with the citizen services team.','تواصل مع فريق خدمات المواطنين.'],
  ['accessibility','Accessibility Statement','بيان إمكانية الوصول','Read about our accessibility commitments and how to report a barrier.','اطّلع على التزاماتنا بإمكانية الوصول وكيفية الإبلاغ عن العوائق.'],
  ['programs','National Programs','البرامج الوطنية','Explore initiatives that support skills, health and community participation.','استكشف المبادرات التي تدعم المهارات والصحة والمشاركة المجتمعية.'],
  ['apply','Online Application','التقديم الإلكتروني','Complete a demonstration application for a citizen service.','أكمل طلباً تجريبياً لإحدى خدمات المواطنين.'],
  ['news','News & Media','الأخبار والإعلام','Read the latest service announcements and community updates.','اطّلع على أحدث إعلانات الخدمات ومستجدات المجتمع.'],
  ['directory','Citizen Directory','دليل مراكز الخدمات','Find public service offices and see their opening hours.','اعثر على مراكز الخدمات العامة وتعرّف على ساعات عملها.'],
  ['feedback','Feedback & Complaints','الملاحظات والشكاوى','Tell us about your experience with public services.','أخبرنا عن تجربتك مع الخدمات العامة.'],
  ['resources','Resources & Downloads','الموارد والتنزيلات','Find practical guides and downloadable service information.','اعثر على أدلة عملية ومعلومات قابلة للتنزيل حول الخدمات.'],
] as const;
export const route = (id: string) => routes.find(row => row[0] === id) ?? routes[0];
export const url = (l: Locale,id = '') => `/${l}${id ? '/' + id : ''}`;
export const title = (l: Locale,id: string) => tr(l,route(id)[1],route(id)[2]);
export const desc = (l: Locale,id: string) => tr(l,route(id)[3],route(id)[4]);
export const programs = [
  ['Digital Skills Initiative','مبادرة المهارات الرقمية','Free practical workshops on online tools, digital identity and workplace skills.','ورش عملية مجانية حول الأدوات الإلكترونية والهوية الرقمية ومهارات العمل.','Education','التعليم',1],
  ['Community Wellness Program','برنامج صحة المجتمع','Local wellness checks and advice from community health teams.','فحوصات صحية محلية وإرشادات من فرق صحة المجتمع.','Health','الصحة',2],
  ['Connected Communities','مجتمعات متصلة','Hands-on guidance for residents using public digital services for the first time.','إرشاد عملي للسكان الذين يستخدمون الخدمات العامة الرقمية للمرة الأولى.','Community','المجتمع',3],
] as const;
export const stories = [
  ['New citizen service centre opens','افتتاح مركز جديد لخدمات المواطنين','The North District centre now offers assisted appointments and walk-in support.','يقدّم مركز الحي الشمالي الآن مواعيد مدعومة وخدمات دون موعد مسبق.',0,'2026-05-18'],
  ['Registration opens for digital skills workshops','فتح التسجيل في ورش المهارات الرقمية','Residents can join introductory workshops at participating centres.','يمكن للسكان الانضمام إلى ورش تمهيدية في المراكز المشاركة.',1,'2026-05-12'],
  ['Community health teams expand outreach','فرق صحة المجتمع توسّع نطاق خدماتها','Additional wellness sessions are available at neighbourhood clinics.','تتوفر جلسات صحية إضافية في عيادات الأحياء.',2,'2026-05-06'],
  ['Improvements to online service guidance','تحسين الإرشادات للخدمات الإلكترونية','Updated instructions make it easier to prepare an application.','تسهّل التعليمات المحدّثة إعداد الطلبات.',3,'2026-04-29'],
] as const;
