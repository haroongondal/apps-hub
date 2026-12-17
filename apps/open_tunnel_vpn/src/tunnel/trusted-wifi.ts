import type { NetworkInfo, VpnStatusState } from 'open-tunnel-native';

export interface TrustedNetwork {
  ssid: string;
  bssids: string[];
}

// Name and access point must both match: a café can broadcast your home Wi-Fi's name, not its access point.
export function isTrusted(network: NetworkInfo, trusted: readonly TrustedNetwork[]): boolean {
  if (!network.wifi || network.ssid === null || network.bssid === null) return false;
  return trusted.some((entry) => entry.ssid === network.ssid && entry.bssids.includes(network.bssid!));
}

// Shields warns on any network that is not a trusted Wi-Fi, mobile data and unreadable Wi-Fi included; no network is nothing to warn about.
// `home` is homeTrusted() from open-tunnel-core: HomeNet's yes for this Wi-Fi, false whenever the switch is off or anything failed.
export function untrustedNow(network: NetworkInfo, trusted: readonly TrustedNetwork[], home = false): boolean {
  return network.connected && !isTrusted(network, trusted) && !(home && network.wifi);
}

/** The auto-connect decision waits for HomeNet only on a Wi-Fi while the switch is on; anywhere else it decides at once. */
export function waitsForHome(network: NetworkInfo, homeTrustEnabled: boolean): boolean {
  return homeTrustEnabled && network.connected && network.wifi;
}

export function trustNetwork(network: NetworkInfo, trusted: readonly TrustedNetwork[]): TrustedNetwork[] | null {
  const { ssid, bssid } = network;
  if (!network.wifi || ssid === null || bssid === null) return null;
  const existing = trusted.find((entry) => entry.ssid === ssid);
  if (existing === undefined) return [...trusted, { ssid, bssids: [bssid] }];
  if (existing.bssids.includes(bssid)) return [...trusted];
  return trusted.map((entry) => (entry === existing ? { ssid, bssids: [...entry.bssids, bssid] } : entry));
}

export function forgetNetwork(ssid: string, trusted: readonly TrustedNetwork[]): TrustedNetwork[] {
  return trusted.filter((entry) => entry.ssid !== ssid);
}

export function parseTrustedNetworks(raw: unknown): TrustedNetwork[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): TrustedNetwork[] => {
    if (entry === null || typeof entry !== 'object') return [];
    const { ssid, bssids } = entry as Record<string, unknown>;
    if (typeof ssid !== 'string' || ssid.length === 0 || !Array.isArray(bssids)) return [];
    const kept = bssids.filter((bssid): bssid is string => typeof bssid === 'string' && bssid.length > 0);
    return kept.length === 0 ? [] : [{ ssid, bssids: kept }];
  });
}

function networkKey(network: NetworkInfo): string | null {
  if (!network.connected) return null;
  if (!network.wifi) return 'mobile';
  // The connection id makes a direct switch to another Wi-Fi a new network even when Android hides both names.
  return `wifi:${network.ssid ?? '?'}:${network.bssid ?? '?'}:${network.connection ?? '?'}`;
}

export interface AutoConnectInput {
  enabled: boolean;
  network: NetworkInfo;
  trusted: readonly TrustedNetwork[];
  tunnelState: VpnStatusState;
  scanning: boolean;
  /** homeTrusted() for this network; omitted or false means only the named list counts, as before. */
  home?: boolean;
}

// Decides once per network: a disconnect the user makes on that network is not undone until the network changes.
export function autoConnectDecision(previousKey: string | null, input: AutoConnectInput): { key: string | null; connect: boolean } {
  const key = networkKey(input.network);
  if (key === null || key === previousKey) return { key, connect: false };
  const idle = input.tunnelState === 'disconnected' || input.tunnelState === 'error';
  const trusted = isTrusted(input.network, input.trusted) || (input.home === true && input.network.wifi);
  return { key, connect: input.enabled && idle && !input.scanning && !trusted };
}

// A copy of sanitizeName (packages/core device-names.ts, HomeNet's cleaner for names from the LAN): any access point
// nearby can broadcast an SSID with bidi, control or invisible characters. trusted-wifi.test.ts checks the two agree.
// Display only: matching and storage keep the raw SSID.
const CONTROLS = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
const VISIBLE = /[^\s\u00ad\u034f\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u2060-\u2064\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0]/;

export function cleanSsid(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.replace(CONTROLS, '').replace(/\s+/g, ' ').trim();
  const name = Array.from(clean).slice(0, 64).join('').trim();
  return VISIBLE.test(name) ? name : null;
}

/** The SSID as shown on screen. */
export function ssidLabel(ssid: string): string {
  return cleanSsid(ssid) ?? 'Wi-Fi with a blank name';
}

export function describeNetwork(network: NetworkInfo | null, trusted: readonly TrustedNetwork[], home = false): string {
  if (network === null) return 'Checking the network';
  if (!network.connected) return 'No network';
  if (!network.wifi) return 'Mobile data, not trusted';
  if (home && !isTrusted(network, trusted)) return network.ssid === null ? 'Your home Wi-Fi, trusted by HomeNet' : `${ssidLabel(network.ssid)}, trusted by HomeNet`;
  if (network.ssid === null || network.bssid === null) {
    return 'Wi-Fi with a hidden name. Turn on Location and allow precise location for TunnelWall.';
  }
  return isTrusted(network, trusted) ? `${ssidLabel(network.ssid)}, trusted` : `${ssidLabel(network.ssid)}, not trusted`;
}
