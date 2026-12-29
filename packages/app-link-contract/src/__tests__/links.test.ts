import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  ASK_NEXUS, ASK_NEXUS_RESULTS, ADD_FACE, ADD_FACE_RESULTS, ADD_MEDICINE, ADD_MEDICINE_RESULTS, ADD_TODO, ADD_TODO_RESULTS, ADD_TODOS, ADD_TODOS_RESULTS, CHANGED_PING, LINK_PERMISSION, LINK_RECEIPT, LINK_RECEIPT_RESULTS, NEXUS_ITEM_ID, OPEN_JARVIS, PROPOSE_TASK, PROPOSE_TASK_RESULTS,
  auditManifest, validateExtras, validateResult,
} from '../index.ts';
import type { Action, ExtraSpec } from '../index.ts';

// Same shape as extras-cases.json, so Deputy's and Inflow's Kotlin tests can run these files through AppLinkGuard.validateExtras.
interface Case { name: string; spec: Record<string, ExtraSpec>; raw: Record<string, unknown>; ok: boolean; reason?: string }
const read = (name: string): Case[] => JSON.parse(fs.readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), 'utf8'));
const expand = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(expand)
    : typeof v === 'object' && v !== null && 'repeat' in v ? (v as { repeat: string }).repeat.repeat((v as unknown as { n: number }).n)
      : v;

test('action names', () => {
  assert.equal(PROPOSE_TASK.name, 'com.haroon.deputy.action.PROPOSE_TASK');
  assert.equal(ADD_TODO.name, 'com.haroon.inflow.action.ADD_TODO');
  assert.equal(PROPOSE_TASK.screen, true);
  assert.equal(ADD_TODO.screen, true);
  assert.equal(ADD_TODOS.name, 'com.haroon.inflow.action.ADD_TODOS');
  assert.equal(ADD_TODOS.screen, true);
  assert.equal(ADD_MEDICINE.name, 'com.haroon.inflow.action.ADD_MEDICINE');
  assert.equal(ADD_MEDICINE.screen, true);
  assert.equal(LINK_RECEIPT.name, 'com.haroon.inflow.action.LINK_RECEIPT');
  assert.equal(LINK_RECEIPT.screen, true);
});

const tables: [string, Action<Record<string, ExtraSpec>>][] = [['propose-task-extras.json', PROPOSE_TASK], ['add-todo-extras.json', ADD_TODO], ['add-todos-extras.json', ADD_TODOS], ['add-medicine-extras.json', ADD_MEDICINE], ['link-receipt-extras.json', LINK_RECEIPT], ['ask-nexus-extras.json', ASK_NEXUS]];
for (const [file, action] of tables) {
  const cases = read(file);

  test(`${file} uses the live spec and covers valid, too long, wrong type, missing and unknown`, () => {
    for (const c of cases) assert.deepEqual(c.spec, action.extras, c.name);
    assert.equal(new Set(cases.map((c) => c.name)).size, cases.length);
    const numbers = Object.values(action.extras).some((e) => e.type === 'long') ? ['whole number'] : [];
    for (const reason of ['too long', 'text', ...numbers, 'missing extra', 'unknown extra']) {
      assert.ok(cases.some((c) => c.reason?.endsWith(reason)), `${file} has no "${reason}" case`);
    }
    assert.ok(cases.some((c) => c.ok));
  });

  for (const c of cases) {
    test(`${action.name} extras: ${c.name}`, () => {
      const raw = Object.fromEntries(Object.entries(c.raw).map(([k, v]) => [k, expand(v)]));
      const r = validateExtras(action, raw);
      assert.equal(r.ok, c.ok, r.ok ? 'accepted' : r.reason);
      if (!r.ok && c.reason) assert.match(r.reason, new RegExp(c.reason));
    });
  }
}

