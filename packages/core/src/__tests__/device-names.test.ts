/**
 * Device name rules (node --test): sanitising, display order and the merge
 * that never touches a device's identity.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyDeviceNames,
  cleanMdnsInstanceName,
  displayNameFor,
  isPrivateIpv4,
  sanitizeName,
} from '../device-names.ts';
import type { StoredDevice } from '../device-repository.ts';

function fullDevice(overrides: Partial<StoredDevice> = {}): StoredDevice {
  return {
    id: 7,
    networkId: 'net_a0b0c0d0',
    identityKey: 'ip:192.168.7.5',
    lastIp: '192.168.7.5',
    hostname: 'Galaxy-S24.lan',
    customName: 'My TV',
    vendorOrModel: 'Unknown maker Q1',
    openPortsCsv: '80',
    mdnsServicesCsv: '',
    isTrusted: true,
    firstSeenAt: 1_000,
    lastSeenAt: 2_000,
    mdnsName: 'Living Room TV',
    friendlyName: 'Samsung Q60',
    model: 'QN60Q60',
    netbiosName: 'ALI-LAPTOP',
    person: 'Sara',
    mac: 'AA:BB:CC:DD:EE:FF',
    ...overrides,
  };
}

test('sanitizeName trims, strips control characters and collapses whitespace', () => {
  assert.equal(sanitizeName('  Living\u0000 Room\n TV '), 'Living Room TV');
});

test('sanitizeName caps at 64 characters', () => {
  assert.equal(sanitizeName('x'.repeat(80))?.length, 64);
});

test('sanitizeName returns null for blank or missing input', () => {
  assert.equal(sanitizeName('   '), null);
  assert.equal(sanitizeName(null), null);
  assert.equal(sanitizeName(undefined), null);
});

test('sanitizeName returns null for a name made only of fillers that draw nothing', () => {
  for (const blank of ['\u3164', '\u115f\u1160', '\uffa0 \uffa0', '\u2800\u2800', '\u180e', '\u034f\ufe0f', '\u17b4']) {
    assert.equal(sanitizeName(blank), null, JSON.stringify(blank));
  }
  assert.equal(sanitizeName('Ali\u3164TV'), 'Ali\u3164TV');
  assert.equal(sanitizeName('\u2764\ufe0f'), '\u2764\ufe0f');
});

test('sanitizeName strips bidi overrides but keeps ZWJ, ZWNJ, LRM and RLM', () => {
  assert.equal(sanitizeName('\u202Evt moor gniviL'), 'vt moor gniviL');
  assert.equal(sanitizeName('a\u2066b\u2069c\u202ad\u202ce'), 'abcde');
  assert.equal(sanitizeName('a\u200Db'), 'a\u200Db');
  assert.equal(sanitizeName('a\u200Cb\u200Ec\u200Fd'), 'a\u200Cb\u200Ec\u200Fd');
});

test('sanitizeName returns null when only invisible characters remain', () => {
  assert.equal(sanitizeName('\u200B'), null);
  assert.equal(sanitizeName('\u200D'), null);
  assert.equal(sanitizeName('\u200F'), null);
  assert.equal(sanitizeName(' \u200E '), null);
  assert.equal(sanitizeName('\u00AD\u2060\uFEFF \u200C'), null);
  assert.equal(sanitizeName('\u202E\u200B'), null);
  assert.equal(sanitizeName('a\u200Db'), 'a\u200Db');
});

test('cleanMdnsInstanceName drops a leading MAC-style prefix', () => {
  assert.equal(
    cleanMdnsInstanceName('A1B2C3D4E5F6@Living Room TV'),
    'Living Room TV',
  );
  assert.equal(cleanMdnsInstanceName('HP LaserJet'), 'HP LaserJet');
});

test('cleanMdnsInstanceName decodes DNS-SD escapes', () => {
  assert.equal(cleanMdnsInstanceName('Living\\032Room\\032TV'), 'Living Room TV');
  assert.equal(cleanMdnsInstanceName('A\\.B'), 'A.B');
  // Decoded before the MAC strip, so an escaped "@" still counts as the separator.
  assert.equal(cleanMdnsInstanceName('A1B2C3D4E5F6\\064Den'), 'Den');
  // A lone trailing backslash has nothing to escape: it stays, and nothing throws.
  assert.equal(cleanMdnsInstanceName('Den\\'), 'Den\\');
});

test('isPrivateIpv4 covers the RFC 1918 and link-local ranges only', () => {
  assert.equal(isPrivateIpv4('192.168.1.5'), true);
  assert.equal(isPrivateIpv4('10.0.0.1'), true);
  assert.equal(isPrivateIpv4('172.31.0.1'), true);
  assert.equal(isPrivateIpv4('169.254.3.4'), true);
  assert.equal(isPrivateIpv4('172.15.0.1'), false);
  assert.equal(isPrivateIpv4('172.32.0.1'), false);
  assert.equal(isPrivateIpv4('169.253.0.1'), false);
  assert.equal(isPrivateIpv4('8.8.8.8'), false);
  assert.equal(isPrivateIpv4('tv.local'), false);
});

test('displayNameFor follows custom, mDNS, friendly, NetBIOS, hostname, model, IP', () => {
  const device = fullDevice();
  assert.equal(displayNameFor(device), 'My TV');
  const noCustom = { ...device, customName: null };
  assert.equal(displayNameFor(noCustom), 'Living Room TV');
  const noMdns = { ...noCustom, mdnsName: null };
  assert.equal(displayNameFor(noMdns), 'Samsung Q60');
  const noFriendly = { ...noMdns, friendlyName: null };
  assert.equal(displayNameFor(noFriendly), 'ALI-LAPTOP');
  const noNetbios = { ...noFriendly, netbiosName: null };
  assert.equal(displayNameFor(noNetbios), 'Galaxy-S24');
  const noHostname = { ...noNetbios, hostname: null };
  assert.equal(displayNameFor(noHostname), 'Unknown maker Q1');
  const noModel = { ...noHostname, vendorOrModel: null };
  assert.equal(displayNameFor(noModel), '192.168.7.5');
});

test('displayNameFor ignores an IPv4-literal hostname', () => {
  const device = fullDevice({
    customName: null,
    mdnsName: null,
    friendlyName: null,
    netbiosName: null,
    hostname: '192.168.1.5',
    vendorOrModel: null,
  });
  assert.equal(displayNameFor(device), '192.168.7.5');
  assert.equal(
    displayNameFor({ ...device, vendorOrModel: 'Unknown maker Q1' }),
    'Unknown maker Q1',
  );
});

test('applyDeviceNames keeps identity and user fields and old names where new ones are null', () => {
  const existing = fullDevice({ hostname: null, mdnsName: 'Old mDNS' });
  const merged = applyDeviceNames(existing, {
    hostname: 'a.lan',
    mdnsName: null,
    friendlyName: 'Fresh friendly',
    model: null,
    netbiosName: null,
    mac: '11:22:33:44:55:66',
  });
  assert.equal(merged.identityKey, existing.identityKey);
  assert.equal(merged.id, existing.id);
  assert.equal(merged.customName, 'My TV');
  assert.equal(merged.isTrusted, true);
  assert.equal(merged.person, 'Sara');
  assert.equal(merged.mac, 'AA:BB:CC:DD:EE:FF');
  assert.equal(merged.hostname, 'a.lan');
  assert.equal(merged.mdnsName, 'Old mDNS');
  assert.equal(merged.friendlyName, 'Fresh friendly');
  assert.equal(merged.model, 'QN60Q60');
  assert.equal(merged.netbiosName, 'ALI-LAPTOP');
});

const noNames = {
  hostname: null,
  mdnsName: null,
  friendlyName: null,
  model: null,
  netbiosName: null,
  mac: null,
};

test('applyDeviceNames replaces every name when the hostname changed (IP reuse)', () => {
  const tv = fullDevice({ hostname: 'tv.lan' });
  const merged = applyDeviceNames(tv, { ...noNames, hostname: 'phone.lan' });
  assert.equal(merged.hostname, 'phone.lan');
  assert.equal(merged.mdnsName, null);
  assert.equal(merged.friendlyName, null);
  assert.equal(merged.model, null);
  assert.equal(merged.netbiosName, null);
  assert.equal(merged.identityKey, tv.identityKey);
  assert.equal(merged.id, tv.id);
  assert.equal(merged.customName, 'My TV');
  assert.equal(merged.isTrusted, true);
});

test('applyDeviceNames drops the old machine\'s MAC and person on IP reuse and takes the scanned MAC', () => {
  const tv = fullDevice({ hostname: 'tv.lan' });
  const merged = applyDeviceNames(tv, { ...noNames, hostname: 'phone.lan', mac: '00:1A:2B:3C:4D:5E' });
  assert.equal(merged.mac, '00:1A:2B:3C:4D:5E');
  assert.equal(merged.person, null);
});

test('applyDeviceNames on IP reuse without a scanned MAC leaves no MAC', () => {
  const merged = applyDeviceNames(fullDevice({ hostname: 'tv.lan' }), { ...noNames, hostname: 'phone.lan' });
  assert.equal(merged.mac, null);
  assert.equal(merged.person, null);
});

test('applyDeviceNames keeps a typed MAC over a scanned one, and fills an empty one', () => {
  const tv = fullDevice({ hostname: 'tv.lan' });
  const different = applyDeviceNames(tv, { ...noNames, hostname: 'tv.lan', mac: '00:1A:2B:3C:4D:5E' });
  assert.equal(different.mac, 'AA:BB:CC:DD:EE:FF');
  assert.equal(different.person, 'Sara');
  assert.equal(applyDeviceNames(tv, noNames).mac, 'AA:BB:CC:DD:EE:FF');
  const empty = fullDevice({ mac: null });
  assert.equal(applyDeviceNames(empty, { ...noNames, mac: '00:1A:2B:3C:4D:5E' }).mac, '00:1A:2B:3C:4D:5E');
  assert.equal(applyDeviceNames(empty, noNames).mac, null);
});

test('applyDeviceNames keeps stored names when the hostname is unchanged, ignoring case', () => {
  const tv = fullDevice({ hostname: 'tv.lan' });
  assert.equal(applyDeviceNames(tv, { ...noNames, hostname: 'tv.lan' }).mdnsName, 'Living Room TV');
  assert.equal(applyDeviceNames(tv, { ...noNames, hostname: 'TV.lan' }).mdnsName, 'Living Room TV');
});

test('applyDeviceNames keeps the stored hostname and names when the new hostname is null', () => {
  const tv = fullDevice({ hostname: 'tv.lan' });
  const merged = applyDeviceNames(tv, { ...noNames, friendlyName: 'Fresh friendly' });
  assert.equal(merged.hostname, 'tv.lan');
  assert.equal(merged.mdnsName, 'Living Room TV');
  assert.equal(merged.friendlyName, 'Fresh friendly');
  assert.equal(merged.model, 'QN60Q60');
  assert.equal(merged.netbiosName, 'ALI-LAPTOP');
});
