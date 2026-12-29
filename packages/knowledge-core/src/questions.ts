import type { SqlPort } from '@apps-hub/library-core';

import { words } from './ask-search.ts';
import { FACT_KINDS, type Fact } from './facts.ts';
import type { Knowledge } from './knowledge.ts';
import { blockFact, blockMemory, placeFact, rememberName } from './memory.ts';
import { hashText } from './parts.ts';
import type { Locator } from './types.ts';

/** A fact waiting for the owner's answer, with the item that states it. */
export interface Waiting {
  itemId: string;
  fact: Fact;
  locator: Locator;
}
type Body =
  | { kind: 'name'; name: string; facts: Waiting[] }
  /** The memory it goes against is kn_questions.memory_id. */
  | ({ kind: 'conflict' } & Waiting)
  | { kind: 'person'; name: string };

/** What the owner sees. */
export interface Question {
  key: string;
  text: string;
  options: { id: string; label: string }[];
  /** They may also answer in their own words. */
  write?: true;
}
export type Reply = string | { text: string };

/** So the page never turns into a form. */
export const MAX_OPEN = 5;
const OFF = 'questions_off';
const PEOPLE = 3; // named in this many notes or recordings before Nexus asks who it is

const isOff = async (db: SqlPort) => (await db.first('SELECT value FROM kn_meta WHERE key = ?', [OFF]))?.value === '1';

/** One that was answered or skipped keeps its key without the words, so it is never asked again. */
async function put(tx: SqlPort, now: number, key: string, body: Body, items: readonly string[], memoryId: string | null = null): Promise<void> {
  const had = await tx.first('SELECT body FROM kn_questions WHERE key = ?', [key]);
  if (had ? had.body === null : (await isOff(tx)) || ((await tx.first('SELECT COUNT(*) AS n FROM kn_questions WHERE body IS NOT NULL'))?.n as number) >= MAX_OPEN) return;
  await tx.run(
    `INSERT INTO kn_questions (key, body, memory_id, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET body = excluded.body, memory_id = excluded.memory_id`,
    [key, JSON.stringify(body), memoryId, now],
  );
  for (const item of items) await tx.run('INSERT OR IGNORE INTO kn_question_items (key, item_id) VALUES (?, ?)', [key, item]);
}

const nameKey = (name: string) => `name ${hashText(words(name).join(' '))}`;
const personKey = (name: string) => `person ${hashText(words(name).join(' '))}`;

export async function askName(tx: SqlPort, now: number, itemId: string, name: string, facts: readonly Waiting[]): Promise<void> {
  const had = await tx.first('SELECT body FROM kn_questions WHERE key = ?', [nameKey(name)]);
  const others = typeof had?.body === 'string' ? (JSON.parse(had.body) as Body & { kind: 'name' }).facts.filter((w) => w.itemId !== itemId) : [];
  await put(tx, now, nameKey(name), { kind: 'name', name, facts: [...others, ...facts] }, [itemId]);
}

export const askConflict = (tx: SqlPort, now: number, w: Waiting, memoryId: string): Promise<void> =>
  put(tx, now, `conflict ${hashText(`${w.fact.kind} ${words(w.fact.value).join(' ')} ${memoryId}`)}`, { kind: 'conflict', ...w }, [w.itemId], memoryId);

/** Notes who an item names without saying who they are to the owner, and asks once they come up often enough. `known`: names whose place is clear. */
export async function askPeople(tx: SqlPort, now: number, itemId: string, names: readonly string[], known: (name: string) => Promise<boolean>): Promise<void> {
  await tx.run('DELETE FROM kn_people WHERE item_id = ?', [itemId]);
  for (const name of names) {
    const norm = words(name).join(' ');
    await tx.run('INSERT OR IGNORE INTO kn_people (norm, item_id) VALUES (?, ?)', [norm, itemId]);
    const items = (await tx.all('SELECT item_id FROM kn_people WHERE norm = ?', [norm])).map((r) => r.item_id as string);
    if (items.length >= PEOPLE && !(await known(name))) await put(tx, now, personKey(name), { kind: 'person', name }, items);
  }
}
export const dropPerson = (tx: SqlPort, name: string): Promise<void> => tx.run('DELETE FROM kn_questions WHERE key = ? AND body IS NOT NULL', [personKey(name)]);

const PLACES: Record<string, { label: string; say(name: string): string }> = {
  family: { label: 'Family', say: (n) => `${n} is in my family` },
  friend: { label: 'Friend', say: (n) => `${n} is my friend` },
  colleague: { label: 'Colleague', say: (n) => `${n} is my colleague` },
};

