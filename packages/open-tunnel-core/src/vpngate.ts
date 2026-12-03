/**
 * VPN Gate CSV ingestion: parse, sanitize, protocol detect, config decode.
 * 1:1 port of `lib/core/network/vpngate_service.dart` parsing half.
 */
import { decodeBase64Tolerant, utf8DecodeTolerant } from './base64.ts';
import { createVpnNode, type VpnNode, type VpnTransport } from './vpn-node.ts';

export type { VpnNode, VpnTransport } from './vpn-node.ts';

/** Fetch sources, HTTPS only: a cleartext list lets anyone on the Wi-Fi rank their own relay first.
 * When HTTPS is blocked the app keeps showing the cached list. */
export const VPN_GATE_SOURCES: readonly string[] = ['https://www.vpngate.net/api/iphone/'];

/** Default when a row has no usable `remote <host> <port>` line downstream. */
export const DEFAULT_VPN_GATE_PORT = 1194;
export const DEFAULT_VPN_GATE_TRANSPORT: VpnTransport = 'udp';

/** The payload is roughly 1.3 MB upstream. A short total timeout dies
 * mid-body, so fetches connect fast and allow the transfer plenty of time. */
export const VPN_GATE_CONNECT_TIMEOUT_MS = 15_000;
export const VPN_GATE_RECEIVE_TIMEOUT_MS = 120_000;

// OpenVPN's `remote <host> <port> [proto]`: a protocol named on the line wins over the `proto` directive.
// One line only (spaces and tabs, never a line break), and read from optionLines so a certificate cannot hold it.
const REMOTE_LINE = /^[ \t]*remote[ \t]+\S+[ \t]+(\d+)(?:[ \t]+(tcp4?|tcp6|tcp-client|tcp|udp4?|udp6|udp))?[ \t]*$/im;
const PROTO_LINE = /^\s*proto\s+(tcp4?|tcp6|tcp|udp4?|udp6|udp)\b/im;

/** The only directives a relay's row may carry; ics-openvpn passes any other option to OpenVPN
 * as is, so `writepid`, `log` or `status` with a path could overwrite the app's own files.
 * Every kept one maps to a typed ics-openvpn profile field; cipher lines are replaced below. */
const ALLOWED_DIRECTIVES = new Set(['client', 'dev', 'proto', 'remote', 'nobind', 'persist-key', 'persist-tun', 'auth', 'key-direction']);
const ALLOWED_INLINE_BLOCKS = new Set(['ca', 'cert', 'key', 'tls-auth', 'tls-crypt']);
/** Plain words only, and short: ics-openvpn re-quotes nothing here and OpenVPN splits lines over 256 bytes. */
const DIRECTIVE_LINE = /^[ \t]*([a-z][a-z-]*)(?:[ \t]+[A-Za-z0-9._:-]+)*[ \t]*$/;
const MAX_DIRECTIVE_LINE = 128;
const INLINE_OPEN = /^\s*<([a-z-]+)>(?:\s|$)/;

/** Directives injected after the `client` preamble (exactly once). */
export const INJECTED_CIPHER_DIRECTIVES: readonly string[] = [
  'data-ciphers AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305:AES-128-CBC',
  'data-ciphers-fallback AES-128-CBC',
];

/** Every VPN Gate relay presents a Let's Encrypt server certificate for `opengw.net`; without these
 * ics-openvpn checks only the chain, so any Let's Encrypt certificate could pose as a relay. */
export const VPN_GATE_IDENTITY_DIRECTIVES: readonly string[] = [
  'remote-cert-tls server',
  'verify-x509-name opengw.net name',
];

/**
 * Parses one VPN Gate row into a node, or returns null for headers, footers,
 * and rows that cannot be decoded.
 *
 * The base64 config is the **last** comma-separated field and never contains
 * commas itself, so the row is split from the final comma. Any extra commas
 * between the operator and message fields are folded back into the message
 * field instead of shifting the payload column.
 */
