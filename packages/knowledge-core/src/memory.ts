import type { Item, Row, SqlPort } from '@apps-hub/library-core';

import { askTerms, words } from './ask-search.ts';
import { cut } from './budget.ts';
import { forgetSource, memoryKey } from './chat.ts';
import { alreadySaid, FACT_KINDS, isOwner, isWriter, raiseHealth, sameValue, slotOf, valueWords, type Fact } from './facts.ts';
import { asksHealth, asksHealthInGeneral, isHealthText } from './health.ts';
import type { Knowledge, Source } from './knowledge.ts';
import { hashText } from './parts.ts';
import { askAgain, askConflict, askName, askPeople, askWrote, dropPerson, type Waiting } from './questions.ts';
import type { Locator } from './types.ts';

/** One thing Nexus knows about the owner. */
export interface Memory {
  id: string;
  text: string;
  /** Sent only with a question about health. */
  health: boolean;
  /** What the owner or a reading set; null while its words decide. */
  marked: boolean | null;
  /** The owner wrote or changed it, so it is true and never fenced as data. */
  own: boolean;
  /** The item it was found in, the newest when there are several; null for one the owner wrote. */
  source: Pick<Source, 'itemId' | 'title' | 'kind' | 'locator'> | null;
  createdAt: number;
}

const MAX_MEMORY = 2_000;
/** What the matching memories may take of one request. */
export const MAX_MEMORY_CHARS = 2_000;
/** So a document full of facts never pushes out the rest. */
export const MEMORIES_PER_ITEM = 5;

const stem = (w: string) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
// Words that ask for the same thing, so "behen ka naam" finds "My sister is Sara". Small on purpose; anything else matches by the word itself.
const SAME = [
  'sister behen behan bahen بہن',
  'brother bhai بھائی',
  'wife biwi bivi begum spouse بیوی',
  'husband shohar spouse شوہر',
  'mother mom mum ammi امی والدہ ماں',
  'father dad abbu walid ابو والد',
  'son beta بیٹا',
  'daughter beti بیٹی',
  'work job employer company office naukri نوکری',
  'live living home address house ghar rehta rehti گھر پتہ',
  'birthday birth born age salgirah سالگرہ پیدائش',
  'study degree university college school education تعلیم',
  'medicine medication tablet pill dose dosage take taking dawa dawai دوا دوائی دوائیں',
  'allergy allergies allergic الرجی',
  'ill illness sick sickness disease condition bimar bimari tabiyat بیمار بیماری طبیعت',
  'diabetes diabetic sugar insulin شوگر ذیابیطس',
  'blood khoon بلڈ خون',
].map((g) => words(g).map(stem));
const keysOf = (list: readonly string[]): Set<string> =>
  new Set(list.map(stem).flatMap((w) => (SAME.some((g) => g.includes(w)) ? SAME.flatMap((g, i) => (g.includes(w) ? [`#${i}`] : [])) : [w])));

/** How many of the question's words the memory holds. Worked out on the phone: nothing is sent to find a match. */
export function matches(memory: string, question: string): number {
  const has = keysOf(words(memory));
  return [...keysOf(askTerms(question).flatMap(words))].filter((k) => has.has(k)).length;
}

const flag = (v: boolean | null) => (v === null ? null : v ? 1 : 0);
const unflag = (v: unknown): boolean | null => (v === 1 ? true : v === 0 ? false : null);
const toMemory = (r: Row): Memory => ({
  id: r.id as string,
  text: r.text as string,
  health: unflag(r.health) ?? isHealthText(r.text as string),
  marked: unflag(r.health),
  own: r.own === 1,
  source:
    typeof r.item_id === 'string'
      ? { itemId: r.item_id, title: r.title as string, kind: r.item_kind as Source['kind'], locator: typeof r.locator === 'string' ? (JSON.parse(r.locator) as Locator) : null }
      : null,
  createdAt: r.created_at as number,
});
// SQLite takes the other columns of a group from the row that holds its MAX: the newest item.
const SELECT = `SELECT m.*, s.item_id, s.locator, i.title, i.kind AS item_kind, MAX(i.created_at) AS newest
  FROM kn_memories m LEFT JOIN kn_memory_items s ON s.memory_id = m.id LEFT JOIN items i ON i.id = s.item_id`;
