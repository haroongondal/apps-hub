/** HomeNet iOS parity: the Swift probe and sweep against the Kotlin twin and the TS contract (AGENTS.md NetLens rules 1-7). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_TCP_PORTS,
  DEFAULT_TCP_TIMEOUT_MS,
  NATIVE_HOST_LIMIT,
  parseDeputyOutcome,
  parseFileResult,
  parseHomeWatchStatus,
} from '@apps-hub/core';

// Swift is not compiled here (no Xcode), so the rules are pinned on its source text.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const IOS = join(ROOT, 'ios');
const KOTLIN = join(ROOT, 'android/src/main/java/expo/modules/netlenscore');
const swiftModule = readFileSync(join(IOS, 'NetlensCoreModule.swift'), 'utf8');
const swiftAll = readdirSync(IOS)
  .filter((name) => name.endsWith('.swift'))
  .map((name) => readFileSync(join(IOS, name), 'utf8'))
  .join('\n');
const kotlinModule = readFileSync(join(KOTLIN, 'NetlensCoreModule.kt'), 'utf8');
const kotlinProbe = readFileSync(join(KOTLIN, 'TcpProbe.kt'), 'utf8');
const tsApi = readFileSync(join(ROOT, 'src/NetlensCoreModule.ts'), 'utf8');

const swiftProbe = swiftModule.slice(swiftModule.indexOf('enum TcpProbeEngine'), swiftModule.indexOf('// MARK: - Module'));
const swiftScan = swiftModule.slice(swiftModule.indexOf('AsyncFunction("startTcpScan")'), swiftModule.indexOf('AsyncFunction("stopTcpScan")'));

function ints(list: string): number[] {
  return list.split(',').map((n) => Number(n.trim()));
}

test('the default probe ports are the same on iOS, Android and in the TS contract', () => {
  const swift = /let defaultProbePorts: \[Int\] = \[([^\]]+)\]/.exec(swiftModule)?.[1];
  const kotlin = /DEFAULT_PORTS: List<Int> = listOf\(([^)]+)\)/.exec(kotlinProbe)?.[1];
  assert.ok(swift && kotlin);
  assert.deepEqual(ints(swift), [...DEFAULT_TCP_PORTS]);
  assert.deepEqual(ints(kotlin), [...DEFAULT_TCP_PORTS]);
  assert.deepEqual([...DEFAULT_TCP_PORTS], [80, 443, 22, 445, 5353, 8080, 62078]);
  assert.equal(DEFAULT_TCP_TIMEOUT_MS, 350);
  // An empty port list means the defaults on both platforms.
  assert.match(swiftScan, /ports\.isEmpty \? defaultProbePorts : ports/);
  assert.match(kotlinModule, /if \(ports\.isEmpty\(\)\) TcpProbe\.DEFAULT_PORTS else ports/);
});

test('the Swift errno classifier: only ECONNREFUSED is a live host, ETIMEDOUT a timeout, the rest offline', () => {
  const body = /static func classifyErrno\(_ code: Int32\) -> ProbeOutcome \{([\s\S]*?)\n  \}/.exec(swiftProbe)?.[1] ?? '';
  const cases = new Map<string, string>();
  for (const m of body.matchAll(/case ([A-Z, ]+):\s*return \.(\w+)/g)) {
    for (const code of m[1].split(',')) cases.set(code.trim(), m[2]);
  }
  assert.equal(cases.get('ECONNREFUSED'), 'refused');
  assert.equal(cases.get('ETIMEDOUT'), 'timeout');
  // Wave 7 fixed Android reading ENETUNREACH as a reset; iOS must never do it either.
  assert.equal(cases.get('EHOSTUNREACH'), 'unreachable');
  assert.equal(cases.get('ENETUNREACH'), 'unreachable');
  assert.deepEqual([...cases].filter(([, outcome]) => outcome === 'refused').map(([code]) => code), ['ECONNREFUSED']);
  assert.match(body, /default:\s*return \.unreachable/, 'an unknown errno is offline, never alive');
  assert.match(swiftProbe, /outcome == \.open \|\| outcome == \.refused/, 'isReachable is open or refused');
});

test('a refused connect keeps its RTT on every Swift path, offline verdicts carry none', () => {
  // Immediate refusal, poll() error and SO_ERROR after poll().
  assert.match(swiftProbe, /elapsedMs: connectErrno == ECONNREFUSED \? elapsedMsSince\(startedAt\) : nil/);
  assert.match(swiftProbe, /elapsedMs: \(outcome == \.open \|\| outcome == \.refused\) \? elapsedMsSince\(startedAt\) : nil/);
  assert.match(swiftProbe, /pollResult == 0 \{\s*return TcpProbeResult\(outcome: \.timeout, elapsedMs: nil/);
  assert.match(swiftProbe, /Darwin\.poll\(&pollDescriptor, 1, CInt\(timeoutMs\)\)/, 'the timeout is the one the caller asked for');
  // The handshake measurement reuses the same probe on both platforms.
  const diag = readFileSync(join(IOS, 'DiagnosticProbes.swift'), 'utf8');
  assert.match(diag, /TcpProbeEngine\.probe\(host: ip, port: port, timeoutMs: timeoutMs\)/);
});

test('the iOS sweep is a fixed pool of at most 64 workers pulling from one shared cursor', () => {
  assert.match(swiftScan, /let workerCount = min\(max\(1, hostIps\.count\), 64\)/);
  assert.match(swiftScan, /let cursor = SweepCursor\(\)/);
  assert.match(swiftScan, /while let index = cursor\.nextIndex\(limit: hostIps\.count\)/);
  assert.equal((swiftScan.match(/TcpProbeEngine\.probe\(/g) ?? []).length, 1, 'probes run only inside the worker loop');
  // The cursor hands out each index once, under its lock.
  assert.match(swiftModule, /func nextIndex\(limit: Int\) -> Int\? \{\s*lock\.lock\(\)\s*defer \{ lock\.unlock\(\) \}/);
  // First answering port wins, like TcpSweepEngine.
  assert.match(swiftScan, /break \/\/ first responsive port wins/);
});

test('no ARP table and no native reverse lookup on iOS', () => {
  for (const banned of [/\/proc\/net\/arp/, /ip neigh/, /RTF_LLINFO/, /NET_RT_FLAGS/, /getnameinfo/, /in-addr\.arpa/]) {
    assert.doesNotMatch(swiftAll, banned);
  }
});

test('the native function set is the same in Swift, Kotlin and the TS contract', () => {
  const names = (src: string) => [...src.matchAll(/AsyncFunction\("(\w+)"\)/g)].map((m) => m[1]).sort();
  const swift = names(swiftModule);
  assert.deepEqual(swift, names(kotlinModule));
  for (const name of swift) assert.match(tsApi, new RegExp(`\\b${name}\\(`), `TS contract is missing ${name}`);
});

test('every iOS "not supported" answer parses to not supported, never to a made-up state', () => {
  for (const name of ['getHomeWatch', 'setHomeWatch', 'syncHomeWatch', 'markDeviceMine', 'proposeDeputyTask', 'saveTextFile', 'pickTextFile']) {
    assert.match(swiftModule, new RegExp(`AsyncFunction\\("${name}"\\)[^\\n]* in\\n\\s*\\["supported": false\\]\\n`), `${name} on iOS`);
  }
  assert.deepEqual(parseHomeWatchStatus({ supported: false }), { supported: false });
  assert.equal(parseDeputyOutcome({ supported: false }), 'not_supported');
  assert.deepEqual(parseFileResult({ supported: false }), { outcome: 'not_supported', text: null });
});

test('NATIVE_HOST_LIMIT is the /24 bound Kotlin re-checks', () => {
  assert.equal(NATIVE_HOST_LIMIT, 256);
  assert.match(readFileSync(join(KOTLIN, 'TcpSweepEngine.kt'), 'utf8'), /check\(hostIps\.size <= 256\)/);
});

test('iOS refuses a sweep list over the /24 bound before any probe, like Android', () => {
  const guard = /guard hostIps\.count <= (\d+) else \{\s*promise\.reject\("TCP_SCAN_FAILED"/.exec(swiftScan);
  assert.ok(guard, 'startTcpScan has no host bound on iOS');
  assert.equal(Number(guard[1]), NATIVE_HOST_LIMIT);
  assert.ok(swiftScan.indexOf(guard[0]) < swiftScan.indexOf('self.tcpScanRunning = true'), 'checked before the scan is marked running');
});

test('an address iOS cannot parse is offline, never a connect to 0.0.0.0 (this phone)', () => {
  const parse = /guard inet_pton\(AF_INET, ip, &sinAddr\) == 1 else \{\s*return TcpProbeResult\(outcome: \.unreachable, elapsedMs: nil/.exec(swiftProbe);
  assert.ok(parse, 'the probe ignores a failed inet_pton');
  assert.ok(swiftProbe.indexOf(parse[0]) < swiftProbe.indexOf('Darwin.connect('), 'checked before the connect');
  assert.doesNotMatch(swiftProbe, /\n\s*inet_pton\(/, 'no unchecked inet_pton left');
});

test('startTcpScan takes its timeout through one rule on both platforms: missing is 350 ms, else clamped to 50..2000', () => {
  const kotlin = { def: /DEFAULT_TIMEOUT_MS = (\d+)/, min: /MIN_TIMEOUT_MS = (\d+)/, max: /MAX_TIMEOUT_MS = (\d+)/ };
  const swift = { def: /let defaultTimeoutMs = (\d+)/, min: /let minTimeoutMs = (\d+)/, max: /let maxTimeoutMs = (\d+)/ };
  const num = (re: RegExp, src: string) => Number(re.exec(src)?.[1]);
  for (const key of ['def', 'min', 'max'] as const) assert.equal(num(swift[key], swiftModule), num(kotlin[key], kotlinProbe), key);
  assert.deepEqual([num(swift.def, swiftModule), num(swift.min, swiftModule), num(swift.max, swiftModule)], [DEFAULT_TCP_TIMEOUT_MS, 50, 2000]);
  // Same shape: null means the default, anything else is clamped.
  assert.match(kotlinProbe, /requested\?\.coerceIn\(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS\) \?: DEFAULT_TIMEOUT_MS/);
  assert.match(swiftModule, /guard let requested else \{ return defaultTimeoutMs \}\s*return min\(max\(requested, minTimeoutMs\), maxTimeoutMs\)/);
  // Both modules accept a missing value and probe only with the checked one.
  assert.match(kotlinModule, /AsyncFunction\("startTcpScan"\) \{ hostIps: List<String>, ports: List<Int>, timeoutMs: Int\?,/);
  assert.match(kotlinModule, /timeoutMs = TcpProbe\.sweepTimeoutMs\(timeoutMs\)/);
  assert.match(swiftScan, /\(hostIps: \[String\], ports: \[Int\], requestedTimeoutMs: Int\?, promise: Promise\)/);
  assert.match(swiftScan, /let timeoutMs = sweepTimeoutMs\(requestedTimeoutMs\)/);
  assert.equal((swiftScan.match(/requestedTimeoutMs/g) ?? []).length, 2, 'the raw value is used only by the rule');
});
