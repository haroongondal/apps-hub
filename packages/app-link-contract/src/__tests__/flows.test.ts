import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { ADD_MEDICINE, ADD_TODO, ADD_TODOS, LINK_RECEIPT, NEXUS_ITEM_ID, PROPOSE_TASK, validateExtras } from '../index.ts';
import type { Action, ExtraSpec } from '../index.ts';

// The cross-app flow fixtures (fixtures/flows): each side's real code builds or reads them in its own tests (Kotlin through the JVM
// harness, TypeScript through node). Here every payload that crosses an action is checked against the live contract, so a sender
// that drifts from it fails here as well as in the receiving app.
const flow = (name: string) => JSON.parse(fs.readFileSync(new URL(`../../fixtures/flows/${name}`, import.meta.url), 'utf8'));

function accepted(action: Action<Record<string, ExtraSpec>>, extras: Record<string, unknown>, name: string) {
  const r = validateExtras(action, extras);
  assert.ok(r.ok, `${name}: ${'reason' in r ? r.reason : ''}`);
  assert.deepEqual(r.extras, extras, `${name}: the receiver reads every key as sent`);
}

test('every PROPOSE_TASK Inflow and Nexus send fits the contract, with the sender\'s fixed sentence as the task', () => {
  const f = flow('propose-task.json');
  for (const c of f.inflowBills) {
    accepted(PROPOSE_TASK, c.extras, c.name);
    assert.equal(c.extras.task, f.fixedTasks.inflowBill);
    if (c.payee?.trim()) assert.ok(!c.extras.task.includes(c.payee.trim()), 'the payee never reaches the task');
  }
  for (const c of f.nexusItems) {
    accepted(PROPOSE_TASK, c.extras, c.name);
    assert.equal(c.extras.task, f.fixedTasks.nexus);
  }
});

test('every ADD_TODO, ADD_TODOS and ADD_MEDICINE Nexus sends fits the contract', () => {
  const f = flow('minutes-actions.json');
  for (const c of f.addTodo) if (c.extras) accepted(ADD_TODO, c.extras, c.name);
  for (const c of f.addTodos) {
    if (!c.extras) continue;
    accepted(ADD_TODOS, c.extras, c.name);
    if (c.extras.dueAts) assert.equal(c.extras.dueAts.length, c.extras.titles.length, c.name);
  }
  for (const c of f.addMedicine) {
    if (!c.extras) continue;
    accepted(ADD_MEDICINE, c.extras, c.name);
    if (c.extras.timesPerDay !== undefined) assert.ok(c.extras.timesPerDay >= 1 && c.extras.timesPerDay <= 4, c.name);
    for (const t of c.extras.times ?? []) assert.match(t, /^([01]\d|2[0-3]):[0-5]\d$/, c.name);
  }
});

test('LINK_RECEIPT carries two opaque ids and nothing about the payment', () => {
  const f = flow('receipt-link.json');
  accepted(LINK_RECEIPT, f.extras, 'receipt');
  assert.deepEqual(Object.keys(f.extras).sort(), ['nexusItem', 'txnId']);
  assert.match(f.extras.nexusItem, NEXUS_ITEM_ID);
  assert.ok(f.debits.some((d: { id: number }) => d.id === f.extras.txnId));
});

test('no share row in the flow fixtures carries an address, a MAC or a one-time code', () => {
  const rows = [
    ...flow('briefing.json').rows,
    ...flow('homenet.json').whoIsHome.rows,
    ...flow('homenet.json').newDevices.rows,
    ...flow('shield.json').cases.flatMap((c: { rows: unknown[] }) => c.rows),
    ...flow('deputy-runs.json').rows,
    ...flow('receipt-link.json').debits,
  ];
  const said = JSON.stringify(rows);
  assert.doesNotMatch(said, /\b\d{1,3}(\.\d{1,3}){3}\b/);
  assert.doesNotMatch(said, /\b([0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/i);
  const pinned = flow('clipboard-pinned.json');
  const served = pinned.clips.filter((c: { row: unknown }) => c.row).map((c: { row: { text: string } }) => c.row.text.trim());
  for (const code of pinned.oneTimeCodes) assert.ok(!served.includes(code), code);
});
