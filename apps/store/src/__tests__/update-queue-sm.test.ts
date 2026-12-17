import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InstallStatusName } from 'store-installer';
import { abortQueue, onStatus, resumeQueue, startQueue, type QueueItem, type QueueState, type Step } from '../update-queue.ts';

// Seeded state-machine test of Update all as App.tsx drives it: the install-status listener (a result for the queue's
// current app runs the next step; any other app's result only updates the queue), runStep (a refused start stops the
// queue), and the Update all button resuming a queue paused on a download that finished in the background. The installer
// answers with progress, DOWNLOADED, SUCCESS, failures and cancels; the owner also updates waiting apps from their own rows,
// and stale results arrive late. After every event: no app is installed twice, the order holds (AI hub, Deputy, the rest,
// Store last), nothing starts after the queue stops, and the queue's lists stay disjoint.

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IDS = ['halo', 'store', 'inflow', 'deputy', 'netlens', 'ai-hub', 'clipboard'];
const item = (id: string): QueueItem => ({ id, name: id.toUpperCase(), packageName: `com.haroon.${id}` });
const FAILURES: InstallStatusName[] = ['FAILURE_ABORTED', 'FAILURE_CONFLICT', 'FAILURE_STORAGE', 'FAILURE_VERIFY', 'FAILURE_DOWNLOAD', 'FAILURE_INCOMPATIBLE'];

function play(seed: number) {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  const trace: string[] = [];
  const fail = (what: string): never => assert.fail(`seed ${seed}: ${what}\n  ${trace.slice(-12).join('\n  ')}`);

  const pending = IDS.filter(() => int(3) !== 0).map(item);
  let queue = null as QueueState | null;
  const started: string[] = []; // every hand-off to the installer, in order
  const installed = new Set<string>(); // packages updated (by the queue or their own rows)
  const downloaded = new Map<string, number>(); // DOWNLOADED results per package, each allowing one resume
  const jobs = new Set<string>(); // installs running (one per package: unique work, KEEP)
  let stoppedAt = -1;

  const install = (it: QueueItem): boolean => {
    if (int(12) === 0) return false; // "Allow installs" not on, or the release's key refused
    if (installed.has(it.packageName)) fail(`${it.id} was started again after it updated`);
    const resumes = downloaded.get(it.packageName) ?? 0;
    if (started.filter((s) => s === it.id).length > resumes) fail(`${it.id} was started twice`);
    if (started.includes('store') && it.id !== 'store') fail(`${it.id} started after Store`);
    if (stoppedAt >= 0) fail(`${it.id} started after the queue stopped`);
    started.push(it.id);
    jobs.add(it.packageName);
    trace.push(`start ${it.id}`);
    return true;
  };

  const runStep = (step: Step) => {
    queue = step.finished ? null : step.state;
    if (step.message) stoppedAt = started.length;
    if (!step.start) return;
    if (!install(step.start) && queue) {
      abortQueue(queue, step.start.name, 'Try again from its own button.');
      queue = null;
      stoppedAt = started.length;
    }
  };

  // The onInstallStatus listener.
  const status = (packageName: string, s: InstallStatusName) => {
    trace.push(`${packageName.replace('com.haroon.', '')} ${s}`);
    if (s === 'SUCCESS') installed.add(packageName);
    if (s === 'DOWNLOADED') downloaded.set(packageName, (downloaded.get(packageName) ?? 0) + 1);
    if (s === 'PENDING_USER_ACTION' || s === 'INSTALLING') return;
    const q: QueueState | null = queue;
    const step = q ? onStatus(q, { packageName, status: s, message: null }) : null;
    if (step && q && q.current?.packageName === packageName) return runStep(step);
    if (step) queue = step.state;
  };

  const check = () => {
    const q: QueueState | null = queue;
    if (!q) return;
    const names = [...q.waiting.map((w) => w.name), ...(q.current ? [q.current.name] : [])];
    if (new Set([...names, ...q.done]).size !== names.length + q.done.length) fail(`the queue's lists overlap: ${JSON.stringify(q)}`);
    if (q.waiting.some((w) => installed.has(w.packageName))) fail('an updated app is still waiting');
    if (q.waiting.some((w) => w.id === 'store') && q.waiting[q.waiting.length - 1].id !== 'store') fail('Store is not last');
  };

  runStep(startQueue(pending));
  for (let i = 0; i < 80 && (queue || jobs.size); i++) {
    const q: QueueState | null = queue;
    switch (int(6)) {
      case 0:
      case 1:
      case 2: {
        const pkg = [...jobs][int(Math.max(1, jobs.size))];
        if (!pkg) break;
        const r = int(10);
        if (r < 3) status(pkg, (['PENDING_USER_ACTION', 'INSTALLING'] as const)[int(2)]);
        else {
          jobs.delete(pkg);
          status(pkg, r < 7 ? 'SUCCESS' : r < 8 ? 'DOWNLOADED' : FAILURES[int(FAILURES.length)]);
        }
        break;
      }
      case 3: // the owner updates a waiting app from its own row
        if (q && q.waiting.length) {
          const w = q.waiting[int(q.waiting.length)];
          if (!jobs.has(w.packageName) && !installed.has(w.packageName)) {
            jobs.add(w.packageName);
            trace.push(`row ${w.id}`);
          }
        }
        break;
      case 4: // Update all again: resumes a queue paused on a download that finished in the background
        if (q?.current && !jobs.has(q.current.packageName)) runStep(resumeQueue(q));
        break;
      default: // a late duplicate of an earlier result
        if (installed.size) status([...installed][int(installed.size)], 'SUCCESS');
    }
    check();
  }

  // The first three, in order, whatever was picked: AI hub, then Deputy, then the rest.
  const rank = (id: string) => (id === 'ai-hub' ? 0 : id === 'deputy' ? 1 : id === 'store' ? 3 : 2);
  const firsts = started.filter((id, i) => started.indexOf(id) === i);
  for (let i = 1; i < firsts.length; i++) if (rank(firsts[i]) < rank(firsts[i - 1])) fail(`started out of order: ${firsts}`);
}

test('Update all installs each app at most once, in order, and stops for good', () => {
  for (let seed = 1; seed <= 3000; seed++) play(seed);
});
