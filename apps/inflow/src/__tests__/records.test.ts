import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as records from '../records.ts';

test('itemName prefers the chosen name, then the sender, then the app', () => {
  assert.equal(records.itemName({ displayName: 'Ali', sender: '+92300', appLabel: 'Messages' }), 'Ali');
  assert.equal(records.itemName({ displayName: null, sender: '+92300', appLabel: 'Messages' }), '+92300');
  assert.equal(records.itemName({ displayName: null, sender: null, appLabel: 'Messages' }), 'Messages');
});

test('txnName falls back from clean name to counterparty to the direction', () => {
  assert.equal(records.txnName({ label: 'Sample', counterparty: 'SAMPLE INTL', direction: 'out' }), 'Sample');
  assert.equal(records.txnName({ label: null, counterparty: 'SAMPLE INTL', direction: 'out' }), 'SAMPLE INTL');
  assert.equal(records.txnName({ label: null, counterparty: null, direction: 'in' }), 'Money in');
  assert.equal(records.txnName({ label: null, counterparty: null, direction: 'out' }), 'Money out');
});

test('a destructive confirmation names what goes and says what stays', () => {
  assert.match(records.deleteConversationConfirm('Ali').title, /Ali/);
  assert.match(records.deleteConversationConfirm('Ali').message, /every saved message from Ali/);
  assert.match(records.deleteTxnConfirm().message, /messages it came from stay saved/);
  assert.match(records.disconnectGmailConfirm('a@b.c').message, /Saved emails/);
  assert.match(records.removeGmailSenderConfirm('bank.com').message, /already saved stay/);
  assert.match(records.removeNameConfirm('Ali', '+92300').message, /\+92300/);
  assert.equal(records.deleteTodoConfirm('Pay rent').title, 'Delete “Pay rent”?');
});

test('stopping a rule says which one and what happens to the payments already sorted', () => {
  const c = records.deleteRuleConfirm({ kind: 'name', name: 'Example Person', direction: 'out', category: 'Family' });
  assert.equal(c.title, 'Stop this rule for payments to Example Person?');
  assert.equal(records.deleteRuleConfirm({ kind: 'words', name: 'example fuel', direction: 'in', category: 'Refund' }).title, 'Stop this rule for money in with “example fuel”?');
  assert.match(c.message, /already in Family stay there/);
  assert.equal(c.confirmLabel, 'Stop');
});

test('every confirmation is sentence case with a confirm label and no emoji', () => {
  const all = [
    records.deleteItemConfirm(), records.deleteConversationConfirm('Ali'), records.deleteTxnConfirm(), records.deleteTodoConfirm('x'),
    records.removeNameConfirm('Ali', 's'), records.keepBlockConfirm('Bank'), records.removeGmailSenderConfirm('s'),
    records.disconnectGmailConfirm(null), records.deleteRuleConfirm({ kind: 'name', name: 'Example Person', direction: 'out', category: 'Family' }),
  ];
  for (const c of all) {
    assert.ok(c.confirmLabel.length > 0 && c.title.length > 0 && c.message.length > 0);
    assert.doesNotMatch(`${c.title} ${c.message} ${c.confirmLabel}`, /\p{Extended_Pictographic}/u);
    assert.notEqual(c.confirmLabel, c.confirmLabel.toUpperCase());
  }
});

test('a likely scam has a chip and a warning that says what to do, and anything else has none', () => {
  assert.equal(records.SCAM_CHIP, 'Looks like a scam');
  for (const r of ['brand', 'threat'] as const) {
    const w = records.scamWarning(r) ?? '';
    assert.match(w, /Don’t open/);
    assert.match(w, /number on your card/);
  }
  assert.match(records.scamWarning('brand') ?? '', /ordinary phone number/);
  assert.match(records.scamWarning('threat') ?? '', /block/);
  const prize = records.scamWarning('prize') ?? '';
  assert.match(prize, /ordinary phone number/);
  assert.match(prize, /8171/);
  assert.match(prize, /Don’t open its link, call the number in it or pay anything/);
  assert.equal(records.scamWarning(null), null);
});
