// Seeded state machine over sync: the phone's reference store, a second strongroom-core device and the extension's chrome.storage
// store edit and sync against the real Worker (tools/vault-api over node:sqlite) while the network drops requests, loses replies
// after the server committed, answers 5xx or garbage, a token goes stale, another device races a push, and the owner edits during
// a push. After every step: nothing is pushed in plain text, no device holds a record it cannot open or one nobody wrote, no copy
// or server row goes back to an older edit, a refused token writes nothing and is asked once, and a sync never makes more than a
// bounded number of requests. A clean copy always holds the exact bytes the server stored at its rev, a device never uploads
// bytes the server already holds, reports a conflict only for an entry it changed, and never moves its sync point back (the
// server may answer with an older history). Edits also land while a sync merges. Once the faults stop, every device converges
// on the newest edit of every entry. Prints the seed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fetchTransport, fromBase64, newId, openEntry, randomBytes, sealEntry, SyncAuthError, SyncHttpError, SyncOfflineError, syncOnce,
  SyncRollbackError, toBase64, writeEntries,
} from 'strongroom-core';
import type { Entry, SyncReport, SyncStore } from 'strongroom-core';
import { MemorySyncStore } from 'strongroom-core/src/__tests__/memory-sync-store.ts';
import type { DeviceVault } from '../device-vault.ts';
import { createLocalStore } from '../storage.ts';
import { fakeChrome, newWorld, useChrome } from './sync-world.ts';
import type { World } from './sync-world.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { int, chance: (p: number) => next() < p, pick: <T>(xs: readonly T[]): T => xs[int(xs.length)]! };
}
type Rng = ReturnType<typeof rng>;

const SECRET = 'plain-text-marker';
const GARBAGE = [
  '<html><body>Sign in to the Wi-Fi</body></html>', '', 'null', '[]', '{}', '{"error":"nope"}', '{"revs":"x","latestRev":1}', '{"header":1}',
  '{"header":"x","headerRev":1,"records":{},"latestRev":1,"more":false}', '{"revs":[{"id":1}],"latestRev":"2"}', '{"conflicts":"all"}', '{',
];

type Fault = 'offline' | 'lost' | 'garbage-before' | 'garbage-after' | '5xx' | 'race' | 'edit-during' | 'rollback';
type Device = { name: string; store: SyncStore; token: Uint8Array; faults: number; calls: number; edits: number; fetch: typeof fetch; use(): void };

const noDeviceVault = {} as DeviceVault; // the sync paths of createLocalStore never reach the device vault

