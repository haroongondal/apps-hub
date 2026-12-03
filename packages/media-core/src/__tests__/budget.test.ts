import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { planSize } from '../budget.ts';
import type { Encoder, MediaInfo } from '../types.ts';

interface BudgetCase {
  name: string;
  info: MediaInfo;
  targetBytes: number;
  encoder: Encoder;
  expect: Record<string, unknown>;
}

const { cases } = JSON.parse(
  fs.readFileSync(new URL('../../fixtures/budget-cases.json', import.meta.url), 'utf8'),
) as { cases: BudgetCase[] };

for (const c of cases) {
  test(`budget: ${c.name}`, () => {
    const got = planSize(c.info, c.targetBytes, c.encoder);
    if (c.expect.ok === false) {
      assert.deepEqual(got, { ok: false, reason: c.expect.reason, maxDurationS: c.expect.maxDurationS });
      return;
    }
    assert.equal(got.ok, true);
    if (!got.ok) return;
    const plan = got.plan as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(c.expect)) {
      if (key === 'ok') continue;
      assert.deepEqual(plan[key], value, key);
    }
  });
}

test('budget: no video track is refused, not planned', () => {
  const info: MediaInfo = { id: 'a', name: 'song.m4a', bytes: 5_000_000, durationS: 200, container: 'm4a',
    tracks: [{ index: 0, kind: 'audio', codec: 'aac', bitrate: 128000 }] };
  assert.deepEqual(planSize(info, 4_000_000, 'hw-h264'), { ok: false, reason: 'no-video' });
});

test('budget: the length a "too long" refusal names still plans when the encoder is known to overshoot', () => {
  // 640x480 at 24 fps, an hour, into Discord's 20 MB on a phone encoder that has run 1.3 times over its rate
  const info: MediaInfo = {
    id: 'i', name: 'long.mp4', bytes: 1e9, durationS: 3600, container: 'mp4',
    tracks: [{ index: 0, kind: 'video', codec: 'h264', width: 640, height: 480, fps: 24 }, { index: 1, kind: 'audio', codec: 'aac', bitrate: 128_000 }],
  };
  for (const correction of [0.8, 1, 1.3, 1.5]) {
    const refused = planSize(info, 20_000_000, 'hw-h264', { correction });
    assert.equal(refused.ok, false);
    if (refused.ok || refused.reason !== 'too-long') continue;
    const trimmed = planSize({ ...info, durationS: refused.maxDurationS }, 20_000_000, 'hw-h264', { correction });
    assert.equal(trimmed.ok, true, `correction ${correction}: trimmed to the ${refused.maxDurationS} s it named, it is still refused`);
  }
});

test('budget: with no sound, the length a "too long" refusal names still plans after the video rate is rounded', () => {
  // the floor's rate is not a whole number, and the planner rounds the video rate: one bps of room keeps it on the floor
  const info: MediaInfo = {
    id: 'i', name: 'silent.mp4', bytes: 1e9, durationS: 20_000, container: 'mp4',
    tracks: [{ index: 0, kind: 'video', codec: 'h264', width: 1920, height: 1080, fps: 30 }],
  };
  const refused = planSize(info, 50_000_000, 'x264');
  assert.ok(!refused.ok && refused.reason === 'too-long');
  if (refused.ok || refused.reason !== 'too-long') return;
  assert.equal(planSize({ ...info, durationS: refused.maxDurationS }, 50_000_000, 'x264').ok, true, `${refused.maxDurationS} s`);
});
