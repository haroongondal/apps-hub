import type { Item, Row, SqlPort } from '@apps-hub/library-core';

import { askTerms, words } from './ask-search.ts';
import { cut } from './budget.ts';
import { forgetSource, memoryKey } from './chat.ts';
import { alreadySaid, FACT_KINDS, isOwner, isWriter, sameValue, slotOf, valueWords, type Fact } from './facts.ts';
import type { Knowledge, Source } from './knowledge.ts';
import { hashText } from './parts.ts';
import { askConflict, askName, askPeople, dropPerson, type Waiting } from './questions.ts';
import type { Locator } from './types.ts';

/** One thing Nexus knows about the owner. */
export interface Memory {
  id: string;
  text: string;
  /** Sent only with a question about health. */
  health: boolean;
  /** The owner wrote or changed it, so it is true and never fenced as data. */
  own: boolean;
  /** The item it was found in, the newest when there are several; null for one the owner wrote. */
  source: Pick<Source, 'itemId' | 'title' | 'kind' | 'locator'> | null;
  createdAt: number;
}

const MAX_MEMORY = 2_000;
/** What the matching memories may take of one request. */
export const MAX_MEMORY_CHARS = 2_000;


// Whole words and beginnings of words that make a text about health: English, Roman Urdu and Urdu. The owner can overrule it for one memory.
const HEALTH = new Set(
  words(
    `health healthy ill illness illnesses sick sickness disease diseases doctor doctors dr hospital clinic medicine medicines medication tablet tablets pill pills dose dosage
    blood sugar insulin bp pain fever cancer asthma cholesterol heart kidney kidneys liver surgery surgeon operation dentist therapy therapist anxiety injection symptom symptoms lab weight
    sehat bukhar dard ilaj aspatal hospital mareez khoon
    صحت دوا دوائی دوائیں ڈاکٹر شوگر بخار درد علاج ہسپتال اسپتال الرجی خون مریض ذیابیطس`,
  ),
);
const HEALTH_START = ['allerg', 'diabet', 'diagnos', 'prescri', 'vaccin', 'pregnan', 'depress', 'disab', 'bimar', 'beemar', 'dawa', ...words('بیمار')];
export const isHealthText = (text: string): boolean => words(text).some((w) => HEALTH.has(w) || HEALTH_START.some((s) => w.startsWith(s)));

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
].map(words);
const stem = (w: string) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const keysOf = (list: readonly string[]): Set<string> =>
  new Set(list.map(stem).flatMap((w) => (SAME.some((g) => g.includes(w)) ? SAME.flatMap((g, i) => (g.includes(w) ? [`#${i}`] : [])) : [w])));

/** How many of the question's words the memory holds. Worked out on the phone: nothing is sent to find a match. */
export function matches(memory: string, question: string): number {
  const has = keysOf(words(memory));
  return [...keysOf(askTerms(question).flatMap(words))].filter((k) => has.has(k)).length;
}

