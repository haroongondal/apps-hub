import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import type { MoneySummary, Txn } from 'inflow-core';
import { EXPORT_RANGES, EXPORT_WARNING, NOT_SORTED, RULE_NOTE, aboutAmount, moveOlderLabel, reachLine, exportMessage, formatAmount, monthLabel, monthOverview, monthRange, ordinal, partySubtitle, partyTitle, rememberNote, repeatLine, repeatNext, shiftMonth, signedAmount, withinMonth } from '../money.ts';

test('formatAmount groups thousands and keeps two decimals from integers', () => {
  assert.equal(formatAmount(150000, 'PKR'), 'PKR 1,500.00');
  assert.equal(formatAmount(12345678, 'PKR'), 'PKR 123,456.78');
  assert.equal(formatAmount(5000000, 'PKR'), 'PKR 50,000.00');
  assert.equal(formatAmount(5, 'PKR'), 'PKR 0.05');
  assert.equal(formatAmount(0, 'PKR'), 'PKR 0.00');
  assert.equal(formatAmount(99, 'USD'), 'USD 0.99');
  assert.equal(formatAmount(100000000000, 'PKR'), 'PKR 1,000,000,000.00');
});

test('formatAmount is exact where float division would round', () => {
  assert.equal(formatAmount(1005, 'PKR'), 'PKR 10.05');
  assert.equal(formatAmount(Number.MAX_SAFE_INTEGER, 'PKR'), 'PKR 90,071,992,547,409.91');
});

test('formatAmount puts the minus sign first', () => {
  assert.equal(formatAmount(-150000, 'PKR'), '-PKR 1,500.00');
});

test('monthRange covers one local month and rolls over December', () => {
  const nov = monthRange(2026, 10);
  assert.equal(nov.from, new Date(2026, 10, 1).getTime());
  assert.equal(nov.to, new Date(2026, 11, 1).getTime());
  const dec = monthRange(2026, 11);
  assert.equal(dec.to, new Date(2027, 0, 1).getTime());
});

test('monthLabel and shiftMonth', () => {
  assert.equal(monthLabel(2026, 10), 'November 2026');
  assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, month: 11 });
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth(2026, 5, 7), { year: 2027, month: 0 });
});

const txn = (id: number, at: number): Txn => ({ id, direction: 'out', amount: 100, currency: 'PKR', account: 'UBL 8765', counterparty: null, txId: null, at, own: false, paired: false, itemIds: [], category: null, categorySet: false, byRule: false, label: null, byAi: false });

test('withinMonth drops rows after the month and stops at the first row before it', () => {
  const { from, to } = monthRange(2026, 10);
  const page = [txn(4, to), txn(3, to - 1), txn(2, from), txn(1, from - 1)];
  const r = withinMonth(page, from, to);
  assert.deepEqual(r.rows.map((t) => t.id), [3, 2]);
  assert.equal(r.done, true);
  assert.equal(withinMonth([txn(3, to - 1), txn(2, from)], from, to).done, false);
});

test('signedAmount shows the direction', () => {
  assert.equal(signedAmount({ direction: 'in', amount: 150000, currency: 'PKR' }), '+PKR 1,500.00');
  assert.equal(signedAmount({ direction: 'out', amount: 150000, currency: 'PKR' }), '-PKR 1,500.00');
});

test('partyTitle names own transfers and unknown parties', () => {
  assert.equal(partyTitle({ name: null, own: true }), 'Between your accounts');
  assert.equal(partyTitle({ name: null, own: false }), 'Unknown');
  assert.equal(partyTitle({ name: 'KFC', own: false }), 'KFC');
});

test('partySubtitle leaves out a side with no money', () => {
  assert.equal(partySubtitle({ currency: 'PKR', moneyIn: 0, moneyOut: 180000, count: 3 }), 'Out PKR 1,800.00 · 3 transactions');
  assert.equal(partySubtitle({ currency: 'PKR', moneyIn: 2000000, moneyOut: 0, count: 1 }), 'In PKR 20,000.00 · 1 transaction');
  assert.equal(partySubtitle({ currency: 'PKR', moneyIn: 2500000, moneyOut: 2500000, count: 2 }), 'In PKR 25,000.00 · out PKR 25,000.00 · 2 transactions');
});

