import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { ADD_MEDICINE, validateExtras } from '../../../../packages/app-link-contract/src/index.ts';
import { addMedicineExtras, parseMedicine } from '../nexus/medicine.ts';

const FIXTURES = path.join(import.meta.dirname, '../../../../packages/app-link-contract/fixtures');

test('the fixture describes the same extras as the contract action', () => {
  const rows: { spec: unknown }[] = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'add-medicine-extras.json'), 'utf8'));
  for (const r of rows) assert.deepEqual(r.spec, ADD_MEDICINE.extras);
});

test('English instructions: name, dose and how often', () => {
  assert.deepEqual(parseMedicine('take Panadol 500mg twice a day'), { name: 'Panadol', dose: '500mg', timesPerDay: 2 });
  assert.deepEqual(parseMedicine('Take 1 tablet of Augmentin 625 mg three times a day for 5 days'), { name: 'Augmentin', dose: '1 tablet', timesPerDay: 3 });
  assert.deepEqual(parseMedicine('Start Vitamin D3 once daily'), { name: 'Vitamin D3', timesPerDay: 1 });
  assert.deepEqual(parseMedicine('Tab Brufen 400 mg BD after meals'), { name: 'Brufen', dose: '400 mg', timesPerDay: 2 });
  assert.deepEqual(parseMedicine('Syrup Hydryllin 2 spoons TDS'), { name: 'Hydryllin', dose: '2 spoons', timesPerDay: 3 });
  assert.deepEqual(parseMedicine('Take Risek every 12 hours'), { name: 'Risek', timesPerDay: 2 });
  assert.deepEqual(parseMedicine('Use Ventolin inhaler 2 puffs four times a day'), { name: 'Ventolin', dose: '2 puffs', timesPerDay: 4 });
});

test('Roman Urdu instructions: din mein 2 baar, subah shaam, raat ko', () => {
  assert.deepEqual(parseMedicine('Brufen 400mg din mein 2 baar khana ke baad'), { name: 'Brufen', dose: '400mg', timesPerDay: 2 });
  assert.deepEqual(parseMedicine('Augmentin subah shaam lena hai'), { name: 'Augmentin', times: ['09:00', '20:00'] });
  assert.deepEqual(parseMedicine('Doctor ne kaha Lipiget roz raat ko ek goli khani hai'), { name: 'Lipiget', dose: 'ek goli', times: ['21:00'] });
  assert.deepEqual(parseMedicine('Panadol din mein teen baar lein'), { name: 'Panadol', timesPerDay: 3 });
  assert.deepEqual(parseMedicine('Ponstan subah dopahar shaam khayen'), { name: 'Ponstan', times: ['09:00', '14:00', '20:00'] });
});

test('clock times are read, and a count that disagrees with the times wins', () => {
  assert.deepEqual(parseMedicine('Take Concor 5mg at 8am and 8pm'), { name: 'Concor', dose: '5mg', times: ['08:00', '20:00'] });
  assert.deepEqual(parseMedicine('Take Flagyl three times a day, last one at night'), { name: 'Flagyl', timesPerDay: 3 });
  assert.deepEqual(parseMedicine('Take Glucophage 500 mg twice daily with breakfast and at night'), { name: 'Glucophage', dose: '500 mg', times: ['09:00', '21:00'] });
});

test('action items that are not medicine instructions give nothing, so the button stays hidden', () => {
  for (const t of [
    'Send the budget to Sara',
    'Take the car to the garage twice a day',
    'Take Ali to school twice a day',
    'Book a follow-up appointment in 2 weeks',
    'Get blood tests done before the next visit',
    'Take 2 tablets',
    'Call the pharmacy tomorrow',
    'Ali subah shaam call karega',
    '',
    '   ',
  ]) assert.equal(parseMedicine(t), null, t);
});

test('the extras carry the guess, the minutes label and the item as a note, and pass the contract', () => {
  const e = addMedicineExtras({ text: 'take Panadol 500mg twice a day', minutesLabel: 'From the minutes of Doctor visit, 2 Dec' });
  assert.deepEqual(e, { name: 'Panadol', source: 'Nexus', dose: '500mg', timesPerDay: 2, note: 'From the minutes of Doctor visit, 2 Dec\ntake Panadol 500mg twice a day' });
  const v = validateExtras(ADD_MEDICINE, e as Record<string, unknown>);
  assert.equal(v.ok, true, v.ok ? '' : v.reason);
  const times = addMedicineExtras({ text: 'Augmentin subah shaam lena hai' });
  assert.deepEqual(times, { name: 'Augmentin', source: 'Nexus', times: ['09:00', '20:00'], note: 'Augmentin subah shaam lena hai' });
  assert.equal(validateExtras(ADD_MEDICINE, times as Record<string, unknown>).ok, true);
  assert.equal(addMedicineExtras({ text: 'Send the budget to Sara' }), null);
});

test('long items are cut to the contract limits and still pass', () => {
  const long = `take ${'Supercalifragilistic'.repeat(6)} ${'5'.repeat(50)} mg twice a day ${'and more words '.repeat(30)}`;
  const e = addMedicineExtras({ text: long, minutesLabel: 'x'.repeat(300) });
  assert.ok(e);
  assert.ok(e.name.length <= 80 && (e.dose ?? '').length <= 40 && (e.note ?? '').length <= 200);
  assert.equal(validateExtras(ADD_MEDICINE, e as Record<string, unknown>).ok, true);
});
