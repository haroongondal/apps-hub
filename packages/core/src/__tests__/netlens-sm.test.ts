// NetLens core state machines and properties against a fake native binding, checked after every step against the
// AGENTS.md hard rules: sweeps stay in the host's /24 (at most 254 targets, network and broadcast left out) with the
// default ports and 350 ms; an RST (refused) is alive with its RTT; only timeouts and unreachable probes are loss;
// HomeNet's ordered home-watch calls reach native one at a time in the order made and the screen ends on the freshest
// answer; wake sends three packets to the subnet broadcast on port 9 and watches at most a minute.
// On failure the seed and the steps so far are printed.
import test from 'node:test';
import assert from 'node:assert/strict';

import { formatIpv4, parseIpv4 } from '../ipv4.ts';
import { computeSubnetForHost } from '../subnet-calculator.ts';
import { DEFAULT_TCP_PORTS, DEFAULT_TCP_TIMEOUT_MS, TcpScanEngine } from '../tcp-scan-engine.ts';
import { PingEngine, PROBES_PER_HOP } from '../ping-engine.ts';
import { orderHomeWatch, DEFAULT_HOME_WATCH_SETTINGS } from '../home-watch.ts';
import type { HomeWatchBinding, HomeWatchStatus } from '../home-watch.ts';
import { carryPersonTags, isGenericDeviceName } from '../people.ts';
import { wakeAndWatch, WAKE_PORT, WAKE_SENDS, WAKE_WATCH_MS } from '../wake.ts';
import { gen } from './fuzz-kit.ts';
import type { Gen } from './fuzz-kit.ts';
import type { DiscoveredHost, ProbeOutcome, ScanEventName, ScanEventListener } from '../model.ts';
import type { NetLensNativeBinding, TcpScanStartParams } from '../native-binding.ts';

const OUTCOMES: ProbeOutcome[] = ['open', 'refused', 'timeout', 'unreachable'];

function randomIp(g: Gen): string {
  return g.chance(0.7)
    ? `${g.pick([10, 172, 192])}.${g.int(256)}.${g.int(256)}.${g.pick([0, 1, 2, 42, 128, 254, 255, g.int(256)])}`
    : formatIpv4(Math.floor(g.next() * 2 ** 32) >>> 0);
}

// A native module that follows the contract: an RST is reachable with its RTT; it emits each host then onScanComplete.
class FakeNative implements NetLensNativeBinding {
  listeners = new Map<string, Set<(p: unknown) => void>>();
  started: TcpScanStartParams[] = [];
  answers = new Map<string, ProbeOutcome>();
  handshake: (ip: string, port: number, timeoutMs: number) => Promise<{ outcome: ProbeOutcome; rttMs: number | null }> = async () => ({ outcome: 'timeout', rttMs: null });
  gateway: string | null = '192.168.1.1';
  broadcasts: { ip: string; port: number; payload: readonly number[] }[] = [];
  addListener<E extends ScanEventName>(event: E, listener: ScanEventListener<E>) {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener as (p: unknown) => void);
    this.listeners.set(event, set);
    return { remove: () => void set.delete(listener as (p: unknown) => void) };
  }
  emit(event: string, payload: unknown) {
    for (const l of [...(this.listeners.get(event) ?? [])]) l(payload);
  }
  async detectInterface() {
    return { localIp: '192.168.1.20', cidrPrefix: 24, gatewayIp: this.gateway };
  }
  async startTcpScan(params: TcpScanStartParams) {
    this.started.push(params);
    queueMicrotask(() => {
      for (const ip of params.hostIps) {
        const outcome = this.answers.get(ip);
        if (!outcome) continue;
        const reachable = outcome === 'open' || outcome === 'refused';
        const host: DiscoveredHost = { ip, isReachable: reachable, rttMs: reachable ? 3 : null, winningPort: reachable ? params.ports[0] : null, outcome };
        this.emit('onHostDiscovered', host);
      }
      this.emit('onScanComplete', { durationMs: 10, cancelled: false, hostsScanned: params.hostIps.length });
    });
  }
  async stopTcpScan() {}
  async startServiceDiscovery() {}
  async stopServiceDiscovery() {}
  measureTcpHandshake(ip: string, port: number, timeoutMs: number) {
    return this.handshake(ip, port, timeoutMs);
  }
  async resolveHostname() {
    return null;
  }
  async udpRequest() {
    return null;
  }
  async sendUdpBroadcast(ip: string, port: number, payload: readonly number[]) {
    this.broadcasts.push({ ip, port, payload });
  }
  async tcpFetch() {
    return null;
  }
}

