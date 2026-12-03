// Seeded state machine over the Library's folders, items, tags and search against a plain model: folders are created,
// renamed, moved (never into themselves) and deleted (their items and subfolders move up); items are added, retitled,
// moved and deleted; tags are set, renamed, merged and deleted; and some changes are undone (renamed or moved back), which
// must give back exactly the state before. Titles are Urdu and Arabic words in any spelling the search folds (yeh, heh and
// kaf forms, Arabic-Indic digits, marks, tatweel, joiners) plus Latin; folder and tag names add accented capitals.
// After every step: the folder tree, item places and counts, the tags of each item and the tag list match the model;
// names are unique among siblings and tags ignoring case; and a search in any spelling finds exactly the items whose words
// start with the words searched. Prints the seed and the last steps on failure.
import test from 'node:test';
import assert from 'node:assert/strict';

import { LibraryError } from '../errors.ts';
import { Library } from '../library.ts';
import { normalizeForSearch } from '../normalize.ts';
import { serialPort } from '../sql.ts';
import { nodeRawSql } from './node-sql.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { int, chance: (p: number) => next() < p, pick: <T>(xs: readonly T[]): T => xs[int(xs.length)]! };
}
type Rng = ReturnType<typeof rng>;

// Folded letters and the spellings that fold to each.
const SPELLINGS: Record<string, string[]> = {
  'ی': ['ی', 'ي', 'ى'],
  'ہ': ['ہ', 'ه', 'ھ', 'ة'],
  'ک': ['ک', 'ك'],
  '2': ['2', '۲', '٢'],
  '7': ['7', '۷', '٧'],
  'م': ['م'],
  'د': ['د'],
  'ر': ['ر'],
  'س': ['س'],
  'ا': ['ا'],
  b: ['b', 'B'],
  o: ['o', 'O'],
};
const FOLDED = Object.keys(SPELLINGS);
const NOISE = ['َ', 'ِ', 'ّ', 'ـ', '‌'];
const word = (r: Rng) => Array.from({ length: 1 + r.int(4) }, () => r.pick(FOLDED)).join('');
// The same word as someone else might type it: another spelling of each letter, marks and joiners between.
const respell = (r: Rng, w: string) => [...w].map((ch) => r.pick(SPELLINGS[ch] ?? [ch]) + (r.chance(0.2) ? r.pick(NOISE) : '')).join('');
const NAME_PARTS = ['Tax', 'tax', 'TAX', 'École', 'école', 'Ärzte', 'ärzte', 'Ödeme', 'ödeme', 'میڈیکل', 'بل', 'Bills', 'bills'];
const name = (r: Rng) => (r.chance(0.8) ? r.pick(NAME_PARTS) : `${r.pick(NAME_PARTS)} ${r.int(3)}`);

