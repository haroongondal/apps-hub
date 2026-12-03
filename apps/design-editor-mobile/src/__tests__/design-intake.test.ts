import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DESIGN_MAX_BYTES, NOT_A_DESIGN, designName, designPages, isDesignCopy, problemNote, receiveDesign, type DesignDeps, type DesignRead } from '../editor/design-intake.ts';
import { savedFrom, savedLabel } from '../editor/saved-share.ts';
import { redirectSystemPath } from '../../app/+native-intent.ts';

const FILES = 'file:///data/user/0/com.haroon.designeditor/files/';
const COPY = `${FILES}shared-design/1700.json`;
const DESIGN = JSON.stringify({ version: 2, W: 1080, H: 1080, pages: [{ objects: [] }, { objects: [] }] });

function fake(read: DesignRead | null, text = DESIGN) {
  const removed: string[] = [];
  const deps: DesignDeps = {
    take: async () => read,
    read: async () => text,
    remove: async uri => { removed.push(uri); },
  };
  return { deps, removed };
}

test('a shared design is offered with its name, size and pages, and nothing is deleted', async () => {
  const f = fake({ uri: COPY, name: 'Eid card.json', bytes: 2048, problem: null });
  assert.deepEqual(await receiveDesign(f.deps), { kind: 'offer', uri: COPY, title: 'Eid card', bytes: 2048, pages: 2 });
  assert.deepEqual(f.removed, []);
});

test('nothing waiting gives nothing', async () => {
  assert.equal(await receiveDesign(fake(null).deps), null);
});

test('a JSON file that is not a design is deleted and explained', async () => {
  for (const text of ['[1,2]', '{"W":0,"H":10,"pages":[{}]}', '{"W":10,"H":10,"pages":[]}', '{"W":10,"H":10,"pages":[1]}', '{"a":1}', 'not json']) {
    const f = fake({ uri: COPY, name: 'x.json', bytes: 10, problem: null }, text);
    assert.deepEqual(await receiveDesign(f.deps), { kind: 'refused', note: NOT_A_DESIGN }, text);
    assert.deepEqual(f.removed, [COPY]);
  }
});

test('a version 1 design with one canvas counts as one page', () => {
  assert.equal(designPages(JSON.stringify({ W: 800, H: 600, canvas: { objects: [] } })), 1);
});

