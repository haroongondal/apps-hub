// Seeded state machine of orderHomeWatch as the HomeNet screens use it: get, set, sync and "this is mine" calls are made at random
// moments (including while an earlier one is still waiting for native), and native answers or fails each call after a random
// delay. After every step: native never runs two calls at once and runs them in the order they were made; an answer reaches the
// screen only from a call that worked; the screen never takes an older call's answer after a newer one's; and once everything has
// settled the screen shows the answer of the last call that worked (or what it showed before, when none did).
import assert from 'node:assert/strict';
import test from 'node:test';
import { orderHomeWatch, type HomeWatchBinding, type HomeWatchStatus } from '../home-watch.ts';

function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n: number) => Math.floor(next() * n) };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

async function play(seed: number, steps: number): Promise<string | null> {
  const r = rng(seed);
  // Native: each call waits until the test answers it; the status names the call so the screen's state says where it came from.
  const pending: Array<{ n: number; ok: (s: HomeWatchStatus) => void; no: (e: Error) => void }> = [];
  let running = 0;
  const started: number[] = [];
  let issued = 0;
  const callOf = (): Promise<HomeWatchStatus> => {
    const n = started.length;
    started.push(n);
    running++;
    return new Promise<HomeWatchStatus>((ok, no) => pending.push({ n, ok, no })).finally(() => running--);
  };
  const binding = { getHomeWatch: callOf, setHomeWatch: callOf, syncHome: callOf, markDeviceMine: callOf } as unknown as HomeWatchBinding;
  const ordered = orderHomeWatch(binding);
  let screen = -1;
  let lastShown = -1;
  const worked: number[] = [];
  const settled = new Set<number>();
  const trail: string[] = [];
  let problem: string | null = null;
  const issue = () => {
    const n = issued++;
    const which = r.int(4);
    trail.push(`call ${n}`);
    const p =
      which === 0 ? ordered.getHomeWatch()
      : which === 1 ? ordered.setHomeWatch({} as never, null)
      : which === 2 ? ordered.syncHome({} as never, { people: [], known: [] })
      : ordered.markDeviceMine('192.168.1.9');
    p.then(
      (s) => {
        if (s === null) return;
        const from = (s as unknown as { n: number }).n;
        if (!worked.includes(from)) problem ??= `call ${from}'s answer shown though it failed`;
        if (from < lastShown) problem ??= `call ${from}'s answer shown after call ${lastShown}'s`;
        // Shown only once every call made after it has failed: a newer call still waiting may yet give the fresher answer.
        for (let later = from + 1; later < issued; later++) {
          if (!settled.has(later) || worked.includes(later)) problem ??= `call ${from}'s answer shown while call ${later} ${settled.has(later) ? 'had worked' : 'was waiting'}`;
        }
        lastShown = from;
        screen = from;
      },
      () => undefined,
    );
  };
  const fail = (why: string) => `seed ${seed}: ${why} after ${trail.join(', ')}`;
  for (let i = 0; i < steps; i++) {
    if (r.int(3) === 0 || pending.length === 0) {
      issue();
    } else {
      const head = pending.shift()!;
      if (r.int(3) === 0) {
        trail.push(`fail ${head.n}`);
        settled.add(head.n);
        head.no(new Error('native'));
      } else {
        trail.push(`answer ${head.n}`);
        worked.push(head.n);
        settled.add(head.n);
        head.ok({ n: head.n } as unknown as HomeWatchStatus);
      }
    }
    await flush();
    if (running > 1) return fail(`${running} native calls at once`);
    if (started.some((n, j) => n !== j)) return fail('native ran calls out of order');
    if (problem) return fail(problem);
  }
  // Settle everything: native answers the rest.
  while (pending.length > 0 || started.length < issued) {
    const head = pending.shift();
    if (head) {
      worked.push(head.n);
      settled.add(head.n);
      trail.push(`answer ${head.n}`);
      head.ok({ n: head.n } as unknown as HomeWatchStatus);
    }
    await flush();
  }
  await flush();
  if (problem) return fail(problem);
  const want = worked.length ? Math.max(...worked) : -1;
  if (screen !== want) return fail(`the screen shows call ${screen}, the last call that worked is ${want}`);
  return null;
}

test('orderHomeWatch: 1500 seeded runs keep native calls in order and the screen on the newest answer that worked', async () => {
  for (let seed = 1; seed <= 1500; seed++) {
    if ((await play(seed, 30)) === null) continue;
    let n = 1;
    while ((await play(seed, n)) === null) n++;
    assert.fail((await play(seed, n))!);
  }
});
