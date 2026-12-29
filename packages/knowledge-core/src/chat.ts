import type { SqlPort } from '@apps-hub/library-core';

import { cut } from './budget.ts';
import type { AskReply, Knowledge } from './knowledge.ts';
import { plainAnswer } from './profile.ts';

/** A question asked before in this chat; `answer` is null when it got none, or when an item it used is gone. */
export interface EarlierTurn {
  question: string;
  answer: AskReply | null;
}
/** What a later question sends of an earlier one. */
export interface Said {
  question: string;
  answer: string;
}

// Of the 12,000 characters one Ask may send (budget.ts), earlier turns take at most a quarter.
export const MAX_TURNS_SENT = 6;
export const MAX_TALK_CHARS = 3_000;
export const MAX_QUESTION = 400;
const MAX_ANSWER = 600;

export const saidLine = (s: Said): string => `Question: ${s.question}\nAnswer: ${s.answer}`;

/** The newest answered turns that fit, oldest first. The old source numbers go: they mean other sources in the next request. */
export function recentTalk(turns: readonly EarlierTurn[]): Said[] {
  const out: Said[] = [];
  let chars = 0;
  for (const { question, answer } of turns.filter((t) => t.answer !== null).slice(-MAX_TURNS_SENT).reverse()) {
    const words = plainAnswer((answer as AskReply).text).replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, '');
    const said = { question: cut(question.trim(), MAX_QUESTION), answer: cut(words.trim(), MAX_ANSWER) };
    chars += saidLine(said).length;
    if (chars > MAX_TALK_CHARS) break;
    out.unshift(said);
  }
  return out;
}

export interface ChatTurn extends EarlierTurn {
  id: number;
  /** A line of Nexus's own under the answer. It is never sent. */
  note: string | null;
  /** Why there is no answer, in the owner's words. */
  error: string | null;
  waiting: boolean;
  /** It had an answer, or was about to, and something that answer used is gone. */
  gone: boolean;
}

export interface ChatDeps {
  ask(question: string, earlier: readonly ChatTurn[], withHealth: boolean): Promise<{ reply: AskReply; note?: string | null }>;
  explain(err: unknown): string;
  changed(): void;
}

const GONE = 'gone';
const MEMORY = 'mem:';
/** How `used` names a memory. A saved CV is cv:<id>, and the library's items have plain ids. */
export const memoryKey = (id: string): string => `${MEMORY}${id}`;
const isItem = (used: string) => !used.includes(':');

/**
 * Takes the answers made with a memory or a saved CV along with it, and one still on its way, which may have been given it. Items of the
 * library do this by themselves (schema.ts).
 */
export async function forgetSource(db: SqlPort, key: string): Promise<void> {
  await db.run('UPDATE kn_turns SET answer = NULL, note = NULL, error = ? WHERE instr(answer, ?) > 0', [GONE, JSON.stringify(key)]);
  await db.run('UPDATE kn_turns SET error = ? WHERE answer IS NULL AND error IS NULL', [GONE]);
}

const GONE_LINE = 'This answer used something you deleted, changed or took out of Nexus, or followed one that did, so it is gone too.';
const CLOSED_LINE = 'Nexus was closed before the answer came. Try again.';

/** The one chat with Nexus: its turns are kept on the phone until `clear`. One question is on its way at a time. */
export class Chat {
  private readonly kn: Knowledge;
  private readonly db: SqlPort;
  private readonly deps: ChatDeps;
  private waitingFor: number | null = null;

  constructor(kn: Knowledge, deps: ChatDeps) {
    this.kn = kn;
    this.db = kn.lib.db;
    this.deps = deps;
  }

  /** Oldest first. */
  async turns(): Promise<ChatTurn[]> {
    return (await this.db.all('SELECT * FROM kn_turns ORDER BY id')).map((r) => {
      const answer = typeof r.answer === 'string' ? (JSON.parse(r.answer) as AskReply) : null;
      const waiting = answer === null && r.id === this.waitingFor;
      const gone = !waiting && r.error === GONE;
      const error = waiting ? null : gone ? GONE_LINE : ((r.error as string | null) ?? (answer ? null : CLOSED_LINE));
      return { id: r.id as number, question: r.question as string, answer, note: r.note as string | null, error, waiting, gone };
    });
  }