/** The short list on "What Nexus knows": never a pop-up, never a notification. */
export class Questions {
  private readonly kn: Knowledge;
  private readonly db: SqlPort;

  constructor(kn: Knowledge) {
    this.kn = kn;
    this.db = kn.lib.db;
  }

  async open(): Promise<Question[]> {
    const rows = await this.db.all(
      `SELECT q.key, q.body, m.text, m.own, (SELECT i.title FROM kn_memory_items s JOIN items i ON i.id = s.item_id WHERE s.memory_id = m.id ORDER BY i.created_at DESC LIMIT 1) AS title
       FROM kn_questions q LEFT JOIN kn_memories m ON m.id = q.memory_id WHERE q.body IS NOT NULL ORDER BY q.created_at, q.rowid`,
    );
    const titleOf = async (itemId: string) => ((await this.db.first('SELECT title FROM items WHERE id = ?', [itemId]))?.title as string | undefined) ?? '';
    return Promise.all(
      rows.map(async (r): Promise<Question> => {
        const body = JSON.parse(r.body as string) as Body;
        const key = r.key as string;
        if (body.kind === 'name') {
          return { key, text: `Is “${body.name}” in “${await titleOf(body.facts[0].itemId)}” you?`, options: [{ id: 'yes', label: 'Yes, that is me' }, { id: 'no', label: 'No' }] };
        }
        if (body.kind === 'person') return { key, text: `Who is ${body.name} to you?`, options: Object.entries(PLACES).map(([id, p]) => ({ id, label: p.label })), write: true };
        const other = FACT_KINDS[body.fact.kind].say(body.fact.value, body.fact.who);
        const mine = r.own === 1;
        return {
          key,
          text: `${mine ? 'You wrote' : `“${r.title as string}” says`}: ${r.text as string}. “${await titleOf(body.itemId)}” says: ${other}. Which is right?`,
          // Something that is so for good has one right answer; the owner's own line may be about somebody else.
          options: [{ id: 'keep', label: r.text as string }, { id: 'other', label: other }, ...(mine ? [{ id: 'both', label: 'Both' }] : [])],
        };
      }),
    );
  }

  /** An option's id, or the owner's own words where the question allows them. */
  async answer(key: string, reply: Reply): Promise<void> {
    await this.close(key, async (tx, body, memoryId) => {
      const { deps } = this.kn;
      if (body.kind === 'name') {
        if (reply !== 'yes') return;
        await rememberName(tx, body.name);
        for (const w of body.facts) await placeFact(tx, w, deps);
      } else if (body.kind === 'person') {
        const typed = typeof reply === 'object' ? reply.text.trim() : '';
        const text = typed ? `My ${typed} is ${body.name}` : typeof reply === 'string' ? PLACES[reply]?.say(body.name) : undefined;
        if (text) await tx.run('INSERT INTO kn_memories (id, text, own, created_at) VALUES (?, ?, 1, ?)', [deps.newId(), text.slice(0, 500), deps.now()]);
      } else if (reply === 'keep') {
        await blockFact(tx, body.itemId, body.fact);
      } else if (reply === 'both') {
        await placeFact(tx, body, deps, true);
      } else if (reply === 'other' && memoryId) {
        await blockMemory(tx, memoryId);
        await tx.run('DELETE FROM kn_memories WHERE id = ?', [memoryId]);
        await placeFact(tx, body, deps, true);
      }
    });
  }

  skip(key: string): Promise<void> {
    return this.close(key, async () => {});
  }

  private async close(key: string, act: (tx: SqlPort, body: Body, memoryId: string | null) => Promise<void>): Promise<void> {
    await this.db.transaction(async (tx) => {
      const row = await tx.first('SELECT body, memory_id FROM kn_questions WHERE key = ? AND body IS NOT NULL', [key]);
      if (!row) return;
      await tx.run('UPDATE kn_questions SET body = NULL WHERE key = ?', [key]);
      await tx.run('DELETE FROM kn_question_items WHERE key = ?', [key]);
      await act(tx, JSON.parse(row.body as string) as Body, row.memory_id as string | null);
    });
    await this.kn.lib.dropOldPages();
  }

  async isOn(): Promise<boolean> {
    return !(await isOff(this.db));
  }

  /** Off also clears what is waiting; those may be asked again once it is on. */
  async setOn(on: boolean): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run('INSERT INTO kn_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [OFF, on ? '0' : '1']);
      if (!on) await tx.run('DELETE FROM kn_questions WHERE body IS NOT NULL');
    });
    await this.kn.lib.dropOldPages();
  }
}