const acct = (account: string, currency: string, moneyIn: number, moneyOut: number, count: number) => ({ account, currency, moneyIn, moneyOut, count });
const cat = (category: string, currency: string, total: number, count: number) => ({ category, currency, total, count });
const summary = (accounts: MoneySummary['accounts'], categories: MoneySummary['categories'] = [], unsorted: MoneySummary['unsorted'] = []): MoneySummary => ({ accounts, categories, parties: [], unsorted });

test('monthOverview sums the accounts of one currency', () => {
  const [o, ...rest] = monthOverview(summary([acct('A', 'PKR', 1000, 400, 3), acct('B', 'PKR', 500, 100, 2)]));
  assert.equal(rest.length, 0);
  assert.deepEqual({ ...o, categories: [] }, { currency: 'PKR', moneyIn: 1500, moneyOut: 500, net: 1000, count: 5, categories: [], unsorted: null });
});

test('monthOverview gives each category its percent of money out', () => {
  const [o] = monthOverview(summary([acct('A', 'PKR', 0, 1000, 10)], [cat('Food', 'PKR', 600, 4), cat('Bills', 'PKR', 300, 2), cat('Other', 'PKR', 100, 1)]));
  assert.deepEqual(o.categories.map((c) => [c.category, c.share]), [['Food', 60], ['Bills', 30], ['Other', 10]]);
});

test('monthOverview gives share 0 when nothing went out', () => {
  const [o] = monthOverview(summary([acct('A', 'PKR', 900, 0, 1)], [cat('Food', 'PKR', 0, 0)]));
  assert.equal(o.net, 900);
  assert.equal(o.categories[0].share, 0);
});

test('monthOverview orders currencies by size and keeps categories apart', () => {
  const out = monthOverview(summary([acct('A', 'USD', 10, 5, 1), acct('B', 'PKR', 5000, 3000, 4)], [cat('Food', 'USD', 5, 1), cat('Food', 'PKR', 3000, 2)]));
  assert.deepEqual(out.map((o) => o.currency), ['PKR', 'USD']);
  assert.deepEqual(out.map((o) => o.categories.map((c) => c.total)), [[3000], [5]]);
});

test('payments nobody has sorted yet are a row of their own, so "Where it went" adds up to money out', () => {
  const [pkr, usd] = monthOverview(summary([acct('A', 'PKR', 0, 1000, 5), acct('B', 'USD', 0, 50, 1)], [cat('Food', 'PKR', 750, 4), cat('Food', 'USD', 50, 1)], [{ currency: 'PKR', total: 250, count: 1 }]));
  assert.deepEqual(pkr.unsorted, { total: 250, count: 1, share: 25 });
  assert.equal(pkr.categories.reduce((n, c) => n + c.total, pkr.unsorted!.total), pkr.moneyOut);
  assert.equal(usd.unsorted, null);
});

test('a tap on a "Where it went" row opens its payments for the month on screen, with the row\'s own total', () => {
  const read = (f: string) => readFileSync(`${import.meta.dirname}/../${f}`, 'utf8');
  const money = read('MoneyScreen.tsx');
  assert.match(money, /onPress=\{\(\) => onOpenCategory\(cat\.category, o\.currency, ym\)\}/);
  assert.match(money, /title=\{NOT_SORTED\}[\s\S]{0,300}onPress=\{\(\) => onOpenCategory\(null, o\.currency, ym\)\}/);
  assert.match(read('../App.tsx'), /top\?\.kind === 'category'\) return <CategoryScreen /);
  const screen = read('CategoryScreen.tsx');
  assert.match(screen, /InflowCore\.listCategoryTxns\(category, currency, from, to, /);
  assert.match(screen, /InflowCore\.money\(from, to\)/);
  assert.equal(NOT_SORTED, 'Not sorted yet');
  // Coming back shows the month it was opened from, not this month again.
  assert.match(read('../App.tsx'), /<MoneyScreen [^\n]*month=\{moneyMonth\} onMonth=\{setMoneyMonth\}/);
  assert.match(money, /placeholder="Name, category, account or amount"/);
});

test('monthOverview is empty without accounts', () => {
  assert.deepEqual(monthOverview(summary([])), []);
});

