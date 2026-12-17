// "Export my devices" / "Import my devices": a plain JSON file of the names, tags and trusted flags the owner made, so a phone change
// does not lose them. Never in it: the guest Wi-Fi password, the saved home's router ID, ports, addresses, gateway or any scan detail.
import type { StoredDevice, StoredNetwork } from './device-repository.ts';
import { stripControls } from './device-names.ts';

export const BACKUP_FORMAT = 'homenet-devices';
export const BACKUP_VERSION = 1;
/** A file bigger than this is refused before it is parsed. */
export const BACKUP_MAX_BYTES = 2_000_000;
const MAX_DEVICES = 5000;
const MAX_NETWORKS = 200;
const MAX_TEXT = 200;

/** Shown before the picker opens. */
export const BACKUP_WARNING =
  'This file is plain text. It lists your devices, their hardware addresses and the names you gave them.';

/** A network id as written in the file: hashed with this file's random salt, so the file never carries the on-phone id (itself a hash of the gateway address). */
export function saltedNetworkId(salt: string, networkId: string): string {
  let hash = 0x811c9dc5;
  const input = `${salt}|${networkId}`;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `sn_${hash.toString(16).padStart(8, '0')}`;
}

const SALT = /^[0-9a-f]{16}$/;
const FILE_ID = /^sn_[0-9a-f]{8}$/;

export interface BackupNetwork {
  /** saltedNetworkId(salt, on-phone id): only matches a phone that already has that network. */
  id: string;
  /** Only a name the owner gave; null when there is none (the subnet is not exported). */
  label: string | null;
}

export interface BackupDevice {
  networkId: string;
  /** Lower-case aa:bb:cc:dd:ee:ff; null when the device never gave one (it cannot be matched on import). */
  mac: string | null;
  /** Best name the scan found (friendly, mDNS, NetBIOS, hostname, model). */
  lastKnownName: string | null;
  /** The name the owner gave. */
  ownerName: string | null;
  person: string | null;
  trusted: boolean;
  firstSeenAt: number;
  lastSeenAt: number;
}

export interface DeviceBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: number;
  /** 16 random hex characters, new for every file. */
  salt: string;
  networks: BackupNetwork[];
  devices: BackupDevice[];
}

export function normalizeMac(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const hex = raw.trim().toLowerCase().replace(/[:\-.]/g, '');
  if (!/^[0-9a-f]{12}$/.test(hex)) return null;
  return hex.match(/../g)!.join(':');
}

const clean = (v: string | null | undefined): string | null => {
  const t = v?.trim();
  // By code point, so a cut never leaves half an emoji.
  return t ? Array.from(t).slice(0, MAX_TEXT).join('') : null;
};

// A router's reverse-DNS name is often the address itself ("192.168.1.20", "192-168-1-20.lan"): that is no name, and the file carries no addresses.
const ADDRESS_LIKE = /(\d{1,3}[-_.]){3}\d{1,3}/;

export function lastKnownName(d: StoredDevice): string | null {
  const hostname = clean(d.hostname);
  const host = hostname !== null && !ADDRESS_LIKE.test(hostname) ? hostname : null;
  return clean(d.friendlyName) ?? clean(d.mdnsName) ?? clean(d.netbiosName) ?? host ?? clean(d.model);
}

/** Devices with a hardware address or something the owner typed or ticked; plain scan rows with neither are left out. */
export function buildDeviceBackup(
  networks: readonly StoredNetwork[],
  devicesByNetwork: Readonly<Record<string, readonly StoredDevice[]>>,
  now: number,
  salt: string,
): DeviceBackup {
  const ids = new Set(networks.map((n) => n.networkId));
  const out: BackupDevice[] = [];
  for (const [networkId, list] of Object.entries(devicesByNetwork)) {
    if (!ids.has(networkId)) continue;
    for (const d of list) {
      const mac = normalizeMac(d.mac);
      const ownerName = clean(d.customName);
      const person = clean(d.person);
      if (!mac && !ownerName && !person && !d.isTrusted) continue;
      out.push({
        networkId: saltedNetworkId(salt, networkId),
        mac,
        lastKnownName: lastKnownName(d),
        ownerName,
        person,
        trusted: d.isTrusted,
        firstSeenAt: d.firstSeenAt,
        lastSeenAt: d.lastSeenAt,
      });
    }
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    salt,
    networks: networks.map((n) => ({ id: saltedNetworkId(salt, n.networkId), label: clean(n.customName) })),
    devices: out,
  };
}

/** 64 random bits as hex; Math.random is enough, the salt is not a secret. */
export function newBackupSalt(random: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < 16; i += 1) out += Math.floor(random() * 16).toString(16);
  return out;
}

