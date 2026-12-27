import { AiError, type AiErrorKind } from './types.ts';

/** Finished parts of one long job, each under a hash of the text it was made from, so a retry sends only the rest. */
export interface PartStore {
  read(source: string): Promise<string | null>;
  write(source: string, body: string): Promise<void>;
}

export interface PartsJob<L, T> {
  parts: L[][];
  /** Names what the part sends, so a saved result is used only for the very same text. */
  source(part: L[]): string;
  send(part: L[]): Promise<T>;
  /** Reads a saved result back; it throws when the record is damaged, and the part is sent again. */
  revive(saved: unknown, part: L[]): T;
  store?: PartStore;
}

export interface PartsResult<L, T> {
  done: { part: L[]; value: T }[];
  missed: { part: L[]; error: AiError }[];
  /** The service stopped answering, so nothing more should be sent now. */
  stopped: boolean;
}

/** Stored in place of a part that was too long, so the next run goes straight to its halves. */
const HALVED = 'halved';

/** The owner or the network has to act first, so every later part would fail the same way. */
export const STOPPING: readonly AiErrorKind[] = ['auth', 'offline', 'rate'];

/** No answer came. Once can be chance; twice in a row the service is away or overloaded, and every timeout is billed. */
const SILENT: readonly AiErrorKind[] = ['unanswered', 'timeout'];

export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/** Neighbours together while they fit the budget; one that is over it by itself stays alone. */
export function pack<T>(xs: readonly T[], size: (x: T) => number, budget: number): T[][] {
  const out: T[][] = [];
  let used = 0;
  for (const x of xs) {
    const n = size(x);
    const last = out.at(-1);
    if (last && used + n <= budget) {
      last.push(x);
      used += n;
    } else {
      out.push([x]);
      used = n;
    }
  }
  return out;
}

/**
 * One part at a time, in order. A part that fails is left out and named; the others are kept. After two without an answer in a
 * row nothing more is sent, but parts finished in an earlier run still count. Throws only when none worked or the owner has to act.
 */
export async function runParts<L, T>(o: PartsJob<L, T>): Promise<PartsResult<L, T>> {
  const queue = [...o.parts];
  const done: PartsResult<L, T>['done'] = [];
  const missed: PartsResult<L, T>['missed'] = [];
  const halve = (part: L[]) => {
    const half = Math.ceil(part.length / 2);
    queue.unshift(part.slice(0, half), part.slice(half));
  };
  // Losing a record only costs one request on a retry.
  const keep = (part: L[], value: T | typeof HALVED) => o.store?.write(o.source(part), JSON.stringify(value)).catch(() => {});
  let silent = false;
  let stop: AiError | null = null;
  while (queue.length) {
    const part = queue.shift()!;
    try {
      const saved = JSON.parse((await o.store?.read(o.source(part))) ?? 'null') as unknown;
      if (saved === HALVED && part.length > 1) {
        halve(part);
        continue;
      }
      if (saved !== null) {
        done.push({ part, value: o.revive(saved, part) });
        continue;
      }
    } catch {
      // an unreadable record: the part is sent again
    }
    if (stop) {
      missed.push({ part, error: stop });
      continue;
    }
    try {
      const value = await o.send(part);
      done.push({ part, value });
      silent = false;
      await keep(part, value);
    } catch (e) {
      if (!(e instanceof AiError) || STOPPING.includes(e.kind)) throw e;
      if (e.kind === 'too_long' && part.length > 1) {
        await keep(part, HALVED);
        halve(part);
        continue;
      }
      missed.push({ part, error: e });
      if (SILENT.includes(e.kind) && silent) stop = e;
      silent = SILENT.includes(e.kind);
    }
  }
  if (!done.length && missed.length) throw missed[0].error;
  return { done, missed, stopped: stop !== null };
}

/** The first and last entry of each stretch the parts cover, side by side parts as one; `all` is the list they were cut from. */
export function joinNeighbours<L>(parts: readonly L[][], all: readonly L[]): [L, L][] {
  const out: [L, L][] = [];
  for (const part of parts) {
    const last = out.at(-1);
    const end = part[part.length - 1];
    if (last && all.indexOf(last[1]) + 1 === all.indexOf(part[0])) last[1] = end;
    else out.push([part[0], end]);
  }
  return out;
}
