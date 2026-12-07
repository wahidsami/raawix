/**
 * Arabic Speech Quality Normalizer & Language Resolution Layer (Mission 04.2-B)
 * 
 * Provides client-side, non-destructive text preparation for Arabic speech synthesis.
 * Guarantees natural pauses, accurate number pronunciation, currency normalization,
 * and graceful mixed Arabic/English sentence processing without modifying host DOM.
 */

// Arabic Unicode character range detection (covers standard, extended, and presentation forms)
const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Eastern Arabic numerals mapping to Western ASCII numerals
const EASTERN_ARABIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

/**
 * Detects whether a string contains any Arabic characters.
 */
export function isArabicText(text: string): boolean {
  if (!text) return false;
  return ARABIC_CHAR_REGEX.test(text);
}

/**
 * Normalizes Eastern Arabic numerals (٠-٩) to standard digits (0-9).
 * Web Speech engines (SAPI / Edge / Chrome / Android) synthesize standard digits
 * using native localized number rules (e.g. "اثنان وثلاثون" or "خمسمائة").
 */
export function normalizeArabicNumerals(text: string): string {
  if (!text) return '';
  return text.replace(/[٠-٩]/g, (char) => EASTERN_ARABIC_DIGITS[char] || char);
}

/**
 * Normalizes Arabic currency representations to explicit, natural spoken words.
 */
export function normalizeArabicCurrencies(text: string): string {
  if (!text) return '';
  let out = normalizeArabicNumerals(text);

  // Saudi Riyal: ر.س or SAR or ريال
  out = out.replace(/(\d+)\s*(?:ر\.س|SAR)(?=\s|[.,؛،]|$)/gi, '$1 ريال سعودي');
  out = out.replace(/(?:ر\.س|SAR)\s*(\d+)/gi, '$1 ريال سعودي');

  // Egyptian Pound: ج.م or EGP
  out = out.replace(/(\d+)\s*(?:ج\.م|EGP)(?=\s|[.,؛،]|$)/gi, '$1 جنيه مصري');
  out = out.replace(/(?:ج\.م|EGP)\s*(\d+)/gi, '$1 جنيه مصري');

  // US Dollar: $ or USD
  out = out.replace(/\$\s*(\d+)/g, '$1 دولار');
  out = out.replace(/(\d+)\s*(?:\$|USD)(?=\s|[.,؛،]|$)/gi, '$1 دولار');

  // Euro: € or EUR
  out = out.replace(/€\s*(\d+)/g, '$1 يورو');
  out = out.replace(/(\d+)\s*(?:€|EUR)(?=\s|[.,؛،]|$)/gi, '$1 يورو');

  return out;
}

/**
 * Normalizes percentages for speech synthesis.
 */
export function normalizePercentages(text: string): string {
  if (!text) return '';
  const withDigits = normalizeArabicNumerals(text);
  return withDigits
    .replace(/(\d+)\s*٪/g, '$1 بالمئة')
    .replace(/(\d+)\s*%/g, '$1 بالمئة')
    .replace(/٪\s*(\d+)/g, '$1 بالمئة')
    .replace(/%\s*(\d+)/g, '$1 بالمئة');
}

/**
 * Normalizes Arabic punctuation and tatweel into natural speech pauses.
 */
export function normalizeArabicPunctuation(text: string): string {
  if (!text) return '';
  let out = text;

  // Remove kashida / tatweel (elongation character \u0640) which confuses some TTS segmenters
  out = out.replace(/\u0640+/g, '');

  // Normalize Arabic comma (،) and semicolon (؛) into standard pause punctuation
  out = out.replace(/،/g, ', ');
  out = out.replace(/؛/g, '; ');
  out = out.replace(/؟/g, '? ');

  // Collapse multiple spaces
  out = out.replace(/[ \t]+/g, ' ');

  // Ensure sentences ending with a newline or boundary have a trailing pause
  out = out.replace(/\n+/g, '. ');

  return out;
}

/**
 * Normalizes Arabic dates (both Gregorian and Hijri) into natural spoken words.
 */
