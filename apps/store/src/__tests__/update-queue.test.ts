import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UPDATE_ALL_NOTE, abortQueue, canUpdateAll, onStatus, orderQueue, resumeQueue, startQueue, type QueueItem } from '../update-queue.ts';

const item = (id: string): QueueItem => ({ id, name: id.toUpperCase(), packageName: `pkg.${id}` });
const ev = (id: string, status: Parameters<typeof onStatus>[1]['status'], message: string | null = null) => ({ packageName: `pkg.${id}`, status, message });

test('order: AI hub, Deputy, the rest in list order, Store last', () => {
  const ids = ['store', 'halo', 'deputy', 'netlens', 'ai-hub', 'inflow'];
  assert.deepEqual(orderQueue(ids.map((id) => ({ id }))).map((x) => x.id), ['ai-hub', 'deputy', 'halo', 'netlens', 'inflow', 'store']);
});

test('order does not depend on where Deputy and AI hub sit, and keeps the input intact', () => {
  const input = [{ id: 'deputy' }, { id: 'ai-hub' }];
  assert.deepEqual(orderQueue(input).map((x) => x.id), ['ai-hub', 'deputy']);
  assert.deepEqual(input.map((x) => x.id), ['deputy', 'ai-hub']);
});

test('the button needs two or more updates', () => {
  assert.equal(canUpdateAll([]), false);
  assert.equal(canUpdateAll([1]), false);
  assert.equal(canUpdateAll([1, 2]), true);
});

test('runs one at a time and waits for SUCCESS before the next', () => {
  let s = startQueue(['halo', 'store', 'ai-hub'].map(item));
  assert.equal(s.start?.id, 'ai-hub');
  for (const status of ['DOWNLOADED', 'PENDING_USER_ACTION', 'INSTALLING'] as const) {
    const r = onStatus(s.state, ev('ai-hub', status));
    assert.equal(r.start, null);
    assert.equal(r.finished, false);
    s = { ...s, state: r.state };
  }
  s = onStatus(s.state, ev('ai-hub', 'SUCCESS'));
  assert.equal(s.start?.id, 'halo');
  s = onStatus(s.state, ev('halo', 'SUCCESS'));
  assert.equal(s.start?.id, 'store');
  s = onStatus(s.state, ev('store', 'SUCCESS'));
  assert.equal(s.start, null);
  assert.equal(s.finished, true);
  assert.deepEqual(s.state.done, ['AI-HUB', 'HALO', 'STORE']);
});

test('events for another app are ignored', () => {
  const s = startQueue(['deputy', 'halo'].map(item));
  const r = onStatus(s.state, ev('halo', 'SUCCESS'));
  assert.equal(r.start, null);
  assert.equal(r.state.current?.id, 'deputy');
  assert.equal(onStatus(s.state, { packageName: null, status: 'FAILURE', message: null }).state.current?.id, 'deputy');
});

test('a failure stops the queue with a plain message and starts nothing', () => {
  let s = startQueue(['ai-hub', 'deputy', 'halo'].map(item));
  s = onStatus(s.state, ev('ai-hub', 'SUCCESS'));
  const r = onStatus(s.state, ev('deputy', 'FAILURE_STORAGE'));
  assert.equal(r.start, null);
  assert.equal(r.finished, true);
  assert.deepEqual(r.state.waiting, []);
  assert.deepEqual(r.state.done, ['AI-HUB']);
  assert.match(r.message!, /DEPUTY did not update/);
  assert.match(r.message!, /1 other update was not started/);
});

test('a cancel stops the queue and says so', () => {
  const s = startQueue(['ai-hub', 'deputy', 'halo'].map(item));
  const r = onStatus(s.state, ev('ai-hub', 'FAILURE_ABORTED'));
  assert.equal(r.start, null);
  assert.match(r.message!, /you cancelled AI-HUB/);
  assert.match(r.message!, /2 other updates were not started/);
  assert.equal(onStatus(r.state, ev('deputy', 'SUCCESS')).start, null);
});

test('a download failure stops it too, and a failed Store leaves nothing waiting', () => {
  const s = startQueue(['halo', 'store'].map(item));
  const a = onStatus(s.state, ev('halo', 'FAILURE_DOWNLOAD', 'The download stopped.'));
  assert.equal(a.start, null);
  assert.match(a.message!, /Check your connection/);
  const b = onStatus(onStatus(s.state, ev('halo', 'SUCCESS')).state, ev('store', 'FAILURE_BLOCKED'));
  assert.equal(b.finished, true);
  assert.doesNotMatch(b.message!, /not started/);
});

