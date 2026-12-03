// Seeded properties for "Fit under a size" and the queue. planSize: random sources, targets, encoders and measured
// overshoots; a plan keeps even sides inside the source and its shape, never a higher frame rate than the source or 30, and
// plans under the target when the encoder is not known to undershoot; a "too long" refusal names a length that would plan.
// The retry walk: an encoder that overshoots by a random factor is retried at most twice with a lower rate each time and
// never a bigger picture, a file over the target is never published, and one at or under it always is. The queue: the
// runner's protocol (SPEC §8) under random cancels, pauses and resumes keeps at most one job running and never loses one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLOOR, planSize } from '../budget.ts';
import { nextGifAttempt } from '../gif.ts';
import { DESTINATIONS } from '../presets.ts';
import { nextRunnable, reduce, visibleQueue } from '../queue.ts';
import { nextSizeAttempt } from '../retry.ts';
import type { Encoder, GifPlan, Job, MediaInfo, SizePlan, Track } from '../types.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p };
}
type R = ReturnType<typeof rng>;
const ENCODERS: Encoder[] = ['hw-h264', 'hw-hevc', 'x264'];

function source(r: R): MediaInfo {
  const [w, h] = r.pick([[1920, 1080], [1080, 1920], [3840, 2160], [1280, 720], [720, 1280], [640, 480], [1079, 1919], [200, 150], [4000, 3000], [2 + r.int(4000), 2 + r.int(4000)]]);
  const tracks: Track[] = [{ index: 0, kind: 'video', codec: r.pick(['h264', 'hevc', 'vp9'] as const), width: w, height: h, fps: r.pick([24, 25, 29.97, 30, 50, 60, 120, 10]) }];
  if (r.chance(0.8)) {
    tracks.push({ index: 1, kind: 'audio', codec: r.pick(['aac', 'opus', 'mp3'] as const), ...(r.chance(0.7) ? { bitrate: r.pick([32_000, 64_000, 96_000, 128_000, 320_000]) } : {}) });
  }
  const durationS = r.pick([1, 5, 30, 60, 180, 600, 1800, 3600, 7200, 0.5 + r.next() * 3000]);
  return { id: 'in', name: 'in.mp4', bytes: 1e9, durationS, container: 'mp4', tracks };
}

test('fit under a size: every plan keeps even sides inside the source and its shape, and a "too long" length plans', () => {
  let plans = 0, refusals = 0;
  for (let seed = 1; seed <= 4000; seed++) {
    const r = rng(seed);
    const info = source(r);
    const target = r.chance(0.5) ? r.pick(DESTINATIONS).bytes : 1_000_000 + r.int(200_000_000);
    const encoder = r.pick(ENCODERS);
    const correction = r.chance(0.5) ? undefined : 0.7 + r.next() * 0.8;
    const got = planSize(info, target, encoder, { correction });
    const v = info.tracks[0];
    const label = `seed ${seed}: ${v.width}x${v.height}@${v.fps} ${info.durationS}s into ${target} with ${encoder} (correction ${correction})`;
    if (!got.ok) {
      assert.equal(got.reason, 'too-long', label);
      if (got.reason !== 'too-long') continue;
      refusals++;
      assert.ok(Number.isInteger(got.maxDurationS) && got.maxDurationS >= 0, `${label}: ${got.maxDurationS}`);
      assert.ok(got.maxDurationS < info.durationS, `${label}: refused at ${info.durationS}s but says up to ${got.maxDurationS}s fits`);
      // the length the refusal names must itself plan (or be too short to say anything)
      if (got.maxDurationS >= 1) {
        const shorter = planSize({ ...info, durationS: got.maxDurationS }, target, encoder, { correction });
        assert.ok(shorter.ok, `${label}: ${got.maxDurationS}s is named as fitting but is refused too`);
      }
      continue;
    }
    plans++;
    const p = got.plan;
    const [sw, sh] = [v.width!, v.height!];
    assert.ok(p.width % 2 === 0 && p.height % 2 === 0, `${label}: odd ${p.width}x${p.height}`);
    assert.ok(p.width > 0 && p.height > 0, label);
    assert.equal(p.width >= p.height, sw >= sh, `${label}: turned to ${p.width}x${p.height}`);
    assert.ok(Math.min(p.width, p.height) <= Math.min(sw, sh), `${label}: ${p.width}x${p.height} is bigger than the source`);
    // the shape: within one pixel of rounding on the long side
    const long = Math.max(p.width, p.height), short = Math.min(p.width, p.height);
    assert.ok(Math.abs(long - short * Math.max(sw, sh) / Math.min(sw, sh)) <= 2, `${label}: shape ${p.width}x${p.height}`);
    assert.ok(p.rung.fps <= Math.min(v.fps!, 30), `${label}: ${p.rung.fps} fps`);
    assert.ok(p.videoBps > 0, `${label}: ${p.videoBps} bps`);
    assert.equal(p.attempt, 1);
    if ((correction ?? 1) >= 1) assert.ok(p.plannedBytes <= target, `${label}: plans ${p.plannedBytes}`);
    // a plan is refused only when even the smallest picture is under half the floor
    const bpp = p.videoBps / (p.width * p.height * p.rung.fps);
    assert.ok(bpp >= FLOOR[encoder] / 2 - 1e-9, `${label}: planned at ${bpp} bits per pixel`);
  }
  assert.ok(plans > 1500 && refusals > 300, `plans ${plans}, refusals ${refusals}`);
});

