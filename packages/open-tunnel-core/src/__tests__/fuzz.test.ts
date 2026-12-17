/**
 * Deterministic fuzzing of everything TunnelWall reads from VPN Gate: the base64 column, the UTF-8 text,
 * the line splitter, the CSV row and the OpenVPN config inside it. Fixed seeds, no dependencies.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isIP } from 'node:net';
import { test } from 'node:test';

import { decodeBase64Tolerant, utf8DecodeTolerant } from '../base64.ts';
import { linesFromByteArray, linesFromBytes, VpnGateBodyTooLargeError } from '../lines.ts';
import {
  decodeConfigBase64,
  detectVpnProtocol,
  extractRemote,
  INJECTED_CIPHER_DIRECTIVES,
  parseVpnGateCsvRow,
  sanitizeOpenVpnConfig,
  VPN_GATE_IDENTITY_DIRECTIVES,
} from '../vpngate.ts';
import { csvRow, ovpnConfig } from './fixtures.ts';
import { encodeBase64, encodeUtf8, gen, mutateBytes, mutateText, SPICE, type Gen } from './fuzz-kit.ts';

/** Generous per-input limit: a linear parser takes well under a millisecond here. */
const SLOW_MS = 250;

function timed<T>(what: string, run: () => T): T {
  const started = performance.now();
  const out = run();
  const took = performance.now() - started;
  assert.ok(took < SLOW_MS, `${what} took ${took.toFixed(0)} ms`);
  return out;
}

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

test('base64: any text decodes to bytes or null, never throws', () => {
  const g = gen(0x6a01);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/-_= \t\r\n.*é😀\0';
  for (let i = 0; i < 3000; i++) {
    const text = Array.from({ length: g.int(80) }, () => alphabet[g.int(alphabet.length)]).join('');
    const bytes = timed('decodeBase64Tolerant', () => decodeBase64Tolerant(text));
    if (bytes === null) continue;
    assert.ok(bytes instanceof Uint8Array);
    const payload = text.replace(/[ \t\r\n]/g, '').replace(/=+$/, '');
    assert.equal(bytes.length, Math.floor((payload.length * 6) / 8), JSON.stringify(text));
    assert.equal(typeof decodeConfigBase64(text), 'string');
  }
});

test('base64: real bytes survive whitespace, missing padding and the URL-safe alphabet', () => {
  const g = gen(0x6a02);
  for (let i = 0; i < 2000; i++) {
    const bytes = Uint8Array.from({ length: g.int(200) }, () => g.int(256));
    let text = encodeBase64(bytes);
    if (g.chance(0.5)) text = text.replace(/=+$/, '');
    if (g.chance(0.5)) text = text.replace(/\+/g, '-').replace(/\//g, '_');
    const spaced = Array.from(text, (c) => (g.chance(0.05) ? g.pick([' ', '\n', '\r\n', '\t']) : '') + c).join('');
    assert.deepEqual(decodeBase64Tolerant(spaced), bytes);
  }
});

test('UTF-8: random bytes never throw and never leave a lone surrogate', () => {
  const g = gen(0x6a03);
  const seeds = ['ہوم وائی فائی', 'مرحبا', '😀👨\u200d👩\u200d👧', 'plain'].map(encodeUtf8);
  for (let i = 0; i < 4000; i++) {
    const bytes = g.chance(0.5)
      ? Uint8Array.from({ length: g.int(64) }, () => (g.chance(0.6) ? 0x80 + g.int(0x80) : g.int(0x80)))
      : mutateBytes(g, g.pick(seeds), seeds);
    const text = timed('utf8DecodeTolerant', () => utf8DecodeTolerant(bytes));
    assert.ok(!LONE_SURROGATE.test(text), `lone surrogate from ${Array.from(bytes).join(',')}`);
    assert.ok(text.length <= bytes.length);
  }
});

test('UTF-8: well-formed text, Urdu, Arabic and emoji included, round-trips exactly', () => {
  const g = gen(0x6a04);
  for (let i = 0; i < 2000; i++) {
    const text = Array.from({ length: g.int(12) }, () => g.pick(SPICE)).join('').replace(LONE_SURROGATE, '?');
    if (LONE_SURROGATE.test(text)) continue;
    assert.equal(utf8DecodeTolerant(encodeUtf8(text)), text);
  }
});

async function* chunked(g: Gen, bytes: Uint8Array): AsyncIterable<Uint8Array> {
  let at = 0;
  while (at < bytes.length) {
    const size = g.chance(0.3) ? 1 : 1 + g.int(32);
    yield bytes.subarray(at, at + size);
    at += size;
  }
}

async function collect(lines: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const line of lines) out.push(line);
  return out;
}

