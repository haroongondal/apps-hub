import test from 'node:test';
import assert from 'node:assert/strict';

import { filterPickable, labelFor, pickableApps } from '../app-picker.ts';

const rows = [
  { pkg: 'org.mozilla.firefox', label: 'Firefox' },
  { pkg: 'com.opentunnel.open_tunnel_vpn', label: 'TunnelWall' },
  { pkg: 'com.android.chrome', label: 'chrome' },
  { pkg: 'org.mozilla.firefox', label: 'Firefox again' },
  { pkg: 'com.example.noname', label: '' },
];

test('one entry per package, without TunnelWall itself, sorted by name ignoring case', () => {
  const apps = pickableApps(rows, 'com.opentunnel.open_tunnel_vpn');
  assert.deepEqual(apps.map((a) => a.pkg), ['com.android.chrome', 'com.example.noname', 'org.mozilla.firefox']);
  assert.equal(apps.find((a) => a.pkg === 'org.mozilla.firefox')!.label, 'Firefox');
  assert.equal(apps.find((a) => a.pkg === 'com.example.noname')!.label, 'com.example.noname');
});

test('the input is not mutated', () => {
  const copy = rows.map((r) => ({ ...r }));
  pickableApps(rows, 'x');
  assert.deepEqual(rows, copy);
});

test('search matches the name or the package in any case', () => {
  const apps = pickableApps(rows, '');
  assert.deepEqual(filterPickable(apps, 'FIRE', []).map((a) => a.pkg), ['org.mozilla.firefox']);
  assert.deepEqual(filterPickable(apps, 'mozilla', []).map((a) => a.pkg), ['org.mozilla.firefox']);
  assert.equal(filterPickable(apps, '  ', []).length, apps.length);
  assert.deepEqual(filterPickable(apps, 'zzz', []), []);
});

test('already chosen packages are not offered again, and the list is capped', () => {
  const apps = pickableApps(rows, '');
  assert.ok(!filterPickable(apps, '', ['org.mozilla.firefox']).some((a) => a.pkg === 'org.mozilla.firefox'));
  const many = Array.from({ length: 100 }, (_, i) => ({ pkg: `p.app${i}`, label: `App ${i}` }));
  assert.equal(filterPickable(pickableApps(many, ''), '', []).length, 30);
  assert.equal(filterPickable(pickableApps(many, ''), '', [], 5).length, 5);
});

test('a stored package shows its label when known, else nothing extra', () => {
  const apps = pickableApps(rows, '');
  assert.equal(labelFor(apps, 'org.mozilla.firefox'), 'Firefox');
  assert.equal(labelFor(apps, 'gone.app'), null);
  assert.equal(labelFor(apps, 'com.example.noname'), null);
});