test('aboutAmount rounds to two significant figures and says Rs for rupees', () => {
  assert.equal(aboutAmount(800000, 'PKR'), 'Rs 8,000');
  assert.equal(aboutAmount(795000, 'PKR'), 'Rs 8,000');
  assert.equal(aboutAmount(1234000, 'PKR'), 'Rs 12,000');
  assert.equal(aboutAmount(149900, 'PKR'), 'Rs 1,500');
  assert.equal(aboutAmount(34900, 'PKR'), 'Rs 350');
  assert.equal(aboutAmount(4500, 'PKR'), 'Rs 45');
  assert.equal(aboutAmount(1099, 'USD'), 'USD 11');
  assert.equal(aboutAmount(6000000, 'PKR'), 'Rs 60,000');
});

test('ordinal names days of the month', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st']);
});

test('repeatLine and repeatNext word a likely repeat', () => {
  assert.equal(repeatLine({ cadence: 'monthly', day: 12, amount: 800000, currency: 'PKR' }), 'Usually around the 12th, about Rs 8,000');
  assert.equal(repeatLine({ cadence: 'weekly', day: 1, amount: 150000, currency: 'PKR' }), 'Usually on Mondays, about Rs 1,500');
  assert.equal(repeatNext('2026-12-12', 2026), 'Next likely 12 Dec');
  assert.equal(repeatNext('2027-01-05', 2026), 'Next likely 5 Jan 2027');
});

test('the question after an answer says what a Yes does before it is tapped', () => {
  assert.equal(rememberNote('Family', 0), 'Yes puts the next payments to them in Family. You can change or stop it on their page.');
  assert.equal(rememberNote('Family', 1), 'Yes puts the next payments to them in Family, and 1 older one nobody has sorted. You can change or stop it on their page.');
  assert.match(rememberNote('Rent', 4), /in Rent, and 4 older ones nobody has sorted\./);
});

