export const KNOWLEDGE_STEPS: readonly string[] = [
  `
CREATE TABLE kn_jobs (
  item_id    TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  stage      TEXT NOT NULL CHECK (stage IN ('text', 'embed', 'graph', 'done')),
  status     TEXT NOT NULL CHECK (status IN ('queued', 'running', 'failed', 'done')),
  gen        INTEGER NOT NULL DEFAULT 0,    -- bumped by enqueue, so a run that started before an edit can't finish it
  attempts   INTEGER NOT NULL DEFAULT 0,
  error      TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX kn_jobs_queue ON kn_jobs (status, updated_at);

-- Kept so later stages never pay again for a transcript or OCR.
CREATE TABLE kn_segments (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  seq     INTEGER NOT NULL,
  text    TEXT NOT NULL,
  locator TEXT,
  PRIMARY KEY (item_id, seq)
) WITHOUT ROWID;

CREATE TABLE kn_chunks (
  item_id   TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  seq       INTEGER NOT NULL,
  text      TEXT NOT NULL,
  locator   TEXT,
  embedding BLOB NOT NULL,
  PRIMARY KEY (item_id, seq)
) WITHOUT ROWID;

CREATE TABLE kn_nodes (
  id         TEXT PRIMARY KEY,
  type       TEXT NOT NULL CHECK (type IN ('source', 'concept', 'atom')),
  item_id    TEXT REFERENCES items(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  norm       TEXT,
  aliases    TEXT NOT NULL DEFAULT '[]',
  locator    TEXT,
  embedding  BLOB,
  created_at INTEGER NOT NULL
);
CREATE INDEX kn_nodes_item ON kn_nodes (item_id);
CREATE INDEX kn_nodes_norm ON kn_nodes (norm) WHERE type = 'concept';

-- One row per (edge, item that asserted it), so re-indexing an item removes only its own claims.
CREATE TABLE kn_edges (
  id       INTEGER PRIMARY KEY,
  from_id  TEXT NOT NULL REFERENCES kn_nodes(id) ON DELETE CASCADE,
  to_id    TEXT NOT NULL REFERENCES kn_nodes(id) ON DELETE CASCADE,
  rel      TEXT NOT NULL,
  weight   REAL NOT NULL DEFAULT 0.5,
  item_id  TEXT REFERENCES items(id) ON DELETE CASCADE,    -- NULL: linked by hand
  evidence TEXT
);
CREATE UNIQUE INDEX kn_edges_unique ON kn_edges (from_id, to_id, rel, ifnull(item_id, ''));
CREATE INDEX kn_edges_to ON kn_edges (to_id);
CREATE INDEX kn_edges_item ON kn_edges (item_id);
`,
  `
-- Which embedding model made the stored vectors. Vectors from two models are not comparable.
CREATE TABLE kn_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
  `
-- Items the owner kept out of Nexus. Nothing indexes them again until they are taken off this list.
CREATE TABLE kn_excluded (
  item_id     TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  excluded_at INTEGER NOT NULL
);
`,
  `
-- Minutes of a recording, made only when the owner taps for them. Cites in body point at kn_segments.seq.
CREATE TABLE kn_minutes (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  body    TEXT NOT NULL,     -- JSON Minutes (minutes.ts)
  source  TEXT NOT NULL,     -- fingerprint of the transcript it was made from
  made_at INTEGER NOT NULL
);
`,
  `
-- 1 when new minutes re-queued a finished item at the embed stage: it embeds them and stops, without making its graph again.
ALTER TABLE kn_jobs ADD COLUMN embed_only INTEGER NOT NULL DEFAULT 0;
`,
  `
-- Pauses per stage for an AI service that did not answer (types.ts BOUNDED_PAUSE); after MAX_PAUSES the next one counts as an attempt, so a request that never works ends as failed.
ALTER TABLE kn_jobs ADD COLUMN pauses INTEGER NOT NULL DEFAULT 0;
`,
  `
-- Finished parts of a long transcript's minutes or ideas, kept only until the whole result is saved, so a retry sends just what is missing.
CREATE TABLE kn_parts (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  job     TEXT NOT NULL CHECK (job IN ('minutes', 'ideas')),
  source  TEXT NOT NULL,     -- hash of the text the part was made from
  body    TEXT NOT NULL,
  PRIMARY KEY (item_id, job, source)
) WITHOUT ROWID;
`,
  `
-- 1 when the idea is something to do, 0 when it is not: only the first offers Add to Inflow and Do with Deputy. NULL for ideas from before this, which keep their buttons.
ALTER TABLE kn_nodes ADD COLUMN task INTEGER;
`,
  `
-- When Inflow last took all the tasks of these minutes at once, so they are not offered as a whole again. NULL: not yet, or made again since.
ALTER TABLE kn_minutes ADD COLUMN added_at INTEGER;
`,
  `
-- Set when the owner edits or deletes an idea: a hash of the text it was then. Indexing leaves such an item's ideas alone.
ALTER TABLE kn_jobs ADD COLUMN own_ideas TEXT;
-- Two items the owner said are not related. Ids in a fixed order (a_id < b_id), so a pair is stored once.
CREATE TABLE kn_unlinked (
  a_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  b_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (a_id, b_id)
) WITHOUT ROWID;
`,
  `
-- The chat with Nexus, kept on the phone until New chat. AUTOINCREMENT: an answer that comes back after New chat never lands on a newer question.
CREATE TABLE kn_turns (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer   TEXT,    -- JSON AskReply without the passages; NULL while waiting, after an error, and once an item it used is gone
  note     TEXT,    -- a line of Nexus's own under the answer, never sent
  error    TEXT     -- why there is no answer; 'gone' when an item it used is gone
);
CREATE TABLE kn_turn_items (
  turn_id INTEGER NOT NULL REFERENCES kn_turns(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (turn_id, item_id)
) WITHOUT ROWID;
CREATE INDEX kn_turn_items_item ON kn_turn_items (item_id);
-- An answer goes with any item it used, however that item goes: deleted, kept out, or its app switched off.
CREATE TRIGGER kn_turn_source_gone AFTER DELETE ON kn_turn_items
BEGIN
  UPDATE kn_turns SET answer = NULL, note = NULL, error = 'gone' WHERE id = old.turn_id;
END;
`,
  `
-- What Nexus knows about the owner, one line each.
CREATE TABLE kn_memories (
  id         TEXT PRIMARY KEY,
  text       TEXT NOT NULL,
  health     INTEGER,              -- 1: sent only with a question about health, 0: not; NULL: its words decide (memory.ts)
  own        INTEGER NOT NULL,     -- 1: written or changed by the owner
  created_at INTEGER NOT NULL
);
-- The one box from before, a line each.
INSERT INTO kn_memories (id, text, health, own, created_at)
  WITH RECURSIVE lines(n, line, rest) AS (
    SELECT 0, '', replace(value, char(13), '') || char(10) FROM kn_meta WHERE key = 'about:notes'
    UNION ALL
    SELECT n + 1, trim(substr(rest, 1, instr(rest, char(10)) - 1), char(9) || ' '), substr(rest, instr(rest, char(10)) + 1) FROM lines WHERE rest <> ''
  )
  SELECT 'about' || n, line, NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM lines WHERE line <> '' ORDER BY n;
DELETE FROM kn_meta WHERE key = 'about:notes';
`,
  `
-- A memory Nexus found in an item: what it is about and its value, folded. NULL for one the owner wrote.
ALTER TABLE kn_memories ADD COLUMN kind TEXT;
ALTER TABLE kn_memories ADD COLUMN who TEXT;
ALTER TABLE kn_memories ADD COLUMN value TEXT;
CREATE TABLE kn_memory_items (
  memory_id TEXT NOT NULL REFERENCES kn_memories(id) ON DELETE CASCADE,
  item_id   TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  locator   TEXT,
  PRIMARY KEY (memory_id, item_id)
) WITHOUT ROWID;
CREATE INDEX kn_memory_items_item ON kn_memory_items (item_id);
-- One Nexus found goes with the last item that says it, however that item goes; one the owner changed is theirs and stays.
CREATE TRIGGER kn_memory_source_gone AFTER DELETE ON kn_memory_items
BEGIN
  DELETE FROM kn_memories WHERE id = old.memory_id AND own = 0 AND NOT EXISTS (SELECT 1 FROM kn_memory_items WHERE memory_id = old.memory_id);
END;
-- The chat answers that were given a memory go with it.
CREATE TRIGGER kn_memory_gone AFTER DELETE ON kn_memories
BEGIN
  UPDATE kn_turns SET answer = NULL, note = NULL, error = 'gone' WHERE instr(answer, '"mem:' || old.id || '"') > 0;
END;
-- What the owner deleted or changed, so it never comes back by itself. Only hashes: the words are gone.
CREATE TABLE kn_memory_blocks (
  slot    TEXT NOT NULL,             -- what it was about
  item_id TEXT NOT NULL DEFAULT '',  -- that item may say nothing more about it; '': no item may say these words about it
  words   TEXT NOT NULL,             -- JSON list; empty with an item
  PRIMARY KEY (slot, item_id, words)
) WITHOUT ROWID;
-- 1: read for facts, 2: waiting to be read for facts alone, NULL: not read for facts.
ALTER TABLE kn_jobs ADD COLUMN facts INTEGER;
`,
  `
-- What Nexus could not tell by itself (questions.ts). body: JSON; NULL once answered or skipped, so only the key is left and it is never asked again.
CREATE TABLE kn_questions (
  key        TEXT PRIMARY KEY,
  body       TEXT,
  memory_id  TEXT REFERENCES kn_memories(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE kn_question_items (
  key     TEXT NOT NULL REFERENCES kn_questions(key) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (key, item_id)
) WITHOUT ROWID;
CREATE INDEX kn_question_items_item ON kn_question_items (item_id);
-- A waiting question holds words of its items, so it goes with the last of them.
CREATE TRIGGER kn_question_source_gone AFTER DELETE ON kn_question_items
BEGIN
  DELETE FROM kn_questions WHERE key = old.key AND body IS NOT NULL AND NOT EXISTS (SELECT 1 FROM kn_question_items WHERE key = old.key);
END;
-- Who the owner's notes and recordings name without saying who they are to the owner.
CREATE TABLE kn_people (
  norm    TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (norm, item_id)
) WITHOUT ROWID;
CREATE INDEX kn_people_item ON kn_people (item_id);
`,
  `
-- Whose words a note holds: 'me' typed in Nexus, 'shared' sent from another app. No row: nobody knows, so the note gives no facts and Nexus asks.
CREATE TABLE kn_note_authors (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  author  TEXT NOT NULL CHECK (author IN ('me', 'shared'))
);
`,
];
