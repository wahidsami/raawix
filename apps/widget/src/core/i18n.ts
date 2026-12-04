/**
 * Centralized, reactive bilingual localization for Raawi X Widget
 */

import type { Locale } from './types';

export interface TranslationDictionary {
  // Shell & Navigation
  widgetTitle: string;
  openOptions: string;
  closeOptions: string;
  resetAll: string;
  resetAllConfirm: string;
  
  // Tabs
  assist: string;
  vision: string;
  reading: string;
  tools: string;

  // Presets
  presets: string;
  presetBlind: string;
  presetLowVision: string;
  presetDyslexia: string;
  presetNone: string;
  presetBlindDesc: string;
  presetLowVisionDesc: string;
  presetDyslexiaDesc: string;
  presetNoneDesc: string;
  cursorDesc: string;
  highContrastDesc: string;
  focusHighlightDesc: string;
  readableFontDesc: string;
  highlightLinksDesc: string;
  stopAnimationsDesc: string;

  // Display Controls
  textSize: string;
  increaseTextSize: string;
  decreaseTextSize: string;
  lineSpacing: string;
  increaseLineSpacing: string;
  decreaseLineSpacing: string;
  highContrastMode: string;
  toggleHighContrast: string;
  focusHighlight: string;
  toggleFocusHighlight: string;
  readableFont: string;
  toggleReadableFont: string;
  highlightLinks: string;
  toggleHighlightLinks: string;
  stopAnimations: string;
  toggleStopAnimations: string;
  reduceMotion: string;
  toggleReduceMotion: string;
  bigCursor: string;
  selectBigCursor: string;
  bigDarkCursor: string;
  bigLightCursor: string;
  off: string;

  // Reading Helpers
  readingMode: string;
  toggleReadingMode: string;
  readingGuide: string;
  readingGuideDesc: string;
  toggleReadingGuide: string;
  guideThickness: string;
  thin: string;
  thick: string;
  readingMask: string;
  readingMaskDesc: string;
  toggleReadingMask: string;
  maskWindowHeight: string;
  small: string;
  medium: string;
  large: string;
  hideImages: string;
  hideImagesDesc: string;
  toggleHideImages: string;
  imageCaptions: string;
  toggleImageCaptions: string;

  // Assist Tools
  describeImage: string;
  describeFocusedElement: string;
  whatCanIDoHere: string;

  // Status & Badges
  disclaimer: string;
  statusReady: string;
  statusOffline: string;
  statusStale: string;
  statusRemediated: string;
  poweredBy: string;

  // Phase 5.4: Page Insights & Safe Remediation
  pageInsights: string;
  mapStatusReady: string;
  mapStatusNotScanned: string;
  mapStatusEntityNotFound: string;
  mapStatusDomainUnauthorized: string;
  mapStatusMapUnavailable: string;
  mapStatusLoading: string;
  mapStatusOffline: string;
  mapStatusMismatch: string;
  enableRemediation: string;
  remediationDesc: string;
  landmarksCount: string;
  pageSummary: string;
  enhancementsAvailable: string;
  remediationActiveBadge: string;
  remediatedImages: string;
  remediatedControls: string;
  errorOccurred: string;

  // Phase 5.5: Freshness & Landmark Navigation
  refresh: string;
  refreshStatus: string;
  refreshing: string;
  mapStatusOutdated: string;
  mapStatusInvalid: string;
  mapStatusUnknown: string;
  remediationBestEffortHint: string;
  remediationOutdatedHint: string;
  landmarksNavTitle: string;
  jumpToLandmark: string;
  landmarkNavigated: string;
  landmarkNotFound: string;
  landmarkRoleMain: string;
  landmarkRoleNav: string;
  landmarkRoleHeader: string;
  landmarkRoleFooter: string;
  landmarkRoleAside: string;
  landmarkRoleSearch: string;
  landmarkRoleForm: string;
  formGuidanceTitle: string;
  formStepsCount: string;
  requiredFieldsCount: string;

  // Mission 05: Guided Form Assistant
  formAssistantTitle: string;
  formAssistantDesc: string;
  startFormAssistant: string;
  formAssistantNoForms: string;
  formStepOf: string;
  formRequiredBadge: string;
  formOptionalBadge: string;
  speakQuestion: string;
  repeatQuestion: string;
  micStart: string;
  micListening: string;
  micStop: string;
  micUnsupported: string;
  nextField: string;
  prevField: string;
  skipField: string;
  reviewTitle: string;
  reviewDesc: string;
  applyToForm: string;
  formAppliedSuccess: string;
  closeAssistant: string;
  cancel: string;
  sensitiveValueMasked: string;
  readSensitiveConsent: string;
  unnamedFieldFallback: string;
  fieldValidationError: string;
  emailInvalidError: string;
  requiredFieldError: string;
  micPermissionDenied: string;
  micNetworkError: string;
  micNoSpeechDetected: string;
  micPasswordDisabled: string;

  // Mission 05.2 & Mission 04.2-B: Accessible Launchers & Shortcuts
  launcherOpen: string;
  launcherClose: string;
  launcherDesc: string;
  startVoiceAssistant: string;
  voiceAssistantTitle: string;
  voiceAssistantWelcome: string;
  voiceStatusSpeaking: string;
  voiceStatusListening: string;
  voiceStatusProcessing: string;
  voiceStatusWaiting: string;
  voiceStatusPaused: string;
  voiceStatusUnavailable: string;
  voiceStatusReady: string;
  voiceStatusRequesting: string;
  voiceStatusSoundDetected: string;
  voiceStatusSpeechDetected: string;
  voiceStatusRecognizing: string;
  voiceStatusMatch: string;
  voiceStatusCompleted: string;
  voiceStatusNoSpeech: string;
  voiceStatusError: string;
  voiceTranscriptTitle: string;
  voiceResponseTitle: string;
  voiceHeardPrefix: string;
  voiceInterimPrefix: string;
  micLevelLabel: string;
  voiceStatusInitializing: string;
  voiceStatusReadingPage: string;
  pauseMicrophone: string;
  resumeMicrophone: string;
  micPausedNotice: string;
  voiceCmdContinueReadingSuccess: string;
  voiceCmdRepeatSuccess: string;
  voiceCmdHeadingsList: string;
  voiceCmdLinksCount: string;
  voiceCmdAvailableOptions: string;
  voiceCmdNextHeading: string;
  voiceCmdPrevHeading: string;
  voiceCmdNoMoreHeadings: string;
  voiceCmdNextLink: string;
  voiceCmdNoMoreLinks: string;
  startListening: string;
  stopListening: string;
  exitVoiceAssistant: string;
  voicePrivacyNotice: string;
  voicePrivacyOnDevice: string;
  voicePrivacyBrowserManaged: string;
  voicePrivacyUnavailable: string;
  ttsPrivacyNotice: string;
  sensitiveVoiceDisabledNotice: string;
  voicePermissionPrompt: string;
  voiceCommandNotRecognized: string;
  voiceCommandsList: string;
  voiceCmdReadPageSuccess: string;
  voiceCmdStopReadingSuccess: string;
  voiceCmdIncreaseTextSuccess: string;
  voiceCmdDecreaseTextSuccess: string;
  voiceCmdFormAssistantOpened: string;
  quickVoiceActivation: string;
  quickVoiceActivationDesc: string;
  quickVoiceAutoListen: string;
  quickVoiceAutoListenDesc: string;
  quickVoiceShortcutBadge: string;
  quickVoiceActivatedAnnouncement: string;
  quickVoiceWaitingNotice: string;
  quickVoiceConsentNotice: string;
  enableQuickVoice: string;
  quickVoiceBadge: string;