export function normalizeArabicDates(text: string): string {
  if (!text) return '';
  let out = normalizeArabicNumerals(text);

  const GREGORIAN_MONTHS: Record<string, string> = {
    '1': 'يناير', '01': 'يناير',
    '2': 'فبراير', '02': 'فبراير',
    '3': 'مارس', '03': 'مارس',
    '4': 'أبريل', '04': 'أبريل',
    '5': 'مايو', '05': 'مايو',
    '6': 'يونيو', '06': 'يونيو',
    '7': 'يوليو', '07': 'يوليو',
    '8': 'أغسطس', '08': 'أغسطس',
    '9': 'سبتمبر', '09': 'سبتمبر',
    '10': 'أكتوبر',
    '11': 'نوفمبر',
    '12': 'ديسمبر',
  };

  // 1. Explicit Hijri patterns: years 1300-1499 or explicit هـ suffix
  out = out.replace(/(?:^|\b)(1[345]\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})\s*(?:هـ|ه)?/g, (match, y, m, d) => {
    return ` ${d} من الشهر ${m} لعام ${y} هجرياً `;
  });
  out = out.replace(/(?:^|\b)(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})\s*(?:هـ|ه)/g, (match, y, m, d) => {
    return ` ${d} من الشهر ${m} لعام ${y} هجرياً `;
  });

  // 2. Gregorian date patterns: years starting with 19xx or 20xx
  out = out.replace(/(?:^|\b)((?:19|20)\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})\s*(?:م)?/g, (match, y, m, d) => {
    const monthName = GREGORIAN_MONTHS[m] || `شهر ${m}`;
    return ` ${d} ${monthName} عام ${y} ميلادياً `;
  });

  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Expands common Arabic abbreviations to clear spoken phrases.
 */
export function normalizeArabicAbbreviations(text: string): string {
  if (!text) return '';
  let out = text;

  const ABBREVIATIONS: Array<[RegExp, string]> = [
    [/(?:^|\s)أ\.د\.\s*/g, ' الأستاذ الدكتور '],
    [/(?:^|\s)د\.\s*/g, ' دكتور '],
    [/(?:^|\s)م\.\s*/g, ' مهندس '],
    [/(?:^|\s)أ\.\s*/g, ' أستاذ '],
    [/(?:^|\s)ص\.ب(?:\:|\s|$)/g, ' صندوق بريد '],
    [/(?:^|\s)هـ(?:\s|[.,؛،]|$)/g, ' هجرياً '],
    [/(?:^|\s)م(?:\s|[.,؛،]|$)/g, ' ميلادياً '],
    [/(?:^|\s)ش\.م\.م(?:\s|[.,؛،]|$)/g, ' شركة مساهمة '],
    [/(?:^|\s)إلخ(?:\s|[.,؛،]|$)/g, ' إلى آخره '],
  ];

  for (const [pattern, replacement] of ABBREVIATIONS) {
    out = out.replace(pattern, replacement);
  }

  return out;
}

/**
 * Handles mixed Arabic-English text by ensuring adequate token separation
 * so Latin technical terms (e.g. HTML, CSS, JavaScript, API) do not conjoin
 * with Arabic prefix particles like 'و' or 'ب' or 'ف'.
 */
export function normalizeMixedLanguageTokens(text: string): string {
  if (!text) return '';
  let out = text;

  // Separate Arabic prefixes immediately preceding Latin tokens (e.g. 'وCSS' -> 'و CSS', 'بـAPI' -> 'بـ API')
  out = out.replace(/([وبفكل])([A-Za-z0-9])/g, '$1 $2');

  // Separate Latin tokens immediately followed by Arabic characters
  out = out.replace(/([A-Za-z0-9])([\u0600-\u06FF])/g, '$1 $2');

  return out;
}

/**
 * Strips sensitive data (passwords, payment card numbers, CVVs, masked tokens)
 * before passing text to any TTS synthesis or external audio services.
 */
export function sanitizeTextForSpeech(text: string): string {
  if (!text) return '';
  let out = text;

  // Masked passwords: e.g. ••••••• or ********
  out = out.replace(/[\u2022\*•]{3,}/g, ' محتوى محمي ');

  // Payment card numbers: 13 to 19 contiguous or dashed/spaced digits
  out = out.replace(/\b(?:\d{4}[ -]?){3}\d{1,4}\b/g, ' رقم بطاقة محمي ');

  // CVV / CVC codes (e.g. CVV: 123)
  out = out.replace(/\b(?:cvv|cvc|رمز الأمان)[\s:]*\d{3,4}\b/gi, ' رمز أمان محمي ');

  return out;
}

/**
 * Safe, sentence-aware chunking for speech synthesis.
 * Ensures utterances do not exceed maxChunkLength (default 180 chars),
 * avoiding Chromium's speech engine freeze/timeout bug on long utterances,
 * without ever slicing words in the middle.
 */