test('lines: how the body is cut into chunks never changes the lines', async () => {
  const g = gen(0x6a05);
  const seed = encodeUtf8('*vpn_servers\r\n#HostName,IP\r\na,1.2.3.4,ہوم\r\n\r\nb\rc\n*\r\n');
  for (let i = 0; i < 1500; i++) {
    const bytes = mutateBytes(g, seed, [encodeUtf8('\r\n'), encodeUtf8('😀\r')]);
    const whole = linesFromByteArray(bytes);
    assert.deepEqual(await collect(linesFromBytes(chunked(g, bytes))), whole, `bytes ${Array.from(bytes).join(',')}`);
  }
});

test('lines: the caps hold for any input, and only the documented error is thrown', async () => {
  const g = gen(0x6a06);
  for (let i = 0; i < 400; i++) {
    const bytes = Uint8Array.from({ length: g.int(600) }, () => (g.chance(0.05) ? g.pick([0x0a, 0x0d]) : 0x41 + g.int(26)));
    const maxLineBytes = 1 + g.int(80);
    const maxBodyBytes = 1 + g.int(700);
    try {
      for await (const line of linesFromBytes(chunked(g, bytes), { maxLineBytes, maxBodyBytes })) {
        assert.ok(encodeUtf8(line).length <= maxLineBytes);
      }
      assert.ok(bytes.length <= maxBodyBytes);
    } catch (error) {
      assert.ok(error instanceof VpnGateBodyTooLargeError, String(error));
    }
  }
});

const ALLOWED = ['client', 'dev', 'proto', 'remote', 'nobind', 'persist-key', 'persist-tun', 'auth', 'key-direction'];
const BLOCKS = ['ca', 'cert', 'key', 'tls-auth', 'tls-crypt'];
const INJECTED = [...INJECTED_CIPHER_DIRECTIVES, ...VPN_GATE_IDENTITY_DIRECTIVES];
const DIRECTIVE_LINE = /^[ \t]*([a-z][a-z-]*)(?:[ \t]+[A-Za-z0-9._:-]+)*[ \t]*$/;
const javaTrim = (line: string): string => line.replace(/^[\u0000- ]+|[\u0000- ]+$/g, '');

function configLine(g: Gen): string {
  switch (g.int(12)) {
    case 0:
      return `remote ${g.pick(['1.2.3.4', 'vpn.example', '::1', '9.9.9.9'])} ${g.pick(['1194', '443', '0', '65535', '65536', '99999999999999999999'])}${g.pick(['', ' tcp', ' udp', ' tcp-client', ' udp6', ' sctp'])}`;
    case 1:
      return `proto ${g.pick(['udp', 'tcp', 'tcp4', 'udp6', 'tcp-client', 'icmp'])}`;
    case 2:
      return g.pick(ALLOWED) + (g.chance(0.5) ? ` ${g.pick(['tun', 'SHA1', '1', 'x:y', 'a b', '"q"', '/etc/passwd'])}` : '');
    case 3:
      return g.pick(['writepid /data/x', 'log /x', 'script-security 2', 'up /bin/sh', 'cipher AES-128-CBC', 'tls-verify x', 'verify-x509-name evil name']);
    case 4:
      return `${g.pick(['', ' ', '\t'])}<${g.pick([...BLOCKS, 'connection', 'CA', 'extra-certs'])}>${g.pick(['', ' ', ' junk'])}`;
    case 5:
      return `${g.pick(['', ' ', '\t', '\u000b'])}</${g.pick(BLOCKS)}>${g.pick(['', ' ', '\t'])}`;
    case 6:
      return g.pick(['-----BEGIN CERTIFICATE-----', 'MIIAb2d1ZXN0Y2VydA==', '-----END CERTIFICATE-----', '[Interface]', 'PrivateKey = x']);
    case 7:
      return g.pick(['', ' ', '# comment', '; comment', '#remote 6.6.6.6 6666']);
    case 8:
      return 'x'.repeat(g.int(300));
    case 9:
      return `remote ${'a'.repeat(120 + g.int(20))} 1194`;
    case 10:
      return g.pick(SPICE);
    default:
      return 'client';
  }
}

function randomConfig(g: Gen): string {
  const lines = Array.from({ length: g.int(30) }, () => configLine(g));
  const text = lines.join(g.pick(['\n', '\r\n', '\r', '\n']));
  return g.chance(0.3) ? mutateText(g, text, [ovpnConfig()]) : text;
}

/** The blocks as ics-openvpn reads them: the lines outside any inline block, and each block's content. */
function split(config: string): { outside: string[]; inside: string[] } {
  const outside: string[] = [];
  const inside: string[] = [];
  let block: string | null = null;
  for (const line of config.split('\n')) {
    if (block !== null) {
      if (javaTrim(line) === `</${block}>`) block = null;
      else inside.push(line);
      continue;
    }
    const open = /^\s*<([a-z-]+)>(?:\s|$)/.exec(line);
    if (open !== null && BLOCKS.includes(open[1]!)) block = open[1]!;
    else outside.push(line);
  }
  return { outside, inside };
}

