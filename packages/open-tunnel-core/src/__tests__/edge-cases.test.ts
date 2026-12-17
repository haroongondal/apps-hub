/**
 * Wave 7 edge cases: malformed VPN Gate rows, base64 and UTF-8 corners, IPv6, huge configs, and ranking with odd numbers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { decodeBase64Tolerant, utf8DecodeTolerant } from '../base64.ts';
import { pickRelayCandidates } from '../best-relay.ts';
import { computeFitnessScore } from '../fitness.ts';
import { LatencyProber } from '../latency-prober.ts';
import { linesFromByteArray, linesFromBytes } from '../lines.ts';
import { rankWithHistory } from '../relay-memory.ts';
import { decodeConfigBase64, extractRemote, parseVpnGateCsvRow, sanitizeOpenVpnConfig } from '../vpngate.ts';
import { withProbe, type VpnNode } from '../vpn-node.ts';
import { csvRow, makeNode, ovpnConfig } from './fixtures.ts';

const bytes = (...values: number[]) => new Uint8Array(values);
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

test('base64: URL-safe, whitespace and missing padding decode; a stray "=" or non-ASCII letter is refused', () => {
  const text = 'client\n<ca>\n??>>\n</ca>\n';
  const standard = b64(text);
  const urlSafe = standard.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(decodeConfigBase64(urlSafe), text);
  assert.equal(decodeConfigBase64(` ${standard.slice(0, 7)}\r\n\t${standard.slice(7)} `), text);
  assert.equal(decodeConfigBase64(`${standard.replace(/=+$/, '')}====`), text);
  assert.equal(decodeBase64Tolerant('QU=JD'), null);
  assert.equal(decodeBase64Tolerant('QUJDé'), null);
  assert.equal(decodeBase64Tolerant('QUJDR'), null);
  assert.equal(decodeBase64Tolerant('QUJD*'), null);
  assert.deepEqual([...decodeBase64Tolerant('')!], []);
});

test('UTF-8: Urdu, Arabic and emoji survive; broken, overlong and surrogate sequences become U+FFFD', () => {
  const text = 'سرور اردو مرحبا 🚀';
  assert.equal(utf8DecodeTolerant(new Uint8Array(Buffer.from(text, 'utf8'))), text);
  // A cut 4-byte emoji, an overlong "/" and an encoded lone surrogate (ED A0 80) are not UTF-8.
  assert.equal(utf8DecodeTolerant(bytes(0x41, 0xf0, 0x9f, 0x9a)), 'A���');
  assert.equal(utf8DecodeTolerant(bytes(0xc0, 0xaf)), '��');
  assert.equal(utf8DecodeTolerant(bytes(0xe0, 0x80, 0xaf)), '���');
  const surrogate = utf8DecodeTolerant(bytes(0xed, 0xa0, 0x80));
  assert.ok(!/[\uD800-\uDFFF]/.test(surrogate), 'a lone surrogate reached the text');
  assert.equal(surrogate, '���');
  // The highest code point still decodes; one past it does not.
  assert.equal(utf8DecodeTolerant(bytes(0xf4, 0x8f, 0xbf, 0xbf)), '\u{10FFFF}');
  assert.equal(utf8DecodeTolerant(bytes(0xf4, 0x90, 0x80, 0x80)), '����');
});

test('lines: CRLF, lone CR and LF all split once, and a multibyte character is never cut', () => {
  const body = new Uint8Array(Buffer.from('a\r\nب\rc\nd', 'utf8'));
  assert.deepEqual(linesFromByteArray(body), ['a', 'ب', 'c', 'd']);
  assert.deepEqual(linesFromByteArray(new Uint8Array(Buffer.from('\r\n\r\n', 'utf8'))), ['', '']);
});

test('lines: a CRLF cut between two chunks is still one break', async () => {
  async function* chunks(): AsyncIterable<Uint8Array> {
    yield new Uint8Array(Buffer.from('a\r', 'utf8'));
    yield new Uint8Array(Buffer.from('\nb\r', 'utf8'));
    yield new Uint8Array(0);
    yield new Uint8Array(Buffer.from('\n\nc', 'utf8'));
  }
  const lines: string[] = [];
  for await (const line of linesFromBytes(chunks())) lines.push(line);
  assert.deepEqual(lines, ['a', 'b', '', 'c']);
});

test('a row whose message has commas, Urdu and emoji keeps its address, port and config', () => {
  const row = csvRow({ message: 'hello, دنیا, 🚀,,', ovpnConfig: ovpnConfig({ port: 443, proto: 'tcp' }) });
  const node = parseVpnGateCsvRow(row);
  assert.ok(node);
  assert.equal(node.ip, '219.100.37.110');
  assert.equal(node.port, 443);
  assert.equal(node.transportProto, 'tcp');
  assert.match(node.ovpnConfigRaw, /^remote 1\.2\.3\.4 443$/m);
});

test('an IPv6 relay and remote line parse with their port', () => {
  const node = parseVpnGateCsvRow(csvRow({ ip: '2001:db8::7', ovpnConfig: ovpnConfig({ remote: '2001:db8::7', port: 1195 }) }));
  assert.ok(node);
  assert.equal(node.ip, '2001:db8::7');
  assert.equal(node.port, 1195);
  assert.match(node.ovpnConfigRaw, /^remote 2001:db8::7 1195$/m);
  assert.deepEqual(extractRemote('remote 2001:db8::7 443\nproto tcp6\n'), { port: 443, transport: 'tcp' });
});

test('a remote line that names its protocol still gives its port, and its protocol wins over proto', () => {
  assert.deepEqual(extractRemote('proto udp\nremote 1.2.3.4 443 tcp\n'), { port: 443, transport: 'tcp' });
  assert.deepEqual(extractRemote('remote 1.2.3.4 1195 udp\n'), { port: 1195, transport: 'udp' });
  const node = parseVpnGateCsvRow(csvRow({ ovpnConfig: ovpnConfig({ includeRemote: false, legacyDirectives: ['remote 1.2.3.4 443 tcp'] }) }));
  assert.ok(node);
  assert.equal(node.port, 443);
  assert.equal(node.transportProto, 'tcp');
});

test('a row whose remote port no tunnel can use is dropped, not listed', () => {
  for (const port of [0, 65536, 99999]) {
    assert.equal(parseVpnGateCsvRow(csvRow({ ovpnConfig: ovpnConfig({ port }) })), null, `port ${port} was listed`);
  }
  assert.equal(parseVpnGateCsvRow(csvRow({ ovpnConfig: ovpnConfig({ port: 99999999999999999999 as number }) })), null);
  assert.ok(parseVpnGateCsvRow(csvRow({ ovpnConfig: ovpnConfig({ port: 65535 }) })));
  assert.ok(parseVpnGateCsvRow(csvRow({ ovpnConfig: ovpnConfig({ port: 1 }) })));
});

test('a row without an address is dropped: a tunnel cannot start without one', () => {
  assert.equal(parseVpnGateCsvRow(csvRow({ ip: '', ovpnConfig: ovpnConfig() })), null);
  assert.equal(parseVpnGateCsvRow(csvRow({ ip: '   ', ovpnConfig: ovpnConfig() })), null);
});

test('a huge config parses in bounded time and keeps no overlong line', () => {
  const junk = Array.from({ length: 20_000 }, (_, i) => `setenv JUNK${i} ${'x'.repeat(40)}`);
  const longLine = `dev ${'a'.repeat(200_000)}`;
  const config = ovpnConfig({ legacyDirectives: [...junk, longLine] });
  const started = Date.now();
  const node = parseVpnGateCsvRow(csvRow({ ovpnConfig: config }));
  assert.ok(Date.now() - started < 5_000, 'parsing took too long');
  assert.ok(node);
  assert.ok(!node.ovpnConfigRaw.includes('JUNK'));
  assert.ok(node.ovpnConfigRaw.split('\n').every((line) => line.length <= 128 || /^[A-Za-z0-9+/=]+$/.test(line)));
  assert.equal(sanitizeOpenVpnConfig(node.ovpnConfigRaw), node.ovpnConfigRaw);
});

test('fitness stays a finite number for any row the parser accepts', () => {
  for (const uptimeSec of [-1, -5, -1_000_000]) {
    const node = parseVpnGateCsvRow(csvRow({ uptimeSec, ovpnConfig: ovpnConfig() }));
    assert.ok(node);
    assert.ok(Number.isFinite(computeFitnessScore(node)), `uptime ${uptimeSec} gave ${computeFitnessScore(node)}`);
  }
  const extremes = makeNode({ speedBps: Number.MAX_SAFE_INTEGER, numSessions: Number.MAX_SAFE_INTEGER, pingMs: -5, uptimeMs: 0 });
  assert.ok(Number.isFinite(computeFitnessScore(extremes)));
});

test('a relay with a negative uptime cannot scramble the ranking of the others', async () => {
  const odd = makeNode({ ip: '203.0.113.9', uptimeMs: -5_000 });
  const good = makeNode({ ip: '203.0.113.1', speedBps: 900_000_000 });
  const mid = makeNode({ ip: '203.0.113.2', speedBps: 400_000_000 });
  const low = makeNode({ ip: '203.0.113.3', speedBps: 1 });
  const ranked = await new LatencyProber(async () => 50).probeAndScoreNodes([low, odd, mid, good]);
  const order = ranked.map((n) => n.ip).filter((ip) => ip !== odd.ip);
  assert.deepEqual(order, [good.ip, mid.ip, low.ip]);
  const history = rankWithHistory([low, odd, mid, good].map((n) => withProbe(n, { measuredRttMs: 50, fitnessScore: computeFitnessScore(withProbe(n, { measuredRttMs: 50 })) })), [], 0);
  assert.deepEqual(history.map((n) => n.ip).filter((ip) => ip !== odd.ip), [good.ip, mid.ip, low.ip]);
});

test('history ranking keeps relays that answered the probe ahead of ones that did not', async () => {
  // A silent relay with a tiny listed ping scores higher than a far one that answered; the prober puts the one that answered first.
  const silent = makeNode({ ip: '203.0.113.20', pingMs: 1 });
  const far = makeNode({ ip: '203.0.113.21', pingMs: 1 });
  const probed = await new LatencyProber(async (ip) => (ip === far.ip ? 400 : null)).probeAndScoreNodes([silent, far]);
  assert.deepEqual(probed.map((n) => n.ip), [far.ip, silent.ip]);
  assert.ok(probed[1]!.fitnessScore > probed[0]!.fitnessScore);
  // The app ranks that list again with history; with no history at all the order must not change.
  assert.deepEqual(rankWithHistory(probed, [], Date.now()).map((n) => n.ip), [far.ip, silent.ip]);
  // History still moves relays within each group.
  const near = withProbe(makeNode({ ip: '203.0.113.22' }), { measuredRttMs: 30, fitnessScore: 10 });
  const worked = withProbe(makeNode({ ip: '203.0.113.23' }), { measuredRttMs: 30, fitnessScore: 5 });
  const ranked = rankWithHistory([near, worked, probed[1]!], [{ id: worked.id, lastOkMs: 1000, fails: 0, lastFailMs: null, lastRttMs: 30 }], 1000);
  assert.deepEqual(ranked.map((n) => n.ip), [worked.ip, near.ip, silent.ip]);
});

test('relay candidates skip failed ids and never exceed the attempt cap', () => {
  const nodes: VpnNode[] = [1, 2, 3, 4].map((n) => makeNode({ ip: `203.0.113.${n}` }));
  assert.deepEqual(pickRelayCandidates(nodes, new Set([nodes[0]!.id]), 2).map((n) => n.ip), ['203.0.113.2', '203.0.113.3']);
  assert.deepEqual(pickRelayCandidates(nodes, new Set(), 0), []);
  assert.deepEqual(pickRelayCandidates([], new Set(), 6), []);
});

test('a relay that connected recently but missed the TCP probe is not sunk below a failing relay that answered', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = 1_800_000_000_000;
  // UDP-only relay: no TCP listener, so the probe never answers, but it connected yesterday.
  const udpOnly = withProbe(makeNode({ ip: '203.0.113.30', transportProto: 'udp' }), { measuredRttMs: null, fitnessScore: 20 });
  const failing = withProbe(makeNode({ ip: '203.0.113.31' }), { measuredRttMs: 40, fitnessScore: 15 });
  const silent = withProbe(makeNode({ ip: '203.0.113.32' }), { measuredRttMs: null, fitnessScore: 90 });
  const history = [
    { id: udpOnly.id, lastOkMs: now - DAY, fails: 0, lastFailMs: null, lastRttMs: null },
    { id: failing.id, lastOkMs: null, fails: 3, lastFailMs: now - DAY, lastRttMs: null },
  ];
  assert.deepEqual(rankWithHistory([failing, silent, udpOnly], history, now).map((n) => n.ip), [udpOnly.ip, failing.ip, silent.ip]);
  // A success older than the two-week fade no longer counts as answered.
  const stale = [{ ...history[0]!, lastOkMs: now - 15 * DAY }, history[1]!];
  assert.deepEqual(rankWithHistory([failing, silent, udpOnly], stale, now).map((n) => n.ip), [failing.ip, silent.ip, udpOnly.ip]);
});

test('a remote port too big to count exactly is still a port, never mistaken for a missing remote line', () => {
  assert.equal(extractRemote('remote 1.2.3.4 99999999999999999999\n').port! > 65_535, true);
  assert.equal(extractRemote('remote 1.2.3.4 0443\n').port, 443);
  assert.equal(extractRemote('proto udp\n').port, null);
});

test('a remote or proto line inside a certificate block, or split over two lines, is not the endpoint', () => {
  const inBlock = 'client\nproto udp\n<ca>\nremote 9.9.9.9 443 tcp\nproto tcp\n</ca>\nremote 1.2.3.4 1194\n';
  assert.deepEqual(extractRemote(sanitizeOpenVpnConfig(inBlock)), { port: 1194, transport: 'udp' });
  const unclosed = 'client\n<tls-crypt>\nremote 9.9.9.9 443\n';
  assert.equal(extractRemote(sanitizeOpenVpnConfig(unclosed)).port, null);
  const split = 'client\nremote\nnobind 8443\n';
  assert.equal(extractRemote(sanitizeOpenVpnConfig(split)).port, null);
});

test('a row whose address is not an IP literal is dropped: a host name would be looked up outside the tunnel', () => {
  for (const ip of ['219.100.37.1104', 'vpn.example.com', '1.2.3', '1.2.3.4 x', '::1::2', '1:2:3:4:5:6:7:8:9', 'fe80::1%wlan0', '\u0662\u0661\u0669.1.1.1']) {
    assert.equal(parseVpnGateCsvRow(csvRow({ ip, ovpnConfig: ovpnConfig() })), null, ip);
  }
  for (const ip of ['219.100.37.110', '2001:db8::7', '::1', '::ffff:1.2.3.4', '1:2:3:4:5:6:7:8', '2001:DB8::']) {
    assert.equal(parseVpnGateCsvRow(csvRow({ ip, ovpnConfig: ovpnConfig() }))?.ip, ip);
  }
});
