/** TunnelWall iOS parity: the module pod, the shared hand-off and the packet tunnel against Kotlin and the TS contract. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OPEN_TUNNEL_ERROR_CODES } from '../index.ts';

// Swift is not compiled here (no Xcode), so the rules are pinned on its source text.
const NATIVE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP_ROOT = join(NATIVE_ROOT, '..', '..');
const KOTLIN_ROOT = join(NATIVE_ROOT, 'android/src/main/java/expo/modules/opentunnelnative');
const swiftModule = readFileSync(join(NATIVE_ROOT, 'ios/OpenTunnelNativeModule.swift'), 'utf8');
const swiftShared = readFileSync(join(NATIVE_ROOT, 'ios/OpenTunnelShared.swift'), 'utf8');
const swiftProvider = readFileSync(join(APP_ROOT, 'ios/OpenTunnelPacketTunnel/PacketTunnelProvider.swift'), 'utf8');
const kotlinModule = readFileSync(join(KOTLIN_ROOT, 'OpenTunnelNativeModule.kt'), 'utf8');
const kotlinPayload = readFileSync(join(KOTLIN_ROOT, 'VpnPayload.kt'), 'utf8');
const tsVpngate = readFileSync(join(APP_ROOT, '..', '..', 'packages/open-tunnel-core/src/vpngate.ts'), 'utf8');

const section = (src: string, from: string, to: string): string => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

test('the protocol sniff is the same in Swift, Kotlin and open-tunnel-core (AGENTS rule 1)', () => {
  const ts = /const PROTO_LINE = \/(.+)\/im;/.exec(tsVpngate)?.[1];
  const kotlin = /Regex\(\s*"""(.+)"""/.exec(kotlinPayload)?.[1];
  const swift = /pattern: "(.+)",\s*options: \[\.caseInsensitive, \.anchorsMatchLines\]/.exec(swiftShared)?.[1]?.replaceAll('\\\\', '\\');
  assert.ok(ts && kotlin && swift);
  // Only the capture group differs: TS reads the transport from it.
  assert.equal(ts.replace('(tcp4?', '(?:tcp4?'), kotlin);
  assert.equal(swift, kotlin);
  const detect = section(swiftShared, 'public static func detect', '\n  }\n}');
  assert.match(detect, /lower\.contains\("\[interface\]"\) && lower\.contains\("privatekey"\) \{\s*return \.wireguard/);
  assert.match(detect, /if lower\.contains\("<ca>"\) \|\| hasProtoLine \{\s*return \.openvpn/);
  assert.match(detect, /return \.wireguard\s*$/);
  // Both sides refuse a payload whose sniff disagrees with what it declares.
  assert.match(swiftModule, /guard sniffed == normalized\.protocolKind else/);
  assert.match(swiftProvider, /guard sniffed == stored\.protocolKind else/);
});

test('every Swift error code is one the TS contract knows, with the Kotlin spelling', () => {
  const swiftCodes = [...section(swiftModule, 'private enum ErrorCode', '\n}').matchAll(/= "(ERR_\w+)"/g)].map((m) => m[1]);
  const known = new Set<string>(Object.values(OPEN_TUNNEL_ERROR_CODES));
  assert.ok(swiftCodes.length >= 8);
  for (const code of swiftCodes) assert.ok(known.has(code), `${code} is not in OPEN_TUNNEL_ERROR_CODES`);
  for (const code of swiftCodes.filter((c) => c !== 'ERR_ENGINE_UNAVAILABLE' && c !== 'ERR_AUTH_FAILED')) {
    assert.match(kotlinModule, new RegExp(`"${code}"`), `${code} is not spelled the same in Kotlin`);
  }
});

test('Swift and Kotlin declare the same native functions', () => {
  const names = (src: string) => [...src.matchAll(/AsyncFunction\("(\w+)"\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(names(swiftModule), names(kotlinModule));
});

test('the iOS config parser rejects with the Kotlin texts', () => {
  const kotlin = new Set([...kotlinModule.matchAll(/ConfigParseResult\.Invalid\("([^"$]+)"\)/g)].map((m) => m[1]));
  const swift = [...section(swiftModule, 'enum ConfigParser', '// MARK: - Bridge outcome').matchAll(/\.invalid\("([^"\\]+)"\)/g)].map((m) => m[1]);
  assert.ok(swift.length >= 9);
  for (const message of swift) assert.ok(kotlin.has(message), `Swift text "${message}" is not a Kotlin one`);
});

test('the kill switch uses the OS on iOS and never a bypass (AGENTS rule 3)', () => {
  const start = section(swiftModule, 'func start(config:', '// MARK: Stop');
  assert.match(start, /protocolConfig\.includeAllNetworks = config\.enableKillSwitch/);
  assert.match(start, /manager\.onDemandRules = \[NEOnDemandRuleConnect\(\)\]/);
  assert.match(start, /manager\.isOnDemandEnabled = config\.enableKillSwitch/);
  for (const src of [swiftModule, swiftShared, swiftProvider]) assert.doesNotMatch(src, /allowBypass|excludeLocalNetworks = true/);
  // Stop turns on-demand off first, or the connect rule would bring the tunnel straight back.
  assert.match(section(swiftModule, 'func stop(completion:', '// MARK: Status'), /manager\.isOnDemandEnabled = false\s*manager\.saveToPreferences/);
});

test('keys and config text never reach the VPN preferences or a log', () => {
  const providerConfig = /protocolConfig\.providerConfiguration = \[([\s\S]*?)\]/.exec(swiftModule)?.[1] ?? '';
  assert.ok(providerConfig);
  assert.doesNotMatch(providerConfig, /configText|privateKey|dnsServers/i);
  for (const src of [swiftModule, swiftShared, swiftProvider]) assert.doesNotMatch(src, /\bprint\(|\bos_log\(|Logger\(/);
  // The extension logs through SafeLog only, with fixed text.
  const logs = [...swiftProvider.matchAll(/SafeLog\.log\(("[^"]*")\)/g)].map((m) => m[1]);
  assert.equal(logs.length, (swiftProvider.match(/SafeLog\.log\(/g) ?? []).length, 'every SafeLog call takes one literal');
  for (const line of logs) assert.doesNotMatch(line, /configText|stored|handoff/);
  assert.equal((swiftProvider.match(/NSLog\(/g) ?? []).length, 1, 'NSLog only inside SafeLog');
  // The extension never fetches anything (AGENTS rule 2): no URLSession and no catalogue decoding.
  assert.doesNotMatch(swiftProvider, /URLSession|base64EncodedString|Data\(base64Encoded/);
});

test('a relay probe measures only a finished connect, like the Kotlin NativeTcpProbe', () => {
  const probe = section(swiftModule, 'enum NativeTcpProbe', '// MARK: - Module');
  assert.match(probe, /case \.ready:\s*finish\(elapsedMs\(\)\)/);
  assert.match(probe, /case \.failed, \.cancelled:\s*\/\/[^\n]*\n\s*finish\(nil\)/);
  assert.match(probe, /queue\.asyncAfter\(deadline: deadline\) \{\s*finish\(nil\)/);
  assert.match(swiftModule, /guard \(1 \.\.\. 15000\)\.contains\(timeoutMs\)/);
});

test('stop keeps the App Group hand-off only when it is a usable kill-switch config', () => {
  const stop = section(swiftModule, 'func stop(completion:', '// MARK: Status');
  const release = /switch SharedPayload\.readActiveConfig\(\) \{([\s\S]*?)\n      \}/.exec(stop)?.[1] ?? '';
  assert.match(release, /case let \.success\(handoff\) where handoff\.enableKillSwitch:\s*break/);
  // Stale (over 10 minutes), oversized and unreadable hand-offs are cleared too: the extension refuses them anyway.
  assert.match(release, /default:\s*SharedPayload\.clearActiveConfig\(\)/);
  assert.doesNotMatch(release, /case \.failure|\.failure:/, 'a failed read must not keep the config text');
  assert.match(swiftShared, /case \.stale:[\s\S]*?older than 10 minutes/);
});
