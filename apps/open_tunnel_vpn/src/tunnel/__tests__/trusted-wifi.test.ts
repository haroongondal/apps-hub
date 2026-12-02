import test from 'node:test';
import assert from 'node:assert/strict';

import type { NetworkInfo } from 'open-tunnel-native';
import {
  autoConnectDecision,
  describeNetwork,
  forgetNetwork,
  isTrusted,
  parseTrustedNetworks,
  trustNetwork,
  untrustedNow,
  waitsForHome,
  type AutoConnectInput,
} from '../trusted-wifi.ts';

const HOME: NetworkInfo = { connected: true, wifi: true, ssid: 'Home', bssid: 'aa:aa:aa:aa:aa:01', connection: '101', metered: false };
const HOME_OTHER_AP: NetworkInfo = { ...HOME, bssid: 'aa:aa:aa:aa:aa:02' };
const EVIL_TWIN: NetworkInfo = { ...HOME, bssid: 'ee:ee:ee:ee:ee:ee' };
const HIDDEN: NetworkInfo = { connected: true, wifi: true, ssid: null, bssid: null, connection: '102', metered: false };
const MOBILE: NetworkInfo = { connected: true, wifi: false, ssid: null, bssid: null, connection: '103', metered: false };
const OFFLINE: NetworkInfo = { connected: false, wifi: false, ssid: null, bssid: null, connection: null, metered: false };

test('a network is trusted only when its name and access point were both marked', () => {
  const trusted = trustNetwork(HOME, [])!;
  assert.equal(isTrusted(HOME, trusted), true);
  assert.equal(isTrusted(EVIL_TWIN, trusted), false);
  assert.equal(isTrusted(HIDDEN, trusted), false);
  assert.equal(isTrusted(MOBILE, trusted), false);
});

test('marking another access point of the same name adds it; marking twice changes nothing', () => {
  const once = trustNetwork(HOME, [])!;
  const both = trustNetwork(HOME_OTHER_AP, once)!;
  assert.deepEqual(both, [{ ssid: 'Home', bssids: ['aa:aa:aa:aa:aa:01', 'aa:aa:aa:aa:aa:02'] }]);
  assert.deepEqual(trustNetwork(HOME, both), both);
  assert.deepEqual(forgetNetwork('Home', both), []);
});

test('a network Android withheld cannot be marked trusted', () => {
  assert.equal(trustNetwork(HIDDEN, []), null);
  assert.equal(trustNetwork(MOBILE, []), null);
});

test('stored lists drop anything malformed', () => {
  assert.deepEqual(parseTrustedNetworks('nope'), []);
  assert.deepEqual(
    parseTrustedNetworks([{ ssid: 'Home', bssids: ['aa:aa:aa:aa:aa:01', 3] }, { ssid: '', bssids: ['x'] }, { ssid: 'Cafe', bssids: [] }, null]),
    [{ ssid: 'Home', bssids: ['aa:aa:aa:aa:aa:01'] }],
  );
});

const input = (network: NetworkInfo, over: Partial<AutoConnectInput> = {}): AutoConnectInput => ({
  enabled: true,
  network,
  trusted: trustNetwork(HOME, [])!,
  tunnelState: 'disconnected',
  scanning: false,
  ...over,
});

test('an untrusted or unreadable network connects automatically, a trusted one does not', () => {
  assert.equal(autoConnectDecision(null, input(EVIL_TWIN)).connect, true);
  assert.equal(autoConnectDecision(null, input(HIDDEN)).connect, true);
  assert.equal(autoConnectDecision(null, input(MOBILE)).connect, true);
  assert.equal(autoConnectDecision(null, input(HOME)).connect, false);
});

test('off by default means never, and a live tunnel or a running search is left alone', () => {
  assert.equal(autoConnectDecision(null, input(MOBILE, { enabled: false })).connect, false);
  for (const tunnelState of ['connecting', 'connected', 'reasserting', 'disconnecting'] as const) {
    assert.equal(autoConnectDecision(null, input(MOBILE, { tunnelState })).connect, false, tunnelState);
  }
  assert.equal(autoConnectDecision(null, input(MOBILE, { scanning: true })).connect, false);
  assert.equal(autoConnectDecision(null, input(MOBILE, { tunnelState: 'error' })).connect, true);
});

test('each network is decided once, and losing the network decides nothing', () => {
  const first = autoConnectDecision(null, input(MOBILE));
  assert.deepEqual(first, { key: 'mobile', connect: true });
  assert.deepEqual(autoConnectDecision(first.key, input(MOBILE)), { key: 'mobile', connect: false });
  assert.deepEqual(autoConnectDecision(first.key, input(OFFLINE)), { key: null, connect: false });
  assert.equal(autoConnectDecision(null, input(MOBILE)).connect, true);
});

