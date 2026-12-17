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

test('budget: the named length still plans when its own total rate crosses into the next sound tier', () => {
  // A 4432x682 source into 20 MB with x264 that has run 1.1236 times over: the floor plus 48 kbps of sound named 612 s,
  // but at 612 s the whole rate is 250,124 bps, over the 250 kbps line, so the planner gave the sound 64 kbps and the video
  // fell under half the floor: the owner trimmed to 612 s and was refused again with the same length.
  const info: MediaInfo = {
    id: 'i', name: 'wide.mp4', bytes: 1e9, durationS: 36_000, container: 'mp4',
    tracks: [{ index: 0, kind: 'video', codec: 'h264', width: 4432, height: 682, fps: 25 }, { index: 1, kind: 'audio', codec: 'aac', bitrate: 128_000 }],
  };
  const refused = planSize(info, 20_000_000, 'x264', { correction: 1.1236 });
  assert.ok(!refused.ok && refused.reason === 'too-long');
  if (refused.ok || refused.reason !== 'too-long') return;
  const trimmed = planSize({ ...info, durationS: refused.maxDurationS }, 20_000_000, 'x264', { correction: 1.1236 });
  assert.equal(trimmed.ok, true, `trimmed to the ${refused.maxDurationS} s it named, it is still refused`);
});

test('budget: the named length still plans when the correction is so large that one bps no longer covers the rounding', () => {
  // The Mac runner's measured correction is not clamped. Over 2, the planner's rounding of the video rate is multiplied back
  // by the correction at the floor, so one bps of room named 7811 s here, and 7811 s was refused again.
  const info: MediaInfo = {
    id: 'i', name: 'big.mov', bytes: 1e10, durationS: 100_000, container: 'mp4',
    tracks: [{ index: 0, kind: 'video', codec: 'h264', width: 1998, height: 1318, fps: 24 }],
  };
  const opts = { correction: 4.311767585691996 };
  const refused = planSize(info, 173_632_675, 'hw-hevc', opts);
  assert.ok(!refused.ok && refused.reason === 'too-long');
  if (refused.ok || refused.reason !== 'too-long') return;
  const trimmed = planSize({ ...info, durationS: refused.maxDurationS }, 173_632_675, 'hw-hevc', opts);
  assert.equal(trimmed.ok, true, `trimmed to the ${refused.maxDurationS} s it named, it is still refused`);
});

test('budget: with a correction up to 5.5 (the Mac does not clamp it), the length a refusal names is accepted', () => {
  let s = 23;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  const encoders: Encoder[] = ['hw-h264', 'hw-hevc', 'x264'];
  let refusals = 0;
  for (let i = 0; i < 60_000; i++) {
    const h = 240 + 2 * Math.floor(r() * 1100);
    const w = 2 * Math.floor(h * (1 + r() * 2) / 2);
    const fps = [24, 25, 29.97, 30, 60][Math.floor(r() * 5)];
    const correction = 1 + r() * 4.5;
    const encoder = encoders[Math.floor(r() * 3)];
    const target = Math.floor(5e6 + r() * 2e8);
    const tracks: MediaInfo['tracks'] = [{ index: 0, kind: 'video', codec: 'h264', width: w, height: h, fps }];
    if (r() < 0.9) tracks.push({ index: 1, kind: 'audio', codec: r() < 0.7 ? 'aac' : 'opus', bitrate: [undefined, 64_000, 128_000][Math.floor(r() * 3)] });
    const info: MediaInfo = { id: 'i', name: 'x', bytes: 1e9, durationS: 100_000, container: 'mp4', tracks };
    const refused = planSize(info, target, encoder, { correction });
    if (refused.ok || refused.reason !== 'too-long' || refused.maxDurationS <= 0) continue;
    refusals++;
    const trimmed = planSize({ ...info, durationS: refused.maxDurationS }, target, encoder, { correction });
    assert.equal(trimmed.ok, true, `case ${i}: ${JSON.stringify({ w, h, fps, correction, encoder, target, audio: tracks[1], named: refused.maxDurationS })}`);
  }
  assert.ok(refusals > 30_000, `only ${refusals} refusals`);
});

test('budget: for random sources, a video trimmed to the length a "too long" refusal names is accepted', () => {
  let s = 22;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  const encoders: Encoder[] = ['hw-h264', 'hw-hevc', 'x264'];
  let refusals = 0;
  for (let i = 0; i < 30_000; i++) {
    const h = 240 + 2 * Math.floor(r() * 500);
    const w = 2 * Math.floor(h * (1 + r() * 6) / 2);
    const fps = [24, 25, 30, 60][Math.floor(r() * 4)];
    const correction = 0.8 + r() * 0.7;
    const encoder = encoders[Math.floor(r() * 3)];
    const target = [8e6, 10e6, 20e6, 25e6, 50e6, 100e6][Math.floor(r() * 6)];
    const bitrate = [undefined, 64_000, 96_000, 128_000, 160_000][Math.floor(r() * 5)];
    const tracks: MediaInfo['tracks'] = [{ index: 0, kind: 'video', codec: 'h264', width: w, height: h, fps }];
    if (r() < 0.9) tracks.push({ index: 1, kind: 'audio', codec: r() < 0.7 ? 'aac' : 'opus', bitrate });
    const info: MediaInfo = { id: 'i', name: 'x', bytes: 1e9, durationS: 36_000, container: 'mp4', tracks };
    const refused = planSize(info, target, encoder, { correction });
    if (refused.ok || refused.reason !== 'too-long' || refused.maxDurationS <= 0) continue;
    refusals++;
    const trimmed = planSize({ ...info, durationS: refused.maxDurationS }, target, encoder, { correction });
    assert.equal(trimmed.ok, true, `case ${i}: ${JSON.stringify({ w, h, fps, correction, encoder, target, audio: tracks[1], named: refused.maxDurationS })}`);
  }
  assert.ok(refusals > 1000, `only ${refusals} refusals`);
});
