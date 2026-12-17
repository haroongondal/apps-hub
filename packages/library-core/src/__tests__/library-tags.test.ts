import test from 'node:test';
import assert from 'node:assert/strict';

import { LibraryError } from '../errors.ts';
import { names, openLibrary, titles } from './helpers.ts';

const code = (c: string) => (e: unknown) => e instanceof LibraryError && e.code === c;

test('tags are created on first use, trimmed, and deduped ignoring case', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  const tags = await lib.setItemTags(a.id, ['  Tax ', 'tax', 'TAX', 'medical']);
  assert.deepEqual(names(tags), ['medical', 'Tax']); // first spelling kept, sorted ignoring case
  assert.deepEqual(names(await lib.listTags()), ['medical', 'Tax']);
});

test('an existing tag keeps its spelling when another item types it differently', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  const b = await lib.createItem({ kind: 'pdf', title: 'B' });
  await lib.setItemTags(a.id, ['tax']);
  await lib.setItemTags(b.id, ['TAX']);
  assert.deepEqual(names(await lib.listTags()), ['tax']);
  assert.deepEqual(names(await lib.tagsFor(b.id)), ['tax']);
});

// One item's list already folded "Ödeme" and "ödeme" together (JavaScript case); another item typing the other spelling
// must not get a second tag, as SQLite's NOCASE (ASCII only) gave it.
test('names that differ only in the case of an accented or non-Latin letter are one tag', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  const b = await lib.createItem({ kind: 'pdf', title: 'B' });
  await lib.setItemTags(a.id, ['Ödeme', 'École', 'Ärzte']);
  await lib.setItemTags(b.id, ['ödeme', 'ÉCOLE']);
  assert.deepEqual(names(await lib.listTags()), ['Ärzte', 'École', 'Ödeme']);
  assert.deepEqual(names(await lib.tagsFor(b.id)), ['École', 'Ödeme']);
  const arzte = (await lib.listTags()).find((t) => t.name === 'Ärzte')!;
  await assert.rejects(lib.renameTag(arzte.id, 'ödeme'), code('duplicate_name'));
  const merged = await lib.renameTag(arzte.id, 'ödeme', { merge: true });
  assert.equal(merged.name, 'Ödeme');
  assert.equal(merged.itemCount, 2);
});

test('setItemTags replaces the set and counts items per tag', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  const b = await lib.createItem({ kind: 'pdf', title: 'B' });
  await lib.setItemTags(a.id, ['x', 'y']);
  await lib.setItemTags(b.id, ['y']);
  assert.deepEqual((await lib.listTags()).map((t) => [t.name, t.itemCount]), [['x', 1], ['y', 2]]);
  await lib.setItemTags(a.id, ['z']);
  assert.deepEqual(names(await lib.tagsFor(a.id)), ['z']);
  assert.deepEqual((await lib.listTags()).map((t) => [t.name, t.itemCount]), [['y', 1], ['z', 1]]);
});

test('filtering by a tag shows only its items, and the tag disappears with its last item (AC-3)', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  const b = await lib.createItem({ kind: 'scan', title: 'B' });
  await lib.createItem({ kind: 'pdf', title: 'C' });
  await lib.setItemTags(a.id, ['tax']);
  await lib.setItemTags(b.id, ['tax']);
  const tax = (await lib.listTags())[0];
  assert.deepEqual(titles(await lib.list({ everywhere: true, tagId: tax.id, sort: 'title' })), ['A', 'B']);

  await lib.setItemTags(a.id, []);
  assert.deepEqual(titles(await lib.list({ everywhere: true, tagId: tax.id })), ['B']);
  await lib.setItemTags(b.id, ['other']);
  assert.deepEqual(names(await lib.listTags()), ['other']); // "tax" is gone
  assert.deepEqual(await lib.list({ everywhere: true, tagId: tax.id }), []);
});

