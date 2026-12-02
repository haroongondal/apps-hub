/** Kill switch and network contract: the adapter against a stand-in; Kotlin and Swift checked as source text. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  OPEN_TUNNEL_ERROR_CODES,
  OpenTunnelError,
  bindProtection,
  createProtectionBinding,
  normalizeKillSwitchStatus,
  normalizeNetworkInfo,
  type ProtectionNativeApi,
} from '../index.ts';

const NATIVE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const kotlinModule = readFileSync(
  join(NATIVE_ROOT, 'android/src/main/java/expo/modules/opentunnelnative/OpenTunnelNativeModule.kt'),
  'utf8',
);
const swiftModule = readFileSync(join(NATIVE_ROOT, 'ios/OpenTunnelNativeModule.swift'), 'utf8');

const PROTECTION_FUNCTIONS = ['getKillSwitchStatus', 'startNetworkWatch', 'stopNetworkWatch', 'publishShield', 'readHomeNow', 'isNetworkMetered'];
const PROTECTION_EVENTS = ['onKillSwitchChanged', 'onNetworkChanged'];

test('both platforms declare every protection function and event', () => {
  for (const name of PROTECTION_FUNCTIONS) {
    assert.match(kotlinModule, new RegExp(`AsyncFunction\\("${name}"\\)`), `Kotlin is missing ${name}`);
    assert.match(swiftModule, new RegExp(`AsyncFunction\\("${name}"\\)`), `Swift is missing ${name}`);
  }
  for (const event of PROTECTION_EVENTS) {
    assert.match(kotlinModule, new RegExp(`"${event}"`), `Kotlin is missing ${event}`);
    assert.match(swiftModule, new RegExp(`Events\\([^)]*"${event}"`), `Swift is missing ${event}`);
  }
});

test('the kill switch payload keys match on both platforms', () => {
  for (const key of ['blocking', 'alwaysOn', 'lockdown']) {
    assert.match(kotlinModule, new RegExp(`"${key}" to`), `Kotlin is missing ${key}`);
    assert.match(swiftModule, new RegExp(`"${key}":`), `Swift is missing ${key}`);
  }
});

test('a malformed kill switch status reads as not blocking and unknown', () => {
  assert.deepEqual(normalizeKillSwitchStatus(null), { blocking: false, alwaysOn: null, lockdown: null });
  assert.deepEqual(normalizeKillSwitchStatus({ blocking: 'yes', alwaysOn: 1, lockdown: 'true' }), {
    blocking: false,
    alwaysOn: null,
    lockdown: null,
  });
  assert.deepEqual(normalizeKillSwitchStatus({ blocking: true, alwaysOn: true, lockdown: false }), {
    blocking: true,
    alwaysOn: true,
    lockdown: false,
  });
});

test('the adapter normalizes reads and events and removes its subscription', async () => {
  let listener: ((payload: unknown) => void) | null = null;
  let removed = 0;
  const native: ProtectionNativeApi = {
    getKillSwitchStatus: async () => ({ blocking: true, alwaysOn: null, lockdown: null }),
    startNetworkWatch: async () => null,
    stopNetworkWatch: async () => null,
    publishShield: async () => null,
    readHomeNow: async () => null,
    addListener: (_event, next) => {
      listener = next;
      return { remove: () => void (removed += 1) };
    },
  };
  const protection = bindProtection(native);
  assert.deepEqual(await protection.getKillSwitchStatus(), { blocking: true, alwaysOn: null, lockdown: null });
  const seen: boolean[] = [];
  const handle = protection.addOnKillSwitchChanged((blocking) => seen.push(blocking));
  listener!({ blocking: true });
  listener!({ blocking: 'no' });
  handle.remove();
  assert.deepEqual(seen, [true, false]);
  assert.equal(removed, 1);
});

test('off a device the binding reports no block, never a protected state', async () => {
  const protection = createProtectionBinding({ platform: 'unavailable' });
  assert.deepEqual(await protection.getKillSwitchStatus(), { blocking: false, alwaysOn: null, lockdown: null });
});

test('the network payload keys match on Android, and iOS rejects the watch with the typed code', () => {
  for (const key of ['connected', 'wifi', 'ssid', 'bssid', 'connection', 'metered']) {
    assert.match(kotlinModule, new RegExp(`"${key}" to`), `Kotlin is missing ${key}`);
  }
  const start = swiftModule.slice(swiftModule.indexOf('AsyncFunction("startNetworkWatch")'));
  assert.match(start.slice(0, start.indexOf('}')), /promise\.reject\(ErrorCode\.notSupported,/);
  assert.match(swiftModule, /static let notSupported = "ERR_NOT_SUPPORTED"/);
});

test('a malformed or withheld network can never look like a known Wi-Fi', () => {
  const offline = { connected: false, wifi: false, ssid: null, bssid: null, connection: null, metered: false };
  assert.deepEqual(normalizeNetworkInfo(undefined), offline);
  assert.deepEqual(normalizeNetworkInfo({ connected: 'yes', wifi: true, ssid: 'Home', bssid: 'aa:bb:cc:dd:ee:ff' }), offline);
  assert.deepEqual(normalizeNetworkInfo({ connected: true, wifi: true, ssid: '', bssid: 7 }), {
    connected: true,
    wifi: true,
    ssid: null,
    bssid: null,
    connection: null,
    metered: false,
  });
  assert.deepEqual(normalizeNetworkInfo({ connected: true, wifi: false, ssid: 'Home', bssid: 'aa:bb:cc:dd:ee:ff' }), {
    connected: true,
    wifi: false,
    ssid: null,
    bssid: null,
    connection: null,
    metered: false,
  });
  assert.deepEqual(normalizeNetworkInfo({ connected: true, wifi: true, ssid: null, bssid: null, connection: '432902426637' }), {
    connected: true,
    wifi: true,
    ssid: null,
    bssid: null,
    connection: '432902426637',
    metered: false,
  });
});

test('off a device the network watch rejects typed instead of pretending to watch', async () => {
  await assert.rejects(createProtectionBinding({ platform: 'unavailable' }).startNetworkWatch(), (error: unknown) => {
    assert.ok(error instanceof OpenTunnelError);
    assert.equal(error.code, OPEN_TUNNEL_ERROR_CODES.NOT_SUPPORTED);
    return true;
  });
});

test('publishShield takes the same two flags in the same order on both platforms, and iOS rejects it typed', () => {
  assert.match(kotlinModule, /AsyncFunction\("publishShield"\) \{ on: Boolean, untrustedNow: Boolean, promise: Promise ->/);
  assert.match(swiftModule, /AsyncFunction\("publishShield"\) \{ \(on: Bool, untrustedNow: Bool, promise: Promise\) in/);
  const fn = swiftModule.slice(swiftModule.indexOf('AsyncFunction("publishShield")'));
  assert.match(fn.slice(0, fn.indexOf('}')), /promise\.reject\(ErrorCode\.notSupported,/);
  assert.match(kotlinModule, /private const val ERR_LINK_FAILED = "ERR_LINK_FAILED"/);
  assert.equal(OPEN_TUNNEL_ERROR_CODES.LINK_FAILED, 'ERR_LINK_FAILED');
});

test('the adapter never publishes an untrusted network while Shields is off', async () => {
  const sent: Array<[boolean, boolean]> = [];
  const native: ProtectionNativeApi = {
    getKillSwitchStatus: async () => null,
    startNetworkWatch: async () => null,
    stopNetworkWatch: async () => null,
    publishShield: async (on, untrustedNow) => {
      sent.push([on, untrustedNow]);
      return null;
    },
    readHomeNow: async () => null,
    addListener: () => ({ remove: () => undefined }),
  };
  const protection = bindProtection(native);
  await protection.publishShield(false, true);
  await protection.publishShield(true, true);
  await protection.publishShield(true, false);
  assert.deepEqual(sent, [[false, false], [true, true], [true, false]]);
});

test('off a device Shields rejects typed instead of pretending to share', async () => {
  await assert.rejects(createProtectionBinding({ platform: 'unavailable' }).publishShield(true, true), (error: unknown) => {
    assert.ok(error instanceof OpenTunnelError);
    assert.equal(error.code, OPEN_TUNNEL_ERROR_CODES.NOT_SUPPORTED);
    return true;
  });
});

test("readHomeNow passes HomeNet's row through the strict parser and never rejects", async () => {
  let answer: unknown = { on_home: 1, since: 5, checked_at: 9, gateway: '192.168.1.1' };
  const native: ProtectionNativeApi = {
    getKillSwitchStatus: async () => null,
    startNetworkWatch: async () => null,
    stopNetworkWatch: async () => null,
    publishShield: async () => null,
    readHomeNow: async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    },
    addListener: () => ({ remove: () => undefined }),
  };
  const protection = bindProtection(native);
  assert.deepEqual(await protection.readHomeNow(), { onHome: true, since: 5, checkedAt: 9 });
  answer = { on_home: '1', since: 5, checked_at: 9 };
  assert.equal(await protection.readHomeNow(), null);
  answer = null;
  assert.equal(await protection.readHomeNow(), null);
  answer = new Error('provider died');
  assert.equal(await protection.readHomeNow(), null);
  assert.equal(await createProtectionBinding({ platform: 'unavailable' }).readHomeNow(), null);
});

test('iOS answers no HomeNet reading (HomeNet shares on Android only)', () => {
  const fn = swiftModule.slice(swiftModule.indexOf('AsyncFunction("readHomeNow")'));
  assert.match(fn.slice(0, fn.indexOf('}')), /promise\.resolve\(nil\)/);
});

test('the metered flag is true only when the native side says exactly true, and a failed read is unknown', async () => {
  assert.equal(normalizeNetworkInfo({ connected: true, wifi: false, metered: true }).metered, true);
  assert.equal(normalizeNetworkInfo({ connected: true, wifi: false, metered: 'yes' }).metered, false);
  assert.equal(normalizeNetworkInfo({ connected: true, wifi: true }).metered, false);
  let answer: unknown = true;
  const native: ProtectionNativeApi = {
    getKillSwitchStatus: async () => null,
    startNetworkWatch: async () => null,
    stopNetworkWatch: async () => null,
    publishShield: async () => null,
    readHomeNow: async () => null,
    isNetworkMetered: async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    },
    addListener: () => ({ remove: () => undefined }),
  };
  const protection = bindProtection(native);
  assert.equal(await protection.isNetworkMetered(), true);
  answer = false;
  assert.equal(await protection.isNetworkMetered(), false);
  answer = 'maybe';
  assert.equal(await protection.isNetworkMetered(), null);
  answer = new Error('no service');
  assert.equal(await protection.isNetworkMetered(), null);
  assert.equal(await createProtectionBinding({ platform: 'unavailable' }).isNetworkMetered(), null);
});

test('iOS cannot tell and answers unknown', () => {
  const fn = swiftModule.slice(swiftModule.indexOf('AsyncFunction("isNetworkMetered")'));
  assert.match(fn.slice(0, fn.indexOf('}')), /promise\.resolve\(nil\)/);
});
