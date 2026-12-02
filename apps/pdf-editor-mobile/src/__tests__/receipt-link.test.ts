import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { LINK_RECEIPT, NEXUS_ITEM_ID, validateExtras } from '../../../../packages/app-link-contract/src/index.ts';
import { ITEM_ID } from '../../../../packages/library-core/src/index.ts';
import { linkOutcomeText, linkReceiptExtras } from '../nexus/receipt-link.ts';

const FIXTURES = path.join(import.meta.dirname, '../../../../packages/app-link-contract/fixtures');
const ITEM = '0lq3x9k2a7b4c8d1';

test('the fixture describes the same extras as the contract action, and the id shape is the library item id', () => {
  const rows: { spec: unknown }[] = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'link-receipt-extras.json'), 'utf8'));
  for (const r of rows) assert.deepEqual(r.spec, LINK_RECEIPT.extras);
  assert.equal(NEXUS_ITEM_ID.source, ITEM_ID.source);
});

test('Link in Inflow sends the two ids and nothing else, and they pass the contract', () => {
  const e = linkReceiptExtras(ITEM, { id: 42 });
  assert.deepEqual(e, { nexusItem: ITEM, txnId: 42 });
  assert.deepEqual(Object.keys(e!), ['nexusItem', 'txnId']);
  assert.equal(validateExtras(LINK_RECEIPT, e as unknown as Record<string, unknown>).ok, true);
});

test('only the id is taken from the payment: an amount, a shop or a date on the row never travels', () => {
  const debit = { id: 7, amount_minor: 125000, at: 1764667800000, merchant: 'Imtiaz', account: 'Meezan 1234' };
  assert.deepEqual(linkReceiptExtras(ITEM, debit), { nexusItem: ITEM, txnId: 7 });
});

test('no button for an id Inflow would refuse', () => {
  for (const bad of ['', 'x', '0LQ3X9K2A7B4C8D1', '0lq3x9k2a7b4c8d1a', '../0lq3x9k2a7b4c']) assert.equal(linkReceiptExtras(bad, { id: 1 }), null, bad);
  for (const id of [0, -1, 1.5, Number.NaN, 2 ** 53]) assert.equal(linkReceiptExtras(ITEM, { id }), null, String(id));
});

test('each answer from Inflow reads as a plain line', () => {
  assert.match(linkOutcomeText({ status: 'done', code: 'linked' }), /^Linked in Inflow\./);
  assert.equal(linkOutcomeText({ status: 'cancelled', code: 'cancelled' }), "You didn't link it.");
  assert.equal(linkOutcomeText({ status: 'unavailable' }), "Inflow isn't installed.");
  assert.equal(linkOutcomeText({ status: 'failed', code: 'busy' }), 'Wait a moment and tap again.');
  assert.equal(linkOutcomeText({ status: 'failed', code: 'bad_extras' }), "Inflow didn't accept it.");
  assert.equal(linkOutcomeText({ status: 'refused' }), "Inflow didn't accept it.");
});

test('the receipt screen offers Link in Inflow only after the owner confirmed a match, from that screen', () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '../../app/scan/receipt.tsx'), 'utf8');
  assert.match(src, /const linkExtras = outcome\?\.kind === 'done' && !keptOut \? linkReceiptExtras\(id, \{ id: outcome\.debitId \}\) : null;/);
  assert.equal(src.match(/'com\.haroon\.inflow\.action\.LINK_RECEIPT'/g)?.length, 1);
  assert.match(src, /startLink\(NexusLinks, 'com\.haroon\.inflow\.action\.LINK_RECEIPT', linkExtras\)/);
  // 'done' is set only by confirm(), which only the owner's "Yes, it matches" or a picked candidate calls.
  assert.equal(src.match(/kind: 'done'/g)?.length, 2);
  const others = ['app/item.tsx', 'src/nexus/send-buttons.tsx'].map((f) => fs.readFileSync(path.join(import.meta.dirname, '../..', f), 'utf8'));
  for (const o of others) assert.doesNotMatch(o, /LINK_RECEIPT/);
});

test('keep out is checked again just before the link: kept out or a failed check sends nothing', async () => {
  const { linkGate } = await import('../nexus/receipt-link.ts');
  assert.equal(await linkGate(async () => false), 'ok');
  assert.equal(await linkGate(async () => true), 'kept-out');
  assert.equal(await linkGate(async () => { throw new Error('db'); }), 'failed');
  const src = fs.readFileSync(path.join(import.meta.dirname, '../../app/scan/receipt.tsx'), 'utf8');
  const body = src.slice(src.indexOf('const linkInInflow = async () => {'));
  const gate = body.indexOf('const gate = await linkGate(async () => (await openKnowledge()).isExcluded(id));');
  const bail = body.indexOf("if (gate !== 'ok') {");
  const start = body.indexOf("startLink(NexusLinks, 'com.haroon.inflow.action.LINK_RECEIPT', linkExtras)");
  assert.ok(gate >= 0 && gate < bail && bail < start);
  assert.match(body.slice(bail, start), /setKeptOut\(true\);/);
  assert.match(src, /outcome\?\.kind === 'done' && !keptOut \? linkReceiptExtras/);
});
