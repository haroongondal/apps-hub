import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Undo and redo as a state machine. record, commit, undo and redo live in app.js, which needs a page to run, so they are read
// out of the file and run against a stand-in for the canvas: the design is one string, an edit changes it and calls record
// (as fabric's object events do), and timers are driven by hand so an Undo or Redo can come inside the 150 ms before an edit
// is committed. The model is a plain linear history (edits under 150 ms apart are one step): Undo steps back one committed or pending edit, Redo steps forward only
// while nothing was edited since, and an edit is never lost.
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const grab = (name) => {
  const m = new RegExp(`\\n(async )?function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`).exec(app);
  assert.ok(m, `app.js has ${name}`);
  return m[0];
};
const state = /\nlet undoStack = \[\], redoStack = \[\], restoring = false, saveTimer;\n/.exec(app);
assert.ok(state, 'app.js keeps undoStack, redoStack, restoring and saveTimer together');
const source = `${state[0]}${['record', 'commit', 'undo', 'redo'].map(grab).join('')}
({ record, commit, undo, redo, get undo_() { return undoStack; }, get redo_() { return redoStack; }, set undo_(v) { undoStack = v; } })`;

function editor() {
  const timers = new Map();
  let next = 1;
  const ctx = {
    design: 'd0', page: 0, cur: 0, loading: false,
    snapshot: () => ctx.design,
    docChanged: () => {},
    $: () => null,
    pageThumb: () => '',
    restoreKeep: async (s, page) => { ctx.design = s; ctx.cur = page; },
    setTimeout: (fn, ms) => { const id = next++; timers.set(id, fn); return id; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  vm.createContext(ctx);
  const api = vm.runInContext(source, ctx);
  api.undo_ = [{ s: ctx.design, page: 0 }];
  const flush = () => { const fns = [...timers.values()]; timers.clear(); for (const fn of fns) fn(); };
  return { ctx, api, flush };
}

function rng(seed) {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

test('undo state machine: Undo and Redo walk a linear history and never lose an edit, even inside the 150 ms before a commit', async () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const r = rng(seed);
    const { ctx, api, flush } = editor();
    // the model: every state the owner made, and how far back Undo has gone
    // edits less than 150 ms apart are one step (a drag or typing), so an edit while one is pending replaces it
    let history = ['d0'], at = 0, edits = 0, pending = false;
    const steps = [];
    for (let step = 0; step < 40; step++) {
      const op = r(10);
      if (op <= 3) {
        ctx.design = `d${++edits}`;
        ctx.cur = r(3);
        api.record();
        if (pending) history = [...history.slice(0, at), ctx.design];
        else { history = [...history.slice(0, at + 1), ctx.design]; at++; }
        pending = true;
        steps.push(`edit ${ctx.design}`);
      } else if (op <= 5) {
        flush();
        pending = false;
        steps.push('wait');
      } else if (op <= 7) {
        await api.undo();
        pending = false;
        if (at > 0) at--;
        steps.push('undo');
      } else {
        await api.redo();
        pending = false;
        if (at < history.length - 1) at++;
        steps.push('redo');
      }
      // an undo stack holds at most 80 states; this walk never reaches that
      assert.equal(ctx.design, history[at], `seed ${seed}: ${steps.join(', ')}`);
    }
  }
});

test('Redo right after an edit (before it is committed) keeps the edit and redoes nothing', async () => {
  const { ctx, api, flush } = editor();
  ctx.design = 'd1'; api.record(); flush();
  await api.undo();
  assert.equal(ctx.design, 'd0');
  ctx.design = 'd2'; api.record();
  await api.redo();
  assert.equal(ctx.design, 'd2', 'the new edit was thrown away by a Redo of the undone one');
  flush();
  await api.undo();
  assert.equal(ctx.design, 'd0');
});
