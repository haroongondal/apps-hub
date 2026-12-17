import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateWordEntries, englishDateWords } from '../date-words.ts';
import { EID_UL_ADHA, EID_UL_FITR, RAMADAN_START, eidWindow, ramadanWindow } from '../islamic-dates.ts';
import { NOTHING_LEFT_HINT, WORD_LIST_SIZE, englishQuery, foldWord, looseSpelling, wordEntries } from '../query-words.ts';
import { parseReelQuery } from '../reel.ts';

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();

test('the word list has about 300 entries and no word under two meanings', () => {
  const entries = wordEntries().filter(l => !l.startsWith('|'));
  assert.ok(entries.length >= 280 && entries.length <= 330, `${entries.length} entries`);
  assert.ok(WORD_LIST_SIZE > 1000);
  const seen = new Map<string, string>();
  for (const line of entries) {
    const [english, ...variants] = line.split('|');
    for (const v of variants) {
      const key = foldWord(v).replace(/\s+/g, ' ').trim();
      const other = seen.get(key);
      assert.ok(!other || other === english, `"${key}" is under both "${other}" and "${english}"`);
      seen.set(key, english);
    }
  }
});

test('Roman Urdu, Urdu and Arabic words become English', () => {
  assert.equal(englishQuery('samundar').text, 'beach');
  assert.equal(englishQuery('Samandar').text, 'beach');
  assert.equal(englishQuery('گاڑی').text, 'car');
  assert.equal(englishQuery('سيارة').text, 'car'); // Arabic yeh folds to Urdu yeh
  assert.equal(englishQuery('pahar').text, 'mountains');
  assert.equal(englishQuery('پہاڑ').text, 'mountains');
  assert.equal(englishQuery('shadi').text, 'wedding');
  assert.equal(englishQuery('بریانی').text, 'biryani');
  assert.equal(englishQuery('ghar walay').text, 'family');
  assert.equal(englishQuery('lal gari').text, 'red car');
  assert.equal(englishQuery('سرخ گاڑی').text, 'red car');
  assert.equal(englishQuery('samundar ki tasveeren').text, 'beach'); // "ki tasveeren" is the filler "pictures of"
  assert.equal(englishQuery('jheel ke bare mein').text, 'lake');
  assert.equal(englishQuery('سمندر کی تصویریں').text, 'beach photos');
});

test('a spelling that is not listed still matches its loose form, but short words do not', () => {
  assert.equal(looseSpelling('Daraakht'), 'darakht');
  assert.equal(englishQuery('samunndar').text, 'beach');
  assert.equal(englishQuery('baarish').text, 'rain');
  assert.equal(englishQuery('barishhhh').text, 'rain');
  assert.equal(englishQuery('xbarish').text, 'xbarish'); // not close enough: stays as typed
  assert.equal(englishQuery('bas').text, 'bas'); // under four letters: exact spellings only
});

test('letter variants fold the way library search folds them', () => {
  assert.equal(foldWord('كتاب'), foldWord('کتاب')); // Arabic kaf
  assert.equal(foldWord('سيارة'), foldWord('سیارہ')); // yeh, teh marbuta
  assert.equal(foldWord('پہاڑ'), foldWord('پھاڑ'.replace('ھ', 'ہ')));
  assert.equal(foldWord('گاَڑی'), 'گاڑی'); // fatha dropped
  assert.equal(foldWord('خوب‌صورت'), 'خوبصورت'); // zero-width non-joiner dropped
  assert.equal(foldWord('أحمد'), 'احمد');
  assert.equal(foldWord('Beach'), 'beach');
  assert.notEqual(foldWord('لڑکے'), foldWord('لڑکی')); // barree yeh is not yeh
  assert.equal(englishQuery('لڑکے').text, 'boy');
  assert.equal(englishQuery('لڑکی').text, 'girl');
});

test('English words pass through untouched', () => {
  for (const q of ['beach', 'red car', 'mountain lake', 'birthday party', 'sunset', 'food', 'water', 'garden', 'photo', 'school trip', 'dog',
    'cat', 'bus', 'tree', 'moon', 'flower', 'snow', 'bridge', 'street', 'market', 'house', 'city', 'river', 'forest', 'desert', 'sky',
    'coffee', 'bread', 'rice', 'fish', 'bird', 'horse', 'train', 'boat', 'bicycle', 'selfie', 'friends', 'family', 'wedding', 'mom\'s birthday',
    'sand', 'rain', 'fog', 'storm', 'island', 'cave', 'dam', 'lake', 'park', 'mall', 'gym', 'pool', 'night', 'morning']) {
    assert.equal(englishQuery(q).text, q, q);
  }
});

