import assert from 'node:assert/strict';
import { test } from 'node:test';

import { setup } from '../../../../packages/knowledge-core/src/__tests__/helpers.ts';
import { buildExport, EXPORT_WARNING, exportFileName, exportPieces, libraryPort } from '../nexus/export-notes.ts';

const NOW = new Date(2026, 11, 2, 10).getTime();
const URDU = 'کل صبح ڈاکٹر علی سے ملاقات ہے۔\nيہ عربی ي اور ك بھی ویسے ہی رہیں';

async function world() {
  const w = await setup();
  const notes = new Map<string, string>();
  const at = (y: number, m: number, d: number) => {
    w.clock.now = new Date(y, m, d, 9).getTime();
  };
  const note = async (title: string, text: string) => {
    const item = await w.lib.createItem({ kind: 'note', title, body: text });
    notes.set(item.id, text);
    return item;
  };
  const segments = async (itemId: string, rows: [string, object | null][]) => {
    for (const [seq, [text, locator]] of rows.entries()) {
      await w.db.run('INSERT INTO kn_segments (item_id, seq, text, locator) VALUES (?, ?, ?, ?)', [itemId, seq, text, locator ? JSON.stringify(locator) : null]);
    }
  };
  const port = libraryPort(w.lib, w.kn, async (id) => notes.get(id) ?? null);
  const build = (documentText = false) => buildExport(port, { documentText, now: NOW });
  return { ...w, at, note, segments, port, build };
}

test('notes come newest first with title, date, tags and their text, and the file opens with the warning', async () => {
  const w = await world();
  w.at(2026, 9, 1);
  const old = await w.note('Shopping', 'milk\neggs');
  w.at(2026, 10, 3);
  await w.note('Plans', 'Call the bank');
  await w.lib.setItemTags(old.id, ['Home', 'Lists']);
  const text = await w.build();
  assert.ok(text.startsWith('# Nexus notes\n\nExported 2 Dec 2026, newest first.\n\n> ' + EXPORT_WARNING));
  assert.ok(text.indexOf('## Plans') < text.indexOf('## Shopping'));
  assert.ok(text.includes('## Shopping\n\n_Note · added 1 Oct 2026 · tags: Home, Lists_\n\nmilk\neggs\n'));
  assert.ok(text.trimEnd().endsWith('2 items.'));
  assert.equal(exportFileName(NOW), 'Nexus notes 2026-12-02.md');
});

test('Urdu text is written exactly as stored, never folded like the search index', async () => {
  const w = await world();
  await w.note('ملاقات', URDU);
  const text = await w.build();
  assert.ok(text.includes(`## ملاقات`));
  assert.ok(text.includes(URDU), 'the Arabic yeh and kaf stay as typed');
});

test('a recording gives its minutes with times and its timed transcript', async () => {
  const w = await world();
  const rec = await w.lib.createItem({ kind: 'audio', title: 'Team call' });
  await w.segments(rec.id, [
    ['Hello everyone', { startSec: 0, endSec: 4 }],
    ['We ship on Friday', { startSec: 65, endSec: 70 }],
  ]);
  const minutes = {
    summary: 'Shipping plan.',
    decisions: [{ text: 'Ship Friday', cites: [{ segment: 1, startSec: 65 }] }],
    actions: [{ text: 'Write notes', owner: 'Ali', due: 'Thursday', cites: [{ segment: 1, startSec: 65 }] }],
  };
  await w.db.run('INSERT INTO kn_minutes (item_id, body, source, made_at) VALUES (?, ?, ?, ?)', [rec.id, JSON.stringify(minutes), 'x', 1]);
  const text = await w.build();
  assert.ok(text.includes('_Recording · added'));
  assert.ok(text.includes('### Minutes\n\n**Summary**\n\nShipping plan.\n\n**Decisions**\n\n- Ship Friday (1:05)\n\n**Action items**\n\n- Write notes · Ali · Thursday (1:05)'));
  assert.ok(text.includes('### Transcript\n\n[0:00] Hello everyone\n[1:05] We ship on Friday'));
});

test('text read from documents is left out unless the owner ticks it', async () => {
  const w = await world();
  const pdf = await w.lib.createItem({ kind: 'pdf', title: 'Lease' });
  await w.segments(pdf.id, [['Rent is due on the 5th', { page: 1 }], ['Deposit two months', { page: 2 }]]);
  const off = await w.build();
  assert.ok(!off.includes('Lease'), 'a PDF with nothing else to export is not listed');
  assert.ok(off.includes('Nothing to export yet.'));
  const on = await w.build(true);
  assert.ok(on.includes('## Lease\n\n_PDF · added'));
  assert.ok(on.includes('### Text read from it\n\nPage 1\n\nRent is due on the 5th\n\nPage 2\n\nDeposit two months'));
});

test('items read from other apps and items kept out of Nexus are never in the file', async () => {
  const w = await world();
  await w.note('Mine', 'my own text');
  const secret = await w.note('Kept out', 'private words');
  await w.kn.exclude(secret.id);
  const { item: msg } = await w.lib.putSourceItem({ app: 'inflow', sourceId: 1, sourceAt: 1, title: 'Message from Bank', body: 'your balance' });
  await w.segments(msg.id, [['your balance', null]]);
  const { item: clip } = await w.lib.putSourceItem({ app: 'clipboard', sourceId: 2, sourceAt: 1, title: 'Pinned clip', body: 'IBAN' });
  await w.segments(clip.id, [['IBAN', null]]);
  const { item: run } = await w.lib.putSourceItem({ app: 'deputy', sourceId: 3, sourceAt: 1, title: 'Deputy run', body: 'Book a table' });
  await w.segments(run.id, [['Book a table', null]]);
  for (const documentText of [false, true]) {
    const text = await buildExport(w.port, { documentText, now: NOW });
    assert.ok(text.includes('my own text'));
    for (const never of ['private words', 'Kept out', 'your balance', 'Message from Bank', 'IBAN', 'Book a table']) assert.ok(!text.includes(never), never);
    assert.ok(text.trimEnd().endsWith('1 item.'));
  }
});

test('a large library is read a page at a time: 3,000 notes of 4 KB come out in order', async () => {
  const w = await world();
  const body = 'نوٹ '.repeat(1000);
  await w.db.transaction(async (tx) => {
    for (let n = 0; n < 3000; n++) {
      const id = `note${String(n).padStart(12, '0')}`;
      await tx.run('INSERT INTO items (id, kind, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [id, 'note', `Note ${n}`, 1_000_000 + n, 1]);
    }
  });
  let maxPage = 0;
  const port = { ...libraryPort(w.lib, w.kn, async () => body) };
  const items = port.items;
  port.items = async (offset, limit) => {
    const page = await items(offset, limit);
    maxPage = Math.max(maxPage, page.length);
    return page;
  };
  const start = performance.now();
  let pieces = 0;
  let chars = 0;
  let last = Infinity;
  for await (const piece of exportPieces(port, { documentText: false, now: NOW })) {
    pieces++;
    chars += piece.length;
    const m = /^## Note (\d+)/.exec(piece);
    if (m) {
      assert.ok(Number(m[1]) < last, 'newest first');
      last = Number(m[1]);
    }
  }
  assert.equal(pieces, 3002, 'header, 3,000 notes, footer');
  assert.ok(maxPage <= 100);
  assert.ok(chars > 12_000_000);
  console.log(`# export of 3,000 notes, ${(chars / 1e6).toFixed(1)} M characters: ${Math.round(performance.now() - start)} ms`);
});