test('an empty queue is finished; abortQueue stops with a message', () => {
  assert.equal(startQueue([]).finished, true);
  const s = startQueue(['halo', 'netlens'].map(item));
  const r = abortQueue(s.state, 'HALO', 'Turn on installs.');
  assert.equal(r.finished, true);
  assert.deepEqual(r.state.waiting, []);
  assert.match(r.message!, /HALO could not start/);
});

test('the note says each Xiaomi app still needs a tap and has no engineering words', () => {
  assert.match(UPDATE_ALL_NOTE, /Xiaomi/);
  assert.match(UPDATE_ALL_NOTE, /tap/);
});

// A download that ends while Store is in the background reports DOWNLOADED and waits for a tap. The queue keeps that app
// as current, so tapping Update all again used to do nothing at all until Store was restarted.
test('a queue paused on a finished background download picks up again from Update all', () => {
  let s = startQueue(['halo', 'inflow'].map(item));
  s = { ...s, ...onStatus(s.state, ev('halo', 'DOWNLOADED')) };
  const r = resumeQueue(s.state);
  assert.equal(r.start?.id, 'halo');
  assert.equal(r.finished, false);
  assert.deepEqual(r.state, s.state);
  const next = onStatus(r.state, ev('halo', 'SUCCESS'));
  assert.equal(next.start?.id, 'inflow');
  assert.equal(resumeQueue({ waiting: [], current: null, done: ['HALO'], stopped: null }).start, null);
});

// Rows keep their own Update button while Update all runs. An app the owner updated that way while it was waiting used to be
// downloaded and installed a second time when the queue reached it, and counted among the updates "not started".
test('an app updated from its own button while it waited is not installed again', () => {
  const s = startQueue(['ai-hub', 'halo', 'inflow'].map(item));
  const own = onStatus(s.state, ev('halo', 'SUCCESS'));
  assert.equal(own.start, null);
  assert.equal(own.state.current?.id, 'ai-hub');
  assert.deepEqual(own.state.waiting.map((x) => x.id), ['inflow']);
  const next = onStatus(own.state, ev('ai-hub', 'SUCCESS'));
  assert.equal(next.start?.id, 'inflow');
  const stop = onStatus(own.state, ev('ai-hub', 'FAILURE_STORAGE'));
  assert.doesNotMatch(stop.message!, /2 other updates/);
  assert.match(stop.message!, /1 other update was not started/);
  // A failure from a waiting app's own button leaves it in the queue: the queue tries it in its turn.
  assert.deepEqual(onStatus(s.state, ev('halo', 'FAILURE_ABORTED')).state.waiting.map((x) => x.id), ['halo', 'inflow']);
});

// Update all used to queue every row marked Update, including ones Install refuses before it starts (an id this Store
// does not know, or a release the server lists with another signing key). The queue stopped there, so with the Store
// ranked last an unknown app blocked the very Store update its row asks for.
test('the Update all plan holds only updates Store can install, by the compiled-in package', async () => {
  const { updatePlan } = await import('../update-queue.ts');
  const { SIGNING_CERT_SHA256 } = await import('@apps-hub/store-manifest');
  const rel = (pkg: string, cert = SIGNING_CERT_SHA256) => ({
    packageName: pkg, versionCode: 9, versionName: '9', minSdk: 26, apkPath: 'x.apk', sha256: 'a'.repeat(64), signingCertSha256: cert, sizeBytes: 1,
  });
  const apps = [
    { id: 'future-app', name: 'Future', changelog: '', android: rel('com.haroon.future') },
    { id: 'halo', name: 'Halo', changelog: '', android: rel('com.haroon.halo', 'b'.repeat(64)) },
    { id: 'inflow', name: 'Inflow', changelog: '', android: rel('com.evil.inflow') },
    { id: 'deputy', name: 'Deputy', changelog: '', android: rel('com.haroon.deputy') },
    { id: 'store', name: 'Store', changelog: '', android: rel('com.haroon.store') },
  ];
  const kinds = ['update', 'update', 'update', 'installed', 'update'] as const;
  const plan = updatePlan(apps, kinds.map((kind) => ({ kind })));
  assert.deepEqual(plan, [
    { id: 'inflow', name: 'Inflow', packageName: 'com.haroon.inflow' },
    { id: 'store', name: 'Store', packageName: 'com.haroon.store' },
  ]);
  assert.equal(canUpdateAll(plan), true);
  assert.equal(startQueue(plan).start?.id, 'inflow');
});