test('unknown Urdu words are dropped; a plain hint comes only when nothing is left', () => {
  assert.deepEqual(englishQuery('زمین'), { text: '', dropped: ['زمین'], hint: NOTHING_LEFT_HINT });
  assert.equal(NOTHING_LEFT_HINT, 'Try another word, or English.');
  assert.deepEqual(englishQuery('زمین samundar'), { text: 'beach', dropped: ['زمین'], hint: null });
  assert.deepEqual(englishQuery('xyzzy'), { text: 'xyzzy', dropped: [], hint: null }); // Latin words stay
  assert.deepEqual(englishQuery(''), { text: '', dropped: [], hint: null });
  assert.deepEqual(englishQuery('کی'), { text: '', dropped: [], hint: null }); // only a filler word: nothing dropped, so no hint
  assert.equal(englishQuery('اور').text, '');
});

test('the reel query maps words and keeps date words as dates', () => {
  const now = new Date(2026, 10, 25, 15);
  assert.deepEqual(parseReelQuery('samundar', now), { words: 'beach', window: null });
  assert.deepEqual(parseReelQuery('زمین', now), { words: '', window: null, hint: NOTHING_LEFT_HINT });
  assert.deepEqual(parseReelQuery('نومبر samundar', now), { words: 'beach', window: { fromMs: day(2026, 11, 1), toMs: day(2026, 12, 1) } });
  assert.deepEqual(parseReelQuery('zameen march', now).hint, undefined); // a date was found, so no hint
  assert.deepEqual(parseReelQuery('pichle mahine', now).window, { fromMs: day(2026, 10, 1), toMs: day(2026, 11, 1) });
  assert.deepEqual(parseReelQuery('guzishta saal', now).window, { fromMs: day(2025, 1, 1), toMs: day(2026, 1, 1) });
  assert.deepEqual(parseReelQuery('aaj', now).window, { fromMs: day(2026, 11, 25), toMs: day(2026, 11, 26) });
  assert.deepEqual(parseReelQuery('kal', now).window, { fromMs: day(2026, 11, 24), toMs: day(2026, 11, 25) });
  assert.deepEqual(parseReelQuery('2026-11-01 to 2026-11-15', now).window, { fromMs: day(2026, 11, 1), toMs: day(2026, 11, 16) });
});

test('month words in Urdu and Roman Urdu', () => {
  const now = new Date(2026, 10, 25);
  const month = (q: string) => new Date(parseReelQuery(q, now).window!.fromMs).getMonth() + 1;
  const list: [string, number][] = [['janwari', 1], ['جنوری', 1], ['farwari', 2], ['فروری', 2], ['مارچ', 3], ['aprail', 4], ['اپریل', 4], ['مئی', 5],
    ['joon', 6], ['جون', 6], ['julai', 7], ['جولائی', 7], ['agast', 8], ['اگست', 8], ['sitambar', 9], ['ستمبر', 9], ['aktubar', 10], ['اکتوبر', 10],
    ['navambar', 11], ['نومبر', 11], ['disambar', 12], ['دسمبر', 12]];
  for (const [w, m] of list) assert.equal(month(w), m, w);
});

test('weekday words: Jumma is the latest Friday, "last" skips today', () => {
  const wed = new Date(2026, 10, 25, 15);
  const fri = new Date(2026, 10, 27, 9);
  assert.deepEqual(parseReelQuery('jumma', wed).window, { fromMs: day(2026, 11, 20), toMs: day(2026, 11, 21) });
  assert.deepEqual(parseReelQuery('جمعہ', wed).window, { fromMs: day(2026, 11, 20), toMs: day(2026, 11, 21) });
  assert.deepEqual(parseReelQuery('jumma', fri).window, { fromMs: day(2026, 11, 27), toMs: day(2026, 11, 28) });
  assert.deepEqual(parseReelQuery('pichle jumma', fri).window, { fromMs: day(2026, 11, 20), toMs: day(2026, 11, 21) });
  assert.deepEqual(parseReelQuery('last monday', wed).window, { fromMs: day(2026, 11, 23), toMs: day(2026, 11, 24) });
  assert.deepEqual(parseReelQuery('itwar', wed).window, { fromMs: day(2026, 11, 22), toMs: day(2026, 11, 23) });
  assert.equal(parseReelQuery('beach jumma', wed).words, 'beach');
  assert.equal(englishDateWords('jumma mubarak'), 'friday');
});

test('the Eid and Ramadan table matches Intl (Umm al-Qura) and has 2018 to 2032', () => {
  const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
  const hijri = (iso: string) => { const p = Object.fromEntries(f.formatToParts(new Date(`${iso}T00:00:00Z`)).map(x => [x.type, x.value])); return [+p.month, +p.day]; };
  for (const d of RAMADAN_START) assert.deepEqual(hijri(d), [9, 1], d);
  for (const d of EID_UL_FITR) assert.deepEqual(hijri(d), [10, 1], d);
  for (const d of EID_UL_ADHA) assert.deepEqual(hijri(d), [12, 10], d);
  assert.equal(EID_UL_FITR.length, 15);
  assert.equal(EID_UL_ADHA.length, 15);
  assert.equal(EID_UL_FITR[0].slice(0, 4), '2018');
  assert.equal(EID_UL_ADHA[14].slice(0, 4), '2032');
  assert.equal(RAMADAN_START.filter(d => d.startsWith('2030')).length, 2); // Ramadan falls twice in 2030
  assert.deepEqual(EID_UL_FITR, [...EID_UL_FITR].sort());
});

