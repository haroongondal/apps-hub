/**
 * DnsBenchmark suite (node --test): FR-3 hop 3 (SPEC §5). The benchmark
 * fires N sequential OS-resolver attempts through the native bridge and
 * averages resolveMs over SUCCESSFUL lookups only — failures are recorded
 * as elapsed facts but never pass themselves off as latency credits, and
 * an all-failed benchmark reports resolveMs=null, success=false.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_DNS_ATTEMPTS,
  DEFAULT_DNS_BENCHMARK_HOSTNAME,
  DnsBenchmark,
  freshDnsName,
} from '../dns-benchmark.ts';
import type {
  DnsResolution,
  InterfaceInfo,
  ListenerHandle,
  ScanEventName,
  ScanEventListener,
  TcpHandshakeResult,
} from '../model.ts';
import type { NetLensNativeBinding } from '../native-binding.ts';

interface ResolveScript {
  status: 'resolved' | 'failed' | 'bridge-null';
  durationMs: number;
  addresses?: string[];
}

class FakeBinding implements NetLensNativeBinding {
  detectResult: InterfaceInfo | null = null;
  queue: ResolveScript[] = [];
  shutdownQueue = false;
  resolveCalls: string[] = [];
  handshakeCalls = 0;

  addListener<E extends ScanEventName>(
    event: E,
    _listener: ScanEventListener<E>,
  ): ListenerHandle {
    void event;
    void _listener;
    return { remove: () => {} };
  }

  async detectInterface(): Promise<InterfaceInfo | null> {
    return this.detectResult;
  }

  async measureTcpHandshake(): Promise<TcpHandshakeResult> {
    this.handshakeCalls += 1;
    throw new Error('not scripted in this suite');
  }

  async udpRequest(): Promise<number[] | null> {
    return null;
  }

  async sendUdpBroadcast(): Promise<void> {}

  async tcpFetch(): Promise<string | null> {
    return null;
  }

  async resolveHostname(hostname: string): Promise<DnsResolution | null> {
    this.resolveCalls.push(hostname);
    if (this.shutdownQueue || this.queue.length === 0) return null;
    const script = this.queue.shift() as ResolveScript;
    if (script.status === 'bridge-null') return null;
    return {
      hostname,
      addresses: script.status === 'resolved' ? script.addresses ?? ['93.184.216.34'] : [],
      durationMs: script.durationMs,
      success: script.status === 'resolved',
    };
  }

  async startTcpScan(): Promise<void> {}
  async stopTcpScan(): Promise<void> {}
  async startServiceDiscovery(_timeoutMs: number): Promise<void> {
    void _timeoutMs;
  }
  async stopServiceDiscovery(): Promise<void> {}
}

test('module constants pin the benchmark shape', () => {
  assert.equal(DEFAULT_DNS_BENCHMARK_HOSTNAME, 'example.com');
  assert.equal(DEFAULT_DNS_ATTEMPTS, 3);
});

test('freshDnsName builds a hn- label under the hostname from the random source', () => {
  const zeros = freshDnsName('example.com', () => 0);
  assert.equal(zeros, 'hn-aaaaaaaaaaaa.example.com');
  const top = freshDnsName('example.com', () => 0.999999);
  assert.equal(top, 'hn-999999999999.example.com');
  let n = 0;
  const seq = freshDnsName('example.org', () => (n++ % 36) / 36);
  assert.match(seq, /^hn-[a-z0-9]{12}\.example\.org$/);
  assert.match(freshDnsName('example.com'), /^hn-[a-z0-9]{12}\.example\.com$/);
});

test('one plain check, then three fresh names averaged (NXDOMAIN counts as a round trip)', async () => {
  const binding = new FakeBinding();
  binding.queue = [
    { status: 'resolved', durationMs: 5, addresses: ['93.184.216.34'] }, // plain check, not timed
    { status: 'failed', durationMs: 80 },
    { status: 'failed', durationMs: 40 },
    { status: 'resolved', durationMs: 60, addresses: ['1.2.3.4'] }, // a hijacked answer still times
  ];

  const result = await new DnsBenchmark(binding).benchmark();

  assert.equal(binding.resolveCalls.length, 1 + DEFAULT_DNS_ATTEMPTS);
  assert.equal(binding.resolveCalls[0], 'example.com');
  for (const name of binding.resolveCalls.slice(1)) assert.match(name, /^hn-[a-z0-9]{12}\.example\.com$/);
  assert.equal(new Set(binding.resolveCalls.slice(1)).size, 3, 'every attempt asks a different name');
  assert.equal(result.hostname, 'example.com');
  assert.equal(result.attemptCount, 3);
  assert.deepEqual(result.attemptDurationsMs, [80, 40, 60]);
  assert.equal(result.resolveMs, 60);
  assert.equal(result.success, true);
  assert.deepEqual(result.addresses, ['93.184.216.34'], 'answers come only from the plain check');
});

test('plain check fails ⇒ null resolveMs, success=false, nothing timed', async () => {
  const binding = new FakeBinding();
  binding.queue = [{ status: 'failed', durationMs: 300 }];

  const result = await new DnsBenchmark(binding).benchmark();

  assert.equal(binding.resolveCalls.length, 1);
  assert.equal(result.success, false);
  assert.equal(result.resolveMs, null);
  assert.deepEqual(result.addresses, []);
  assert.equal(result.attemptCount, 1);
  assert.deepEqual(result.attemptDurationsMs, [300]);
});

test('bridge null on the plain check stops quietly', async () => {
  const binding = new FakeBinding();
  const result = await new DnsBenchmark(binding).benchmark();
  assert.equal(result.success, false);
  assert.equal(result.resolveMs, null);
  assert.deepEqual(result.attemptDurationsMs, []);
  assert.equal(binding.resolveCalls.length, 1);
});

test('bridge null on a fresh attempt skips that attempt', async () => {
  const binding = new FakeBinding();
  binding.queue = [
    { status: 'resolved', durationMs: 5, addresses: ['93.184.216.34'] },
    { status: 'bridge-null', durationMs: 0 },
    { status: 'failed', durationMs: 25 },
    { status: 'bridge-null', durationMs: 0 },
  ];
  const result = await new DnsBenchmark(binding).benchmark();
  assert.deepEqual(result.attemptDurationsMs, [25]);
  assert.equal(result.resolveMs, 25);
  assert.equal(result.success, true);
});

test('custom hostname and attempt counts pass straight through', async () => {
  const binding = new FakeBinding();
  binding.queue = [
    { status: 'resolved', durationMs: 5, addresses: ['1.2.3.4'] },
    { status: 'failed', durationMs: 11 },
    { status: 'failed', durationMs: 13 },
  ];

  const result = await new DnsBenchmark(binding).benchmark({ hostname: 'example.org', attempts: 2 });

  assert.equal(binding.resolveCalls[0], 'example.org');
  assert.match(binding.resolveCalls[1], /^hn-[a-z0-9]{12}\.example\.org$/);
  assert.equal(result.hostname, 'example.org');
  assert.equal(result.attemptCount, 2);
  assert.equal(result.resolveMs, 12);
});

test('attempt count floor: zero or negative collapses to one timed attempt', async () => {
  const binding = new FakeBinding();
  binding.queue = [
    { status: 'resolved', durationMs: 5, addresses: ['1.2.3.4'] },
    { status: 'failed', durationMs: 9 },
  ];

  const result = await new DnsBenchmark(binding).benchmark({ attempts: 0 });
  assert.equal(result.attemptCount, 1);
  assert.equal(binding.resolveCalls.length, 2);
});
