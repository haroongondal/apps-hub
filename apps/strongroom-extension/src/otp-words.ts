// The verification-code keywords and digit folding the page script uses. Mirrors FormDetector.kt and SmsCodes.kt on the phone
// (otp-words.test.ts reads their source and fails when the lists drift). Pure: no DOM.

// "security code" and "card code" are excluded with the CVC words: they are payment fields, not codes. Arabic is often typed
// without the hamza and with ه for a final ة, and on an Arabic keyboard تصدیق is spelt with ي, so those spellings are listed too.
// totp, mfa, token, passcode and authenticator are extension-only: sign-in pages on the web name their 2FA box that way.
export const OTP_WORD = /(^|[^a-z0-9])(code|otp|pin|verification|2\s?fa|confirmation|tasdeeq|tasdiq|tasdeek|totp|mfa|token|passcode|authenticator|رمز|كود|کوڈ|تصدیق|تصديق|التحقق)([^a-z0-9]|$)/i;
export const OTP_NOT = /(^|[^a-z0-9])(cvc|cvv|csc|card|postal|post|zip|country|area|security|البريدي|البطاقة|البطاقه|الأمان|الامان)([^a-z0-9]|$)/i;

/** Arabic-Indic and Persian digits become ASCII digits, one for one. */
export const foldDigits = (text: string): string =>
  text.replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) - (c.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)));

/** True when a pattern attribute asks for digits, whether written 0-9, \d or in Arabic-Indic or Persian digits. */
export const patternIsNumeric = (pattern: string): boolean => /(\[0-9\]|\\d|0-9)/.test(foldDigits(pattern));

export type CodeBox = { type: string; text: string; autocomplete: string; inputMode: string; pattern: string; maxLength: number };

/** Whether an input is a verification-code box. `text` is the field's names and labels, already lower-cased and digit-folded. */
export function isCodeBox(b: CodeBox): boolean {
  if (!['text', 'tel', 'number'].includes(b.type)) return false;
  // The site's own one-time-code hint wins, even when the label also says "security code".
  if (b.autocomplete.split(/\s+/).some((token) => token.toLowerCase() === 'one-time-code')) return true;
  if (OTP_NOT.test(b.text) || !OTP_WORD.test(b.text)) return false;
  const numeric = b.type === 'number' || b.type === 'tel' || b.inputMode === 'numeric' || patternIsNumeric(b.pattern);
  // maxLength 1 is one box of a row of single-digit boxes.
  return numeric || b.maxLength === 1 || (b.maxLength >= 4 && b.maxLength <= 8);
}