  /** False when nothing was asked: an empty question, or the last one still has no answer. */
  async ask(question: string): Promise<boolean> {
    const q = question.trim();
    if (!q || this.waitingFor !== null) return false;
    this.waitingFor = 0; // before the first wait, so two quick taps send one question
    let id: number;
    try {
      id = await this.db.transaction(async (tx) => {
        await tx.run('INSERT INTO kn_turns (question) VALUES (?)', [q]);
        return (await tx.first('SELECT MAX(id) AS id FROM kn_turns'))?.id as number;
      });
    } catch (err) {
      this.waitingFor = null;
      throw err;
    }
    await this.run(id);
    return true;
  }

  /** `withHealth`: also send the earlier turns about health that this question leaves out by itself. */
  async retry(id: number, withHealth = false): Promise<boolean> {
    if (this.waitingFor !== null) return false;
    await this.run(id, withHealth);
    return true;
  }

  private async run(id: number, withHealth = false): Promise<void> {
    this.waitingFor = id;
    try {
      await this.db.transaction(async (tx) => {
        await tx.run('DELETE FROM kn_turn_items WHERE turn_id = ?', [id]); // before the next line: this marks the turn as gone (schema.ts)
        await tx.run('UPDATE kn_turns SET answer = NULL, note = NULL, error = NULL WHERE id = ?', [id]);
      });
      this.deps.changed();
      const turns = await this.turns();
      const turn = turns.find((t) => t.id === id);
      if (!turn) return;
      const { reply, note } = await this.deps.ask(turn.question, turns.filter((t) => t.id < id), withHealth);
      await this.save(id, reply, note ?? null);
    } catch (err) {
      await this.db.run('UPDATE kn_turns SET answer = NULL, note = NULL, error = ? WHERE id = ?', [this.deps.explain(err), id]);
    } finally {
      if (this.waitingFor === id) this.waitingFor = null;
      this.deps.changed();
    }
  }

  // The passages are not copied into the chat: a citation opens the item itself.
  private async save(id: number, reply: AskReply, note: string | null): Promise<void> {
    const items = reply.used.filter(isItem);
    await this.db.transaction(async (tx) => {
      // Something it used was deleted, changed or kept out while the answer was on its way.
      let gone = (await tx.first('SELECT error FROM kn_turns WHERE id = ?', [id]))?.error === GONE;
      for (const used of reply.used) {
        if (isItem(used)) gone ||= !(await tx.first('SELECT 1 FROM items WHERE id = ? AND id NOT IN (SELECT item_id FROM kn_excluded)', [used]));
        else if (used.startsWith(MEMORY)) gone ||= !(await tx.first('SELECT 1 FROM kn_memories WHERE id = ?', [used.slice(MEMORY.length)]));
      }
      if (gone) {
        await tx.run('UPDATE kn_turns SET answer = NULL, note = NULL, error = ? WHERE id = ?', [GONE, id]);
        return;
      }
      const kept: AskReply = { ...reply, citations: reply.citations.map((c) => ({ ...c, text: '' })) };
      await tx.run('UPDATE kn_turns SET answer = ?, note = ?, error = NULL WHERE id = ?', [JSON.stringify(kept), note, id]);
      for (const item of items) await tx.run('INSERT INTO kn_turn_items (turn_id, item_id) SELECT id, ? FROM kn_turns WHERE id = ?', [item, id]);
    });
  }

  async forget(cvId: string): Promise<void> {
    await forgetSource(this.db, cvId);
    await this.kn.lib.dropOldPages();
    this.deps.changed();
  }

  async clear(): Promise<void> {
    this.waitingFor = null;
    await this.db.run('DELETE FROM kn_turns');
    await this.kn.lib.dropOldPages();
    this.deps.changed();
  }
}

/** Answers that went together with something they used, as one row; one alone keeps its question and can be asked again. */
export interface LostTurns {
  id: number;
  lost: number;
}
export function foldGone(turns: readonly ChatTurn[]): (ChatTurn | LostTurns)[] {
  const out: (ChatTurn | LostTurns)[] = [];
  for (let i = 0; i < turns.length; ) {
    let end = i;
    while (end < turns.length && turns[end].gone) end++;
    if (end - i > 1) out.push({ id: turns[i].id, lost: end - i });
    else out.push(turns[i]);
    i = Math.max(end, i + 1);
  }
  return out;
}
