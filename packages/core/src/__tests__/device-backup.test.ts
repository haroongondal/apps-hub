import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKUP_MAX_BYTES,
  backupFileName,
  buildDeviceBackup,
  importSummary,
  newBackupSalt,
  normalizeMac,
  saltedNetworkId,
  parseDeviceBackup,
  planImport,
  serializeDeviceBackup,
} from '../device-backup.ts';
import type { StoredDevice, StoredNetwork } from '../device-repository.ts';

const SALT = '0123456789abcdef';
const sn = (id: string): string => saltedNetworkId(SALT, id);
const net = (networkId: string, customName: string | null): StoredNetwork => ({
  networkId,
  gatewayIp: '192.168.1.1',
  subnetCidr: '192.168.1.0/24',
  customName,
  lastScannedAt: 5,
});

function dev(over: Partial<StoredDevice>): StoredDevice {
  return {
    id: 1,
    networkId: 'net_aaaaaaaa',
    identityKey: 'ip:192.168.1.20',
    lastIp: '192.168.1.20',
    hostname: null,
    customName: null,
    vendorOrModel: 'secret-server-header',
    openPortsCsv: '445',
    mdnsServicesCsv: '_airplay._tcp',
    isTrusted: false,
    firstSeenAt: 10,
    lastSeenAt: 20,
    mdnsName: null,
    friendlyName: null,
    model: null,
    netbiosName: null,
    person: null,
    mac: null,
    ...over,
  };
}

test('normalizeMac accepts common spellings and refuses the rest', () => {
  assert.equal(normalizeMac('AA-BB-CC-DD-EE-FF'), 'aa:bb:cc:dd:ee:ff');
  assert.equal(normalizeMac('aabb.ccdd.eeff'), 'aa:bb:cc:dd:ee:ff');
  assert.equal(normalizeMac('aa:bb:cc'), null);
  assert.equal(normalizeMac(null), null);
  assert.equal(normalizeMac(5), null);
});

test('export carries only names, tags, trusted flags, MACs and times, never addresses or scan detail', () => {
  const text = serializeDeviceBackup(
    buildDeviceBackup(
      [net('net_aaaaaaaa', 'Home'), net('net_bbbbbbbb', null)],
      {
        net_aaaaaaaa: [
          dev({ mac: 'AA:BB:CC:DD:EE:FF', customName: 'Dad TV', person: 'Dad', isTrusted: true, friendlyName: 'Living room', hostname: 'tv.lan' }),
          dev({ id: 2, identityKey: 'ip:192.168.1.21', lastIp: '192.168.1.21' }),
        ],
        net_zzzzzzzz: [dev({ id: 3, mac: 'aa:aa:aa:aa:aa:aa' })],
      },
      1000,
      SALT,
    ),
  );
  const parsed = JSON.parse(text);
  assert.equal(parsed.format, 'homenet-devices');
  assert.equal(parsed.version, 1);
  assert.deepEqual(parsed.networks, [{ id: sn('net_aaaaaaaa'), label: 'Home' }, { id: sn('net_bbbbbbbb'), label: null }]);
  assert.equal(parsed.devices.length, 1);
  assert.deepEqual(parsed.devices[0], {
    networkId: sn('net_aaaaaaaa'),
    mac: 'aa:bb:cc:dd:ee:ff',
    lastKnownName: 'Living room',
    ownerName: 'Dad TV',
    person: 'Dad',
    trusted: true,
    firstSeenAt: 10,
    lastSeenAt: 20,
  });
  assert.ok(!text.includes('net_aaaaaaaa'));
  for (const leak of ['192.168', 'gateway', 'secret-server-header', '445', 'airplay', 'password', 'routerId', 'udn']) {
    assert.ok(!text.toLowerCase().includes(leak.toLowerCase()), leak);
  }
});

test('a file round-trips through parse', () => {
  const backup = buildDeviceBackup([net('net_aaaaaaaa', 'Home')], { net_aaaaaaaa: [dev({ mac: 'aa:bb:cc:dd:ee:ff', customName: 'TV' })] }, 7, SALT);
  const back = parseDeviceBackup(serializeDeviceBackup(backup));
  assert.deepEqual(back, { ok: true, backup });
});

test('parse refuses other files, newer versions and oversize input, and never throws', () => {
  assert.equal(parseDeviceBackup('not json').ok, false);
  assert.equal(parseDeviceBackup('[]').ok, false);
  assert.equal(parseDeviceBackup('{"format":"other","version":1}').ok, false);
  assert.equal(parseDeviceBackup('{"format":"homenet-devices"}').ok, false);
  const newer = parseDeviceBackup('{"format":"homenet-devices","version":2}');
  assert.equal(newer.ok, false);
  assert.match(newer.ok ? '' : newer.message, /newer HomeNet/);
  assert.equal(parseDeviceBackup(' '.repeat(BACKUP_MAX_BYTES + 1)).ok, false);
});

