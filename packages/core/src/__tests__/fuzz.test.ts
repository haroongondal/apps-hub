/**
 * Deterministic fuzzing of everything HomeNet reads from other devices on the LAN: DNS PTR and NetBIOS replies
 * (compression pointers included), the UPnP description and SOAP XML, SSDP locations, names, and the subnet maths.
 * Fixed seeds, no dependencies.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { alertDeviceName, ALERT_NAME_MAX } from '../new-devices.ts';
import { cleanMdnsInstanceName, isPrivateIpv4, sanitizeName } from '../device-names.ts';
import { findIgdServices, withoutComments } from '../igd.ts';
import { formatIpv4, parseIpv4 } from '../ipv4.ts';
import { isLanTarget, parseHttpUrl } from '../lan-http.ts';
import {
  buildNetbiosStatusRequest,
  buildPtrQuery,
  extractDeviceDescription,
  parseHttpResponse,
  parseNetbiosMac,
  parseNetbiosStatus,
  parsePtrAnswer,
  ssdpDescriptionRequest,
} from '../name-formats.ts';
import { addServiceType, MAX_SERVICE_TYPES, SERVICE_TYPE_MAX } from '../service-discovery.ts';
import { computeSubnetForHost } from '../subnet-calculator.ts';
import { parseSoapResponse } from '../upnp-soap.ts';
import { gen, mutateBytes, mutateText, SPICE, type Gen } from './fuzz-kit.ts';

/** Generous per-input limit: every parser here is linear and takes well under a millisecond. */
const SLOW_MS = 250;

function timed<T>(what: string, run: () => T): T {
  const started = performance.now();
  const out = run();
  const took = performance.now() - started;
  assert.ok(took < SLOW_MS, `${what} took ${took.toFixed(0)} ms`);
  return out;
}

