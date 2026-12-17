// Wave 16 fuzz: what Nexus does with rows other apps share, from the bridge answer to the text a screen shows. Mutated rows from
// packages/app-link-contract's flow fixtures go through readShare, the source readers and knowledge-core's cleanRow, and debits
// through readDebits into the receipt match lines.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { cleanRow, MAX_SOURCE_TEXT, sourceBody, sourceTitle } from '@apps-hub/knowledge-core';

import { cases, hasUnsafeText, mutateRows, nastyValue, type Rng, type Row } from '../../../../packages/app-link-contract/src/__tests__/fuzz.ts';
import { clipboardSource, deputySource, inflowSource, readDebits, type Native } from '../links/readers.ts';
import { candidateLine, matchLine } from '../nexus/receipt-debits.ts';
import { matchReceipt } from '../nexus/receipt-match.ts';

const flow = (name: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../../packages/app-link-contract/fixtures/flows', name), 'utf8'));
const RUNS: Row[] = flow('deputy-runs.json').rows;
const PINS: Row[] = flow('clipboard-pinned.json').clips.filter((c: { row?: Row }) => c.row).map((c: { row: Row }) => c.row);
const DEBITS: Row[] = flow('receipt-link.json').debits;
const ITEMS: Row[] = [
  { id: 5, app: 'sms', sender: 'Ali', text: 'Dinner at 8?', at: 1796000000000 },
  { id: 6, app: 'email', sender: null, text: 'Invoice attached', at: 1796000100000 },
  { id: 7, app: 'sms', sender: 'سارہ', text: 'کل ملتے ہیں', at: 1796000200000 },
];
const MAX_DATE = 8.64e15;
const STATUSES = ['ok', 'ok', 'ok', 'missing', 'refused', 'failed', 'great', '', null];

/** A bridge answer: mostly `ok` with mutated rows, sometimes another status or no answer at all; one page, then empty. */
function native(r: Rng, rows: Row[], other: Row[]): Native {
  let calls = 0;
  const answer = () => {
    if (calls++ > 0) return { status: 'ok', rows: [] };
    if (r.chance(0.05)) return nastyValue(r);
    if (r.chance(0.05)) throw new Error('bridge');
    return { status: r.pick(STATUSES), rows: r.chance(0.05) ? nastyValue(r) : mutateRows(r, rows, other) };
  };
  return {
    readShare: (async () => answer()) as unknown as NonNullable<Native>['readShare'],
    startLink: (async () => ({ status: 'failed' })) as unknown as NonNullable<Native>['startLink'],
  };
}

function checkShown(text: string, what: string) {
  assert.ok(!/NaN|undefined|Invalid Date/.test(text), `${what} shows ${JSON.stringify(text.slice(0, 80))}`);
}

test('source rows from Inflow, Deputy and Clipboard: never a throw, and cleanRow keeps only rows a screen can show', async () => {
  let kept = 0;
  const all: { app: 'inflow' | 'deputy' | 'clipboard'; rows: Promise<unknown[] | null> }[] = [];
  cases(16_101, 3000, (r) => {
    const app = r.pick(['inflow', 'deputy', 'clipboard'] as const);
    const n = app === 'inflow' ? native(r, ITEMS, PINS) : app === 'deputy' ? native(r, RUNS, ITEMS) : native(r, PINS, RUNS);
    const got = app === 'inflow' ? inflowSource(n).items(r.int(10), 1 + r.int(300)) : app === 'deputy' ? deputySource(n).snapshot() : clipboardSource(n).snapshot();
    all.push({ app, rows: got });
  });
  for (const { app, rows: p } of all) {
    const got = await p;
    if (got === null) continue;
    assert.ok(Array.isArray(got));
    for (const raw of got) {
      const row = cleanRow(raw);
      if (row === null) continue;
      kept++;
      assert.ok(Number.isSafeInteger(row.id) && row.id > 0);
      assert.ok(Number.isSafeInteger(row.at) && row.at >= 0 && row.at <= MAX_DATE, `at ${row.at} is not a date`);
      assert.ok(row.text.length > 0 && row.text.length <= MAX_SOURCE_TEXT && !/\p{Cs}/u.test(row.text));
      assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(row.text));
      if (row.from !== null) assert.ok(row.from.length <= 60 && !hasUnsafeText(row.from), JSON.stringify(row.from));
      checkShown(sourceTitle(app, row), 'the title');
      checkShown(sourceBody(app, row).split('\n')[0], 'the label');
    }
  }
  assert.ok(kept > 500, `only ${kept} rows were kept: the fuzz must also reach the good path`);
});

test('debits: readDebits keeps only well-typed rows, and the match lines show no control text or broken dates', async () => {
  let shown = 0;
  const reads: Promise<void>[] = [];
  cases(16_102, 3000, (r) => {
    const n = native(r, DEBITS, RUNS);
    reads.push(readDebits(n, r.int(3)).then((d) => {
      assert.ok(['ready', 'off', 'missing', 'failed'].includes(d.status));
      for (const [i, debit] of d.rows.entries()) {
        assert.ok(Number.isSafeInteger(debit.id) && debit.id > 0 && Number.isSafeInteger(debit.amount_minor));
        assert.equal(typeof debit.merchant, 'string');
        const lines = [candidateLine(debit), matchLine({ kind: 'match', debit })];
        if (i === 0) {
          const at = new Date(debit.at);
          const date = Number.isNaN(at.getTime()) ? '2026-11-30' : at.toISOString().slice(0, 10);
          lines.push(matchLine(matchReceipt({ amountMinor: debit.amount_minor, date, merchant: 'Imtiaz Super Market' }, d.rows.slice(0, 50))));
        }
        for (const line of lines) {
          shown++;
          assert.ok(!hasUnsafeText(line), `a match line shows control text: ${JSON.stringify(line.slice(0, 120))}`);
          checkShown(line, 'a match line');
          assert.ok(line.length <= 200, `a match line is ${line.length} characters long`);
        }
      }
    }));
  });
  await Promise.all(reads);
  assert.ok(shown > 500, `only ${shown} lines were checked`);
});