export function chunkTextForSpeech(text: string, maxChunkLength: number = 180): string[] {
  if (!text) return [];
  const clean = text.trim();
  if (!clean) return [];

  if (clean.length <= maxChunkLength) {
    return [clean];
  }

  // Split on natural sentence delimiters: period, exclamation, question marks, Arabic semicolon/comma, newline
  const sentencePattern = /([^.?!؟؛\n\r]+[.?!؟؛\n\r]+|[^.?!؟؛\n\r]+$)/g;
  const rawSentences = clean.match(sentencePattern) || [clean];

  const chunks: string[] = [];
  let currentChunk = '';

  for (const sentence of rawSentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChunkLength) {
      // If a single sentence exceeds maxChunkLength, split by word boundaries
      if (currentChunk.trim().length > 0) {
        chunks.push(currentChunk.trim());
        currentChunk = '';
      }

      const words = trimmed.split(/\s+/);
      let wordChunk = '';

      for (const word of words) {
        if ((wordChunk + ' ' + word).trim().length <= maxChunkLength) {
          wordChunk = (wordChunk + ' ' + word).trim();
        } else {
          if (wordChunk.trim().length > 0) {
            chunks.push(wordChunk.trim());
          }
          wordChunk = word;
        }
      }

      if (wordChunk.trim().length > 0) {
        currentChunk = wordChunk.trim();
      }
    } else if ((currentChunk + ' ' + trimmed).trim().length <= maxChunkLength) {
      currentChunk = (currentChunk + ' ' + trimmed).trim();
    } else {
      if (currentChunk.trim().length > 0) {
        chunks.push(currentChunk.trim());
      }
      currentChunk = trimmed;
    }
  }

  if (currentChunk.trim().length > 0) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}

/**
 * Master Arabic speech preparation pipeline.
 * Transforms raw textual content into clear, naturally enunciated speech text
 * without modifying the original host DOM elements.
 */
export function prepareArabicTextForSpeech(text: string): string {
  if (!text) return '';
  const clean = text.trim();
  if (!clean) return '';

  if (!isArabicText(clean)) {
    return sanitizeTextForSpeech(clean);
  }

  let prepared = clean;
  prepared = sanitizeTextForSpeech(prepared);
  prepared = normalizeArabicNumerals(prepared);
  prepared = normalizeArabicDates(prepared);
  prepared = normalizeArabicCurrencies(prepared);
  prepared = normalizePercentages(prepared);
  prepared = normalizeArabicAbbreviations(prepared);
  prepared = normalizeMixedLanguageTokens(prepared);
  prepared = normalizeArabicPunctuation(prepared);

  return prepared.trim();
}

/**
 * Content Language Resolution Hierarchy:
 * 1. Element lang: nearest valid ancestor [lang] attribute
 * 2. Document lang: document.documentElement.lang or meta content-language
 * 3. User preferred locale: fallback
 */
export function resolveContentLanguage(
  element: HTMLElement | null = null,
  fallbackLocale: string = 'ar'
): { lang: string; source: 'element' | 'document' | 'user_preference' } {
  // 1. Element-level language
  if (element && typeof element.closest === 'function') {
    const langEl = element.closest('[lang]');
    if (langEl) {
      const elLang = langEl.getAttribute('lang')?.trim().toLowerCase();
      if (elLang && elLang.length >= 2) {
        const isDocLevel = langEl === langEl.ownerDocument?.documentElement || langEl.tagName === 'HTML';
        return { lang: elLang, source: isDocLevel ? 'document' : 'element' };
      }
    }
  }

  // 2. Document-level language
  if (typeof document !== 'undefined') {
    const docLang = document.documentElement?.getAttribute('lang')?.trim().toLowerCase();
    if (docLang && docLang.length >= 2) {
      return { lang: docLang, source: 'document' };
    }

    const metaLang = document.querySelector('meta[http-equiv="content-language" i]')?.getAttribute('content')?.trim().toLowerCase();
    if (metaLang && metaLang.length >= 2) {
      return { lang: metaLang, source: 'document' };
    }
  }

  // 3. User preference fallback
  const resolvedFallback = fallbackLocale.toLowerCase().startsWith('en') ? 'en-US' : 'ar-SA';
  return { lang: resolvedFallback, source: 'user_preference' };
}

/**
 * Normalizes speech transcript and command patterns symmetrically
 * Strips diacritics, tatweel, and punctuation, and normalizes Arabic letters.
 */
export function normalizeVoiceText(text: string): string {
  if (!text) return '';
  return text
    // Remove Arabic diacritics / tashkeel (fatha, damma, kasra, sukun, tanween, dagger alif, tatweel)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Remove punctuation, quotes and symbols
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()؟?،؛»«"'\u201c\u201d\u2018\u2019\[\]{}]/g, ' ')
    // Normalize Arabic alef variants (أ, إ, آ, ٱ) to plain alef
    .replace(/[أإآٱ]/g, 'ا')
    // Remove isolated hamza
    .replace(/ء/g, '')
    // Normalize taa marbuta to haa
    .replace(/ة/g, 'ه')
    // Normalize alef maksura and yaa to yaa
    .replace(/[ىي]/g, 'ي')
    // Normalize waw with hamza to waw
    .replace(/ؤ/g, 'و')
    // Normalize nabrah / yaa with hamza to yaa
    .replace(/ئ/g, 'ي')
    // English lowercase
    .toLowerCase()
    // Collapse multi-spaces and trim
    .replace(/\s+/g, ' ')
    .trim();
}
