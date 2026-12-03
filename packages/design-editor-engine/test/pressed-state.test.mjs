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
