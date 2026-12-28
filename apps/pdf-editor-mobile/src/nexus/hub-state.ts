import type { ErrorKind } from 'ai-hub-client/src/contract.ts';

/** What Nexus can say about AI hub: ready, or the one thing the owner has to do. */
export type HubState = 'ready' | 'missing' | 'not-allowed' | 'no-key' | 'version';
export type HubProblem = Exclude<HubState, 'ready'>;

export function hubStateOf(kind: ErrorKind): HubProblem | null {
  if (kind === 'hub-missing') return 'missing';
  if (kind === 'not-allowed') return 'not-allowed';
  if (kind === 'no-key') return 'no-key';
  if (kind === 'version') return 'version';
  return null;
}

export interface HubCopy {
  title: string;
  body: string;
  button: string;
  opens: 'store' | 'ai-hub';
}

export const HUB_COPY: Record<HubProblem, HubCopy> = {
  missing: {
    title: 'AI needs AI hub',
    body: 'Install AI hub to transcribe, find ideas and ask questions. Until then nothing leaves this phone.',
    button: 'Install AI hub',
    opens: 'store',
  },
  'not-allowed': {
    title: 'Allow Nexus in AI hub',
    body: 'Open AI hub and turn Nexus on. Until then nothing leaves this phone.',
    button: 'Open AI hub',
    opens: 'ai-hub',
  },
  'no-key': {
    title: 'Add a key in AI hub',
    body: 'AI hub has no key for this yet. Open AI hub and add one.',
    button: 'Open AI hub',
    opens: 'ai-hub',
  },
  version: {
    title: 'Update AI hub',
    body: 'This AI hub is too old for Nexus. Update it from the Store.',
    button: 'Open the Store',
    opens: 'store',
  },
};

/** The queue row and the Stream notice when AI hub keeps not answering though the phone has a connection. */
export const WAITING_LINE = 'Waiting for AI hub to answer';

/** The queue row when the call failed because the phone itself has no connection. */
export const OFFLINE_LINE = 'Waiting for a connection';

/** A queue row's message when Gemini or Groq is limiting requests; the same words reach an item's label. */
export const BUSY_LINE = 'AI hub is busy. Nexus tries again in a moment.';

/** Shown on Stream while items wait for an answer, so a hub that never answers (bad keys, a service that is down) is not silent. */
export const WAITING_COPY: HubCopy = {
  title: 'AI hub is not answering',
  body: 'Items wait. Nexus tries again by itself every few minutes while it is open, and each time you open it. If this stays, open AI hub and check its keys, then your connection.',
  button: 'Open AI hub',
  opens: 'ai-hub',
};

/** Shown on Stream instead of the notice above when the phone itself has no connection. */
export const OFFLINE_COPY = {
  title: 'This phone has no connection',
  body: 'Items wait. Nexus sends them by itself once there is Wi-Fi or mobile data and Nexus is open.',
};

/** Shown on Stream while the AI service is limiting requests; there is nothing for the owner to fix. */
export const BUSY_COPY = {
  title: 'AI hub is busy',
  body: 'Gemini or Groq is limiting how fast Nexus can send things. Items wait, and Nexus tries again by itself every few minutes while it is open. There is nothing to fix.',
};

/**
 * The one notice for the messages on the queued items: no connection first, then AI hub not answering, then a busy service.
 * An item keeps its last message until its next try, so "no connection" counts only while the phone still has none.
 */
export function pauseOf(errors: readonly (string | null)[], offline: boolean): 'offline' | 'waiting' | 'busy' | null {
  if (offline && (errors.includes(OFFLINE_LINE) || errors.includes(WAITING_LINE))) return 'offline';
  if (errors.includes(WAITING_LINE)) return 'waiting';
  return errors.includes(BUSY_LINE) ? 'busy' : null;
}

export const READY_MS = 60_000;

export interface HubGateOptions {
  check(): Promise<HubState>;
  now?(): number;
}

/** A problem stays until `forget` (the owner went to fix it and came back); a ready answer is trusted for a minute. */
export function hubGate({ check, now = Date.now }: HubGateOptions) {
  let known: { state: HubState; at: number } | null = null;
  return {
    async state(): Promise<HubState> {
      if (known && (known.state !== 'ready' || now() - known.at < READY_MS)) return known.state;
      const state = await check();
      known = { state, at: now() };
      return state;
    },
    set(state: HubState): void {
      known = { state, at: now() };
    },
    forget(): void {
      known = null;
    },
  };
}
