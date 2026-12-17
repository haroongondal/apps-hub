// Pure helpers for Urdu and Arabic text on the canvas. Classic script: the page shares one global
// scope with app.js, so the only top-level names are these; Node loads it with require().

// the bundled font for Arabic-script text (Noto Naskh Arabic, OFL, covers Urdu's extra letters)
const ARABIC_FONT = 'Noto Naskh Arabic';
// Arabic, Arabic Supplement, Arabic Extended-A and the two presentation-form blocks
const ARABIC_SCRIPT = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
// a letter of a left-to-right script: Latin, Greek, Cyrillic and the rest of the BMP's letters
const STRONG_LTR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/;
const STRONG_RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;

// digits, number signs, the Arabic comma and vowel marks in those blocks are not strong (bidi classes AN, EN, CS, NSM)
const NOT_STRONG = /[\u0600-\u0605\u060C\u0610-\u061A\u064B-\u0669\u066B\u066C\u0670\u06D6-\u06E4\u06E7-\u06ED\u06F0-\u06F9]/;

const hasArabicScript = text => typeof text === 'string' && ARABIC_SCRIPT.test(text);

// the direction the first strong letter gives, like dir="auto": 'rtl', 'ltr', or null for digits
// and punctuation only
function firstStrong(text) {
  if (typeof text !== 'string') return null;
  for (const ch of text) {
    if (NOT_STRONG.test(ch)) continue;
    if (STRONG_RTL.test(ch)) return 'rtl';
    if (STRONG_LTR.test(ch)) return 'ltr';
  }
  return null;
}

// What to change on a text box after its text changed, or null. It acts only when the direction
// flips, so a font the owner picks for right-to-left text afterwards is kept:
// - text that starts with an Arabic-script letter gets the Arabic font, right-to-left, no letter
//   spacing (spacing draws each letter alone, which breaks the joins), and left becomes right;
// - text that no longer starts with one goes back to left-to-right, right becomes left, and
//   leaves the Arabic font for fallback when no Arabic-script letter is left.
function scriptPatch(o, fallbackFont) {
  if (!o || typeof o.text !== 'string') return null;
  const dir = firstStrong(o.text);
  const rtl = o.direction === 'rtl';
  if (dir === 'rtl' && !rtl && hasArabicScript(o.text)) {
    const p = { direction: 'rtl', fontFamily: ARABIC_FONT };
    if (o.charSpacing) p.charSpacing = 0;
    if (o.textAlign === 'left') p.textAlign = 'right';
    return p;
  }
  if (dir === 'ltr' && rtl) {
    const p = { direction: 'ltr' };
    if (o.textAlign === 'right') p.textAlign = 'left';
    if (o.fontFamily === ARABIC_FONT && !hasArabicScript(o.text) && fallbackFont) p.fontFamily = fallbackFont;
    return p;
  }
  return null;
}

if (typeof module === 'object') module.exports = { ARABIC_FONT, hasArabicScript, firstStrong, scriptPatch };
