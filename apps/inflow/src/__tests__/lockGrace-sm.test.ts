// Seeded state machine of the lock grace as App.tsx drives it: random permission prompts beginning and ending, AppState
// background, active and inactive events (repeated, out of order), a prompt that begins while Inflow is in the background, and
// the clock moving forward, standing still or being set back. App.tsx locks on a 'lock' decision, so the model locks exactly then.
// Invariants after every step: a background with no prompt open locks; Inflow is unlocked after coming back only if a prompt was
// open when it left and it came back within 2 minutes of leaving (a clock set back counts as too long); and nothing else unlocks it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PROMPT_GRACE_MS, appStateDecision, beginPermissionPrompt, endPermissionPrompt } from '../lockGrace.ts';

function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)] };
}

type Ev = 'begin' | 'end' | 'background' | 'active' | 'inactive' | 'tick';
const STEPS = [0, 1, 500, 30_000, 60_000, PROMPT_GRACE_MS - 1, PROMPT_GRACE_MS, PROMPT_GRACE_MS + 1, 3 * 60_000, 10 * 60_000, -1, -5000];

function reset(): void {
  endPermissionPrompt();
  appStateDecision('active', 0);
}

function run(seed: number, length: number): string | null {
  reset();
  const r = rng(seed);
  let now = 1_800_000_000_000;
  let foreground = true;
  let locked = false;
  // The test's own record: when the last prompt began (null once it ended), and when and how Inflow last left.
  let promptAt: number | null = null;
  let leftAt: number | null = null;
  let promptOpenWhenLeft = false;
  const trail: string[] = [];
  for (let i = 0; i < length; i++) {
    const ev = r.pick<Ev>(['begin', 'end', 'background', 'background', 'active', 'active', 'inactive', 'tick', 'tick']);
    if (ev === 'tick') now += r.pick(STEPS);
    trail.push(ev === 'tick' ? `tick→${now - 1_800_000_000_000}` : ev);
    const fail = (why: string) => `seed ${seed}: ${why} after ${trail.join(', ')}`;
    if (ev === 'begin') {
      beginPermissionPrompt(now);
      promptAt = now;
    } else if (ev === 'end') {
      endPermissionPrompt();
      promptAt = null;
    } else if (ev === 'background' || ev === 'active' || ev === 'inactive') {
      const d = appStateDecision(ev, now);
      if (ev === 'inactive' && d !== 'none') return fail(`inactive decided ${d}`);
      if (ev === 'background') {
        const open = promptAt !== null && now >= promptAt && now - promptAt < PROMPT_GRACE_MS;
        if (!open && d !== 'lock') return fail(`a background with no prompt open decided ${d}`);
        if (open && d !== 'keep') return fail(`a background during a prompt decided ${d}`);
        if (d === 'lock') locked = true;
        if (foreground) {
          leftAt = now;
          promptOpenWhenLeft = open;
        } else if (!open) {
          promptOpenWhenLeft = false;
        }
        foreground = false;
      }
      if (ev === 'active') {
        if (d === 'lock') locked = true;
        if (!foreground && leftAt !== null) {
          const away = now - leftAt;
          const mayKeep = promptOpenWhenLeft && away >= 0 && away < PROMPT_GRACE_MS;
          if (!mayKeep && !locked) return fail(`unlocked after ${away} ms away (prompt open when it left: ${promptOpenWhenLeft})`);
          if (mayKeep && d !== 'keep') return fail(`came back in ${away} ms from a prompt and decided ${d}`);
        } else if (d !== 'none') {
          return fail(`a second active decided ${d}`);
        }
        foreground = true;
        leftAt = null;
      }
    }
    // The owner unlocks with the fingerprint whenever Inflow is in front and locked.
    if (foreground && locked && r.int(3) === 0) locked = false;
  }
  return null;
}

test('lock grace: 3000 seeded runs keep every background and return decision inside the 2-minute grace', () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const failure = run(seed, 60);
    if (failure === null) continue;
    let n = 1;
    while (run(seed, n) === null) n++;
    assert.fail(run(seed, n)!);
  }
  reset();
});
