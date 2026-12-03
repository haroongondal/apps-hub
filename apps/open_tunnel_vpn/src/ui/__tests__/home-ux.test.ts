/**
 * Wave 27 (T1 to T3): one connect surface, plain words, and a first run that offers the list.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createVpnNode } from 'open-tunnel-core';

import { serversLabel } from '../format.ts';
import { shieldTarget } from '../shield-state.ts';

const read = (file: string) => readFileSync(path.join(import.meta.dirname, file), 'utf8');
const home = read('../home-screen.tsx');
const sheet = read('../server-sheet.tsx');
const app = read('../../../App.tsx');

const jp = createVpnNode({
  hostName: 'relay-1',
  ip: '203.0.113.7',
  port: 1194,
  transportProto: 'udp',
  score: 100,
  pingMs: 30,
  speedBps: 50_000_000,
  countryLong: 'Japan',
  countryShort: 'JP',
  numSessions: 4,
  uptimeMs: 86_400_000,
  operatorName: 'testsuite',
  ovpnConfigRaw: 'client\n',
});

test('T1: the home screen has no second connect button; the shield is the one way to connect', () => {
  assert.doesNotMatch(home, /Connect to the best relay|onAutoSelect/);
  assert.match(home, /title="Country"/);
  assert.match(home, /title="Choose a server"/);
  assert.match(home, /title="Refresh the server list"/);
  assert.match(app, /<TunnelShield[\s\S]*?onAutoSelect=\{\(\) => void autoSelect\(\)\}/);
});

test('T1: after picking another country the shield finds the best relay there instead of the old one', () => {
  assert.equal(shieldTarget(jp, null, 'disconnected'), jp);
  assert.equal(shieldTarget(jp, 'JP', 'disconnected'), jp);
  assert.equal(shieldTarget(jp, 'DE', 'disconnected'), null);
  assert.equal(shieldTarget(jp, 'DE', 'error'), null);
  assert.equal(shieldTarget(jp, 'DE', 'connected'), jp, 'a live tunnel always shows its own relay');
  assert.equal(shieldTarget(jp, 'DE', 'connecting'), jp);
  assert.equal(shieldTarget(null, 'JP', 'disconnected'), null);
  assert.match(app, /activeNode=\{shieldTarget\(activeNode, country, tunnel\.state\)\}/);
});

test('T2: plain words and tones', () => {
  assert.equal(serversLabel(1), '1 server');
  assert.equal(serversLabel(0), '0 servers');
  assert.equal(serversLabel(312), '312 servers');
  assert.doesNotMatch(home, /'[^'\n]*cached[^'\n]*'|`[^`]*cached/, 'no "cached" in owner copy');
  assert.doesNotMatch(home, /tone="warn"\s*\n?\s*busy=\{refreshing\}|label="Refresh"[^>]*tone="warn"/);
  const refresh = home.slice(home.indexOf('title="Refresh the server list"'), home.indexOf('<PublicIpRow'));
  assert.doesNotMatch(refresh, /tone=/);
  assert.doesNotMatch(home, /<Group title="Settings">/, 'no group named like its only row');
  assert.match(app, /<Header[\s\S]*?trailing=\{[\s\S]*?label="Settings"[\s\S]*?setSheet\('settings'\)/);
});

test('T3: an empty server list offers Get the server list, which runs the same refresh', () => {
  assert.match(sheet, /label="Get the server list" busy=\{refreshing\} onPress=\{onRefresh\}/);
  assert.match(app, /onRefresh=\{\(\) => \{\s*if \(database !== null\) void refreshList\(database\);/);
  assert.doesNotMatch(sheet, /cached yet/);
});
