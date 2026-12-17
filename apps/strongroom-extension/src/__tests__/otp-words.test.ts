import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { OTP_NOT, OTP_WORD, foldDigits, isCodeBox, patternIsNumeric } from '../otp-words.ts';

const core = join(dirname(fileURLToPath(import.meta.url)), '../../../strongroom/modules/strongroom-vault/android/src/main/java/expo/modules/strongroomvault/core');
const kotlin = (file: string) => readFileSync(join(core, file), 'utf8');

/** The words inside `(a|b|c)` of the Kotlin regex named `name`, in order. */
function kotlinWords(source: string, name: string): string[] {
  const line = source.split('\n').find((l) => l.includes(`val ${name} = Regex(`));
  assert.ok(line, `${name} not found`);
  const group = /\(\?<!\[a-z0-9\]\)\((.*)\)\(\?!\[a-z0-9\]\)/.exec(line);
  assert.ok(group, `${name} has an unexpected shape`);
  return group[1]!.replace(/\\\\/g, '\\').split('|'); // Kotlin source escapes the backslash
}
const jsWords = (re: RegExp): string[] => /\^\|\[\^a-z0-9\]\)\((.*)\)\(\[\^a-z0-9\]\|\$\)/.exec(re.source)![1]!.split('|').map((w) => w.replace('\\s?', '\\s?'));

test("every Arabic, Urdu and Roman-Urdu code word on the phone is in the extension's list", () => {
  const phone = kotlinWords(kotlin('FormDetector.kt'), 'OTP_WORD');
  const ext = jsWords(OTP_WORD);
  for (const word of phone) assert.ok(ext.includes(word), `the extension lacks "${word}"`);
  for (const word of ['رمز', 'كود', 'کوڈ', 'تصدیق', 'التحقق']) assert.ok(ext.includes(word), word);
});

test('the phone-side SMS keywords also name the same non-Latin words', () => {
  const sms = kotlinWords(kotlin('SmsCodes.kt'), 'KEYWORD');
  for (const word of sms.filter((w) => /[^\x00-\x7f]/.test(w))) assert.ok(jsWords(OTP_WORD).includes(word), word);
});

test("the extension's not-a-code words include every one the phone excludes (except pin, which the extension treats as a code word)", () => {
  const phone = /OTP_NOT = Regex\("\(\?<!\[a-z0-9\]\)\((.*)\)\(\?!\[a-z0-9\]\)"\)/.exec(kotlin('FormDetector.kt'))![1]!;
  const ext = jsWords(OTP_NOT);
  const simple = phone.replace(/pass\(word\|wd\|code\|phrase\)\?/, '').split('|').filter((w) => w && w !== 'pin');
  for (const word of simple) assert.ok(ext.includes(word), `the extension lacks "${word}" in its not-a-code words`);
});

test('Arabic and Urdu labels read as code boxes, and payment words still do not', () => {
  for (const label of ['رمز التحقق', 'كود', 'کوڈ درج کریں', 'تصدیق', 'otp', 'tasdeeq code']) assert.ok(OTP_WORD.test(label), label);
  assert.ok(!OTP_WORD.test('اسم المستخدم'));
  assert.ok(OTP_NOT.test('card code'));
  for (const label of ['الرمز البريدي', 'رمز البطاقة', 'رمز الأمان']) assert.ok(OTP_WORD.test(label) && OTP_NOT.test(label), label);
  assert.ok(!OTP_NOT.test('رمز التحقق'));
});

test('Arabic-Indic and Persian digits fold to ASCII, one for one', () => {
  assert.equal(foldDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(foldDigits('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
  assert.equal(foldDigits('code ١٢٣٤٥٦ ab'), 'code 123456 ab');
  assert.equal(foldDigits('plain 42'), 'plain 42');
});

test('a pattern asking for digits is numeric in any digit script', () => {
  for (const p of ['[0-9]*', '\\d{6}', '[٠-٩]{6}', '[۰-۹]{6}']) assert.ok(patternIsNumeric(p), p);
  assert.ok(!patternIsNumeric('[a-z]+'));
});

// Arabic is often typed without the hamza on alef and with ه for a final ة; the payment words must still exclude the box.
test('payment words written without hamza or with a final ه still exclude a box', () => {
  for (const label of ['رمز الامان', 'رمز البطاقه', 'رمز التحقق من البطاقه']) assert.ok(OTP_WORD.test(label) && OTP_NOT.test(label), label);
  // تصديق is تصدیق typed on an Arabic keyboard (ي, not the Urdu ی).
  assert.ok(OTP_WORD.test('التصديق'));
  assert.ok(!OTP_NOT.test('التصديق'));
});

const box = (o: Partial<Parameters<typeof isCodeBox>[0]>) => isCodeBox({ type: 'text', text: '', autocomplete: '', inputMode: '', pattern: '', maxLength: -1, ...o });

test('2FA boxes named the way web sign-in pages name them are code boxes', () => {
  for (const text of ['totp', 'token', 'mfa', 'passcode', 'authenticator', 'app totp']) assert.ok(box({ text, maxLength: 6 }), text);
  assert.ok(box({ type: 'tel', text: 'otp code enter otp' }), 'a tel box needs no maxlength');
  assert.ok(box({ text: 'code 0', inputMode: 'numeric', maxLength: 1 }), 'one box of a one-digit row');
});

test("the site's one-time-code hint wins over a label that says security code", () => {
  assert.ok(box({ text: 'enter the security code from your app', autocomplete: 'one-time-code' }));
  assert.ok(!box({ text: 'security code', maxLength: 6 }));
  assert.ok(!box({ text: 'card code', type: 'tel' }));
});

test('ordinary boxes are still not code boxes', () => {
  assert.ok(!box({ text: 'email' }));
  assert.ok(!box({ type: 'tel', text: 'phone number' }));
  assert.ok(!box({ type: 'email', text: 'code', autocomplete: 'one-time-code' }));
  assert.ok(!box({ text: 'promo code' }), 'a free-text code box with no digit hint or length');
});
