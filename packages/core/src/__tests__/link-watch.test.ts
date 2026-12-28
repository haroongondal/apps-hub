import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LINK_DAY_MS, linkDay, linkSampleDetail, linkSampleTitle, parseLinkWatchStatus, type LinkSample } from '../link-watch.ts';
import { MAX_OTHER_ROUTERS, addOtherRouter, parseOtherRouters } from '../other-routers.ts';

const sample = (patch: Partial<LinkSample> = {}): LinkSample => ({
  at: 1000, routerMs: 5, routerLossPct: 0, internetMs: 43, internetLossPct: 5, signalDbm: -44, channel: 6, problem: 'NONE', ...patch,
});

test('native status is read strictly', () => {
  assert.deepEqual(parseLinkWatchStatus({ supported: false }), { supported: false });
  assert.deepEqual(parseLinkWatchStatus(null), { supported: false });
  assert.deepEqual(
    parseLinkWatchStatus({ supported: true, on: true, samples: [sample(), { at: 'x' }, null, { at: 2, internetLossPct: 100, problem: 'odd' }] }),
    {
      supported: true,
      on: true,
      samples: [
        sample(),
        { at: 2, routerMs: null, routerLossPct: null, internetMs: null, internetLossPct: 100, signalDbm: null, channel: null, problem: 'NONE' },
      ],
    },
  );
});

test('the day counts only the last 24 hours, and delay only from checks that got an answer', () => {
  const now = 10 * LINK_DAY_MS;
  assert.equal(linkDay([sample({ at: now - LINK_DAY_MS })], now), null);
  assert.deepEqual(
    linkDay([sample({ at: 1 }), sample({ at: now - 2 }), sample({ at: now - 1, internetMs: null, internetLossPct: 100, problem: 'DOWN' })], now),
    { checks: 2, problems: 1, lossPct: 52.5, internetMs: 43 },
  );
});

test('a check reads in plain words', () => {
  assert.equal(linkSampleDetail(sample()), 'Internet 43 ms, 5% lost. Router 5 ms, 0% lost. Signal -44 dBm, channel 6.');
  const silent = sample({ routerMs: null, routerLossPct: null, internetMs: null, internetLossPct: 100, signalDbm: null, channel: null });
  assert.equal(linkSampleDetail(silent), 'Internet: no answer. Router: no answer.');
  assert.equal(linkSampleTitle(silent), 'No answer');
  assert.equal(linkSampleTitle(sample()), 'Good');
  assert.equal(linkSampleTitle(sample({ problem: 'DOWN' })), 'Internet was down');
});

test('other routers: only home network addresses, once each', () => {
  assert.deepEqual(addOtherRouter([], ' http://192.168.1.2/ ', '192.168.1.1'), ['192.168.1.2']);
  for (const [list, typed] of [[[], '8.8.8.8'], [[], '192.168.1.1'], [['192.168.1.2'], '192.168.1.2'], [[], '192.168.1.2/x'], [[], '']] as const) {
    assert.ok('error' in addOtherRouter(list, typed, '192.168.1.1'), typed);
  }
  const full = Array.from({ length: MAX_OTHER_ROUTERS }, (_, i) => `192.168.1.${i + 10}`);
  assert.ok('error' in addOtherRouter(full, '192.168.1.2', null));
  assert.deepEqual(parseOtherRouters('["192.168.1.2","8.8.8.8",3,"192.168.1.2"]'), ['192.168.1.2']);
  assert.deepEqual(parseOtherRouters('{'), []);
  assert.deepEqual(parseOtherRouters(null), []);
});
