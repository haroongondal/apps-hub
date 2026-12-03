import { foldWord } from './query-words.ts';

// Date words in Urdu, Arabic and Roman Urdu, turned into the English words the date rules in reel.ts already read.
// "kal" means yesterday or tomorrow; a photo search only looks back, so it is read as yesterday.
// "hafta" is both a week and Saturday, so it is left out rather than guessed.
const ENTRIES: string[] = [
  // Not a date: "sal girah" (birthday) holds "sal" (year), so the phrase is kept whole for the photo words.
  'salgirah|sal girah|saal girah|سال گرہ',
  // Not a date either: "Eid milad" stays whole, so the photo words read it (query-words.ts) instead of the Eid rule.
  'عید میلاد|عید میلاد|عيد ميلاد',
  'january|جنوری|janwari|janvari|janwary',
  'february|فروری|farwari|farvari|farwary',
  'march|مارچ|maarch',
  'april|اپریل|aprail|apral|aprel',
  'may|مئی|مئ|مےی',
  'june|جون|joon',
  'july|جولائی|julai|jolai|julae|jolaee',
  'august|اگست|agast|agust',
  'september|ستمبر|sitambar|sitamber|situmbar|setambar',
  'october|اکتوبر|aktubar|aktoobar|aktobar',
  'november|نومبر|navambar|nawambar|numbar|nuwambar',
  'december|دسمبر|disambar|dismbar|disambr',
  'monday|پیر|peer|pir|somwar|isnain|اثنین',
  'tuesday|منگل|mangal|mangl|منگل',
  'wednesday|بدھ|budh|budhwar|بدھ',
  'thursday|جمعرات|jumeraat|jumerat|jumerat|khamis|خمیس',
  'friday|جمعہ|جمعة|جمعہ مبارک|jumma|juma|jumah|jummah|jumaa|jumma mubarak|juma mubarak',
  'saturday|سبت|sanichar|sanivar|sanichar',
  'sunday|اتوار|itwar|itwaar|ittwar|ahad|احد',
  'today|آج|aaj|aj',
  'yesterday|کل|kal|guzishta kal|guzashta kal',
  'last|پچھلے|پچھلا|پچھلی|گزشتہ|pichle|pichlay|pichla|pichli|pichhle|pichhla|pichhli|guzishta|guzashta|beeta|beete',
  'this weekend|اس ویک اینڈ|is weekend|is week end|اس ہفتے کے آخر',
  'weekend|ویک اینڈ|week end',
  'month|مہینہ|مہینے|مہینہ|mahina|mahine|mahinay|maheena|maheene',
  'year|سال|saal|sal',
  'this month|اس مہینے|is mahine|is mahinay|is maheene',
  'this year|اس سال|is saal|is sal',
  'eid ul fitr|عید الفطر|عیدالفطر|عید الفطر المبارک|eid ul fitr|eid-ul-fitr|eidulfitr|eid al fitr|eid e fitr|eid fitr|meethi eid|mithi eid|میٹھی عید|chhoti eid|choti eid|چھوٹی عید',
  'eid ul adha|عید الاضحی|عیدالاضحی|عید الأضحى|eid ul azha|eid ul adha|eidulazha|eidul adha|eid al adha|eid al azha|eid e qurban|eid qurban|bakra eid|bakrid|bakr eid|بقر عید|بکرا عید|bari eid|بڑی عید',
  'eid|عید|عيد|eid|eed|eid mubarak|عید مبارک',
  'ramadan|رمضان|رمضان المبارک|ramzan|ramazan|ramadhan|ramzaan|رمزان|ramazaan',
];

const MAP = new Map<string, string>();
for (const line of ENTRIES) {
  const [english, ...variants] = line.split('|');
  for (const v of variants) {
    const key = foldWord(v).replace(/\s+/gu, ' ').trim();
    if (key && !MAP.has(key)) MAP.set(key, english);
  }
}

export const DATE_WORD_COUNT = MAP.size;
export function dateWordEntries(): string[] { return ENTRIES; }

/** Replaces Urdu, Arabic and Roman Urdu date words with their English words; every other word stays as it is. */
export function englishDateWords(text: string): string {
  const spaced = text
    .replace(/(?<=\p{L})-(?=\p{L})/gu, ' ')
    .replace(/[،؛؟۔]/gu, ' ');
  const words = foldWord(spaced).split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    let hit: string | undefined;
    let used = 1;
    for (let n = Math.min(3, words.length - i); n >= 1 && hit === undefined; n--) {
      hit = MAP.get(words.slice(i, i + n).join(' '));
      if (hit !== undefined) used = n;
    }
    out.push(hit ?? words[i]);
    i += used;
  }
  return out.join(' ');
}
