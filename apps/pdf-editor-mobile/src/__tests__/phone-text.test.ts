import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { forgetGonePages, readOnPhone, readPicture, type PhoneTextDeps } from '../scan/phone-text.ts';

type Page = Awaited<ReturnType<PhoneTextDeps['pages']>>[number];
const page = (pageId: string, over: Partial<Page> = {}): Page => ({ pageId, kind: 'page', ocrState: 'pending', picture: `${pageId}:1`, text: '', ...over });

function phone(pages: Page[], over: Partial<PhoneTextDeps> = {}) {
  const state = { saved: {} as Record<string, string>, body: null as string | null, read: [] as string[] };
  const deps: PhoneTextDeps = {
    pages: async () => pages,
    saved: async () => state.saved,
    save: async (texts) => void (state.saved = { ...texts }),
    read: async (pageId) => (state.read.push(pageId), `text of ${pageId}`),
    setBody: async (text) => void (state.body = text),
    goOn: async () => true,
    ...over,
  };
  return { deps, state };
}

test('a new scan is read on the phone, page by page, into Library search', async () => {
  const p = phone([page('a'), page('b')]);
  assert.equal(await readOnPhone(p.deps), true);
  assert.equal(p.state.body, 'text of a\n\ntext of b');
  assert.equal(await readOnPhone(p.deps), false, 'nothing is read twice');
  assert.deepEqual(p.state.read, ['a', 'b']);
});

test('only pages that are new or changed are read again, and gone ones are forgotten', async () => {
  const pages = [page('a'), page('b')];
  const p = phone(pages);
  await readOnPhone(p.deps);
  pages.splice(0, 2, page('b', { picture: 'b:2' }), page('c'));
  await readOnPhone(p.deps);
  assert.deepEqual(p.state.read, ['a', 'b', 'b', 'c']);
  assert.deepEqual(Object.keys(p.state.saved), ['b:2', 'c:1']);
  assert.equal(p.state.body, 'text of b\n\ntext of c');
});

test('a deleted page is forgotten at once, with nothing left to read and no page added', async () => {
  const pages = [page('a'), page('b')];
  const p = phone(pages);
  await readOnPhone(p.deps);
  pages.splice(0, 1);
  await forgetGonePages(p.deps);
  assert.equal(p.state.body, 'text of b');
  assert.deepEqual(p.state.saved, { 'b:1': 'text of b' });
  assert.deepEqual(p.state.read, ['a', 'b'], 'nothing is read for it');
});

test('a page deleted while the app was closing is forgotten by the next run, also in a scan nobody may read', async () => {
  const pages = [page('a'), page('b')];
  const p = phone(pages);
  await readOnPhone(p.deps);
  pages.splice(1, 1);
  assert.equal(await readOnPhone({ ...p.deps, goOn: async () => false }), true);
  assert.equal(p.state.body, 'text of a');
  assert.deepEqual(Object.keys(p.state.saved), ['a:1']);
});

test('a page Read for Ask had read leaves search too when it is deleted', async () => {
  const p = phone([page('b', { ocrState: 'done', text: 'kept' })]);
  p.state.body = 'gone page\n\nkept';
  await forgetGonePages(p.deps);
  assert.equal(p.state.body, 'kept');
});

test('a page deleted or read for Ask while the phone reads another is not written back', async () => {
  const pages = [page('a'), page('b')];
  const p = phone(pages);
  const read = p.deps.read;
  p.deps.read = async (id) => {
    const text = await read(id);
    if (id === 'b') pages.splice(0, 2, page('b', { ocrState: 'done', text: 'better b' })); // meanwhile: a deleted, b read for Ask
    return text;
  };
  await readOnPhone(p.deps);
  assert.equal(p.state.body, 'better b');
  assert.ok(!('a:1' in p.state.saved));
});

test('deleting a page on its screen forgets its text there and then', () => {
  const screen = readFileSync(join(import.meta.dirname, '..', '..', 'app/scan/page.tsx'), 'utf8');
  assert.match(screen, /deletePage\(id, pageId\);[\s\S]{0,400}await forgetPage\(id/);
});

test('text the owner had Nexus read stays, and the phone reads the other pages only', async () => {
  const p = phone([page('a', { ocrState: 'done', text: 'better text' }), page('b')]);
  await readOnPhone(p.deps);
  assert.deepEqual(p.state.read, ['b']);
  assert.equal(p.state.body, 'better text\n\ntext of b');
});

test('a scan of cards is not read, a page without its picture is left out', async () => {
  const cards = phone([page('a', { kind: 'card' })]);
  assert.equal(await readOnPhone(cards.deps), false);
  assert.deepEqual([cards.state.read, cards.state.body], [[], null]);
  const gone = phone([page('a', { picture: null }), page('b')]);
  await readOnPhone(gone.deps);
  assert.equal(gone.state.body, 'text of b');
});

test('leaving the app or keeping the scan out stops between two pages, and the next run goes on from there', async () => {
  let left = 1;
  const p = phone([page('a'), page('b')], { goOn: async () => left-- > 0 });
  await readOnPhone(p.deps);
  assert.deepEqual(p.state.read, ['a']);
  assert.equal(p.state.body, 'text of a');
  left = 9;
  await readOnPhone(p.deps);
  assert.deepEqual(p.state.read, ['a', 'b']);
});

test('a scan the phone has given up on is not reported as read, or it would be tried for ever', async () => {
  const p = phone([page('a')], { goOn: async () => false });
  assert.equal(await readOnPhone(p.deps), false);
  assert.deepEqual([p.state.read, p.state.body], [[], null]);
});

test('a page that gives almost nothing in one language is tried in the other', async () => {
  const tried: string[] = [];
  const reader = (found: Record<string, string>) => async (lang: string) => (tried.push(lang), found[lang] ?? '');
  assert.equal(await readPicture(reader({ eng: 'A page with plenty of English text' }), 'eng'), 'A page with plenty of English text');
  assert.deepEqual(tried.splice(0), ['eng']);
  assert.equal(await readPicture(reader({ eng: 'x', 'urd+eng': 'اردو کا ایک صفحہ' }), 'eng'), 'اردو کا ایک صفحہ');
  assert.deepEqual(tried.splice(0), ['eng', 'urd+eng']);
  assert.equal(await readPicture(reader({ urd: '', eng: '' }), 'urd'), '');
  assert.deepEqual(tried.splice(0), ['urd', 'eng']);
});

test('the phone reader never hands a scan to Nexus: its text goes to Library search and to a file beside the scan only', () => {
  const root = join(import.meta.dirname, '..');
  for (const file of ['scan/phone-text.ts', 'scan/phone-reader.ts']) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.doesNotMatch(src, /nexus\/ai['"]|ai-hub|\benqueue\b|setPageText|fetch\(/, file);
  }
});