// What "the same name" means for folders and tags.
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
// The search's view of a text: folded as indexed, lower case, split into words.
const words = (text: string) => normalizeForSearch(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

interface MFolder {
  name: string;
  parent: string | null;
}
interface MItem {
  title: string;
  folder: string | null;
  tags: string[]; // tag ids
}

async function run(seed: number, steps: number) {
  const r = rng(seed);
  const log: string[] = [];
  const fail = (what: string): never => assert.fail(`seed=${seed}: ${what}\n  ${log.slice(-25).join('\n  ')}`);
  let n = 0;
  let t = 1_000;
  const lib = await Library.open(serialPort(nodeRawSql()), { now: () => ++t, newId: () => (++n).toString(36).padStart(16, '0') });

  const folders = new Map<string, MFolder>();
  const items = new Map<string, MItem>();
  const tags = new Map<string, string>(); // id → name
  const counts = { ok: 0, refused: 0, searches: 0, undone: 0 };

  const siblings = (parent: string | null, except: string | null) => [...folders].filter(([id, f]) => f.parent === parent && id !== except);
  const isUnder = (id: string, ancestor: string): boolean => {
    for (let at: string | null = id; at !== null; at = folders.get(at)!.parent) if (at === ancestor) return true;
    return false;
  };
  const pruneTags = () => {
    for (const id of tags.keys()) if (![...items.values()].some((i) => i.tags.includes(id))) tags.delete(id);
  };

  // Runs `op` on the Library; `expect` is the model's answer: an error code, or a change to apply to the model.
  async function step(what: string, op: () => Promise<any>, expect: string | ((value: any) => void)) {
    log.push(what);
    let got: string | null = null;
    let value: unknown;
    try {
      value = await op();
    } catch (e) {
      if (!(e instanceof LibraryError)) return fail(`${what} threw ${e}`);
      got = e.code;
    }
    if (typeof expect === 'string') {
      if (got !== expect) fail(`${what}: expected ${expect}, got ${got ?? 'success'}`);
      counts.refused++;
    } else {
      if (got !== null) fail(`${what}: expected success, got ${got}`);
      expect(value);
      counts.ok++;
    }
  }

  async function snapshot() {
    const all = await lib.list({ everywhere: true, limit: 10_000 });
    const tree: string[] = [];
    const walk = async (parent: string | null, path: string) => {
      for (const f of await lib.listFolders(parent)) {
        tree.push(`${path}/${f.name} (${f.itemCount})`);
        await walk(f.id, `${path}/${f.name}`);
      }
    };
    await walk(null, '');
    const tagList = (await lib.listTags()).map((x) => `${x.name}:${x.itemCount}`).sort();
    const itemTags = await Promise.all(all.map(async (i) => `${i.id}:${i.title}:${i.folderId}:${(await lib.tagsFor(i.id)).map((x) => x.name).join(',')}`));
    return JSON.stringify({ tree: tree.sort(), tagList, itemTags: itemTags.sort() });
  }

  async function check() {
    // Folders: each parent lists exactly the model's children, with their item counts.
    for (const parent of [null, ...folders.keys()]) {
      const got = (await lib.listFolders(parent)).map((f) => `${f.id}:${f.name}:${f.itemCount}`).sort();
      const want = siblings(parent, null).map(([id, f]) => `${id}:${f.name}:${[...items.values()].filter((i) => i.folder === id).length}`).sort();
      if (JSON.stringify(got) !== JSON.stringify(want)) fail(`folders under ${parent}: ${JSON.stringify(got)} != ${JSON.stringify(want)}`);
      const names = siblings(parent, null).map(([, f]) => f.name);
      if (names.some((x, i) => names.some((y, j) => i < j && sameName(x, y)))) fail(`two folders under ${parent} share a name: ${names}`);
    }
    // Items: titles and places.
    const all = (await lib.list({ everywhere: true, limit: 10_000 })).map((i) => `${i.id}:${i.title}:${i.folderId}`).sort();
    const want = [...items].map(([id, i]) => `${id}:${i.title}:${i.folder}`).sort();
    if (JSON.stringify(all) !== JSON.stringify(want)) fail(`items ${JSON.stringify(all)} != ${JSON.stringify(want)}`);
    // Tags: the list with counts, each item's tags, unique ignoring case.
    const tagList = (await lib.listTags()).map((x) => `${x.id}:${x.name}:${x.itemCount}`).sort();
    const wantTags = [...tags].map(([id, nm]) => `${id}:${nm}:${[...items.values()].filter((i) => i.tags.includes(id)).length}`).sort();
    if (JSON.stringify(tagList) !== JSON.stringify(wantTags)) fail(`tags ${JSON.stringify(tagList)} != ${JSON.stringify(wantTags)}`);
    const tagNames = [...tags.values()];
    if (tagNames.some((x, i) => tagNames.some((y, j) => i < j && sameName(x, y)))) fail(`two tags share a name: ${tagNames}`);
    for (const [id, i] of items) {
      const got = (await lib.tagsFor(id)).map((x) => x.id).sort();
      if (JSON.stringify(got) !== JSON.stringify([...i.tags].sort())) fail(`tags of ${id}: ${got} != ${i.tags}`);
    }
    // Paths: the breadcrumb of a random folder.
    if (folders.size) {
      const id = r.pick([...folders.keys()]);
      const path: string[] = [];
      for (let at: string | null = id; at !== null; at = folders.get(at)!.parent) path.unshift(folders.get(at)!.name);
      const got = (await lib.folderPath(id)).map((f) => f.name);
      if (JSON.stringify(got) !== JSON.stringify(path)) fail(`path of ${id}: ${got} != ${path}`);
    }
  }

  async function search() {
    if (!items.size) return;
    // Words of a random title (or a start of them), spelled another way; sometimes a word nobody has.
    const source = words(r.pick([...items.values()]).title);
    const picked = Array.from({ length: 1 + r.int(2) }, () => (r.chance(0.1) ? word(r) : r.pick(source)));
    const typed = picked.map((w) => respell(r, [...w].slice(0, 1 + r.int([...w].length)).join('')));
    const q = typed.join(r.pick([' ', '  ', ' ‌ ']));
    const qWords = words(q);
    const want = [...items].filter(([, i]) => qWords.every((w) => words(i.title).some((d) => d.startsWith(w)))).map(([id]) => id).sort();
    const got = (await lib.search(q, { limit: 10_000 })).map((h) => h.id).sort();
    counts.searches++;
    if (JSON.stringify(got) !== JSON.stringify(want)) fail(`search ${JSON.stringify(q)} (${qWords}) found ${got}, expected ${want}`);
  }

  let undo: { what: string; op: () => Promise<unknown>; apply: () => void; before: string } | null = null;

  for (let s = 0; s < steps; s++) {
    const k = r.int(100);
    const anyFolder = () => (folders.size && r.chance(0.85) ? r.pick([...folders.keys()]) : null);
    const missing = 'zzzzzzzzzzzzzzzz';
    if (k < 10) {
      const nm = name(r);
      const parent = r.chance(0.05) ? missing : anyFolder();
      const expect =
        parent === missing ? 'not_found' : siblings(parent, null).some(([, f]) => sameName(f.name, nm)) ? 'duplicate_name' : (f: { id: string }) => void folders.set(f.id, { name: nm, parent });
      await step(`create folder ${nm} in ${parent}`, () => lib.createFolder(nm, parent), expect);
    } else if (k < 18 && folders.size) {
      const id = r.pick([...folders.keys()]);
      const f = folders.get(id)!;
      const nm = r.chance(0.1) ? 'a/b' : name(r);
      const old = f.name;
      const expect = nm.includes('/') ? 'invalid_name' : siblings(f.parent, id).some(([, x]) => sameName(x.name, nm)) ? 'duplicate_name' : () => void (f.name = nm);
      const before = await snapshot();
      await step(`rename folder ${id} ${old} -> ${nm}`, () => lib.renameFolder(id, nm), expect);
      if (typeof expect !== 'string') undo = { what: `rename ${id} back to ${old}`, op: () => lib.renameFolder(id, old), apply: () => void (f.name = old), before };
    } else if (k < 26 && folders.size) {
      const id = r.pick([...folders.keys()]);
      const f = folders.get(id)!;
      const to = anyFolder();
      const from = f.parent;
      const expect =
        to !== null && isUnder(to, id) ? 'cycle' : siblings(to, id).some(([, x]) => sameName(x.name, f.name)) ? 'duplicate_name' : () => void (f.parent = to);
      const before = await snapshot();
      await step(`move folder ${id} into ${to}`, () => lib.moveFolder(id, to), expect);
      if (typeof expect !== 'string') undo = { what: `move ${id} back into ${from}`, op: () => lib.moveFolder(id, from), apply: () => void (f.parent = from), before };
    } else if (k < 31 && folders.size) {
      const id = r.pick([...folders.keys()]);
      const f = folders.get(id)!;
      const children = siblings(id, null);
      const clash = children.some(([, c]) => siblings(f.parent, id).some(([, s2]) => sameName(s2.name, c.name)));
      await step(`delete folder ${id} ${f.name}`, () => lib.deleteFolder(id), clash ? 'duplicate_name' : () => {
        for (const i of items.values()) if (i.folder === id) i.folder = f.parent;
        for (const [, c] of children) c.parent = f.parent;
        folders.delete(id);
      });
      undo = null;
    } else if (k < 45) {
      const title = Array.from({ length: 1 + r.int(3) }, () => respell(r, word(r))).join(' ');
      const folder = r.chance(0.03) ? missing : anyFolder();
      await step(`add item ${JSON.stringify(title)} in ${folder}`, () => lib.createItem({ kind: 'note', title, folderId: folder }), folder === missing ? 'not_found' : (i: { id: string }) => void items.set(i.id, { title, folder, tags: [] }));
    } else if (k < 52 && items.size) {
      const id = r.pick([...items.keys()]);
      const i = items.get(id)!;
      const title = Array.from({ length: 1 + r.int(3) }, () => respell(r, word(r))).join(' ');
      const old = i.title;
      const before = await snapshot();
      await step(`retitle ${id} ${JSON.stringify(title)}`, () => lib.updateItem(id, { title }), () => void (i.title = title));
      undo = { what: `retitle ${id} back`, op: () => lib.updateItem(id, { title: old }), apply: () => void (i.title = old), before };
    } else if (k < 58 && items.size) {
      const id = r.pick([...items.keys()]);
      const i = items.get(id)!;
      const to = anyFolder();
      const from = i.folder;
      const before = await snapshot();
      await step(`move item ${id} into ${to}`, () => lib.updateItem(id, { folderId: to }), () => void (i.folder = to));
      undo = { what: `move item ${id} back`, op: () => lib.updateItem(id, { folderId: from }), apply: () => void (i.folder = from), before };
    } else if (k < 62 && items.size) {
      const id = r.pick([...items.keys()]);
      await step(`delete item ${id}`, () => lib.deleteItem(id), () => {
        items.delete(id);
        pruneTags();
      });
      undo = null;
    } else if (k < 72 && items.size) {
      const id = r.pick([...items.keys()]);
      const wanted = Array.from({ length: r.int(4) }, () => name(r));
      await step(`tag ${id} ${JSON.stringify(wanted)}`, () => lib.setItemTags(id, wanted), (got: { id: string; name: string }[]) => {
        const mine: string[] = [];
        for (const nm of wanted) {
          if (mine.some((t2) => sameName(tags.get(t2)!, nm))) continue;
          let tagId = [...tags].find(([, x]) => sameName(x, nm))?.[0];
          if (!tagId) {
            // A new tag: the Library chose its id; the model takes it from the answer by its spelling.
            tagId = got.find((x) => x.name === nm.trim())?.id ?? fail(`new tag ${nm} missing from ${JSON.stringify(got)}`);
            tags.set(tagId, nm.trim());
          }
          mine.push(tagId);
        }
        items.get(id)!.tags = mine;
        pruneTags();
      });
    } else if (k < 78 && tags.size) {
      const id = r.pick([...tags.keys()]);
      const nm = name(r);
      const merge = r.chance(0.5);
      const clash = [...tags].find(([other, x]) => other !== id && sameName(x, nm))?.[0];
      await step(`rename tag ${tags.get(id)} -> ${nm}${merge ? ' (merge)' : ''}`, () => lib.renameTag(id, nm, { merge }), clash && !merge ? 'duplicate_name' : () => {
        if (!clash) return void tags.set(id, nm);
        for (const i of items.values()) if (i.tags.includes(id)) i.tags = [...new Set(i.tags.map((x) => (x === id ? clash : x)))];
        tags.delete(id);
      });
    } else if (k < 81 && tags.size) {
      const id = r.pick([...tags.keys()]);
      await step(`delete tag ${tags.get(id)}`, () => lib.deleteTag(id), () => {
        for (const i of items.values()) i.tags = i.tags.filter((x) => x !== id);
        tags.delete(id);
      });
    } else if (k < 86 && undo) {
      const u = undo;
      undo = null;
      await step(`undo: ${u.what}`, u.op, u.apply);
      counts.undone++;
      if ((await snapshot()) !== u.before) fail(`undo did not give back the state before: ${await snapshot()} != ${u.before}`);
    } else {
      await search();
    }
    await check();
    // Anything not a rename or move of the thing an undo names makes that undo stale.
    if (!/^(rename folder|move folder|retitle|move item)/.test(log.at(-1)!)) undo = null;
  }
  return counts;
}

test('folders, items, tags and search under random changes and undos match a plain model', async () => {
  const total = { ok: 0, refused: 0, searches: 0, undone: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    const c = await run(seed, 120);
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += c[k];
  }
  console.log(JSON.stringify(total));
  for (const k of Object.keys(total) as (keyof typeof total)[]) assert.ok(total[k] > 100, `only ${total[k]} ${k}`);
});
