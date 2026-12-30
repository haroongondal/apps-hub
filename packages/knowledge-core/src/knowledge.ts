import { ftsAnyQuery, migrate, type Item, type ItemKind, type Library, type Row, type SourceApp, type SqlPort, type SqlValue } from '@apps-hub/library-core';

import { parseAskFilters } from './ask-filters.ts';
import { askTerms, Best, eligibleSql, fuse, termHits } from './ask-search.ts';

import { ASK_SOURCE_CHARS, cut, fitSources, MIN_SOURCE_CHARS, type Budgeted } from './budget.ts';
import { MAX_QUESTION, MAX_TURNS_SENT, memoryKey, recentTalk, saidLine, type EarlierTurn } from './chat.ts';
import { chunkSegments, splitText } from './chunk.ts';
import { cleanExtraction, joinExtractions, normLabel } from './extraction.ts';
import { holdsSecret, type Fact } from './facts.ts';
import { asksHealth, isHealthText } from './health.ts';
import { addressesIn, writtenByPeople, type SentText } from './links.ts';
import { asSentences, healthMemoryKeys, memoriesFor, noteAuthor, saveFacts, setNoteAuthor } from './memory.ts';
import { composeMinutes, minutesFingerprint, minutesSegments, type Minutes, type MinutesChat, type MinutesOptions, type SavedMinutes } from './minutes.ts';
import { hashText, joinNeighbours, pack, runParts, type PartStore } from './parts.ts';
import { isProfileQuestion, LIFE_AREAS, normaliseCitations, wantsCvs, type AboutYou, type AskContext } from './profile.ts';
import { mayAskWrote, questionsOff } from './questions.ts';
import { KNOWLEDGE_STEPS } from './schema.ts';
import { sourceLabel } from './sources.ts';
import { AiError, BOUNDED_PAUSE, MAX_PAUSES, PAUSING, type AiErrorKind, type AiPort, type ContentPort, type Extraction, type Locator, type Segment } from './types.ts';
import { cosine, fromBlob, toBlob, topK } from './vectors.ts';

export type JobStage = 'text' | 'embed' | 'graph' | 'done';
export type JobStatus = 'queued' | 'running' | 'failed' | 'done';
export interface Job {
  itemId: string;
  stage: JobStage;
  status: JobStatus;
  attempts: number;
  error: string | null;
  updatedAt: number;
}
export type RunResult = 'idle' | 'ran' | 'paused';
export interface Idea {
  id: string;
  text: string;
  locator: Locator;
  /** Something to do, or an older idea nobody has sorted yet. */
  task?: true;
}

export interface Source {
  itemId: string;
  title: string;
  kind: ItemKind;
  locator: Locator;
  text: string;
  /** "From Inflow message, 3 Nov" for an item read from another app, else null. */
  origin: string | null;
}
export interface Answer {
  text: string;
  citations: (Source & { n: number })[];
  /** The web addresses that stood word for word in the sources sent, in words no AI wrote. Only these may be opened from the answer: the AI could write private facts into any other. */
  links?: string[];
}
export interface AskReply extends Answer {
  /** Everything that was sent for the answer, cited or not: items, memories, and all of that for each earlier turn that went along. It may hold words of any of them. */
  used: string[];
  /** Built on an earlier turn about health, so it counts as one itself. */
  health?: true;
  /** Earlier turns about health stayed out, because this question is not about health. */
  leftOut?: true;
}

export interface KnowledgeDeps {
  ai: AiPort;
  content: ContentPort;
  /** Names the embedding model; when it changes, stored vectors are made again. */
  embedTag: string;
  now(): number;
  newId(): string;
  /** Chunks Ask reads at a time while it scores them (ASK_PAGE); tests make it small. */
  askPage?: number;
  /** A note shorter than this gets no ideas: they would only be its own sentence, cut up. It is still searchable. */
  minIdeaChars?: number;
}

export const STUCK_MS = 120_000;
export const MAX_ATTEMPTS = 3;
export const MERGE_AT = 0.88;
const ASK_CHUNKS = 8;
// A follow-up ("and when does it expire?") is searched a second time together with the question before it, which adds up to this many.
const FOLLOW_UP_CHUNKS = 6;
const CITED_CHUNKS = 2;
const ASK_ATOMS = 6;
// Ask reads stored vectors this many chunks at a time, so a large library is never in memory at once.
const ASK_PAGE = 512;
// Exact words: the best few Library matches, and at most two chunks of each.
const WORD_ITEMS = 8;
const WORD_CHUNKS_PER_ITEM = 2;
// A profile spreads the search over every part of a life: a few of the owner's own documents per area, one message at most, and no item fills the answer.
const AREA_OWN = 3;
const AREA_MESSAGES = 1;
const PROFILE_PER_ITEM = 3;
// Two items are related when they share this many topics; one in common is often chance.
// shortcut: every topic counts the same, so two very common ones still match; weigh them by how rare they are if that shows up.
const SHARED_TOPICS = 2;
const EMBED_BATCH = 64;
// What one request may carry: the service refuses a bigger one outright (see budget.ts).
const EXTRACT_PART_CHARS = 9_500;
// shortcut: only the first ~24k characters of a PDF or note feed the graph (Ask still searches every chunk); a recording is read whole. Raise it when long PDFs need full graphs.
const EXTRACT_CHARS = 24_000;
const FACTS_ALONE = 2; // kn_jobs.facts
const KEPT_OUT = 'This item is kept out of Nexus, so Nexus does not send its transcript anywhere.';
const HAD_MINUTES = 'Part of the recording could not be read, so the minutes you had are kept. Try again later.';
const GONE = 'This item is no longer in your library.';
const NEXT: Record<Exclude<JobStage, 'done'>, JobStage> = { text: 'embed', embed: 'graph', graph: 'done' };

/** Thrown when the item was excluded or re-queued during a stage, so the stage stops before its next outbound call. */
class Withdrawn extends Error {}

const loc = (v: unknown): Locator => (typeof v === 'string' ? (JSON.parse(v) as Locator) : null);
const locJson = (l: Locator) => (l === null ? null : JSON.stringify(l));
const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');
const srcId = (itemId: string) => `src:${itemId}`;
const chunkKey = (r: Row) => `${r.item_id as string}\u0000${r.seq as number}`;
type Scope = { where: string; params: SqlValue[] };
type Hit = { item: Row; score: number };
type Piece = { segment: number; text: string };
/** How many requests `partsOf` makes of texts this long; one that is cut at a space can need one more. */
function requestsFor(sizes: readonly number[], whole: boolean): number {
  const pieces = sizes.flatMap((n) => Array.from({ length: Math.ceil(n / EXTRACT_PART_CHARS) }, (_, i) => Math.min(EXTRACT_PART_CHARS, n - i * EXTRACT_PART_CHARS)));
  let chars = 0;
  return pack(whole ? pieces : pieces.filter((n, i) => (chars += n) <= EXTRACT_CHARS || i === 0), (n) => n + 7, EXTRACT_PART_CHARS).length;
}
/** The best of each list in turn, each chunk once: a follow-up needs what the chat is about as much as its own words. */
function inTurns(lists: readonly Hit[][], k: number): Hit[] {
  const out = new Map<string, Row>();
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) for (const l of lists) if (l[i] && !out.has(chunkKey(l[i].item))) out.set(chunkKey(l[i].item), l[i].item);
  return [...out.values()].slice(0, k).map((item, i) => ({ item, score: 1 / (i + 1) }));
}
// The probe vectors are kept per embedding model and size (the tag names both), so a profile question embeds only itself.
const probeKey = (embedTag: string) => `probes:${embedTag}`;