test('fit under a size: retries lower the rate, never grow the picture, stop at three, and publish only what fits', () => {
  let published = 0, gaveUp = 0, retried = 0;
  for (let seed = 1; seed <= 3000; seed++) {
    const r = rng(seed);
    const info = source(r);
    const target = r.pick(DESTINATIONS).bytes;
    const first = planSize(info, target, r.pick(ENCODERS));
    if (!first.ok) continue;
    let plan: SizePlan = first.plan;
    // a real encoder's error: mostly a few percent either way, sometimes far over
    const factor = r.chance(0.2) ? 1 + r.next() * 2 : 0.85 + r.next() * 0.3;
    for (let k = 0; ; k++) {
      const actual = Math.round(plan.plannedBytes * factor * (0.97 + r.next() * 0.06));
      const label = `seed ${seed} attempt ${plan.attempt}: planned ${plan.plannedBytes}, made ${actual} for ${target}`;
      const next = nextSizeAttempt(plan, actual);
      assert.ok(k < 3, `${label}: a fourth attempt`);
      if (!next.ok) {
        assert.equal(next.reason, 'gave-up', label);
        assert.ok(actual > target, `${label}: gave up on a file that fits`);
        gaveUp++;
        break;
      }
      if (next.plan === plan) {
        assert.ok(actual <= target, `${label}: published a file over the target`);
        published++;
        break;
      }
      assert.ok(actual > target, `${label}: retried a file that fits`);
      retried++;
      const n = next.plan as SizePlan;
      assert.equal(n.attempt, plan.attempt + 1, label);
      assert.ok(n.videoBps < plan.videoBps, `${label}: the rate went from ${plan.videoBps} to ${n.videoBps}`);
      assert.ok(n.width <= plan.width && n.height <= plan.height, `${label}: ${plan.width}x${plan.height} grew to ${n.width}x${n.height}`);
      assert.ok(n.width % 2 === 0 && n.height % 2 === 0, label);
      assert.ok(n.rung.fps <= plan.rung.fps, label);
      assert.deepEqual([n.targetBytes, n.encoder, n.audio, n.overheadBytes, n.fpsCap], [plan.targetBytes, plan.encoder, plan.audio, plan.overheadBytes, plan.fpsCap], label);
      plan = n;
    }
  }
  assert.ok(published > 1000 && gaveUp > 5 && retried > 300, `published ${published}, gave up ${gaveUp}, retried ${retried}`);
});

