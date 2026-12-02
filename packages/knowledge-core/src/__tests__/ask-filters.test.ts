import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseAskFilters } from '../ask-filters.ts';

// Wednesday 2 December 2026, 15:00 local time.
const NOW = new Date(2026, 11, 2, 15).getTime();
const parse = (q: string) => parseAskFilters(q, NOW);

test('a plain question has no filters and searches with the question as asked', () => {
  for (const q of ['what is my  CNIC number?', 'kafka partitions', 'mera bill kitna hai', 'notes on kafka', 'who sent the 2025 invoice']) {
    assert.deepEqual(parse(q), { scopes: null, since: null, until: null, rest: q.trim() }, q);
  }
});

test('English source words pick where to look and leave the rest of the question', () => {
  assert.deepEqual(parse('what did the bank say in my messages?'), { scopes: ['inflow'], since: null, until: null, rest: 'what did the bank say ?' });
  assert.deepEqual(parse('Rent from my notes').scopes, ['own']);
  assert.deepEqual(parse('the IBAN from my clips').scopes, ['clipboard']);
  assert.deepEqual(parse('the IBAN in my pinned clips').rest, 'the IBAN');
  assert.deepEqual(parse('what did I book from my runs').scopes, ['deputy']);
  assert.deepEqual(parse('dentist in my messages or my notes').scopes, ['inflow'], 'only the phrase with from or in counts');
  assert.deepEqual(parse('dentist in my messages and in my notes').scopes, ['own', 'inflow']);
});

test('Roman Urdu source words work the same way', () => {
  assert.deepEqual(parse('bijli ka bill mere messages mein'), { scopes: ['inflow'], since: null, until: null, rest: 'bijli ka bill' });
  assert.deepEqual(parse('meri notes se gaari ka number').scopes, ['own']);
  assert.deepEqual(parse('clips mein IBAN').scopes, ['clipboard']);
  assert.deepEqual(parse('deputy se kya karwaya').scopes, ['deputy']);
});

test('last week runs from Monday of the week before to now', () => {
  const f = parse('what did I pay last week');
  assert.equal(f.since, new Date(2026, 10, 23).getTime(), 'Monday 23 November');
  assert.equal(f.until, null);
  assert.equal(f.rest, 'what did I pay');
  assert.equal(parse('pichle hafte ka bill').since, new Date(2026, 10, 23).getTime());
  assert.equal(parse('pichhle hafte ka bill').since, new Date(2026, 10, 23).getTime());
  // On a Monday the week before starts seven days back.
  assert.equal(parseAskFilters('last week', new Date(2026, 10, 30, 9).getTime()).since, new Date(2026, 10, 23).getTime());
});

test('last month runs from the first of the month before to now, across a year end', () => {
  assert.equal(parse('messages from the bank last month').since, new Date(2026, 10, 1).getTime());
  assert.equal(parse('pichle mahine ki salary').since, new Date(2026, 10, 1).getTime());
  assert.equal(parseAskFilters('last month', new Date(2027, 0, 10).getTime()).since, new Date(2026, 11, 1).getTime());
});

test('a year is the whole calendar year, in English and Roman Urdu', () => {
  const year = { since: new Date(2025, 0, 1).getTime(), until: new Date(2026, 0, 1).getTime() };
  for (const q of ['tax paid in 2025', '2025 mein tax', 'saal 2025 ka tax']) {
    const f = parse(q);
    assert.deepEqual({ since: f.since, until: f.until }, year, q);
  }
  assert.equal(parse('tax paid in 2025').rest, 'tax paid');
  assert.equal(parse('invoice 2025').since, null, 'a bare number may be an invoice number');
});

test('source and date filters combine, and a question that is only filters still searches with its words', () => {
  const f = parse('from my messages last week');
  assert.deepEqual(f.scopes, ['inflow']);
  assert.equal(f.since, new Date(2026, 10, 23).getTime());
  assert.equal(f.rest, 'from my messages last week');
});
