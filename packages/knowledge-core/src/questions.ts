import type { SqlPort } from '@apps-hub/library-core';

import { words } from './ask-search.ts';
import { FACT_KINDS, type Fact } from './facts.ts';
import type { Knowledge } from './knowledge.ts';
import { blockFact, blockMemory, placeFact, rememberName, setNoteAuthor, textMark } from './memory.ts';
import { hashText } from './parts.ts';
import type { Locator } from './types.ts';

/** A fact waiting for the owner's answer, with the item that states it. */
export interface Waiting {
  itemId: string;
  fact: Fact;
  locator: Locator;
}
// The items are in kn_question_items. A question holds no facts, which may be old by the time it is answered: the items are read again. Only a
// contradiction has to show one, so it keeps the mark of the text it stood in.
type Body = { kind: 'name'; name: string } | { kind: 'person'; name: string } | { kind: 'wrote' } | ({ kind: 'conflict' | 'again'; text: string } & Waiting);

/** What the owner sees. */
export interface Question {
  key: string;
  text: string;
  options: { id: string; label: string }[];
  /** They may also answer in their own words. */
  write?: true;
}
export type Reply = string | { text: string };

/** Shown at a time, so the page never turns into a form. The rest wait their turn, so nothing has to be read again to ask. */
export const MAX_OPEN = 5;
const OFF = 'questions_off';
const PEOPLE = 3; // named in this many notes or recordings before Nexus asks who it is

export const questionsOff = async (db: SqlPort): Promise<boolean> => (await db.first('SELECT value FROM kn_meta WHERE key = ?', [OFF]))?.value === '1';

// What was read of an item stays while a question about it waits, so the answer sends nothing again. Only of items read to the end: any other needs it for Try again.
const KEPT = "DELETE FROM kn_parts WHERE job = 'ideas' AND item_id IN (SELECT item_id FROM kn_jobs WHERE status = 'done' AND facts = 1)";

/** One that was answered or skipped keeps its key without the words, so it is never asked again. */
async function put(tx: SqlPort, now: number, key: string, body: Body, items: readonly string[], memoryId: string | null = null): Promise<void> {
  const had = await tx.first('SELECT body FROM kn_questions WHERE key = ?', [key]);
  if (had ? had.body === null : await questionsOff(tx)) return;
  await tx.run(
    `INSERT INTO kn_questions (key, body, memory_id, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET body = excluded.body, memory_id = excluded.memory_id`,
    [key, JSON.stringify(body), memoryId, now],
  );
  for (const item of items) await tx.run('INSERT OR IGNORE INTO kn_question_items (key, item_id) VALUES (?, ?)', [key, item]);
}

const nameKey = (name: string) => `name ${hashText(words(name).join(' '))}`;
const personKey = (name: string) => `person ${hashText(words(name).join(' '))}`;

export const askName = (tx: SqlPort, now: number, itemId: string, name: string): Promise<void> => put(tx, now, nameKey(name), { kind: 'name', name }, [itemId]);

/** Nobody knows who wrote the note: "I" in it is the owner, or whoever sent it. */
export const askWrote = (tx: SqlPort, now: number, itemId: string): Promise<void> => put(tx, now, `wrote ${itemId}`, { kind: 'wrote' }, [itemId]);

/** Whether the owner can say who wrote the note: 'later' while questions are off, 'never' once they skipped it. */
export const mayAskWrote = async (db: SqlPort, itemId: string): Promise<'yes' | 'later' | 'never'> =>
  (await db.first('SELECT 1 FROM kn_questions WHERE key = ? AND body IS NULL', [`wrote ${itemId}`])) ? 'never' : (await questionsOff(db)) ? 'later' : 'yes';

/** `memoryId`: what it goes against. */
export const askConflict = async (tx: SqlPort, now: number, w: Waiting, memoryId: string): Promise<void> =>
  put(tx, now, `conflict ${hashText(`${w.fact.kind} ${words(w.fact.value).join(' ')} ${memoryId}`)}`, { kind: 'conflict', text: await textMark(tx, w.itemId), ...w }, [w.itemId], memoryId);

