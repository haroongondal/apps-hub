/**
 * Wave 7 edge cases: malformed VPN Gate rows, base64 and UTF-8 corners, IPv6, huge configs, and ranking with odd numbers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { decodeBase64Tolerant, utf8DecodeTolerant } from '../base64.ts';
import { pickRelayCandidates } from '../best-relay.ts';
import { computeFitnessScore } from '../fitness.ts';
import { LatencyProber } from '../latency-prober.ts';
import { linesFromByteArray } from '../lines.ts';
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

test('lines: CRLF, lone CR and LF all split once, and a multibyte character is never cut', () => {
  const body = new Uint8Array(Buffer.from('a\r\nب\rc\nd', 'utf8'));
  assert.deepEqual(linesFromByteArray(body), ['a', 'ب', 'c', 'd']);
  assert.deepEqual(linesFromByteArray(new Uint8Array(Buffer.from('\r\n\r\n', 'utf8'))), ['', '']);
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

test('relay candidates skip failed ids and never exceed the attempt cap', () => {
  const nodes: VpnNode[] = [1, 2, 3, 4].map((n) => makeNode({ ip: `203.0.113.${n}` }));
  assert.deepEqual(pickRelayCandidates(nodes, new Set([nodes[0]!.id]), 2).map((n) => n.ip), ['203.0.113.2', '203.0.113.3']);
  assert.deepEqual(pickRelayCandidates(nodes, new Set(), 0), []);
  assert.deepEqual(pickRelayCandidates([], new Set(), 6), []);
});