test('what the phone refused is explained in plain words, and a leftover copy is deleted', async () => {
  for (const [problem, words] of [['blocked', /sends as a file/], ['too_big', /30 MB/], ['no_space', /free space/], ['not_design', /isn't a design/], ['unreadable', /Share it again/], ['odd', /Share it again/]] as const) {
    const f = fake({ uri: '', name: 'x.json', bytes: 0, problem });
    const got = await receiveDesign(f.deps);
    assert.equal(got?.kind, 'refused');
    assert.match(got?.kind === 'refused' ? got.note : '', words);
    assert.equal(problemNote(problem), got?.kind === 'refused' ? got.note : '');
  }
  const over = fake({ uri: COPY, name: 'big.json', bytes: DESIGN_MAX_BYTES + 1, problem: null });
  assert.deepEqual(await receiveDesign(over.deps), { kind: 'refused', note: problemNote('too_big') });
  assert.deepEqual(over.removed, [COPY]);
});

test('a file that cannot be read is refused and deleted', async () => {
  const f = fake({ uri: COPY, name: 'x.json', bytes: 10, problem: null });
  f.deps.read = async () => { throw new Error('gone'); };
  assert.deepEqual(await receiveDesign(f.deps), { kind: 'refused', note: NOT_A_DESIGN });
  assert.deepEqual(f.removed, [COPY]);
});

test('names lose folders, .json and control characters, and are at most 80 characters', () => {
  assert.equal(designName('../../Poster.JSON'), 'Poster');
  assert.equal(designName('a\u0000b\nc.json'), 'abc');
  assert.equal(designName(''), 'Shared design');
  assert.equal(designName('.json'), 'Shared design');
  assert.equal(Array.from(designName('ع'.repeat(200))).length, 80);
});

test('names lose direction overrides and invisible marks, but keep joiners Urdu and emoji need', () => {
  assert.equal(designName('Poster\u202Enosj.exe.json'), 'Posternosj.exe');
  assert.equal(designName('\u2067Menu\u2069\u200F\u200E\uFEFF\u200B.json'), 'Menu');
  assert.equal(designName('\u202Ejson'), 'json');
  assert.equal(designName('\u061Cنقشہ\u061C.json'), 'نقشہ');
  assert.equal(designName('\u202E.json'), 'Shared design');
  assert.equal(designName('می\u200Cخانہ.json'), 'می\u200Cخانہ');
  assert.equal(designName('👨\u200D👩\u200D👧 trip.json'), '👨\u200D👩\u200D👧 trip');
});

test('only the copy the app made can be opened or deleted from the Open screen', () => {
  assert.equal(isDesignCopy(COPY, FILES), true);
  assert.equal(isDesignCopy(`${FILES}autosave.json`, FILES), false);
  assert.equal(isDesignCopy(`${FILES}shared-design/../autosave.json`, FILES), false);
  assert.equal(isDesignCopy(`${FILES}shared-design/1700.json/../../x`, FILES), false);
  assert.equal(isDesignCopy('content://evil/shared-design/1.json', FILES), false);
});

test('a design opened from Files starts on the home screen, not on its address', () => {
  assert.equal(redirectSystemPath({ path: 'content://com.android.providers.downloads.documents/document/12', initial: true }), '/');
  assert.equal(redirectSystemPath({ path: 'content://x/y', initial: false }), null);
  assert.equal(redirectSystemPath({ path: 'designeditor://editor', initial: true }), 'designeditor://editor');
});

test('the Share bar names the file, never the folder', () => {
  assert.equal(savedLabel({ path: 'Pictures/Design Editor/Eid card.png', ext: 'png' }), 'Picture saved: Eid card.png');
  assert.equal(savedLabel({ path: 'Documents/Design Editor/Eid card.json', ext: 'json' }), 'Design saved: Eid card.json');
  assert.equal(savedFrom('png', ''), null);
  assert.equal(savedFrom('png', null), null);
  assert.deepEqual(savedFrom('pdf', 'Documents/Design Editor/a.pdf'), { path: 'Documents/Design Editor/a.pdf', ext: 'pdf' });
});

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const KT = 'modules/design-media/android/src/main/java/expo/modules/designmedia/';

test('wiring: the pictures inbox skips design files, and the design copy keeps the share checks', () => {
  assert.match(src(`${KT}android/Shares.kt`), /if \(isDesignIntent\(intent\.action, intent\.type\)\) return/);
  const intake = src(`${KT}android/DesignIntake.kt`);
  for (const rule of ['FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY', 'designSource(', 'isOwnAuthority(', 'insidePrivateDirs(', 'copyCapped(source, it, DESIGN_MAX_BYTES)', 'looksLikeDesign(']) {
    assert.ok(intake.includes(rule), rule);
  }
  assert.ok(!/startActivity|sendBroadcast|openOutputStream/.test(intake), 'the intake only copies');
});

test('wiring: Share sends only the file saved last, and the editor opens a shared design only after Open', () => {
  assert.match(src(`${KT}DesignMediaModule.kt`), /AsyncFunction\("shareSaved"\) \{ path: String -> Intents\.share\(context, DesignSaves\.lastSaved\(path\)\) \}/);
  assert.match(src(`${KT}android/DesignSaves.kt`), /last\?\.takeIf \{ it\.first == path \}/);
  const editor = src('app/editor.tsx');
  assert.match(editor, /shared\.current\?\.asked \? await takeShared\(shared\) : await pickDesign\(\)/);
  assert.match(editor, /isDesignCopy\(uri, FileSystem\.documentDirectory/);
  assert.match(src('app/open-design.tsx'), /router\.dismissTo\(\{ pathname: '\/editor', params: \{ name, shared: copy \} \}\)/);
});

test('a design whose page is not a number from 1 to 8000 px is not offered, and a name loses line breaks and half an emoji', () => {
  const doc = (W: unknown, H: unknown) => JSON.stringify({ W, H, pages: [{ objects: [] }] });
  assert.equal(designPages(doc(8000, 1)), 1);
  for (const [W, H] of [[8001, 100], [100, Number.MAX_SAFE_INTEGER], [0.5, 100], [100, 1e308]]) assert.equal(designPages(doc(W, H)), null, `${W} x ${H}`);
  assert.equal(designPages('{"W":1e999,"H":100,"pages":[{}]}'), null);
  assert.equal(designName(`Card\u2028two\u2029.json`), 'Cardtwo');
  assert.equal(designName(`${'😀'.repeat(20)}\ud83d.json`), '😀'.repeat(20));
  assert.equal(designName('\udc00x'), 'x');
});