const hex = (h: string): number[] => Array.from({ length: h.length / 2 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const ptrCases = JSON.parse(fs.readFileSync(new URL('../../fixtures/ptr-cases.json', import.meta.url), 'utf8')) as {
  id: number;
  replyHex: string | null;
}[];
const PTR_SEEDS = ptrCases.filter((c) => c.replyHex !== null).map((c) => ({ id: c.id, bytes: Uint8Array.from(hex(c.replyHex!)) }));
const CONTROLS = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f‪-\u202e\u2066-⁩]/;

function netbiosReply(id: number, names: string[], unitId: number[]): number[] {
  const rdata = [names.length, ...names.flatMap((n) => [...ascii(n.padEnd(15, ' ').slice(0, 15)), 0, 0x04, 0x00]), ...unitId];
  return [id >> 8, id & 0xff, 0x84, 0x00, 0, 0, 0, 1, 0, 0, 0, 0, ...buildNetbiosStatusRequest(0).slice(12, 46), 0, 0x21, 0, 1, 0, 0, 0, 0, rdata.length >> 8, rdata.length & 0xff, ...rdata];
}

/** A reply whose answer is a chain of compression pointers, sometimes a loop, sometimes past the end. */
function pointerReply(g: Gen, id: number): number[] {
  const head = [id >> 8, id & 0xff, 0x81, 0x80, 0, 0, 0, 1, 0, 0, 0, 0];
  const body: number[] = [];
  const hops = g.int(40);
  for (let i = 0; i < hops; i++) {
    if (g.chance(0.3)) body.push(3, ...ascii('abc'));
    const target = g.chance(0.7) ? 12 + body.length + 2 + g.int(6) : g.int(80);
    body.push(0xc0 | ((target >> 8) & 0x3f), target & 0xff);
  }
  body.push(0, 0, 12, 0, 1, 0, 0, 0, 0, 0, 2, 0xc0, 12 + g.int(body.length + 2));
  return [...head, ...body];
}

function assertName(name: string | null, why: string): void {
  if (name === null) return;
  assert.ok(Array.from(name).length <= 64, why);
  assert.equal(name, name.trim(), why);
  assert.ok(!CONTROLS.test(name), why);
  assert.equal(sanitizeName(name), name, `not a fixed point: ${why}`);
}

test('PTR and NetBIOS replies: any bytes give a clean name or null, in bounded work', () => {
  const g = gen(0x4e01);
  const nb = Uint8Array.from(netbiosReply(0x42, ['ALI-LAPTOP', 'WORKGROUP'], [0x00, 0x1a, 0x2b, 0x3c, 0x4d, 0x5e]));
  const donors = [...PTR_SEEDS.map((s) => s.bytes), nb];
  for (let i = 0; i < 4000; i++) {
    const pick = g.int(3);
    const seed = pick === 0 ? { id: 0x42, bytes: nb } : g.pick(PTR_SEEDS);
    const bytes = pick === 2 ? pointerReply(g, seed.id) : Array.from(mutateBytes(g, seed.bytes, donors));
    const why = `bytes ${bytes.join(',')}`;
    const ptr = timed('parsePtrAnswer', () => parsePtrAnswer(bytes, seed.id));
    assert.ok(ptr === null || (typeof ptr === 'string' && ptr.length > 0), why);
    assertName(sanitizeName(ptr), why);
    const alert = alertDeviceName(ptr);
    assert.ok(alert === null || (/^[A-Za-z0-9_-]+$/.test(alert) && alert.length <= ALERT_NAME_MAX), why);
    const netbios = timed('parseNetbiosStatus', () => parseNetbiosStatus(bytes, seed.id));
    assert.ok(netbios === null || (netbios.length >= 1 && netbios.length <= 15), why);
    assertName(sanitizeName(netbios), why);
    const mac = timed('parseNetbiosMac', () => parseNetbiosMac(bytes, seed.id));
    assert.ok(mac === null || /^[0-9A-F]{2}(?::[0-9A-F]{2}){5}$/.test(mac), why);
  }
});

test('a compression pointer loop ends at the jump limit', () => {
  const loop = [0x12, 0x34, 0x81, 0x80, 0, 0, 0, 1, 0, 0, 0, 0, 0xc0, 12];
  assert.equal(parsePtrAnswer(loop, 0x1234), null);
  const big = [0x12, 0x34, 0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0, ...Array.from({ length: 2000 }, (_, i) => [0xc0, 14 + 2 * i]).flat(), 0];
  assert.equal(timed('a long pointer chain', () => parsePtrAnswer(big, 0x1234)), null);
});

const DESCRIPTION =
  '<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><URLBase>http://192.168.1.1:5000/</URLBase><device>' +
  '<deviceType>urn:schemas-upnp-org:device:InternetGatewayDevice:1</deviceType><friendlyName>Router &amp; &#1585;&#1575;&#1608;&#1657;&#1585;</friendlyName>' +
  '<manufacturer><![CDATA[ACME <Labs>]]></manufacturer><modelName>R-1</modelName><UDN>uuid:1234</UDN><!-- note -->' +
  '<serviceList><service><serviceType>urn:schemas-upnp-org:service:WANCommonInterfaceConfig:1</serviceType>' +
  '<controlURL>/ctl/Common</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:2</serviceType>' +
  '<controlURL>ctl/IPConn</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:WANPPPConnection:1</serviceType>' +
  '<controlURL>http://192.168.1.1:5000/ppp</controlURL></service></serviceList></device></root>';
const XML_PIECES = ['<service>', '</service>', '<serviceType>', '</serviceType>', '<controlURL>', '</controlURL>', '<friendlyName>', '</friendlyName>', '<!--', '-->', '<![CDATA[', ']]>', '<URLBase>', '&#x10FFFF;', '&#xD800;', '&lt;', '<friendlyName ', '<service '];
const WAN_TYPES = new Set([
  'urn:schemas-upnp-org:service:WANPPPConnection:1',
  'urn:schemas-upnp-org:service:WANCommonInterfaceConfig:1',
]);
const PATH = /^\/[\x21-\x7E]*$/;

function randomXml(g: Gen): string {
  if (g.chance(0.5)) return mutateText(g, DESCRIPTION, XML_PIECES);
  return Array.from({ length: g.int(200) }, () => (g.chance(0.8) ? g.pick(XML_PIECES) : g.pick(SPICE))).join('');
}

function assertTarget(t: { ip: string; port: number; path: string } | null, why: string): void {
  if (t === null) return;
  const ip = parseIpv4(t.ip);
  assert.ok(ip !== null && formatIpv4(ip) === t.ip, why);
  assert.ok(Number.isInteger(t.port) && t.port >= 1 && t.port <= 65535, why);
  assert.match(t.path, PATH, why);
}

test('UPnP description: any XML gives clean fields and only known services with LAN-safe control URLs', () => {
  const g = gen(0x4e02);
  const location = { ip: '192.168.1.1', port: 5000, path: '/desc.xml' };
  for (let i = 0; i < 3000; i++) {
    const xml = randomXml(g);
    const why = JSON.stringify(xml);
    const d = timed('extractDeviceDescription', () => extractDeviceDescription(xml));
    for (const field of [d.friendlyName, d.manufacturer, d.modelName]) {
      assert.ok(field === null || typeof field === 'string', why);
      assertName(sanitizeName(field), why);
    }
    const igd = timed('findIgdServices', () => findIgdServices(xml, location));
    if (igd === null) continue;
    for (const s of [igd.wan, igd.common]) {
      if (s === null) continue;
      assert.ok(WAN_TYPES.has(s.serviceType) || /^urn:schemas-upnp-org:service:WANIPConnection:\d+$/.test(s.serviceType), why);
      assertTarget(s.control, why);
    }
  }
});

test('UPnP description: deep nesting, thousands of open tags and unclosed comments stay linear', () => {
  const big = 250_000;
  const shapes = [
    '<service>'.repeat(big / 9),
    '<service><serviceType>'.repeat(big / 22),
    '<!--'.repeat(big / 4),
    '<friendlyName '.repeat(big / 14),
    '<friendlyName><![CDATA['.repeat(big / 23),
    `<root>${'<device><deviceList>'.repeat(big / 40)}`,
  ];
  for (const xml of shapes) {
    timed('extractDeviceDescription on a huge body', () => extractDeviceDescription(xml));
    timed('findIgdServices on a huge body', () => findIgdServices(xml, { ip: '192.168.1.1', port: 80, path: '/' }));
    timed('withoutComments on a huge body', () => withoutComments(xml));
  }
});

const SOAP =
  '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' +
  '<u:GetGenericPortMappingEntryResponse xmlns:u="urn:schemas-upnp-org:service:WANIPConnection:1">' +
  '<NewRemoteHost></NewRemoteHost><NewExternalPort>8080</NewExternalPort><NewProtocol>TCP</NewProtocol>' +
  '<NewInternalPort>80</NewInternalPort><NewInternalClient>192.168.1.5</NewInternalClient><NewEnabled>1</NewEnabled>' +
  '<NewPortMappingDescription>web &amp; &#x645;&#x631;</NewPortMappingDescription><NewLeaseDuration>0</NewLeaseDuration>' +
  '</u:GetGenericPortMappingEntryResponse></s:Body></s:Envelope>';
const FAULT =
  '<s:Envelope><s:Body><s:Fault><faultcode>s:Client</faultcode><detail><UPnPError><errorCode>714</errorCode>' +
  '</UPnPError></detail></s:Fault></s:Body></s:Envelope>';
const SOAP_PIECES = ['<a>', '</a>', '<x:Wrap>', '</x:Wrap>', '<Leaf/>', '<u:XResponse>', '</u:XResponse>', '<Fault>', '<errorCode>', '</errorCode>', '&amp;lt;', '<__proto__>1</__proto__>', '<constructor>c</constructor>'];

test('SOAP replies: any body gives plain string values or an error code, never a throw', () => {
  const g = gen(0x4e03);
  for (let i = 0; i < 3000; i++) {
    const body = g.chance(0.6) ? mutateText(g, g.pick([SOAP, FAULT]), SOAP_PIECES) : Array.from({ length: g.int(120) }, () => g.pick(SOAP_PIECES)).join('');
    const status = g.chance(0.9) ? 200 : g.pick([500, 0, 404]);
    const why = JSON.stringify(body);
    const res = timed('parseSoapResponse', () => parseSoapResponse(status, body));
    if (!res.ok) {
      assert.ok(res.errorCode === null || Number.isSafeInteger(res.errorCode), why);
      continue;
    }
    assert.equal(Object.getPrototypeOf(res.values), Object.prototype, why);
    for (const [name, value] of Object.entries(res.values)) {
      assert.match(name, /^[\w.-]+$/, why);
      assert.equal(typeof value, 'string', why);
    }
  }
});

test('SOAP replies: a huge or deeply nested body stays linear', () => {
  const big = 250_000;
  const shapes = [
    `<u:XResponse>${'<a>'.repeat(big / 3)}`,
    `<u:XResponse>${'<a>x</a>'.repeat(big / 8)}</u:XResponse>`,
    `<${'a'.repeat(big)}Response`,
    `<u:XResponse>${'<a b="'.repeat(big / 6)}`,
    '<errorCode>'.repeat(big / 11),
  ];
  for (const body of shapes) timed('parseSoapResponse on a huge body', () => parseSoapResponse(200, body));
});

test('SSDP locations and HTTP URLs: only canonical LAN addresses, real ports and a request with no injected lines', () => {
  const g = gen(0x4e04);
  const seeds = ['http://192.168.1.1:5000/desc.xml', 'http://10.0.0.2/rootDesc.xml', 'http://192.168.1.1:49152/a?b=c&d=%20', '/ctl/IPConn'];
  for (let i = 0; i < 4000; i++) {
    const url = mutateText(g, g.pick(seeds), [...seeds, '\r\nX: y', ' HTTP/1.1', '@evil', '#', ':0', ':65536', ':99999', '0x7f', '.0', '\u0660']);
    const why = JSON.stringify(url);
    const req = timed('ssdpDescriptionRequest', () => ssdpDescriptionRequest(url, '192.168.1.1'));
    if (req !== null) {
      assertTarget({ ip: req.ip, port: req.port, path: req.request.split(' ')[1]! }, why);
      assert.equal(req.request.split('\r\n').length, 5, why);
      assert.ok(isPrivateIpv4(req.ip), why);
    }
    assertTarget(parseHttpUrl(url, { ip: '192.168.1.1', port: 80, path: '/' }), why);
    const http = parseHttpResponse(url);
    assert.ok(http === null || (http.status >= 0 && http.status <= 999), why);
  }
});

test('names from the LAN: any text cleans to a short visible name or null, and the service list stays capped', () => {
  const g = gen(0x4e05);
  const seeds = ['Living Room TV', 'A1B2C3D4E5F6@Ali\\032iPhone', 'ہوم وائی فائی', '_googlecast', 'مرحبا\\226\\128\\174'];
  const types = new Set<string>();
  for (let i = 0; i < 4000; i++) {
    const raw = g.chance(0.5) ? mutateText(g, g.pick(seeds), SPICE) : Array.from({ length: g.int(120) }, () => g.pick(SPICE)).join('');
    const why = JSON.stringify(raw);
    assertName(timed('sanitizeName', () => sanitizeName(raw)), why);
    assertName(timed('cleanMdnsInstanceName', () => cleanMdnsInstanceName(raw)), why);
    addServiceType(types, raw);
    assert.ok(types.size <= MAX_SERVICE_TYPES);
    for (const t of types) assert.ok(Array.from(t).length <= SERVICE_TYPE_MAX, JSON.stringify(t));
  }
  assertName(sanitizeName('x'.repeat(1_000_000)), 'a million characters');
});

test('subnet maths: any address and prefix sweeps at most the /24 around it, never its network or broadcast', () => {
  const g = gen(0x4e06);
  for (let i = 0; i < 2000; i++) {
    const host = formatIpv4(g.int(2 ** 32));
    const prefix = g.int(33);
    const plan = computeSubnetForHost(host, prefix);
    const base = host.split('.').slice(0, 3).join('.');
    assert.equal(plan.prefix, 24);
    assert.equal(plan.hosts.length, 254);
    assert.equal(plan.networkIp, `${base}.0`);
    assert.equal(plan.broadcastIp, `${base}.255`);
    plan.hosts.forEach((ip, k) => assert.equal(ip, `${base}.${k + 1}`));
  }
  for (let i = 0; i < 2000; i++) {
    const text = mutateText(g, g.pick(['192.168.1.5', '10.0.0.1', '255.255.255.255', '0.0.0.0']), ['.', '00', '256', '\u0661', ' ', '-1', '+1', '1e2']);
    const value = parseIpv4(text);
    if (value === null) {
      assert.throws(() => computeSubnetForHost(text, 24), TypeError);
      continue;
    }
    assert.ok(Number.isInteger(value) && value >= 0 && value <= 0xffffffff, JSON.stringify(text));
    assert.equal(parseIpv4(formatIpv4(value)), value);
  }
});

test('LAN gate: a target passes only when it is canonical, private and in the phone subnet', () => {
  const g = gen(0x4e07);
  for (let i = 0; i < 4000; i++) {
    const localIp = formatIpv4(g.pick([0x0a000000, 0xc0a80000, 0xac100000, 0xa9fe0000, 0x08080000]) + g.int(0x10000));
    const cidrPrefix = g.pick([0, 7, 8, 16, 20, 24, 30, 31, 32, 24.5, Number.NaN]);
    const raw = formatIpv4((parseIpv4(localIp)! + g.int(600) - 300) >>> 0);
    const ip = g.chance(0.2) ? mutateText(g, raw, ['0', '.', ' ']) : raw;
    if (!isLanTarget(ip, { localIp, cidrPrefix, gatewayIp: null })) continue;
    const why = JSON.stringify({ ip, localIp, cidrPrefix });
    assert.equal(formatIpv4(parseIpv4(ip)!), ip, why);
    assert.ok(isPrivateIpv4(ip) && isPrivateIpv4(localIp), why);
    assert.ok(Number.isInteger(cidrPrefix) && cidrPrefix >= 8, why);
    const mask = cidrPrefix === 0 ? 0 : (~0 << (32 - cidrPrefix)) >>> 0;
    assert.equal(((parseIpv4(ip)! ^ parseIpv4(localIp)!) & mask) >>> 0, 0, why);
  }
});
