// The background pass has only TCP answers, so a device is keyed by its address: every saved row
// (any identity kind) is known at its last address. Kotlin twin: NewDevices.find; both run fixtures/new-device-cases.json.

export const NEW_DEVICE_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

export interface AliveHost {
  ip: string;
  port: number | null;
}

export interface KnownHost {
  ip: string;
  lastSeenAt: number;
  tagged: boolean;
}

export interface NewDeviceAlert {
  ip: string;
  firstSeenAt: number;
  label: string;
  acknowledged: boolean;
  /** When the owner tapped "This is mine"; null or missing for an alert never marked (or marked before this was kept). */
  acknowledgedAt?: number | null;
}

export interface NewDeviceContext {
  selfIp: string;
  gatewayIp: string | null;
  now: number;
  windowDays: number;
}

export function findNewDevices(
  alive: readonly AliveHost[],
  known: readonly KnownHost[],
  alerts: readonly NewDeviceAlert[],
  ctx: NewDeviceContext,
): AliveHost[] {
  const since = ctx.now - ctx.windowDays * DAY_MS;
  const skip = new Set<string>([ctx.selfIp, ...(ctx.gatewayIp ? [ctx.gatewayIp] : [])]);
  for (const k of known) if (k.tagged || k.lastSeenAt >= since) skip.add(k.ip);
  // A report, or "This is mine", holds for 30 days from the later of the two: an address alone cannot say it is still the same device.
  for (const a of alerts) if (Math.max(a.firstSeenAt, a.acknowledgedAt ?? 0) >= since) skip.add(a.ip);
  const fresh: AliveHost[] = [];
  for (const host of alive) {
    if (skip.has(host.ip)) continue;
    skip.add(host.ip);
    fresh.push(host);
  }
  return fresh;
}

export function deviceGuess(port: number | null): string {
  if (port === 62078) return 'iPhone or iPad';
  if (port === 445) return 'Computer';
  return 'Unknown device';
}

export const ALERT_NAME_MAX = 32;

/**
 * The name a router gave a new address (reverse DNS answer), made safe for the private notification text: the first label only,
 * plain letters, digits, hyphen and underscore with at least one letter, at most 32 characters. Anything else (markup, spaces, quotes, an address in disguise, even inside a longer name such as ip-192-168-1-5)
 * is no name. Kotlin twin: DeviceNameLookup.displayName; both run fixtures/ptr-cases.json.
 */
export function alertDeviceName(ptrName: string | null): string | null {
  if (ptrName === null) return null;
  const label = ptrName.split('.')[0];
  if (!/^[A-Za-z0-9_-]+$/.test(label)) return null;
  // A name needs a letter: "-" or "12-34" names nothing.
  if (!/[A-Za-z]/.test(label) || /(\d{1,3}[-_]){3}\d{1,3}/.test(label)) return null;
  return label.slice(0, ALERT_NAME_MAX);
}

/** "New device: Galaxy-A54", or null without a name (the plain guess is used then). Never stored, never in the share. */
export function newDeviceNameText(name: string | null): string | null {
  return name === null ? null : `New device: ${name}`;
}