export function parseVpnGateCsvRow(line: string): VpnNode | null {
  const trimmed = line.trim();
  if (
    trimmed.length === 0 ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('#') ||
    trimmed === ','
  ) {
    return null;
  }

  const lastComma = trimmed.lastIndexOf(',');
  if (lastComma < 0 || lastComma === trimmed.length - 1) {
    return null;
  }
  const encoded = trimmed.substring(lastComma + 1).trim();
  const prefix = trimmed.substring(0, lastComma);
  const columns = prefix.split(',');
  if (columns.length < 14 || encoded.length === 0) {
    return null;
  }
  // Columns 0..12 are read as single fields. VPN Gate operator and message
  // text is not reliably comma-safe, so a naive left-to-right split would
  // shift those columns; when the payload splitting proves ambiguous the
  // operator field simply loses fidelity, never the config or the endpoint
  // data the app acts on.

  const decoded = decodeConfigBase64(encoded);
  if (decoded === null) {
    return null;
  }
  const sanitized = sanitizeOpenVpnConfig(decoded);
  const remote = extractRemote(sanitized);
  const ip = columns[1]!.trim();
  // A tunnel cannot start without an address or with a remote port outside 1..65535 (validateTunnelConfig refuses both,
  // and a refused start stops the auto-select pass), so such a row is not a relay. No remote line keeps the 1194 default.
  // The address must be an IP literal: a host name would send the probe through a DNS lookup outside the tunnel.
  if (!isIpLiteral(ip) || (remote.port !== null && !isPort(remote.port))) {
    return null;
  }

  return createVpnNode({
    hostName: columns[0]!.trim(),
    ip,
    port: remote.port ?? DEFAULT_VPN_GATE_PORT,
    transportProto: remote.transport,
    score: parseIntStrict(columns[2]) ?? 0,
    pingMs: parseIntStrict(columns[3]) ?? 0,
    speedBps: parseIntStrict(columns[4]) ?? 0,
    countryLong: columns[5]!.trim(),
    countryShort: columns[6]!.trim(),
    numSessions: parseIntStrict(columns[7]) ?? 0,
    // Upstream uptime is seconds; the model carries milliseconds.
    uptimeMs: (parseIntStrict(columns[8]) ?? 0) * 1000,
    operatorName: columns[12]!.trim(),
    ovpnConfigRaw: sanitized,
    protocol: detectVpnProtocol(sanitized),
  });
}

/** Streams a VPN Gate body line by line and yields decoded, sanitized nodes.
 * Never materialize the full body; upstream is multi-megabyte. */
export async function* parseVpnGateCsv(
  lines: AsyncIterable<string> | Iterable<string>,
): AsyncGenerator<VpnNode> {
  for await (const line of lines) {
    const node = parseVpnGateCsvRow(line);
    if (node !== null) {
      yield node;
    }
  }
}

/** Rewrites a decoded VPN Gate `.ovpn` payload so modern OpenVPN 2.6+ engines can
 * handshake with legacy academic servers, and only with a genuine relay.
 *
 * Idempotent by construction: only allowlisted directives and inline blocks are
 * kept, then the cipher and relay identity directives are injected exactly once,
 * immediately after the `client` preamble when one exists. Never log the input or output. */
export function sanitizeOpenVpnConfig(raw: string): string {
  if (raw.trim().length === 0) {
    return raw;
  }
  const hadTrailingNewline = raw.endsWith('\n');

  const lines = allowedLines(raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n'));

  // allowedLines leaves block tags as bare `<name>` / `</name>` and drops any content line with `<`,
  // so a `client` inside a block is skipped: injecting there would bury the identity check in a cert.
  let insertAt = 0;
  let inBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith('<')) inBlock = !line.startsWith('</');
    else if (!inBlock && /^\s*client\b/i.test(line)) {
      insertAt = i + 1;
      break;
    }
  }
  lines.splice(insertAt, 0, ...INJECTED_CIPHER_DIRECTIVES, ...VPN_GATE_IDENTITY_DIRECTIVES);

  const sanitized = lines.join('\n');
  // `split` keeps the trailing empty element for newline-terminated input, so
  // the join already restored the terminator; never append a second one.
  if (hadTrailingNewline && !sanitized.endsWith('\n')) {
    return `${sanitized}\n`;
  }
  return sanitized;
}

function allowedLines(lines: readonly string[]): string[] {
  const kept: string[] = [];
  let block: string | null = null;
  for (const line of lines) {
    if (block !== null) {
      if (javaTrim(line) === `</${block}>`) {
        kept.push(`</${block}>`);
        block = null;
      } else if (!line.includes('<')) {
        // ics-openvpn copies block content verbatim into OpenVPN's config, where a line
        // starting with `</` would close the block early and turn the rest into options.
        kept.push(line);
      }
      continue;
    }
    const open = INLINE_OPEN.exec(line);
    if (open !== null && ALLOWED_INLINE_BLOCKS.has(open[1]!)) {
      block = open[1]!;
      kept.push(`<${block}>`);
      continue;
    }
    if (/^[ \t]*$/.test(line) || isAllowedDirective(line)) kept.push(line);
  }
  return kept;
}

