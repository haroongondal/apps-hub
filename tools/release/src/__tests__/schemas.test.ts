import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { APPS } from '../apps.ts';
import { SCHEMAS, checkSchemas, countSteps, readVersion, type SchemaSource } from '../schemas.ts';

const ROOT = resolve(import.meta.dirname, '../../../..');

describe('schema registry', () => {
  it('has an entry (possibly empty) for every releasable app and nothing else', () => {
    assert.deepEqual(Object.keys(SCHEMAS).sort(), Object.keys(APPS).sort());
  });

  it('matches the version each source file declares today', () => {
    for (const [id, sources] of Object.entries(SCHEMAS)) {
      for (const s of sources) {
        if (s.kind === 'unversioned') continue;
        assert.equal(readVersion(readFileSync(join(ROOT, s.file), 'utf8'), s), s.version, `${id}: ${s.db} (${s.file}); update tools/release/src/schemas.ts`);
      }
    }
  });

  it('lists every file in the repo that declares or opens a database', () => {
    const declares = /SQLiteOpenHelper\(|PRAGMA user_version\s*=|SCHEMA_VERSION\s*=|\bDB_VERSION\s*=|export const \w+_STEPS: readonly string\[\]|openDatabaseAsync\(|openOrCreateDatabase\(/;
    const skip = /node_modules|\/__tests__\/|\/test\/|\.test\.|^apps\/(autonomous-browsing|sieve|strongroom-extension|pdf-editor-desktop|design-editor)\//;
    // A database opened in one file with its version kept in another names the opener in `openedIn`.
    const known = new Set(Object.values(SCHEMAS).flat().flatMap((s) => [s.file, ...(s.kind === 'const' && s.openedIn ? [s.openedIn] : [])]));
    const files = execFileSync('git', ['ls-files', 'apps', 'packages'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((f) => /\.(kt|java|swift|ts|tsx)$/.test(f) && !skip.test(f));
    const missing = files.filter((f) => declares.test(readFileSync(join(ROOT, f), 'utf8')) && !known.has(f));
    assert.deepEqual(missing, [], 'a new database or schema declaration: register it in tools/release/src/schemas.ts');
  });
});

describe('countSteps', () => {
  it('counts string literals, ignoring comments, escapes and brackets inside them', () => {
    const text = 'export const STEPS: readonly string[] = [\n  // note ] "x"\n  `a [ ] \\` b`,\n  "c",\n  /* ] */ \'d\',\n];\nconst OTHER = ["z"];';
    assert.equal(countSteps(text, 'STEPS'), 3);
    assert.equal(countSteps(text, 'OTHER'), 1);
    assert.equal(countSteps(text, 'MISSING'), null);
    assert.equal(countSteps('const STEPS = [`a`', 'STEPS'), null);
  });
});

describe('countSteps against the real migration lists', () => {
  // The rollback guard reads the step count from source text; the app migrates by the array's real length. A string
  // joined with `+`, a spread or a computed entry would make the two differ, so compare them for every steps source.
  it('counts exactly as many steps as each array really holds', async () => {
    const steps = Object.values(SCHEMAS).flat().filter((s): s is Extract<SchemaSource, { kind: 'steps' }> => s.kind === 'steps');
    assert.ok(steps.length >= 3);
    for (const s of steps) {
      const mod = (await import(join(ROOT, s.file))) as Record<string, unknown>;
      const list = mod[s.name];
      assert.ok(Array.isArray(list), `${s.file}: ${s.name} is not exported as an array`);
      assert.equal(countSteps(readFileSync(join(ROOT, s.file), 'utf8'), s.name), list.length, `${s.file}: ${s.name}`);
    }
  });
});

describe('readVersion', () => {
  const pragma: SchemaSource = { kind: 'const', db: 'd', file: 'f', pattern: /PRAGMA user_version = (\d+)/g, version: 0 };
  it('takes the highest match and null when nothing matches', () => {
    assert.equal(readVersion('PRAGMA user_version = 1; PRAGMA user_version = 2', pragma), 2);
    assert.equal(readVersion('nothing', pragma), null);
  });
});

const tmp = mkdtempSync(join(tmpdir(), 'release-schemas-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e.com' };
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();

const CLIP = (SCHEMAS.clipboard[0] as Extract<SchemaSource, { kind: 'const' }>).file;
const clipSource = (v: number) => `object ClipSchema {\n  const val VERSION = ${v}\n}\n`;
function commit(repo: string, files: Record<string, string>): string {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(repo, f, '..'), { recursive: true });
    writeFileSync(join(repo, f), text);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-m', 'c');
  return git(repo, 'rev-parse', 'HEAD');
}

describe('checkSchemas', () => {
  const repo = join(tmp, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '-b', 'main');
  const v1 = commit(repo, { [CLIP]: clipSource(1) });
  const v2 = commit(repo, { [CLIP]: clipSource(2) });
  const renamed = commit(repo, { [CLIP]: 'class ClipStore { val db = Helper("clips.db") }\n' });
  const none = commit(repo, { [CLIP]: '', [`${CLIP}.gone`]: 'x' });
  git(repo, 'rm', '-q', CLIP, `${CLIP}.gone`);
  git(repo, 'commit', '-m', 'drop');
  const dropped = git(repo, 'rev-parse', 'HEAD');

  it('flags a target whose schema is older than the one it would replace', () => {
    assert.deepEqual(checkSchemas(repo, 'clipboard', v1, [v2]), [{ app: 'clipboard', db: 'clips.db', target: 1, current: 2, verdict: 'newer' }]);
  });

  it('passes an equal schema, and a target that never had the database', () => {
    assert.equal(checkSchemas(repo, 'clipboard', v2, [v2])[0].verdict, 'ok');
    assert.deepEqual(checkSchemas(repo, 'clipboard', dropped, [v2])[0], { app: 'clipboard', db: 'clips.db', target: null, current: 2, verdict: 'ok' });
  });

  it('cannot rule out a file whose constant is no longer readable', () => {
    assert.equal(checkSchemas(repo, 'clipboard', renamed, [v2])[0].verdict, 'unknown');
    assert.equal(checkSchemas(repo, 'clipboard', v1, [renamed])[0].verdict, 'unknown');
    assert.equal(checkSchemas(repo, 'clipboard', none, [v2])[0].verdict, 'unknown');
  });

  const OLD = CLIP.replace('/android/src/main/java', '/android/src/main/kotlin');
  const newRepo = (name: string) => {
    const dir = join(tmp, name);
    mkdirSync(dir);
    git(dir, 'init', '-b', 'main');
    return dir;
  };

  const verdicts = (repo: string, target: string, refs: string[]) => checkSchemas(repo, 'clipboard', target, refs)[0];

  it('a registered file missing at a commit while the app folder exists is unknown, whatever happened to it', () => {
    const renamed = newRepo('renamed');
    const r1 = commit(renamed, { [OLD]: clipSource(1), 'apps/clipboard/App.tsx': 'x' });
    mkdirSync(join(renamed, CLIP, '..'), { recursive: true });
    git(renamed, 'mv', OLD, CLIP);
    const r2 = commit(renamed, { [CLIP]: clipSource(2) });
    for (const [target, refs] of [[r1, [r2]], [r2, [r1]]] as const) assert.equal(verdicts(renamed, target, [...refs]).verdict, 'unknown');
    assert.equal(verdicts(renamed, r1, [r2]).reason, 'missing');
    assert.match(verdicts(renamed, r1, [r2]).why ?? '', /^is not in the older build's files/);

    const extracted = newRepo('extracted');
    const repoKt = 'apps/clipboard/modules/clipboard-core/android/src/main/java/expo/modules/clipboardcore/android/Repo.kt';
    const e1 = commit(extracted, { [repoKt]: 'class Repo {\n  val h = SQLiteOpenHelper(context, "clips.db", null, 1)\n  fun a() {}\n}\n', 'apps/clipboard/App.tsx': 'x' });
    const e2 = commit(extracted, { [repoKt]: 'class Repo {\n  fun a() {}\n}\n', [CLIP]: clipSource(2) });
    for (const [target, refs] of [[e1, [e2]], [e2, [e1]]] as const) assert.equal(verdicts(extracted, target, [...refs]).verdict, 'unknown');

    const syntax = newRepo('syntax');
    const s1 = commit(syntax, { [OLD]: clipSource(1), 'apps/clipboard/App.tsx': 'x' });
    const s2 = commit(syntax, { [CLIP]: 'class ClipDatabase : SQLiteOpenHelper(context, NAME, null, DB_VERSION)\n', [OLD]: 'moved\n' });
    for (const [target, refs] of [[s1, [s2]], [s2, [s1]]] as const) assert.equal(verdicts(syntax, target, [...refs]).verdict, 'unknown');
  });

  it('a target from before the database existed is unknown too, and only an absent app folder is absent', () => {
    const young = newRepo('young');
    const early = commit(young, { 'apps/clipboard/App.tsx': 'x' });
    const added = commit(young, { [CLIP]: clipSource(2) });
    assert.equal(verdicts(young, early, [added]).verdict, 'unknown');
    assert.equal(verdicts(young, added, [early]).verdict, 'unknown');
    const noApp = commit(young, { 'apps/other/App.tsx': 'x' });
    git(young, 'rm', '-q', '-r', 'apps/clipboard');
    git(young, 'commit', '-m', 'drop');
    assert.equal(verdicts(young, git(young, 'rev-parse', 'HEAD'), [added]).verdict, 'ok');
    assert.equal(noApp.length, 40);
  });

  it('cannot decide when the file never existed in the history', () => {
    const lone = newRepo('lone');
    const a = commit(lone, { 'apps/clipboard/App.tsx': 'x' });
    const b = commit(lone, { 'apps/clipboard/App.tsx': 'y' });
    assert.equal(verdicts(lone, a, [b]).verdict, 'unknown');
  });

  it('takes the highest schema of several commits, and says unknown when the commits cannot be named or are only a guess', () => {
    assert.equal(checkSchemas(repo, 'clipboard', v2, [v1, v2])[0].verdict, 'ok');
    assert.deepEqual(checkSchemas(repo, 'clipboard', v1, [v1, v2])[0], { app: 'clipboard', db: 'clips.db', target: 1, current: 2, verdict: 'newer' });
    assert.equal(checkSchemas(repo, 'clipboard', v2, null)[0].verdict, 'unknown');
    assert.equal(checkSchemas(repo, 'clipboard', v1, [v2], false)[0].verdict, 'unknown');
    assert.equal(checkSchemas(repo, 'clipboard', v2, [v2], false)[0].verdict, 'ok');
  });

  it('has nothing to check for an app without a database or an unknown id', () => {
    assert.deepEqual(checkSchemas(repo, 'deputy', v1, [v2]), []);
    assert.deepEqual(checkSchemas(repo, 'nope', v1, [v2]), []);
  });

  it('reads a Clipboard build from before ClipSchema, where ClipStore held the version', () => {
    const clip = SCHEMAS.clipboard[0] as Extract<SchemaSource, { kind: 'const' }>;
    const former = clip.formerly?.[0];
    assert.ok(former, 'Clipboard names where the clips.db version lived before ClipSchema.kt');
    assert.equal(clip.openedIn, former.file);
    const store = (v: number) => `class ClipStore : SQLiteOpenHelper(context, "clips.db", null, ${v}) {}\n`;
    const moved = newRepo('clip-moved');
    const o2 = commit(moved, { [former.file]: store(2) });
    const m3 = commit(moved, { [former.file]: 'class ClipStore : SQLiteOpenHelper(context, "clips.db", null, ClipSchema.VERSION) {}\n', [clip.file]: clipSource(3) });
    assert.deepEqual(checkSchemas(moved, 'clipboard', o2, [m3])[0], { app: 'clipboard', db: 'clips.db', target: 2, current: 3, verdict: 'newer' });
    assert.equal(checkSchemas(moved, 'clipboard', m3, [o2])[0].verdict, 'ok');
  });

  it('reads an older build where it kept the constant before it moved (Inflow before InflowMigration)', () => {
    const inflow = SCHEMAS.inflow[0] as Extract<SchemaSource, { kind: 'const' }>;
    const former = inflow.formerly?.[0];
    assert.ok(former, 'Inflow names where SCHEMA_VERSION lived before InflowMigration.kt');
    const store = (v: number) => `class SqlItemStore {\n  companion object {\n    private const val SCHEMA_VERSION = ${v}\n  }\n}\n`;
    const moved = newRepo('moved');
    const o11 = commit(moved, { [former.file]: store(11) });
    const o12 = commit(moved, { [former.file]: store(12) });
    const m12 = commit(moved, { [former.file]: 'class SqlItemStore {}\n', [inflow.file]: 'object InflowMigration {\n  const val SCHEMA_VERSION = 12\n}\n' });
    const m13 = commit(moved, { [inflow.file]: 'object InflowMigration {\n  const val SCHEMA_VERSION = 13\n}\n' });
    const check = (target: string, refs: string[]) => checkSchemas(moved, 'inflow', target, refs)[0];
    assert.deepEqual(check(o12, [m12]), { app: 'inflow', db: inflow.db, target: 12, current: 12, verdict: 'ok' });
    assert.deepEqual(check(o11, [m12]), { app: 'inflow', db: inflow.db, target: 11, current: 12, verdict: 'newer' });
    assert.deepEqual(check(m12, [o11, m13]), { app: 'inflow', db: inflow.db, target: 12, current: 13, verdict: 'newer' });
    // Where the file was moved, the old location is never read, even if it still holds a stale constant.
    const stale = commit(moved, { [former.file]: store(99) });
    assert.equal(check(stale, [m13]).target, 13);
    // An old location without the constant still cannot be read.
    const gone = newRepo('gone');
    const g = commit(gone, { [former.file]: 'class SqlItemStore {}\n' });
    const g2 = commit(gone, { [inflow.file]: 'object InflowMigration {\n  const val SCHEMA_VERSION = 12\n}\n' });
    assert.equal(checkSchemas(gone, 'inflow', g, [g2])[0].verdict, 'unknown');
  });

  it('reads the real Inflow build from just before its upgrade moved (when this checkout has it)', (t) => {
    const before = '7a5a975d^';
    try {
      execFileSync('git', ['cat-file', '-e', `${before}:apps/inflow`], { cwd: ROOT, stdio: 'ignore' });
    } catch {
      t.skip('commit 7a5a975d is not in this checkout');
      return;
    }
    const [c] = checkSchemas(ROOT, 'inflow', before, ['HEAD']);
    assert.equal(c.target, 12);
    // HEAD's archive moved past 12 (v13, 2026-12-18): that build is then older than what phones hold.
    assert.equal(c.verdict, (c.current as number) > 12 ? 'newer' : 'ok');
  });

  it('reads the real tree: every registered database is readable at HEAD', () => {
    for (const id of Object.keys(SCHEMAS)) for (const c of checkSchemas(ROOT, id, 'HEAD', ['HEAD'])) assert.equal(c.verdict, 'ok', `${id} ${c.db}`);
  });
});
