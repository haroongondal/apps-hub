/**
 * DnsBenchmark — FR-3 hop 3 (SPEC §5 / Phase 2). Measures OS resolver
 * wall-time (`InetAddress` / `getaddrinfo` bridge) against a standard
 * domain. Three fresh-name attempts (see freshDnsName) keep the average stable; only
 * a plain lookup must work first (otherwise DNS is reported as broken and nothing is timed);
 * after that a fresh name's NXDOMAIN counts as a measured round trip.
 */
import type { DnsBenchmarkResult, DnsResolution } from './model.ts';
import type { NetLensNativeBinding } from './native-binding.ts';

/** Standard domain resolved by the benchmark (PRD FR-3). */
export const DEFAULT_DNS_BENCHMARK_HOSTNAME = 'example.com';
/** Sequential resolution attempts. */
export const DEFAULT_DNS_ATTEMPTS = 3;

/** Characters a fresh DNS label may use (lowercase letters and digits only). */
const LABEL_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const FRESH_LABEL_RANDOM_CHARS = 12;

/**
 * A name nobody has asked for before: `hn-<12 random chars>.<hostname>`. The OS resolver
 * cannot answer it from its cache, so the time measured is a real round trip. Under
 * example.com it normally gets an NXDOMAIN, which is still a full answer from the resolver.
 * `random` is injectable so tests are exact; it must return values in [0, 1).
 */
export function freshDnsName(hostname: string, random: () => number = Math.random): string {
  let label = 'hn-';
  for (let i = 0; i < FRESH_LABEL_RANDOM_CHARS; i += 1) {
    const value = random();
    const index = Math.min(LABEL_ALPHABET.length - 1, Math.max(0, Math.floor(value * LABEL_ALPHABET.length)));
    label += LABEL_ALPHABET[index];
  }
  return `${label}.${hostname}`;
}

export interface DnsBenchmarkOptions {
  /** Domain to resolve. Default `example.com`. */
  hostname?: string;
  /** Timed fresh-name attempts. Default 3. */
  attempts?: number;
  /** Random source for the fresh labels (tests only). */
  random?: () => number;
}

export class DnsBenchmark {
  private readonly binding: NetLensNativeBinding;

  constructor(binding: NetLensNativeBinding) {
    this.binding = binding;
  }

  /**
   * One plain lookup of the hostname proves the resolver works and supplies the answers shown
   * to the owner. Then each timed attempt resolves a fresh random name under it, so attempts 2
   * and 3 cannot be served from the resolver's cache. Once the plain lookup has worked, a
   * fresh name that gets no address (NXDOMAIN) still counts as a measured round trip. If the
   * plain lookup fails, DNS is reported as not working and nothing is timed.
   */
  async benchmark(options: DnsBenchmarkOptions = {}): Promise<DnsBenchmarkResult> {
    const hostname = options.hostname ?? DEFAULT_DNS_BENCHMARK_HOSTNAME;
    const attempts = Math.max(1, Math.floor(options.attempts ?? DEFAULT_DNS_ATTEMPTS));
    const random = options.random ?? Math.random;

    const addresses: string[] = [];
    const check: DnsResolution | null = await this.binding.resolveHostname(hostname);
    if (!check) {
      return { hostname, resolveMs: null, addresses, success: false, attemptCount: attempts, attemptDurationsMs: [] };
    }
    if (!check.success || check.addresses.length === 0) {
      return { hostname, resolveMs: null, addresses, success: false, attemptCount: 1, attemptDurationsMs: [check.durationMs] };
    }
    for (const address of check.addresses) {
      if (!addresses.includes(address)) addresses.push(address);
    }

    const attemptDurationsMs: number[] = [];
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const resolution: DnsResolution | null = await this.binding.resolveHostname(freshDnsName(hostname, random));
      if (!resolution) continue; // bridge unavailable: no wall time known
      attemptDurationsMs.push(resolution.durationMs);
    }

    const resolveMs =
      attemptDurationsMs.length === 0
        ? null
        : attemptDurationsMs.reduce((sum, ms) => sum + ms, 0) / attemptDurationsMs.length;

    return {
      hostname,
      resolveMs,
      addresses,
      success: true,
      attemptCount: attempts,
      attemptDurationsMs,
    };
  }
}
