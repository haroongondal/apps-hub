import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { StockEvent } from 'inflow-core';
import { STOCK_GROUPS, STOCKS_NOTE, markStocksText, stockLine, stockTitle, stopStocksConfirm, takeOutLabel } from '../stocks.ts';

const read = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
const event = (e: Partial<StockEvent>): StockEvent => ({ id: 1, itemId: 7, kind: 'buy', name: 'Example Textiles', quantity: '1500', price: '12.435', amount: 1870025, currency: 'PKR', at: 0, sender: 'Example Broker', ...e });

test('an entry shows the numbers of the message and works out none', () => {
  assert.equal(stockTitle(event({})), 'Example Textiles');
  assert.equal(stockLine(event({})), '1,500 at PKR 12.435');
  assert.equal(stockLine(event({ price: null })), '1,500 shares');
  assert.equal(stockLine(event({ quantity: '1' , price: null })), '1 share');
  assert.equal(stockLine(event({ quantity: '1234567.5', price: '0.09' })), '1,234,567.5 at PKR 0.09');
  assert.equal(stockLine(event({ kind: 'dividend', quantity: null, price: null })), null);
  assert.equal(stockTitle(event({ kind: 'cash_in', name: null })), 'Paid in');
  assert.equal(stockTitle(event({ kind: 'cash_out', name: null })), 'Paid out to you');
  assert.equal(stockTitle(event({ kind: 'dividend', name: null })), 'Dividend');
  assert.deepEqual(STOCK_GROUPS.map((g) => g.title), ['Bought', 'Sold', 'Dividends', 'Cash']);
  assert.deepEqual(STOCK_GROUPS.flatMap((g) => g.kinds), ['buy', 'sell', 'dividend', 'cash_in', 'cash_out']);
});

test('the Stocks page gives facts: no worth, no profit, no total and no advice', () => {
  const page = read('StocksScreen.tsx') + read('stocks.ts');
  assert.doesNotMatch(page.replace(/STOCKS_NOTE =[^;]+;/, ''), /\b(?:profit|loss|worth|gains?|should (?:buy|sell))\b|reduce\(/i);
  assert.match(STOCKS_NOTE, /only what your messages say/);
  assert.match(STOCKS_NOTE, /no advice/);
  assert.match(page, /Inflow wasn't sure/);
});

const usual = { maxChars: 2000, usualChars: 2000 };

test('marking a sender says what changes, how many payments could leave the totals, and lets the person leave them', () => {
  assert.match(markStocksText(0, usual), /AI/);
  assert.match(markStocksText(0, usual), /If you stop, what it left out is counted\./);
  assert.doesNotMatch(markStocksText(0, usual), /payment/);
  assert.match(markStocksText(1, usual), /1 payment the AI made from these messages is in your money totals\./);
  assert.match(markStocksText(3, usual), /3 payments the AI made from these messages are in your money totals\./);
  assert.equal(takeOutLabel(1), 'Take out 1 payment');
  assert.equal(takeOutLabel(3), 'Take out 3 payments');
  const sheet = read('StockSenderSheet.tsx');
  assert.match(sheet, /label=\{s\.payments === 0 \? 'Read their messages' : 'Leave them in my totals'\} onPress=\{\(\) => mark\(null\)\}/);
  assert.match(sheet, /s\.payments > 0 && <Button label=\{takeOutLabel\(s\.payments\)\} variant="secondary" onPress=\{\(\) => mark\(s\.payments\)\}/);
});

// The owner is told how much leaves the phone, from the one number the native side cuts at.
test('marking a sender says how much of each message goes to the AI, and when that is more than usual', () => {
  assert.match(markStocksText(0, { maxChars: 6000, usualChars: 2000 }), /Up to 6,000 characters of each message go to Groq or Gemini, more than Inflow usually sends\./);
  assert.match(markStocksText(0, { maxChars: 2000, usualChars: 2000 }), /Up to 2,000 characters of each message go to Groq or Gemini\./);
  assert.match(read('StockSenderSheet.tsx'), /markStocksText\(s\.payments, s\)/);
  const kt = join(import.meta.dirname, '../../modules/inflow-core/android/src/main/java/expo/modules/inflowcore');
  assert.match(readFileSync(join(kt, 'android/SqlStockStore.kt'), 'utf8'), /"maxChars" to Stocks\.MAX_TEXT, "usualChars" to AiBatch\.MAX_ITEM_CHARS/);
  assert.doesNotMatch(read('stocks.ts') + read('StockSenderSheet.tsx'), /6[,_ ]?000/, 'the number is written once');
});

test('the Stocks page is read again when a message on it is closed, because the sender may have been stopped there', () => {
  assert.match(read('StocksScreen.tsx'), /<ItemSheet\s+item=\{selected\}\s+onClose=\{\(\) => \{\s*setSelected\(null\);\s*load\(\);/);
});

test('stopping says what is deleted and what comes back', () => {
  const c = stopStocksConfirm('Example Broker', 12, 3, 0);
  assert.equal(c.title, 'Stop reading Example Broker for stocks?');
  assert.equal(c.message, 'The 12 entries on your Stocks page from their messages are deleted. The messages stay. 3 payments go back into your money totals.');
  assert.equal(stopStocksConfirm('Example Broker', 1, 0, 0).message, 'The 1 entry on your Stocks page from their messages is deleted. The messages stay.');
  assert.equal(stopStocksConfirm('Example Broker', 0, 1, 0).message, 'The messages stay. 1 payment goes back into your money totals.');
  assert.equal(
    stopStocksConfirm('Example Broker', 0, 0, 2).message,
    'The messages stay. 2 payments the AI saw in these messages meanwhile are counted now, unless your bank already told Inflow about them. Nothing is sent to the AI again.',
  );
  assert.match(stopStocksConfirm('Example Broker', 0, 0, 1).message, /1 payment the AI saw in these messages meanwhile is counted now, unless your bank already told Inflow about it\./);
  for (const f of ['ItemSheet.tsx', 'StocksScreen.tsx']) assert.match(read(f), /stopStocksConfirm\([^\n]*\.taken, \w+\.held\)/, f);
});

test('stocks are on their own page and in no other list', () => {
  const users = readdirSync(join(import.meta.dirname, '..')).filter((f) => f.endsWith('.tsx') && /InflowCore\.stocks\(/.test(read(f)));
  assert.deepEqual(users, ['StocksScreen.tsx']);
  assert.match(read('MoneyScreen.tsx'), /<Button label="Stocks" [^\n]*onPress=\{onOpenStocks\}/);
  assert.match(read('../App.tsx'), /top\?\.kind === 'stocks'\) return <StocksScreen /);
  assert.match(read('ItemSheet.tsx'), /This sender writes about my stocks/);
});