test('parse drops bad rows and keeps good ones', () => {
  const r = parseDeviceBackup(
    JSON.stringify({
      format: 'homenet-devices',
      version: 1,
      salt: SALT,
      networks: [{ id: sn('net_aaaaaaaa'), label: ' Home ' }, { id: 'bad' }, 5],
      devices: [
        { networkId: sn('net_aaaaaaaa'), mac: 'AA:BB:CC:DD:EE:FF', ownerName: ' TV ', trusted: 'yes', person: 7 },
        { networkId: 'nope', mac: 'aa:bb:cc:dd:ee:ff' },
        null,
      ],
    }),
  );
  assert.ok(r.ok);
  assert.deepEqual(r.backup.networks, [{ id: sn('net_aaaaaaaa'), label: 'Home' }]);
  assert.equal(r.backup.devices.length, 1);
  assert.equal(r.backup.devices[0].ownerName, 'TV');
  assert.equal(r.backup.devices[0].trusted, false);
  assert.equal(r.backup.devices[0].person, null);
});

test('imported names and tags lose control and direction characters and lone surrogates, like names a scan finds', () => {
  const r = parseDeviceBackup(
    JSON.stringify({
      format: 'homenet-devices',
      version: 1,
      salt: SALT,
      networks: [{ id: sn('net_aaaaaaaa'), label: 'Home\u0000\u202E' }],
      devices: [{ networkId: sn('net_aaaaaaaa'), mac: 'aa:bb:cc:dd:ee:ff', ownerName: 'TV\u0007\nroom\uD800', person: '\u2066Ali\u2069 \u200D', lastKnownName: '\u0000' }],
    }),
  );
  assert.ok(r.ok);
  assert.equal(r.backup.networks[0].label, 'Home');
  assert.equal(r.backup.devices[0].ownerName, 'TV room');
  assert.equal(r.backup.devices[0].person, 'Ali \u200D');
  assert.equal(r.backup.devices[0].lastKnownName, null);
});

const file = (devices: object[]) => {
  const r = parseDeviceBackup(JSON.stringify({ format: 'homenet-devices', version: 1, salt: SALT, networks: [], devices }));
  assert.ok(r.ok);
  return r.backup;
};

test('import applies to the same MAC on the same network id and nothing else', () => {
  const local = {
    net_aaaaaaaa: [
      dev({ id: 1, mac: 'aa:bb:cc:dd:ee:ff' }),
      dev({ id: 2, mac: '11:22:33:44:55:66' }),
      dev({ id: 3, mac: null }),
    ],
    net_bbbbbbbb: [dev({ id: 4, networkId: 'net_bbbbbbbb', mac: 'aa:bb:cc:dd:ee:ff' })],
  };
  const plan = planImport(
    file([
      { networkId: sn('net_aaaaaaaa'), mac: 'aa:bb:cc:dd:ee:ff', ownerName: 'Dad TV', person: 'Dad', trusted: true },
      { networkId: sn('net_aaaaaaaa'), mac: '99:99:99:99:99:99', ownerName: 'Gone' },
      { networkId: sn('net_aaaaaaaa'), mac: null, ownerName: 'No MAC' },
      { networkId: sn('net_aaaaaaaa'), mac: '11:22:33:44:55:66' },
    ]),
    local,
  );
  assert.equal(plan.inFile, 3);
  assert.equal(plan.matched, 1);
  assert.equal(plan.changed, 1);
  assert.equal(plan.updates.length, 1);
  assert.deepEqual(plan.updates[0], { ...local.net_aaaaaaaa[0], customName: 'Dad TV', person: 'Dad', isTrusted: true });
});

test('import never overwrites a name or tag set on this phone and never un-trusts', () => {
  const local = { net_aaaaaaaa: [dev({ id: 1, mac: 'aa:bb:cc:dd:ee:ff', customName: 'Mine', person: 'Sam', isTrusted: true })] };
  const plan = planImport(file([{ networkId: sn('net_aaaaaaaa'), mac: 'aa:bb:cc:dd:ee:ff', ownerName: 'Theirs', person: 'Dad', trusted: false }]), local);
  assert.equal(plan.matched, 1);
  assert.equal(plan.changed, 0);
  assert.deepEqual(plan.updates, []);
});

