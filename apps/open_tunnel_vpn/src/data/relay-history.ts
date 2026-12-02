/**
 * Relay memory on disk: which relays connected before and which keep failing, in the same local
 * sqlite database as the node cache (lazy `CREATE TABLE IF NOT EXISTS`, like the other stores).
 * The ranking is pure and lives in `open-tunnel-core` (`relay-memory.ts`).
 *
 * The last 10 relays that connected keep their node record with the sanitized config, so a list
 * fetch that fails or comes back empty can still offer them. Nothing here leaves the phone, and
 * the database dies with the app (backups are off).
 */
import {
  REMEMBERED_RELAYS,
  createVpnNode,
  recordRelayFailure,
  recordRelayOk,
  type RelayHistoryEntry,
  type VpnNode,
} from 'open-tunnel-core';
import type { SqliteDriver, SqliteRowSet } from './sqlite-driver.ts';

const RELAY_HISTORY_SQL = `
CREATE TABLE IF NOT EXISTS relay_history (
  id TEXT PRIMARY KEY NOT NULL,
  host_name TEXT NOT NULL,
  last_ok_ms INTEGER,
  fails INTEGER NOT NULL DEFAULT 0,
  last_fail_ms INTEGER,
  last_rtt_ms INTEGER,
  node_json TEXT,
  touched_ms INTEGER NOT NULL
);
`;

/** Rows kept at most; the oldest touched go first. */
export const HISTORY_ROWS = 200;

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

function entryFromRow(row: SqliteRowSet): RelayHistoryEntry {
  return {
    id: String(row.id),
    lastOkMs: num(row.last_ok_ms),
    fails: Math.max(0, num(row.fails) ?? 0),
    lastFailMs: num(row.last_fail_ms),
    lastRttMs: num(row.last_rtt_ms),
  };
}

function nodeToJson(node: VpnNode): string {
  return JSON.stringify({
    hostName: node.hostName, ip: node.ip, port: node.port, transportProto: node.transportProto,
    score: node.score, pingMs: node.pingMs, speedBps: node.speedBps, countryLong: node.countryLong,
    countryShort: node.countryShort, numSessions: node.numSessions, uptimeMs: node.uptimeMs,
    operatorName: node.operatorName, ovpnConfigRaw: node.ovpnConfigRaw, protocol: node.protocol,
    measuredRttMs: node.measuredRttMs, fitnessScore: node.fitnessScore,
  });
}

/** A damaged row reads as no relay, never as a throw. */
function nodeFromJson(raw: unknown): VpnNode | null {
  if (typeof raw !== 'string') return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const str = (x: unknown) => (typeof x === 'string' ? x : null);
    const hostName = str(v.hostName);
    const ip = str(v.ip);
    const config = str(v.ovpnConfigRaw);
    const port = num(v.port);
    if (hostName === null || ip === null || config === null || config.length === 0 || port === null) return null;
    const base = createVpnNode({
      hostName, ip, port,
      transportProto: v.transportProto === 'tcp' ? 'tcp' : 'udp',
      score: num(v.score) ?? 0, pingMs: num(v.pingMs) ?? 0, speedBps: num(v.speedBps) ?? 0,
      countryLong: str(v.countryLong) ?? '', countryShort: str(v.countryShort) ?? '',
      numSessions: num(v.numSessions) ?? 0, uptimeMs: num(v.uptimeMs) ?? 0,
      operatorName: str(v.operatorName) ?? '', ovpnConfigRaw: config,
      protocol: v.protocol === 'wireguard' ? 'wireguard' : 'openvpn',
    });
    return Object.freeze({
      ...base,
      measuredRttMs: num(v.measuredRttMs),
      fitnessScore: typeof v.fitnessScore === 'number' && Number.isFinite(v.fitnessScore) ? v.fitnessScore : 0,
    });
  } catch {
    return null;
  }
}

export class RelayHistoryStore {
  private readonly driver: SqliteDriver;
  private ready = false;

