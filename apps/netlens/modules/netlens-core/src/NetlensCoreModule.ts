import { requireNativeModule } from 'expo';

/**
 * JavaScript contract of the native `NetLensCore` module (see
 * docs/netlens/SPEC.md §3). Event payloads live in @apps-hub/core (module
 * src/index.ts adapter) so both platforms stay schema-identical. Expo
 * Modules runtime makes the module object itself an EventEmitter (SDK 52+),
 * so listeners attach directly via `addListener(name, cb)` → {remove}.
 */
export interface NetlensCoreApi {
  getNetworkInterfaceInfo(): Promise<Record<string, unknown> | null>;
  /** timeoutMs: missing means 350 ms, anything else is clamped to 50..2000 ms on both platforms. */
  startTcpScan(hostIps: string[], ports: number[], timeoutMs?: number | null): Promise<void>;
  stopTcpScan(): Promise<void>;
  startServiceDiscovery(timeoutMs: number): Promise<void>;
  stopServiceDiscovery(): Promise<void>;
  /**
   * SPEC §5: single TCP handshake; the payload carries `outcome`
   * (open|refused|timeout|unreachable) and `rttMs` (number|null; valid for
   * open AND refused/RST carriers per hard rule #2).
   */
  measureTcpHandshake(
    ip: string,
    port: number,
    timeoutMs: number,
  ): Promise<Record<string, unknown>>;
  /**
   * SPEC §5: native resolver bridge (Android InetAddress / iOS getaddrinfo),
   * IPv4-first. Payload: hostname, addresses, durationMs, success.
   */
  resolveHostname(hostname: string): Promise<Record<string, unknown> | null>;
  /** One datagram out, first reply back as bytes; null on timeout or error. */
  udpRequest(
    ip: string,
    port: number,
    payload: number[],
    timeoutMs: number,
  ): Promise<number[] | null>;
  /** One Wake-on-LAN datagram to a private IPv4 address; rejects on invalid args or send failure. */
  sendUdpBroadcast(ip: string, port: number, payload: number[]): Promise<void>;
  /** Connect, write `request`, read up to `maxBytes`; UTF-8 text, or null on failure. */
  tcpFetch(
    ip: string,
    port: number,
    request: string,
    timeoutMs: number,
    maxBytes: number,
  ): Promise<string | null>;
  /** Background checks; Android answers `supported: true` with settings, people and newDevices, iOS `{ supported: false }`. */
  getHomeWatch(): Promise<Record<string, unknown>>;
  setHomeWatch(
    settings: Record<string, unknown>,
    snapshot: Record<string, unknown> | null,
  ): Promise<Record<string, unknown>>;
  /** Refreshes the stored home's label and URL and the device snapshot; the stored switches are never touched. */
  syncHomeWatch(home: Record<string, unknown>, snapshot: Record<string, unknown>): Promise<Record<string, unknown>>;
  markDeviceMine(ip: string): Promise<Record<string, unknown>>;
  /** Automatic connection checks; iOS answers `{ supported: false }`. */
  getLinkWatch(): Promise<Record<string, unknown>>;
  setLinkWatch(on: boolean): Promise<Record<string, unknown>>;
  proposeDeputyTask(task: string, context: string): Promise<Record<string, unknown>>;
  saveTextFile(fileName: string, text: string): Promise<Record<string, unknown>>;
  pickTextFile(): Promise<Record<string, unknown>>;
  addListener(
    eventName: string,
    listener: (...args: any[]) => void,
  ): { remove(): void };
}

export default requireNativeModule<NetlensCoreApi>('NetLensCore');
