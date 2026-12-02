import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { amountsIn, matchReceipt, receiptWindow, nexusOpenLine, NEXUS_LINK_GONE, NEXUS_MISSING, NEXUS_RECEIPT_SUBTITLE, NEXUS_RECEIPT_TITLE, NEXUS_REMOVE, removeNexusLinkConfirm } from '../receipts.ts';

test('amounts read with and without separators, in minor units', () => {
  assert.deepEqual(amountsIn('Total PKR 1,250.00'), [125000]);
  assert.deepEqual(amountsIn('Rs 1250'), [125000]);
  assert.deepEqual(amountsIn('Paid 1 250.5 today'), [125050]);
  assert.deepEqual(amountsIn('Ref 1234567'), [123456700]);
});

test('a photo with the transaction amount matches; a near amount does not', () => {
  const txn = { amount: 125000, counterparty: null };
  assert.equal(matchReceipt('Grand total PKR 1,250.00 Thank you', txn).amountMatch, true);
  assert.equal(matchReceipt('Grand total PKR 1,205.00', txn).amountMatch, false);
  assert.equal(matchReceipt('Subtotal 1,250 tax 0', txn).amountMatch, true);
});

test('the counterparty matches by a four-letter word, case-insensitive', () => {
  const txn = { amount: 50000, counterparty: 'Careem Pakistan' };
  assert.equal(matchReceipt('CAREEM ride receipt', txn).nameMatch, true);
  assert.equal(matchReceipt('Pay the bill', { amount: 1, counterparty: 'Ali' }).nameMatch, false);
});

test('score counts the amount twice as much as the name', () => {
  const txn = { amount: 50000, counterparty: 'Careem' };
  assert.equal(matchReceipt('Careem 500.00', txn).score, 3);
  assert.equal(matchReceipt('Careem', txn).score, 1);
  assert.equal(matchReceipt('nothing here', txn).score, 0);
});

test('the window runs three days back and one day forward', () => {
  const day = 24 * 60 * 60 * 1000;
  assert.deepEqual(receiptWindow(10 * day), { from: 7 * day, to: 11 * day });
});

test('Receipt in Nexus: opened says nothing, missing offers Remove link, a link that is gone says so', () => {
  assert.equal(nexusOpenLine('opened'), null);
  assert.equal(nexusOpenLine('missing'), NEXUS_MISSING);
  assert.match(NEXUS_MISSING, /Nexus isn't on this phone/);
  assert.match(NEXUS_MISSING, /remove the link/);
  assert.equal(nexusOpenLine('none'), NEXUS_LINK_GONE);
});

test('the Nexus receipt copy is sentence case with no emoji', () => {
  const c = removeNexusLinkConfirm();
  for (const line of [NEXUS_RECEIPT_TITLE, NEXUS_RECEIPT_SUBTITLE, NEXUS_MISSING, NEXUS_LINK_GONE, NEXUS_REMOVE, c.title, c.message, c.confirmLabel]) {
    assert.match(line, /^[A-Z]/, line);
    assert.doesNotMatch(line, /\b[A-Z]{2,}\b/, line);
    assert.doesNotMatch(line.replace(/(^|[.?!] )[A-Z]/g, '').replace(/Nexus|Inflow/g, ''), /[A-Z]/, line);
    assert.doesNotMatch(line, /\p{Extended_Pictographic}/u, line);
  }
});

test('the payment sheet keeps screenshot receipts and adds Receipt in Nexus, which opens only on a tap', () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '../TxnSheet.tsx'), 'utf8');
  assert.match(src, /<ReceiptSheet /);
  assert.match(src, /title="Receipt" subtitle=/);
  assert.match(src, /title=\{NEXUS_RECEIPT_TITLE\}/);
  assert.equal(src.match(/InflowCore\.openNexusReceipt\(/g)?.length, 1);
  assert.match(src, /const openNexus = \(\) => \{/);
  assert.match(src, /onPress=\{openNexus\}/);
  assert.equal(src.match(/InflowCore\.removeReceiptLink\(/g)?.length, 1);
  // Remove link is offered whenever a link is saved, Nexus installed or not.
  assert.match(src, /\{nexusLinked \? <Button label=\{NEXUS_REMOVE\} variant="secondary" size="sm" onPress=\{askRemoveNexusLink\} \/> : null\}/);
});