// The runners (apps/design-editor/media.js, MediaJobService) send start only for nextRunnable, then progress and retries,
// then done or fail; cancel, pause, interrupt and resume can come at any time.
test('queue: under the runner protocol at most one job runs, none is lost, and the Queue screen shows each once', () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const r = rng(seed);
    let q: Job[] = [];
    let ids = 0;
    const plan = { tool: 'frame', timeS: 0, format: 'png', ext: 'png' } as const;
    const job = (): Job => ({ id: `j${ids++}`, inputId: 'in', inputName: 'in.mp4', plan, state: 'queued', progress: 0, attempt: 1, outputs: [] });
    for (let step = 0; step < 60; step++) {
      const before = q;
      const frozen = JSON.stringify(before);
      const running = q.find((j) => j.state === 'running');
      const op = r.int(12);
      if (op <= 1) q = reduce(q, { type: 'enqueue', jobs: Array.from({ length: 1 + r.int(3) }, job) });
      else if (op <= 3) {
        const next = nextRunnable(q);
        if (next) q = reduce(q, { type: 'start', id: next.id, at: step });
      } else if (op === 4 && running) q = reduce(q, { type: 'progress', id: running.id, fraction: r.next() });
      else if (op === 5 && running) q = reduce(q, { type: 'retry', id: running.id, plan });
      else if (op === 6 && running) q = reduce(q, r.chance(0.5) ? { type: 'done', id: running.id, outputs: [{ name: 'o.png', ref: 'o', bytes: 1 }], at: step } : { type: 'fail', id: running.id, error: 'x', at: step });
      else if (op === 7 && q.length) q = reduce(q, { type: 'cancel', id: r.chance(0.2) ? 'all' : r.pick(q).id });
      else if (op === 10 && q.length) {
        // a late progress line from an encoder that is being stopped: only a running job moves
        const j = r.pick(q);
        q = reduce(q, { type: 'progress', id: j.id, fraction: r.next() });
        if (j.state !== 'running') assert.equal(q.find((x) => x.id === j.id)!.progress, j.progress, `seed ${seed}: a ${j.state} job moved`);
      }
      else if (op === 8) q = reduce(q, r.chance(0.5) ? { type: 'pause', reason: 'time-limit' } : { type: 'interrupt' });
      else if (op === 9) q = reduce(q, { type: 'resume' });
      const label = `seed ${seed} step ${step}`;
      assert.equal(JSON.stringify(before), frozen, `${label}: reduce changed the array it was given`);
      assert.ok(q.filter((j) => j.state === 'running').length <= 1, `${label}: two jobs running`);
      assert.deepEqual(q.map((j) => j.id), [...before.map((j) => j.id), ...q.slice(before.length).map((j) => j.id)], `${label}: a job was lost or moved`);
      for (const limit of [1, 5]) {
        const { shown, hidden } = visibleQueue(q, limit);
        assert.equal(shown.length + hidden, q.length, label);
        assert.equal(new Set(shown).size, shown.length, `${label}: a job shown twice`);
        assert.ok(shown.length <= limit, label);
        const rank = (j: Job) => (j.state === 'running' ? 0 : ['queued', 'paused', 'interrupted'].includes(j.state) ? 1 : 2);
        for (let k = 1; k < shown.length; k++) assert.ok(rank(shown[k - 1]) <= rank(shown[k]), `${label}: ${shown.map((j) => j.state).join(',')}`);
        if (q.some((j) => j.state === 'running')) assert.equal(shown[0].state, 'running', `${label}: the running job is not first`);
      }
    }
    const all = reduce(q, { type: 'cancel', id: 'all' });
    assert.ok(all.every((j) => j.state !== 'queued' && j.state !== 'running'), `seed ${seed}: cancel all left work`);
    assert.equal(nextRunnable(all), undefined);
  }
});

test('GIF under a size: each retry is smaller in width or frame rate and never larger in either, four tries at most', () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const r = rng(seed);
    const width = r.pick([640, 480, 400, 360, 320, 240, 200]), fps = r.pick([15, 12, 10, 8]);
    const target = r.chance(0.2) ? undefined : 500_000 + r.int(10_000_000);
    let plan: GifPlan = { tool: 'gif', startS: 0, endS: 5, width, fps, targetBytes: target, attempt: 1 };
    for (let k = 0; ; k++) {
      const actual = r.int(20_000_000);
      const next = nextGifAttempt(plan, actual);
      const label = `seed ${seed}: ${plan.width}px ${plan.fps} fps try ${plan.attempt}, made ${actual} for ${target}`;
      assert.ok(k < 4, `${label}: a fifth try`);
      if (!next.ok) { assert.ok(target !== undefined && actual > target, label); break; }
      if (next.plan === plan) { assert.ok(target === undefined || actual <= target, label); break; }
      assert.ok(target !== undefined && actual > target, label);
      const n = next.plan;
      assert.ok(n.width <= plan.width && n.fps <= plan.fps && (n.width < plan.width || n.fps < plan.fps), `${label}: to ${n.width}px ${n.fps} fps`);
      assert.equal(n.attempt, plan.attempt + 1);
      plan = n;
    }
  }
});