async function run(seed: number, steps: number) {
  const r: Rng = rng(seed);
  const world: World = await newWorld();
  const vaultKey = world.phone.vaultKey;
  const goodToken = world.tokens.loginToken;
  let clock = 1_800_000_000_000;
  const writes = new Map<string, Entry[]>(); // every edit ever made to each id, by any device
  const log: string[] = [];
  const fail = (what: string): never => assert.fail(`seed=${seed}: ${what}\n${log.slice(-25).join('\n')}`);
  const pushedBodies: string[] = [];
  const ghost = fetchTransport('https://vault.example', (input, init) => world.serve(new Request(input, init)));
  const history = new Map<string, string>(); // `${id} ${rev}` -> the ciphertext the server stored at that rev
  const stored = (upserts: { id: string; ciphertext: string }[], revs: { id: string; rev: number }[]) => {
    for (const { id, rev } of revs) history.set(`${id} ${rev}`, upserts.find((u) => u.id === id)!.ciphertext);
  };

  const entry = (kind: number): Entry => {
    const at = (clock += 1000);
    if (kind === 0) return { type: 'deleted', updatedAt: at };
    if (kind === 1) return { type: 'note', name: `${SECRET} note ${at}`, text: `${SECRET} ${at}`, updatedAt: at };
    return { type: 'login', name: `${SECRET} ${at}`, username: 'me', password: `${SECRET}-pw-${at}`, sites: [], apps: [], note: '', updatedAt: at };
  };
  const remember = (id: string, e: Entry) => writes.set(id, [...(writes.get(id) ?? []), e]);
  const edit = async (d: Device, id: string, e: Entry) => {
    d.use();
    await writeEntries(d.store, vaultKey, [{ id, entry: e }]);
    remember(id, e);
  };
  const opened = async (d: Device) => {
    d.use();
    const out = new Map<string, { entry: Entry; dirty: boolean }>();
    for (const rec of await d.store.getSyncRecords()) {
      const e = await openEntry(vaultKey, rec.id, rec.sealed);
      if (!e) fail(`${d.name} holds a record it cannot open: ${rec.id}`);
      out.set(rec.id, { entry: e!, dirty: rec.dirty });
    }
    return out;
  };
  const server = async () => {
    const out = new Map<string, Entry>();
    const page = await ghost.pull(goodToken, 0);
    for (const w of page.records) {
      const e = await openEntry(vaultKey, w.id, fromBase64(w.ciphertext));
      if (!e) fail(`the server holds a record that does not open: ${w.id}`);
      out.set(w.id, e!);
    }
    return { rows: out, latestRev: page.latestRev };
  };

  // The Worker as each device sees it, through a network that fails as the step asks.
  let mode: 'clean' | 'faulty' | 'stormy' = 'clean';
  let duringPush: Device | null = null;
  const garbage = (status = 200) => new Response(r.pick(GARBAGE), { status, headers: { 'content-type': 'application/json' } });
  function deviceFetch(d: Device): typeof fetch {
    return async (input, init) => {
      d.calls++;
      const req = new Request(input, init);
      const isPush = req.method === 'POST' && new URL(req.url).pathname === '/v1/records';
      const body = typeof init?.body === 'string' ? init.body : '';
      if (isPush) {
        pushedBodies.push(body);
        const held = new Map((await ghost.pull(goodToken, 0)).records.map((w) => [w.id, w.ciphertext]));
        if (body.includes(SECRET)) fail(`${d.name} pushed plain text`);
        for (const u of JSON.parse(body).upserts as { id: string; ciphertext: string }[]) {
          if (!(await openEntry(vaultKey, u.id, fromBase64(u.ciphertext)))) fail(`${d.name} pushed ${u.id} sealed for another id or key`);
          if (new TextDecoder().decode(fromBase64(u.ciphertext)).includes(SECRET)) fail(`${d.name} pushed readable bytes`);
          if (held.get(u.id) === u.ciphertext) fail(`${d.name} uploaded ${u.id} again although the server already holds those bytes`);
        }
      }
      const faults: Fault[] = ['offline', 'lost', 'garbage-before', 'garbage-after', '5xx'];
      if (isPush) faults.push('race', 'race', 'edit-during');
      else faults.push('rollback');
      const fault = mode === 'stormy' && isPush ? 'race' : mode === 'faulty' && r.chance(0.45) ? r.pick(faults) : null;
      if (fault) {
        d.faults++;
        log.push(`  ${req.method} ${new URL(req.url).pathname} ${fault}`);
      }
      if (fault === 'offline') throw new TypeError('fetch failed');
      if (fault === '5xx') return new Response(r.chance(0.5) ? '{"error":"The vault server failed. Try again later."}' : '<h1>502 Bad Gateway</h1>', { status: r.pick([500, 502, 503]) });
      if (fault === 'garbage-before') return garbage(r.chance(0.8) ? 200 : 409);
      if (fault === 'race') {
        // Another device changes one of the pushed entries first, with a newer edit, through its own good push.
        const ups = JSON.parse(body).upserts as { id: string }[];
        const id = r.pick(ups).id;
        const now = (await ghost.pull(goodToken, 0)).records.find((w) => w.id === id);
        const e = entry(r.int(3));
        const up = { id, baseRev: now?.rev ?? 0, ciphertext: toBase64(await sealEntry(vaultKey, id, e)) };
        const res = await ghost.push(goodToken, { upserts: [up] });
        if ('conflicts' in res) fail('the racing device could not push');
        else stored([up], res.revs);
        remember(id, e);
      }
      if (fault === 'edit-during') {
        const mine = [...(await opened(d)).keys()];
        if (mine.length) {
          duringPush = d;
          d.edits++;
          await edit(d, r.pick(mine), entry(r.int(3)));
          d.use();
        }
      }
      const res = await world.serve(req);
      if (isPush && res.status === 200) stored(JSON.parse(body).upserts, (await res.clone().json()).revs);
      if (fault === 'lost') throw new TypeError('the connection closed before the reply');
      if (fault === 'garbage-after' && isPush && res.status === 200 && r.chance(0.5)) {
        // Well formed, but the revs are not whole numbers: the push landed, yet nothing may be marked as uploaded at them.
        const j = await res.json();
        return Response.json({ revs: j.revs.map((x: { id: string; rev: number }) => ({ id: x.id, rev: r.pick([String(x.rev), x.rev + 0.5, null, -x.rev, x.rev + 1000, 0]) })), latestRev: j.latestRev });
      }
      if (fault === 'garbage-after') return garbage();
      if (fault === 'rollback') {
        // A server restored from an older backup: its history, or its header, is behind what this device already holds.
        const since = Number(new URL(req.url).searchParams.get('since'));
        const j = await res.json();
        if (since > 0 && r.chance(0.7)) return Response.json({ ...j, records: [], latestRev: since - 1 - r.int(since), more: false });
        return Response.json(j.headerRev > 0 ? { ...j, headerRev: j.headerRev - 1 } : j);
      }
      return res;
    };
  }

  const device = (name: string, store: SyncStore, use = () => {}): Device => ({ name, store, token: goodToken, faults: 0, calls: 0, edits: 0, fetch, use });
  const phone = device('phone', world.phone.store);
  const tablet = device('tablet', new MemorySyncStore());
  const chromeWorld = fakeChrome();
  useChrome(chromeWorld);
  const browser = device('extension', createLocalStore(noDeviceVault), () => useChrome(chromeWorld));
  const devices = [phone, tablet, browser];
  const header = (await world.phone.store.getHeader()) ?? fail('the phone has no header');
  const { headerRev } = await world.phone.store.getSyncMeta();
  await tablet.store.applyPull({ header, headerRev, records: [], quarantine: [], rebase: [], lastRev: 0 });
  browser.use();
  await browser.store.applyPull({ header, headerRev, records: [], quarantine: [], rebase: [], lastRev: 0 });
  for (const d of devices) d.fetch = deviceFetch(d);

  // The owner saves an entry while a sync merges: between the sync reading the records and writing what it pulled.
  const merging = (d: Device): SyncStore =>
    Object.assign(Object.create(d.store) as SyncStore, {
      applyPull: async (p: Parameters<SyncStore['applyPull']>[0]) => {
        if (mode === 'faulty' && r.chance(0.25)) {
          // Mostly an entry this very pull is about to write, so the save and the pull meet.
          const ids = p.records.length && r.chance(0.7) ? p.records.map((x) => x.id) : [...(await opened(d)).keys()];
          if (ids.length) {
            d.edits++;
            log.push(`  ${d.name} saves while the sync merges`);
            await edit(d, r.pick(ids), entry(r.int(3)));
          }
        }
        d.use();
        return d.store.applyPull(p);
      },
    });
  const sync = async (d: Device, token = d.token): Promise<SyncReport | Error> => {
    d.use();
    d.calls = 0;
    try {
      return await syncOnce({ store: merging(d), transport: fetchTransport('https://vault.example', d.fetch), vaultKey, token });
    } catch (e) {
      if (e instanceof SyncOfflineError || e instanceof SyncHttpError) return e;
      if (e instanceof SyncRollbackError && d.faults > 0) return e;
      return fail(`${d.name}'s sync threw ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : String(e)}`);
    } finally {
      d.use();
      // Four rounds at most (three retries), each one pull page and one push chunk.
      if (d.calls > 8) fail(`${d.name}'s sync made ${d.calls} requests`);
    }
  };

  const seen = new Map<string, number>(); // `${device} ${id}` (or `server ${id}`) -> newest updatedAt seen there
  const lastRevs = new Map<string, number>();
  const latest = (id: string) => Math.max(...(writes.get(id) ?? []).map((e) => e.updatedAt));
  async function invariants() {
    for (const d of devices) {
      for (const [id, { entry: e }] of await opened(d)) {
        if (!(writes.get(id) ?? []).some((w) => JSON.stringify(w) === JSON.stringify(e))) fail(`${d.name} holds an entry for ${id} that nobody wrote`);
        const key = `${d.name} ${id}`;
        if (e.updatedAt < (seen.get(key) ?? 0)) fail(`${d.name}'s ${id} went back from ${seen.get(key)} to ${e.updatedAt}`);
        seen.set(key, e.updatedAt);
      }
      d.use();
      for (const rec of await d.store.getSyncRecords()) {
        if (!rec.dirty && history.get(`${rec.id} ${rec.rev}`) !== toBase64(rec.sealed)) fail(`${d.name}'s clean ${rec.id} at rev ${rec.rev} is not what the server stored there`);
      }
      const meta = await d.store.getSyncMeta();
      if (meta.headerRev !== headerRev) fail(`${d.name}'s header rev moved to ${meta.headerRev}`);
      if (meta.lastRev < (lastRevs.get(d.name) ?? 0)) fail(`${d.name}'s sync point went back from ${lastRevs.get(d.name)} to ${meta.lastRev}`);
      lastRevs.set(d.name, meta.lastRev);
      if ((await d.store.getQuarantine()).length) fail(`${d.name} quarantined a record although every stored row opens`);
    }
    const s = await server();
    for (const [id, e] of s.rows) {
      if (!(writes.get(id) ?? []).some((w) => JSON.stringify(w) === JSON.stringify(e))) fail(`the server holds an entry for ${id} that nobody wrote`);
      const key = `server ${id}`;
      if (e.updatedAt < (seen.get(key) ?? 0)) fail(`the server's ${id} went back from ${seen.get(key)} to ${e.updatedAt}`);
      seen.set(key, e.updatedAt);
    }
    for (const d of devices) {
      d.use();
      if ((await d.store.getSyncMeta()).lastRev > s.latestRev) fail(`${d.name} is ahead of the server`);
    }
  }

  const counts = { synced: 0, failed: 0, conflicts: 0, stale: 0, faults: 0, stormy: 0 };
  for (let step = 0; step < steps; step++) {
    const d = r.pick(devices);
    const kind = r.int(10);
    if (kind < 4) {
      const mine = [...(await opened(d)).keys()];
      const id = mine.length && r.chance(0.7) ? r.pick(mine) : newId();
      const e = entry(r.int(4));
      log.push(`${step} ${d.name} edits ${id.slice(-4)} -> ${e.type}@${e.updatedAt}`);
      await edit(d, id, e);
    } else if (kind === 4) {
      // A token from before a password change elsewhere: refused once, and nothing on the device changes.
      log.push(`${step} ${d.name} syncs with a stale token`);
      d.use();
      const before = JSON.stringify([await d.store.getSyncRecords(), await d.store.getSyncMeta(), await d.store.getQuarantine()], (_k, v) => (v instanceof Uint8Array ? toBase64(v) : v));
      mode = 'clean';
      d.use();
      d.calls = 0;
      await assert.rejects(syncOnce({ store: d.store, transport: fetchTransport('https://vault.example', d.fetch), vaultKey, token: randomBytes(32) }), SyncAuthError, `seed=${seed}`);
      d.use();
      const after = JSON.stringify([await d.store.getSyncRecords(), await d.store.getSyncMeta(), await d.store.getQuarantine()], (_k, v) => (v instanceof Uint8Array ? toBase64(v) : v));
      if (before !== after) fail(`${d.name} changed after a refused token`);
      if (d.calls !== 1) fail(`${d.name} asked ${d.calls} times with a refused token`);
      counts.stale++;
    } else {
      mode = kind < 8 ? 'faulty' : kind === 8 || r.chance(0.5) ? 'clean' : 'stormy';
      if (mode === 'stormy') {
        // Another device wins every push: after three retries the sync gives up instead of trying for ever.
        for (let i = 0; i < 4; i++) await edit(d, newId(), entry(2));
      }
      d.faults = 0;
      d.edits = 0;
      duringPush = null;
      d.use();
      const dirtyBefore = (await d.store.getSyncRecords()).filter((x) => x.dirty).length;
      log.push(`${step} ${d.name} syncs (${mode})`);
      const res = await sync(d);
      if (res instanceof Error) {
        log.push(`  -> ${res.constructor.name}: ${res.message}`);
        counts.failed++;
        if (d.faults === 0 && mode !== 'stormy') fail(`${d.name}'s sync failed with no fault: ${res.message}`);
        if (mode === 'stormy') {
          if (!(res instanceof SyncHttpError && res.status === 409)) fail(`${d.name}'s stormy sync ended with ${res.message}`);
          counts.stormy++;
        }
      } else {
        log.push(`  -> ${JSON.stringify(res)}`);
        counts.synced++;
        counts.conflicts += res.conflicts;
        if (dirtyBefore + d.edits === 0 ? res.conflicts > 0 : res.conflicts > 4 * (dirtyBefore + d.edits)) fail(`${d.name} reported ${res.conflicts} conflicts with ${dirtyBefore} entries waiting and ${d.edits} saved during the sync`);
        if (mode === 'stormy') fail(`${d.name}'s sync went through although every push lost a race`);
        if (res.blocked || res.quarantined) fail(`${d.name} blocked or quarantined a record`);
      }
      counts.faults += d.faults;
      mode = 'clean';
    }
    await invariants();
  }

  // The network heals: a few clean rounds settle everything, and every copy holds the newest edit of every entry.
  mode = 'clean';
  for (let round = 0; ; round++) {
    let moved = 0;
    for (const d of devices) {
      const res = await sync(d);
      if (res instanceof Error) fail(`${d.name}'s clean sync failed: ${res.message}`);
      moved += (res as SyncReport).pushed + (res as SyncReport).pulled;
    }
    await invariants();
    if (moved === 0) break;
    if (round >= 4) fail('the devices did not settle in five clean rounds');
  }
  const s = await server();
  for (const d of devices) {
    const mine = await opened(d);
    assert.deepEqual([...mine.keys()].sort(), [...s.rows.keys()].sort(), `seed=${seed}: ${d.name} holds other ids than the server`);
    for (const [id, { entry: e, dirty }] of mine) {
      if (dirty) fail(`${d.name}'s ${id} is still waiting to upload`);
      if (JSON.stringify(e) !== JSON.stringify(s.rows.get(id))) fail(`${d.name}'s ${id} differs from the server`);
    }
  }
  for (const [id, e] of s.rows) if (e.updatedAt !== latest(id)) fail(`the server kept ${id} at ${e.updatedAt}, not the newest edit ${latest(id)}`);
  if (pushedBodies.some((b) => b.includes(SECRET))) fail('plain text went out');
  return counts;
}

