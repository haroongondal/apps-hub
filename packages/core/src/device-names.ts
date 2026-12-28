/**
 * Device name rules: how raw network text becomes a safe name, which name a
 * device shows, and how fresh names merge into a stored row. Pure TypeScript.
 * Order shown: custom, mDNS, SSDP friendlyName, NetBIOS, hostname first label,
 * vendorOrModel, IP.
 */
import type { StoredDevice } from './device-repository.ts';
import { parseIpv4 } from './ipv4.ts';
import { deviceGuess } from './new-devices.ts';

export interface DeviceNames {
  hostname: string | null;
  mdnsName: string | null;
  friendlyName: string | null;
  model: string | null;
  netbiosName: string | null;
  /** Learned from a NetBIOS reply; fills an empty MAC only. */
  mac: string | null;
}

const NAME_MAX = 64;
// Control characters except \t \n \v \f \r (collapsed to a space below), plus
// the bidi embedding/override/isolate characters that can reorder UI text.
// ZWJ, ZWNJ, LRM and RLM stay: real names need them.
const CONTROLS =
  /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
// A name with none of these left is blank to the eye, so it counts as no name: spaces, format characters, the
// Hangul and braille fillers (they draw nothing), the Mongolian vowel separator, CGJ and variation selectors.
const VISIBLE = /[^\s\u00ad\u034f\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u2060-\u2064\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0]/;

const LONE_SURROGATE = /\p{Cs}/gu;

/** Strip control and direction characters and lone surrogates, collapse whitespace, trim; no length cap (for names read from a file). */
export function stripControls(raw: string): string {
  return raw.replace(CONTROLS, '').replace(LONE_SURROGATE, '').replace(/\s+/g, ' ').trim();
}

/** Trim, strip control characters, collapse whitespace, cap at 64 characters. */
export function sanitizeName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.replace(CONTROLS, '').replace(/\s+/g, ' ').trim();
  // Slice by code point so a cut never leaves half a surrogate pair.
  const name = Array.from(clean).slice(0, NAME_MAX).join('').trim();
  return VISIBLE.test(name) ? name : null;
}

// DNS-SD escapes: `\DDD` is a decimal char code, `\X` is X itself. A lone trailing backslash stays.
const DNS_SD_ESCAPE = /\\(\d{3}|[\s\S])/g;

/** Decode DNS-SD escapes, drop an AirPlay-style MAC prefix (`A1B2C3D4E5F6@Name`), then sanitise. */
export function cleanMdnsInstanceName(raw: string): string | null {
  const decoded = raw.replace(DNS_SD_ESCAPE, (_, code: string) =>
    code.length === 3 ? String.fromCharCode(Number(code)) : code,
  );
  return sanitizeName(decoded.replace(/^[0-9A-F]{12}@/, ''));
}

/** 10/8, 172.16/12, 192.168/16 and link-local 169.254/16. */
export function isPrivateIpv4(ip: string): boolean {
  const value = parseIpv4(ip);
  if (value === null) return false;
  const a = value >>> 24;
  const b = (value >>> 16) & 0xff;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

// An SSDP SERVER header ("Linux/4.9, UPnP/1.0, Chromecast/1.56") rather than a name.
const SERVER_TEXT = /UPnP(\/| SDK| devices)|miniupnpd|^[\w.-]+\/\d/i;
// shortcut: only known products are picked out of a server string, add a line when another one shows up.
const PRODUCTS: readonly [RegExp, string][] = [
  [/\bChromecast\b/i, 'Chromecast'],
  [/\bRoku\b/i, 'Roku'],
  [/\bSonos\b/i, 'Sonos'],
  [/\bwebOSTV\b/i, 'LG TV'],
  [/\bIpBridge\b/i, 'Hue bridge'],
  [/\bPlayStation\b/i, 'PlayStation'],
  [/\bXbox\b/i, 'Xbox'],
  [/\bKodi\b/i, 'Kodi'],
  [/\bPlex\b/i, 'Plex'],
];

/** vendorOrModel as a name a person can read, or null. The stored text stays raw for the details sheet. */
export function modelName(raw: string | null): string | null {
  if (raw === null || !SERVER_TEXT.test(raw)) return raw;
  return PRODUCTS.find(([pattern]) => pattern.test(raw))?.[1] ?? null;
}

export function displayNameFor(device: StoredDevice): string {
  // An IP-literal hostname has no useful first label ("192" of 192.168.1.5).
  const hostLabel =
    device.hostname && parseIpv4(device.hostname) === null
      ? device.hostname.split('.')[0]
      : null;
  return (
    device.customName ||
    device.mdnsName ||
    device.friendlyName ||
    device.netbiosName ||
    hostLabel ||
    modelName(device.vendorOrModel) ||
    device.lastIp
  );
}

/**
 * Callers pass clean names; null keeps the stored value. Identity, custom name
 * and trust are untouched. A scanned MAC only fills an empty one, unless another
 * machine took over the IP: then the old MAC and person go with the old names.
 */
export function applyDeviceNames(
  device: StoredDevice,
  names: DeviceNames,
): StoredDevice {
  // A different hostname means another machine took over this IP: drop the old machine's names.
  if (
    names.hostname !== null &&
    device.hostname !== null &&
    names.hostname.toLowerCase() !== device.hostname.toLowerCase()
  ) {
    const { hostname, mdnsName, friendlyName, model, netbiosName, mac } = names;
    return { ...device, hostname, mdnsName, friendlyName, model, netbiosName, mac, person: null };
  }
  return {
    ...device,
    hostname: names.hostname ?? device.hostname,
    mdnsName: names.mdnsName ?? device.mdnsName,
    friendlyName: names.friendlyName ?? device.friendlyName,
    model: names.model ?? device.model,
    netbiosName: names.netbiosName ?? device.netbiosName,
    mac: device.mac ?? names.mac,
  };
}

/** The ports a device answered on, from its stored list ("62078" or "80,443"). */
export function portsOf(csv: string): number[] {
  return csv.split(',').map((p) => Number(p.trim())).filter((p) => Number.isInteger(p) && p > 0 && p < 65536);
}

/**
 * The name a device row shows (ux-audit H1). A device with no name of any kind is not shown by its address, which says
 * nothing to the owner, but by the same plain guess the new-device notice uses ("Probably an iPhone or iPad"); the row
 * keeps the address in its subtitle, and `named` false offers "Name it".
 */
export function listNameFor(device: StoredDevice, gatewayIp?: string | null): { name: string; named: boolean } {
  if (device.lastIp === gatewayIp && !device.customName) return { name: 'Your router', named: true };
  const shown = displayNameFor(device);
  if (shown !== device.lastIp || device.customName === device.lastIp) return { name: shown, named: true };
  const ports = portsOf(device.openPortsCsv);
  const guess = deviceGuess(ports.includes(62078) ? 62078 : ports.includes(445) ? 445 : null);
  const name = guess === 'iPhone or iPad' ? 'Probably an iPhone or iPad' : guess === 'Computer' ? 'Probably a computer' : 'Unknown device';
  return { name, named: false };
}
