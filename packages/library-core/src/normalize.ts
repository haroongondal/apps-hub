// Harakat U+064B–U+065F and U+0670, tatweel U+0640, soft hyphen U+00AD, ZWNJ U+200C, ZWJ U+200D.
const STRIPPED = /[\u{064B}-\u{065F}\u{0670}\u{0640}\u{00AD}\u{200C}\u{200D}]/gu;
// Arabic yeh U+064A and alef maksura U+0649 → Urdu yeh U+06CC.
const YEH = /[\u{064A}\u{0649}]/gu;
// Arabic heh U+0647, heh doachashmee U+06BE, teh marbuta U+0629, teh marbuta goal U+06C3, and the hamza forms heh goal
// with hamza U+06C2 and heh with yeh above U+06C0 (NFKC composes them, so the hamza is not stripped) → heh goal U+06C1.
const HEH = /[\u{0647}\u{06BE}\u{0629}\u{06C3}\u{06C2}\u{06C0}]/gu;
// Arabic-Indic U+0660–U+0669 and Extended Arabic-Indic U+06F0–U+06F9 digits → ASCII 0–9.
const DIGITS = /[\u{0660}-\u{0669}\u{06F0}-\u{06F9}]/gu;

/**
 * Folds text the way the FTS index does (SPEC §4.3), so Arabic and Urdu spellings that differ only in marks, joiners,
 * the yeh, heh and kaf forms or the digits match. Latin text changes only through NFKC and the soft hyphen.
 * Folding folded text changes nothing, so library step 8 can fold rows written under the older rules again.
 */
export function normalizeForSearch(text: string): string {
  // Hermes is assumed to have normalize(); if it doesn't, the explicit maps below still run.
  const nfkc = (s: string) => (typeof s.normalize === 'function' ? s.normalize('NFKC') : s);
  // NFKC again at the end: a joiner or tatweel taken out from between a letter and its mark lets them compose.
  return nfkc(
    nfkc(text)
      .replace(STRIPPED, '')
      .replace(YEH, '\u{06CC}')
      .replace(HEH, '\u{06C1}')
      .replace(/\u{0643}/gu, '\u{06A9}') // Arabic kaf → Persian/Urdu kaf
      .replace(DIGITS, (d) => String.fromCharCode(48 + ((d.codePointAt(0) as number) & 0xf))),
  );
}