test('sweep plans: any host and prefix stays in its /24, at most 254 targets, network and broadcast left out', () => {
  const g = gen(2101);
  for (let i = 0; i < 3000; i++) {
    const host = randomIp(g);
    const prefix = g.pick([0, 8, 16, 22, 23, 24, 25, 30, 31, 32, g.int(33), -1, 33, 24.5, Number.NaN]);
    let plan;
    try {
      plan = computeSubnetForHost(host, prefix);
    } catch (e) {
      assert.ok(!(Number.isInteger(prefix) && prefix >= 0 && prefix <= 32), `${host}/${prefix} threw ${String(e)}`);
      continue;
    }
    const h = parseIpv4(host)!;
    const net = (h & 0xffffff00) >>> 0;
    assert.equal(plan.prefix, 24);
    assert.equal(plan.hosts.length, 254, `${host}/${prefix}`);
    assert.equal(plan.networkIp, formatIpv4(net));
    assert.equal(plan.broadcastIp, formatIpv4((net | 0xff) >>> 0));
    plan.hosts.forEach((ip, k) => assert.equal(parseIpv4(ip), net + 1 + k));
    if ((h & 0xff) !== 0 && (h & 0xff) !== 255) assert.ok(plan.hosts.includes(formatIpv4(h)));
    assert.equal(plan.clamped, prefix !== 24);
  }
});

test('scan engine: every sweep hands native the /24, the default ports and 350 ms, and an RST counts as a host found', async () => {
  for (let seed = 1; seed <= 150; seed++) {
    const g = gen(seed);
    const native = new FakeNative();
    const engine = new TcpScanEngine(native);
    const host = `10.${g.int(256)}.${g.int(256)}.${1 + g.int(254)}`;
    const plan = computeSubnetForHost(host, 24);
    for (const ip of plan.hosts) if (g.chance(0.2)) native.answers.set(ip, g.pick(OUTCOMES));
    const summary = await engine.scanOnce({ originIp: host, requestedPrefix: g.pick([8, 16, 24, 28, 32]) });
    const sent = native.started.at(-1)!;
    assert.deepEqual(sent.hostIps, plan.hosts, `seed ${seed}`);
    assert.deepEqual(sent.ports, DEFAULT_TCP_PORTS);
    assert.equal(sent.timeoutMs, DEFAULT_TCP_TIMEOUT_MS);
    const alive = [...native.answers.values()].filter((o) => o === 'open' || o === 'refused').length;
    assert.equal(summary.hostsFound, alive, `seed ${seed}`);
    assert.equal(summary.byOutcome.refused, [...native.answers.values()].filter((o) => o === 'refused').length);
    // The engine leaves no listener behind for the next sweep.
    assert.equal([...native.listeners.values()].reduce((n, s) => n + s.size, 0), 0);
  }
});

