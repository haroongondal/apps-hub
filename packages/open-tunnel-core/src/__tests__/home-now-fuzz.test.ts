// Wave 16 fuzz: TunnelWall's reading of HomeNet's home_now row. Mutated rows never throw, and home trust is given only for a row
// that says on_home=1 from a fresh check on this network, with the switch on and the phone on Wi-Fi (fail closed).
import test from 'node:test';
import assert from 'node:assert/strict';

import { cases, mutateRow, nastyValue } from '../../../app-link-contract/src/__tests__/fuzz.ts';
import { HOME_NOW_MAX_AGE_MS, homeTrusted, parseHomeNowRow } from '../home-now.ts';

const NOW = 1796184000000;
const GOOD = { on_home: 1, since: NOW - 3_600_000, checked_at: NOW - 60_000 };

test('parseHomeNowRow and homeTrusted never throw, and trust needs a fresh on_home=1 on this Wi-Fi with the switch on', () => {
  let trusted = 0;
  cases(17_201, 5000, (r) => {
    const raw = r.chance(0.1) ? nastyValue(r) : r.chance(0.2) ? { ...GOOD } : mutateRow(r, mutateRow(r, GOOD) as Record<string, unknown>);
    const reading = parseHomeNowRow(raw);
    if (reading) {
      assert.equal(typeof reading.onHome, 'boolean');
      for (const t of [reading.since, reading.checkedAt]) assert.ok(Number.isSafeInteger(t) && t >= 0);
    }
    const input = { enabled: r.chance(0.8), connected: r.chance(0.9), wifi: r.chance(0.9), reading, nowMs: NOW, networkSinceMs: r.pick([0, NOW - 120_000, NOW]) };
    if (!homeTrusted(input)) return;
    trusted++;
    assert.ok(input.enabled && input.connected && input.wifi && reading && reading.onHome);
    assert.ok(reading.checkedAt <= NOW && NOW - reading.checkedAt <= HOME_NOW_MAX_AGE_MS && reading.checkedAt >= input.networkSinceMs);
    assert.ok(reading.since <= reading.checkedAt);
    const row = raw as Record<string, unknown>;
    assert.ok(row.on_home === 1, 'only exactly 1 is home');
  });
  assert.ok(trusted > 300, `only ${trusted} reads were trusted: the fuzz must also reach the good path`);
});
