// The verification-code keywords and digit folding the page script uses. Mirrors FormDetector.kt and SmsCodes.kt on the phone
// (otp-words.test.ts reads their source and fails when the lists drift). Pure: no DOM.

// "security code" and "card code" are excluded with the CVC words: they are payment fields, not codes.
export const OTP_WORD = /(^|[^a-z0-9])(code|otp|pin|verification|2\s?fa|confirmation|tasdeeq|tasdiq|tasdeek|رمز|كود|کوڈ|تصدیق|التحقق)([^a-z0-9]|$)/i;
export const OTP_NOT = /(^|[^a-z0-9])(cvc|cvv|csc|card|postal|post|zip|country|area|security|البريدي|البطاقة|الأمان)([^a-z0-9]|$)/i;

/** Arabic-Indic and Persian digits become ASCII digits, one for one. */
export const foldDigits = (text: string): string =>
  text.replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) - (c.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)));

/** True when a pattern attribute asks for digits, whether written 0-9, \d or in Arabic-Indic or Persian digits. */
export const patternIsNumeric = (pattern: string): boolean => /(\[0-9\]|\\d|0-9)/.test(foldDigits(pattern));
