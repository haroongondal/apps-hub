// Arabic-script detection and the line height it needs. Pure TypeScript, no React Native.
// Urdu (Nastaliq) and Arabic (Naskh) glyphs have tall ascenders and deep descenders, so the
// fixed line heights tuned for Latin text clip them. Roman Urdu is Latin and needs no change.

// Arabic, Arabic Supplement, Arabic Extended-A, Presentation Forms A and B (ranges written as escapes).
const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** True when the text contains at least one Arabic-script letter (Arabic, Urdu, Persian, Pashto, Sindhi). */
export function hasArabicScript(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.length > 0 && ARABIC_SCRIPT.test(text);
}

/** Line height multiplier for Arabic-script text relative to the font size. */
export const ARABIC_LINE_HEIGHT_RATIO = 1.7;

/**
 * Line height to use for a text. Latin text keeps the token's own line height. Text with Arabic script gets at
 * least `fontSize * 1.7` (never less than the token's value), so Nastaliq marks are not cut off.
 */
export function lineHeightFor(text: string | null | undefined, fontSize: number, baseLineHeight: number): number {
  if (!hasArabicScript(text)) return baseLineHeight;
  return Math.max(baseLineHeight, Math.round(fontSize * ARABIC_LINE_HEIGHT_RATIO));
}

/** Joins the string and number parts of React children; anything else (elements) is skipped. */
export function textOfChildren(children: unknown): string {
  if (typeof children === 'string') return children;
  if (typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(textOfChildren).join('');
  return '';
}