test('a rule says what it will move before it is saved, and the button that moves nothing comes first', () => {
  assert.equal(reachLine({ found: 0, moves: 0 }, 'Fuel'), 'No payment so far. New ones go to Fuel by themselves.');
  assert.equal(reachLine({ found: 1, moves: 0 }, 'Fuel'), 'In 1 payment so far, and it stays where it is. New ones go to Fuel by themselves.');
  assert.equal(reachLine({ found: 9, moves: 0 }, 'Fuel'), 'In 9 payments so far, and they stay where they are. New ones go to Fuel by themselves.');
  assert.equal(reachLine({ found: 14, moves: 12 }, 'Fuel'), 'In 14 payments so far. 12 of them would move to Fuel and lose the category they have now. The ones you sorted yourself stay.');
  assert.equal(moveOlderLabel(1), 'Move 1 older payment too');
  assert.equal(moveOlderLabel(12), 'Move 12 older payments too');
  const sheet = readFileSync(`${import.meta.dirname}/../RuleSheet.tsx`, 'utf8');
  assert.match(sheet, /<Button label=\{reach\.moves === 0 \? 'Save' : 'Only from now on'\} onPress=\{\(\) => save\(null\)\}[^\n]*\n\s*\{reach\.moves > 0 && <Button label=\{moveOlderLabel\(reach\.moves\)\} variant="secondary" onPress=\{\(\) => save\(reach\.moves\)\}/);
  // The number shown is the number sent, and a new one is shown again instead of moving anything.
  assert.match(sheet, /const moves = InflowCore\.saveRule\(draft\.kind, text, direction, category, older\);\s*if \(moves !== null\) \{\s*setChanged\(true\);/);
});

test('one payment, a name and words can each be put in a category, from the payment, the page of the name and the rules page', () => {
  const read = (f: string) => readFileSync(`${import.meta.dirname}/../${f}`, 'utf8');
  const txn = read('TxnSheet.tsx');
  assert.match(txn, /kind: 'name', text: name, direction: txn\.direction, category/);
  assert.match(txn, /kind: 'words', text: '', direction: txn\.direction, category/);
  // On the sheet the first choice is the rule's category, not "Let the AI choose", because the AI is not asked about it.
  assert.match(txn, /rule !== null \? `Always: \$\{rule\}` : 'Let the AI choose'/);
  const party = read('PartyScreen.tsx');
  assert.match(party, /InflowCore\.nameRules\(name\)/);
  assert.match(party, /`Always: \$\{r\.category\}`/);
  for (const s of [party, read('RulesScreen.tsx')]) for (const part of ['<RuleSheet', 'deleteRuleConfirm(', 'InflowCore.deleteRule(']) assert.ok(s.includes(part), part);
  assert.match(read('RulesScreen.tsx'), /InflowCore\.categoryRules\(\)/);
  assert.match(read('MoneyScreen.tsx'), /<Button label="Category rules" [^\n]*onPress=\{onOpenRules\}/);
  assert.match(read('../App.tsx'), /top\?\.kind === 'rules'\) return <RulesScreen /);
  assert.match(RULE_NOTE, /The ones you sorted yourself stay\.$/);
});

test('"What was this for?" is asked on the Money screen and nowhere else', () => {
  const root = `${import.meta.dirname}/../`;
  const users = readdirSync(root).filter((f) => f.endsWith('.tsx') && /InflowCore\.moneyQuestions/.test(readFileSync(root + f, 'utf8')));
  assert.deepEqual(users, ['MoneyScreen.tsx']);
  assert.match(readFileSync(`${root}MoneyScreen.tsx`, 'utf8'), /const overview = \([\s\S]*<WhatForGroup [\s\S]*const header = \(/);
  // Native has no notification, widget or share for it: only the module and the ledger's own code know WhatFor.
  const kt = `${root}../modules/inflow-core/android/src/main/java/expo/modules/inflowcore/`;
  const files = readdirSync(kt, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.kt') && /\bWhatFor\(/.test(readFileSync(kt + f, 'utf8')));
  assert.deepEqual(files.sort(), ['InflowCoreModule.kt', 'core/Ledger.kt', 'core/TxnCategorize.kt', 'core/WhatFor.kt']);
});

test('a Yes sends the number it showed, and shows the new one when that changed', () => {
  const group = readFileSync(`${import.meta.dirname}/../WhatForGroup.tsx`, 'utf8');
  assert.match(group, /const older = InflowCore\.rememberPerson\(r\.q\.txnId, r\.older\);\s*if \(older !== null\) setRemember\(\{ \.\.\.r, older \}\);/);
});

test('the export warning matches the native copy and the ranges cover the four choices', () => {
  const kt = readFileSync(`${import.meta.dirname}/../../modules/inflow-core/android/src/main/java/expo/modules/inflowcore/core/MoneyCsv.kt`, 'utf8');
  assert.ok(kt.includes(`const val WARNING = "${EXPORT_WARNING}"`));
  assert.deepEqual(EXPORT_RANGES.map((r) => r.key), ['month', 'three_months', 'year', 'all']);
  for (const r of EXPORT_RANGES) assert.ok(kt.includes(r.key.toUpperCase()), r.key);
  assert.equal(exportMessage(null), null);
  assert.equal(exportMessage(1), 'Saved 1 transaction.');
  assert.equal(exportMessage(42), 'Saved 42 transactions.');
});

test('Money opens where it was left when a page over it closes; another tab or a lock forgets the place', () => {
  const read = (f: string) => readFileSync(`${import.meta.dirname}/../${f}`, 'utf8');
  const app = read('../App.tsx');
  assert.match(app, /<MoneyScreen [^\n]*place=\{moneyPlace\}/);
  assert.match(app, /const forgetPlaces = useCallback\(\(\) => \{[^\n]*\n[^\n]*\n\s*moneyPlace\.current = null;\s*\}, \[\]\)/);
  assert.match(app, /const setTab = useCallback\(\(t: Tab\) => \{\s*forgetPlaces\(\);\s*showTab\(t\);/);
  assert.equal(app.match(/showTab\(/g)?.length, 1, 'no way to another tab that keeps it');
  const lock = app.slice(app.indexOf('const lock = useCallback'), app.indexOf('useEffect(lock, [lock])'));
  assert.match(lock, /forgetPlaces\(\);\s*setLocked\(true\)/);
  const money = read('MoneyScreen.tsx');
  // The view and the opened list as well: the place means nothing on another view or a shorter page.
  assert.match(money, /useState<MoneyView>\(at\.view\)/);
  assert.match(money, /setAllParties\] = useState\(at\.allParties\)/);
  assert.match(money, /useEffect\(\(\) => void Object\.assign\(at, \{ view, allParties \}\), \[at, view, allParties\]\)/);
  assert.match(money, /onScroll=\{\(e\) => \{ at\.y = e\.nativeEvent\.contentOffset\.y; \}\}/);
  assert.match(money, /onContentSizeChange=\{\(\) => returnTo\.current > 0 && list\.current\?\.scrollToOffset\(\{ offset: returnTo\.current, animated: false \}\)\}/);
});
