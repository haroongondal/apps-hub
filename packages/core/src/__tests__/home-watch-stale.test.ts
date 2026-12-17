import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_HOME_WATCH_SETTINGS, type HomeWatchSettings } from '../home-watch.ts';
import { checkIntervalMs, isCheckStale, lastCheckText } from '../home-watch-stale.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const now = 1_764_000_000_000;
const home = { networkId: 'n', gatewayIp: '192.168.1.1', label: 'Home', routerId: 'uuid:r', routerUrl: 'http://192.168.1.1/d.xml' };
const on = (patch: Partial<HomeWatchSettings>): HomeWatchSettings => ({ ...DEFAULT_HOME_WATCH_SETTINGS, home, ...patch });

test('interval: the shortest check that is on', () => {
  assert.equal(checkIntervalMs(on({})), null);
  assert.equal(checkIntervalMs(on({ whoIsHome: true })), 15 * MIN);
  assert.equal(checkIntervalMs(on({ newDevices: true, newDeviceHours: 12 })), 12 * HOUR);
  assert.equal(checkIntervalMs(on({ whoIsHome: true, newDevices: true, newDeviceHours: 3 })), 15 * MIN);
  assert.equal(checkIntervalMs(on({ homeNow: true, share: true })), 15 * MIN, 'the home Wi-Fi check runs every 15 minutes');
  assert.equal(checkIntervalMs(on({ homeNow: true, share: false })), null, 'it does not run while sharing is off');
});

test('stale: only after three times the interval', () => {
  const s = on({ whoIsHome: true });
  assert.equal(isCheckStale(s, now - 45 * MIN, now), false);
  assert.equal(isCheckStale(s, now - 45 * MIN - 1, now), true);
  const slow = on({ newDevices: true, newDeviceHours: 6 });
  assert.equal(isCheckStale(slow, now - 18 * HOUR, now), false);
  assert.equal(isCheckStale(slow, now - 19 * HOUR, now), true);
});

test('stale: never when off, no home, no run yet, or a clock set back', () => {
  assert.equal(isCheckStale(on({}), now - 100 * HOUR, now), false);
  assert.equal(isCheckStale(on({ whoIsHome: true, home: null }), now - 100 * HOUR, now), false);
  assert.equal(isCheckStale(on({ whoIsHome: true }), null, now), false);
  assert.equal(isCheckStale(on({ whoIsHome: true }), now + HOUR, now), false);
});

test('text: minutes, hours, days and the first run', () => {
  assert.equal(lastCheckText(null, now), 'No background check has run yet.');
  assert.equal(lastCheckText(now - 10_000, now), 'Last check ran just now.');
  assert.equal(lastCheckText(now - 40 * MIN, now), 'Last check ran 40 minutes ago.');
  assert.equal(lastCheckText(now - MIN, now), 'Last check ran 1 minute ago.');
  assert.equal(lastCheckText(now - 5 * HOUR, now), 'Last check ran 5 hours ago.');
  assert.equal(lastCheckText(now - 72 * HOUR, now), 'Last check ran 3 days ago.');
});