test('ping engine: RST and open probes carry their RTT, only timeouts, unreachables and failed probes are loss', async () => {
  for (let seed = 1; seed <= 300; seed++) {
    const g = gen(seed);
    const native = new FakeNative();
    native.gateway = g.chance(0.8) ? '192.168.1.1' : null;
    const script: { ip: string; port: number; kind: ProbeOutcome | 'throw' | 'null-rtt'; rtt: number }[] = [];
    native.handshake = async (ip, port, timeoutMs) => {
      assert.ok(timeoutMs === 350 || timeoutMs === 1000, `timeout ${timeoutMs}`);
      const kind = g.pick([...OUTCOMES, 'throw', 'null-rtt'] as const);
      const rtt = 1 + g.int(500);
      script.push({ ip, port, kind, rtt });
      if (kind === 'throw') throw new Error('HANDSHAKE_FAILED');
      if (kind === 'null-rtt') return { outcome: 'refused', rttMs: null };
      return { outcome: kind, rttMs: kind === 'open' || kind === 'refused' ? rtt : null };
    };
    let report;
    try {
      report = await new PingEngine(native).pingAll({ sleep: async () => {} });
    } catch (e) {
      assert.fail(`seed ${seed}: one failed probe ended the whole run (${String(e)}) after ${JSON.stringify(script.map((s) => s.kind))}`);
    }
    const hops = native.gateway ? 3 : 2;
    assert.equal(report.hops.length, hops, `seed ${seed}`);
    for (const hop of report.hops) {
      // Hops run side by side, so each one's script is read by its own address.
      const own = script.filter((s) => s.ip === hop.targetIp);
      let k = 0;
      assert.equal(hop.samples.length, PROBES_PER_HOP);
      const rtts: number[] = [];
      for (const s of hop.samples) {
        const want = own[k++];
        const carries = (want.kind === 'open' || want.kind === 'refused');
        assert.equal(s.rttMs, carries ? want.rtt : null, `seed ${seed} sample ${k}: ${want.kind}`);
        // A probe the bridge failed is recorded as unreachable, never as an RST from a live host.
        if (want.kind === 'throw') assert.equal(s.outcome, 'unreachable', `seed ${seed} sample ${k}`);
        if (carries) rtts.push(want.rtt);
      }
      // A port that never answered, beside one that did, is not counted.
      const answering = new Set(own.filter((s) => s.kind === 'open' || s.kind === 'refused').map((s) => s.port));
      const counted = answering.size === 0 ? PROBES_PER_HOP : own.filter((s) => answering.has(s.port)).length;
      assert.equal(hop.metrics.packetLossPct, ((counted - rtts.length) / counted) * 100, `seed ${seed}`);
      assert.equal(hop.metrics.avgRttMs, rtts.length ? rtts.reduce((a, b) => a + b, 0) / rtts.length : null);
    }
    assert.equal(report.hops.flatMap((h) => h.samples).length, script.length, `seed ${seed}`);
  }
});