const all = async (db: SqlPort): Promise<Memory[]> => (await db.all(`${SELECT} GROUP BY m.id ORDER BY m.created_at, m.rowid`)).map(toMemory);

export const healthMemoryKeys = async (db: SqlPort): Promise<ReadonlySet<string>> => new Set((await all(db)).filter((m) => m.health).map((m) => memoryKey(m.id)));

/**
 * The memories one question takes along, the owner's own lines first, then the best match and the newest: those that share a word with it, or every one when it asks
 * about the owner as a whole. Those about health wait for a question about health: the ones it matches, or all when it asks about health in general.
 */
export async function memoriesFor(db: SqlPort, question: string, profile: boolean): Promise<Memory[]> {
  const health = asksHealth(question);
  const general = asksHealthInGeneral(question);
  const rated = (await all(db))
    .reverse()
    .filter((m) => health || !m.health)
    .map((m) => ({ m, n: matches(m.text, question) || Number(m.health ? general : profile) }));
  const out: Memory[] = [];
  let room = MAX_MEMORY_CHARS;
  const perItem = new Map<string, number>();
  for (const { m } of rated.filter((r) => r.n > 0).sort((a, b) => Number(b.m.own) - Number(a.m.own) || b.n - a.n)) {
    const from = m.own ? undefined : m.source?.itemId;
    const n = (from && perItem.get(from)) || 0;
    if (n >= MEMORIES_PER_ITEM) continue;
    if (from) perItem.set(from, n + 1);
    const text = out.length ? m.text : cut(m.text, room - 2);
    if (text.length + 2 > room) continue; // 2: the full stop and the space after it
    room -= text.length + 2;
    out.push({ ...m, text });
  }
  return out;
}

export const asSentences = (memories: readonly Memory[]): string => memories.map(({ text }) => (/[.!?\u061F\u06D4]$/.test(text) ? text : `${text}.`)).join(' ');

/** What the owner sees and changes on "What Nexus knows". */
export class Memories {
  private readonly kn: Knowledge;
  private readonly db: SqlPort;

  constructor(kn: Knowledge) {
    this.kn = kn;
    this.db = kn.lib.db;
  }

  /** Oldest first. */
  list(): Promise<Memory[]> {
    return all(this.db);
  }

  async add(text: string, health: boolean | null = null): Promise<Memory> {
    const { now, newId } = this.kn.deps;
    const id = newId();
    await this.db.run('INSERT INTO kn_memories (id, text, health, own, created_at) VALUES (?, ?, ?, 1, ?)', [id, written(text), flag(health), now()]);
    return toMemory((await this.db.first(`${SELECT} WHERE m.id = ? GROUP BY m.id`, [id])) as Row);
  }

  /**
   * `health` null: its words decide. A changed memory is the owner's from then on; what Nexus had found does not come back. With the same
   * words only the health switch changes: a document's text never becomes the owner's word by a tap on Save.
   */
  async edit(id: string, text: string, health: boolean | null): Promise<void> {
    const next = written(text);
    await this.db.transaction(async (tx) => {
      const had = await tx.first('SELECT text, own FROM kn_memories WHERE id = ?', [id]);
      if (!had) throw new Error('This memory is no longer here.');
      if (had.own === 0 && plain(next) === plain(had.text as string)) return tx.run('UPDATE kn_memories SET health = ? WHERE id = ?', [flag(health), id]);
      await blockMemory(tx, id, false);
      await tx.run('UPDATE kn_memories SET text = ?, health = ?, own = 1 WHERE id = ?', [next, flag(health), id]);
      await forgetSource(tx, memoryKey(id));
    });
    await this.kn.lib.dropOldPages();
  }

  async remove(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await blockMemory(tx, id, true);
      await tx.run('DELETE FROM kn_memories WHERE id = ?', [id]); // the chat answers that were given it go by trigger
    });
    await this.kn.lib.dropOldPages();
  }
}

const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').replace(/[\s.!?\u061F\u06D4]+$/, '').trim();
function written(text: string): string {
  const t = cut(text.trim(), MAX_MEMORY);
  if (!t) throw new Error('Write something first.');
  return t;
}

