// Wave 16 fuzz: the Store's parseHealthRow and appHealth over mutated health rows from packages/app-link-contract's sample fixture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ANDROID_PACKAGES } from '@apps-hub/store-manifest';
import { HEALTH_AUTHORITIES, appHealthShare, assertRowShape, type HealthAppId } from '@apps-hub/app-link-contract';
import { cases, hasUnsafeText, mutateRows, nastyValue, type Row } from '../../../../packages/app-link-contract/src/__tests__/fuzz.ts';
import { appHealth, parseHealthRow, type HealthApp } from '../health.ts';

const NOW = Date.UTC(2026, 11, 3);
const SAMPLES: Row[] = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../../packages/app-link-contract/fixtures/app-health-rows.sample.json'), 'utf8'));
const IDS = Object.keys(HEALTH_AUTHORITIES).filter((id) => Object.hasOwn(ANDROID_PACKAGES, id)) as HealthAppId[];
const SETTINGS = [null, '', ':::', 'com.haroon.deputy/expo.modules.deputyagent.android.DeputyAccessibilityService', 'a/b:c/.d', '/'.repeat(5000)];

test('parseHealthRow never throws, and only a row of the exact shape for the asked app comes back', () => {
  let accepted = 0;
  cases(16_001, 4000, (r) => {
    const id = r.pick(IDS);
    const base = SAMPLES.map((s) => ({ ...s, app_id: r.chance(0.7) ? id : s.app_id, last_seen_at: s.last_seen_at === null ? null : NOW - r.int(1e9) }));
    const rows = r.chance(0.05) ? nastyValue(r) : mutateRows(r, r.chance(0.5) ? [r.pick(base)] : base);
    const got = parseHealthRow(rows, id, NOW);
    if (got === null) return;
    accepted++;
    assertRowShape(appHealthShare(id), got);
    assert.equal(got.app_id, id);
    for (const v of [got.accessibility, got.listener]) assert.ok(v === null || v === 0 || v === 1);
    assert.ok(['hub', 'own', 'none'].includes(got.ai_source));
    assert.ok(got.last_seen_at === null || (Number.isSafeInteger(got.last_seen_at) && got.last_seen_at <= NOW + 86_400_000));
    const app: HealthApp = { id, packageName: ANDROID_PACKAGES[id] };
    const health = appHealth(app, 'App', { accessibility: r.pick(SETTINGS), listeners: r.pick(SETTINGS) }, got);
    for (const line of health.lines) assert.ok(!hasUnsafeText(line.label) && !hasUnsafeText(line.todo ?? ''));
  });
  assert.ok(accepted > 200, `only ${accepted} rows were accepted: the fuzz must also reach the good path`);
});

test('appHealth never throws for a report that did not come through parseHealthRow', () => {
  cases(16_002, 2000, (r) => {
    const id = r.pick(IDS);
    const report = r.chance(0.5) ? null : (mutateRows(r, SAMPLES)[0] as never);
    const health = appHealth({ id, packageName: ANDROID_PACKAGES[id] }, 'App', { accessibility: r.pick(SETTINGS), listeners: r.pick(SETTINGS) }, report ?? null);
    assert.ok(health.lines.length >= 1);
    for (const line of health.lines) assert.equal(typeof line.label, 'string');
  });
});