test('Eid windows run a day either side of the day', () => {
  const now = new Date(2026, 5, 10);
  assert.deepEqual(eidWindow('fitr', now, 2026), { fromMs: day(2026, 3, 19), toMs: day(2026, 3, 22) });
  assert.deepEqual(eidWindow('adha', now, 2026), { fromMs: day(2026, 5, 26), toMs: day(2026, 5, 29) });
  assert.equal(eidWindow('fitr', now, 2040), null);
  assert.equal(eidWindow('adha', now, 2017), null);
});

test('Eid with no year is the latest one that has begun', () => {
  assert.deepEqual(eidWindow('any', new Date(2026, 5, 10), null), { fromMs: day(2026, 5, 26), toMs: day(2026, 5, 29) }); // Adha 27 May
  assert.deepEqual(eidWindow('any', new Date(2026, 4, 20), null), { fromMs: day(2026, 3, 19), toMs: day(2026, 3, 22) }); // Fitr 20 March
  assert.deepEqual(eidWindow('any', new Date(2026, 4, 26), null), { fromMs: day(2026, 5, 26), toMs: day(2026, 5, 29) }); // the day before Adha counts as begun (moon sighting)
  assert.equal(eidWindow('any', new Date(2018, 0, 5), null), null);
});

test('Ramadan runs from the day before its first day to the day after Eid begins', () => {
  assert.deepEqual(ramadanWindow(new Date(2026, 5, 1), 2026), { fromMs: day(2026, 2, 17), toMs: day(2026, 3, 22) });
  assert.deepEqual(ramadanWindow(new Date(2026, 5, 1), null), { fromMs: day(2026, 2, 17), toMs: day(2026, 3, 22) });
  assert.deepEqual(ramadanWindow(new Date(2030, 11, 30), null), { fromMs: day(2030, 12, 25), toMs: day(2031, 1, 26) }); // 26 Dec 2030 to Eid 24 Jan 2031
  assert.equal(ramadanWindow(new Date(2040, 0, 1), 2040), null);
  assert.ok(ramadanWindow(new Date(2032, 11, 20), null)!.toMs > day(2032, 12, 20)); // the last row has no Eid after it: 30 days on
});

test('Eid and Ramadan words in every spelling reach the date rules', () => {
  const now = new Date(2026, 5, 10);
  const fitr = { fromMs: day(2026, 3, 19), toMs: day(2026, 3, 22) };
  const adha = { fromMs: day(2026, 5, 26), toMs: day(2026, 5, 29) };
  for (const q of ['eid ul fitr', 'Eid-ul-Fitr', 'eidulfitr', 'meethi eid', 'عید الفطر', 'میٹھی عید', 'eid al fitr 2026']) assert.deepEqual(parseReelQuery(q, now).window, fitr, q);
  for (const q of ['eid ul adha', 'bakra eid', 'bakrid', 'عید الاضحی', 'بقر عید', 'eid ul azha', 'eid ul adha 2026']) assert.deepEqual(parseReelQuery(q, now).window, adha, q);
  assert.deepEqual(parseReelQuery('eid', now).window, adha);
  assert.deepEqual(parseReelQuery('عید', now).window, adha);
  assert.deepEqual(parseReelQuery('eid 2026', now).window, fitr); // two Eids in the year: the first
  for (const q of ['ramzan', 'ramadan', 'رمضان', 'Ramazan 2026']) assert.deepEqual(parseReelQuery(q, now).window, { fromMs: day(2026, 2, 17), toMs: day(2026, 3, 22) }, q);
  assert.deepEqual(parseReelQuery('family eid ul adha', now), { words: 'family', window: adha });
  assert.deepEqual(parseReelQuery('eid ul adha 2040', now).window, null); // outside the table: no window
  assert.equal(dateWordEntries().length > 25, true);
});

test('Eid in a year the table lacks falls back to a plain word search', () => {
  const q = parseReelQuery('eid 2040', new Date(2026, 5, 10));
  assert.equal(q.window, null);
  assert.equal(q.words, 'eid 2040');
});

test('a word that means something else is not turned into tea or art', () => {
  // شاہ is "king" (Shah Faisal Mosque); tea is چائے, شای, شاي
  assert.equal(englishQuery('شاہ فیصل مسجد').text.includes('tea'), false);
  assert.equal(englishQuery('شاي').text, 'tea');
  // "fun" is an English word; the Urdu فن still reads as art
  assert.equal(englishQuery('fun at the beach').text, 'fun at beach');
  assert.equal(englishQuery('فن').text, 'art');
});
