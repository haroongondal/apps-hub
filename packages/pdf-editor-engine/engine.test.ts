import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file: string) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

// PDF.js 3.11.174 is in CVE-2024-4367's range; loading with isEvalSupported: false is the upstream mitigation
test('every getDocument call in core.js loads with eval off', () => {
  const calls = read('./core.js').match(/getDocument\(.*/g) ?? [];
  assert.ok(calls.length > 0, 'core.js calls pdfjsLib.getDocument');
  for (const call of calls) assert.match(call, /isEvalSupported: false/, call);
});

test('the mobile page keeps a CSP with no eval and no web hosts', () => {
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(read('./mobile.html'))?.[1];
  assert.ok(csp, 'mobile.html carries a CSP meta');
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval|https?:|\*/);
});

import { createRequire } from 'node:module';
const arabic = createRequire(import.meta.url)('./arabic-text.js');

test('hasArabicScript detects every Arabic block and ignores Latin', () => {
  for (const ch of ['ا', 'ک', 'ݐ', 'ࢠ', 'ﭐ', 'ﷲ', 'ﹰ', 'ﻼ']) {
    assert.equal(arabic.hasArabicScript(`Hello ${ch}`), true, ch.codePointAt(0)!.toString(16));
  }
  assert.equal(arabic.hasArabicScript('اردو متن'), true);
  for (const t of ['Hello', '', 'Café 123 — ok', 'א Hebrew', '؀'.slice(1, 0)]) assert.equal(arabic.hasArabicScript(t), false, t);
  assert.equal(arabic.hasArabicScript(undefined), false);
});

test('saveFailureMessage never shows the raw library message', () => {
  const m = arabic.saveFailureMessage(new Error('WinAnsi cannot encode "ا" (0x0627)'));
  assert.match(m, /^Save failed: /);
  assert.doesNotMatch(m, /WinAnsi|0x0627/);
  assert.doesNotMatch(arabic.saveFailureMessage(new Error('boom internal')), /boom/);
});

test('core.js sends Arabic boxes to the canvas path and the page loads arabic-text.js first', () => {
  assert.match(read('./core.js'), /AR\.hasArabicScript\(a\.text\)/);
  for (const page of ['./desktop.html', './mobile.html']) {
    const h = read(page);
    assert.ok(h.indexOf('<script src="arabic-text.js">') > 0 && h.indexOf('<script src="arabic-text.js">') < h.indexOf('<script src="core.js">'), page);
  }
  assert.match(read('./build.mjs'), /'arabic-text\.js'/);
});