export function locatorLabel(l: Locator): string {
  if (l === null) return '';
  if ('page' in l) return `p. ${l.page}`;
  const s = Math.floor(l.startSec);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/** "10:00 to 20:00", "p. 3 to p. 5", or "part of it" for text without places. */
function stretchLabel(from: Locator, to: Locator): string {
  const end = to && 'startSec' in to ? { startSec: to.endSec, endSec: to.endSec } : to;
  const [a, b] = [locatorLabel(from), locatorLabel(end)];
  return !a || !b ? 'part of it' : a === b ? a : `${a} to ${b}`;
}

const toJob = (r: Row): Job => {
  const alone = r.facts === FACTS_ALONE; // finished long ago: only its facts are still to be read, which its page does not show
  return {
    itemId: r.item_id as string,
    stage: alone ? 'done' : (r.stage as JobStage),
    status: alone ? 'done' : (r.status as JobStatus),
    attempts: r.attempts as number,
    error: alone ? null : (r.error as string | null),
    updatedAt: r.updated_at as number,
  };
};

const WALK = (starts: number) => `
WITH RECURSIVE walk(id, depth, path) AS (
  SELECT id, 0, '/' || id || '/' FROM kn_nodes WHERE id IN (${marks(starts)})
  UNION ALL
  SELECT CASE WHEN e.from_id = w.id THEN e.to_id ELSE e.from_id END, w.depth + 1,
         w.path || (CASE WHEN e.from_id = w.id THEN e.to_id ELSE e.from_id END) || '/'
  FROM walk w JOIN kn_edges e ON e.from_id = w.id OR e.to_id = w.id
  WHERE w.depth < ? AND instr(w.path, '/' || (CASE WHEN e.from_id = w.id THEN e.to_id ELSE e.from_id END) || '/') = 0
)`;

// Other items that mention topics this one mentions, with how many they share, leaving out links the owner removed. Parameters: sharing(itemId).
const SHARING = `
SELECT item_id, COUNT(DISTINCT to_id) AS score FROM kn_edges
WHERE rel = 'MENTIONS' AND item_id <> ? AND to_id IN (SELECT to_id FROM kn_edges WHERE item_id = ? AND rel = 'MENTIONS')
  AND NOT EXISTS (SELECT 1 FROM kn_unlinked u WHERE (u.a_id = ? AND u.b_id = kn_edges.item_id) OR (u.b_id = ? AND u.a_id = kn_edges.item_id))
GROUP BY item_id HAVING COUNT(DISTINCT to_id) >= ?`;
const sharing = (itemId: string): SqlValue[] => [itemId, itemId, itemId, itemId, SHARED_TOPICS];

interface Concept {
  id: string;
  label: string;
  norms: Set<string>;
  embedding: Float32Array | null;
  isNew: boolean;
  changed: boolean;
}

export class Knowledge {
  readonly lib: Library;
  private readonly db: SqlPort;
  readonly deps: KnowledgeDeps;
  private graphLock: Promise<unknown> = Promise.resolve(); // concurrent graph stages would each create the same new concept
  private longLock: Promise<unknown> = Promise.resolve(); // the service counts characters per minute, so ideas and minutes go out one request at a time

  private constructor(lib: Library, deps: KnowledgeDeps) {
    this.lib = lib;
    this.db = lib.db;
    this.deps = deps;
  }

  static async open(lib: Library, deps: KnowledgeDeps): Promise<Knowledge> {
    await migrate(lib.db, 'knowledge', KNOWLEDGE_STEPS);
    const kn = new Knowledge(lib, deps);
    await kn.retagEmbeddings();
    return kn;
  }

  /**
   * Vectors from another embedding model can't be compared with the new ones, so they go. Segments, atoms and links stay.
   * Items that had vectors re-run from the embed stage, which then rebuilds their graph too.
   */
  private async retagEmbeddings(): Promise<void> {
    const tag = this.deps.embedTag;
    if ((await this.db.first("SELECT value FROM kn_meta WHERE key = 'embed_tag'"))?.value === tag) return;
    await this.db.transaction(async (tx) => {
      await tx.run(
        `UPDATE kn_jobs SET stage = 'embed', status = 'queued', gen = gen + 1, attempts = 0, pauses = 0, error = NULL, updated_at = ?,
           embed_only = CASE WHEN item_id IN (SELECT item_id FROM item_sources) THEN 1 ELSE 0 END
         WHERE stage <> 'text' AND item_id IN (SELECT item_id FROM kn_chunks)`,
        [this.deps.now()],
      );
      await tx.run('DELETE FROM kn_chunks');
      // shortcut: concepts that existed before keep name-only matching (no vector to compare); new concepts get vectors again, upgrade by re-embedding labels here if duplicates show up.
      await tx.run("UPDATE kn_nodes SET embedding = NULL WHERE type = 'concept'");
      await tx.run("INSERT INTO kn_meta (key, value) VALUES ('embed_tag', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [tag]);
    });
  }

  async enqueue(itemId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      if (await isExcluded(tx, itemId)) return;
      // An item read from another app has no file to read again: its text is the segment the sync saved.
      if (await tx.first('SELECT 1 FROM item_sources WHERE item_id = ?', [itemId])) return this.queueEmbedOnly(tx, itemId);
      await tx.run(
        `INSERT INTO kn_jobs (item_id, stage, status, updated_at) VALUES (?, 'text', 'queued', ?)
         ON CONFLICT(item_id) DO UPDATE SET stage = 'text', status = 'queued', gen = gen + 1, attempts = 0, pauses = 0, error = NULL,
           embed_only = 0, facts = NULL, updated_at = excluded.updated_at`,
        [itemId, this.deps.now()],
      );
    });
  }

  /** Saves `text` as the item's one segment and queues it to be embedded only (no graph, no AI extraction). False when the item is gone or kept out. */
  async enqueueEmbedOnly(itemId: string, text: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (!(await tx.first('SELECT 1 FROM items WHERE id = ?', [itemId]))) return false;
      await tx.run('DELETE FROM kn_segments WHERE item_id = ?', [itemId]);
      await tx.run('INSERT INTO kn_segments (item_id, seq, text, locator) VALUES (?, 0, ?, NULL)', [itemId, text]);
      if (await isExcluded(tx, itemId)) return false;
      await this.queueEmbedOnly(tx, itemId);
      return true;
    });
  }

  private async queueEmbedOnly(tx: SqlPort, itemId: string): Promise<void> {
    await tx.run(
      `INSERT INTO kn_jobs (item_id, stage, status, embed_only, updated_at) VALUES (?, 'embed', 'queued', 1, ?)
       ON CONFLICT(item_id) DO UPDATE SET stage = 'embed', status = 'queued', gen = gen + 1, attempts = 0, pauses = 0, error = NULL,
         embed_only = 1, updated_at = excluded.updated_at`,
      [itemId, this.deps.now()],
    );
  }

  // Segments stay: they are the item's own transcript or OCR text. A stage already running finds no job and writes nothing.
  async exclude(itemId: string): Promise<void> {
    const hadMinutes = await this.db.transaction(async (tx) => {
      const had = (await tx.first('SELECT 1 FROM kn_minutes WHERE item_id = ?', [itemId])) !== null;
      await tx.run('INSERT OR IGNORE INTO kn_excluded (item_id, excluded_at) VALUES (?, ?)', [itemId, this.deps.now()]);
      await tx.run('DELETE FROM kn_jobs WHERE item_id = ?', [itemId]);
      await tx.run('DELETE FROM kn_chunks WHERE item_id = ?', [itemId]);
      await tx.run('DELETE FROM kn_nodes WHERE item_id = ?', [itemId]); // the source node and its atoms; their edges go by cascade
      await tx.run('DELETE FROM kn_edges WHERE item_id = ?', [itemId]); // the links it made to concepts other items share
      await tx.run('DELETE FROM kn_minutes WHERE item_id = ?', [itemId]);
      await tx.run('DELETE FROM kn_parts WHERE item_id = ?', [itemId]);
      await tx.run('DELETE FROM kn_turn_items WHERE item_id = ?', [itemId]); // the answers made from it go by trigger
      await tx.run('DELETE FROM kn_memory_items WHERE item_id = ?', [itemId]); // and so do the facts only it gave
      await tx.run('DELETE FROM kn_question_items WHERE item_id = ?', [itemId]); // and the questions about it
      await tx.run('DELETE FROM kn_people WHERE item_id = ?', [itemId]);
      await pruneConcepts(tx);
      return had;
    });
    if (hadMinutes) await this.indexBody(itemId); // the transcript stays searchable, the minutes go
    await this.dropWork(itemId);
    await this.lib.dropOldPages();
  }

  // A text stage still running stops at its next check and calls this again, after the piece it had in flight is saved.
  private async dropWork(itemId: string): Promise<void> {
    await this.deps.content.withdrawn?.(itemId).catch(() => {}); // leftovers only waste space, and are cleared with the item
  }

  async include(itemId: string): Promise<void> {
    await this.db.run('DELETE FROM kn_excluded WHERE item_id = ?', [itemId]);
    await this.enqueue(itemId);
  }

  isExcluded(itemId: string): Promise<boolean> {
    return isExcluded(this.db, itemId);
  }

  async excludedIds(): Promise<Set<string>> {
    return new Set((await this.db.all('SELECT item_id FROM kn_excluded')).map((r) => r.item_id as string));
  }

  /** A job that finished with a stretch missing keeps a note in `error`; its ideas are looked for again, from the parts that are missing. Not when the ideas are the owner's: new ones would be dropped. */
  async retry(itemId: string): Promise<void> {
    await this.db.run(
      `UPDATE kn_jobs SET stage = CASE WHEN status = 'done' THEN 'graph' ELSE stage END, status = 'queued', attempts = 0, pauses = 0, error = NULL
       WHERE item_id = ? AND (status = 'failed' OR (status = 'done' AND error IS NOT NULL AND own_ideas IS NULL))`,
      [itemId],
    );
  }

  /** `olderThanMs` 0 on a cold start: every running job then belongs to a dead process. */
  async recover(olderThanMs = STUCK_MS): Promise<number> {
    const stuck = await this.db.all("SELECT item_id FROM kn_jobs WHERE status = 'running' AND updated_at <= ?", [this.deps.now() - olderThanMs]);
    if (stuck.length) {
      await this.db.run(`UPDATE kn_jobs SET status = 'queued', gen = gen + 1 WHERE item_id IN (${marks(stuck.length)})`, stuck.map((r) => r.item_id));
    }
    return stuck.length;
  }

  async job(itemId: string): Promise<Job | null> {
    const row = await this.db.first('SELECT * FROM kn_jobs WHERE item_id = ?', [itemId]);
    return row ? toJob(row) : null;
  }

  /** `links`: how many other items really share topics with this one, the same ones `related` lists. */
  async summary(itemId: string): Promise<{ ideas: number; links: number }> {
    const row = await this.db.first(
      `SELECT (SELECT COUNT(*) FROM kn_nodes WHERE item_id = ? AND type = 'atom') AS ideas, (SELECT COUNT(*) FROM (${SHARING})) AS links`,
      [itemId, ...sharing(itemId)],
    );
    return { ideas: (await this.hidesIdeas(itemId)) ? 0 : (row?.ideas as number), links: row?.links as number };
  }

  async ideas(itemId: string): Promise<Idea[]> {
    if (await this.hidesIdeas(itemId)) return [];
    const rows = await this.db.all("SELECT id, label, locator, task FROM kn_nodes WHERE item_id = ? AND type = 'atom' ORDER BY rowid", [itemId]);
    return rows.map((r) => ({ id: r.id as string, text: r.label as string, locator: loc(r.locator), ...(r.task === 0 ? {} : { task: true as const }) }));
  }

  /** Null until the owner edits or deletes an idea of this item; then whether its text has changed since. */
  async editedIdeas(itemId: string): Promise<{ textChanged: boolean } | null> {
    const own = (await this.db.first('SELECT own_ideas FROM kn_jobs WHERE item_id = ?', [itemId]))?.own_ideas;
    return typeof own === 'string' ? { textChanged: own !== (await this.textHash(itemId)) } : null;
  }

  /** `idea` as the screen showed it. False when indexing has replaced it since: ids are reused, so the old words must still match. */
  async editIdea(idea: Pick<Idea, 'id' | 'text'>, text: string): Promise<boolean> {
    const next = text.trim();
    if (!next) throw new Error('Write the idea, or delete it.');
    return this.changeIdea(idea, (tx) => tx.run('UPDATE kn_nodes SET label = ? WHERE id = ?', [next, idea.id]));
  }

  async deleteIdea(idea: Pick<Idea, 'id' | 'text'>): Promise<boolean> {
    return this.changeIdea(idea, async (tx) => {
      await tx.run('DELETE FROM kn_nodes WHERE id = ?', [idea.id]); // its edges go by cascade
      await pruneConcepts(tx);
    });
  }

  private async changeIdea(idea: Pick<Idea, 'id' | 'text'>, change: (tx: SqlPort) => Promise<unknown>): Promise<boolean> {
    const find = "SELECT item_id FROM kn_nodes WHERE id = ? AND type = 'atom' AND label = ?";
    const found = await this.db.first(find, [idea.id, idea.text]);
    if (!found) return false;
    const hash = await this.textHash(found.item_id as string);
    return this.db.transaction(async (tx) => {
      if (!(await tx.first(find, [idea.id, idea.text]))) return false;
      await tx.run('UPDATE kn_jobs SET own_ideas = coalesce(own_ideas, ?) WHERE item_id = ?', [hash, found.item_id]);
      await tx.run("UPDATE kn_jobs SET error = NULL WHERE item_id = ? AND status = 'done'", [found.item_id]); // no Try again for ideas that are now theirs
      await change(tx);
      return true;
    });
  }

  /** Gives up the owner's edits and reads the ideas again. The old ones stay on screen until the new ones are saved. */
  async findIdeasAgain(itemId: string): Promise<void> {
    await this.db.run(
      `UPDATE kn_jobs SET own_ideas = NULL, stage = CASE WHEN stage = 'done' THEN 'graph' ELSE stage END, status = 'queued', gen = gen + 1,
         attempts = 0, pauses = 0, error = NULL, embed_only = 0, facts = NULL, updated_at = ? WHERE item_id = ?`,
      [this.deps.now(), itemId],
    );
  }

  /** The two stay; they are only no longer shown as related, also after indexing again. */
  async unlink(itemId: string, otherId: string): Promise<void> {
    await this.db.run('INSERT OR IGNORE INTO kn_unlinked (a_id, b_id) VALUES (?, ?)', itemId < otherId ? [itemId, otherId] : [otherId, itemId]);
  }

  private async textHash(itemId: string): Promise<string> {
    return hashText(JSON.stringify((await this.segmentsOf(itemId)).map((s) => s.text)));
  }

  // The owner's own ideas show even on a note too short to be given new ones.
  private async hidesIdeas(itemId: string): Promise<boolean> {
    return (await this.editedIdeas(itemId)) === null && (await this.isShortNote(itemId));
  }

  private async isShortNote(itemId: string): Promise<boolean> {
    const row = await this.db.first('SELECT i.kind, (SELECT SUM(LENGTH(text)) FROM kn_segments WHERE item_id = i.id) AS n FROM items i WHERE i.id = ?', [itemId]);
    return row?.kind === 'note' && ((row.n as number | null) ?? 0) < (this.deps.minIdeaChars ?? 0);
  }

  async enqueueMissing(): Promise<number> {
    const missing = await this.db.all(
      'SELECT id FROM items WHERE id NOT IN (SELECT item_id FROM kn_jobs) AND id NOT IN (SELECT item_id FROM kn_excluded)',
    );
    for (const r of missing) await this.enqueue(r.id as string);
    return missing.length;
  }

  async runNext(): Promise<RunResult> {
    const now = this.deps.now();
    const claimed = await this.db.transaction(async (tx) => {
      const row = await tx.first("SELECT item_id, stage, gen, embed_only, attempts, pauses, facts FROM kn_jobs WHERE status = 'queued' ORDER BY facts IS 2, updated_at, item_id LIMIT 1");
      if (row) await tx.run("UPDATE kn_jobs SET status = 'running', updated_at = ? WHERE item_id = ?", [now, row.item_id]);
      return row;
    });
    if (!claimed) return 'idle';
    const itemId = claimed.item_id as string;
    const stage = claimed.stage as Exclude<JobStage, 'done'>;
    const gen = claimed.gen as number;
    const item = await this.lib.getItem(itemId);
    if (!item) return 'ran'; // deleted meanwhile: the job went with it

    let note: string | null = null;
    try {
      if (stage === 'text') await this.textStage(item, gen);
      else if (stage === 'embed') await this.embedStage(itemId, gen);
      else {
        // After the last try the ideas that were found are kept, and `note` names what is missing.
        const lastTry = (kind: AiErrorKind) => (claimed.attempts as number) + 1 >= MAX_ATTEMPTS && (!BOUNDED_PAUSE.includes(kind) || (claimed.pauses as number) >= MAX_PAUSES);
        note = await this.graphStage(item, gen, lastTry, claimed.facts === FACTS_ALONE);
      }
    } catch (e) {
      if (e instanceof Withdrawn) return 'ran';
      const message = e instanceof Error ? e.message : String(e);
      if (e instanceof AiError && PAUSING.includes(e.kind)) {
        const bounded = BOUNDED_PAUSE.includes(e.kind);
        const paused = bounded ? ((await this.db.first('SELECT pauses FROM kn_jobs WHERE item_id = ?', [itemId]))?.pauses as number | undefined) ?? 0 : 0;
        if (!bounded || paused < MAX_PAUSES) {
          await this.db.run("UPDATE kn_jobs SET status = 'queued', error = ?, pauses = pauses + ? WHERE item_id = ? AND gen = ?", [message, bounded ? 1 : 0, itemId, gen]);
          return 'paused';
        }
      }
      const attempts = e instanceof AiError && e.kind === 'timeout' ? 1 : MAX_ATTEMPTS; // a timeout is billed: only the owner sends it again
      if (stage === 'graph' && (claimed.attempts as number) + 1 >= attempts && (claimed.facts === FACTS_ALONE || (await this.isShortNote(itemId)))) {
        // Only the facts are missing, so the item is as good as before.
        await this.db.run("UPDATE kn_jobs SET stage = 'done', status = 'done', attempts = 0, pauses = 0, error = NULL, facts = NULL WHERE item_id = ? AND gen = ?", [itemId, gen]);
        return 'ran';
      }
      // One that waits for its facts alone shows as finished, which would hide this. Try again then does its text or search only, and its facts count as not read.
      const hidden = claimed.facts === FACTS_ALONE && (claimed.attempts as number) + 1 >= attempts;
      await this.db.run(
        `UPDATE kn_jobs SET attempts = attempts + 1, status = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE 'queued' END,
           error = ?, updated_at = ?${hidden ? ', facts = NULL, embed_only = 1' : ''} WHERE item_id = ? AND gen = ?`,
        [attempts, message, this.deps.now(), itemId, gen],
      );
      return 'ran';
    }
    const next = stage === 'embed' && claimed.embed_only === 1 ? 'done' : NEXT[stage];
    await this.db.run(
      'UPDATE kn_jobs SET stage = ?, status = ?, attempts = 0, pauses = 0, error = ?, updated_at = ? WHERE item_id = ? AND gen = ?',
      [next, next === 'done' ? 'done' : 'queued', note, this.deps.now(), itemId, gen],
    );
    return 'ran';
  }

  private async keep(itemId: string, gen: number): Promise<void> {
    if (!(await isLive(this.db, itemId, gen))) throw new Withdrawn('The item was taken out of Nexus.');
  }

  private async textStage(item: Item, gen: number): Promise<void> {
    const check = () => this.keep(item.id, gen);
    await check(); // audio and images go out to the provider inside segments()
    let segments: Segment[];
    try {
      segments = (await this.deps.content.segments(item, check)).filter((s) => s.text.trim() !== '');
    } catch (e) {
      // kept out: drop the pieces this run saved; re-queued (recover): the newer run resumes from them
      if (e instanceof Withdrawn && (await isExcluded(this.db, item.id))) await this.dropWork(item.id);
      throw e;
    }
    const wrote = await this.db.transaction(async (tx) => {
      if (!(await isLive(tx, item.id, gen))) return false;
      // A recording transcribed again (say with the wrong language) that comes back empty keeps the transcript it had; a note emptied by the owner still clears.
      if (item.kind === 'audio' && segments.length === 0 && (await tx.first('SELECT 1 FROM kn_segments WHERE item_id = ?', [item.id]))) {
        throw new AiError('bad_reply', 'The new transcript came back empty. Nexus kept the one you had.');
      }
      await tx.run('DELETE FROM kn_segments WHERE item_id = ?', [item.id]);
      // Made from the older text. A note read again for its facts keeps them: a part is found by its very text, so only what did not change is not sent again.
      await tx.run('DELETE FROM kn_parts WHERE item_id = ? AND item_id NOT IN (SELECT item_id FROM kn_jobs WHERE facts = ?)', [item.id, FACTS_ALONE]);
      for (const [seq, s] of segments.entries()) {
        await tx.run('INSERT INTO kn_segments (item_id, seq, text, locator) VALUES (?, ?, ?, ?)', [item.id, seq, s.text, locJson(s.locator)]);
      }
      return true;
    });
    if (!wrote && (await isExcluded(this.db, item.id))) await this.dropWork(item.id); // kept out during the last piece
    if (wrote && (item.kind === 'audio' || item.kind === 'image')) await this.indexBody(item.id);
    if (wrote) await this.deps.content.saved?.(item).catch(() => {}); // leftovers only waste space, and are cleared with the item
  }

  /**
   * Library search text of a recording or picture: its transcript or read text, then its minutes, rewritten whenever either changes.
   * shortcut: read then written in two transactions, so a transcript and minutes saved at the same instant can leave the older text until the next change; read inside Library if that shows up.
   */
  private async indexBody(itemId: string): Promise<void> {
    const minutes = await storedMinutes(this.db, itemId);
    const texts = [...(await this.segmentsOf(itemId)), ...(minutes ? minutesSegments(minutes) : [])].map((s) => s.text);
    await this.lib.setBody(itemId, texts.join('\n'));
  }

  async segmentsOf(itemId: string): Promise<Segment[]> {
    const rows = await this.db.all('SELECT text, locator FROM kn_segments WHERE item_id = ? ORDER BY seq', [itemId]);
    return rows.map((r) => ({ text: r.text as string, locator: loc(r.locator) }));
  }

  async minutes(itemId: string): Promise<SavedMinutes | null> {
    const row = await this.db.first('SELECT body, source, made_at, added_at FROM kn_minutes WHERE item_id = ?', [itemId]);
    if (!row) return null;
    return {
      minutes: JSON.parse(row.body as string) as Minutes,
      madeAt: row.made_at as number,
      stale: row.source !== minutesFingerprint(await this.segmentsOf(itemId)),
      added: row.added_at !== null,
    };
  }

  /** `madeAt` names the minutes that were on screen: newer ones have tasks nobody has added yet. */
  async markAdded(itemId: string, madeAt: number): Promise<void> {
    await this.db.run('UPDATE kn_minutes SET added_at = ? WHERE item_id = ? AND made_at = ?', [this.deps.now(), itemId, madeAt]);
  }

  // Only on the owner's tap, never from the queue: excluding or including an item never makes minutes by itself.
  async makeMinutes(itemId: string, chat: MinutesChat, o: MinutesOptions = {}): Promise<Minutes> {
    const keptOut = async () => {
      if (await this.isExcluded(itemId)) throw new Error(KEPT_OUT);
    };
    await keptOut();
    const item = await this.lib.getItem(itemId);
    if (!item) throw new Error(GONE);
    if (item.kind !== 'audio') throw new Error('Minutes are made from voice notes and meetings.');
    const segments = await this.segmentsOf(itemId);
    const oneAtATime: MinutesChat = (system, user) => this.inLine(async () => {
      await keptOut(); // it may have been kept out while this request waited its turn
      return chat(system, user);
    });
    const minutes = await composeMinutes(segments, oneAtATime, { ...o, check: keptOut, store: this.partStore(itemId, 'minutes') });
    if (minutes.missing) {
      const had = await this.minutes(itemId);
      if (had && !had.stale && !had.minutes.missing) throw new Error(HAD_MINUTES); // the parts that worked wait for the next try
    }
    await this.db.transaction(async (tx) => {
      if (await isExcluded(tx, itemId)) throw new Error(KEPT_OUT);
      if (!(await tx.first('SELECT 1 FROM items WHERE id = ?', [itemId]))) throw new Error(GONE);
      await tx.run(
        `INSERT INTO kn_minutes (item_id, body, source, made_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET body = excluded.body, source = excluded.source, made_at = excluded.made_at, added_at = NULL`,
        [itemId, JSON.stringify(minutes), minutesFingerprint(segments), this.deps.now()],
      );
      if (!minutes.missing) await tx.run("DELETE FROM kn_parts WHERE item_id = ? AND job = 'minutes'", [itemId]);
      // Ask finds minutes through their chunks: a finished item embeds them and stops; one still in the queue picks them up on its way.
      await tx.run(
        `UPDATE kn_jobs SET stage = 'embed', status = 'queued', gen = gen + 1, attempts = 0, pauses = 0, error = NULL, updated_at = ?,
           embed_only = CASE WHEN stage = 'done' THEN 1 ELSE embed_only END
         WHERE item_id = ? AND stage <> 'text'`,
        [this.deps.now(), itemId],
      );
    });
    await this.indexBody(itemId);
    return minutes;
  }

  private async embedStage(itemId: string, gen: number): Promise<void> {
    const minutes = await storedMinutes(this.db, itemId);
    const chunks = [...chunkSegments(await this.segmentsOf(itemId)), ...(minutes ? minutesSegments(minutes) : [])];
    // A chunk whose text is already embedded keeps its vector (retagEmbeddings drops every vector of an old model), so new minutes cost only their own embeddings.
    const known = new Map(
      (await this.db.all('SELECT text, embedding FROM kn_chunks WHERE item_id = ?', [itemId])).map((r) => [r.text as string, fromBlob(r.embedding as Uint8Array)]),
    );
    const missing = [...new Set(chunks.map((c) => c.text).filter((t) => !known.has(t)))];
    for (let i = 0; i < missing.length; i += EMBED_BATCH) {
      await this.keep(itemId, gen);
      const batch = missing.slice(i, i + EMBED_BATCH);
      const got = await this.deps.ai.embed(batch);
      if (got.length !== batch.length) throw new AiError('bad_reply', 'The model sent the wrong number of embeddings.');
      batch.forEach((t, j) => known.set(t, got[j]));
    }
    const vectors = chunks.map((c) => known.get(c.text) as Float32Array);
    await this.db.transaction(async (tx) => {
      if (!(await isLive(tx, itemId, gen))) return;
      await tx.run('DELETE FROM kn_chunks WHERE item_id = ?', [itemId]);
      for (const [seq, c] of chunks.entries()) {
        await tx.run('INSERT INTO kn_chunks (item_id, seq, text, locator, embedding) VALUES (?, ?, ?, ?, ?)', [
          itemId,
          seq,
          c.text,
          locJson(c.locator),
          toBlob(vectors[seq]),
        ]);
      }
    });
  }

  private inLine<T>(send: () => Promise<T>): Promise<T> {
    const run = this.longLock.then(send);
    this.longLock = run.catch(() => {});
    return run;
  }

  // Written only while the item is in the library and in Nexus, so a part in flight when it is kept out leaves nothing behind.
  private partStore(itemId: string, job: 'minutes' | 'ideas'): PartStore {
    return {
      read: async (source) => ((await this.db.first('SELECT body FROM kn_parts WHERE item_id = ? AND job = ? AND source = ?', [itemId, job, source]))?.body as string | undefined) ?? null,
      write: (source, body) =>
        this.db.run(
          `INSERT OR REPLACE INTO kn_parts (item_id, job, source, body)
           SELECT id, ?, ?, ? FROM items WHERE id = ? AND id NOT IN (SELECT item_id FROM kn_excluded)`,
          [job, source, body, itemId],
        ),
    };
  }

  /** What of an item goes to the AI to be read, in requests. `alone`: for facts and nothing else, so an item that may give none is not sent. */
  private async partsOf(item: Item, segments: readonly Segment[], alone: boolean): Promise<Piece[][]> {
    if (alone && (await this.mayGiveFacts(this.db, item, segments)) !== 'yes') return [];
    let pieces: Piece[] = segments.flatMap((s, segment) => splitText(s.text, EXTRACT_PART_CHARS).map((text) => ({ segment, text })));
    if (item.kind !== 'audio') {
      let chars = 0;
      pieces = pieces.filter((p, i) => (chars += p.text.length) <= EXTRACT_CHARS || i === 0);
    }
    return pack(pieces, (p) => p.text.length + 7, EXTRACT_PART_CHARS); // 7: the number in front of each line
  }

  /**
   * Reads the ideas and facts part by part and saves them. Answers the note for the job's row when a stretch is missing, else null. A short
   * note has no ideas of its own, so it is read for facts alone, as is an older item the owner asked for (`factsAlone`), whose ideas stay as they are.
   */
  private async graphStage(item: Item, gen: number, lastTry: (kind: AiErrorKind) => boolean, factsAlone: boolean): Promise<string | null> {
    const segments = await this.segmentsOf(item.id);
    const short = await this.isShortNote(item.id);
    const alone = factsAlone || short;
    if (short && !factsAlone) await this.writeGraph(item, gen, segments, { concepts: [], atoms: [], relations: [] }, null);
    const parts = await this.partsOf(item, segments, alone);
    const { done, missed } = await runParts<Piece, Extraction>({
      parts,
      source: (part) => hashText((alone ? 'facts' : '') + JSON.stringify(part)),
      send: (part) =>
        this.inLine(async () => {
          await this.keep(item.id, gen);
          return cleanExtraction(await this.deps.ai.extract(part.map((p) => p.text), alone), part.length);
        }),
      revive: (saved, part) => cleanExtraction(saved, part.length),
      store: this.partStore(item.id, 'ideas'),
    });
    // A timeout is billed, so the queue never sends that part again by itself: the owner can, with Try again.
    if (missed.length && !missed.some((m) => m.error.kind === 'timeout') && !lastTry(missed[0].error.kind)) throw missed[0].error;
    const ex = joinExtractions(
      done.map(({ part, value }) => ({
        ...value,
        atoms: value.atoms.map((a) => ({ ...a, segment: part[a.segment].segment })),
        facts: value.facts?.map((f) => ({ ...f, segment: part[f.segment].segment })),
      })),
    );
    const complete = missed.length === 0;
    await this.keep(item.id, gen);
    if (alone) {
      const dropped = await this.db.transaction(async (tx) => (await isLive(tx, item.id, gen)) && (await this.endReading(tx, item, segments, ex.facts ?? [], complete, true)));
      if (dropped) await this.lib.dropOldPages();
      return null;
    }
    const write = this.graphLock.then(() => this.writeGraph(item, gen, segments, ex, complete));
    this.graphLock = write.catch(() => {});
    await write;
    if (complete || (await this.editedIdeas(item.id))) return null;
    const gaps = joinNeighbours(missed.map((m) => m.part), parts.flat()).map(([from, to]) => stretchLabel(segments[from.segment].locator, segments[to.segment].locator));
    return `No ideas from ${gaps.join(', ')}.`;
  }

  /** Never a note shared from another app: "I" in it is somebody else. Nor one with a password or a code in it. One nobody knows who wrote waits while Nexus may not ask. */
  private async mayGiveFacts(db: SqlPort, item: Item, segments: readonly Segment[]): Promise<'yes' | 'later' | 'never'> {
    if (item.kind !== 'note') return 'yes';
    const author = await noteAuthor(db, item.id);
    if (author === 'shared' || holdsSecret(segments.map((s) => s.text).join('\n'))) return 'never';
    return author === 'me' ? 'yes' : mayAskWrote(db, item.id);
  }

  /** `tx`: the write that makes the note, so a note never exists with its author still to come. */
  setNoteAuthor(itemId: string, author: 'me' | 'shared', tx: SqlPort = this.db): Promise<void> {
    return setNoteAuthor(tx, itemId, author);
  }

  /**
   * Reads items again for their facts, as after the owner's answer, before the older ones that wait for it. A note starts from its own text,
   * which may have changed; nothing else is read or transcribed again. One that is being read, or waits for it, starts over. `tx`: the write
   * that saves the answer.
   */
  async readAgain(itemIds: readonly string[], tx: SqlPort = this.db): Promise<void> {
    for (const id of itemIds) {
      await tx.run(
        `UPDATE kn_jobs SET facts = CASE WHEN status = 'done' THEN ? ELSE facts END,
           stage = CASE WHEN status <> 'done' THEN stage WHEN (SELECT kind FROM items WHERE id = item_id) = 'note' THEN 'text' ELSE 'graph' END,
           status = 'queued', gen = gen + 1, attempts = 0, pauses = 0, error = NULL, embed_only = 0, updated_at = 0
         WHERE item_id = ? AND status <> 'failed'`,
        [FACTS_ALONE, id],
      );
    }
  }

  /** True when a memory went, so its words have to leave the database's old pages too. */
  private async endReading(tx: SqlPort, item: Item, segments: readonly Segment[], facts: readonly Fact[], complete: boolean, alone: boolean): Promise<boolean> {
    const may = await this.mayGiveFacts(tx, item, segments);
    // With a part missing nobody knows what it still says, so nothing is taken away.
    const dropped = await saveFacts(tx, item, may === 'yes' ? facts : [], (segment) => segments[segment]?.locator ?? null, this.deps, complete || may !== 'yes');
    // While a question about it waits, what was read stays: the answer reads the item again from that (questions.ts).
    const waits = alone && (await tx.first('SELECT 1 FROM kn_question_items WHERE item_id = ?', [item.id])) !== null;
    if (complete && !waits) await tx.run("DELETE FROM kn_parts WHERE item_id = ? AND job = 'ideas'", [item.id]);
    await tx.run('UPDATE kn_jobs SET facts = ? WHERE item_id = ?', [complete && may !== 'later' ? 1 : null, item.id]);
    return dropped;
  }

  /** Items not read for facts yet, and about how many requests to an AI reading them takes. `held`: notes left out, since nobody knows who wrote them and Nexus may not ask. */
  async factsLeft(): Promise<{ items: number; requests: number; held?: number }> {
    const all = await this.unreadForFacts();
    const list = all.filter((x) => !x.held);
    const held = all.length - list.length;
    return { items: list.length, requests: list.reduce((n, x) => n + x.requests, 0), ...(held ? { held } : {}) };
  }

  /** How many wait to be read for facts alone. In the database, so it is right after a restart too. */
  async factsWaiting(): Promise<number> {
    return (await this.db.first("SELECT COUNT(*) AS n FROM kn_jobs WHERE facts = ? AND status IN ('queued', 'running')", [FACTS_ALONE]))?.n as number;
  }

  /** Only on the owner's word. Queued behind everything else; the items' ideas and links stay as they are. */
  async readForFacts(): Promise<number> {
    const ids = (await this.unreadForFacts()).filter((x) => !x.held).map((x) => x.id);
    await this.db.transaction(async (tx) => {
      for (const id of ids) {
        await tx.run(
          `UPDATE kn_jobs SET facts = ?, stage = 'graph', status = 'queued', gen = gen + 1, attempts = 0, pauses = 0, error = NULL, embed_only = 0, updated_at = ?
           WHERE item_id = ? AND status = 'done' AND facts IS NOT 1`,
          [FACTS_ALONE, this.deps.now(), id],
        );
      }
    });
    return ids.length;
  }

  /**
   * What was found stays; the rest can be read another day. An answer still on its way is not used. One that has its text or its search to do
   * first finishes that and ends there: `embed_only`, or without its mark it would be read in full.
   */
  async stopFacts(): Promise<void> {
    await this.db.run(
      `UPDATE kn_jobs SET facts = NULL, gen = gen + 1, attempts = 0, pauses = 0, error = NULL,
         embed_only = CASE WHEN stage = 'graph' THEN embed_only ELSE 1 END,
         status = CASE WHEN stage = 'graph' THEN 'done' ELSE 'queued' END,
         stage = CASE WHEN stage = 'graph' THEN 'done' ELSE stage END
       WHERE facts = ?`,
      [FACTS_ALONE],
    );
  }

  /** One read of the database for all of them. Only a note's text is needed, to leave out one with a password; for the rest its length will do. */
  private async unreadForFacts(): Promise<{ id: string; requests: number; held: boolean }[]> {
    const off = await questionsOff(this.db);
    const rows = await this.db.all(
      `SELECT j.item_id, i.kind, LENGTH(TRIM(s.text)) AS n, CASE WHEN i.kind = 'note' THEN s.text END AS note, a.author
       FROM kn_jobs j JOIN items i ON i.id = j.item_id JOIN kn_segments s ON s.item_id = j.item_id LEFT JOIN kn_note_authors a ON a.item_id = j.item_id
       WHERE j.status = 'done' AND j.facts IS NOT 1 AND a.author IS NOT 'shared' AND j.item_id NOT IN (SELECT item_id FROM kn_excluded)
         AND j.item_id NOT IN (SELECT item_id FROM item_sources) ORDER BY j.item_id, s.seq`,
    );
    const items = new Map<string, { kind: unknown; sizes: number[]; note: string; held: boolean }>();
    for (const r of rows) {
      const item = items.get(r.item_id as string) ?? { kind: r.kind, sizes: [], note: '', held: off && r.kind === 'note' && r.author === null };
      items.set(r.item_id as string, item);
      item.sizes.push(r.n as number);
      item.note += `${(r.note as string | null) ?? ''}\n`;
    }
    return [...items].filter(([, x]) => !holdsSecret(x.note)).map(([id, x]) => ({ id, requests: requestsFor(x.sizes, x.kind === 'audio'), held: x.held })).filter((x) => x.requests > 0);
  }

  /** `complete` null: a short note's ideas are cleared, and its facts are still to be read. */
  private async writeGraph(item: Item, gen: number, segments: Segment[], ex: Extraction, complete: boolean | null): Promise<void> {
    const { idOf, touched } = await this.resolve(ex.concepts, () => this.keep(item.id, gen));
    const now = this.deps.now();
    const src = srcId(item.id);

    const dropped = await this.db.transaction(async (tx) => {
      if (!(await isLive(tx, item.id, gen))) return false;
      // Ideas the owner edited or deleted are theirs now: they and their edges stay, and only the rest is read again.
      const own = typeof (await tx.first('SELECT own_ideas FROM kn_jobs WHERE item_id = ?', [item.id]))?.own_ideas === 'string';
      if (own) {
        await tx.run("DELETE FROM kn_edges WHERE item_id = ? AND from_id NOT IN (SELECT id FROM kn_nodes WHERE item_id = ? AND type = 'atom')", [item.id, item.id]);
      } else {
        await tx.run('DELETE FROM kn_edges WHERE item_id = ?', [item.id]);
        await tx.run("DELETE FROM kn_nodes WHERE item_id = ? AND type = 'atom'", [item.id]);
      }
      const lost = complete !== null && (await this.endReading(tx, item, segments, ex.facts ?? [], complete, false));
      await tx.run(
        `INSERT INTO kn_nodes (id, type, item_id, label, created_at) VALUES (?, 'source', ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET label = excluded.label`,
        [src, item.id, item.title, now],
      );
      for (const c of touched) {
        const [norm, ...aliases] = [...c.norms];
        if (c.isNew) {
          await tx.run("INSERT INTO kn_nodes (id, type, label, norm, aliases, embedding, created_at) VALUES (?, 'concept', ?, ?, ?, ?, ?)", [
            c.id,
            c.label,
            norm,
            JSON.stringify(aliases),
            c.embedding ? toBlob(c.embedding) : null,
            now,
          ]);
        } else {
          await tx.run('UPDATE kn_nodes SET aliases = ? WHERE id = ?', [JSON.stringify(aliases), c.id]);
        }
      }
      const edge = (from: string, to: string, rel: string, weight: number, evidence: string | null = null) =>
        from === to
          ? Promise.resolve()
          : tx.run('INSERT OR IGNORE INTO kn_edges (from_id, to_id, rel, weight, item_id, evidence) VALUES (?, ?, ?, ?, ?, ?)', [
              from,
              to,
              rel,
              weight,
              item.id,
              evidence,
            ]);
      for (const c of ex.concepts) await edge(src, idOf(c.label), 'MENTIONS', 0.5);
      for (const [i, a] of (own ? [] : ex.atoms).entries()) {
        const atomId = `${item.id}:${i}`;
        await tx.run("INSERT INTO kn_nodes (id, type, item_id, label, locator, task, created_at) VALUES (?, 'atom', ?, ?, ?, ?, ?)", [
          atomId,
          item.id,
          a.text,
          locJson(segments[a.segment]?.locator ?? null),
          a.task ? 1 : 0,
          now,
        ]);
        await edge(atomId, src, 'PART_OF', 1);
        for (const label of a.concepts) await edge(atomId, idOf(label), 'MENTIONS', 0.7);
      }
      for (const r of ex.relations) await edge(idOf(r.from), idOf(r.to), r.type, r.weight, r.evidence || null);
      await pruneConcepts(tx);
      return lost;
    });
    if (dropped) await this.lib.dropOldPages();
  }

  /** `check` runs right before the concept names go to the embedding model: the item may have been kept out while the concepts were read. */
  private async resolve(extracted: Extraction['concepts'], check: () => Promise<void>) {
    const rows = await this.db.all("SELECT id, label, norm, aliases, embedding FROM kn_nodes WHERE type = 'concept'");
    const pool: Concept[] = rows.map((r) => ({
      id: r.id as string,
      label: r.label as string,
      // folded again on read: a norm saved before the search fold grew (library step 8) must still meet the same label
      norms: new Set([r.norm as string, ...(JSON.parse(r.aliases as string) as string[])].map(normLabel)),
      embedding: r.embedding instanceof Uint8Array ? fromBlob(r.embedding) : null,
      isNew: false,
      changed: false,
    }));
    const byNorm = new Map<string, Concept>();
    for (const c of pool) for (const n of c.norms) byNorm.set(n, c);
    const absorb = (c: Concept, norms: string[]) => {
      for (const n of norms) {
        const owner = byNorm.get(n);
        if (owner && owner !== c) continue; // "React" stays React's even when "React Native" lists it as an alias
        if (!c.norms.has(n)) {
          c.norms.add(n);
          c.changed = true;
        }
        byNorm.set(n, c);
      }
    };

    const pending: { label: string; norms: string[] }[] = [];
    for (const e of extracted) {
      const norms = [...new Set([e.label, ...e.aliases].map(normLabel))];
      const hit = norms.map((n) => byNorm.get(n)).find((c) => c !== undefined);
      if (hit) absorb(hit, norms);
      else pending.push({ label: e.label, norms });
    }
    if (pending.length) await check();
    const vectors = pending.length ? await this.deps.ai.embed(pending.map((p) => p.label)) : [];
    for (const [i, p] of pending.entries()) {
      const exact = p.norms.map((n) => byNorm.get(n)).find((c) => c !== undefined); // an earlier pending label of this batch
      const [best] = exact ? [] : topK(pool.filter((c) => c.embedding), (c) => cosine(vectors[i], c.embedding as Float32Array), 1);
      const hit = exact ?? (best && best.score >= MERGE_AT ? best.item : undefined);
      if (hit) absorb(hit, p.norms);
      else {
        const c: Concept = { id: this.deps.newId(), label: p.label, norms: new Set(p.norms), embedding: vectors[i] ?? null, isNew: true, changed: true };
        pool.push(c);
        absorb(c, p.norms);
      }
    }
    const idOf = (label: string) => (byNorm.get(normLabel(label)) as Concept).id;
    return { idOf, touched: pool.filter((c) => c.isNew || c.changed) };
  }

  async related(itemId: string, limit = 5): Promise<{ item: Item; score: number }[]> {
    const rows = await this.db.all(`${SHARING} ORDER BY score DESC, item_id LIMIT ?`, [...sharing(itemId), limit]);
    const out: { item: Item; score: number }[] = [];
    for (const r of rows) {
      const item = await this.lib.getItem(r.item_id as string);
      if (item) out.push({ item, score: r.score as number });
    }
    return out;
  }

  /** The life-area probes embedded under the current model, or null when they must be embedded again. */
  private async storedProbes(): Promise<Float32Array[] | null> {
    const raw = (await this.db.first('SELECT value FROM kn_meta WHERE key = ?', [probeKey(this.deps.embedTag)]))?.value;
    if (typeof raw !== 'string') return null;
    try {
      const saved = JSON.parse(raw) as { probes?: unknown; vectors?: unknown };
      const want = LIFE_AREAS.map((a) => a.probe);
      if (!Array.isArray(saved.probes) || saved.probes.length !== want.length || saved.probes.some((p, i) => p !== want[i])) return null;
      if (!Array.isArray(saved.vectors) || saved.vectors.length !== want.length) return null;
      const vectors = saved.vectors.map((v) => (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number') ? Float32Array.from(v as number[]) : null));
      return vectors.every((v) => v !== null && v.length === vectors[0]?.length) ? (vectors as Float32Array[]) : null;
    } catch {
      return null;
    }
  }

  private async saveProbes(vectors: Float32Array[]): Promise<void> {
    if (vectors.length !== LIFE_AREAS.length) return;
    const value = JSON.stringify({ probes: LIFE_AREAS.map((a) => a.probe), vectors: vectors.map((v) => Array.from(v)) });
    await this.db.transaction(async (tx) => {
      await tx.run("DELETE FROM kn_meta WHERE key LIKE 'probes:%'");
      await tx.run('INSERT INTO kn_meta (key, value) VALUES (?, ?)', [probeKey(this.deps.embedTag), value]);
    });
  }

  async ask(question: string, ctx: AskContext = {}): Promise<AskReply> {
    const q = question.trim();
    // "from my messages", "last week", "in 2025": only those items are searched; the model still gets the whole question.
    const filters = parseAskFilters(q, this.deps.now());
    const scope = eligibleSql(filters);
    const profile = isProfileQuestion(q);
    const stored = profile ? await this.storedProbes() : null;
    // What is about health goes along only with a question about health, in an earlier turn as well.
    const answered = (ctx.earlier ?? []).filter((t) => t.answer !== null);
    const healthTurns = await this.healthTurns(answered);
    const mayAnswer = asksHealth(q) || ctx.withHealth === true;
    const turns = mayAnswer ? answered : answered.filter((t) => !healthTurns.has(t));
    const last = turns.at(-1);
    const both = last && !profile ? parseAskFilters(`${cut(last.question, MAX_QUESTION)} ${q}`, this.deps.now()) : null;
    const [qv, ...rest] = await this.deps.ai.embed([filters.rest, ...(both ? [both.rest] : []), ...(profile && !stored ? LIFE_AREAS.map((a) => a.probe) : [])]);
    if (profile && !stored) await this.saveProbes(rest);
    // shortcut: brute-force cosine over every chunk, read in pages; about 20k chunks stay quick, switch to sqlite-vec well beyond that.
    let found: Hit[];
    if (profile) {
      found = await this.profileHits(scope, stored ?? rest);
    } else {
      const fresh = await this.questionHits(scope, qv, filters.rest);
      found = fresh.hits;
      if (last && both) {
        // "from my notes" or "last week" in the question before still holds, unless this one names its own.
        const named = filters.scopes !== null || filters.since !== null;
        const cited = new Set(last.answer?.citations.map((c) => c.itemId));
        const again = await this.questionHits(named ? scope : eligibleSql(both), rest[0], both.rest, cited);
        found = inTurns([fresh.hits, again.hits, again.cited], ASK_CHUNKS + FOLLOW_UP_CHUNKS);
      }
    }
    const hits = await this.chunkRows(found);
    const hitItems = [...new Set(hits.map((h) => h.item.item_id as string))];
    const atoms = hitItems.length
      ? await this.db.all(
          `${WALK(hitItems.length)} SELECT n.item_id, n.label, n.locator, i.title, i.kind, s.app, s.source_at, MIN(walk.depth) AS d, COUNT(*) AS c
           FROM walk JOIN kn_nodes n ON n.id = walk.id JOIN items i ON i.id = n.item_id LEFT JOIN item_sources s ON s.item_id = n.item_id
           WHERE n.type = 'atom' AND n.item_id NOT IN (${marks(hitItems.length)}) AND ${scope.where}
           GROUP BY n.id ORDER BY d, c DESC, n.id LIMIT ?`,
          // Linked ideas obey the same rules as chunks: never a kept-out item, and only the sources and dates the question named.
          [...hitItems.map(srcId), 2, ...hitItems, ...scope.params, ASK_ATOMS],
        )
      : [];
    const source = (r: Row, text: unknown): Source => ({
      itemId: r.item_id as string,
      title: r.title as string,
      kind: r.kind as ItemKind,
      locator: loc(r.locator),
      text: text as string,
      origin: r.app === null || r.app === undefined ? null : sourceLabel({ app: r.app as SourceApp, sourceAt: r.source_at as number }),
    });
    const aboutCv = wantsCvs(q) || (last?.answer?.citations.some((c) => c.itemId.startsWith('cv:')) ?? false);
    const extras: Source[] = aboutCv ? (ctx.extras ?? []).map((e) => ({ itemId: e.id, title: e.title, kind: 'note', locator: null, text: e.text, origin: null })) : [];
    const lineOf = (s: Source) => `${s.origin ?? s.title}${s.locator ? ` (${locatorLabel(s.locator)})` : ''}: ${s.text}`;
    // A memory Nexus found is a numbered source of its item, so the question's own "from my messages" or "last week" holds for it too.
    const known = await memoriesFor(this.db, q, profile);
    const noted = filters.since === null && (filters.scopes === null || filters.scopes.includes('own')) ? known.flatMap((m) => (!m.own && m.source ? [{ m, from: m.source }] : [])) : [];
    const byPeople = new Set<Row>();
    for (const { item } of hits) if (await this.isStoredText(item)) byPeople.add(item);
    // `author` is set for stored text alone, so every other source, also one added here later, counts as written by an AI.
    const ranked: (Budgeted & Pick<SentText, 'author'> & { source: Source; memory?: string })[] = [
      ...noted.map(({ m, from }) => ({ source: { ...from, text: `About the user, in their voice: ${m.text}`, origin: null }, memory: memoryKey(m.id), tier: 'memory' as const, score: 0 })),
      ...extras.map((s) => ({ source: s, tier: 'cv' as const, score: 0 })),
      ...hits.map(({ item: r, score }) => {
        const s = source(r, r.text);
        return { source: s, tier: s.origin === null ? ('own' as const) : ('message' as const), score, ...(byPeople.has(r) ? { author: 'person' as const } : {}) };
      }),
      ...atoms.map((r) => ({ source: source(r, r.label), tier: 'atom' as const, score: 0 })),
    ].map((b) => ({ ...b, line: lineOf(b.source) }));
    // One question must not send the whole library: older turns and the weakest sources go first, and CVs are cut before the owner's own items.
    const talk = recentTalk(turns);
    // What the owner wrote about themselves goes along when it matches the question; their name only with a question about them.
    const told = known.filter((m) => m.own);
    const notes = asSentences(told);
    const about: AboutYou | undefined = notes ? { ...(profile ? ctx.about : {}), notes } : profile ? ctx.about : undefined;
    const always = [q, about?.name, about?.notes, ...talk.slice(-1).map(saidLine)].reduce((n, t) => n + (t?.length ?? 0), 0);
    const older = talk.slice(0, -1).map((t, i): Budgeted => ({ line: saidLine(t), tier: 'turn', score: i }));
    const answerWith = async (room: number): Promise<AskReply> => {
      const kept = fitSources([...ranked, ...older], room);
      const fitted = kept.filter((f) => f.index < ranked.length);
      const sent = talk.map((_, i) => i).filter((i) => i === talk.length - 1 || kept.some((f) => f.index === ranked.length + i));
      const earlier = sent.map((i) => talk[i]);
      // The answer may repeat an earlier one that went along, so it was made from everything that one was made from, all the way down.
      const sentTurns = sent.map((i) => turns[turns.length - talk.length + i]);
      const before = sentTurns.flatMap((t) => t.answer?.used ?? []);
      const sources: Source[] = fitted.map(({ index, line }) => {
        const s = ranked[index].source;
        const lost = ranked[index].line.length - line.length;
        return lost ? { ...s, text: s.text.slice(0, s.text.length - lost) } : s;
      });
      const lines = fitted.map((f) => f.line);
      if (!sources.length && !told.length) return { text: 'Nothing in your library matches that yet.', citations: [], used: [] };

      const text = normaliseCitations(await this.deps.ai.answer(q, lines, { profile, about, ...(earlier.length ? { earlier } : {}) }));
      const cited: number[] = [];
      for (const m of text.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)) {
        for (const n of m[1].split(',').map(Number)) if (n >= 1 && n <= sources.length && !cited.includes(n)) cited.push(n);
      }
      return {
        text,
        citations: cited.map((n) => ({ n, ...sources[n - 1] })),
        links: addressesIn([...fitted.map((f, i) => ({ text: sources[i].text, author: ranked[f.index].author })), { text: notes, author: 'person' }]).filter((l) => text.includes(l)),
        used: [...new Set([...told.map((m) => memoryKey(m.id)), ...fitted.flatMap((f, i) => [sources[i].itemId, ranked[f.index].memory ?? []].flat()), ...before])],
        ...(sentTurns.some((t) => healthTurns.has(t)) ? { health: true as const } : {}),
        ...(!mayAnswer && answered.slice(-MAX_TURNS_SENT).some((t) => healthTurns.has(t)) ? { leftOut: true as const } : {}),
      };
    };
    const room = Math.max(MIN_SOURCE_CHARS, ASK_SOURCE_CHARS - always);
    try {
      return await answerWith(room);
    } catch (err) {
      if (!(err instanceof AiError) || err.kind !== 'too_long') throw err;
      // The service counts tokens, and the same length holds more of them in numbers or Urdu than in English. It did no work, so it is asked once more with the best half.
      return answerWith(room / 2);
    }
  }

  /** Turns about health now: by a memory they were given, by what they say, or by one they were built on. Read each time, since the owner can switch a memory to health. */
  private async healthTurns(turns: readonly EarlierTurn[]): Promise<ReadonlySet<EarlierTurn>> {
    const keys = await healthMemoryKeys(this.db);
    return new Set(turns.filter((t) => t.answer?.health || t.answer?.used.some((u) => keys.has(u)) || isHealthText(`${t.question}\n${t.answer?.text ?? ''}`)));
  }

  /**
   * The best chunks by meaning and by exact words, merged by rank: invoice numbers and names have no meaning to embed, so the Library's
   * own word search finds them. `cited`: the best chunks of the items the last answer cited, which may be on another page.
   */
  private async questionHits(scope: Scope, vector: Float32Array, words: string, cited?: ReadonlySet<string>): Promise<{ hits: Hit[]; cited: Hit[] }> {
    const best = new Best<Row>(ASK_CHUNKS);
    const again = new Best<Row>(CITED_CHUNKS);
    await this.eachChunk(scope, (r, v) => {
      const score = cosine(vector, v);
      best.push(r, score);
      if (cited?.has(r.item_id as string)) again.push(r, score);
    });
    const byMeaning = best.items().filter((h) => h.score > 0).map((h) => h.item);
    return { hits: fuse([byMeaning, await this.wordHits(scope, words)], chunkKey, ASK_CHUNKS), cited: again.items() };
  }

  /** True when the chunk is the item's own stored text, written by a person or a document: its minutes are chunks too, and an AI wrote those. */
  private async isStoredText(r: Row): Promise<boolean> {
    if (!/https?:/i.test(r.text as string) || !writtenByPeople(r.kind as string, (r.app as string | null | undefined) ?? null)) return false; // without an address there is nothing to look up
    return chunkSegments(await this.segmentsOf(r.item_id as string)).some((c) => c.text === r.text);
  }

  /** Every chunk Ask may use, a page at a time in (item, chunk) order, with its vector; the text is read later for the few that win. */
  private async eachChunk(scope: Scope, visit: (r: Row, v: Float32Array) => void): Promise<void> {
    const size = Math.max(1, this.deps.askPage ?? ASK_PAGE);
    let after: SqlValue[] = ['', -1];
    for (;;) {
      const page = await this.db.all(
        `SELECT c.item_id, c.seq, c.embedding, s.app
         FROM kn_chunks c JOIN items i ON i.id = c.item_id LEFT JOIN item_sources s ON s.item_id = c.item_id
         WHERE (c.item_id, c.seq) > (?, ?) AND ${scope.where}
         ORDER BY c.item_id, c.seq LIMIT ?`,
        [...after, ...scope.params, size],
      );
      for (const r of page) visit(r, fromBlob(r.embedding as Uint8Array));
      if (page.length < size) return;
      const last = page[page.length - 1];
      after = [last.item_id as string, last.seq as number];
    }
  }

  /** The chunks with what a source line needs, in the order given. */
  private async chunkRows(found: { item: Row; score: number }[]): Promise<{ item: Row; score: number }[]> {
    const out: { item: Row; score: number }[] = [];
    for (const { item, score } of found) {
      const row = await this.db.first(
        `SELECT c.item_id, c.seq, c.text, c.locator, i.title, i.kind, s.app, s.source_at
         FROM kn_chunks c JOIN items i ON i.id = c.item_id LEFT JOIN item_sources s ON s.item_id = c.item_id
         WHERE c.item_id = ? AND c.seq = ?`,
        [item.item_id as string, item.seq as number],
      );
      if (row) out.push({ item: row, score });
    }
    return out;
  }

  /**
   * Chunks with the question's exact words, best first: the Library's full-text search (Urdu and Arabic spellings folded) ranks
   * the items, limited to items Ask may use, then each item gives the chunks that hold the most of the words.
   */
  private async wordHits(scope: Scope, question: string): Promise<Row[]> {
    const terms = askTerms(question);
    const match = ftsAnyQuery(terms);
    if (match === null) return [];
    const items = await this.db.all(
      `SELECT i.id FROM items_fts JOIN items i ON i.rid = items_fts.rowid LEFT JOIN item_sources s ON s.item_id = i.id
       WHERE items_fts MATCH ? AND EXISTS (SELECT 1 FROM kn_chunks c WHERE c.item_id = i.id) AND ${scope.where}
       ORDER BY bm25(items_fts, 10.0, 1.0), i.updated_at DESC, i.id LIMIT ?`,
      [match, ...scope.params, WORD_ITEMS],
    );
    const out: Row[] = [];
    for (const { id } of items) {
      const chunks = (await this.db.all('SELECT item_id, seq, text FROM kn_chunks WHERE item_id = ? ORDER BY seq', [id as string])).map((r) => ({
        r,
        n: termHits(terms, r.text as string),
      }));
      const matched = chunks.filter((c) => c.n > 0).sort((a, b) => b.n - a.n || (a.r.seq as number) - (b.r.seq as number));
      // The title alone matched: the item's first chunk stands for it.
      for (const c of matched.length ? matched.slice(0, WORD_CHUNKS_PER_ITEM) : chunks.slice(0, 1)) out.push({ item_id: c.r.item_id, seq: c.r.seq });
    }
    return out.slice(0, ASK_CHUNKS);
  }

  /**
   * A profile spreads the search over every life area. Each probe keeps its best chunks per pool while the pages stream past,
   * with room for every chunk an earlier probe can take, so the picks are the same as ranking the whole library at once.
   */
  private async profileHits(scope: Scope, probes: Float32Array[]): Promise<{ item: Row; score: number }[]> {
    const pools = [
      { own: true, quota: AREA_OWN },
      { own: false, quota: AREA_MESSAGES },
    ];
    const room = probes.length * (AREA_OWN + AREA_MESSAGES);
    const best = probes.map(() => pools.map((p) => new Best<Row>(p.quota * 4 + room)));
    await this.eachChunk(scope, (r, v) => {
      const pool = r.app === null || r.app === undefined ? 0 : 1;
      probes.forEach((probe, i) => best[i][pool].push(r, cosine(probe, v)));
    });
    const taken = new Set<string>();
    const perItem = new Map<string, number>();
    const out: { item: Row; score: number }[] = [];
    probes.forEach((_, i) =>
      pools.forEach(({ quota }, p) => {
        let n = 0;
        for (const { item, score } of best[i][p].items().filter((h) => !taken.has(chunkKey(h.item))).slice(0, quota * 4)) {
          const id = item.item_id as string;
          if (n === quota) break;
          if (score <= 0 || (perItem.get(id) ?? 0) >= PROFILE_PER_ITEM) continue;
          perItem.set(id, (perItem.get(id) ?? 0) + 1);
          taken.add(chunkKey(item));
          out.push({ item, score });
          n++;
        }
      }),
    );
    return out;
  }
}

// A run whose job was re-queued (an edit, or recover after a kill) must not overwrite newer results.
const isLive = async (tx: SqlPort, itemId: string, gen: number) => (await tx.first('SELECT gen FROM kn_jobs WHERE item_id = ?', [itemId]))?.gen === gen;
const storedMinutes = async (db: SqlPort, itemId: string): Promise<Minutes | null> => {
  const row = await db.first('SELECT body FROM kn_minutes WHERE item_id = ?', [itemId]);
  return row ? (JSON.parse(row.body as string) as Minutes) : null;
};
const isExcluded = async (db: SqlPort, itemId: string) => (await db.first('SELECT 1 FROM kn_excluded WHERE item_id = ?', [itemId])) !== null;

export const pruneConcepts = (db: SqlPort) =>
  db.run(
    `DELETE FROM kn_nodes WHERE type = 'concept'
     AND NOT EXISTS (SELECT 1 FROM kn_edges WHERE from_id = kn_nodes.id)
     AND NOT EXISTS (SELECT 1 FROM kn_edges WHERE to_id = kn_nodes.id)`,
  );
