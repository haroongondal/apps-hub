import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';

import { READ_DEADLINE_MS, UNTRUSTED_WIFI_LINE, shieldReader } from '../wifiTrust.ts';

const src = (name: string) => fs.readFileSync(join(import.meta.dirname, '..', name), 'utf8');

test('the line shows only for a real true', async () => {
  assert.equal(await shieldReader(async () => true)(), true);
  for (const v of [false, 1, 'true', null, undefined, {}]) assert.equal(await shieldReader(async () => v)(), false, String(v));
});

test('no module, a throw or a rejection is no line', async () => {
  assert.equal(await shieldReader(null)(), false);
  assert.equal(
    await shieldReader(() => {
      throw new Error('boom');
    })(),
    false,
  );
  assert.equal(await shieldReader(() => Promise.reject(new Error('refused')))(), false);
});

test('a read that does not answer in time is no line', async () => {
  const started = Date.now();
  assert.equal(await shieldReader(() => new Promise(() => {}), 50)(), false);
  assert.ok(Date.now() - started < 1_000);
  assert.ok(READ_DEADLINE_MS > 2_000, 'the native side gives up at 2 s first');
});

test('rows that mount together share one read, and a later mount reads again', async () => {
  let calls = 0;
  const read = shieldReader(async () => {
    calls += 1;
    return true;
  });
  const [a, b, c] = await Promise.all([read(), read(), read()]);
  assert.deepEqual([a, b, c, calls], [true, true, true, 1]);
  await read();
  assert.equal(calls, 2);
});

test('the copy is plain', () => {
  assert.equal(UNTRUSTED_WIFI_LINE, "This Wi-Fi isn't trusted");
});

test('the line sits below Pay with Deputy, only for a waiting bill, and Pay never waits for it', () => {
  const screen = src('SuggestionsScreen.tsx');
  const pay = screen.indexOf('<Button label="Pay with Deputy"');
  const line = screen.indexOf("{waiting && row.kind === 'bill' && <UntrustedWifiLine />}");
  assert.ok(pay > 0 && line > pay, 'the line comes after the button');
  assert.equal(screen.split('<UntrustedWifiLine').length - 1, 1);
  const payFn = screen.slice(screen.indexOf('const pay = (id: number) =>'), screen.indexOf('// Done and Not yet'));
  assert.doesNotMatch(payFn, /[Ww]ifi|[Ss]hield/);
  const component = src('UntrustedWifiLine.tsx');
  assert.match(component, /requireOptionalNativeModule<.*>\('InflowWifi'\)/);
  assert.doesNotMatch(component, /onPress|disabled|proposeToDeputy/);
});