test('result codes are valid action results', () => {
  for (const result of [...Object.values(PROPOSE_TASK_RESULTS), ...Object.values(ADD_TODO_RESULTS), ...Object.values(ADD_TODOS_RESULTS), ...Object.values(ADD_MEDICINE_RESULTS), ...Object.values(LINK_RECEIPT_RESULTS), ...Object.values(ADD_FACE_RESULTS)]) {
    assert.deepEqual(validateResult(result), { ok: true, result });
  }
  assert.deepEqual(Object.keys(PROPOSE_TASK_RESULTS), ['handed_over', 'cancelled']);
  assert.deepEqual(Object.keys(ADD_TODO_RESULTS), ['added', 'cancelled']);
  assert.deepEqual(ADD_MEDICINE_RESULTS, ADD_TODO_RESULTS);
  assert.deepEqual(ADD_TODOS_RESULTS, ADD_TODO_RESULTS);
});

test('ADD_MEDICINE is inbound only: its extras carry what the caller read, and Inflow answers with a status and a code alone', () => {
  assert.deepEqual(Object.keys(ADD_MEDICINE.extras), ['name', 'dose', 'timesPerDay', 'times', 'note', 'source']);
  assert.equal(ADD_MEDICINE.extras.name.required, true);
  for (const r of Object.values(ADD_MEDICINE_RESULTS)) assert.deepEqual(Object.keys(r), ['status', 'code']);
});

test('LINK_RECEIPT carries two opaque ids and nothing else: no amount, no shop text; Inflow answers with a status and a code', () => {
  assert.deepEqual(Object.keys(LINK_RECEIPT.extras), ['nexusItem', 'txnId']);
  assert.deepEqual(LINK_RECEIPT.extras, { nexusItem: { type: 'string', max: 16, required: true }, txnId: { type: 'long', required: true } });
  assert.deepEqual(Object.keys(LINK_RECEIPT_RESULTS), ['linked', 'cancelled']);
  for (const r of Object.values(LINK_RECEIPT_RESULTS)) assert.deepEqual(Object.keys(r), ['status', 'code']);
  for (const key of ['amount', 'amountMinor', 'merchant', 'shop', 'title', 'note']) {
    assert.equal(validateExtras(LINK_RECEIPT, { nexusItem: '0lq3x9k2a7b4c8d1', txnId: 1, [key]: 'x' }).ok, false, key);
  }
});

test('OPEN_JARVIS opens the card and nothing goes along: no text, no item, no name, not even which app asks', () => {
  assert.equal(OPEN_JARVIS.name, 'com.haroon.aihub.action.OPEN_JARVIS');
  assert.equal(OPEN_JARVIS.screen, true);
  assert.deepEqual(OPEN_JARVIS.extras, {});
  assert.deepEqual(validateExtras(OPEN_JARVIS, {}), { ok: true, extras: {} });
  for (const key of ['text', 'screen', 'item', 'title', 'name', 'source', 'from', 'own']) assert.equal(validateExtras(OPEN_JARVIS, { [key]: 'x' }).ok, false, key);
});

test('ADD_FACE carries no extras (the face travels as one granted file), and Halo answers with a status and a code', () => {
  assert.equal(ADD_FACE.name, 'com.haroon.halo.action.ADD_FACE');
  assert.deepEqual(validateExtras(ADD_FACE, {}), { ok: true, extras: {} });
  assert.equal(validateExtras(ADD_FACE, { path: 'content://example/face' }).ok, false);
  assert.deepEqual(Object.keys(ADD_FACE_RESULTS), ['added', 'cancelled', 'refused']);
});