test('home watch: calls reach native one at a time in the order made, and the screen ends on the freshest answer', async () => {
  for (let seed = 1; seed <= 200; seed++) {
    const g = gen(seed);
    const log: string[] = [];
    let version = 0;
    let running = 0;
    const order: number[] = [];
    const statusAt = (v: number): HomeWatchStatus => ({
      supported: true,
      settings: { ...DEFAULT_HOME_WATCH_SETTINGS, newDeviceHours: v },
      people: [],
      newDevices: [],
      lastCheckAt: v,
    });
    let lastGood = 0;
    const worked: number[] = [];
    const stale: number[] = [];
    // How many calls had been made when native finished each one: those are the later calls its answer must wait for.
    const issuedWhenDone = new Map<number, number>();
    let newestShown = 0;
    const call = (id: number, writes: boolean) => async (): Promise<HomeWatchStatus> => {
      running++;
      if (running !== 1) assert.fail(`seed ${seed}: two native calls at once\n${log.join('\n')}`);
      order.push(id);
      for (let t = g.int(4); t > 0; t--) await Promise.resolve();
      running--;
      issuedWhenDone.set(id, next);
      if (g.chance(0.25)) throw new Error('native failed');
      if (writes) version++;
      lastGood = id;
      worked.push(id);
      return statusAt(version);
    };
    // Calls reach native in the order they were made, so a queue of ids tells native which call it is answering.
    const queue: number[] = [];
    const byQueue = (writes: boolean) => () => call(queue.shift()!, writes)();
    const native: HomeWatchBinding = { getHomeWatch: byQueue(false), setHomeWatch: byQueue(true), syncHome: byQueue(true), markDeviceMine: byQueue(true) };
    const ordered = orderHomeWatch(native);
    const issued: number[] = [];
    let shown: { id: number; status: HomeWatchStatus } | null = null;
    const pending: Promise<void>[] = [];
    const kinds = ['get', 'set', 'sync', 'mine'] as const;
    let next = 1;
    const wrap = (kind: (typeof kinds)[number]) => {
      const id = next++;
      issued.push(id);
      queue.push(id);
      log.push(`${kind} #${id}`);
      const p =
        kind === 'get' ? ordered.getHomeWatch()
        : kind === 'set' ? ordered.setHomeWatch(DEFAULT_HOME_WATCH_SETTINGS, null)
        : kind === 'sync' ? ordered.syncHome({ networkId: 'n', gatewayIp: '192.168.1.1', label: 'l', routerId: 'r', routerUrl: 'u' }, { people: [], known: [] })
        : ordered.markDeviceMine('192.168.1.9');
      pending.push(p.then((s) => {
        if (s !== null) {
          // An answer is shown only while no call made after it has worked: an older one would undo what a newer one saved.
          if (id < newestShown || worked.some((w) => w > id && w < issuedWhenDone.get(id)!)) stale.push(id);
          newestShown = id;
          shown = { id, status: s };
        }
      }, () => {}));
    };
    for (let step = 0; step < 30; step++) {
      wrap(g.pick(kinds));
      for (let t = g.int(6); t > 0; t--) await Promise.resolve();
    }
    await Promise.all(pending);
    assert.deepEqual(order, issued, `seed ${seed}: native order`);
    assert.deepEqual(stale, [], `seed ${seed}: shown after a later call had worked\n${log.join('\n')}`);
    const good = shown as { id: number; status: HomeWatchStatus } | null;
    // The last answer shown is the last call that worked; with none working nothing is shown.
    assert.equal(good?.id ?? 0, lastGood, `seed ${seed}: the screen shows #${good?.id}, the last call that worked was #${lastGood}\n${log.join('\n')}`);
    if (good) assert.equal(good.status.supported && good.status.lastCheckAt, version);
  }
});

test('wake: three packets to the subnet broadcast on port 9, then probes for at most a minute; a cancel stops both', async () => {
  for (let seed = 1; seed <= 200; seed++) {
    const g = gen(seed);
    const native = new FakeNative();
    const prefix = g.pick([8, 16, 20, 24, 25, 30]);
    const localIp = `192.168.${g.int(256)}.${1 + g.int(254)}`;
    let clock = 0;
    const controller = new AbortController();
    const cancelAt = g.chance(0.4) ? g.pick([g.int(700), g.int(70_000)]) : Infinity;
    let probes = 0;
    let atAbort: { sends: number; probes: number } | null = null;
    const answerAt = g.chance(0.5) ? g.int(80_000) : Infinity;
    native.handshake = async () => {
      probes++;
      return { outcome: clock >= answerAt ? g.pick(['open', 'refused'] as const) : 'timeout', rttMs: clock >= answerAt ? 5 : null };
    };
    const result = await wakeAndWatch({
      binding: native,
      mac: 'AA:BB:CC:DD:EE:01',
      iface: { localIp, cidrPrefix: prefix },
      targetIp: '192.168.1.77',
      signal: controller.signal,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        if (clock >= cancelAt && !controller.signal.aborted) {
          controller.abort();
          atAbort = { sends: native.broadcasts.length, probes };
        }
      },
    });
    const ip = parseIpv4(localIp)!;
    const bcast = formatIpv4((ip | (prefix === 0 ? 0xffffffff : (2 ** (32 - prefix) - 1))) >>> 0);
    assert.ok(native.broadcasts.length <= WAKE_SENDS && native.broadcasts.length >= 1, `seed ${seed}`);
    for (const b of native.broadcasts) {
      assert.equal(b.ip, bcast);
      assert.equal(b.port, WAKE_PORT);
      assert.equal(b.payload.length, 102);
    }
    assert.ok(clock <= WAKE_WATCH_MS + 3000 + 2 * 300, `seed ${seed}: watched ${clock} ms`);
    if (result === 'awake') assert.ok(clock >= answerAt);
    if (result === 'no-answer') assert.ok(answerAt > WAKE_WATCH_MS - 3000 || answerAt > clock);
    assert.ok(probes <= Math.ceil(WAKE_WATCH_MS / 3000) * 7);
    // Nothing is sent or probed once the owner cancels, and the answer says so.
    if (atAbort) {
      assert.equal(result, 'cancelled', `seed ${seed}`);
      assert.deepEqual({ sends: native.broadcasts.length, probes }, atAbort, `seed ${seed}`);
    }
  }
});

