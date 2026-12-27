/**
 * Wave 27 (T1 to T3): one connect surface, plain words, and a first run that offers the list.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createVpnNode } from 'open-tunnel-core';

import { countryOptions, emptyServers, formatBytes, noticeAfterList, serversLabel } from '../format.ts';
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

// Wave 28 review fix: a chosen country with no relays after a refresh used to say "No servers yet / Get the server
// list", and a refresh could never help while the country filter stayed on.
test('an empty country asks for another country; "No servers yet" only for an empty list', () => {
  const none = emptyServers(0, null);
  assert.equal(none.noList, true);
  assert.equal(none.title, 'No servers yet');
  assert.equal(none.notice, 'TunnelWall has no servers yet. Tap Refresh to get the server list.');
  assert.equal(emptyServers(0, 'JP · Japan').noList, true, 'no list at all: refresh is the fix whatever the country');

  const country = emptyServers(87, 'JP · Japan');
  assert.equal(country.noList, false);
  assert.equal(country.title, 'No servers in Japan right now');
  assert.equal(country.body, 'Pick another country.');
  assert.equal(country.notice, 'No servers in Japan right now. Pick another country.');
  assert.doesNotMatch(`${country.title} ${country.body} ${country.notice}`, /servers yet|Refresh|server list/);
  assert.equal(emptyServers(5, 'DE').title, 'No servers in DE right now', 'a label without a long name is used as is');

  // The case itself: Japan was picked, and the refreshed list has relays only in Germany.
  const de = createVpnNode({ ...jp, hostName: 'relay-2', countryLong: 'Germany', countryShort: 'DE' });
  assert.equal(countryOptions([de]).some((option) => option.code === 'JP'), false);
});

test('the shield and the server sheet judge "no servers yet" by the whole list, not the chosen country', () => {
  const select = app.slice(app.indexOf('const autoSelect = useCallback'), app.indexOf('setScanning(true)', app.indexOf('const autoSelect = useCallback')));
  assert.match(select, /emptyServers\(nodes\.length, countryName\)\.notice/);
  assert.doesNotMatch(app, /'TunnelWall has no servers yet\./, 'the old text is no longer said for an empty country');
  assert.match(app, /totalCount=\{nodes\.length\}/);
  assert.match(app, /onPickCountry=\{\(\) => \{\s*setSheet\('none'\);\s*setCountryOpen\(true\);/);
  // The sheet offers Get the server list only for an empty list, and Pick another country otherwise.
  assert.match(sheet, /const empty = emptyServers\(totalCount, countryName\)/);
  assert.match(sheet, /empty\.noList \? \(\s*<Button label="Get the server list"[\s\S]*?\) : \(\s*<Button label="Pick another country" onPress=\{onPickCountry\} \/>/);
  assert.doesNotMatch(sheet, /title=\{nodes\.length === 0 \? 'No servers yet'/);
  // The home screen's country list is the one the sheet opens.
  assert.match(home, /onPress=\{\(\) => onCountryOpenChange\(!countryOpen\)\}/);
  assert.match(home, /onSelectCountry\(option\.code, option\.label\)/);
});

// Phone check 2026-12-17: a cold-start auto-connect ran before the cached list loaded, and "no servers yet" stayed on
// Home after 99, then 97 servers were listed.
test('the "no servers yet" notice clears once relays are shown', () => {
  const notice = emptyServers(0, null).notice;
  assert.equal(noticeAfterList(notice, notice, 99), null, 'servers arrived: the empty-list notice goes');
  assert.equal(noticeAfterList(notice, notice, 0), notice, 'still no servers: it stays');
  assert.equal(noticeAfterList('Relay refused', notice, 99), 'Relay refused', 'another error stays');
  assert.equal(noticeAfterList('Relay refused', null, 99), 'Relay refused');
  assert.equal(noticeAfterList(null, notice, 99), null);
  // App wires it: the shield remembers the notice it showed and the list's arrival runs the check.
  assert.match(app, /emptyNotice\.current = emptyServers\(nodes\.length, countryName\)\.notice;\s*setActionError\(emptyNotice\.current\)/);
  assert.match(app, /setActionError\(\(current\) => noticeAfterList\(current, stale, shown\.length\)\);\s*\}, \[shown\.length\]\)/);
});

// Phone check 2026-12-25: "Connected 1 min 5 s" ran off a 360 dp screen beside the two speeds.
test('the speeds and the connected time fit a 360 dp screen', () => {
  assert.doesNotMatch(home, /<Readout label="Connected"/);
  assert.match(home, /`Connected for \$\{formatDuration\(traffic\.connectedDurationSec\)\}`/);
  for (const bytes of [0, 999, 454 * 1024, 1023 * 1024, 12.5 * 1024 ** 2]) {
    const [value, unit, ...rest] = formatBytes(bytes).split(' ');
    assert.ok(value.length <= 4, `${value} is too wide at readout size`);
    assert.ok(unit.length > 0 && rest.length === 0);
  }
});