  // Phase 2A: Standalone Reading Tools & Headings Navigator
  readAloud: string;
  readAloudDesc: string;
  readPage: string;
  readSelection: string;
  play: string;
  pause: string;
  resume: string;
  stop: string;
  speechRate: string;
  speechVoice: string;
  defaultVoice: string;
  speechPlaying: string;
  speechPaused: string;
  speechStopped: string;
  speechUnsupported: string;
  speechNoArabicVoice: string;
  speechNoArabicVoiceDesc: string;
  cloudTtsConsentLabel: string;
  cloudTtsConsentDesc: string;
  noReadableContent: string;
  readingSourceSelection: string;
  readingSourcePage: string;
  headingsNavTitle: string;
  headingsCount: string;
  noHeadingsFound: string;
  jumpToHeading: string;
  headingNavigated: string;
  refreshHeadings: string;
  toolsDescription: string;

  // Mission 03: Unified Semantic Reader & Navigation
  readerModeTitle: string;
  readerModeDesc: string;
  modeOff: string;
  modeReader: string;
  modeCompanion: string;
  readMainContent: string;
  readHeadings: string;
  readLinks: string;
  readTables: string;
  pageOverview: string;
  nextSegment: string;
  prevSegment: string;
  repeatSpeech: string;

  // Phase 2C / Phase 4: Standalone Magnified Reading Strip
  magnifierStrip: string;
  toggleMagnifierStrip: string;
  magnifierScale: string;
  magnifierFallback: string;
  closeReadingStrip: string;
  magnifierZoom150: string;
  magnifierZoom200: string;
  magnifierZoom250: string;
  magnifierZoom300: string;
  protectedContentHidden: string;
  dockTop: string;
  dockBottom: string;
  toggleDockPosition: string;

  // Mission 04.2-C: Self-Voicing & Onboarding
  selfVoicingTitle: string;
  selfVoicingDesc: string;
  toggleSelfVoicing: string;
  onboardingCardTitle: string;
  onboardingCardDesc: string;
  startOnboardingBtn: string;

  // Mission 05.6: Independent Spoken Feedback
  spokenFeedbackTitle: string;
  spokenFeedbackDesc: string;
  spokenFeedbackEnable: string;
  spokenFeedbackDisable: string;
  toggleSpokenFeedback: string;

  // Mission 05.7: Reading Focus & Visual Reading Guidance
  readingFocusTitle: string;
  readingFocusDesc: string;
  readingFocusEnable: string;
  readingFocusDisable: string;
  readingAutoScrollTitle: string;
  readingAutoScrollDesc: string;
  readingFocusHighContrastTitle: string;
  readingFocusHighContrastDesc: string;

  // Mission 05.8: Accessible Dropdowns & Interactive Option Navigation
  comboboxRole: string;
  listboxRole: string;
  dropdownExplorePrompt: string;
  dropdownCurrentlySelected: string;
  dropdownOptionPosition: string;
  dropdownOptionDisabled: string;
  dropdownOptgroupPrefix: string;
  dropdownSelectedConfirmation: string;
  suggestionsAvailable: string;
  noSuggestions: string;

  // Mission 05.5: Semantic Page Browsing & Push-to-Talk Voice Assistant
  startReadingPage: string;
  pauseReading: string;
  resumeReading: string;
  stopReading: string;
  readingControlsDesc: string;
  pushToTalkHold: string;
  pushToTalkListening: string;
  pushToTalkProcessing: string;
  pushToTalkResponding: string;
  pushToTalkReadyNotice: string;
  pushToTalkListeningNotice: string;
  pushToTalkProcessingNotice: string;
  voiceStatusMicUnavailable: string;
}