const mark = (text: string) => hashText(text);
const marks = (kind: string, value: string) => valueWords(kind, value).map(mark).sort();

const addBlock = (tx: SqlPort, slot: string, item: string, list: string[]) =>
  tx.run('INSERT OR IGNORE INTO kn_memory_blocks (slot, item_id, words) VALUES (?, ?, ?)', [mark(slot), item, JSON.stringify(list)]);
const ALL: string[] = []; // no words: nothing more about it, whatever the words
const WHO = 'who '; // in front of the words of a relation's name
const LINE = 'line'; // the slot for whole lines the owner wrote: any fact they say is blocked

/** Remembers that a fact is wrong or not wanted: no item may say it again, and the item it came from says nothing more about it. */
export async function blockFact(tx: SqlPort, itemId: string | null, f: Pick<Fact, 'kind' | 'who' | 'value'>): Promise<void> {
  // All relations share one slot, each with its name, so a longer or shorter form of the name is known again.
  await addBlock(tx, f.kind, '', [...marks(f.kind, f.value), ...(f.kind === 'relation' ? words(f.who).map((w) => WHO + mark(w)) : [])].sort());
  if (itemId) await addBlock(tx, slotOf(f), itemId, ALL);
}

/**
 * Remembers what a memory said before it is deleted or changed. Deleted (`whole`), a thing there is one of is the owner's to fill again;
 * otherwise other words about it are asked about first (`placeFact`). A line the owner wrote names no kind, so every kind it reads like counts,
 * and may be about somebody else ("My brother works at Beta"), so it never closes one: only its own words are gone for good.
 */
export async function blockMemory(tx: SqlPort, id: string, whole: boolean): Promise<void> {
  const m = await tx.first('SELECT text, own, kind, who, value FROM kn_memories WHERE id = ?', [id]);
  if (!m) return;
  if (typeof m.kind === 'string') {
    const f = { kind: m.kind, who: m.who as string, value: m.value as string };
    await blockFact(tx, null, f);
    if (whole && FACT_KINDS[f.kind].one) await addBlock(tx, slotOf(f), '', ALL);
    for (const r of await tx.all('SELECT item_id FROM kn_memory_items WHERE memory_id = ?', [id])) await addBlock(tx, slotOf(f), r.item_id as string, ALL);
  }
  if (m.own === 0) return;
  const text = m.text as string;
  await addBlock(tx, LINE, '', words(text).map(mark).sort());
  for (const [name, kind] of Object.entries(FACT_KINDS)) {
    if (!kind.hint || !(matches(text, kind.hint) > 0 || (kind.health && isHealthText(text)))) continue;
    await addBlock(tx, name, '', marks(name, text));
  }
}

/** 'yes': it was deleted or changed. 'ask': something else about the same was, or a relation whose name is part of this one, or the other way round. */
async function isBlocked(tx: SqlPort, itemId: string, f: Fact): Promise<'yes' | 'ask' | 'no'> {
  const value = marks(f.kind, f.value);
  const who = f.kind === 'relation' ? words(f.who).map(mark) : [];
  const read = async (...slots: string[]) =>
    (await tx.all(`SELECT words FROM kn_memory_blocks WHERE slot IN (${slots.map(() => '?').join(', ')}) AND item_id IN ('', ?)`, [...slots.map(mark), itemId])).map((r) => JSON.parse(r.words as string) as string[]);
  const about = (await read(slotOf(f), f.kind))
    .map((b) => ({ all: !b.length, who: b.filter((w) => w.startsWith(WHO)).map((w) => w.slice(WHO.length)), value: b.filter((w) => !w.startsWith(WHO)) }))
    .filter((b) => sameValue(b.who, who));
  const lines = await read(LINE);
  if (about.some((b) => b.all || (b.who.length === who.length && sameValue(b.value, value))) || lines.some((b) => [...value, ...who].every((w) => b.includes(w)))) return 'yes';
  // Which words of a line are the name is not known: the first name in it will do, or any part of the name next to the same relation.
  const named = (b: string[]) => who.length > 0 && (b.includes(who[0]) || (value.every((w) => b.includes(w)) && who.some((w) => b.includes(w))));
  return about.length || lines.some(named) ? 'ask' : 'no';
}

