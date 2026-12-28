// HomeNet's UX audit H1 and H3 (docs/handoffs/ux-audit.md): rows that guess instead of showing a bare address, and the
// likely phones "Tag a phone" lists.
import test from 'node:test';
import assert from 'node:assert/strict';

import { listNameFor, portsOf } from '../device-names.ts';
import { isLikelyPhone } from '../people.ts';
import type { ReconciledDevice } from '../device-repository.ts';

function dev(over: Partial<ReconciledDevice> = {}): ReconciledDevice {
  return {
    id: 1, networkId: 'net', identityKey: 'k', lastIp: '192.168.1.23', hostname: null, customName: null, vendorOrModel: null,
    openPortsCsv: '', mdnsServicesCsv: '', isTrusted: false, firstSeenAt: 1, lastSeenAt: 1, mdnsName: null, friendlyName: null,
    model: null, netbiosName: null, person: null, mac: null, isNew: false, seenThisScan: true, ...over,
  };
}

test('H1: a device with no name shows a plain guess, never its address, and asks to be named', () => {
  assert.deepEqual(listNameFor(dev({ openPortsCsv: '62078' })), { name: 'Probably an iPhone or iPad', named: false });
  assert.deepEqual(listNameFor(dev({ openPortsCsv: '445' })), { name: 'Probably a computer', named: false });
  assert.deepEqual(listNameFor(dev({ openPortsCsv: '80' })), { name: 'Unknown device', named: false });
  assert.deepEqual(listNameFor(dev()), { name: 'Unknown device', named: false });
  // Any real name wins, in the usual order, and needs no "Name it".
  assert.deepEqual(listNameFor(dev({ openPortsCsv: '62078', mdnsName: "Sara's iPhone" })), { name: "Sara's iPhone", named: true });
  assert.deepEqual(listNameFor(dev({ hostname: 'galaxy-a54.lan' })), { name: 'galaxy-a54', named: true });
  assert.deepEqual(listNameFor(dev({ customName: 'Living room TV' })), { name: 'Living room TV', named: true });
  assert.deepEqual(listNameFor(dev({ vendorOrModel: 'TP-Link Archer' })), { name: 'TP-Link Archer', named: true });
  // An IP-literal hostname is no name.
  assert.equal(listNameFor(dev({ hostname: '192.168.1.23' })).named, false);
  assert.deepEqual(portsOf('80, 443,x,70000'), [80, 443]);
});

test('H3: likely phones are the ones on Apple\'s port or with a phone or "<person>\'s" name', () => {
  assert.equal(isLikelyPhone(dev({ openPortsCsv: '62078' })), true);
  assert.equal(isLikelyPhone(dev({ openPortsCsv: '80,62078' })), true);
  assert.equal(isLikelyPhone(dev({ hostname: 'Galaxy-A54' })), true);
  assert.equal(isLikelyPhone(dev({ hostname: 'redmi12.lan' })), true);
  assert.equal(isLikelyPhone(dev({ mdnsName: 'Saras-iPhone' })), true);
  assert.equal(isLikelyPhone(dev({ mdnsName: "Haroon's MacBook Air" })), true, 'the same "<person>\'s" rule the suggestions use');
  assert.equal(isLikelyPhone(dev({ friendlyName: 'Infinix HOT 40' })), true);
  assert.equal(isLikelyPhone(dev({ hostname: 'DESKTOP-4F2K', openPortsCsv: '445' })), false);
  assert.equal(isLikelyPhone(dev({ friendlyName: 'Living room TV', openPortsCsv: '8080' })), false);
  assert.equal(isLikelyPhone(dev()), false);
  assert.equal(isLikelyPhone(dev({ openPortsCsv: '620780' })), false);
});

test('H3: the gateway is "Your router" unless the person named it', () => {
  const router = dev({ lastIp: '192.168.1.1', friendlyName: 'Archer C6' });
  assert.deepEqual(listNameFor(router, '192.168.1.1'), { name: 'Your router', named: true });
  assert.deepEqual(listNameFor({ ...router, customName: 'Hall box' }, '192.168.1.1'), { name: 'Hall box', named: true });
  assert.deepEqual(listNameFor(dev(), '192.168.1.1'), { name: 'Unknown device', named: false });
  assert.deepEqual(listNameFor(dev(), null), { name: 'Unknown device', named: false });
});

test('a device named only by a server string gets a readable name, or counts as unnamed', () => {
  const chromecast = 'Linux/4.9.118, UPnP/1.0, Chromecast/1.56.281';
  assert.deepEqual(listNameFor(dev({ vendorOrModel: chromecast })), { name: 'Chromecast', named: true });
  assert.deepEqual(listNameFor(dev({ vendorOrModel: 'Linux UPnP/1.0 Sonos/70.1 (ZPS12)' })), { name: 'Sonos', named: true });
  assert.deepEqual(listNameFor(dev({ vendorOrModel: 'FreeRTOS/6.0.5, UPnP/1.0, IpBridge/1.17.0' })), { name: 'Hue bridge', named: true });
  for (const raw of ['Linux/3.14 UPnP/1.0', 'Linux UPnP/1.0 miniupnpd/2.1', 'Microsoft-Windows/10.0 UPnP/1.0 UPnP-Device-Host/1.0']) {
    assert.deepEqual(listNameFor(dev({ vendorOrModel: raw })), { name: 'Unknown device', named: false }, raw);
  }
  assert.deepEqual(listNameFor(dev({ vendorOrModel: chromecast, customName: chromecast })), { name: chromecast, named: true });
});