test('three devices edit and sync through drops, lost replies, garbage, stale tokens and races, and converge on the newest edits', async () => {
  const total = { synced: 0, failed: 0, conflicts: 0, stale: 0, faults: 0, stormy: 0 };
  for (let seed = 1; seed <= 26; seed++) {
    const c = await run(seed, 40);
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += c[k];
  }
  // The run is only worth something if every kind of step happened.
  for (const k of Object.keys(total) as (keyof typeof total)[]) assert.ok(total[k] > 20, `only ${total[k]} ${k}: ${JSON.stringify(total)}`);
});

// A pull reply with rows this device cannot read (not base64, over the size limit, sealed for another id or under another key,
// cut short) never overwrites the local copy, is never uploaded over in the same sync, and is kept aside; the readable rows of the
// same reply still land. A later sync still never uploads over them, since the server holds a version this device could not read.
test('bad rows in a pull never overwrite a local entry and are never uploaded over', async () => {
  let quarantined = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r = rng(seed * 7919);
    const world = await newWorld();
    const vaultKey = world.phone.vaultKey;
    const token = world.tokens.loginToken;
    const at = 1_900_000_000_000 + seed * 1_000_000;
    const ids = Array.from({ length: 2 + r.int(5) }, () => newId());
    const login = (n: number): Entry => ({ type: 'login', name: `${SECRET} ${n}`, username: 'me', password: 'pw', sites: [], apps: [], note: '', updatedAt: at + n });
    for (const [i, id] of ids.entries()) await writeEntries(world.phone.store, vaultKey, [{ id, entry: login(i) }]);
    let bad = new Map<string, string>();
    const pushed: string[] = [];
    const t = fetchTransport('https://vault.example', async (input, init) => {
      const req = new Request(input, init);
      if (req.method === 'POST') for (const u of JSON.parse(String(init?.body)).upserts as { id: string }[]) pushed.push(u.id);
      const res = await world.serve(req);
      if (req.method !== 'GET' || !bad.size) return res;
      const page = await res.json();
      // The newest revs the server gave out (to filler rows), so each bad row is the newest for its id and the next pull goes on from there.
      [...bad].forEach(([id, ciphertext], i) => page.records.push({ id, rev: page.latestRev - i, ciphertext, updatedAt: at }));
      return new Response(JSON.stringify(page), { status: 200 });
    });
    const sync = () => syncOnce({ store: world.phone.store, transport: t, vaultKey, token });
    await sync();
    // Local edits waiting to upload, and a readable newer row from another device, ride along with the bad rows.
    const dirty = ids.filter(() => r.chance(0.5));
    for (const id of dirty) await writeEntries(world.phone.store, vaultKey, [{ id, entry: login(100 + ids.indexOf(id)) }]);
    const other = newId();
    await world.transport.push(token, { upserts: [{ id: other, baseRev: 0, ciphertext: toBase64(await sealEntry(vaultKey, other, login(500))) }] });
    const victims = ids.filter(() => r.chance(0.6)).concat(r.chance(0.5) ? [newId()] : []);
    for (const _ of victims) {
      const filler = newId();
      await world.transport.push(token, { upserts: [{ id: filler, baseRev: 0, ciphertext: toBase64(await sealEntry(vaultKey, filler, login(700))) }] });
    }
    const elsewhere = randomBytes(32);
    for (const id of victims) {
      const good = toBase64(await sealEntry(vaultKey, ids.find((x) => x !== id) ?? other, login(900)));
      bad.set(id, r.pick([
        '!!not base64!!', 'A'.repeat(90_004), good, toBase64(await sealEntry(elsewhere, id, login(901))),
        toBase64((await sealEntry(vaultKey, id, login(902))).slice(0, 40)), toBase64(randomBytes(60)), '',
      ]));
    }
    const before = new Map((await world.phone.store.getSyncRecords()).map((x) => [x.id, toBase64(x.sealed)]));
    pushed.length = 0;
    const res = await sync();
    bad = new Map();
    const after = new Map((await world.phone.store.getSyncRecords()).map((x) => [x.id, toBase64(x.sealed)]));
    for (const id of victims) {
      assert.equal(after.get(id), before.get(id), `seed=${seed}: ${id} was overwritten by a bad row`);
      assert.ok(!pushed.includes(id), `seed=${seed}: ${id} was uploaded over a row this device could not read`);
    }
    assert.ok(after.has(other), `seed=${seed}: the readable row did not land`);
    for (const id of dirty.filter((x) => !victims.includes(x))) assert.ok(pushed.includes(id), `seed=${seed}: ${id} did not upload`);
    assert.equal(res.blocked >= victims.length, true, `seed=${seed}: ${res.blocked} blocked for ${victims.length} bad rows`);
    quarantined += res.quarantined;
    // The next sync, with nothing bad in it, still leaves the waiting edits of those entries alone.
    pushed.length = 0;
    const again = await sync();
    const waiting = dirty.filter((x) => victims.includes(x));
    for (const id of waiting) assert.ok(!pushed.includes(id), `seed=${seed}: ${id} was uploaded over a quarantined server version`);
    assert.ok(again.blocked >= waiting.length, `seed=${seed}: ${again.blocked} blocked for ${waiting.length} waiting edits`);
    for (const [id, s] of after) assert.ok(await openEntry(vaultKey, id, fromBase64(s)), `seed=${seed}: ${id} no longer opens`);
  }
  assert.ok(quarantined > 40, `only ${quarantined} rows quarantined`);
});