/** The owner deleted or changed something else about the same, so it is not filled in again without them. */
export const askAgain = async (tx: SqlPort, now: number, w: Waiting): Promise<void> =>
  put(tx, now, `again ${hashText(`${w.fact.kind} ${words(`${w.fact.who} ${w.fact.value}`).join(' ')}`)}`, { kind: 'again', text: await textMark(tx, w.itemId), ...w }, [w.itemId]);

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
      `SELECT q.key, q.body, m.text, m.own,
         (SELECT i.title FROM kn_question_items s JOIN items i ON i.id = s.item_id WHERE s.key = q.key ORDER BY i.created_at LIMIT 1) AS item, (SELECT i.title FROM kn_memory_items s JOIN items i ON i.id = s.item_id WHERE s.memory_id = m.id ORDER BY i.created_at DESC LIMIT 1) AS title
       FROM kn_questions q LEFT JOIN kn_memories m ON m.id = q.memory_id WHERE q.body IS NOT NULL ORDER BY q.created_at, q.rowid LIMIT ${MAX_OPEN}`,
    );
    return rows.map((r): Question => {
        const body = JSON.parse(r.body as string) as Body;
        const key = r.key as string;
        if (body.kind === 'name') {
          return { key, text: `Is “${body.name}” in “${r.item as string}” you?`, options: [{ id: 'yes', label: 'Yes, that is me' }, { id: 'no', label: 'No' }] };
        }
        if (body.kind === 'wrote') {
          return { key, text: `Did you write “${r.item as string}” yourself? Then “I” in it is you.`, options: [{ id: 'yes', label: 'Yes, I wrote it' }, { id: 'no', label: 'No' }] };
        }
        if (body.kind === 'person') return { key, text: `Who is ${body.name} to you?`, options: Object.entries(PLACES).map(([id, p]) => ({ id, label: p.label })), write: true };
        const other = FACT_KINDS[body.fact.kind].say(body.fact.value, body.fact.who);
        if (body.kind === 'again') {
          return { key, text: `You deleted or changed something like this. “${r.item as string}” says: ${other}. Should Nexus remember it?`, options: [{ id: 'yes', label: 'Yes, remember it' }, { id: 'no', label: 'No' }] };
        }
        const mine = r.own === 1;
        return {
          key,
          text: `${mine ? 'You wrote' : `“${r.title as string}” says`}: ${r.text as string}. “${r.item as string}” says: ${other}. Which is right?`,
          // Something that is so for good has one right answer; the owner's own line may be about somebody else.
          options: [{ id: 'keep', label: r.text as string }, { id: 'other', label: other }, ...(mine ? [{ id: 'both', label: 'Both' }] : [])],
        };
    });
  }

  /** An option's id, or the owner's own words where the question allows them. An answer about an item sends it to be read again. */
  async answer(key: string, reply: Reply): Promise<void> {
    await this.close(key, async (tx, body, items, memoryId) => {
      const { deps } = this.kn;
      if (body.kind === 'name') {
        if (reply !== 'yes') return [];
        await rememberName(tx, body.name);
        return items;
      }
      if (body.kind === 'wrote') {
        await setNoteAuthor(tx, items[0], reply === 'yes' ? 'me' : 'shared');
        if (reply === 'yes') return items;
        for (const table of ['kn_memory_items', 'kn_question_items', 'kn_people']) await tx.run(`DELETE FROM ${table} WHERE item_id = ?`, [items[0]]);
        return [];
      }
      if (body.kind === 'person') {
        const typed = typeof reply === 'object' ? reply.text.trim() : '';
        const text = typed ? `My ${typed} is ${body.name}` : typeof reply === 'string' ? PLACES[reply]?.say(body.name) : undefined;
        if (text) await tx.run('INSERT INTO kn_memories (id, text, own, created_at) VALUES (?, ?, 1, ?)', [deps.newId(), text.slice(0, 500), deps.now()]);
        return [];
      }
      if (reply === 'keep' || reply === 'no') {
        await blockFact(tx, body.itemId, body.fact);
        return [];
      }
      if (body.text !== (await textMark(tx, body.itemId))) {
        await tx.run('DELETE FROM kn_questions WHERE key = ?', [key]); // the item says something else by now: it is read again, and asked about again if need be
        return items;
      }
      if (reply === 'other' && memoryId) {
        await blockMemory(tx, memoryId, false);
        await tx.run('DELETE FROM kn_memories WHERE id = ?', [memoryId]);
      }
      if (reply === 'other' || reply === 'both' || reply === 'yes') await placeFact(tx, body, deps, true);
      return [];
    });
  }

  skip(key: string): Promise<void> {
    return this.close(key, async () => []);
  }

  /** `act` answers the items to read again. */
  private async close(key: string, act: (tx: SqlPort, body: Body, items: string[], memoryId: string | null) => Promise<string[]>): Promise<void> {
    await this.db.transaction(async (tx) => {
      const row = await tx.first('SELECT body, memory_id FROM kn_questions WHERE key = ? AND body IS NOT NULL', [key]);
      if (!row) return;
      const items = (await tx.all('SELECT item_id FROM kn_question_items WHERE key = ?', [key])).map((r) => r.item_id as string);
      await tx.run('UPDATE kn_questions SET body = NULL WHERE key = ?', [key]);
      await tx.run('DELETE FROM kn_question_items WHERE key = ?', [key]);
      await this.kn.readAgain(await act(tx, JSON.parse(row.body as string) as Body, items, row.memory_id as string | null), tx);
      await tx.run(`${KEPT} AND item_id NOT IN (SELECT item_id FROM kn_question_items)`);
    });
    await this.kn.lib.dropOldPages();
  }

  async isOn(): Promise<boolean> {
    return !(await questionsOff(this.db));
  }

  /** Off also clears what is waiting; those may be asked again once it is on. */
  async setOn(on: boolean): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run('INSERT INTO kn_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [OFF, on ? '0' : '1']);
      if (on) return;
      await tx.run(KEPT);
      // A note nobody knows who wrote gave nothing yet, so it is not done.
      await tx.run("UPDATE kn_jobs SET facts = NULL WHERE facts = 1 AND item_id IN (SELECT item_id FROM kn_question_items WHERE key LIKE 'wrote %')");
      await tx.run('DELETE FROM kn_questions WHERE body IS NOT NULL');
    });
    await this.kn.lib.dropOldPages();
  }
}
