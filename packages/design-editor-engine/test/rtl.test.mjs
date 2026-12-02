import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { ARABIC_FONT, hasArabicScript, firstStrong, scriptPatch } = require('../rtl.js');
const AiLayout = require('../ai-layout.js');

const UR = 'عید مبارک، آپ کو اور آپ کے گھر والوں کو';
const AR = 'عيد مبارك، كل عام وأنتم بخير';

test('finds Urdu and Arabic letters, not Latin or Hebrew', () => {
  assert.equal(hasArabicScript(UR), true);
  assert.equal(hasArabicScript(AR), true);
  assert.equal(hasArabicScript('ۓ ے ڈ ٹ ں'), true, "Urdu's own letters");
  assert.equal(hasArabicScript('ﷺ'), true, 'presentation forms');
  assert.equal(hasArabicScript('Eid Mubarak 2026'), false);
  assert.equal(hasArabicScript('שלום'), false);
  assert.equal(hasArabicScript(null), false);
});

test('the first strong letter gives the direction, like dir="auto"', () => {
  assert.equal(firstStrong(UR), 'rtl');
  assert.equal(firstStrong('2026 ' + UR), 'rtl', 'digits are not strong');
  assert.equal(firstStrong('Eid ' + UR), 'ltr');
  assert.equal(firstStrong('12, 34!'), null);
});

test('Urdu typed into a left-aligned Latin box switches font, direction and alignment', () => {
  assert.deepEqual(scriptPatch({ text: UR, fontFamily: 'Jost', direction: 'ltr', textAlign: 'left', charSpacing: 0 }, 'Sans'),
    { direction: 'rtl', fontFamily: ARABIC_FONT, textAlign: 'right' });
});

test('a centred box stays centred; letter spacing goes, because it breaks the joins', () => {
  assert.deepEqual(scriptPatch({ text: AR, fontFamily: 'Jost', direction: 'ltr', textAlign: 'center', charSpacing: 120 }, 'Sans'),
    { direction: 'rtl', fontFamily: ARABIC_FONT, charSpacing: 0 });
});

test('a box already right to left is left alone, so a font the owner picked stays', () => {
  assert.equal(scriptPatch({ text: UR, fontFamily: 'Geeza Pro', direction: 'rtl', textAlign: 'right' }, 'Sans'), null);
});

test('Latin text with an Urdu word after it stays left to right', () => {
  assert.equal(scriptPatch({ text: 'Eid ' + UR, fontFamily: 'Jost', direction: 'ltr', textAlign: 'left' }, 'Sans'), null);
});

test('Hebrew does not get the Arabic font', () => {
  assert.equal(scriptPatch({ text: 'שלום', fontFamily: 'Jost', direction: 'ltr', textAlign: 'left' }, 'Sans'), null);
});

test('back to English: left to right, right becomes left, the fallback font returns', () => {
  assert.deepEqual(scriptPatch({ text: 'Eid Mubarak', fontFamily: ARABIC_FONT, direction: 'rtl', textAlign: 'right' }, 'Sans'),
    { direction: 'ltr', textAlign: 'left', fontFamily: 'Sans' });
  assert.deepEqual(scriptPatch({ text: 'Eid ' + UR, fontFamily: ARABIC_FONT, direction: 'rtl', textAlign: 'center' }, 'Sans'),
    { direction: 'ltr' }, 'the font stays while Urdu is still there');
});

test('no text, digits only or no change gives nothing', () => {
  assert.equal(scriptPatch(null, 'Sans'), null);
  assert.equal(scriptPatch({ text: '2026', direction: 'ltr' }, 'Sans'), null);
  assert.equal(scriptPatch({ text: 'Hello', direction: 'ltr' }, 'Sans'), null);
});

test('the Arabic font is bundled with its licence and AI layout may pick it', () => {
  const dir = new URL('../vendor/fonts/', import.meta.url);
  for (const f of ['NotoNaskhArabic_400Regular.ttf', 'NotoNaskhArabic_700Bold.ttf']) assert.ok(fs.statSync(new URL(f, dir)).size > 100_000, f);
  assert.match(fs.readFileSync(new URL('OFL-NotoNaskhArabic.txt', dir), 'utf8'), /SIL Open Font License, Version 1\.1/);
  const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(app, /\[ARABIC_FONT\]: 'vendor\/fonts\/NotoNaskhArabic_400Regular vendor\/fonts\/NotoNaskhArabic_700Bold'/);
  assert.match(app, /o\.direction !== 'rtl' && !hasArabicScript\(o\.text\)/, 'PDF draws Arabic-script text in the image layer');
  assert.ok(AiLayout.FONTS.includes(ARABIC_FONT));
  const out = AiLayout.parseReply({ choices: [{ message: { tool_calls: [{ function: { name: 'make_layout', arguments: JSON.stringify({ bg: '#ffffff', items: [{ type: 'text', x: 0.5, y: 0.5, w: 0.8, h: 0.2, text: UR, font: ARABIC_FONT }] }) } }] } }] });
  assert.equal(out.items[0].font, ARABIC_FONT);
});

test('both pages and the phone bundle load rtl.js before app.js', () => {
  for (const f of ['desktop.html', 'mobile.html']) {
    const html = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.ok(html.indexOf('<script src="rtl.js">') > 0 && html.indexOf('rtl.js') < html.indexOf('<script src="app.js">'), f);
  }
  assert.match(fs.readFileSync(new URL('../build.mjs', import.meta.url), 'utf8'), /'rtl\.js', 'app\.js'/);
});

test('Urdu and Arabic digits and vowel marks are not strong, like dir="auto"', () => {
  assert.equal(firstStrong('۲۰۲۶ Eid Mubarak'), 'ltr', 'Urdu digits');
  assert.equal(firstStrong('١٢ Eid'), 'ltr', 'Arabic digits');
  assert.equal(firstStrong('۲۰۲۶ ' + UR), 'rtl');
  assert.equal(firstStrong('۱۲، ۳۴'), null);
  assert.equal(firstStrong('\u064B Eid'), 'ltr', 'a lone vowel mark');
  assert.equal(scriptPatch({ text: '۲۰۲۶ Eid Mubarak', fontFamily: 'Jost', direction: 'ltr', textAlign: 'left' }, 'Sans'), null);
});