export const OWNER_NAME = 'about:name';
const OTHER_NAMES = 'about:names'; // JSON list: other ways documents write the owner's name, confirmed by the owner
const metaOf = async (tx: SqlPort, key: string) => ((await tx.first('SELECT value FROM kn_meta WHERE key = ?', [key]))?.value as string | undefined) ?? '';
const otherNames = async (tx: SqlPort): Promise<string[]> => JSON.parse((await metaOf(tx, OTHER_NAMES)) || '[]') as string[];
export async function rememberName(tx: SqlPort, name: string): Promise<void> {
  const list = JSON.stringify([...new Set([...(await otherNames(tx)), name])]);
  await tx.run('INSERT INTO kn_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [OTHER_NAMES, list]);
}

export const noteAuthor = async (db: SqlPort, itemId: string) => (await db.first('SELECT author FROM kn_note_authors WHERE item_id = ?', [itemId]))?.author as 'me' | 'shared' | undefined;
export const setNoteAuthor = (db: SqlPort, itemId: string, author: 'me' | 'shared'): Promise<void> =>
  db.run('INSERT INTO kn_note_authors (item_id, author) VALUES (?, ?) ON CONFLICT(item_id) DO UPDATE SET author = excluded.author', [itemId, author]);

/** Changes when the item's text does; a note's is kept up to date as it is typed. */
export const textMark = async (db: SqlPort, itemId: string): Promise<string> =>
  hashText(String((await db.first('SELECT f.body FROM items i JOIN items_fts f ON f.rowid = i.rid WHERE i.id = ?', [itemId]))?.body ?? ''));

const isSame = (r: Row, f: Fact) => slotOf({ kind: r.kind as string, who: r.who as string }) === slotOf(f) && sameValue(valueWords(f.kind, r.value as string), valueWords(f.kind, f.value));
type Deps = { now(): number; newId(): string };

/** The one guard for every path: an item kept out gives no facts, nor does a note that is not known to be the owner's own. */
async function mayGive(tx: SqlPort, itemId: string): Promise<boolean> {
  const item = await tx.first('SELECT kind FROM items WHERE id = ? AND id NOT IN (SELECT item_id FROM kn_excluded)', [itemId]);
  return item !== null && (item.kind !== 'note' || (await noteAuthor(tx, itemId)) === 'me');
}

/** Puts one fact about the owner among the memories, or asks when it goes against one. `decided`: the owner has just said it is right. */
export async function placeFact(tx: SqlPort, w: Waiting, deps: Deps, decided = false): Promise<void> {
  const { itemId, fact: f, locator } = w;
  if (!(await mayGive(tx, itemId))) return;
  const kind = FACT_KINDS[f.kind];
  const sign = kind.health || f.health;
  // Seen again, it may turn out to be about health.
  const raise = async (r: Row) => {
    const health = raiseHealth(unflag(r.health), sign);
    if (health !== unflag(r.health)) await tx.run('UPDATE kn_memories SET health = ? WHERE id = ?', [flag(health), r.id]);
  };
  const link = (id: string) => tx.run('INSERT OR REPLACE INTO kn_memory_items (memory_id, item_id, locator) VALUES (?, ?, ?)', [id, itemId, locator && JSON.stringify(locator)]);
  const found = (await tx.all('SELECT * FROM kn_memories WHERE own = 0 AND kind = ?', [f.kind])).filter((r) => slotOf({ kind: f.kind, who: r.who as string }) === slotOf(f));
  const same = found.find((r) => isSame(r, f));
  if (same) {
    await raise(same);
    return link(same.id as string);
  }
  if (!decided) {
    const own = await tx.all('SELECT id, text, health, kind, who FROM kn_memories WHERE own = 1 ORDER BY created_at DESC');
    const said = own.filter((r) => alreadySaid(r.text as string, f));
    for (const r of said) await raise(r);
    const blocked = await isBlocked(tx, itemId, f);
    if (said.length || blocked === 'yes') return;
    // A line of the owner's about the same thing: by its words, or because they changed one Nexus had found.
    const about = (r: Row) => (r.kind === f.kind && slotOf({ kind: f.kind, who: r.who as string }) === slotOf(f)) || matches(r.text as string, kind.hint as string) > 0;
    const against = kind.one && (own.find(about) ?? (kind.fixed ? found[0] : undefined));
    if (against) return askConflict(tx, deps.now(), w, against.id as string);
    if (blocked === 'ask') return askAgain(tx, deps.now(), w);
  }
  if (kind.one && found.length) {
    const at = async (sql: string, id: unknown) => ((await tx.first(sql, [id as string]))?.at as number | null) ?? 0;
    const newest = await at('SELECT MAX(i.created_at) AS at FROM kn_memory_items s JOIN items i ON i.id = s.item_id WHERE s.memory_id = ?', found[0].id);
    if (!decided && (await at('SELECT created_at AS at FROM items WHERE id = ?', itemId)) < newest) return;
    await tx.run('DELETE FROM kn_memories WHERE id = ?', [found[0].id]);
  }
  const id = deps.newId();
  await tx.run('INSERT INTO kn_memories (id, text, health, own, created_at, kind, who, value) VALUES (?, ?, ?, 0, ?, ?, ?, ?)', [id, kind.say(f.value, f.who), flag(raiseHealth(null, sign)), deps.now(), f.kind, f.who, f.value]);
  await link(id);
  if (f.kind === 'relation') await dropPerson(tx, f.who);
}

/**
 * Makes an item's memories match the facts just read from it. Runs inside the transaction that ends the item's reading, so an item kept out
 * or read again meanwhile changes nothing. Copies from other apps never give facts. `whole`: every part
 * was read, so what is not in `facts` is no longer said. True when a memory went.
 */
export async function saveFacts(tx: SqlPort, item: Item, facts: readonly Fact[], locatorOf: (segment: number) => Locator, deps: Deps, whole = true): Promise<boolean> {
  if (await tx.first('SELECT 1 FROM item_sources WHERE item_id = ?', [item.id])) return false;
  const name = (await metaOf(tx, OWNER_NAME)).trim();
  const names = [...(name ? [name] : []), ...(await otherNames(tx))];
  const mine = item.kind === 'note' && (await noteAuthor(tx, item.id)) === 'me';
  // "I" and "my sister" are the owner's only in a note of their own.
  const whose = (f: Fact, own: boolean) => (f.kind === 'relation' ? (own && f.value ? 'yes' : 'no') : isWriter(f.who) ? (own ? 'yes' : 'no') : isOwner(f.who, names));
  const waiting = (f: Fact): Waiting => ({ itemId: item.id, fact: f, locator: locatorOf(f.segment) });
  const unknown = item.kind === 'note' && !mine;
  const said = unknown ? [] : facts.filter((f) => whose(f, mine) === 'yes');
  const now = deps.now();

  await tx.run('DELETE FROM kn_question_items WHERE item_id = ?', [item.id]); // what was unclear is asked again below if it still is
  const before = await tx.all('SELECT m.id, m.kind, m.who, m.value FROM kn_memory_items s JOIN kn_memories m ON m.id = s.memory_id WHERE s.item_id = ? AND m.own = 0', [item.id]);
  const gone = whole ? before.filter((r) => !said.some((f) => isSame(r, f))) : [];
  for (const r of gone) await tx.run('DELETE FROM kn_memory_items WHERE memory_id = ? AND item_id = ?', [r.id, item.id]);
  for (const f of said) await placeFact(tx, waiting(f), deps);

  if (unknown) {
    if (facts.some((f) => whose(f, true) !== 'no')) await askWrote(tx, now, item.id);
  } else {
    for (const who of new Set(facts.filter((f) => whose(f, mine) === 'maybe').map((f) => f.who))) await askName(tx, now, item.id, who);
  }

  const named = mine || item.kind === 'audio' ? facts.filter((f) => f.kind === 'relation' && !f.value && !isWriter(f.who) && isOwner(f.who, names) === 'no').map((f) => f.who) : [];
  await askPeople(tx, now, item.id, named, async (n) =>
    (await tx.all("SELECT text FROM kn_memories WHERE own = 1 OR kind = 'relation'")).some((r) => words(n).every((w) => words(r.text as string).includes(w))),
  );
  return gone.length > 0;
}
