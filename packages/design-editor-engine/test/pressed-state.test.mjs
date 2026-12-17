// A button that stays down (a rail tab, Bold, an alignment) must say so to a screen reader, not only by its colour.
// app.js runs only in a page with Fabric, so these pull the small pieces out of it and run them on a fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const app = read('../app.js');
const touch = read('../touch.js');

const fn = (src, name) => {
  const m = new RegExp(`^(?:const ${name} = [^\\n]*;|function ${name}\\b[\\s\\S]*?\\n})`, 'm').exec(src);
  assert.ok(m, `${name} is in app.js`);
  return m[0];
};

test('the inspector toggles (Bold, Italic, Underline and the alignments) carry aria-pressed with their state', () => {
  const pressed = vm.runInNewContext(`${fn(app, 'pressed')}; pressed`);
  assert.equal(pressed(true), 'class="on" aria-pressed="true"');
  assert.equal(pressed(false), 'class="" aria-pressed="false"');
  for (const id of ['fb', 'fi', 'fu']) assert.match(app, new RegExp(`<button id="${id}" \\$\\{pressed\\(`), id);
  assert.match(app, /<button data-ta="\$\{a\}" \$\{pressed\(o\.textAlign === a\)\}>/);
  // No other button shows a state by its class alone.
  assert.deepEqual([...app.matchAll(/<button[^>]*class="\$\{[^}]*\? 'on' : ''\}"[^>]*>/g)].map(m => m[0]).filter(t => !/id="lock"/.test(t)), []);
});

test('the rail says which panel is open, on the Mac and on the phone after Done', () => {
  const tabs = ['templates', 'elements', 'text'].map(t => ({ dataset: { tab: t }, on: false, attrs: {}, classList: null, setAttribute(k, v) { this.attrs[k] = String(v); } }));
  for (const b of tabs) b.classList = { toggle: (c, on) => { if (c === 'on') b.on = on; } };
  const document = { querySelectorAll: s => (s === 'nav.rail button[data-tab]' ? tabs : []) };
  const markRail = vm.runInNewContext(`${fn(app, 'markRail')}; markRail`, { document });
  markRail(t => t === 'elements');
  assert.deepEqual(tabs.map(b => [b.on, b.attrs['aria-pressed']]), [[false, 'false'], [true, 'true'], [false, 'false']]);
  markRail(() => false);
  assert.deepEqual(tabs.map(b => b.attrs['aria-pressed']), ['false', 'false', 'false']);
  // The Mac's rail handler and the phone's Done both go through it.
  assert.match(app, /\$\$\('nav\.rail button\[data-tab\]'\)\.forEach\(b => b\.onclick = \(\) => \{\n {2}markRail\(t => t === b\.dataset\.tab\);/);
  assert.match(touch, /markRail\(t => on\.has\(t\)\);/);
  for (const src of [app, touch]) assert.doesNotMatch(src, /rail button\[data-tab\][^\n]*classList\.toggle\('on'/);
  // And the pages start in step: the Mac's Templates tab is open, the phone opens none.
  const marks = page => [...read(page).matchAll(/<button data-tab="([^"]+)"([^>]*)>/g)].map(m => [m[1], /aria-pressed="(true|false)"/.exec(m[2])?.[1], / class="on"/.test(m[2])]);
  for (const [t, p, on] of marks('../desktop.html')) assert.deepEqual([t, p, on], [t, String(t === 'templates'), t === 'templates'], t);
  for (const [t, p, on] of marks('../mobile.html')) assert.deepEqual([t, p, on], [t, 'false', false], t);
});