const toMemory = (r: Row): Memory => ({
  id: r.id as string,
  text: r.text as string,
  health: r.health === null ? isHealthText(r.text as string) : r.health === 1,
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

/**
 * The memories one question takes along, best match first and then newest: those that share a word with it, or every one when it asks
 * about the owner as a whole. Those about health wait for a question about health; one that names none of them ("what illnesses do I have?") takes them all.
 */
export async function memoriesFor(db: SqlPort, question: string, profile: boolean): Promise<Memory[]> {
  const health = isHealthText(question);
  const rated = (await all(db)).reverse().filter((m) => health || !m.health).map((m) => ({ m, n: profile ? 1 : matches(m.text, question) }));
  if (health && !rated.some((r) => r.m.health && r.n > 0)) for (const r of rated) if (r.m.health) r.n = 1;
  const out: Memory[] = [];
  let room = MAX_MEMORY_CHARS;
  for (const { m } of rated.filter((r) => r.n > 0).sort((a, b) => b.n - a.n)) {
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

  /** `health` null: its words decide. A changed memory is the owner's from then on; what Nexus had found does not come back. */
  async edit(id: string, text: string, health: boolean | null): Promise<void> {
    const next = written(text);
    await this.db.transaction(async (tx) => {
      if (!(await tx.first('SELECT 1 FROM kn_memories WHERE id = ?', [id]))) throw new Error('This memory is no longer here.');
      await blockMemory(tx, id);
      await tx.run('UPDATE kn_memories SET text = ?, health = ?, own = 1 WHERE id = ?', [next, flag(health), id]);
      await forgetSource(tx, memoryKey(id));
    });
    await this.kn.lib.dropOldPages();
  }

  async remove(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await blockMemory(tx, id);
      await tx.run('DELETE FROM kn_memories WHERE id = ?', [id]); // the chat answers that were given it go by trigger
    });
    await this.kn.lib.dropOldPages();
  }
}

const flag = (v: boolean | null) => (v === null ? null : v ? 1 : 0);
function written(text: string): string {
  const t = cut(text.trim(), MAX_MEMORY);
  if (!t) throw new Error('Write something first.');
  return t;
}

const mark = (text: string) => hashText(text);
const marks = (kind: string, value: string) => valueWords(kind, value).map(mark).sort();

const addBlock = (tx: SqlPort, slot: string, item: string, list: string[]) =>
  tx.run('INSERT OR IGNORE INTO kn_memory_blocks (slot, item_id, words) VALUES (?, ?, ?)', [mark(slot), item, JSON.stringify(list)]);

/** Remembers that a fact is wrong or not wanted: no item may say it again, and the item it came from says nothing more about it. */
export async function blockFact(tx: SqlPort, itemId: string | null, f: Pick<Fact, 'kind' | 'who' | 'value'>): Promise<void> {
  await addBlock(tx, slotOf(f), '', marks(f.kind, f.value));
  if (itemId) await addBlock(tx, slotOf(f), itemId, []);
}

/** The same for a memory Nexus found, and every item it came from. One the owner wrote has nothing to block. */
export async function blockMemory(tx: SqlPort, id: string): Promise<void> {
  const m = await tx.first('SELECT kind, who, value FROM kn_memories WHERE id = ?', [id]);
  if (typeof m?.kind !== 'string') return;
  const f = { kind: m.kind, who: m.who as string, value: m.value as string };
  await blockFact(tx, null, f);
  for (const r of await tx.all('SELECT item_id FROM kn_memory_items WHERE memory_id = ?', [id])) await addBlock(tx, slotOf(f), r.item_id as string, []);
}

async function isBlocked(tx: SqlPort, itemId: string, f: Fact): Promise<boolean> {
  const list = marks(f.kind, f.value);
  const rows = await tx.all("SELECT item_id, words FROM kn_memory_blocks WHERE slot = ? AND item_id IN ('', ?)", [mark(slotOf(f)), itemId]);
  return rows.some((r) => r.item_id !== '' || sameValue(JSON.parse(r.words as string) as string[], list));
}

export const OWNER_NAME = 'about:name';
const OTHER_NAMES = 'about:names'; // JSON list: other ways documents write the owner's name, confirmed by the owner
const metaOf = async (tx: SqlPort, key: string) => ((await tx.first('SELECT value FROM kn_meta WHERE key = ?', [key]))?.value as string | undefined) ?? '';
const otherNames = async (tx: SqlPort): Promise<string[]> => JSON.parse((await metaOf(tx, OTHER_NAMES)) || '[]') as string[];
export async function rememberName(tx: SqlPort, name: string): Promise<void> {
  const list = JSON.stringify([...new Set([...(await otherNames(tx)), name])]);
  await tx.run('INSERT INTO kn_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [OTHER_NAMES, list]);
}

const isSame = (r: Row, f: Fact) => slotOf({ kind: r.kind as string, who: r.who as string }) === slotOf(f) && sameValue(valueWords(f.kind, r.value as string), valueWords(f.kind, f.value));
type Deps = { now(): number; newId(): string };

/** Puts one fact about the owner among the memories, or asks when it goes against one. `decided`: the owner has just said it is right. */
export async function placeFact(tx: SqlPort, w: Waiting, deps: Deps, decided = false): Promise<void> {
  const { itemId, fact: f, locator } = w;
  if (await isBlocked(tx, itemId, f)) return;
  const kind = FACT_KINDS[f.kind];
  const link = (id: string) => tx.run('INSERT OR REPLACE INTO kn_memory_items (memory_id, item_id, locator) VALUES (?, ?, ?)', [id, itemId, locator && JSON.stringify(locator)]);
  const found = (await tx.all('SELECT * FROM kn_memories WHERE own = 0 AND kind = ?', [f.kind])).filter((r) => slotOf({ kind: f.kind, who: r.who as string }) === slotOf(f));
  const same = found.find((r) => isSame(r, f));
  if (same) return link(same.id as string);
  if (!decided) {
    const own = await tx.all('SELECT id, text FROM kn_memories WHERE own = 1 ORDER BY created_at DESC');
    if (own.some((r) => alreadySaid(r.text as string, f))) return;
    const against = kind.one && (own.find((r) => matches(r.text as string, kind.hint as string) > 0) ?? (kind.fixed ? found[0] : undefined));
    if (against) return askConflict(tx, deps.now(), w, against.id as string);
  }
  if (kind.one && found.length) {
    const at = async (sql: string, id: unknown) => ((await tx.first(sql, [id as string]))?.at as number | null) ?? 0;
    const newest = await at('SELECT MAX(i.created_at) AS at FROM kn_memory_items s JOIN items i ON i.id = s.item_id WHERE s.memory_id = ?', found[0].id);
    if (!decided && (await at('SELECT created_at AS at FROM items WHERE id = ?', itemId)) < newest) return;
    await tx.run('DELETE FROM kn_memories WHERE id = ?', [found[0].id]);
  }
  const id = deps.newId();
  await tx.run('INSERT INTO kn_memories (id, text, health, own, created_at, kind, who, value) VALUES (?, ?, ?, 0, ?, ?, ?, ?)', [id, kind.say(f.value, f.who), kind.health ? 1 : null, deps.now(), f.kind, f.who, f.value]);
  await link(id);
  if (f.kind === 'relation') await dropPerson(tx, f.who);
}

/**
 * Makes an item's memories match the facts just read from it. Runs inside the transaction that ends the item's reading, so an item kept out
 * or read again meanwhile changes nothing. Copies from other apps never give facts.
 */
export async function saveFacts(tx: SqlPort, item: Item, facts: readonly Fact[], locatorOf: (segment: number) => Locator, deps: Deps): Promise<void> {
  if (await tx.first('SELECT 1 FROM item_sources WHERE item_id = ?', [item.id])) return;
  const name = (await metaOf(tx, OWNER_NAME)).trim();
  const names = [...(name ? [name] : []), ...(await otherNames(tx))];
  const note = item.kind === 'note';
  // "I" and "my sister" are the owner's only in a note of their own.
  const whose = (f: Fact) => (f.kind === 'relation' ? (note && f.value ? 'yes' : 'no') : isWriter(f.who) ? (note ? 'yes' : 'no') : isOwner(f.who, names));
  const waiting = (f: Fact): Waiting => ({ itemId: item.id, fact: f, locator: locatorOf(f.segment) });
  const said = facts.filter((f) => whose(f) === 'yes');

  const before = await tx.all('SELECT m.id, m.kind, m.who, m.value FROM kn_memory_items s JOIN kn_memories m ON m.id = s.memory_id WHERE s.item_id = ? AND m.own = 0', [item.id]);
  for (const r of before) if (!said.some((f) => isSame(r, f))) await tx.run('DELETE FROM kn_memory_items WHERE memory_id = ? AND item_id = ?', [r.id, item.id]);
  for (const f of said) await placeFact(tx, waiting(f), deps);

  const maybe = facts.filter((f) => whose(f) === 'maybe');
  for (const who of new Set(maybe.map((f) => f.who))) await askName(tx, deps.now(), item.id, who, maybe.filter((f) => f.who === who).map(waiting));

  const named = note || item.kind === 'audio' ? facts.filter((f) => f.kind === 'relation' && !f.value && !isWriter(f.who) && isOwner(f.who, names) === 'no').map((f) => f.who) : [];
  await askPeople(tx, deps.now(), item.id, named, async (n) =>
    (await tx.all("SELECT text FROM kn_memories WHERE own = 1 OR kind = 'relation'")).some((r) => words(n).every((w) => words(r.text as string).includes(w))),
  );
}
