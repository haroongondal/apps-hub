// Wave 16 fuzz: "Import my devices" over mutated HomeNet export files. Never a throw, names cleaned like scan names, and an import
// only fills empty names and tags and only ever turns trusted on.
import test from 'node:test';
import assert from 'node:assert/strict';

import { cases, hasUnsafeText, mutateJson, mutateText } from '../../../app-link-contract/src/__tests__/fuzz.ts';
import { buildDeviceBackup, importSummary, parseDeviceBackup, planImport, saltedNetworkId, serializeDeviceBackup } from '../device-backup.ts';
import type { StoredDevice, StoredNetwork } from '../device-repository.ts';

const SALT = '0123456789abcdef';
// HomeNet's own rule for names (device-names.ts): no controls, direction embeddings or isolates, line breaks or lone surrogates;
// joiners and marks stay, real names need them.
const NOT_IN_A_NAME = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u2028\u2029\p{Cs}]/u;
const NETS: StoredNetwork[] = [
  { networkId: 'net_aaaaaaaa', gatewayIp: '192.168.1.1', subnetCidr: '192.168.1.0/24', customName: 'Home', lastScannedAt: 5 },
  { networkId: 'net_bbbbbbbb', gatewayIp: '10.0.0.1', subnetCidr: '10.0.0.0/24', customName: null, lastScannedAt: 6 },
];

function dev(id: number, over: Partial<StoredDevice>): StoredDevice {
  return {
    id,
    networkId: 'net_aaaaaaaa',
    identityKey: `ip:192.168.1.${id}`,
    lastIp: `192.168.1.${id}`,
    hostname: null,
    customName: null,
    vendorOrModel: null,
    openPortsCsv: '',
    mdnsServicesCsv: '',
    isTrusted: false,
    firstSeenAt: 10,
    lastSeenAt: 20,
    mdnsName: null,
    friendlyName: null,
    model: null,
    netbiosName: null,
    person: null,
    mac: `aa:bb:cc:dd:ee:${String(id).padStart(2, '0')}`,
    ...over,
  };
}

const PHONE: Record<string, StoredDevice[]> = {
  net_aaaaaaaa: [dev(1, { customName: 'Ali laptop', person: 'Ali' }), dev(2, { friendlyName: 'Living room TV', isTrusted: true }), dev(3, {}), dev(4, { mac: null })],
  net_bbbbbbbb: [dev(5, { networkId: 'net_bbbbbbbb', person: 'سارہ' })],
};
const FILE_DEVICES: Record<string, StoredDevice[]> = {
  net_aaaaaaaa: [dev(1, { customName: 'Old name', person: 'Ali' }), dev(2, { customName: 'TV 😀', isTrusted: false }), dev(3, { customName: 'Printer', person: 'Mum', isTrusted: true })],
  net_bbbbbbbb: [dev(5, { networkId: 'net_bbbbbbbb', customName: 'Phone', isTrusted: true })],
};
const GOOD = serializeDeviceBackup(buildDeviceBackup(NETS, FILE_DEVICES, 1796000000000, SALT));

test('parseDeviceBackup never throws; a read file holds only clean names, real MACs and file network ids', () => {
  let read = 0;
  cases(16_201, 3000, (r) => {
    const text = r.chance(0.5) ? JSON.stringify(mutateJson(r, mutateJson(r, JSON.parse(GOOD)))) : mutateText(r, GOOD, '{"format":"homenet-devices","version":1}');
    const got = parseDeviceBackup(text);
    if (!got.ok) {
      assert.ok(got.message.length > 0 && !hasUnsafeText(got.message));
      return;
    }
    read++;
    const b = got.backup;
    assert.ok(b.networks.length <= 200 && b.devices.length <= 5000);
    for (const n of b.networks) {
      assert.match(n.id, /^sn_[0-9a-f]{8}$/);
      if (n.label !== null) assert.ok(n.label.length > 0 && !NOT_IN_A_NAME.test(n.label), JSON.stringify(n.label));
    }
    for (const d of b.devices) {
      assert.match(d.networkId, /^sn_[0-9a-f]{8}$/);
      assert.ok(d.mac === null || /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(d.mac));
      assert.equal(typeof d.trusted, 'boolean');
      for (const name of [d.ownerName, d.person, d.lastKnownName]) {
        if (name === null) continue;
        assert.ok(name.length > 0 && Array.from(name).length <= 200 && !NOT_IN_A_NAME.test(name), `an imported name keeps ${JSON.stringify(name.slice(0, 60))}`);
      }
    }
    const plan = planImport(b, PHONE);
    assert.ok(importSummary(plan).length > 0);
    for (const u of plan.updates) {
      const before = Object.values(PHONE).flat().find((d) => d.id === u.id)!;
      assert.ok(before, 'an update is for a device on this phone');
      assert.deepEqual({ ...u, customName: null, person: null, isTrusted: false }, { ...before, customName: null, person: null, isTrusted: false });
      if (before.customName) assert.equal(u.customName, before.customName);
      if (before.person) assert.equal(u.person, before.person);
      if (before.isTrusted) assert.equal(u.isTrusted, true);
    }
  });
  assert.ok(read > 500, `only ${read} files were read: the fuzz must also reach the good path`);
});

test('a file over the size limit or of another format is refused before anything is read', () => {
  cases(16_202, 300, (r) => {
    const salt = saltedNetworkId(SALT, 'x').slice(3);
    const text = r.pick(['', 'null', '[]', '"homenet-devices"', `{"format":"homenet-devices","version":2,"salt":"${SALT}"}`, `{"format":"homenet-devices","version":1,"salt":"${salt}"}`, ' '.repeat(2_000_001)]);
    assert.equal(parseDeviceBackup(text).ok, false);
  });
});
