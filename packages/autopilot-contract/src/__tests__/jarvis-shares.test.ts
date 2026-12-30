import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { assertRowShape } from '@apps-hub/app-link-contract';
import type { Share } from '@apps-hub/app-link-contract';
import { NEVER_SHARE_DATA } from '../index.ts';
import { BROKER_READING_SHARE, COMING_UP_SHARE, MONEY_TOTAL_SHARE } from '../jarvis-shares.ts';

const file = JSON.parse(fs.readFileSync(new URL('../../fixtures/jarvis.json', import.meta.url), 'utf8'));
const shares: Share<Record<string, unknown>>[] = [MONEY_TOTAL_SHARE, COMING_UP_SHARE];

test("Jarvis's two lists are declared as the file says, and their example rows pass the shape", () => {
  for (const s of shares) {
    const f = file[s.path];
    assert.deepEqual({ authority: s.authority, path: s.path, columns: s.columns, maxRows: s.maxRows }, { authority: f.authority, path: f.path, columns: f.columns, maxRows: f.maxRows });
    assert.equal(s.uri(f.example.from, f.example.to), `content://com.haroon.inflow.autopilot/${s.path}/${f.example.from}/${f.example.to}`);
    assert.ok(f.example.rows.length <= s.maxRows);
    for (const row of f.example.rows) assertRowShape(s, row);
    assert.equal(f.example.rows[0].kind, 'looked');
    for (const c of s.columns) for (const word of NEVER_SHARE_DATA) assert.ok(!c.includes(word), `${s.path} column ${c}`);
  }
});

test('the question before the fingerprint gives away the choice and nothing else, and no other row has a word in that column', () => {
  const { question, example, columns } = file.money_total;
  assert.equal(columns.at(-1), 'fingerprint', 'last, so an older AI hub reads the others as before');
  assert.equal(MONEY_TOTAL_SHARE.uri(question.from, question.to), 'content://com.haroon.inflow.autopilot/money_total/0/1');
  for (const [row, word] of [[question.with_fingerprint, 'needed'], [question.without, 'not_needed']]) {
    assertRowShape(MONEY_TOTAL_SHARE, row);
    assert.deepEqual(row, { kind: 'looked', direction: null, currency: null, category: null, amount_minor: 0, count: 0, kept_from_ai: 0, fingerprint: word });
  }
  for (const r of example.rows) assert.equal(r.fingerprint, null);
  assert.ok(!COMING_UP_SHARE.columns.some((c) => c.includes('fingerprint')), 'one question for both lists');
});

interface Payment { at: number; direction: string; currency: string; amount_minor: number; category: string | null; own: boolean; kept_from_ai: boolean }

test('the money example adds up: every payment of the range is in one row, own moves only in the count', () => {
  const { from, to, payments, rows } = file.money_total.example as { from: number; to: number; payments: Payment[]; rows: { kind: string; direction: string; currency: string; category: string | null; amount_minor: number; count: number; kept_from_ai: number }[] };
  const inside = payments.filter((p) => p.at >= from && p.at < to);
  assert.ok(payments.some((p) => p.at === from) && payments.some((p) => p.at === to), 'both edges are in the example');
  assert.equal(rows[0].count, inside.filter((p) => p.own).length);
  for (const r of rows.slice(1)) {
    const mine = inside.filter((p) => !p.own && p.direction === r.direction && p.currency === r.currency && p.category === r.category);
    assert.deepEqual([r.amount_minor, r.count], [mine.reduce((n, p) => n + p.amount_minor, 0), mine.length], JSON.stringify(r));
    assert.equal(r.kept_from_ai, mine.some((p) => p.kept_from_ai) ? 1 : 0, JSON.stringify(r));
    if (r.category !== null) assert.ok(file.money_total.categories[r.direction].includes(r.category));
  }
  assert.ok(rows.some((r) => r.kept_from_ai === 1) && rows.some((r) => r.kept_from_ai === 0), 'both kinds are in the example');
  assert.equal(rows.slice(1).reduce((n, r) => n + r.count, 0), inside.filter((p) => !p.own).length);
});

test('the coming up example holds what falls in the range, soonest first, and only to-dos have a title', () => {
  const { from, to, things, rows } = file.coming_up.example;
  const inside = things.filter((t: { due_at: number }) => t.due_at >= from && t.due_at < to).sort((a: { due_at: number }, b: { due_at: number }) => a.due_at - b.due_at);
  assert.equal(rows[0].n, inside.length);
  assert.deepEqual(rows.slice(1), inside.map((t: object, i: number) => ({ ...t, n: i + 1 })));
  for (const r of rows.slice(1)) assert.equal(r.title !== null, r.kind === 'todo');
});

test("Deputy's reading of the broker app is declared as its file says, and the example keeps the file's own rules", () => {
  const f = JSON.parse(fs.readFileSync(new URL('../../fixtures/jarvis-broker.json', import.meta.url), 'utf8')).broker_reading;
  const s = BROKER_READING_SHARE;
  assert.deepEqual({ authority: s.authority, path: s.path, columns: s.columns, maxRows: s.maxRows }, { authority: f.authority, path: f.path, columns: f.columns, maxRows: f.maxRows });
  assert.equal(s.maxRows, f.names.length, "looked and every name but one: a loss and a profit are never both there");
  for (const row of f.example.rows) assertRowShape(s, row);
  const [looked, ...figures] = f.example.rows;
  assert.deepEqual([looked.kind, looked.n], ['looked', figures.length]);
  assert.deepEqual(figures.map((r: { n: number }) => r.n), figures.map((_: unknown, i: number) => i + 1));
  const places = figures.map((r: { name: string }) => f.names.indexOf(r.name));
  assert.ok(places.every((p: number, i: number) => p > (places[i - 1] ?? -1)), 'known names, in order');
});
