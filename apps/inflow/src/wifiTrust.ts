// "This Wi-Fi isn't trusted" under Pay with Deputy. It only informs: the Pay button never waits for it, and any failure is no line.
// The native read (InflowWifi.untrustedWifi) asks AppLinkTarget first and gives up at 2 s; this side gives up a little later.

export const UNTRUSTED_WIFI_LINE = "This Wi-Fi isn't trusted";
export const READ_DEADLINE_MS = 2_500;

/**
 * Wraps the native read: true only for a real `true`; a missing module, a throw, a rejection or no answer by the deadline is false.
 * Rows that mount together share one read, so a list of bills asks TunnelWall once.
 */
export function shieldReader(read: (() => Promise<unknown>) | null, timeoutMs: number = READ_DEADLINE_MS): () => Promise<boolean> {
  let inFlight: Promise<boolean> | null = null;
  return () => {
    if (read === null) return Promise.resolve(false);
    if (inFlight !== null) return inFlight;
    const p = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs);
      const done = (v: boolean) => {
        clearTimeout(timer);
        resolve(v);
      };
      try {
        Promise.resolve(read()).then((v) => done(v === true), () => done(false));
      } catch {
        done(false);
      }
    });
    inFlight = p;
    void p.then(() => {
      if (inFlight === p) inFlight = null;
    });
    return p;
  };
}