function assertSanitized(out: string, from: string): void {
  const why = JSON.stringify(from);
  assert.equal(sanitizeOpenVpnConfig(out), out, `not idempotent: ${why}`);
  // A blank config is returned as it came (sanitizer.test.ts); there is nothing to connect with.
  if (from.trim().length === 0) return;
  assert.ok(!out.includes('\r'), why);
  const { outside, inside } = split(out);
  for (const line of INJECTED) assert.equal(outside.filter((l) => l === line).length, 1, `${line} not once: ${why}`);
  for (const line of outside) {
    if (INJECTED.includes(line) || /^[ \t]*$/.test(line)) continue;
    const m = DIRECTIVE_LINE.exec(line);
    assert.ok(m !== null && ALLOWED.includes(m[1]!) && line.length <= 128, `kept ${JSON.stringify(line)} from ${why}`);
  }
  for (const line of inside) assert.ok(!line.includes('<'), `block line ${JSON.stringify(line)} from ${why}`);
}

/** The first remote line OpenVPN would read: outside the inline blocks, on one line. */
function expectedRemotePort(config: string): number | null {
  for (const line of split(config).outside) {
    const m = /^[ \t]*remote[ \t]+\S+[ \t]+(\d+)(?:[ \t]+(tcp4?|tcp6|tcp-client|tcp|udp4?|udp6|udp))?[ \t]*$/i.exec(line);
    if (m !== null) return Number(m[1]);
  }
  return null;
}

test('sanitizer: any config comes out allowlisted, idempotent and with the identity check once', () => {
  const g = gen(0x6a07);
  for (let i = 0; i < 3000; i++) {
    const raw = randomConfig(g);
    const out = timed('sanitizeOpenVpnConfig', () => sanitizeOpenVpnConfig(raw));
    assertSanitized(out, raw);
  }
});

test('remote: the port read is the one on the first remote line OpenVPN reads', () => {
  const g = gen(0x6a08);
  for (let i = 0; i < 3000; i++) {
    const out = sanitizeOpenVpnConfig(randomConfig(g));
    assert.equal(timed('extractRemote', () => extractRemote(out)).port, expectedRemotePort(out), JSON.stringify(out));
  }
});

test('CSV rows: any mutated row is dropped or gives a usable relay', () => {
  const g = gen(0x6a09);
  const rows = [
    csvRow({ ovpnConfig: ovpnConfig() }),
    csvRow({ ovpnConfig: ovpnConfig({ port: 443, proto: 'tcp' }), message: 'a,b,ہوم,😀' }),
    csvRow({ ovpnConfig: ovpnConfig({ includeRemote: false }), ip: '2001:db8::1' }),
  ];
  for (let i = 0; i < 3000; i++) {
    let row: string;
    if (g.chance(0.4)) {
      row = mutateText(g, g.pick(rows), rows);
    } else {
      const fields = g.pick(rows).split(',');
      const which = g.int(fields.length);
      fields[which] = which === fields.length - 1 ? encodeBase64(encodeUtf8(randomConfig(g))) : mutateText(g, fields[which]!);
      row = fields.join(',');
    }
    const node = timed('parseVpnGateCsvRow', () => parseVpnGateCsvRow(row));
    if (node === null) continue;
    const why = JSON.stringify(row);
    assert.ok(Number.isInteger(node.port) && node.port >= 1 && node.port <= 65535, `port ${node.port}: ${why}`);
    assert.ok(isIP(node.ip) !== 0, `address ${JSON.stringify(node.ip)}: ${why}`);
    assert.match(node.id, /^[0-9a-f]{64}$/);
    assert.ok(node.transportProto === 'tcp' || node.transportProto === 'udp');
    for (const n of [node.score, node.pingMs, node.speedBps, node.numSessions, node.uptimeMs]) assert.ok(Number.isFinite(n), why);
    assert.equal(sanitizeOpenVpnConfig(node.ovpnConfigRaw), node.ovpnConfigRaw, why);
  }
});

test('a row at the line cap full of tags, commas and remotes parses in bounded time', () => {
  const pieces = ['<ca>\n', '</ca>\n', 'remote 1.2.3.4 1194\n', '<connection>\n', 'client\n', '\r'];
  let config = '';
  for (let i = 0; config.length < 40_000; i++) config += pieces[i % pieces.length];
  const row = `h,1.2.3.4,1,1,1,${','.repeat(5000)}Japan,JP,1,1,1,1,x,op,msg,${encodeBase64(encodeUtf8(config))}`;
  const node = timed('a 64 KB row', () => parseVpnGateCsvRow(row));
  assert.ok(node !== null);
  assertSanitized(node.ovpnConfigRaw, config);
});

test('the fuzzed protocol corpus the native sniffer is checked against still has this sniffer\'s answers', () => {
  // VpnPayloadFuzzTest (open-tunnel-native) reads the same file: the native start refuses a config the two sniff differently.
  const cases = JSON.parse(fs.readFileSync(new URL('../../fixtures/protocol-cases.json', import.meta.url), 'utf8')) as { text: string; protocol: string }[];
  assert.equal(cases.length, 240);
  for (const c of cases) assert.equal(detectVpnProtocol(c.text), c.protocol, JSON.stringify(c.text));
});