test('import summary uses plain counts', () => {
  assert.match(importSummary({ updates: [], inFile: 0, matched: 0, changed: 0 }), /no names/);
  assert.match(importSummary({ updates: [], inFile: 4, matched: 0, changed: 0 }), /Scan your Wi-Fi first/);
  assert.match(importSummary({ updates: [], inFile: 4, matched: 3, changed: 0 }), /nothing new/);
  assert.match(importSummary({ updates: [], inFile: 4, matched: 3, changed: 2 }), /2 of 4 devices will get/);
});

test('the file name carries the date', () => {
  assert.equal(backupFileName(Date.UTC(2026, 11, 2)), 'homenet-devices-2026-12-02.json');
});

test('file results fail closed', async () => {
  const { parseFileResult } = await import('../device-backup.ts');
  assert.deepEqual(parseFileResult({ supported: false }), { outcome: 'not_supported', text: null });
  assert.deepEqual(parseFileResult(null), { outcome: 'not_supported', text: null });
  assert.deepEqual(parseFileResult({ supported: true, outcome: 'picked', text: 'x' }), { outcome: 'picked', text: 'x' });
  assert.deepEqual(parseFileResult({ supported: true, outcome: 'picked' }), { outcome: 'failed', text: null });
  assert.deepEqual(parseFileResult({ supported: true, outcome: 'saved' }), { outcome: 'saved', text: null });
  assert.deepEqual(parseFileResult({ supported: true, outcome: 'boom' }), { outcome: 'failed', text: null });
});

test('the network id in the file depends on the file salt, and a new salt each time', () => {
  assert.notEqual(saltedNetworkId('0123456789abcdef', 'net_aaaaaaaa'), saltedNetworkId('fedcba9876543210', 'net_aaaaaaaa'));
  assert.match(newBackupSalt(), /^[0-9a-f]{16}$/);
  assert.notEqual(newBackupSalt(), newBackupSalt());
  assert.equal(parseDeviceBackup('{"format":"homenet-devices","version":1,"networks":[],"devices":[]}').ok, false);
});

test('a file from another phone with other salt still merges by recomputing ids', () => {
  const other = 'fedcba9876543210';
  const r = parseDeviceBackup(
    JSON.stringify({
      format: 'homenet-devices',
      version: 1,
      salt: other,
      networks: [],
      devices: [{ networkId: saltedNetworkId(other, 'net_aaaaaaaa'), mac: 'aa:bb:cc:dd:ee:ff', ownerName: 'TV' }],
    }),
  );
  assert.ok(r.ok);
  assert.equal(planImport(r.backup, { net_aaaaaaaa: [dev({ mac: 'aa:bb:cc:dd:ee:ff' })] }).changed, 1);
});

test('a hostname that is an address, or hides one, never goes in the file as the last known name', () => {
  const backup = buildDeviceBackup(
    [net('net_aaaaaaaa', null)],
    {
      net_aaaaaaaa: [
        dev({ id: 1, mac: 'aa:bb:cc:dd:ee:01', hostname: '192.168.1.20' }),
        dev({ id: 2, mac: 'aa:bb:cc:dd:ee:02', hostname: '192-168-1-21.lan' }),
        dev({ id: 3, mac: 'aa:bb:cc:dd:ee:03', hostname: 'ip-10_0_0_5.home' }),
        dev({ id: 4, mac: 'aa:bb:cc:dd:ee:04', hostname: '192-168-1-22.lan', model: 'Roku Ultra' }),
        dev({ id: 5, mac: 'aa:bb:cc:dd:ee:05', hostname: 'Galaxy-A54.lan' }),
      ],
    },
    1,
    SALT,
  );
  assert.deepEqual(
    backup.devices.map((d) => d.lastKnownName),
    [null, null, null, 'Roku Ultra', 'Galaxy-A54.lan'],
  );
  const text = serializeDeviceBackup(backup);
  for (const leak of ['192.168', '192-168', '10_0_0']) assert.ok(!text.includes(leak), leak);
});

test('a long name is cut on a whole character, never half an emoji', () => {
  const name = `${'a'.repeat(199)}\u{1F600}tail`;
  const backup = buildDeviceBackup(
    [net('net_aaaaaaaa', name)],
    { net_aaaaaaaa: [dev({ mac: 'aa:bb:cc:dd:ee:ff', customName: name, person: name, friendlyName: name })] },
    1,
    SALT,
  );
  const whole = (v: string | null): boolean => v !== null && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(v);
  const d = backup.devices[0];
  for (const v of [d.ownerName, d.person, d.lastKnownName, backup.networks[0].label]) {
    assert.ok(whole(v), JSON.stringify(v?.slice(-3)));
    assert.equal(Array.from(v!).length, 200);
  }
  const back = parseDeviceBackup(JSON.stringify({ ...backup, devices: [{ ...d, ownerName: name }] }));
  assert.ok(back.ok && whole(back.backup.devices[0].ownerName));
});