function isAllowedDirective(line: string): boolean {
  if (line.length > MAX_DIRECTIVE_LINE) return false;
  const match = DIRECTIVE_LINE.exec(line);
  return match !== null && ALLOWED_DIRECTIVES.has(match[1]!);
}

/** ics-openvpn ends an inline block where Java's `String.trim()` (strips U+0000..U+0020) gives the end tag. */
function javaTrim(line: string): string {
  return line.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
}

/** Detects the payload protocol by content, never by naming convention. */
export function detectVpnProtocol(configText: string): 'openvpn' | 'wireguard' {
  const lower = configText.toLowerCase();
  if (lower.includes('[interface]') && lower.includes('privatekey')) {
    return 'wireguard';
  }
  // VPN Gate payloads are OpenVPN even when a row lacks the `client` keyword.
  const openVpnMarkers = lower.includes('<ca>') || PROTO_LINE.test(configText);
  return openVpnMarkers ? 'openvpn' : 'wireguard';
}

export interface RemoteEndpoint {
  port: number | null;
  transport: VpnTransport;
}

function readTransport(configText: string): VpnTransport {
  const match = PROTO_LINE.exec(configText);
  if (match === null) {
    return DEFAULT_VPN_GATE_TRANSPORT;
  }
  return match[1]!.toLowerCase().startsWith('tcp') ? 'tcp' : 'udp';
}

/** Extracts `remote <host> <port>` and the transport from the sanitized text. */
export function extractRemote(configText: string): RemoteEndpoint {
  const options = optionLines(configText);
  const match = REMOTE_LINE.exec(options);
  if (match === null) {
    return { port: null, transport: readTransport(options) };
  }
  const onLine = match[2]?.toLowerCase();
  const transport: VpnTransport = onLine === undefined ? readTransport(options) : onLine.startsWith('tcp') ? 'tcp' : 'udp';
  // Digits only (the regex), so this is a number; one past the safe range stays a number for the caller to refuse.
  return { port: Number(match[1]!), transport };
}

/** The lines OpenVPN reads as options: inline block content (a certificate or key, to the end for an unclosed
 * block) is data, so a `remote` or `proto` line inside it is not the endpoint. */
function optionLines(configText: string): string {
  const kept: string[] = [];
  let block: string | null = null;
  for (const line of configText.split(/\r\n|\r|\n/)) {
    if (block !== null) {
      if (javaTrim(line) === `</${block}>`) block = null;
      continue;
    }
    const open = INLINE_OPEN.exec(line);
    if (open !== null) block = open[1]!;
    else kept.push(line);
  }
  return kept.join('\n');
}

/** Base64 with whitespace normalization, URL-safe alphabet tolerance, and
 * padding repair; null on any invalid input (never throws). */
export function decodeConfigBase64(encoded: string): string | null {
  const bytes = decodeBase64Tolerant(encoded);
  if (bytes === null) {
    return null;
  }
  return utf8DecodeTolerant(bytes);
}

/** A dotted-quad IPv4 or an IPv6 address (`::` and a trailing IPv4 allowed, no zone). */
function isIpLiteral(text: string): boolean {
  return isIpv4(text) || isIpv6(text);
}

function isIpv4(text: string): boolean {
  const parts = text.split('.');
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function isIpv6(text: string): boolean {
  if (text.length > 45 || !text.includes(':')) return false;
  const halves = text.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap((half) => (half === '' ? [] : half.split(':')));
  let width = groups.length;
  const last = groups[groups.length - 1];
  if (last !== undefined && last.includes('.')) {
    if (!isIpv4(last)) return false;
    groups.pop();
    width += 1;
  }
  if (!groups.every((group) => /^[0-9A-Fa-f]{1,4}$/.test(group))) return false;
  return halves.length === 2 ? width <= 7 : width === 8;
}

function isPort(port: number | null): boolean {
  return port !== null && port >= 1 && port <= 65_535;
}

/** Dart `int.tryParse` equivalent: optional sign, digits only, base 10. */
function parseIntStrict(text: string): number | null {
  if (!/^[+-]?\d+$/.test(text)) {
    return null;
  }
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}