test('person tags: a tag moves only to the one untagged device seen now with the same non-generic name, never by "<name>\'s" alone', () => {
  const NAMES = ['Saras-iPhone', 'saras-iphone', 'iPhone', 'Galaxy-S21', 'Haroon-PC', "Haroon's iPhone", "Sara's MacBook", 'localhost', null, ''];
  const PEOPLE = ['Sara', 'Haroon', 'sara', null, null];
  for (let seed = 1; seed <= 1500; seed++) {
    const g = gen(seed);
    const devices = Array.from({ length: 2 + g.int(6) }, (_, i) => ({
      id: i + 1, networkId: 'n', identityKey: `k${i}`, lastIp: `192.168.1.${10 + i}`, hostname: g.pick(NAMES), customName: null,
      vendorOrModel: null, openPortsCsv: '', mdnsServicesCsv: '', isTrusted: false, firstSeenAt: 1, lastSeenAt: 1 + g.int(9),
      mdnsName: g.pick(NAMES), friendlyName: null, model: null, netbiosName: null, person: g.pick(PEOPLE), mac: null,
      isNew: false, seenThisScan: g.chance(0.5),
    }));
    const services = new Map(devices.filter(() => g.chance(0.3)).map((d) => [d.lastIp, [g.pick(NAMES) ?? 'x']]));
    const changed = carryPersonTags(devices, services);
    const after = devices.map((d) => changed.find((c) => c.id === d.id) ?? d);
    const tagged = (d: { person: string | null }) => (d.person ?? '').trim() !== '';
    const key = (n: string | null) => (n === null || isGenericDeviceName(n) ? '' : n.trim().toLowerCase());
    for (const [i, d] of after.entries()) {
      const before = devices[i];
      if (d.person === before.person) continue;
      if (tagged(d)) {
        // Gained a tag: it was untagged and seen now, and some row that lost exactly this tag shares a real name with it.
        assert.ok(!tagged(before) && before.seenThisScan, `seed ${seed}: tag put on a tagged or absent row`);
        const froms = devices.filter((o, j) => o.person === d.person && !after[j].person && !o.seenThisScan);
        assert.ok(froms.length > 0, `seed ${seed}: tag from nowhere`);
        const names = [before.hostname, before.mdnsName, ...(services.get(before.lastIp) ?? [])].map(key).filter(Boolean);
        const shares = froms.some((from) => [from.hostname, from.mdnsName].map(key).some((n) => n !== '' && names.includes(n)));
        assert.ok(shares, `seed ${seed}: moved without the same name`);
      } else {
        assert.ok(!before.seenThisScan, `seed ${seed}: took the tag off a device seen now`);
      }
    }
    // A person's tag never lands on two rows from one stale row, and no row receives two tags.
    assert.equal(new Set(changed.filter(tagged).map((d) => d.id)).size, changed.filter(tagged).length);
    assert.equal(changed.filter(tagged).length, changed.filter((d) => !tagged(d)).length, `seed ${seed}`);
  }
});
