import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { READ_DEADLINE_MS, UNTRUSTED_WIFI_LINE, shieldReader } from '../wifiTrust.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (rel: string) => fs.readFileSync(path.join(here, '..', rel), 'utf8');
const MODULE = path.join(here, '../../modules/deputy-agent');
const kotlin = (rel: string) => fs.readFileSync(path.join(MODULE, 'android/src/main/java/expo/modules/deputyagent', rel), 'utf8');

test('the line shows only for a real true; anything else is no line', async () => {
  assert.equal(await shieldReader(async () => true)(), true);
  for (const v of [false, 1, 'true', null, undefined]) assert.equal(await shieldReader(async () => v)(), false, String(v));
  assert.equal(await shieldReader(null)(), false);
  assert.equal(await shieldReader(() => Promise.reject(new Error('refused')))(), false);
  assert.equal(
    await shieldReader(() => {
      throw new Error('no native function');
    })(),
    false,
  );
});

test('a read that does not answer in time is no line', async () => {
  assert.equal(await shieldReader(() => new Promise(() => {}), 50)(), false);
  assert.ok(READ_DEADLINE_MS > 2_000);
  assert.equal(UNTRUSTED_WIFI_LINE, "This Wi-Fi isn't trusted");
});

test('the line is on the OK card of a payment, below Approve and Deny, and never in an answer', () => {
  const panel = src('RunPanel.tsx');
  const card = panel.slice(panel.indexOf('function GateCard'));
  const deny = card.indexOf('<Button label="Deny"');
  const line = card.indexOf('{gate.payment === true && <UntrustedWifiLine />}');
  assert.ok(deny > 0 && line > deny, 'the line comes after both buttons');
  assert.equal(panel.split('<UntrustedWifiLine').length - 1, 1);
  const answer = card.slice(card.indexOf('const answer ='), card.indexOf("if (gate.kind === 'question')"));
  assert.doesNotMatch(answer, /[Ww]ifi|[Ss]hield|payment/);
  assert.doesNotMatch(src('UntrustedWifiLine.tsx'), /resolveGate|startRun|onPress/);
});

test('native: the shield is read only after AppLinkTarget trusts TunnelWall, and only the screen sees the answer', () => {
  const glue = kotlin('android/ShieldWifi.kt');
  const trust = glue.indexOf('AppLinkTarget.trustedProvider(context, ShieldRead.AUTHORITY, SiblingPackages.TUNNELWALL)');
  assert.ok(trust > 0 && trust < glue.indexOf('contentResolver.query('));
  assert.match(kotlin('DeputyAgentModule.kt'), /AsyncFunction\("untrustedWifi"\) \{ -> ShieldWifi\.untrusted\(context\) \}/);
  // Nothing in the agent's loop, prompt, policy or gate knows about the shield or the payment flag.
  for (const f of ['core/AgentLoop.kt', 'core/Prompt.kt', 'core/Policy.kt', 'core/Gate.kt', 'core/Guard.kt', 'core/Tools.kt', 'core/ObservationBuilder.kt']) {
    assert.doesNotMatch(kotlin(f), /ShieldRead|ShieldWifi|PaymentGate|untrustedWifi|untrusted_now/, f);
  }
  const runtime = kotlin('android/AgentRuntime.kt');
  assert.equal(runtime.split('PaymentGate.isPayment(').length - 1, 1, 'used once, in the gate map for the screen');
  assert.doesNotMatch(runtime, /ShieldWifi|ShieldRead/);
});

test('the manifest lets AppLinkTarget see TunnelWall', () => {
  const xml = fs.readFileSync(path.join(MODULE, 'android/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(xml, /<package android:name="com\.opentunnel\.open_tunnel_vpn" \/>/);
});