test('tag names are validated and the item must exist', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  for (const bad of ['', '   ', 'x'.repeat(101), 'bad\u0000tag']) {
    await assert.rejects(lib.setItemTags(a.id, ['ok', bad]), code('invalid_name'), JSON.stringify(bad));
  }
  assert.deepEqual(await lib.listTags(), []); // the failed call left nothing behind
  await assert.rejects(lib.setItemTags('0000000000000000', ['x']), code('not_found'));
  await lib.setItemTags(a.id, ['x'.repeat(100)]);
});

test('tagsFor an item with no tags is empty', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  assert.deepEqual(await lib.tagsFor(a.id), []);
});

test('changing tags does not bump updated_at', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  await lib.setItemTags(a.id, ['x']);
  assert.equal((await lib.getItem(a.id))!.updatedAt, a.updatedAt);
});

test('renameTag changes the name on every item, and a case-only change is a rename', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  const b = await lib.createItem({ kind: 'pdf', title: 'B' });
  await lib.setItemTags(a.id, ['tax']);
  await lib.setItemTags(b.id, ['tax']);
  const [tax] = await lib.listTags();
  const renamed = await lib.renameTag(tax.id, '  Taxes 2026 ');
  assert.deepEqual([renamed.id, renamed.name, renamed.itemCount], [tax.id, 'Taxes 2026', 2]);
  assert.deepEqual(names(await lib.tagsFor(a.id)), ['Taxes 2026']);
  assert.deepEqual(names(await lib.tagsFor(b.id)), ['Taxes 2026']);
  assert.equal((await lib.renameTag(tax.id, 'TAXES 2026')).name, 'TAXES 2026');
  assert.equal((await lib.getItem(a.id))!.updatedAt, a.updatedAt);
});

test('renameTag onto an existing name is a clear error that changes nothing, unless merge is asked for', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  const b = await lib.createItem({ kind: 'pdf', title: 'B' });
  await lib.setItemTags(a.id, ['tax', 'bills']);
  await lib.setItemTags(b.id, ['Taxes', 'bills']);
  const byName = async (n: string) => (await lib.listTags()).find((t) => t.name === n)!;
  const tax = await byName('tax');
  await assert.rejects(lib.renameTag(tax.id, 'TAXES'), code('duplicate_name'));
  assert.deepEqual(names(await lib.listTags()), ['bills', 'tax', 'Taxes']);

  const merged = await lib.renameTag(tax.id, 'TAXES', { merge: true });
  assert.deepEqual([merged.name, merged.itemCount], ['Taxes', 2]); // the existing tag keeps its spelling
  assert.deepEqual(names(await lib.listTags()), ['bills', 'Taxes']);
  assert.deepEqual(names(await lib.tagsFor(a.id)), ['bills', 'Taxes']);
  assert.deepEqual(names(await lib.tagsFor(b.id)), ['bills', 'Taxes']); // no duplicate link for the item that had both
});

test('renameTag validates the name and the tag must exist', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  await lib.setItemTags(a.id, ['x']);
  const [x] = await lib.listTags();
  for (const bad of ['', '   ', 'x'.repeat(101), 'bad\u0000tag']) {
    await assert.rejects(lib.renameTag(x.id, bad), code('invalid_name'), JSON.stringify(bad));
  }
  await assert.rejects(lib.renameTag('0000000000000000', 'y'), code('not_found'));
  assert.deepEqual(names(await lib.listTags()), ['x']);
});

test('deleteTag removes it from every item and leaves the items alone', async () => {
  const { lib } = await openLibrary();
  const a = await lib.createItem({ kind: 'pdf', title: 'A' });
  const b = await lib.createItem({ kind: 'scan', title: 'B' });
  await lib.setItemTags(a.id, ['tax', 'keep']);
  await lib.setItemTags(b.id, ['tax']);
  const tax = (await lib.listTags()).find((t) => t.name === 'tax')!;
  await lib.deleteTag(tax.id);
  assert.deepEqual(names(await lib.listTags()), ['keep']);
  assert.deepEqual(names(await lib.tagsFor(a.id)), ['keep']);
  assert.deepEqual(await lib.tagsFor(b.id), []);
  assert.deepEqual(titles(await lib.list({ everywhere: true, sort: 'title' })), ['A', 'B']);
  await assert.rejects(lib.deleteTag(tax.id), code('not_found'));
});