test('the example face file keeps the limits written next to it', () => {
  const { limits, example } = JSON.parse(fs.readFileSync(new URL('../../fixtures/face-file.json', import.meta.url), 'utf8'));
  assert.deepEqual([example.kind, example.version], ['halo-face', 1]);
  assert.deepEqual(example.parts.map((p: { kind: string }) => p.kind), ['time', 'date', 'battery', 'icons']);
  assert.ok(example.name.length <= limits.nameChars && example.parts.length <= limits.parts);
  for (const p of example.parts) {
    for (const v of [p.x, p.y, p.w, p.size]) assert.ok(v >= 0 && v <= 1, p.kind);
    assert.ok(p.w >= limits.minWidth && p.size >= limits.minSize, p.kind);
    if (p.kind === 'icons') assert.deepEqual(Object.keys(p), ['kind', 'x', 'y', 'w', 'size']);
    else assert.ok(limits.fonts.includes(p.font) && limits.weights.includes(p.weight) && limits.aligns.includes(p.align) && /^#[0-9A-F]{6}$/.test(p.colour), p.kind);
  }
  assert.equal(Buffer.from(example.picture, 'base64').subarray(1, 4).toString(), 'PNG');
});

test("ASK_NEXUS carries the owner's own sentence and nothing else", () => {
  assert.equal(ASK_NEXUS.name, 'com.haroon.pdfeditor.action.ASK_NEXUS');
  assert.equal(ASK_NEXUS.screen, true);
  assert.deepEqual(ASK_NEXUS.extras, { question: { type: 'string', max: 300, required: true } });
  assert.deepEqual(ASK_NEXUS_RESULTS, { handed_over: { status: 'done', code: 'handed_over' } });
  for (const r of Object.values(ASK_NEXUS_RESULTS)) assert.deepEqual(validateResult(r), { ok: true, result: r });
});

test('NEXUS_ITEM_ID is the library item id shape', () => {
  assert.ok(NEXUS_ITEM_ID.test('0lq3x9k2a7b4c8d1'));
  for (const bad of ['0lq3x9k2a7b4c8d', '0lq3x9k2a7b4c8d1a', '0LQ3X9K2A7B4C8D1', '../../etc/passwd1', '0lq3x9k2a7b4c8/1', '']) assert.ok(!NEXUS_ITEM_ID.test(bad), bad);
});

const P = LINK_PERMISSION;
const manifest = (app: string) =>
  `<manifest xmlns:android="http://schemas.android.com/apk/res/android"><permission android:name="${P}" android:protectionLevel="signature" /><uses-permission android:name="${P}" /><application>${app}</application></manifest>`;
const activity = (action: string, attrs: string) =>
  `<activity android:name=".Link" android:exported="true" ${attrs}><intent-filter><action android:name="${action}" /></intent-filter></activity>`;

test('every action follows the manifest rules: permission, and a screen (no NoDisplay)', () => {
  for (const { name } of [PROPOSE_TASK, ADD_TODO, ADD_TODOS, ADD_MEDICINE, LINK_RECEIPT, ADD_FACE, OPEN_JARVIS, ASK_NEXUS]) {
    assert.deepEqual(auditManifest(manifest(activity(name, `android:permission="${P}" android:theme="@style/Theme.App"`))), [], name);
    assert.equal(auditManifest(manifest(activity(name, `android:theme="@style/Theme.App"`))).length, 1, name);
    assert.match(auditManifest(manifest(activity(name, `android:permission="${P}" android:theme="@android:style/Theme.NoDisplay"`))).join(), /must show a screen/, name);
  }
});

test('CHANGED is a data-free ping to Halo, not a link action', () => {
  assert.deepEqual(CHANGED_PING, { action: 'com.haroon.autopilot.CHANGED', targetPackage: 'com.haroon.halo' });
  assert.ok(Object.isFrozen(CHANGED_PING));
  const receiver = (action: string) =>
    `<receiver android:name=".Changed" android:exported="true" android:permission="${P}"><intent-filter><action android:name="${action}" /></intent-filter></receiver>`;
  assert.deepEqual(auditManifest(manifest(receiver(CHANGED_PING.action))), []);
  assert.match(auditManifest(manifest(receiver(PROPOSE_TASK.name))).join(), /link actions must be activities/);
});
