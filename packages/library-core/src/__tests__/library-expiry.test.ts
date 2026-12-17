import test from 'node:test';
import assert from 'node:assert/strict';

import { openLibrary } from './helpers.ts';

test('an expiry day is set, changed, read and cleared', async () => {
  const { lib } = await openLibrary();
  const item = await lib.createItem({ kind: 'scan', title: 'CNIC' });
  assert.equal(await lib.getExpiry(item.id), null);
  await lib.setExpiry(item.id, '2027-03-12');
  await lib.setExpiry(item.id, '2028-02-29');
  assert.equal(await lib.getExpiry(item.id), '2028-02-29');
  await lib.setExpiry(item.id, null);
  assert.equal(await lib.getExpiry(item.id), null);
  await lib.setExpiry(item.id, null);
});

test('only a real calendar day on an existing item is kept', async () => {
  const { lib } = await openLibrary();
  const item = await lib.createItem({ kind: 'scan', title: 'Licence' });
  for (const bad of ['2027-02-30', '2027-13-01', '12/03/2027', '2027-3-12', '']) await assert.rejects(lib.setExpiry(item.id, bad), { code: 'invalid_date' }, bad);
  await assert.rejects(lib.setExpiry('missingitemxxxxx', '2027-03-12'), { code: 'not_found' });
  assert.equal(await lib.getExpiry(item.id), null);
});

test('deleting the item deletes its expiry day', async () => {
  const { lib, db } = await openLibrary();
  const item = await lib.createItem({ kind: 'scan', title: 'Car papers' });
  await lib.setExpiry(item.id, '2027-03-12');
  await lib.deleteItem(item.id);
  assert.equal((await db.first('SELECT COUNT(*) AS n FROM item_expiry'))?.n, 0);
});
