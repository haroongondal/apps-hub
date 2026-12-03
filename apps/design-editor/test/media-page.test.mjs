// media-ui.js run against a small fake of media.html's DOM: the page loads, and Start queues the job.
// Add music is not on the Mac (its controls were lost in the 8b805458 merge), so no song code is left to break it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const html = read('../media.html');
const script = read('../media-ui.js');

class Node {
  constructor(tag = 'div', attrs = {}) {
    Object.assign(this, { tag, value: '', textContent: '', hidden: false, disabled: false, checked: false, className: '', style: {}, children: [] });
    this.dataset = { ...attrs.dataset };
    this.classList = { toggle() {}, add() {}, remove() {} };
    this.attrs = {};
  }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  append(...kids) { this.children.push(...kids); }
  replaceChildren() { this.children = []; }
  remove() {}
  pause() {}
  addEventListener() {}
  querySelectorAll() { return []; }
}

function fakePage() {
  const byId = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], new Node()]));
  const tools = [...html.matchAll(/<button data-tool="([^"]+)"/g)].map(m => new Node('button', { dataset: { tool: m[1] } }));
  const sections = [...html.matchAll(/<section[^>]*data-tool="([^"]+)"/g)].map(m => new Node('section', { dataset: { tool: m[1] } }));
  const options = new Node();
  return {
    getElementById: id => byId.get(id) ?? null,
    querySelectorAll: sel => (sel === '.tools button' ? tools : sel === '.options section' ? sections : []),
    querySelector: sel => (sel === '.options' ? options : null),
    createElement: tag => new Node(tag),
    tools,
  };
}

const settle = () => new Promise(r => setTimeout(r, 200));

test('the media page loads with no song code, and Start queues a job', async () => {
  for (const file of ['../media.js', '../media-ui.js', '../preload.cjs', '../media.html']) {
    assert.doesNotMatch(read(file), /song|music/i, file);
  }
  const enqueued = [];
  const media = {
    status: async () => ({ ready: true, destinations: [{ id: 'discord', label: 'Discord', bytes: 10e6 }] }),
    queue: async () => [],
    onEvent() {},
    plan: async () => ({ ok: false, reason: 'invalid', detail: 'not planned in this test' }),
    pick: async () => [{ id: 'in-1', name: 'holiday.mp4', bytes: 1e6, durationS: 10, container: 'mp4', tracks: [{ index: 0, kind: 'video', codec: 'h264', width: 1280, height: 720 }] }],
    pickFolder: async () => ({ id: 'out-1', name: 'Exports' }),
    enqueue: async items => { enqueued.push(...items); return items.map((_, i) => `job-${i}`); },
    cancel: async () => {},
  };
  const document = fakePage();
  const context = vm.createContext({ window: { native: { media } }, document, localStorage: { getItem: () => null, setItem() {} }, setTimeout, clearTimeout });
  vm.runInContext(script, context);
  await settle();
  const $ = id => document.getElementById(id);
  assert.equal(typeof $('start').onclick, 'function');
  assert.equal(typeof $('pickFolder').onclick, 'function');
  await $('addFiles').onclick();
  await $('pickFolder').onclick();
  assert.equal($('start').disabled, false);
  await $('start').onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(enqueued)), [{ folderId: 'out-1', spec: { tool: 'size', inputId: 'in-1', targetBytes: 10e6, encoder: 'x264' } }]);
  assert.equal($('plan').textContent, 'Queued 1 job.');
});

test('every element media-ui.js wires at load is in media.html', () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const wired = [...script.matchAll(/^\$\('([^']+)'\)\.\w+\s*=/gm)].map(m => m[1]);
  assert.ok(wired.includes('pickFolder') && wired.includes('start'));
  assert.deepEqual(wired.filter(id => !ids.has(id)), []);
});

test('a screen reader hears which tool is chosen: the chosen tool button is pressed and the others are not', async () => {
  const media = {
    status: async () => ({ ready: true, destinations: [{ id: 'discord', label: 'Discord', bytes: 10e6 }] }),
    queue: async () => [],
    onEvent() {},
    plan: async () => ({ ok: false, reason: 'invalid', detail: 'not planned in this test' }),
  };
  const document = fakePage();
  const context = vm.createContext({ window: { native: { media } }, document, localStorage: { getItem: () => null, setItem() {} }, setTimeout, clearTimeout });
  vm.runInContext(script, context);
  await settle();
  const pressed = () => document.tools.filter(b => b.attrs['aria-pressed'] === 'true').map(b => b.dataset.tool);
  const unset = () => document.tools.filter(b => b.attrs['aria-pressed'] !== 'true' && b.attrs['aria-pressed'] !== 'false').map(b => b.dataset.tool);
  assert.deepEqual(pressed(), ['size']);
  assert.deepEqual(unset(), []);
  for (const b of document.tools) {
    b.onclick();
    assert.deepEqual(pressed(), [b.dataset.tool]);
    assert.deepEqual(unset(), []);
  }
  // Before the script runs, the page itself says the same.
  const marked = [...html.matchAll(/<button data-tool="([^"]+)"[^>]*aria-pressed="(true|false)"/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(marked.filter(([, v]) => v === 'true').map(([t]) => t), ['size']);
  assert.equal(marked.length, document.tools.length);
});

// Wave 27 (E3): the clip times can be set from the player instead of typed.
test('Set start here and Set end here put the player time into the clip fields and replan', async () => {
  const planned = [];
  const media = {
    status: async () => ({ ready: true, destinations: [{ id: 'discord', label: 'Discord', bytes: 10e6 }] }),
    queue: async () => [],
    onEvent() {},
    plan: async spec => { planned.push(spec); return { ok: false, reason: 'invalid', detail: 'not planned in this test' }; },
    thumbs: async () => [],
    pick: async () => [{ id: 'in-1', name: 'holiday.mp4', bytes: 1e6, durationS: 90, container: 'mp4', tracks: [{ index: 0, kind: 'video', codec: 'h264', width: 1280, height: 720 }] }],
  };
  const document = fakePage();
  const context = vm.createContext({ window: { native: { media } }, document, localStorage: { getItem: () => null, setItem() {} }, setTimeout, clearTimeout });
  vm.runInContext(script, context);
  await settle();
  const $ = id => document.getElementById(id);
  await $('addFiles').onclick();
  document.tools.find(b => b.dataset.tool === 'clip').onclick();
  assert.equal($('clipMarks').hidden, true, 'no set buttons before the player shows');
  $('clipPreview').onclick();
  assert.equal($('clipMarks').hidden, false);
  $('clipVideo').currentTime = 65.4;
  $('clipSetStart').onclick();
  $('clipVideo').currentTime = 80;
  $('clipSetEnd').onclick();
  assert.equal($('clipStart').value, '1:05.4');
  assert.equal($('clipEnd').value, '1:20.0');
  await settle();
  const last = planned.at(-1);
  assert.equal(last.tool, 'clip');
  assert.equal(last.startS, 65.4);
  assert.equal(last.endS, 80);
  $('clipVideo').currentTime = Number.NaN;
  $('clipSetStart').onclick();
  assert.equal($('clipStart').value, '1:05.4', 'a player with no time leaves the field alone');
  document.tools.find(b => b.dataset.tool === 'gif').onclick();
  assert.equal($('clipMarks').hidden, true, 'another tool hides the player and its buttons');
});