  constructor(driver: SqliteDriver) {
    this.driver = driver;
  }

  async open(): Promise<void> {
    if (this.ready) return;
    await this.driver.run(RELAY_HISTORY_SQL, []);
    this.ready = true;
  }

  /** Every row, for ranking. */
  async loadAll(): Promise<RelayHistoryEntry[]> {
    await this.open();
    return (await this.driver.all('SELECT id, last_ok_ms, fails, last_fail_ms, last_rtt_ms FROM relay_history', [])).map(entryFromRow);
  }

  /** The relay connected: clears its failures and keeps its record (with config) for later. */
  async recordSuccess(node: VpnNode, nowMs: number): Promise<void> {
    if (node.ovpnConfigRaw.length === 0) return; // a label-only node has no config to keep
    await this.open();
    await this.driver.transaction(async () => {
      const previous = await this.read(node.id);
      const next = recordRelayOk(previous, node.id, node.measuredRttMs, nowMs);
      await this.write(next, node.hostName, nodeToJson(node), nowMs);
      await this.prune();
    });
  }

  /** The relay failed to connect or dropped; the record of an earlier success stays. */
  async recordFailure(id: string, hostName: string, nowMs: number): Promise<void> {
    await this.open();
    await this.driver.transaction(async () => {
      const previous = await this.read(id);
      const next = recordRelayFailure(previous, id, nowMs);
      const kept = await this.driver.first('SELECT node_json FROM relay_history WHERE id = ?', [id]);
      await this.write(next, hostName, typeof kept?.node_json === 'string' ? kept.node_json : null, nowMs);
      await this.prune();
    });
  }

  /** The last relays that connected, newest first, with their config. A failed fetch can still offer these. */
  async loadRemembered(limit: number = REMEMBERED_RELAYS): Promise<VpnNode[]> {
    await this.open();
    const rows = await this.driver.all(
      'SELECT node_json FROM relay_history WHERE last_ok_ms IS NOT NULL AND node_json IS NOT NULL ORDER BY last_ok_ms DESC LIMIT ?',
      [limit],
    );
    return rows.map((row) => nodeFromJson(row.node_json)).filter((node): node is VpnNode => node !== null);
  }

  private async read(id: string): Promise<RelayHistoryEntry | undefined> {
    const row = await this.driver.first('SELECT id, last_ok_ms, fails, last_fail_ms, last_rtt_ms FROM relay_history WHERE id = ?', [id]);
    return row === null ? undefined : entryFromRow(row);
  }

  private async write(entry: RelayHistoryEntry, hostName: string, nodeJson: string | null, nowMs: number): Promise<void> {
    await this.driver.run(
      `INSERT INTO relay_history (id, host_name, last_ok_ms, fails, last_fail_ms, last_rtt_ms, node_json, touched_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         host_name = excluded.host_name, last_ok_ms = excluded.last_ok_ms, fails = excluded.fails,
         last_fail_ms = excluded.last_fail_ms, last_rtt_ms = excluded.last_rtt_ms,
         node_json = excluded.node_json, touched_ms = excluded.touched_ms`,
      [entry.id, hostName, entry.lastOkMs, entry.fails, entry.lastFailMs, entry.lastRttMs, nodeJson, nowMs],
    );
  }

  /** Configs beyond the newest ten successes are dropped (their ranking history stays); old rows go past the row cap. */
  private async prune(): Promise<void> {
    await this.driver.run(
      `UPDATE relay_history SET node_json = NULL WHERE node_json IS NOT NULL AND id NOT IN (
         SELECT id FROM relay_history WHERE last_ok_ms IS NOT NULL ORDER BY last_ok_ms DESC LIMIT ?)`,
      [REMEMBERED_RELAYS],
    );
    await this.driver.run(
      'DELETE FROM relay_history WHERE id NOT IN (SELECT id FROM relay_history ORDER BY touched_ms DESC LIMIT ?)',
      [HISTORY_ROWS],
    );
  }
}