export const translations: Record<Locale, TranslationDictionary> = {
  ar: {
    widgetTitle: 'أدوات الوصول وسهولة الاستخدام',
    openOptions: 'فتح خيارات سهولة الاستخدام',
    closeOptions: 'إغلاق لوحة سهولة الاستخدام',
    resetAll: 'إعادة ضبط الإعدادات',
    resetAllConfirm: 'تمت استعادة الإعدادات الافتراضية بنجاح',

    assist: 'المساعدة',
    vision: 'الرؤية',
    reading: 'القراءة',
    tools: 'الأدوات',

    presets: 'الملفات المخصصة السريعة',
    presetBlind: 'إمكانية وصول لفاقدي البصر',
    presetLowVision: 'ضعف البصر وتباين عالٍ',
    presetDyslexia: 'عسر القراءة والتركيز',
    presetNone: 'الوضع الافتراضي (إيقاف)',
    presetBlindDesc: 'تنسيق قياسي مهيّأ لقارئات الشاشة',
    presetLowVisionDesc: 'تكبير نصوص وتباين ألوان مرتفع',
    presetDyslexiaDesc: 'مسطرة قراءة وتباعد مريح وتثبيت الحركة',
    presetNoneDesc: 'استعادة المظهر الافتراضي للموقع',
    cursorDesc: 'مؤشر فأرة كبير عالي الوضوح',
    highContrastDesc: 'عكس الألوان ورفع تباين العناصر',
    focusHighlightDesc: 'إطار واضح حول العنصر النشط',
    readableFontDesc: 'خط عربي ولاتيني مريح وواضح',
    highlightLinksDesc: 'تمييز الروابط والأزرار بوضوح',
    stopAnimationsDesc: 'إيقاف الحركة والوميض في الصفحة',

    textSize: 'حجم الخط',
    increaseTextSize: 'تكبير حجم الخط',
    decreaseTextSize: 'تصغير حجم الخط',
    lineSpacing: 'تباعد الأسطر',
    increaseLineSpacing: 'زيادة تباعد الأسطر',
    decreaseLineSpacing: 'تقليل تباعد الأسطر',
    highContrastMode: 'وضع التباين العالي',
    toggleHighContrast: 'تبديل وضع التباين العالي',
    focusHighlight: 'إبراز مؤشر التركيز',
    toggleFocusHighlight: 'تبديل إبراز مؤشر التركيز',
    readableFont: 'خط سهل القراءة',
    toggleReadableFont: 'تبديل خط سهل القراءة',
    highlightLinks: 'إبراز الروابط وعناصر التحكم',
    toggleHighlightLinks: 'تبديل إبراز الروابط وعناصر التحكم',
    stopAnimations: 'إيقاف الرسوم المتحركة',
    toggleStopAnimations: 'تبديل إيقاف الرسوم المتحركة',
    reduceMotion: 'تقليل الحركة',
    toggleReduceMotion: 'تبديل تقليل الحركة',
    bigCursor: 'مؤشر الفأرة الكبير',
    selectBigCursor: 'اختيار نمط المؤشر الكبير',
    bigDarkCursor: 'مؤشر كبير داكن',
    bigLightCursor: 'مؤشر كبير فاتح',
    off: 'إيقاف',

    readingMode: 'وضع القراءة المركزة',
    toggleReadingMode: 'تبديل وضع القراءة',
    readingGuide: 'مسطرة القراءة الأفقية',
    readingGuideDesc: 'مسطرة أفقية تتبع مؤشر الفأرة وتركيز القراءة',
    toggleReadingGuide: 'تبديل مسطرة القراءة',
    guideThickness: 'سماكة مسطرة القراءة',
    thin: 'رفيع',
    thick: 'عريض',
    readingMask: 'قناع حجب وتظليل القراءة',
    readingMaskDesc: 'تعتيم أجزاء الصفحة للتركيز على مقطع محدد',
    toggleReadingMask: 'تبديل قناع القراءة',
    maskWindowHeight: 'ارتفاع نافذة القراءة',
    small: 'صغير',
    medium: 'متوسط',
    large: 'كبير',
    hideImages: 'إخفاء الصور',
    hideImagesDesc: 'إخفاء الصور والعناصر المرئية لقراءة هادئة',
    toggleHideImages: 'تبديل إخفاء الصور',
    imageCaptions: 'عرض التسميات التوضيحية للصور',
    toggleImageCaptions: 'تبديل عرض التسميات التوضيحية',

    describeImage: 'وصف الصورة الحالية',
    describeFocusedElement: 'وصف العنصر المحدّد',
    whatCanIDoHere: 'ماذا يمكنني أن أفعل هنا؟',

    disclaimer: 'راوي إكس يوفر أدوات مساعدة للتصفح والقراءة، ولا يغني عن الامتثال لمعايير WCAG 2.1 AA.',
    statusReady: 'جاهز ونشط',
    statusOffline: 'الوضع المحلي المستقل',
    statusStale: 'تنبيه: تغير محتوى الصفحة منذ آخر مسح',
    statusRemediated: 'تمت معالجة العناصر بدقة عالية',
    poweredBy: 'منصة راوي إكس الرقمية',

    pageInsights: 'معلومات الصفحة وخريطة الوصول',
    mapStatusReady: 'خريطة الوصول مفعلة',
    mapStatusNotScanned: 'الصفحة غير ممسوحة بعد',
    mapStatusEntityNotFound: 'الجهة غير مسجلة في النظام',
    mapStatusDomainUnauthorized: 'النطاق غير مصرح به للجهة',
    mapStatusMapUnavailable: 'خريطة الوصول غير متوفرة بعد',
    mapStatusLoading: 'جاري تحميل خريطة الوصول...',
    mapStatusOffline: 'الخدمة غير متوفرة حالياً',
    mapStatusMismatch: 'بيانات الخريطة غير مطابقة',
    enableRemediation: 'تفعيل معالجة الوصول التلقائية',
    remediationDesc: 'إضافة نصوص بديلة للصور وتسميات وصول لعناصر التحكم المفقودة استناداً إلى خريطة الوصول',
    landmarksCount: 'المعالم الهيكلية المتوفرة',
    pageSummary: 'ملخص الصفحة',
    enhancementsAvailable: 'تحسينات وصول متاحة',
    remediationActiveBadge: 'تم تطبيق التحسينات',
    remediatedImages: 'صور',
    remediatedControls: 'عناصر تحكم',
    errorOccurred: 'حدث خطأ في تحميل البيانات',

    refresh: 'تحديث',
    refreshStatus: 'تحديث خريطة الصفحة',
    refreshing: 'جاري التحديث...',
    mapStatusOutdated: 'البيانات قديمة (تغير المحتوى)',
    mapStatusInvalid: 'حزمة البيانات غير صالحة',
    mapStatusUnknown: 'بصمة غير مؤكدة',
    remediationBestEffortHint: 'وضع أفضل جهد: يتم تطبيق التحسينات الآمنة فقط على العناصر المطابقة بدقة.',
    remediationOutdatedHint: 'تم تعطيل الإصلاح التلقائي لأن محتوى الصفحة تغير منذ آخر فحص.',
    landmarksNavTitle: 'التنقل السريع بين معالم الصفحة',
    jumpToLandmark: 'الانتقال إلى',
    landmarkNavigated: 'تم الانتقال إلى المعلم',
    landmarkNotFound: 'تعذر العثور على المعلم في الصفحة',
    landmarkRoleMain: 'المحتوى الرئيسي',
    landmarkRoleNav: 'شريط التنقل',
    landmarkRoleHeader: 'الترويسة الرئيسية',
    landmarkRoleFooter: 'تذييل الصفحة',
    landmarkRoleAside: 'محتوى جانبي',
    landmarkRoleSearch: 'البحث',
    landmarkRoleForm: 'النموذج',
    formGuidanceTitle: 'إرشادات النماذج',
    formStepsCount: 'خطوات النموذج',
    requiredFieldsCount: 'حقول مطلوبة',

    // Mission 05: Guided Form Assistant (Arabic)
    formAssistantTitle: 'المساعد الذكي لتعبئة النموذج',
    formAssistantDesc: 'إرشاد خطوة بخطوة بالصوت ودعم الإملاء الصوتي لتعبئة الحقول بسهولة',
    startFormAssistant: 'بدء المساعد الذكي',
    formAssistantNoForms: 'لم يتم العثور على حقول نماذج نشطة في هذه الصفحة',
    formStepOf: 'الحقل {current} من {total}',
    formRequiredBadge: 'إلزامي',
    formOptionalBadge: 'اختياري',
    speakQuestion: 'استمع للسؤال',
    repeatQuestion: 'أعد قراءة السؤال',
    micStart: 'إملاء صوتي',
    micListening: 'جارٍ الاستماع...',
    micStop: 'إيقاف الاستماع',
    micUnsupported: 'الإدخال الصوتي غير مدعوم في هذا المتصفح. يُرجى استخدام لوحة المفاتيح.',
    nextField: 'الحقل التالي',
    prevField: 'السابق',
    skipField: 'تخطي',
    reviewTitle: 'مراجعة إجابات النموذج',
    reviewDesc: 'يرجى مراجعة إجاباتك قبل تعبئة النموذج. تم حجب الحقول الحساسة لضمان الخصوصية.',
    applyToForm: 'تعبئة النموذج',
    formAppliedSuccess: 'تمت تعبئة حقول النموذج بنجاح. يرجى مراجعة النموذج وإرساله يدوياً.',
    closeAssistant: 'إغلاق المساعد',
    cancel: 'إلغاء',
    sensitiveValueMasked: 'بيانات حساسة محجوبة',
    readSensitiveConsent: 'السماح بالقراءة الصوتية للحقول الحساسة',
    unnamedFieldFallback: 'حقل غير مسمى',
    fieldValidationError: 'يرجى إدخال إجابة صالحة للمتابعة',
    emailInvalidError: 'يرجى إدخال عنوان بريد إلكتروني صالح',
    requiredFieldError: 'هذا الحقل إلزامي، يرجى تقديم إجابة',
    micPermissionDenied: 'تم رفض إذن الوصول إلى الميكروفون. يرجى تفعيل إذن الميكروفون في إعدادات المتصفح لاستخدام الإدخال الصوتي.',
    micNetworkError: 'حدث خطأ في شبكة أو خدمة التعرف على الصوت أثناء الإدخال.',
    micNoSpeechDetected: 'لم يتم رصد أي كلام. يرجى المحاولة والتحدث مرة أخرى.',
    micPasswordDisabled: 'تم تعطيل الإدخال الصوتي لحقول كلمات المرور لحماية خصوصيتك وأمانك.',

    // Mission 05.2 & Mission 04.2-B: Accessible Launchers & Shortcuts (Arabic)
    launcherOpen: 'راوي إكس. فتح أدوات إمكانية الوصول.',
    launcherClose: 'راوي إكس. إغلاق أدوات إمكانية الوصول.',
    launcherDesc: 'اضغط Enter أو المسافة لفتح لوحة الأدوات، أو استخدم Ctrl + F9 لتفعيل القارئ السريع.',
    startVoiceAssistant: 'بدء المساعد الصوتي لراوي',
    voiceAssistantTitle: 'مساعد راوي الصوتي',
    voiceAssistantWelcome: 'مرحباً! أنا راوي، مساعدك لإمكانية الوصول. كيف يمكنني مساعدتك اليوم؟',
    voiceStatusSpeaking: 'يتحدث',
    voiceStatusListening: 'يستمع...',
    voiceStatusProcessing: 'معالجة...',
    voiceStatusWaiting: 'في الانتظار',
    voiceStatusPaused: 'متوقف مؤقتاً',
    voiceStatusUnavailable: 'الخدمة الصوتية غير متاحة',
    voiceStatusReady: 'جاهز للاستماع',
    voiceStatusRequesting: 'طلب إذن الميكروفون...',
    voiceStatusSoundDetected: 'تم رصد صوت...',
    voiceStatusSpeechDetected: 'تم رصد كلام...',
    voiceStatusRecognizing: 'جارٍ التعرف على الأمر...',
    voiceStatusMatch: 'تم التعرف على الأمر',
    voiceStatusCompleted: 'تم التنفيذ بنجاح',
    voiceStatusNoSpeech: 'لم يتم رصد كلام',
    voiceStatusError: 'خطأ في التعرف الصوتي',
    voiceTranscriptTitle: 'الكلام الملتقط:',
    voiceResponseTitle: 'رد راوي:',
    voiceHeardPrefix: 'أنت قلت:',
    voiceInterimPrefix: 'جارٍ الاستماع:',
    micLevelLabel: 'مستوى صوت الميكروفون',
    voiceStatusInitializing: 'تهيئة الميكروفون...',
    voiceStatusReadingPage: 'قراءة الصفحة (الميكروفون نشط)',
    pauseMicrophone: 'إيقاف الميكروفون مؤقتاً',
    resumeMicrophone: 'استئناف الاستماع',
    micPausedNotice: 'الميكروفون متوقف مؤقتاً لحماية خصوصيتك. اضغط استئناف الاستماع للتحدث.',
    voiceCmdContinueReadingSuccess: 'استئناف قراءة الصفحة.',
    voiceCmdRepeatSuccess: 'إعادة آخر رد:',
    voiceCmdHeadingsList: 'عناوين هذه الصفحة هي:',
    voiceCmdLinksCount: 'روابط الصفحة:',
    voiceCmdAvailableOptions: 'الأوامر المتاحة: اقرأ الصفحة، أوقف القراءة، أكمل القراءة، اقرأ العناوين، العنوان التالي/السابق، اقرأ الروابط، الرابط التالي، كرر الكلام، كبر الخط، صغر الخط، افتح مساعد النماذج، أغلق راوي.',
    voiceCmdNextHeading: 'الانتقال للعنوان التالي:',
    voiceCmdPrevHeading: 'الانتقال للعنوان السابق:',
    voiceCmdNoMoreHeadings: 'لا توجد عناوين أخرى في هذه الصفحة.',
    voiceCmdNextLink: 'الانتقال للرابط التالي:',
    voiceCmdNoMoreLinks: 'لا توجد روابط أخرى في هذه الصفحة.',
    startListening: 'بدء الاستماع',
    stopListening: 'إيقاف الاستماع',
    exitVoiceAssistant: 'الخروج من المساعد الصوتي',
    voicePrivacyNotice: 'قد يستخدم متصفحك خدمة خارجية للتعرف على الصوت لمعالجة صوت الميكروفون. يرجى مراجعة إعدادات خصوصية متصفحك قبل استخدام الإدخال الصوتي.',
    voicePrivacyOnDevice: 'تتم معالجة صوت الميكروفون محلياً على جهازك.',
    voicePrivacyBrowserManaged: 'قد يستخدم متصفحك خدمة خارجية للتعرف على الصوت لمعالجة صوت الميكروفون. يرجى مراجعة إعدادات خصوصية متصفحك قبل استخدام الإدخال الصوتي.',
    voicePrivacyUnavailable: 'خدمة التعرف على الصوت غير متاحة. يمكنك متابعة الاستخدام عبر لوحة المفاتيح أو قارئ الشاشة.',
    ttsPrivacyNotice: 'تتم قراءة النصوص صوتياً عبر نظام الصوت في جهازك، دون الوصول إلى الميكروفون أو نقل أي صوت.',
    sensitiveVoiceDisabledNotice: 'تم تعطيل الإدخال الصوتي لهذا الحقل الحساس لحماية خصوصيتك. يرجى استخدام لوحة المفاتيح.',
    voicePermissionPrompt: 'يلزم السماح بالوصول إلى الميكروفون لاستقبال أوامرك الصوتية.',
    voiceCommandNotRecognized: 'عذراً، لم أتعرف على هذا الأمر. يمكنك قول "اقرأ هذه الصفحة"، أو "كبر الخط"، أو "افتح مساعد النماذج"، أو "توقف عن الاستماع".',
    voiceCommandsList: 'الأوامر المتاحة: اقرأ الصفحة، توقف عن القراءة، كبر/صغر الخط، افتح أدوات القراءة، افتح مساعد النماذج، السؤال التالي/السابق، أعد قراءة السؤال، إلغاء، إغلاق راوي.',
    voiceCmdReadPageSuccess: 'جارٍ قراءة محتوى الصفحة.',
    voiceCmdStopReadingSuccess: 'تم إيقاف القراءة.',
    voiceCmdIncreaseTextSuccess: 'تم تكبير حجم الخط.',
    voiceCmdDecreaseTextSuccess: 'تم تصغير حجم الخط.',
    voiceCmdFormAssistantOpened: 'تم فتح مساعد النماذج.',
    quickVoiceActivation: 'الوصول الصوتي السريع (Ctrl + F10)',
    quickVoiceActivationDesc: 'فتح المساعد الصوتي فوراً عبر اختصار لوحة المفاتيح على أجهزة الحاسوب',
    quickVoiceAutoListen: 'بدء الاستماع تلقائياً بعد الفتح',
    quickVoiceAutoListenDesc: 'يبدأ الميكروفون بالاستماع لأوامرك الصوتية تلقائياً بعد انتهاء رسالة الترحيب',
    quickVoiceShortcutBadge: 'اختصار لوحة المفاتيح: Ctrl + F10',
    quickVoiceActivatedAnnouncement: 'تم تفعيل مساعد راوي الصوتي عبر اختصار لوحة المفاتيح',
    quickVoiceWaitingNotice: 'المساعد الصوتي جاهز. اضغط بدء الاستماع أو مفتاح المسافة للتحدث.',
    quickVoiceConsentNotice: 'سيبدأ الميكروفون بالاستماع بعد رسالة الترحيب فقط عند تفعيل هذا الخيار. تتم معالجة الصوت عبر المتصفح دون تسجيل أو تخزين خارجي.',
    enableQuickVoice: 'تفعيل اختصار لوحة المفاتيح (Ctrl + F10)',
    quickVoiceBadge: 'اختصار سطح المكتب (Ctrl + F10)',

    // Phase 2A: Standalone Reading Tools & Headings Navigator
    readAloud: 'القراءة الصوتية التلقائية',
    readAloudDesc: 'قراءة محتوى الصفحة أو النص المحدد صوتياً عبر المتصفح',
    readPage: 'قراءة الصفحة',
    readSelection: 'قراءة النص المحدد',
    play: 'تشغيل',
    pause: 'إيقاف مؤقت',
    resume: 'استئناف',
    stop: 'إيقاف',
    speechRate: 'سرعة القراءة',
    speechVoice: 'صوت القارئ',
    defaultVoice: 'الصوت الافتراضي',
    speechPlaying: 'جاري القراءة الآن...',
    speechPaused: 'تم الإيقاف المؤقت للقراءة',
    speechStopped: 'تم إيقاف القراءة',
    speechUnsupported: 'ميزة القراءة الصوتية غير مدعومة في هذا المتصفح',
    speechNoArabicVoice: 'لا يتوفر صوت عربي محلي على هذا الجهاز',
    speechNoArabicVoiceDesc: 'يرجى تثبيت حزمة صوتية عربية في نظام التشغيل أو تفعيل القراءة السحابية.',
    cloudTtsConsentLabel: 'الموافقة على القراءة الصوتية السحابية',
    cloudTtsConsentDesc: 'إرسال نصوص الصفحة غير الحساسة لإنتاج نطق عربي فائق الجودة.',
    noReadableContent: 'لم يتم العثور على محتوى نصي للقراءة في هذه الصفحة',
    readingSourceSelection: 'قراءة النص المحدد',
    readingSourcePage: 'قراءة الصفحة',
    headingsNavTitle: 'مستكشف عناوين الصفحة',
    headingsCount: 'عناوين متوفرة',
    noHeadingsFound: 'لم يتم العثور على عناوين في هذه الصفحة',
    jumpToHeading: 'الانتقال إلى العنوان',
    headingNavigated: 'تم الانتقال إلى العنوان',
    refreshHeadings: 'تحديث العناوين',
    toolsDescription: 'أدوات مساعدة مستقلة للقراءة والتصفح والتنقل',

    // Mission 03: Unified Semantic Reader & Navigation
    readerModeTitle: 'نمط القارئ المساعد',
    readerModeDesc: 'اختر نمط القراءة المناسب لاحتياجاتك للتنقل وسماع محتوى الصفحة',
    modeOff: 'إيقاف',
    modeReader: 'القارئ المساعد',
    modeCompanion: 'قارئ الشاشة المصاحب',
    readMainContent: 'قراءة المحتوى الرئيسي',
    readHeadings: 'قراءة العناوين',
    readLinks: 'قراءة الروابط',
    readTables: 'قراءة الجداول',
    pageOverview: 'ملخص الصفحة',
    nextSegment: 'العنصر التالي',
    prevSegment: 'العنصر السابق',
    repeatSpeech: 'إعادة',

    // Phase 2C: Standalone Magnified Reading Strip
    magnifierStrip: 'شريط القراءة المكبّر',
    toggleMagnifierStrip: 'تبديل شريط القراءة المكبّر',
    magnifierScale: 'مستوى التكبير',
    magnifierFallback: 'مرّر المؤشر أو حدّد نصاً أو تنقل باللوحة لعرض المحتوى مكبّراً',
    closeReadingStrip: 'إغلاق شريط التكبير',
    magnifierZoom150: '150%',
    magnifierZoom200: '200%',
    magnifierZoom250: '250%',
    magnifierZoom300: '300%',
    protectedContentHidden: 'محتوى محمي لا يمكن عرضه',
    dockTop: 'تثبيت في الأعلى',
    dockBottom: 'تثبيت في الأسفل',
    toggleDockPosition: 'تبديل موضع الشريط (أعلى / أسفل)',

    // Mission 04.2-C: Self-Voicing & Onboarding
    selfVoicingTitle: 'الواجهة الصوتية الذاتية',
    selfVoicingDesc: 'نطق أسماء وأدوار وحالات أزرار وعناصر التحكم في راوي تلقائياً عند التركيز عليها',
    toggleSelfVoicing: 'تبديل الواجهة الصوتية الذاتية',
    onboardingCardTitle: 'الجولة الإرشادية التعريفية',
    onboardingCardDesc: 'تعرف على إمكانيات راوي إكس وطرق التنقل ولوحة المفاتيح واختيار نمط القراءة المناسب لك',
    startOnboardingBtn: 'بدء الجولة التعريفية',

    // Mission 05.6: Independent Spoken Feedback
    spokenFeedbackTitle: 'التعليق الصوتي',
    spokenFeedbackDesc: 'تشغيل أو إيقاف قراءة راوي الصوتية للنصوص والردود والتنبيهات',
    spokenFeedbackEnable: 'تشغيل التعليق الصوتي',
    spokenFeedbackDisable: 'كتم التعليق الصوتي',
    toggleSpokenFeedback: 'تبديل التعليق الصوتي',

    // Mission 05.7: Reading Focus & Visual Reading Guidance
    readingFocusTitle: 'مؤشر موضع القراءة',
    readingFocusDesc: 'إظهار إطار مرئي مميز على العنصر أو الفقرة التي يقرؤها راوي حالياً',
    readingFocusEnable: 'تفعيل مؤشر موضع القراءة',
    readingFocusDisable: 'إيقاف مؤشر موضع القراءة',
    readingAutoScrollTitle: 'التمرير التلقائي مع القراءة',
    readingAutoScrollDesc: 'تمرير الصفحة تلقائياً بلطف لإبقاء العنصر المقروء في مجال الرؤية',
    readingFocusHighContrastTitle: 'التمييز عالي التباين',
    readingFocusHighContrastDesc: 'استخدام إطار عالي التباين ومزدوج لملاءمة كافة الخلفيات',

    // Mission 05.8: Accessible Dropdowns & Interactive Option Navigation
    comboboxRole: 'قائمة منسدلة',
    listboxRole: 'قائمة خيارات',
    dropdownExplorePrompt: 'استخدم مفاتيح الأسهم لاستكشاف الخيارات.',
    dropdownCurrentlySelected: 'الخيار الحالي: {option}.',
    dropdownOptionPosition: 'الخيار {index} من {total}: {text}.',
    dropdownOptionDisabled: 'معطل.',
    dropdownOptgroupPrefix: 'مجموعة {group}، ',
    dropdownSelectedConfirmation: 'تم اختيار: {text}.',
    suggestionsAvailable: '{count} اقتراحات متاحة.',
    noSuggestions: 'لا توجد اقتراحات.',

    // Mission 05.5: Semantic Page Browsing & Push-to-Talk Voice Assistant
    startReadingPage: 'ابدأ قراءة الصفحة',
    pauseReading: 'إيقاف مؤقت',
    resumeReading: 'استئناف',
    stopReading: 'إيقاف القراءة',
    readingControlsDesc: 'استكشف العناوين والبطاقات والأوصاف والفقرات باستخدام مفاتيح الأسهم',
    pushToTalkHold: 'اضغط باستمرار للتحدث',
    pushToTalkListening: 'أنا أستمع. اترك الزر عند الانتهاء',
    pushToTalkProcessing: 'وصلني طلبك، جارٍ المعالجة',
    pushToTalkResponding: 'جارٍ الرد...',
    pushToTalkReadyNotice: 'راوي جاهز للاستماع. اضغط باستمرار وتحدث.',
    pushToTalkListeningNotice: 'أنا أستمع. اترك الزر عند الانتهاء.',
    pushToTalkProcessingNotice: 'وصلني طلبك، جارٍ المعالجة.',
    voiceStatusMicUnavailable: 'الميكروفون غير متاح',
  },
  en: {
    widgetTitle: 'Accessibility & Usability Options',
    openOptions: 'Open accessibility options',
    closeOptions: 'Close accessibility panel',
    resetAll: 'Reset all settings',
    resetAllConfirm: 'Settings restored to default successfully',

    assist: 'Assist',
    vision: 'Vision',
    reading: 'Reading',
    tools: 'Tools',

    presets: 'Quick Accessibility Profiles',
    presetBlind: 'Blind Access Profile',
    presetLowVision: 'Low Vision & Contrast',
    presetDyslexia: 'Dyslexia & Focus',
    presetNone: 'Default (Off)',
    presetBlindDesc: 'Standard layout optimized for native screen readers',
    presetLowVisionDesc: 'Enhanced text scale & high contrast',
    presetDyslexiaDesc: 'Reading guide ruler & calm line spacing',
    presetNoneDesc: 'Restore default original view',
    cursorDesc: 'High-visibility mouse pointer options',
    highContrastDesc: 'Invert colors and maximize contrast',
    focusHighlightDesc: 'Bold outline around active elements',
    readableFontDesc: 'Clear typography for comfortable reading',
    highlightLinksDesc: 'Distinct underline on all hyperlinks',
    stopAnimationsDesc: 'Pause blinking, video and moving elements',

    textSize: 'Text Size',
    increaseTextSize: 'Increase text size',
    decreaseTextSize: 'Decrease text size',
    lineSpacing: 'Line Spacing',
    increaseLineSpacing: 'Increase line spacing',
    decreaseLineSpacing: 'Decrease line spacing',
    highContrastMode: 'High Contrast Mode',
    toggleHighContrast: 'Toggle high contrast mode',
    focusHighlight: 'Focus Highlight',
    toggleFocusHighlight: 'Toggle focus highlight ring',
    readableFont: 'Readable Font',
    toggleReadableFont: 'Toggle readable font override',
    highlightLinks: 'Highlight Links & Controls',
    toggleHighlightLinks: 'Toggle interactive elements and links highlighting',
    stopAnimations: 'Stop Animations',
    toggleStopAnimations: 'Toggle stop animations',
    reduceMotion: 'Reduce Motion',
    toggleReduceMotion: 'Toggle reduce motion',
    bigCursor: 'Large Cursor',
    selectBigCursor: 'Select large cursor mode',
    bigDarkCursor: 'Large Dark Cursor',
    bigLightCursor: 'Large Light Cursor',
    off: 'Off',

    readingMode: 'Reading Mode',
    toggleReadingMode: 'Toggle reading mode',
    readingGuide: 'Reading Guide Ruler',
    readingGuideDesc: 'Horizontal guide line following cursor and focus',
    toggleReadingGuide: 'Toggle reading guide ruler',
    guideThickness: 'Guide Line Thickness',
    thin: 'Thin',
    thick: 'Thick',
    readingMask: 'Reading Focus Mask',
    readingMaskDesc: 'Dim surrounding page content to isolate focus',
    toggleReadingMask: 'Toggle reading mask',
    maskWindowHeight: 'Mask Window Height',
    small: 'Small',
    medium: 'Medium',
    large: 'Large',
    hideImages: 'Hide Images',
    hideImagesDesc: 'Hide decorative and content images for clean reading',
    toggleHideImages: 'Toggle hide images',
    imageCaptions: 'Show Image Captions',
    toggleImageCaptions: 'Toggle show image captions',

    describeImage: 'Describe current image',
    describeFocusedElement: 'Describe focused element',
    whatCanIDoHere: 'What can I do here?',

    disclaimer: 'Raawi X provides assistive navigation aids and does not substitute for native WCAG 2.1 AA compliance.',
    statusReady: 'Active & Ready',
    statusOffline: 'Standalone / Offline Mode',
    statusStale: 'Notice: Page content changed since last scan',
    statusRemediated: 'High-confidence remediations applied',
    poweredBy: 'Raawi X Platform',

    pageInsights: 'Page Insights & Assistive Map',
    mapStatusReady: 'Assistive Map Active',
    mapStatusNotScanned: 'Page not scanned yet',
    mapStatusEntityNotFound: 'Entity not recognized',
    mapStatusDomainUnauthorized: 'Domain unauthorized',
    mapStatusMapUnavailable: 'AssistiveMap unavailable',
    mapStatusLoading: 'Loading assistive map...',
    mapStatusOffline: 'Service temporarily unavailable',
    mapStatusMismatch: 'Map data mismatched or stale',
    enableRemediation: 'Enable DOM Auto-Remediation',
    remediationDesc: 'Safely add missing image alt descriptions and accessible control labels based on verified scanner map',
    landmarksCount: 'Available Landmarks',
    pageSummary: 'Page Summary',
    enhancementsAvailable: 'Accessibility Enhancements Available',
    remediationActiveBadge: 'Enhancements Applied',
    remediatedImages: 'images',
    remediatedControls: 'controls',
    errorOccurred: 'An error occurred loading map',

    refresh: 'Refresh',
    refreshStatus: 'Refresh page assistive map',
    refreshing: 'Refreshing...',
    mapStatusOutdated: 'Outdated (Page Content Changed)',
    mapStatusInvalid: 'Invalid Map Package',
    mapStatusUnknown: 'Unknown / Unverified',
    remediationBestEffortHint: 'Best-effort mode: safe enhancements apply only to exact unique DOM matches.',
    remediationOutdatedHint: 'Auto-remediation is disabled because page content changed since the last scan.',
    landmarksNavTitle: 'Landmark Quick Navigation',
    jumpToLandmark: 'Jump to',
    landmarkNavigated: 'Navigated to landmark',
    landmarkNotFound: 'Landmark target not found on page',
    landmarkRoleMain: 'Main Content',
    landmarkRoleNav: 'Navigation',
    landmarkRoleHeader: 'Header / Banner',
    landmarkRoleFooter: 'Footer / Content Info',
    landmarkRoleAside: 'Aside / Complementary',
    landmarkRoleSearch: 'Search',
    landmarkRoleForm: 'Form',
    formGuidanceTitle: 'Form Guidance',
    formStepsCount: 'Form Steps',
    requiredFieldsCount: 'Required Fields',

    // Mission 05: Guided Form Assistant (English)
    formAssistantTitle: 'Guided Form Assistant',
    formAssistantDesc: 'Step-by-step guidance with voice prompts and speech input to fill forms easily',
    startFormAssistant: 'Start Form Assistant',
    formAssistantNoForms: 'No active form fields detected on this page',
    formStepOf: 'Field {current} of {total}',
    formRequiredBadge: 'Required',
    formOptionalBadge: 'Optional',
    speakQuestion: 'Listen to Question',
    repeatQuestion: 'Repeat Question',
    micStart: 'Voice Input',
    micListening: 'Listening...',
    micStop: 'Stop Listening',
    micUnsupported: 'Speech recognition is not supported in this browser. Please type your response.',
    nextField: 'Next Field',
    prevField: 'Previous',
    skipField: 'Skip',
    reviewTitle: 'Review Form Answers',
    reviewDesc: 'Please review your answers before filling the form. Sensitive values are masked for privacy.',
    applyToForm: 'Fill Form',
    formAppliedSuccess: 'Form fields filled successfully. Please review and submit manually.',
    closeAssistant: 'Close Assistant',
    cancel: 'Cancel',
    sensitiveValueMasked: 'Sensitive value masked',
    readSensitiveConsent: 'Allow spoken read-back of sensitive information',
    unnamedFieldFallback: 'Unnamed field',
    fieldValidationError: 'Please provide a valid answer to proceed',
    emailInvalidError: 'Please enter a valid email address',
    requiredFieldError: 'This field is required, please provide an answer',
    micPermissionDenied: 'Microphone permission was denied. Please allow microphone access in your browser settings to use voice input.',
    micNetworkError: 'Network or speech service error occurred during voice input.',
    micNoSpeechDetected: 'No speech was detected. Please try speaking again.',
    micPasswordDisabled: 'Voice input is disabled for password fields to protect your security.',

    // Mission 05.2 & Mission 04.2-B: Accessible Launchers & Shortcuts (English)
    launcherOpen: 'Raawi X. Open accessibility tools.',
    launcherClose: 'Raawi X. Close accessibility tools.',
    launcherDesc: 'Press Enter or Space to open accessibility tools, or use Ctrl + F9 for quick Reader activation.',
    startVoiceAssistant: 'Start Raawi Voice Assistance',
    voiceAssistantTitle: 'Raawi Voice Assistant',
    voiceAssistantWelcome: "Hello! I'm Raawi, your accessibility assistant. What would you like me to help you with today?",
    voiceStatusSpeaking: 'Speaking',
    voiceStatusListening: 'Listening...',
    voiceStatusProcessing: 'Processing...',
    voiceStatusWaiting: 'Waiting',
    voiceStatusPaused: 'Paused',
    voiceStatusUnavailable: 'Speech Services Unavailable',
    voiceStatusReady: 'Ready to Listen',
    voiceStatusRequesting: 'Requesting Microphone...',
    voiceStatusSoundDetected: 'Sound Detected...',
    voiceStatusSpeechDetected: 'Speech Detected...',
    voiceStatusRecognizing: 'Recognizing Command...',
    voiceStatusMatch: 'Command Recognized',
    voiceStatusCompleted: 'Action Completed',
    voiceStatusNoSpeech: 'No Speech Detected',
    voiceStatusError: 'Voice Recognition Error',
    voiceTranscriptTitle: 'Captured Speech:',
    voiceResponseTitle: 'Raawi Response:',
    voiceHeardPrefix: 'You said:',
    voiceInterimPrefix: 'Listening:',
    micLevelLabel: 'Microphone Input Level',
    voiceStatusInitializing: 'Initializing Microphone...',
    voiceStatusReadingPage: 'Reading Page (Listening...)',
    pauseMicrophone: 'Pause Microphone',
    resumeMicrophone: 'Resume Listening',
    micPausedNotice: 'Microphone is paused. Click Resume Listening or press Space to speak.',
    voiceCmdContinueReadingSuccess: 'Resuming page reading.',
    voiceCmdRepeatSuccess: 'Repeating last response:',
    voiceCmdHeadingsList: 'Page headings are:',
    voiceCmdLinksCount: 'Page links:',
    voiceCmdAvailableOptions: 'Available commands: Read page, Stop reading, Continue reading, Read headings, Next/Previous heading, Read links, Next link, Repeat that, Increase text, Decrease text, Open form assistant, Close Raawi.',
    voiceCmdNextHeading: 'Navigated to next heading:',
    voiceCmdPrevHeading: 'Navigated to previous heading:',
    voiceCmdNoMoreHeadings: 'No more headings found on this page.',
    voiceCmdNextLink: 'Navigated to next link:',
    voiceCmdNoMoreLinks: 'No more links found on this page.',
    startListening: 'Start Listening',
    stopListening: 'Stop Listening',
    exitVoiceAssistant: 'Exit Voice Assistant',
    voicePrivacyNotice: "Your browser may use an external speech recognition service to process microphone audio. Check your browser's privacy settings before using voice input.",
    voicePrivacyOnDevice: 'The microphone audio is processed on your device.',
    voicePrivacyBrowserManaged: "Your browser may use an external speech recognition service to process microphone audio. Check your browser's privacy settings before using voice input.",
    voicePrivacyUnavailable: 'Voice recognition is unavailable. You can continue using your keyboard or screen reader.',
    ttsPrivacyNotice: "Text reading outputs audio using your device's synthesized voice. No microphone audio is accessed or transmitted.",
    sensitiveVoiceDisabledNotice: 'Voice input is disabled for this sensitive field to protect your privacy. Please use the keyboard.',
    voicePermissionPrompt: 'Microphone access is required to receive your voice commands.',
    voiceCommandNotRecognized: 'Sorry, I did not recognize that command. You can say "Read this page", "Increase text size", "Open form assistant", or "Stop listening".',
    voiceCommandsList: 'Available commands: Read page, Stop reading, Increase/Decrease text size, Open reading tools, Open form assistant, Next/Previous question, Repeat question, Cancel, Close Raawi.',
    voiceCmdReadPageSuccess: 'Reading page content.',
    voiceCmdStopReadingSuccess: 'Reading stopped.',
    voiceCmdIncreaseTextSuccess: 'Text size increased.',
    voiceCmdDecreaseTextSuccess: 'Text size decreased.',
    voiceCmdFormAssistantOpened: 'Guided Form Assistant opened.',
    quickVoiceActivation: 'Quick Voice Activation (Ctrl + F10)',
    quickVoiceActivationDesc: 'Open voice assistant instantly using the keyboard shortcut on desktop laptops',
    quickVoiceAutoListen: 'Start listening automatically after opening',
    quickVoiceAutoListenDesc: 'Microphone starts listening for your voice commands after the welcome message finishes',
    quickVoiceShortcutBadge: 'Shortcut: Ctrl + F10',
    quickVoiceActivatedAnnouncement: 'Raawi Voice Assistant activated via keyboard shortcut',
    quickVoiceWaitingNotice: 'Voice assistant is ready. Press Start Listening or press Space to speak a command.',
    quickVoiceConsentNotice: 'Microphone will activate after the welcome message only when enabled. Audio is processed via browser speech services without external recording or persistence.',
    enableQuickVoice: 'Enable Desktop Shortcut (Ctrl + F10)',
    quickVoiceBadge: 'Desktop shortcut (Ctrl + F10)',

    // Phase 2A: Standalone Reading Tools & Headings Navigator
    readAloud: 'Text-to-Speech Read Aloud',
    readAloudDesc: 'Read page content or selected text using browser speech synthesis',
    readPage: 'Read Page',
    readSelection: 'Read Selected Text',
    play: 'Play',
    pause: 'Pause',
    resume: 'Resume',
    stop: 'Stop',
    speechRate: 'Speed',
    speechVoice: 'Voice',
    defaultVoice: 'Default Voice',
    speechPlaying: 'Reading in progress...',
    speechPaused: 'Reading paused',
    speechStopped: 'Reading stopped',
    speechUnsupported: 'Speech synthesis is not supported in this browser',
    speechNoArabicVoice: 'No local Arabic voice is installed on this device',
    speechNoArabicVoiceDesc: 'Please install an Arabic voice pack in your operating system or enable cloud speech.',
    cloudTtsConsentLabel: 'Consent to Cloud Text-to-Speech',
    cloudTtsConsentDesc: 'Send non-sensitive page text to generate high-fidelity Arabic speech.',
    noReadableContent: 'No readable text content found on this page',
    readingSourceSelection: 'Reading Selected Text',
    readingSourcePage: 'Reading Page Content',
    headingsNavTitle: 'Page Headings Navigator',
    headingsCount: 'Headings Found',
    noHeadingsFound: 'No headings found on this page',
    jumpToHeading: 'Jump to heading',
    headingNavigated: 'Navigated to heading',
    refreshHeadings: 'Refresh headings',
    toolsDescription: 'Standalone assistive reading, speech and outline tools',

    // Mission 03: Unified Semantic Reader & Navigation
    readerModeTitle: 'Semantic Reader Mode',
    readerModeDesc: 'Choose reading assistance mode for spoken keyboard navigation and page exploration',
    modeOff: 'Off',
    modeReader: 'Reader Mode',
    modeCompanion: 'Companion Mode',
    readMainContent: 'Read Main Content',
    readHeadings: 'Read Headings',
    readLinks: 'Read Links',
    readTables: 'Read Tables',
    pageOverview: 'Page Overview',
    nextSegment: 'Next Segment',
    prevSegment: 'Previous Segment',
    repeatSpeech: 'Repeat',

    // Phase 2C: Standalone Magnified Reading Strip
    magnifierStrip: 'Magnified Reading Strip',
    toggleMagnifierStrip: 'Toggle magnified reading strip',
    magnifierScale: 'Magnification Level',
    magnifierFallback: 'Hover, focus, or select text on the page to view magnified content',
    closeReadingStrip: 'Close reading strip',
    magnifierZoom150: '150%',
    magnifierZoom200: '200%',
    magnifierZoom250: '250%',
    magnifierZoom300: '300%',
    protectedContentHidden: 'Protected content hidden',
    dockTop: 'Dock to top',
    dockBottom: 'Dock to bottom',
    toggleDockPosition: 'Toggle strip dock position (top / bottom)',

    // Mission 04.2-C: Self-Voicing & Onboarding
    selfVoicingTitle: 'Self-Voicing Interface',
    selfVoicingDesc: 'Automatically speak the name, role, and state of Raawi controls upon focus',
    toggleSelfVoicing: 'Toggle Self-Voicing Interface',
    onboardingCardTitle: 'Guided Onboarding Tour',
    onboardingCardDesc: 'Learn Raawi X features, keyboard navigation, voice controls, and choose your reading mode',
    startOnboardingBtn: 'Start Onboarding Tour',

    // Mission 05.6: Independent Spoken Feedback
    spokenFeedbackTitle: 'Spoken Feedback',
    spokenFeedbackDesc: 'Enable or disable Raawi text-to-speech output for reading, responses, and announcements',
    spokenFeedbackEnable: 'Enable Spoken Feedback',
    spokenFeedbackDisable: 'Mute Spoken Feedback',
    toggleSpokenFeedback: 'Toggle Spoken Feedback',

    // Mission 05.7: Reading Focus & Visual Reading Guidance
    readingFocusTitle: 'Reading Focus',
    readingFocusDesc: 'Display a visible highlight around the element or section currently being read by Raawi',
    readingFocusEnable: 'Enable Reading Focus',
    readingFocusDisable: 'Disable Reading Focus',
    readingAutoScrollTitle: 'Automatically follow reading',
    readingAutoScrollDesc: 'Gently scroll the page automatically to keep the active reading element visible',
    readingFocusHighContrastTitle: 'High-contrast highlight',
    readingFocusHighContrastDesc: 'Use high-contrast dual-color borders for maximum visibility across all backgrounds',

    // Mission 05.8: Accessible Dropdowns & Interactive Option Navigation
    comboboxRole: 'Combo box',
    listboxRole: 'List box',
    dropdownExplorePrompt: 'Use the arrow keys to explore options.',
    dropdownCurrentlySelected: 'Currently selected: {option}.',
    dropdownOptionPosition: 'Option {index} of {total}: {text}.',
    dropdownOptionDisabled: 'Disabled.',
    dropdownOptgroupPrefix: 'Group {group}, ',
    dropdownSelectedConfirmation: 'Selected: {text}.',
    suggestionsAvailable: '{count} suggestions available.',
    noSuggestions: 'No suggestions found.',

    // Mission 05.5: Semantic Page Browsing & Push-to-Talk Voice Assistant
    startReadingPage: 'Start Reading This Page',
    pauseReading: 'Pause',
    resumeReading: 'Resume',
    stopReading: 'Stop Reading',
    readingControlsDesc: 'Explore headings, cards, descriptions and paragraphs using arrow keys',
    pushToTalkHold: 'Press and hold to talk',
    pushToTalkListening: 'Listening. Release when finished',
    pushToTalkProcessing: 'I received your request. Processing',
    pushToTalkResponding: 'Responding...',
    pushToTalkReadyNotice: 'Ready to listen. Press and hold to speak.',
    pushToTalkListeningNotice: 'Listening. Release when finished.',
    pushToTalkProcessingNotice: 'I received your request. Processing.',
    voiceStatusMicUnavailable: 'Microphone unavailable',
  },
};

export class I18nManager {
  private currentLocale: Locale;
  private listeners: Array<(locale: Locale) => void> = [];

  constructor(initialLocale: Locale = 'ar') {
    this.currentLocale = initialLocale;
  }

  public getLocale(): Locale {
    return this.currentLocale;
  }

  public setLocale(locale: Locale): void {
    if (this.currentLocale === locale) return;
    this.currentLocale = locale;
    for (const listener of this.listeners) {
      listener(locale);
    }
  }

  public t(): TranslationDictionary {
    return translations[this.currentLocale] || translations.ar;
  }

  public get(key: keyof TranslationDictionary): string {
    return translations[this.currentLocale][key] || key;
  }

  public subscribe(listener: (locale: Locale) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }
}
