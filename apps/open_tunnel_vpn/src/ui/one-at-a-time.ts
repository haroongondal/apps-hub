/**
 * Runs one start at a time. Pure TypeScript, Hermes-safe.
 *
 * A tap on a relay reads the cache and saves the choice before the tunnel says it is connecting, so for that moment
 * the shield and the list still read as disconnected. A second tap then started a second tunnel start, and the two
 * could finish in either order: the screen named one relay while the tunnel ran on the other. The flag is set before
 * the first await, so a second tap is dropped until the first start has returned.
 */
export async function oneAtATime<T>(running: { current: boolean }, run: () => Promise<T>): Promise<T | undefined> {
  if (running.current) return undefined;
  running.current = true;
  try {
    return await run();
  } finally {
    running.current = false;
  }
}