test('the current network is described in plain words', () => {
  const trusted = trustNetwork(HOME, [])!;
  assert.equal(describeNetwork(HOME, trusted), 'Home, trusted');
  assert.equal(describeNetwork(EVIL_TWIN, trusted), 'Home, not trusted');
  assert.match(describeNetwork(HIDDEN, trusted), /Turn on Location and allow precise location/);
  assert.equal(describeNetwork(MOBILE, trusted), 'Mobile data, not trusted');
  assert.equal(describeNetwork(OFFLINE, trusted), 'No network');
  assert.equal(describeNetwork(null, trusted), 'Checking the network');
});

test('Shields counts every network but a trusted Wi-Fi as untrusted, and no network as nothing', () => {
  const trusted = trustNetwork(HOME, [])!;
  assert.equal(untrustedNow(HOME, trusted), false);
  assert.equal(untrustedNow(HOME_OTHER_AP, trusted), true);
  assert.equal(untrustedNow(EVIL_TWIN, trusted), true);
  assert.equal(untrustedNow(HIDDEN, trusted), true);
  assert.equal(untrustedNow(MOBILE, trusted), true);
  assert.equal(untrustedNow(OFFLINE, trusted), false);
  assert.equal(untrustedNow(HOME, []), true);
});

// "Trust my home Wi-Fi as HomeNet sees it": `home` is homeTrusted() from open-tunnel-core (tested there).

test("HomeNet's yes trusts a Wi-Fi without its name, for Shields and auto-connect alike", () => {
  assert.equal(untrustedNow(HIDDEN, [], true), false);
  assert.equal(autoConnectDecision(null, input(HIDDEN, { home: true })).connect, false);
  assert.equal(untrustedNow(EVIL_TWIN, trustNetwork(HOME, [])!, true), false, 'HomeNet matched the router, so the access point does not matter');
});

test('without the switch (home false or omitted) nothing changes', () => {
  const trusted = trustNetwork(HOME, [])!;
  for (const network of [HOME, HOME_OTHER_AP, EVIL_TWIN, HIDDEN, MOBILE, OFFLINE]) {
    assert.equal(untrustedNow(network, trusted, false), untrustedNow(network, trusted), JSON.stringify(network));
    assert.deepEqual(autoConnectDecision(null, input(network, { home: false })), autoConnectDecision(null, input(network)));
    assert.equal(describeNetwork(network, trusted, false), describeNetwork(network, trusted));
  }
});

test('a yes never trusts mobile data or no network', () => {
  assert.equal(untrustedNow(MOBILE, [], true), true);
  assert.equal(autoConnectDecision(null, input(MOBILE, { home: true })).connect, true);
  assert.equal(untrustedNow(OFFLINE, [], true), false);
});

test('the decision waits for HomeNet only on a Wi-Fi with the switch on', () => {
  assert.equal(waitsForHome(HIDDEN, true), true);
  assert.equal(waitsForHome(HOME, true), true);
  assert.equal(waitsForHome(HIDDEN, false), false);
  assert.equal(waitsForHome(MOBILE, true), false);
  assert.equal(waitsForHome(OFFLINE, true), false);
});

test('a Wi-Fi HomeNet vouches for is described without asking for location', () => {
  assert.equal(describeNetwork(HIDDEN, [], true), 'Your home Wi-Fi, trusted by HomeNet');
  assert.equal(describeNetwork(EVIL_TWIN, [], true), 'Home, trusted by HomeNet');
  assert.equal(describeNetwork(HOME, trustNetwork(HOME, [])!, true), 'Home, trusted');
  assert.equal(describeNetwork(MOBILE, [], true), 'Mobile data, not trusted');
});

test('without location, going from home Wi-Fi straight to another Wi-Fi is a new network that connects (review fix)', () => {
  // Both are unnamed; only the connection id differs, and no "lost" event comes between them.
  const home = autoConnectDecision(null, input(HIDDEN, { trusted: [], home: true }));
  assert.equal(home.connect, false);
  const cafe: NetworkInfo = { ...HIDDEN, connection: '205' };
  const next = autoConnectDecision(home.key, input(cafe, { trusted: [], home: false }));
  assert.notEqual(next.key, home.key);
  assert.equal(next.connect, true);
  assert.equal(untrustedNow(cafe, [], false), true, 'Shields warns on the café once HomeNet has not said yes for it');
  assert.deepEqual(autoConnectDecision(home.key, input(HIDDEN, { trusted: [], home: false })), { key: home.key, connect: false }, 'the same connection is still decided once');
});
