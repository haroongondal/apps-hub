import { StoreManifestSchema, type StoreManifest } from '@apps-hub/store-manifest';
import { z } from 'zod';

z.config({ jitless: true });

export interface Credentials {
  apiUrl: string;
  token: string;
}

const base = (c: Credentials) => c.apiUrl.replace(/\/$/, '');
const headers = (c: Credentials) => ({ authorization: `Bearer ${c.token}` });

export const REQUEST_TIMEOUT_MS = 20_000;

// React Native's fetch has no timeout of its own (its OkHttp client sets 0), so a server that takes the connection and
// never answers would leave Connecting, or the app list, waiting forever. The deadline covers the body too.
async function call(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; text: string }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: abort.signal });
    return { ok: res.ok, status: res.status, text: await res.text() };
  } catch (e) {
    if (abort.signal.aborted) throw new Error('The server did not answer. Check the connection and try again.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export async function fetchManifest(c: Credentials): Promise<StoreManifest> {
  const res = await call(`${base(c)}/manifest.json`, { headers: headers(c) });
  if (res.status === 401) throw new Error('Token rejected. Sign out and enter the current token.');
  if (!res.ok) throw new Error(`Manifest request failed (HTTP ${res.status})`);
  const unreadable = (where: string) => new Error(`The app list from the server could not be read (${where}). Update Store, then try again.`);
  const body = parse(res.text);
  if (body === undefined) throw unreadable('it is not JSON');
  // The list screen shows this message, so never zod's issue dump: one plain sentence and where it broke.
  const parsed = StoreManifestSchema.safeParse(body);
  if (!parsed.success) throw unreadable(`at ${parsed.error.issues[0]?.path.join('.') || 'the top'}`);
  return parsed.data;
}

export async function signUrl(c: Credentials, path: string): Promise<string> {
  const res = await call(`${base(c)}/sign`, {
    method: 'POST',
    headers: { ...headers(c), 'content-type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) throw new Error(`Could not sign download URL (HTTP ${res.status})`);
  const url = (parse(res.text) as { url?: unknown } | null | undefined)?.url;
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new Error('The server did not send a download link. Try again.');
  return url;
}
