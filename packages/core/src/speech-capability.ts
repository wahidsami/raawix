/**
 * Speech Capabilities & Privacy Classification for Raawi X Widget
 * 
 * Provides technically verified classification of Web Speech APIs:
 * - Distinguishes Text-to-Speech (TTS) from Speech-to-Text (STT)
 * - Evaluates whether speech recognition is verified on-device vs browser-managed (remote)
 * - Identifies sensitive form inputs (national ID, passport, credit cards, passwords, etc.)
 */

export type RecognitionPrivacyMode = 'on-device' | 'browser-managed' | 'unavailable';

export interface SpeechCapabilities {
  synthesisSupported: boolean;
  recognitionSupported: boolean;
  recognitionMode: RecognitionPrivacyMode;
}

/**
 * Evaluates the actual speech recognition implementation in the active environment.
 * 
 * Technical Fact:
 * Web Speech API (SpeechRecognition / webkitSpeechRecognition) in standard Chromium,
 * WebKit, and Gecko browsers typically delegates speech recognition to vendor cloud services
 * (e.g. Google Speech API in Chrome, Microsoft Speech in Edge, Apple in Safari).
 * 
 * Unless the browser explicitly exposes and confirms on-device processing via a verified
 * property (such as processLocally === true), the mode is classified as 'browser-managed'
 * with possible external network transmission.
 */
export function detectSpeechCapabilities(): SpeechCapabilities {
  const win = typeof window !== 'undefined' ? window : null;
  if (!win) {
    return {
      synthesisSupported: false,
      recognitionSupported: false,
      recognitionMode: 'unavailable',
    };
  }

  const synthesisSupported =
    'speechSynthesis' in win &&
    typeof win.speechSynthesis === 'object' &&
    win.speechSynthesis !== null &&
    'SpeechSynthesisUtterance' in win;

  const SpeechRec = (win as any).SpeechRecognition || (win as any).webkitSpeechRecognition;
  const recognitionSupported = typeof SpeechRec === 'function';

  let recognitionMode: RecognitionPrivacyMode = 'unavailable';

  if (recognitionSupported) {
    try {
      // Check if the constructor or instance exposes explicit, verified on-device processing
      const proto = SpeechRec.prototype || {};
      const testInstance = new SpeechRec();

      const hasOnDeviceFlag =
        proto.processLocally === true ||
        testInstance.processLocally === true ||
        proto.onDevice === true ||
        testInstance.onDevice === true;

      if (hasOnDeviceFlag) {
        recognitionMode = 'on-device';
      } else {
        // Standard Web Speech API recognition: browser vendor managed with possible cloud transmission
        recognitionMode = 'browser-managed';
      }

      // Immediate cleanup of probe instance
      if (typeof testInstance.abort === 'function') {
        testInstance.abort();
      }
    } catch {
      recognitionMode = 'browser-managed';
    }
  }

  return {
    synthesisSupported,
    recognitionSupported,
    recognitionMode,
  };
}

/**
 * Strict identification of sensitive form inputs.
 * 
 * Matches passwords, national identity numbers, passport numbers,
 * credit/debit payment card information, and explicitly classified sensitive fields
 * across English and Arabic naming conventions and autocomplete standards.
 */
export function isSensitiveFormField(field: {
  type?: string;
  name?: string;
  id?: string;
  label?: string;
  autocomplete?: string;
}): boolean {
  const type = (field.type || '').toLowerCase();
  if (type === 'password') return true;

  const rawCombined = [
    field.name || '',
    field.id || '',
    field.label || '',
    field.autocomplete || '',
  ].join(' ');

  const combined = rawCombined.toLowerCase();
  const normalizedArabic = rawCombined
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');

  // 1. Passwords, PINs, secret tokens, verification codes
  if (/(?:^|[\s_-])(password|pass|pwd|secret|pin|token|security[-_ ]?code|otp|cvv|cvc)(?:$|[\s_-])/i.test(combined)) return true;
  if (/كلم[ةه][-_ ]?المرور|الرمز[-_ ]?السري|رمز[-_ ]?التحقق|كلم[ةه][-_ ]?السر|الرقم[-_ ]?السري/i.test(normalizedArabic)) return true;

  // 2. National ID, Civil ID, Resident ID (Iqama), Social Security Number (SSN), Citizen ID
  if (/national[-_ ]?id|civil[-_ ]?id|iqama|ssn|social[-_ ]?security|identity[-_ ]?number|id[-_ ]?number|citizen[-_ ]?id/i.test(combined)) return true;
  if (/الهوي[ةه][-_ ]?الوطني[ةه]|رقم[-_ ]?الهوي[ةه]|السجل[-_ ]?المدني|الاقام[ةه]|رقم[-_ ]?الاقام[ةه]|بطاق[ةه][-_ ]?الاحوال/i.test(normalizedArabic)) return true;

  // 3. Passport Number
  if (/passport|passport[-_ ]?number|passport[-_ ]?no/i.test(combined)) return true;
  if (/جواز[-_ ]?السفر|رقم[-_ ]?الجواز/i.test(normalizedArabic)) return true;

  // 4. Payment Cards, Credit/Debit Numbers, Expiry, Bank Account Numbers, IBAN, Autocomplete cc-*
  if (/card[-_ ]?number|credit[-_ ]?card|debit[-_ ]?card|card[-_ ]?exp|expiry|iban|bank[-_ ]?account|cc[-_]?(number|exp|csc|cvv)|bban/i.test(combined)) return true;
  if (/بطاق[ةه][-_ ]?الائتمان|رقم[-_ ]?البطاق[ةه]|رمز[-_ ]?الامان|الحساب[-_ ]?البنكي|الايبان/i.test(normalizedArabic)) return true;

  return false;
}

export interface WakePhraseAssessment {
  supported: boolean;
  wakePhraseEn: string;
  wakePhraseAr: string;
  technicalLimitation: string;
  privacyEvaluation: string;
  recommendedActivation: string;
}

/**
 * Objective technical and privacy assessment of wake phrase activation (Mission 05.3 Phase D)
 */
export function assessWakePhraseFeasibility(): WakePhraseAssessment {
  return {
    supported: false,
    wakePhraseEn: 'Hello Raawi',
    wakePhraseAr: 'مرحباً راوي',
    technicalLimitation:
      'Continuous background listening in standard browsers requires an unbroken foreground audio stream. Modern browsers (Chrome, Edge, Safari) automatically suspend speech recognition when the tab is hidden, backgrounded, or idle, making passive wake words technically unreliable without a native desktop daemon or browser extension.',
    privacyEvaluation:
      'Always-on continuous listening requires transmitting continuous ambient audio streams to vendor speech recognition servers (Google/Microsoft), violating user privacy expectations, displaying permanent browser recording indicators, and draining laptop battery.',
    recommendedActivation:
      'The physical desktop keyboard shortcut (Ctrl + F10) provides immediate, hands-free activation with zero ambient recording, zero cloud transmission when idle, and 100% reliable discovery for blind laptop users without GPU overlay conflicts.',
  };
}