export function serializeDeviceBackup(backup: DeviceBackup): string {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

export function backupFileName(now: number): string {
  return `homenet-devices-${new Date(now).toISOString().slice(0, 10)}.json`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
// A file is outside text: names and tags are cleaned like the names a scan finds before they can reach a screen or a share.
const str = (v: unknown): string | null => (typeof v === 'string' ? clean(stripControls(v)) : null);
const time = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

export type ParseResult = { ok: true; backup: DeviceBackup } | { ok: false; message: string };

/** Never throws. Rows that do not fit are dropped one by one; a wrong format or a newer version refuses the whole file. */
export function parseDeviceBackup(text: string): ParseResult {
  if (text.length > BACKUP_MAX_BYTES) return { ok: false, message: 'That file is too big to be a HomeNet export.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: 'That file is not a HomeNet export. Pick the file HomeNet saved.' };
  }
  if (!isObj(raw) || raw.format !== BACKUP_FORMAT) {
    return { ok: false, message: 'That file is not a HomeNet export. Pick the file HomeNet saved.' };
  }
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) {
    return { ok: false, message: 'That export has no version number, so HomeNet will not read it.' };
  }
  if (raw.version > BACKUP_VERSION) {
    return { ok: false, message: 'That export is from a newer HomeNet. Update HomeNet, then try again.' };
  }
  if (typeof raw.salt !== 'string' || !SALT.test(raw.salt)) {
    return { ok: false, message: 'That file is not a HomeNet export. Pick the file HomeNet saved.' };
  }
  const networks: BackupNetwork[] = [];
  for (const n of Array.isArray(raw.networks) ? raw.networks.slice(0, MAX_NETWORKS) : []) {
    if (isObj(n) && typeof n.id === 'string' && FILE_ID.test(n.id)) networks.push({ id: n.id, label: str(n.label) });
  }
  const devices: BackupDevice[] = [];
  for (const d of Array.isArray(raw.devices) ? raw.devices.slice(0, MAX_DEVICES) : []) {
    if (!isObj(d) || typeof d.networkId !== 'string' || !FILE_ID.test(d.networkId)) continue;
    devices.push({
      networkId: d.networkId,
      mac: normalizeMac(d.mac),
      lastKnownName: str(d.lastKnownName),
      ownerName: str(d.ownerName),
      person: str(d.person),
      trusted: d.trusted === true,
      firstSeenAt: time(d.firstSeenAt),
      lastSeenAt: time(d.lastSeenAt),
    });
  }
  return { ok: true, backup: { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: time(raw.exportedAt), salt: raw.salt, networks, devices } };
}

export interface ImportPlan {
  /** Rows to save: the local row with the imported name, tag or trusted flag applied. */
  updates: StoredDevice[];
  /** Devices in the file that carry a name, tag or trusted flag. */
  inFile: number;
  /** Of those, how many match a device on this phone (same MAC, same network id). */
  matched: number;
  /** Of the matched, how many would change something. */
  changed: number;
}

/**
 * An imported value applies only to a device with the same MAC on the same network id, and never over something already set on
 * this phone: a name or tag is filled only where the phone has none, and trusted is only ever turned on. Nothing else changes.
 */
export function planImport(
  backup: DeviceBackup,
  devicesByNetwork: Readonly<Record<string, readonly StoredDevice[]>>,
): ImportPlan {
  const idByFileId = new Map(Object.keys(devicesByNetwork).map((id) => [saltedNetworkId(backup.salt, id), id]));
  const updates = new Map<number, StoredDevice>();
  let inFile = 0;
  let matched = 0;
  for (const b of backup.devices) {
    if (!b.ownerName && !b.person && !b.trusted) continue;
    inFile += 1;
    if (!b.mac) continue;
    const localId = idByFileId.get(b.networkId);
    const local = (localId === undefined ? [] : devicesByNetwork[localId] ?? []).find((d) => normalizeMac(d.mac) === b.mac && d.id !== null);
    if (!local || local.id === null) continue;
    matched += 1;
    const base = updates.get(local.id) ?? local;
    const next: StoredDevice = {
      ...base,
      customName: clean(base.customName) ? base.customName : b.ownerName ?? base.customName,
      person: clean(base.person) ? base.person : b.person ?? base.person,
      isTrusted: base.isTrusted || b.trusted,
    };
    if (next.customName !== base.customName || next.person !== base.person || next.isTrusted !== base.isTrusted) {
      updates.set(local.id, next);
    }
  }
  return { updates: [...updates.values()], inFile, matched, changed: updates.size };
}

export function importSummary(plan: ImportPlan): string {
  if (plan.inFile === 0) return 'This file has no names, tags or trusted devices to bring in.';
  if (plan.matched === 0) return `The file has ${plan.inFile} named devices, but none is on this phone's saved networks yet. Scan your Wi-Fi first, then import again.`;
  if (plan.changed === 0) return `${plan.matched} of ${plan.inFile} devices are here already, with nothing new to add.`;
  return `${plan.changed} of ${plan.inFile} devices will get a name, tag or trusted flag. Names and tags you already set on this phone stay as they are.`;
}

export type FileOutcome = 'saved' | 'picked' | 'cancelled' | 'failed' | 'not_supported';
export interface FileResult {
  outcome: FileOutcome;
  /** The file's text, only with 'picked'. */
  text: string | null;
}

/** The system file picker, owner-started on a tap: a save screen and an open screen, nothing automatic. */
export interface DeviceFileBinding {
  saveTextFile(fileName: string, text: string): Promise<FileResult>;
  pickTextFile(): Promise<FileResult>;
}

export function parseFileResult(raw: unknown): FileResult {
  if (!isObj(raw) || raw.supported !== true) return { outcome: 'not_supported', text: null };
  const outcome = raw.outcome;
  if (outcome === 'picked' && typeof raw.text === 'string') return { outcome, text: raw.text };
  if (outcome === 'saved' || outcome === 'cancelled') return { outcome, text: null };
  return { outcome: 'failed', text: null };
}
