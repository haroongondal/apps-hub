import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { looksLikeOneTimeCode, SourceSync, type SwitchStore } from '@apps-hub/knowledge-core';
import type { SourceApp } from '@apps-hub/library-core';

import { setup } from '../../../../packages/knowledge-core/src/__tests__/helpers.ts';
import { clipboardSource, deputySource, readDebits, runText, type Native } from '../links/readers.ts';
import { addTodoExtras, addTodosExtras, proposeTaskExtras } from '../nexus/action-links.ts';
import { addMedicineExtras } from '../nexus/medicine.ts';
import { linkReceiptExtras } from '../nexus/receipt-link.ts';
import { matchReceipt } from '../nexus/receipt-match.ts';

// Nexus's TypeScript hops in the cross-app flows. The same fixtures are read by Inflow's, Deputy's, Clipboard's and nexus-links' JVM tests.
const flow = (name: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, '../../../../packages/app-link-contract/fixtures/flows', name), 'utf8'));

const ok = (rows: unknown[]) => ({ status: 'ok', rows });

function native(reads: (id: string, sinceId?: number) => unknown): Native {
  return {
    readShare: (async (id: string, sinceId?: number) => reads(id, sinceId)) as unknown as NonNullable<Native>['readShare'],
    startLink: (async () => ({ status: 'done' })) as unknown as NonNullable<Native>['startLink'],
  };
}

const switches = (on: SourceApp[]): SwitchStore => {
  const s = new Set(on);
  return { get: async (app) => s.has(app), set: async (app, v) => void (v ? s.add(app) : s.delete(app)) };
};

test('Minutes action items build exactly the ADD_TODO, ADD_TODOS and ADD_MEDICINE extras Inflow reads', () => {
  const f = flow('minutes-actions.json');
  for (const c of f.addTodo) assert.deepEqual(addTodoExtras(c.input), c.extras, c.name);
  for (const c of f.addTodos) assert.deepEqual(addTodosExtras(c.input), c.extras, c.name);
  for (const c of f.addMedicine) assert.deepEqual(addMedicineExtras(c.input), c.extras, c.name);
  for (const c of [...f.addTodo, ...f.addTodos, ...f.addMedicine].filter((c) => c.extras)) assert.equal(c.extras.source, 'Nexus', c.name);
});

test('action items build exactly the PROPOSE_TASK extras Deputy reads: the item text only as context', () => {
  const f = flow('propose-task.json');
  for (const c of f.nexusItems) {
    const extras = proposeTaskExtras({ text: c.text });
    assert.deepEqual(extras, c.extras, c.name);
    assert.equal(extras!.task, f.fixedTasks.nexus);
    assert.deepEqual(Object.keys(extras!).sort(), ['context', 'task'], 'no apps and no ref from Nexus');
  }
});

test('a receipt matched to Inflow debits links by two opaque ids only', async () => {
  const f = flow('receipt-link.json');
  const read = await readDebits(native((id) => (id === 'inflow.debits' ? ok(f.debits) : ok([]))));
  assert.equal(read.status, 'ready');
  assert.deepEqual(read.rows, f.debits);
  const m = matchReceipt({ amountMinor: f.receipt.amountMinor, date: f.receipt.date, merchant: f.receipt.merchant }, read.rows);
  assert.equal(m.kind, 'match');
  const extras = linkReceiptExtras(f.receipt.itemId, (m as { debit: { id: number } }).debit);
  assert.deepEqual(extras, f.extras);
  assert.deepEqual(Object.keys(extras!).sort(), ['nexusItem', 'txnId']);
  const said = JSON.stringify(extras);
  for (const d of f.debits) assert.ok(!said.includes(d.merchant) && !said.includes(String(d.amount_minor)) && !said.includes(d.account));
});

test("Clipboard's pinned rows become embed-only Nexus items, and a code inside a message is never kept", async () => {
  const f = flow('clipboard-pinned.json');
  const rows = f.clips.filter((c: { row: unknown }) => c.row).map((c: { row: unknown }) => c.row);
  const env = await setup();
  const n = native((id, since) => (id === 'clipboard.pinned' ? ok(rows.filter((r: { id: number }) => r.id > (since ?? 0))) : ok([])));
  const sync = new SourceSync(env.kn, { clipboard: clipboardSource(n) }, switches(['clipboard']));
  const report = await sync.run('clipboard');
  const keep = f.clips.filter((c: { nexusKeeps: boolean }) => c.nexusKeeps);
  assert.equal(report.added, keep.length);
  const kept = await env.lib.listSourceIds('clipboard');
  assert.deepEqual(kept.map((s) => s.sourceId).sort((a, b) => a - b), keep.map((c: { id: number }) => c.id));
  for (const { itemId } of kept) {
    assert.deepEqual(await env.db.first('SELECT stage, embed_only FROM kn_jobs WHERE item_id = ?', [itemId]), { stage: 'embed', embed_only: 1 });
    const text = (await env.kn.segmentsOf(itemId)).map((s) => s.text).join('\n');
    for (const code of f.oneTimeCodes) assert.ok(!text.includes(code), `code ${code} kept`);
    for (const secret of f.secrets) assert.ok(!text.includes(secret));
  }
  assert.ok(looksLikeOneTimeCode(f.clips.find((c: { id: number }) => c.id === 9).text));
  // Nexus's own check catches every code Clipboard holds back too, split ones included, should one ever cross.
  for (const code of f.oneTimeCodes) assert.ok(looksLikeOneTimeCode(code), code);
  await env.drain();
  assert.equal(env.ai.calls.extract, 0, 'source items never go to the graph model');
});

test("Deputy's runs become embed-only Nexus items that say how each run ended", async () => {
  const f = flow('deputy-runs.json');
  const env = await setup();
  const sync = new SourceSync(env.kn, { deputy: deputySource(native((id) => (id === 'deputy.runs' ? ok(f.rows) : ok([])))) }, switches(['deputy']));
  assert.equal((await sync.run('deputy')).added, f.rows.length);
  const kept = await env.lib.listSourceIds('deputy');
  assert.equal(kept.length, f.rows.length);
  for (const { itemId, sourceId } of kept) {
    const row = f.rows.find((r: { id: number }) => r.id === sourceId);
    const text = (await env.kn.segmentsOf(itemId)).map((s) => s.text).join('\n');
    assert.ok(text.endsWith(runText(row.task, row.state)!), text);
    for (const never of f.neverCross) assert.ok(!text.includes(never));
    assert.deepEqual(await env.db.first('SELECT embed_only FROM kn_jobs WHERE item_id = ?', [itemId]), { embed_only: 1 });
  }
});
